import fs from 'fs';
import path from 'path';
import {
  APP_ROOT_DIR,
  checkpointDatabase,
  executeSql,
  withDbTransaction,
} from '../db/index.ts';
import { waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';

export const ORG_SUMMARY_DEFAULT_SOURCE_LABEL = 'برگه خلاصه فایل مجتمع‌ها';
export const ORG_SUMMARY_DEFAULT_FILE_PATH = path.join(
  APP_ROOT_DIR,
  'public/assets/aistudio/org-summary-import_a555e509.json'
);

export interface OrgSummaryComplexInput {
  complex: string;
  jobs_updated: number;
  risks_total: number;
  acceptable: number;
  low: number;
  medium: number;
}

export interface OrgSummaryJobInput {
  complex: string;
  unit: string | null;
  job: string;
  employees_official: number;
  employees_contract: number;
  risks_total: number;
  acceptable: number;
  low: number;
  medium: number;
}

export interface OrgSummaryImportPayload {
  description?: string;
  summary: OrgSummaryComplexInput[];
  jobs: OrgSummaryJobInput[];
}

export interface DbComplexRef {
  id: string;
  name: string;
}

export interface DbUnitRef {
  id: string;
  complexId: string;
  name: string;
}

export interface DbJobRef {
  id: string;
  complexId: string;
  unitId: string;
  title: string;
}

export type OrgSummaryMatchStatus = 'exact' | 'partial' | 'unmatched';

export interface OrgSummaryMatchResult {
  matchedComplexId: string | null;
  matchedComplexName: string | null;
  matchedUnitId: string | null;
  matchedUnitName: string | null;
  matchedJobId: string | null;
  matchedJobTitle: string | null;
  matchStatus: OrgSummaryMatchStatus;
  matchReason: string;
}

export interface OrgSummaryPartialSample {
  complex: string;
  unit: string | null;
  job: string;
  matchedComplex: string | null;
  matchedUnit: string | null;
  matchedJob: string | null;
  matchedJobId: string | null;
  reason: string;
}

export interface OrgSummaryUnmatchedRow {
  complex: string;
  unit: string | null;
  job: string;
  employeesOfficial: number;
  employeesContract: number;
  risksTotal: number;
  acceptable: number;
  low: number;
  medium: number;
  reason: string;
}

export interface OrgSummaryImportReport {
  source: string;
  filePath: string;
  complexRowsUpserted: number;
  assessmentRowsTotal: number;
  exactCount: number;
  partialCount: number;
  unmatchedCount: number;
  partialBreakdownByReason: Record<string, number>;
  partialSamplesByReason: Record<string, OrgSummaryPartialSample[]>;
  unmatchedRows: OrgSummaryUnmatchedRow[];
  complexSummaryRows: Array<{
    complex: string;
    matchedComplexId: string | null;
    jobsUpdated: number;
    risksTotal: number;
    acceptable: number;
    low: number;
    medium: number;
    importedJobRows: number;
    matchedJobRowsExact: number;
    matchedJobRowsPartial: number;
    unmatchedJobRows: number;
  }>;
  riskFactorResultsCountBefore: number;
  riskFactorResultsCountAfter: number;
}

const PERSIAN_DIGIT_MAP = '۰۱۲۳۴۵۶۷۸۹';
const ARABIC_DIGIT_MAP = '٠١٢٣٤٥٦٧٨٩';

const COMPLEX_COMPACT_ALIASES: Record<string, string> = {
  'ستادیبندرامام': 'CMP-HQ',
};

export function normalizeOrgName(input: string | null | undefined): string {
  return String(input ?? '')
    .replace(/[\u200c\u200f\u200e\ufeff]/g, ' ')
    .replace(/[يئ]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[۰-۹]/g, (ch) => String(PERSIAN_DIGIT_MAP.indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String(ARABIC_DIGIT_MAP.indexOf(ch)))
    .replace(/[-_./،,;؛()[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function compactOrgName(input: string | null | undefined): string {
  return normalizeOrgName(input).replace(/\s+/g, '');
}

export function tokenizeOrgUnitSorted(input: string | null | undefined): string {
  return normalizeOrgName(input)
    .split(' ')
    .filter(Boolean)
    .sort()
    .join('|');
}

export function buildOrgSummaryAssessmentNormalizedKey(
  complex: string,
  unit: string | null,
  job: string
): string {
  const c = compactOrgName(complex);
  const u = unit !== null && unit !== undefined && compactOrgName(unit) !== '' ? compactOrgName(unit) : '__NULL__';
  const j = compactOrgName(job);
  return `${c}::${u}::${j}`;
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function resolveOrgSummaryComplexId(
  complexName: string,
  complexes: ReadonlyArray<DbComplexRef>
): {
  complexId: string | null;
  complexName: string | null;
  isExactNormalizedName: boolean;
} {
  const targetCompact = compactOrgName(complexName);
  if (!targetCompact) {
    return { complexId: null, complexName: null, isExactNormalizedName: false };
  }

  for (const c of complexes) {
    if (compactOrgName(c.name) === targetCompact) {
      return { complexId: c.id, complexName: c.name, isExactNormalizedName: true };
    }
  }

  const aliasId = COMPLEX_COMPACT_ALIASES[targetCompact];
  if (aliasId) {
    const found = complexes.find((c) => c.id === aliasId);
    if (found) {
      return { complexId: found.id, complexName: found.name, isExactNormalizedName: false };
    }
  }

  return { complexId: null, complexName: null, isExactNormalizedName: false };
}

function isFuzzyJobCandidate(sourceCompact: string, dbCompact: string): boolean {
  if (!sourceCompact || !dbCompact) return false;
  if (sourceCompact === dbCompact) return true;
  if (levenshteinDistance(sourceCompact, dbCompact) <= 2) return true;
  const minLen = Math.min(sourceCompact.length, dbCompact.length);
  if (minLen >= 6 && (dbCompact.startsWith(sourceCompact) || sourceCompact.startsWith(dbCompact))) {
    return true;
  }
  return false;
}

function pickBestFuzzyJob(sourceCompact: string, candidates: ReadonlyArray<DbJobRef>): DbJobRef | null {
  const scored = candidates
    .map((job) => {
      const jt = compactOrgName(job.title);
      if (!isFuzzyJobCandidate(sourceCompact, jt)) return null;
      return {
        job,
        dist: levenshteinDistance(sourceCompact, jt),
        lenDiff: Math.abs(jt.length - sourceCompact.length),
      };
    })
    .filter((item): item is { job: DbJobRef; dist: number; lenDiff: number } => item !== null);

  if (scored.length === 0) return null;
  scored.sort((a, b) => a.dist - b.dist || a.lenDiff - b.lenDiff || a.job.id.localeCompare(b.job.id));
  return scored[0].job;
}

export function matchOrgSummaryJob(
  row: OrgSummaryJobInput,
  catalog: {
    complexes: ReadonlyArray<DbComplexRef>;
    units: ReadonlyArray<DbUnitRef>;
    jobs: ReadonlyArray<DbJobRef>;
  }
): OrgSummaryMatchResult {
  const complexResolution = resolveOrgSummaryComplexId(row.complex, catalog.complexes);
  if (!complexResolution.complexId) {
    return {
      matchedComplexId: null,
      matchedComplexName: null,
      matchedUnitId: null,
      matchedUnitName: null,
      matchedJobId: null,
      matchedJobTitle: null,
      matchStatus: 'unmatched',
      matchReason: 'complex_not_found',
    };
  }

  const cId = complexResolution.complexId;
  const cName = complexResolution.complexName;
  const isComplexExact = complexResolution.isExactNormalizedName;
  const cUnits = catalog.units.filter((u) => u.complexId === cId);
  const cJobs = catalog.jobs.filter((j) => j.complexId === cId);
  const unitById = new Map(catalog.units.map((u) => [u.id, u]));

  const uCompact = row.unit ? compactOrgName(row.unit) : '';
  const jCompact = compactOrgName(row.job);

  if (uCompact !== '') {
    const exactUnitIds = new Set(cUnits.filter((u) => compactOrgName(u.name) === uCompact).map((u) => u.id));

    // 1. Exact unit + exact job inside resolved complex
    if (exactUnitIds.size > 0) {
      const exactJob = cJobs.find((j) => exactUnitIds.has(j.unitId) && compactOrgName(j.title) === jCompact);
      if (exactJob) {
        const matchedUnit = unitById.get(exactJob.unitId);
        return {
          matchedComplexId: cId,
          matchedComplexName: cName,
          matchedUnitId: exactJob.unitId,
          matchedUnitName: matchedUnit?.name ?? null,
          matchedJobId: exactJob.id,
          matchedJobTitle: exactJob.title,
          matchStatus: isComplexExact ? 'exact' : 'partial',
          matchReason: isComplexExact ? 'exact_normalized' : 'complex_alias_exact_unit_job',
        };
      }

      // 2. Exact unit + fuzzy job title (spelling typo, repeated word, or unit suffix appended)
      const exactUnitJobs = cJobs.filter((j) => exactUnitIds.has(j.unitId));
      const fuzzyJob = pickBestFuzzyJob(jCompact, exactUnitJobs);
      if (fuzzyJob) {
        const matchedUnit = unitById.get(fuzzyJob.unitId);
        return {
          matchedComplexId: cId,
          matchedComplexName: cName,
          matchedUnitId: fuzzyJob.unitId,
          matchedUnitName: matchedUnit?.name ?? null,
          matchedJobId: fuzzyJob.id,
          matchedJobTitle: fuzzyJob.title,
          matchStatus: 'partial',
          matchReason: 'job_spelling_or_prefix',
        };
      }
    }

    // 3. Token-reordered unit name (e.g. "BD- SR بهره برداری" <-> "بهره برداری BD-SR")
    const sortedSourceUnit = tokenizeOrgUnitSorted(row.unit);
    if (sortedSourceUnit) {
      const tokenUnitIds = new Set(
        cUnits.filter((u) => tokenizeOrgUnitSorted(u.name) === sortedSourceUnit).map((u) => u.id)
      );
      if (tokenUnitIds.size > 0) {
        const exactInTokenUnit = cJobs.find(
          (j) => tokenUnitIds.has(j.unitId) && compactOrgName(j.title) === jCompact
        );
        if (exactInTokenUnit) {
          const matchedUnit = unitById.get(exactInTokenUnit.unitId);
          return {
            matchedComplexId: cId,
            matchedComplexName: cName,
            matchedUnitId: exactInTokenUnit.unitId,
            matchedUnitName: matchedUnit?.name ?? null,
            matchedJobId: exactInTokenUnit.id,
            matchedJobTitle: exactInTokenUnit.title,
            matchStatus: 'partial',
            matchReason: 'unit_token_order',
          };
        }

        const fuzzyInTokenUnit = pickBestFuzzyJob(
          jCompact,
          cJobs.filter((j) => tokenUnitIds.has(j.unitId))
        );
        if (fuzzyInTokenUnit) {
          const matchedUnit = unitById.get(fuzzyInTokenUnit.unitId);
          return {
            matchedComplexId: cId,
            matchedComplexName: cName,
            matchedUnitId: fuzzyInTokenUnit.unitId,
            matchedUnitName: matchedUnit?.name ?? null,
            matchedJobId: fuzzyInTokenUnit.id,
            matchedJobTitle: fuzzyInTokenUnit.title,
            matchStatus: 'partial',
            matchReason: 'unit_token_order_and_job_fuzzy',
          };
        }
      }
    }

    // 4. Close spelling match on unit name (edit distance <= 1, e.g. "رنگ و سند بلاست" <-> "رنگ و سند پلاست")
    const closeUnitIds = new Set(
      cUnits.filter((u) => levenshteinDistance(compactOrgName(u.name), uCompact) <= 1).map((u) => u.id)
    );
    if (closeUnitIds.size > 0) {
      const exactInCloseUnit = cJobs.find(
        (j) => closeUnitIds.has(j.unitId) && compactOrgName(j.title) === jCompact
      );
      if (exactInCloseUnit) {
        const matchedUnit = unitById.get(exactInCloseUnit.unitId);
        return {
          matchedComplexId: cId,
          matchedComplexName: cName,
          matchedUnitId: exactInCloseUnit.unitId,
          matchedUnitName: matchedUnit?.name ?? null,
          matchedJobId: exactInCloseUnit.id,
          matchedJobTitle: exactInCloseUnit.title,
          matchStatus: 'partial',
          matchReason: 'unit_spelling_close',
        };
      }
    }

    // 5. Unmatched (preserve matchedComplexId and matchedUnitId if the unit existed)
    const fallbackUnitId = exactUnitIds.size > 0 ? Array.from(exactUnitIds)[0] : null;
    const fallbackUnitName = fallbackUnitId ? (unitById.get(fallbackUnitId)?.name ?? null) : null;
    return {
      matchedComplexId: cId,
      matchedComplexName: cName,
      matchedUnitId: fallbackUnitId,
      matchedUnitName: fallbackUnitName,
      matchedJobId: null,
      matchedJobTitle: null,
      matchStatus: 'unmatched',
      matchReason: fallbackUnitId ? 'job_not_found_in_unit' : 'unit_and_job_not_found',
    };
  }

  // Case B: unit is null/empty in source (e.g. فرآورش 1) -> unique exact job match inside complex
  const unitNullExactCandidates = cJobs.filter((j) => compactOrgName(j.title) === jCompact);
  if (unitNullExactCandidates.length === 1) {
    const matched = unitNullExactCandidates[0];
    const matchedUnit = unitById.get(matched.unitId);
    return {
      matchedComplexId: cId,
      matchedComplexName: cName,
      matchedUnitId: matched.unitId,
      matchedUnitName: matchedUnit?.name ?? null,
      matchedJobId: matched.id,
      matchedJobTitle: matched.title,
      matchStatus: 'partial',
      matchReason: 'unit_null_unique_in_complex',
    };
  }

  if (unitNullExactCandidates.length > 1) {
    return {
      matchedComplexId: cId,
      matchedComplexName: cName,
      matchedUnitId: null,
      matchedUnitName: null,
      matchedJobId: null,
      matchedJobTitle: null,
      matchStatus: 'unmatched',
      matchReason: 'unit_null_ambiguous_in_complex',
    };
  }

  const unitNullFuzzy = pickBestFuzzyJob(jCompact, cJobs);
  if (unitNullFuzzy) {
    const matchedUnit = unitById.get(unitNullFuzzy.unitId);
    return {
      matchedComplexId: cId,
      matchedComplexName: cName,
      matchedUnitId: unitNullFuzzy.unitId,
      matchedUnitName: matchedUnit?.name ?? null,
      matchedJobId: unitNullFuzzy.id,
      matchedJobTitle: unitNullFuzzy.title,
      matchStatus: 'partial',
      matchReason: 'unit_null_job_fuzzy',
    };
  }

  return {
    matchedComplexId: cId,
    matchedComplexName: cName,
    matchedUnitId: null,
    matchedUnitName: null,
    matchedJobId: null,
    matchedJobTitle: null,
    matchStatus: 'unmatched',
    matchReason: 'unit_null_job_not_found',
  };
}

export async function importOrgSummaryFromFile(options?: {
  filePath?: string;
  sourceLabel?: string;
}): Promise<OrgSummaryImportReport> {
  const filePath = options?.filePath || ORG_SUMMARY_DEFAULT_FILE_PATH;
  const sourceLabel = options?.sourceLabel || ORG_SUMMARY_DEFAULT_SOURCE_LABEL;

  if (!fs.existsSync(filePath)) {
    throw new Error(`فایل ورودی خلاصه مجتمع‌ها یافت نشد: ${filePath}`);
  }

  const rawText = fs.readFileSync(filePath, 'utf8');
  const payload = JSON.parse(rawText) as OrgSummaryImportPayload;

  if (!Array.isArray(payload.summary) || !Array.isArray(payload.jobs)) {
    throw new Error('ساختار JSON معتبر نیست؛ آرایه‌های summary و jobs الزامی هستند.');
  }

  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const beforeCountRows = await executeSql<{ cnt: string | number }>(
    `SELECT COUNT(*) AS cnt FROM risk_factor_results;`
  );
  const riskFactorResultsCountBefore = Number(beforeCountRows[0]?.cnt ?? 0);

  const [complexRows, unitRows, jobRows] = await Promise.all([
    executeSql<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE is_active = TRUE ORDER BY id;`
    ),
    executeSql<{ id: string; complex_id: string; name: string }>(
      `
      SELECT u.id, u.complex_id, u.name
      FROM exposure_units u
      INNER JOIN exposure_complexes c ON c.id = u.complex_id
      WHERE u.is_active = TRUE AND c.is_active = TRUE
      ORDER BY u.id;
      `
    ),
    executeSql<{ id: string; complex_id: string; unit_id: string; title: string }>(
      `
      SELECT j.id, j.complex_id, j.unit_id, j.title
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      WHERE j.is_active = TRUE AND u.is_active = TRUE AND c.is_active = TRUE
      ORDER BY j.id;
      `
    ),
  ]);

  const complexes: DbComplexRef[] = complexRows.map((r) => ({ id: r.id, name: r.name }));
  const units: DbUnitRef[] = unitRows.map((r) => ({
    id: r.id,
    complexId: r.complex_id,
    name: r.name,
  }));
  const jobs: DbJobRef[] = jobRows.map((r) => ({
    id: r.id,
    complexId: r.complex_id,
    unitId: r.unit_id,
    title: r.title,
  }));

  const partialBreakdownByReason: Record<string, number> = {};
  const partialSamplesByReason: Record<string, OrgSummaryPartialSample[]> = {};
  const unmatchedRows: OrgSummaryUnmatchedRow[] = [];

  let exactCount = 0;
  let partialCount = 0;
  let unmatchedCount = 0;

  const perComplexCounts = new Map<
    string,
    { total: number; exact: number; partial: number; unmatched: number }
  >();

  await withDbTransaction(async (run) => {
    for (const s of payload.summary) {
      const complexNormKey = compactOrgName(s.complex);
      const resolution = resolveOrgSummaryComplexId(s.complex, complexes);

      await run(
        `
        INSERT INTO org_summary_complex (
          complex, matched_complex_id, jobs_updated, risks_total,
          acceptable, low, medium, source, normalized_key, created_at, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT (normalized_key) DO UPDATE SET
          complex = EXCLUDED.complex,
          matched_complex_id = EXCLUDED.matched_complex_id,
          jobs_updated = EXCLUDED.jobs_updated,
          risks_total = EXCLUDED.risks_total,
          acceptable = EXCLUDED.acceptable,
          low = EXCLUDED.low,
          medium = EXCLUDED.medium,
          source = EXCLUDED.source,
          updated_at = CASE
            WHEN org_summary_complex.complex IS DISTINCT FROM EXCLUDED.complex
              OR org_summary_complex.matched_complex_id IS DISTINCT FROM EXCLUDED.matched_complex_id
              OR org_summary_complex.jobs_updated IS DISTINCT FROM EXCLUDED.jobs_updated
              OR org_summary_complex.risks_total IS DISTINCT FROM EXCLUDED.risks_total
              OR org_summary_complex.acceptable IS DISTINCT FROM EXCLUDED.acceptable
              OR org_summary_complex.low IS DISTINCT FROM EXCLUDED.low
              OR org_summary_complex.medium IS DISTINCT FROM EXCLUDED.medium
              OR org_summary_complex.source IS DISTINCT FROM EXCLUDED.source
            THEN CURRENT_TIMESTAMP
            ELSE org_summary_complex.updated_at
          END;
        `,
        [
          s.complex,
          resolution.complexId,
          Number(s.jobs_updated) || 0,
          Number(s.risks_total) || 0,
          Number(s.acceptable) || 0,
          Number(s.low) || 0,
          Number(s.medium) || 0,
          sourceLabel,
          complexNormKey,
        ]
      );
    }

    for (const row of payload.jobs) {
      const normalizedKey = buildOrgSummaryAssessmentNormalizedKey(row.complex, row.unit, row.job);
      const match = matchOrgSummaryJob(row, { complexes, units, jobs });

      const complexKey = compactOrgName(row.complex);
      const bucket = perComplexCounts.get(complexKey) ?? {
        total: 0,
        exact: 0,
        partial: 0,
        unmatched: 0,
      };
      bucket.total += 1;

      if (match.matchStatus === 'exact') {
        exactCount += 1;
        bucket.exact += 1;
      } else if (match.matchStatus === 'partial') {
        partialCount += 1;
        bucket.partial += 1;
        partialBreakdownByReason[match.matchReason] =
          (partialBreakdownByReason[match.matchReason] ?? 0) + 1;
        if (!partialSamplesByReason[match.matchReason]) {
          partialSamplesByReason[match.matchReason] = [];
        }
        if (partialSamplesByReason[match.matchReason].length < 5) {
          partialSamplesByReason[match.matchReason].push({
            complex: row.complex,
            unit: row.unit,
            job: row.job,
            matchedComplex: match.matchedComplexName,
            matchedUnit: match.matchedUnitName,
            matchedJob: match.matchedJobTitle,
            matchedJobId: match.matchedJobId,
            reason: match.matchReason,
          });
        }
      } else {
        unmatchedCount += 1;
        bucket.unmatched += 1;
        unmatchedRows.push({
          complex: row.complex,
          unit: row.unit,
          job: row.job,
          employeesOfficial: Number(row.employees_official) || 0,
          employeesContract: Number(row.employees_contract) || 0,
          risksTotal: Number(row.risks_total) || 0,
          acceptable: Number(row.acceptable) || 0,
          low: Number(row.low) || 0,
          medium: Number(row.medium) || 0,
          reason: match.matchReason,
        });
      }
      perComplexCounts.set(complexKey, bucket);

      await run(
        `
        INSERT INTO org_summary_assessment (
          complex, unit, job, employees_official, employees_contract,
          risks_total, acceptable, low, medium, source,
          matched_complex_id, matched_unit_id, matched_job_id,
          match_status, match_reason, normalized_key, created_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4, $5,
          $6, $7, $8, $9, $10,
          $11, $12, $13,
          $14, $15, $16, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
        ON CONFLICT (normalized_key) DO UPDATE SET
          complex = EXCLUDED.complex,
          unit = EXCLUDED.unit,
          job = EXCLUDED.job,
          employees_official = EXCLUDED.employees_official,
          employees_contract = EXCLUDED.employees_contract,
          risks_total = EXCLUDED.risks_total,
          acceptable = EXCLUDED.acceptable,
          low = EXCLUDED.low,
          medium = EXCLUDED.medium,
          source = EXCLUDED.source,
          matched_complex_id = EXCLUDED.matched_complex_id,
          matched_unit_id = EXCLUDED.matched_unit_id,
          matched_job_id = EXCLUDED.matched_job_id,
          match_status = EXCLUDED.match_status,
          match_reason = EXCLUDED.match_reason,
          updated_at = CASE
            WHEN org_summary_assessment.complex IS DISTINCT FROM EXCLUDED.complex
              OR org_summary_assessment.unit IS DISTINCT FROM EXCLUDED.unit
              OR org_summary_assessment.job IS DISTINCT FROM EXCLUDED.job
              OR org_summary_assessment.employees_official IS DISTINCT FROM EXCLUDED.employees_official
              OR org_summary_assessment.employees_contract IS DISTINCT FROM EXCLUDED.employees_contract
              OR org_summary_assessment.risks_total IS DISTINCT FROM EXCLUDED.risks_total
              OR org_summary_assessment.acceptable IS DISTINCT FROM EXCLUDED.acceptable
              OR org_summary_assessment.low IS DISTINCT FROM EXCLUDED.low
              OR org_summary_assessment.medium IS DISTINCT FROM EXCLUDED.medium
              OR org_summary_assessment.source IS DISTINCT FROM EXCLUDED.source
              OR org_summary_assessment.matched_complex_id IS DISTINCT FROM EXCLUDED.matched_complex_id
              OR org_summary_assessment.matched_unit_id IS DISTINCT FROM EXCLUDED.matched_unit_id
              OR org_summary_assessment.matched_job_id IS DISTINCT FROM EXCLUDED.matched_job_id
              OR org_summary_assessment.match_status IS DISTINCT FROM EXCLUDED.match_status
              OR org_summary_assessment.match_reason IS DISTINCT FROM EXCLUDED.match_reason
            THEN CURRENT_TIMESTAMP
            ELSE org_summary_assessment.updated_at
          END;
        `,
        [
          row.complex,
          row.unit ?? null,
          row.job,
          Number(row.employees_official) || 0,
          Number(row.employees_contract) || 0,
          Number(row.risks_total) || 0,
          Number(row.acceptable) || 0,
          Number(row.low) || 0,
          Number(row.medium) || 0,
          sourceLabel,
          match.matchedComplexId,
          match.matchedUnitId,
          match.matchedJobId,
          match.matchStatus,
          match.matchReason,
          normalizedKey,
        ]
      );
    }
  });

  await checkpointDatabase();

  const afterCountRows = await executeSql<{ cnt: string | number }>(
    `SELECT COUNT(*) AS cnt FROM risk_factor_results;`
  );
  const riskFactorResultsCountAfter = Number(afterCountRows[0]?.cnt ?? 0);

  const complexSummaryRows = payload.summary.map((s) => {
    const res = resolveOrgSummaryComplexId(s.complex, complexes);
    const counts = perComplexCounts.get(compactOrgName(s.complex)) ?? {
      total: 0,
      exact: 0,
      partial: 0,
      unmatched: 0,
    };
    return {
      complex: s.complex,
      matchedComplexId: res.complexId,
      jobsUpdated: Number(s.jobs_updated) || 0,
      risksTotal: Number(s.risks_total) || 0,
      acceptable: Number(s.acceptable) || 0,
      low: Number(s.low) || 0,
      medium: Number(s.medium) || 0,
      importedJobRows: counts.total,
      matchedJobRowsExact: counts.exact,
      matchedJobRowsPartial: counts.partial,
      unmatchedJobRows: counts.unmatched,
    };
  });

  return {
    source: sourceLabel,
    filePath,
    complexRowsUpserted: payload.summary.length,
    assessmentRowsTotal: payload.jobs.length,
    exactCount,
    partialCount,
    unmatchedCount,
    partialBreakdownByReason,
    partialSamplesByReason,
    unmatchedRows,
    complexSummaryRows,
    riskFactorResultsCountBefore,
    riskFactorResultsCountAfter,
  };
}
