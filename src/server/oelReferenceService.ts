import {
  checkpointDatabase,
  executeSql,
  withDbTransaction,
} from '../db/index.ts';
import { waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { normalizeLibraryAgentName } from './correctiveActionSuggestionsService.ts';
import { parseMeasurementText } from '../services/cohraExposureCalculator.ts';

export type OelBasis = 'TWA' | 'STEL' | 'نامشخص';

export interface OelDistinctVariant {
  value: number;
  unit: string | null;
  count: number;
}

export interface ControlActionAgentEntry {
  key: string;
  category: string;
  canonicalName: string;
}

export interface ControlActionAliasEntry {
  agentKey: string;
  aliasNorm: string;
}

export interface ExposureOelSourceRow {
  category: string;
  catalogKey: string | null;
  agentName: string;
  normalizedAgentName: string;
  oelLimit: string | null;
  unitOfMeasure: string | null;
}

export interface OelReferenceSuggestionRow {
  agentKey: string;
  matchedControlAgentKey: string | null;
  category: string;
  canonicalName: string;
  oelValue: number | null;
  unit: string | null;
  basis: OelBasis;
  sourceRowCount: number;
  totalExposureRows: number;
  topOelCount: number;
  conflict: boolean;
  conflictCandidates: string | null;
  distinctOels: OelDistinctVariant[];
  distinctOelsText: string;
  status: 'proposed' | 'approved';
  notes: string | null;
}

export interface OelReferenceBuildReport {
  totalReferenceRows: number;
  conflictCount: number;
  cleanCount: number;
  totalSourceOelRows: number;
  riskFactorResultsCountBefore: number;
  riskFactorResultsCountAfter: number;
  rows: OelReferenceSuggestionRow[];
  csv: string;
}

const MULTI_AGENT_NOTES: Record<string, string> = {
  chem_amine: 'شامل چند ماده با OEL متفاوت (مورفولین و سیکلوهگزیل‌آمین)',
  chem_solvent: 'شامل چند حلال آلی با OEL متفاوت (هگزان، استایرن، تولوئن و ...)',
  chem_hcgas: 'شامل چند گاز هیدروکربنی با OEL متفاوت (پروپیلن، پروپان، اتیلن و ...)',
  chem_special: 'شامل چند ترکیب خاص (فرمالدهید 0.3 و فنول 5)',
  chem_acid_other: 'شامل چند اسید دیگر (اسید استیک و اسید نیتریک)',
  chem_weld: 'شامل فیوم جوشکاری و فلزات مختلف',
  phys_emf: 'شامل میدان‌های مغناطیسی و الکتریکی (و چند ردیف با OEL دمایی اشتباه)',
  chem_h2s: 'در control_action_agent کد اختصاصی ندارد؛ از catalog_key=chem_h2s ساخته شد',
  chem_lmp: 'در control_action_agent/alias ثبت نشده؛ برای پوشش ردیف‌های LMP ساخته شد',
};

export function detectOelBasis(text: string | null | undefined): OelBasis {
  const s = String(text ?? '').toLowerCase();
  if (!s) return 'نامشخص';
  if (/\bstel\b|کوتاه[\s‌]*مدت/.test(s)) return 'STEL';
  if (/\btwa\b|میانگین[\s‌]*زمانی/.test(s)) return 'TWA';
  return 'نامشخص';
}

function buildAgentResolver(
  agents: ReadonlyArray<ControlActionAgentEntry>,
  aliases: ReadonlyArray<ControlActionAliasEntry>
) {
  const agentByKey = new Map<string, ControlActionAgentEntry>();
  const exactMap = new Map<string, ControlActionAgentEntry>();
  const aliasList: Array<ControlActionAgentEntry & { aliasNorm: string }> = [];

  for (const ag of agents) {
    agentByKey.set(ag.key, ag);
    const cNorm = normalizeLibraryAgentName(ag.canonicalName);
    if (cNorm && !exactMap.has(cNorm)) {
      exactMap.set(cNorm, ag);
      aliasList.push({ ...ag, aliasNorm: cNorm });
    }
  }

  for (const al of aliases) {
    const ag = agentByKey.get(al.agentKey);
    const norm = normalizeLibraryAgentName(al.aliasNorm);
    if (!ag || !norm) continue;
    if (!exactMap.has(norm)) {
      exactMap.set(norm, ag);
    }
    aliasList.push({ ...ag, aliasNorm: norm });
  }

  const sortedAliases = aliasList.sort((a, b) => b.aliasNorm.length - a.aliasNorm.length);

  return function resolve(row: ExposureOelSourceRow): {
    agentKey: string;
    matchedControlAgentKey: string | null;
    category: string;
    canonicalName: string;
  } {
    const norm = normalizeLibraryAgentName(row.agentName);
    if (norm && exactMap.has(norm)) {
      const found = exactMap.get(norm)!;
      return {
        agentKey: found.key,
        matchedControlAgentKey: found.key,
        category: found.category,
        canonicalName: found.canonicalName,
      };
    }

    if (norm && norm.length >= 4) {
      for (const entry of sortedAliases) {
        if (entry.aliasNorm.length < 4) continue;
        if (norm.includes(entry.aliasNorm) || entry.aliasNorm.includes(norm)) {
          return {
            agentKey: entry.key,
            matchedControlAgentKey: entry.key,
            category: entry.category,
            canonicalName: entry.canonicalName,
          };
        }
      }
    }

    if (row.catalogKey === 'chem_h2s' || norm === 'h2s') {
      return {
        agentKey: 'chem_h2s',
        matchedControlAgentKey: null,
        category: row.category || 'chemical',
        canonicalName: 'سولفید هیدروژن (H2S)',
      };
    }

    if (norm === 'lmp') {
      return {
        agentKey: 'chem_lmp',
        matchedControlAgentKey: null,
        category: row.category || 'chemical',
        canonicalName: 'LMP',
      };
    }

    const fallbackKey = row.catalogKey
      ? `unmapped::${row.catalogKey}`
      : `unmapped::${norm || row.normalizedAgentName || 'unknown'}`;
    return {
      agentKey: fallbackKey,
      matchedControlAgentKey: null,
      category: row.category || 'chemical',
      canonicalName: row.agentName.trim() || row.normalizedAgentName || fallbackKey,
    };
  };
}

function formatVariantLabel(v: OelDistinctVariant): string {
  return `${v.value}${v.unit ? ` ${v.unit}` : ' (بدون واحد)'} (${v.count})`;
}

export function buildOelReferenceSuggestionsFromRows(input: {
  agents: ReadonlyArray<ControlActionAgentEntry>;
  aliases: ReadonlyArray<ControlActionAliasEntry>;
  exposures: ReadonlyArray<ExposureOelSourceRow>;
}): OelReferenceSuggestionRow[] {
  const resolveAgent = buildAgentResolver(input.agents, input.aliases);

  interface Bucket {
    agentKey: string;
    matchedControlAgentKey: string | null;
    category: string;
    canonicalName: string;
    totalExposureRows: number;
    numericOelRows: number;
    basisCounts: Map<OelBasis, number>;
    byValue: Map<number, number>;
    byValUnit: Map<string, OelDistinctVariant>;
  }

  const buckets = new Map<string, Bucket>();

  for (const row of input.exposures) {
    const resolved = resolveAgent(row);
    let bucket = buckets.get(resolved.agentKey);
    if (!bucket) {
      bucket = {
        agentKey: resolved.agentKey,
        matchedControlAgentKey: resolved.matchedControlAgentKey,
        category: resolved.category,
        canonicalName: resolved.canonicalName,
        totalExposureRows: 0,
        numericOelRows: 0,
        basisCounts: new Map<OelBasis, number>(),
        byValue: new Map<number, number>(),
        byValUnit: new Map<string, OelDistinctVariant>(),
      };
      buckets.set(resolved.agentKey, bucket);
    }

    bucket.totalExposureRows += 1;

    const rawOel = String(row.oelLimit ?? '').trim();
    if (!rawOel) continue;

    const parsed = parseMeasurementText(rawOel, {
      catalogKey: row.catalogKey ?? undefined,
    });
    if (parsed.value === null || parsed.isControlOrInvalidText || parsed.isDurationOnly) {
      continue;
    }

    bucket.numericOelRows += 1;

    const basis = detectOelBasis(rawOel);
    bucket.basisCounts.set(basis, (bucket.basisCounts.get(basis) ?? 0) + 1);

    const val = Number(parsed.value);
    const rawUnit = parsed.displayUnit || (row.unitOfMeasure ? row.unitOfMeasure.trim() : '') || null;

    bucket.byValue.set(val, (bucket.byValue.get(val) ?? 0) + 1);

    const vuKey = `${val}::${rawUnit ?? ''}`;
    const existingVu = bucket.byValUnit.get(vuKey);
    if (existingVu) {
      existingVu.count += 1;
    } else {
      bucket.byValUnit.set(vuKey, { value: val, unit: rawUnit, count: 1 });
    }
  }

  const result: OelReferenceSuggestionRow[] = [];

  for (const bucket of buckets.values()) {
    if (bucket.numericOelRows === 0) continue;

    const distinctOels = Array.from(bucket.byValUnit.values()).sort(
      (a, b) =>
        b.count - a.count ||
        Number(Boolean(b.unit)) - Number(Boolean(a.unit)) ||
        a.value - b.value
    );

    const valuesSorted = Array.from(bucket.byValue.entries()).sort(
      (a, b) => b[1] - a[1] || a[0] - b[0]
    );

    const [topValue, topValCount] = valuesSorted[0];
    const secondValueEntry = valuesSorted[1];
    const secondValCount = secondValueEntry ? secondValueEntry[1] : 0;

    // Pick winning unit among explicit units for the winning oel_value (require >= 30% share so stray typos like 6/84 'ppm' on dust don't win)
    const explicitUnitsForTop = distinctOels
      .filter((v) => v.value === topValue && v.unit !== null)
      .sort((a, b) => b.count - a.count);

    const winningUnit =
      explicitUnitsForTop[0] && explicitUnitsForTop[0].count / topValCount >= 0.3
        ? explicitUnitsForTop[0].unit
        : null;

    // Basis determination: prefer explicit TWA/STEL if dominant, else 'نامشخص'
    const explicitBasisEntries = Array.from(bucket.basisCounts.entries())
      .filter(([b]) => b !== 'نامشخص')
      .sort((a, b) => b[1] - a[1]);
    const basis: OelBasis =
      explicitBasisEntries[0] && explicitBasisEntries[0][1] / bucket.numericOelRows >= 0.3
        ? explicitBasisEntries[0][0]
        : 'نامشخص';

    // Conflict detection: multiple meaningful numeric values OR >= 2 distinct explicit units
    const distinctExplicitUnits = new Set(
      distinctOels.map((d) => d.unit).filter((u): u is string => Boolean(u))
    );
    const hasValueConflict =
      valuesSorted.length >= 2 &&
      (secondValCount >= 2 ||
        secondValCount / bucket.numericOelRows >= 0.15 ||
        bucket.numericOelRows <= 5);
    const hasUnitConflict = distinctExplicitUnits.size >= 2;
    const conflict = hasValueConflict || hasUnitConflict;

    let conflictCandidates: string | null = null;
    if (conflict) {
      const summaryByVal = valuesSorted.slice(0, 4).map(([val, cnt]) => {
        const subUnits = distinctOels
          .filter((d) => d.value === val)
          .map((d) => `${d.unit ?? 'بدون واحد'}×${d.count}`)
          .join('، ');
        return `${val} (${cnt} ردیف: ${subUnits})`;
      });
      conflictCandidates = summaryByVal.join('  در برابر  ');
    }

    const distinctOelsText = distinctOels.map(formatVariantLabel).join(' | ');

    result.push({
      agentKey: bucket.agentKey,
      matchedControlAgentKey: bucket.matchedControlAgentKey,
      category: bucket.category,
      canonicalName: bucket.canonicalName,
      oelValue: topValue,
      unit: winningUnit,
      basis,
      sourceRowCount: bucket.numericOelRows,
      totalExposureRows: bucket.totalExposureRows,
      topOelCount: topValCount,
      conflict,
      conflictCandidates,
      distinctOels,
      distinctOelsText,
      status: 'proposed',
      notes: MULTI_AGENT_NOTES[bucket.agentKey] ?? null,
    });
  }

  return result.sort(
    (a, b) => b.sourceRowCount - a.sourceRowCount || a.agentKey.localeCompare(b.agentKey)
  );
}

function escapeCsvField(val: string | number | boolean | null | undefined): string {
  const s = val === null || val === undefined ? '' : String(val);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function formatOelReferenceCsv(rows: ReadonlyArray<OelReferenceSuggestionRow>): string {
  const header = [
    'agent_key',
    'canonical_name',
    'category',
    'oel_value',
    'unit',
    'basis',
    'source_row_count',
    'conflict',
    'conflict_candidates',
    'distinct_oels',
    'notes',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.agentKey,
      r.canonicalName,
      r.category,
      r.oelValue ?? '',
      r.unit ?? 'نامشخص',
      r.basis,
      r.sourceRowCount,
      r.conflict ? 'conflict' : 'ok',
      r.conflictCandidates ?? '',
      r.distinctOelsText,
      r.notes ?? '',
    ]
      .map(escapeCsvField)
      .join(',')
  );

  return [header, ...lines].join('\n');
}

export async function generateAndSaveOelReference(): Promise<OelReferenceBuildReport> {
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const beforeCountRows = await executeSql<{ cnt: string | number }>(
    `SELECT COUNT(*) AS cnt FROM risk_factor_results;`
  );
  const riskFactorResultsCountBefore = Number(beforeCountRows[0]?.cnt ?? 0);

  const [agentRows, aliasRows, exposureRows] = await Promise.all([
    executeSql<{ key: string; category: string; canonical_name: string }>(
      `SELECT key, category, canonical_name FROM control_action_agent ORDER BY category, key;`
    ),
    executeSql<{ agent_key: string; alias_norm: string }>(
      `SELECT agent_key, alias_norm FROM control_action_alias ORDER BY id;`
    ),
    executeSql<{
      category: string;
      catalog_key: string | null;
      agent_name: string;
      normalized_agent_name: string;
      oel_limit: string | null;
      unit_of_measure: string | null;
    }>(
      `SELECT category, catalog_key, agent_name, normalized_agent_name, oel_limit, unit_of_measure FROM exposure_activity_exposures;`
    ),
  ]);

  const rows = buildOelReferenceSuggestionsFromRows({
    agents: agentRows.map((a) => ({
      key: a.key,
      category: a.category,
      canonicalName: a.canonical_name,
    })),
    aliases: aliasRows.map((al) => ({
      agentKey: al.agent_key,
      aliasNorm: al.alias_norm,
    })),
    exposures: exposureRows.map((e) => ({
      category: e.category,
      catalogKey: e.catalog_key,
      agentName: e.agent_name,
      normalizedAgentName: e.normalized_agent_name,
      oelLimit: e.oel_limit,
      unitOfMeasure: e.unit_of_measure,
    })),
  });

  await withDbTransaction(async (run) => {
    const activeKeys = rows.map((r) => r.agentKey);
    if (activeKeys.length > 0) {
      const placeholders = activeKeys.map((_, idx) => `$${idx + 1}`).join(', ');
      await run(
        `DELETE FROM oel_reference WHERE agent_key NOT IN (${placeholders});`,
        activeKeys
      );
    } else {
      await run(`DELETE FROM oel_reference;`);
    }

    for (const r of rows) {
      await run(
        `
        INSERT INTO oel_reference (
          agent_key, matched_control_agent_key, category, canonical_name,
          oel_value, unit, basis, source_row_count, total_exposure_rows,
          top_oel_count, conflict, conflict_candidates, distinct_oels,
          distinct_oels_text, status, notes, created_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4,
          $5, $6, $7, $8, $9,
          $10, $11, $12, $13::jsonb,
          $14, $15, $16, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        )
        ON CONFLICT (agent_key) DO UPDATE SET
          matched_control_agent_key = EXCLUDED.matched_control_agent_key,
          category = EXCLUDED.category,
          canonical_name = EXCLUDED.canonical_name,
          oel_value = EXCLUDED.oel_value,
          unit = EXCLUDED.unit,
          basis = EXCLUDED.basis,
          source_row_count = EXCLUDED.source_row_count,
          total_exposure_rows = EXCLUDED.total_exposure_rows,
          top_oel_count = EXCLUDED.top_oel_count,
          conflict = EXCLUDED.conflict,
          conflict_candidates = EXCLUDED.conflict_candidates,
          distinct_oels = EXCLUDED.distinct_oels,
          distinct_oels_text = EXCLUDED.distinct_oels_text,
          status = EXCLUDED.status,
          notes = EXCLUDED.notes,
          updated_at = CASE
            WHEN oel_reference.oel_value IS DISTINCT FROM EXCLUDED.oel_value
              OR oel_reference.unit IS DISTINCT FROM EXCLUDED.unit
              OR oel_reference.basis IS DISTINCT FROM EXCLUDED.basis
              OR oel_reference.source_row_count IS DISTINCT FROM EXCLUDED.source_row_count
              OR oel_reference.conflict IS DISTINCT FROM EXCLUDED.conflict
              OR oel_reference.conflict_candidates IS DISTINCT FROM EXCLUDED.conflict_candidates
              OR oel_reference.distinct_oels_text IS DISTINCT FROM EXCLUDED.distinct_oels_text
            THEN CURRENT_TIMESTAMP
            ELSE oel_reference.updated_at
          END;
        `,
        [
          r.agentKey,
          r.matchedControlAgentKey,
          r.category,
          r.canonicalName,
          r.oelValue,
          r.unit,
          r.basis,
          r.sourceRowCount,
          r.totalExposureRows,
          r.topOelCount,
          r.conflict,
          r.conflictCandidates,
          JSON.stringify(r.distinctOels),
          r.distinctOelsText,
          r.status,
          r.notes,
        ]
      );
    }
  });

  await checkpointDatabase();

  const afterCountRows = await executeSql<{ cnt: string | number }>(
    `SELECT COUNT(*) AS cnt FROM risk_factor_results;`
  );
  const riskFactorResultsCountAfter = Number(afterCountRows[0]?.cnt ?? 0);

  const conflictCount = rows.filter((r) => r.conflict).length;

  return {
    totalReferenceRows: rows.length,
    conflictCount,
    cleanCount: rows.length - conflictCount,
    totalSourceOelRows: rows.reduce((sum, r) => sum + r.sourceRowCount, 0),
    riskFactorResultsCountBefore,
    riskFactorResultsCountAfter,
    rows,
    csv: formatOelReferenceCsv(rows),
  };
}
