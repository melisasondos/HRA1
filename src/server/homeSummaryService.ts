import { executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { normalizeLibraryAgentName } from './correctiveActionSuggestionsService.ts';
import {
  classifyHighRiskOelGroup,
  classifyOelSuspect,
  classifyUnassessedBucket,
  detectConflictingOelAgentKeys,
  OEL_SUSPECT_RULES,
  type HighRiskOelGroupKey,
  type OelSuspectRuleKey,
} from './oelSuspectClassifier.ts';
import {
  getOrgSummaryComplexReport,
  type OrgSummaryAuditEntryDto,
  type OrgSummaryComplexRowDto,
  type OrgSummaryComplexTotalsDto,
} from './orgSummaryService.ts';

export type HomePortfolioSegmentKey =
  | 'negligible'
  | 'low'
  | 'moderate'
  | 'high'
  | 'veryHigh';

export type HomePortfolioSegmentColor =
  | '#4CA66B'
  | '#68A84F'
  | '#E9A23B'
  | '#D1495B'
  | '#8B1E2E';

export interface HomePortfolioSegment {
  key: HomePortfolioSegmentKey;
  labelFa: string;
  sourceLabelFa: string;
  rank: number;
  count: number;
  percent: number;
  color: HomePortfolioSegmentColor;
  opacity?: number;
}

export interface HomeComplexAttentionItem {
  complexId: string;
  complexName: string;
  totalRisks: number;
  attentionRisks: number;
  attentionPercent: number;
  color: '#D1495B' | '#E9A23B' | '#4CA66B';
}

export interface HomeTopHighRiskFactorItem {
  agentKey: string | null;
  canonicalName: string;
  searchQuery: string;
  count: number;
  percentOfHighRisks: number;
}

export interface HomeLevelSourceWarning {
  show: boolean;
  mode: 'missing_column' | 'catalog_default' | 'clean';
  count: number;
  message: string | null;
}

export interface HomeMissingProfileUnitGroup {
  unitId: string;
  unitName: string;
  count: number;
  jobTitles: string[];
}

export interface HomeMissingProfileComplexGroup {
  complexId: string;
  complexName: string;
  count: number;
  units: HomeMissingProfileUnitGroup[];
}

export interface HomeOfficialViewDto {
  source: 'org_summary_assessment';
  archiveSourceLabel: string;
  complexFilterId: string | null;
  totalRisks: number;
  acceptable: number;
  low: number;
  medium: number;
  levelSum: number;
  levelSumDiff: number;
  acceptablePct: number;
  lowPct: number;
  mediumPct: number;
  complexCount: number;
  complexes: OrgSummaryComplexRowDto[];
  archiveTotals: OrgSummaryComplexTotalsDto;
  jobs: {
    officialActive: number;
    nonOfficialActive: number;
    officialWithProfile: number;
    officialMissingProfile: number;
    profileCoveragePercent: number;
  };
  missingProfilesByComplex: HomeMissingProfileComplexGroup[];
  lastUpdatedAt: string | null;
  lastEditedBy: string | null;
  lastEditBatchId: string | null;
  recentEdits: OrgSummaryAuditEntryDto[];
}

export interface HomeCohraTopRatioItem {
  factorResultId: number;
  complexId: string;
  complexName: string;
  unitName: string;
  jobTitle: string;
  factorName: string;
  category: string;
  measuredValue: number;
  oel: number;
  unitOfMeasure: string | null;
  ratio: number;
  levelRank: number;
  oelGroup: HighRiskOelGroupKey;
}

export interface HomeCohraViewDto {
  source: 'vw_fact_risk';
  subtitleFa: string;
  totalRepresentatives: number;
  assessedCount: number;
  unassessedCount: number;
  coveragePercent: number;
  levels: HomePortfolioSegment[];
  highRiskSplit: {
    total: number;
    aboveOelCount: number;
    nearOelCount: number;
    aboveOelPercent: number;
    nearOelPercent: number;
  };
  topRatioQueue: HomeCohraTopRatioItem[];
  unassessedBreakdown: {
    nonCohraCategory: { count: number; labelFa: string };
    missingMeasurement: { count: number; labelFa: string };
    unknownAgentOrMissingOel: { count: number; labelFa: string };
  };
  oelSuspect: {
    count: number;
    summaryByRule: Array<{ ruleKey: OelSuspectRuleKey; labelFa: string; count: number }>;
    bannerMessage: string | null;
  };
}

export interface OelSuspectRowItem {
  factorResultId: number;
  complexId: string;
  complexName: string;
  unitName: string;
  jobTitle: string;
  factorName: string;
  category: string;
  measuredValue: number | null;
  measuredText: string | null;
  oel: number | null;
  unitOfMeasure: string | null;
  initialLevelRank: number | null;
  levelSource: string | null;
  oel_suspect: true;
  ruleKey: OelSuspectRuleKey;
  ruleLabelFa: string;
  reasonFa: string;
}

export interface HomeSummaryDto {
  companyName: string;
  lastUpdatedAt: string | null;
  lastUpdatedJalali: string | null;
  levelSourceWarning: HomeLevelSourceWarning;
  portfolio: {
    totalRisks: number;
    assessedComplexesCount: number;
    levels: HomePortfolioSegment[];
  };
  jobProgress: {
    assessedJobs: number;
    totalJobs: number;
    coveragePercent: number;
    assessedUnits: number;
    totalUnits: number;
    unassessedUnits: number;
  };
  stats: {
    highRiskCount: number;
    highRiskWithoutActionCount: number;
    inProgressActionsCount: number;
    pendingApprovalActionsCount: number;
    overdueWorksheetsCount: number;
  };
  complexAttentionShare: HomeComplexAttentionItem[];
  topHighRiskFactors: HomeTopHighRiskFactorItem[];
  officialView: HomeOfficialViewDto;
  cohraView: HomeCohraViewDto;
  generatedAt: string;
}

export interface RiskLevelMetaInput {
  rank: number;
  code: string;
  labelFa: string;
}

export interface AgentAliasInput {
  key: string;
  canonicalName: string;
  aliasNorm: string;
}

const HOME_SUMMARY_CACHE_TTL_MS = 60_000;

const cachedHomeSummaryByComplex = new Map<
  string,
  {
    data: HomeSummaryDto;
    expiresAt: number;
  }
>();

export function invalidateHomeSummaryCache(): void {
  cachedHomeSummaryByComplex.clear();
}

function toNum(value: unknown, fallback = 0): number {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

function formatFaInt(value: number): string {
  const safe = Math.max(0, Math.round(toNum(value, 0)));
  return safe
    .toLocaleString('en-US')
    .replace(/,/g, '،')
    .replace(/\d/g, (d) => FA_DIGITS[Number(d)] ?? d);
}

export function buildLevelSourceWarningBanner(params: {
  hasLevelSourceColumn: boolean;
  catalogDefaultCount: number;
}): HomeLevelSourceWarning {
  if (!params.hasLevelSourceColumn) {
    return {
      show: true,
      mode: 'missing_column',
      count: 0,
      message:
        'سطح ریسک‌ها فعلاً بر پایه‌ی مقادیر پیش‌فرض است و هنوز از شناسنامه‌ها محاسبه نشده؛ آمار این صفحه نهایی نیست.',
    };
  }

  const count = Math.max(0, Math.round(toNum(params.catalogDefaultCount, 0)));
  if (count > 0) {
    return {
      show: true,
      mode: 'catalog_default',
      count,
      message: `${formatFaInt(count)} ردیف هنوز سطح پیش‌فرض دارند و در آمار سطح‌ها لحاظ نشده‌اند.`,
    };
  }

  return {
    show: false,
    mode: 'clean',
    count: 0,
    message: null,
  };
}

/**
 * Computes integer percentages that always sum to 100 when total > 0
 * (largest remainder / Hamilton method).
 */
export function distributeIntegerPercentages(counts: number[]): number[] {
  const total = counts.reduce((acc, n) => acc + Math.max(0, n), 0);
  if (total <= 0) {
    return counts.map(() => 0);
  }

  const raw = counts.map((c, idx) => {
    const safe = Math.max(0, c);
    const exact = (safe / total) * 100;
    const floored = Math.floor(exact);
    return {
      idx,
      floored,
      remainder: exact - floored,
      safe,
    };
  });

  let remaining = 100 - raw.reduce((acc, item) => acc + item.floored, 0);
  const byRemainder = [...raw].sort((a, b) => {
    if (b.remainder !== a.remainder) return b.remainder - a.remainder;
    if (b.safe !== a.safe) return b.safe - a.safe;
    return a.idx - b.idx;
  });

  for (let i = 0; i < byRemainder.length && remaining > 0; i += 1) {
    if (byRemainder[i].safe > 0 || byRemainder[i].remainder > 0) {
      byRemainder[i].floored += 1;
      remaining -= 1;
    }
  }

  const out = new Array<number>(counts.length).fill(0);
  for (const item of byRemainder) {
    out[item.idx] = item.floored;
  }
  return out;
}

/**
 * Maps COHRA risk levels (1..5) using labels from `risk_levels`
 * with a 5-step color scale from green (#4CA66B) to dark red (#8B1E2E).
 *
 * Guarantees sum(segment.count) === totalRisks and sum(segment.percent) === 100 (if totalRisks > 0).
 */
export function normalizeRiskLevelsSummary(
  rankCounts: Array<{ rank: number; count: number }>,
  riskLevelsMeta: RiskLevelMetaInput[] = []
): {
  totalRisks: number;
  levels: HomePortfolioSegment[];
} {
  const metaMap = new Map<number, RiskLevelMetaInput>();
  for (const m of riskLevelsMeta) {
    metaMap.set(Number(m.rank), m);
  }

  let negligible = 0;
  let low = 0;
  let moderate = 0;
  let high = 0;
  let veryHigh = 0;

  for (const row of rankCounts) {
    const rank = Number(row.rank);
    const count = Math.max(0, Math.round(toNum(row.count, 0)));
    if (rank <= 1) negligible += count;
    else if (rank === 2) low += count;
    else if (rank === 3) moderate += count;
    else if (rank === 4) high += count;
    else veryHigh += count;
  }

  const totalRisks = negligible + low + moderate + high + veryHigh;

  const hasRank5Meta = metaMap.has(5);
  const negligibleLabel = metaMap.get(1)?.labelFa || 'ناچیز';
  const lowLabel = metaMap.get(2)?.labelFa || 'پایین';
  const moderateLabel = metaMap.get(3)?.labelFa || 'متوسط';
  const highLabel = hasRank5Meta ? metaMap.get(4)?.labelFa || 'بالا' : 'بالا';
  const veryHighLabel =
    metaMap.get(5)?.labelFa || metaMap.get(4)?.labelFa || 'خیلی بالا';

  const baseSegments: Array<Omit<HomePortfolioSegment, 'percent'>> = [
    {
      key: 'negligible',
      labelFa: negligibleLabel,
      sourceLabelFa: negligibleLabel,
      rank: 1,
      count: negligible,
      color: '#4CA66B',
    },
    {
      key: 'low',
      labelFa: lowLabel,
      sourceLabelFa: lowLabel,
      rank: 2,
      count: low,
      color: '#68A84F',
    },
    {
      key: 'moderate',
      labelFa: moderateLabel,
      sourceLabelFa: moderateLabel,
      rank: 3,
      count: moderate,
      color: '#E9A23B',
    },
    {
      key: 'high',
      labelFa: highLabel,
      sourceLabelFa: metaMap.get(4)?.labelFa || highLabel,
      rank: 4,
      count: high,
      color: '#D1495B',
    },
    {
      key: 'veryHigh',
      labelFa: veryHighLabel,
      sourceLabelFa: veryHighLabel,
      rank: 5,
      count: veryHigh,
      color: '#8B1E2E',
    },
  ];

  const percents = distributeIntegerPercentages(baseSegments.map((s) => s.count));
  const levels: HomePortfolioSegment[] = baseSegments.map((seg, i) => ({
    ...seg,
    percent: percents[i],
  }));

  return { totalRisks, levels };
}

/**
 * Matches a raw factor name against control_action_agent / control_action_alias
 * using exact alias_norm first, then longest containment for >=4 normalized chars.
 */
export function resolveCanonicalFactorMatch(
  rawFactorName: string,
  exactAliasMap: Map<string, { key: string; canonicalName: string }>,
  sortedAliases: AgentAliasInput[]
): { agentKey: string | null; canonicalName: string } {
  const cleanedRaw = String(rawFactorName || '').trim() || 'نامشخص';
  const norm = normalizeLibraryAgentName(cleanedRaw);
  if (!norm) {
    return { agentKey: null, canonicalName: cleanedRaw };
  }

  const exact = exactAliasMap.get(norm);
  if (exact) {
    return { agentKey: exact.key, canonicalName: exact.canonicalName };
  }

  if (norm.length >= 4) {
    for (const entry of sortedAliases) {
      if (entry.aliasNorm.length < 4) continue;
      if (norm.includes(entry.aliasNorm) || entry.aliasNorm.includes(norm)) {
        return { agentKey: entry.key, canonicalName: entry.canonicalName };
      }
    }
  }

  return { agentKey: null, canonicalName: cleanedRaw };
}

export function aggregateTopHighRiskFactors(
  rawRows: Array<{ factorName: string; count: number }>,
  agents: Array<{ key: string; canonicalName: string }>,
  aliases: Array<{ agentKey: string; aliasNorm: string }>,
  limit = 6
): HomeTopHighRiskFactorItem[] {
  const agentByKey = new Map<string, string>();
  for (const ag of agents) {
    if (ag.key) {
      agentByKey.set(ag.key, ag.canonicalName);
    }
  }

  const exactAliasMap = new Map<string, { key: string; canonicalName: string }>();
  const aliasList: AgentAliasInput[] = [];

  for (const ag of agents) {
    const cNorm = normalizeLibraryAgentName(ag.canonicalName);
    if (cNorm && !exactAliasMap.has(cNorm)) {
      exactAliasMap.set(cNorm, { key: ag.key, canonicalName: ag.canonicalName });
      aliasList.push({ key: ag.key, canonicalName: ag.canonicalName, aliasNorm: cNorm });
    }
  }

  for (const al of aliases) {
    const cName = agentByKey.get(al.agentKey);
    const norm = normalizeLibraryAgentName(al.aliasNorm);
    if (!cName || !norm) continue;
    if (!exactAliasMap.has(norm)) {
      exactAliasMap.set(norm, { key: al.agentKey, canonicalName: cName });
    }
    aliasList.push({ key: al.agentKey, canonicalName: cName, aliasNorm: norm });
  }

  const sortedAliases = aliasList.sort((a, b) => b.aliasNorm.length - a.aliasNorm.length);

  const grouped = new Map<
    string,
    { agentKey: string | null; canonicalName: string; searchQuery: string; count: number }
  >();
  let totalHighRisks = 0;

  for (const row of rawRows) {
    const cnt = Math.max(0, Math.round(toNum(row.count, 0)));
    if (cnt <= 0) continue;
    totalHighRisks += cnt;
    const match = resolveCanonicalFactorMatch(row.factorName, exactAliasMap, sortedAliases);
    const groupKey = match.agentKey
      ? `agent:${match.agentKey}`
      : `raw:${normalizeLibraryAgentName(match.canonicalName) || match.canonicalName}`;
    const existing = grouped.get(groupKey);
    if (existing) {
      existing.count += cnt;
    } else {
      grouped.set(groupKey, {
        agentKey: match.agentKey,
        canonicalName: match.canonicalName,
        searchQuery: match.canonicalName,
        count: cnt,
      });
    }
  }

  return Array.from(grouped.values())
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.canonicalName.localeCompare(b.canonicalName, 'fa');
    })
    .slice(0, limit)
    .map((item) => ({
      ...item,
      percentOfHighRisks:
        totalHighRisks > 0 ? Math.round((item.count / totalHighRisks) * 1000) / 10 : 0,
    }));
}

export function buildComplexAttentionShare(
  rows: Array<{
    complexId: string;
    complexName: string;
    totalRisks: number;
    attentionRisks: number;
  }>
): HomeComplexAttentionItem[] {
  return rows
    .filter((r) => toNum(r.totalRisks, 0) > 0)
    .map((r) => {
      const totalRisks = Math.max(0, Math.round(toNum(r.totalRisks, 0)));
      const attentionRisks = Math.max(0, Math.min(totalRisks, Math.round(toNum(r.attentionRisks, 0))));
      const attentionPercent =
        totalRisks > 0 ? Math.round((attentionRisks / totalRisks) * 1000) / 10 : 0;
      const color: '#D1495B' | '#E9A23B' | '#4CA66B' =
        attentionPercent >= 30 ? '#D1495B' : attentionPercent >= 20 ? '#E9A23B' : '#4CA66B';
      return {
        complexId: r.complexId,
        complexName: r.complexName,
        totalRisks,
        attentionRisks,
        attentionPercent,
        color,
      };
    })
    .sort((a, b) => {
      if (b.attentionPercent !== a.attentionPercent) {
        return b.attentionPercent - a.attentionPercent;
      }
      if (b.attentionRisks !== a.attentionRisks) {
        return b.attentionRisks - a.attentionRisks;
      }
      return a.complexName.localeCompare(b.complexName, 'fa');
    });
}

const COHRA_VIEW_SUBTITLE_FA =
  'این دید با ارزیابی رسمی سازمان تفاوت دارد؛ COHRA برای مواجهه‌ی کمتر از حد مجاز هم، در صورت نزدیک بودن به حد، سطح بالاتر می‌دهد';

interface RepresentativeRfrJoinedRow extends Record<string, unknown> {
  factor_result_id: number | string;
  complex_id: string;
  complex_name: string;
  unit_name: string;
  job_title: string;
  factor_name: string;
  category: string;
  initial_level_rank: number | string | null;
  level_source: string | null;
  measured_value: number | string | null;
  measured_text: string | null;
  oel: number | string | null;
  unit_of_measure: string | null;
}

async function fetchRepresentativeRfrRows(): Promise<RepresentativeRfrJoinedRow[]> {
  return executeSql<RepresentativeRfrJoinedRow>(`
    SELECT
      fr.factor_result_id,
      fr.complex_id,
      fr.complex_name,
      fr.unit_name,
      fr.job_title,
      fr.factor_name,
      fr.category,
      fr.initial_level_rank,
      fr.level_source,
      rfr.measured_value,
      rfr.measured_text,
      rfr.oel,
      rfr.unit_of_measure
    FROM vw_fact_risk fr
    INNER JOIN risk_factor_results rfr ON rfr.id = fr.factor_result_id
    WHERE COALESCE(rfr.is_superseded, FALSE) = FALSE;
  `);
}

function toNullableNum(val: unknown): number | null {
  if (val === null || val === undefined || String(val).trim() === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

export async function getOelSuspectRows(options?: {
  complexId?: string | null;
  allowedComplexIds?: string[] | null;
}): Promise<{ rows: OelSuspectRowItem[]; totalCount: number }> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const allReps = await fetchRepresentativeRfrRows();
  const conflictMap = detectConflictingOelAgentKeys(
    allReps.map((r) => ({ factorName: r.factor_name, oel: r.oel }))
  );

  const filterComplexId = options?.complexId ? String(options.complexId).trim() : '';
  const allowedSet = Array.isArray(options?.allowedComplexIds)
    ? new Set(options.allowedComplexIds)
    : null;
  const items: OelSuspectRowItem[] = [];

  for (const r of allReps) {
    if (allowedSet && !allowedSet.has(r.complex_id)) continue;
    if (filterComplexId && r.complex_id !== filterComplexId) continue;
    const cls = classifyOelSuspect(
      {
        factorName: r.factor_name,
        oel: r.oel,
        unitOfMeasure: r.unit_of_measure,
        measuredText: r.measured_text,
      },
      conflictMap
    );
    if (!cls.isSuspect || !cls.ruleKey || !cls.reasonFa) continue;
    items.push({
      factorResultId: toNum(r.factor_result_id),
      complexId: r.complex_id,
      complexName: r.complex_name,
      unitName: r.unit_name,
      jobTitle: r.job_title,
      factorName: r.factor_name,
      category: r.category,
      measuredValue: toNullableNum(r.measured_value),
      measuredText: r.measured_text || null,
      oel: toNullableNum(r.oel),
      unitOfMeasure: r.unit_of_measure || null,
      initialLevelRank: toNullableNum(r.initial_level_rank),
      levelSource: r.level_source || null,
      oel_suspect: true,
      ruleKey: cls.ruleKey,
      ruleLabelFa: OEL_SUSPECT_RULES[cls.ruleKey].labelFa,
      reasonFa: cls.reasonFa,
    });
  }

  items.sort((a, b) => {
    const rankDiff = (b.initialLevelRank ?? -1) - (a.initialLevelRank ?? -1);
    if (rankDiff !== 0) return rankDiff;
    const cmpDiff = a.complexName.localeCompare(b.complexName, 'fa');
    if (cmpDiff !== 0) return cmpDiff;
    return a.factorName.localeCompare(b.factorName, 'fa');
  });

  return { rows: items, totalCount: items.length };
}

export async function getHomeSummary(options?: {
  bypassCache?: boolean;
  complexId?: string | null;
  allowedComplexIds?: string[] | null;
}): Promise<HomeSummaryDto> {
  const complexFilterId = options?.complexId ? String(options.complexId).trim() : '';
  const allowedIds = Array.isArray(options?.allowedComplexIds)
    ? [...options.allowedComplexIds].sort()
    : null;
  const scopeKey = allowedIds ? `SCOPE:${allowedIds.join(',') || 'NONE'}` : 'SCOPE:ALL';
  const cacheKey = `${scopeKey}|${complexFilterId || '__ALL__'}`;
  const now = Date.now();
  const cached = cachedHomeSummaryByComplex.get(cacheKey);
  if (!options?.bypassCache && cached && cached.expiresAt > now) {
    return cached.data;
  }

  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const complexSqlConds: string[] = [];
  const ejComplexConds: string[] = [];
  const actComplexConds: string[] = [];
  const complexSqlParams: Array<string | string[]> = [];
  let pIdx = 1;
  if (allowedIds) {
    if (allowedIds.length === 0) {
      complexSqlConds.push(`1 = 0`);
      ejComplexConds.push(`1 = 0`);
      actComplexConds.push(`1 = 0`);
    } else {
      complexSqlConds.push(`fr.complex_id = ANY($${pIdx}::text[])`);
      ejComplexConds.push(`ej.complex_id = ANY($${pIdx}::text[])`);
      actComplexConds.push(`complex_id = ANY($${pIdx}::text[])`);
      complexSqlParams.push(allowedIds);
      pIdx += 1;
    }
  }
  if (complexFilterId) {
    complexSqlConds.push(`fr.complex_id = $${pIdx}`);
    ejComplexConds.push(`ej.complex_id = $${pIdx}`);
    actComplexConds.push(`complex_id = $${pIdx}`);
    complexSqlParams.push(complexFilterId);
    pIdx += 1;
  }
  const complexSqlWhere = complexSqlConds.length > 0 ? `AND ${complexSqlConds.join(' AND ')}` : '';
  const ejComplexWhere = ejComplexConds.length > 0 ? `AND ${ejComplexConds.join(' AND ')}` : '';
  const actComplexWhere = actComplexConds.length > 0 ? `AND ${actComplexConds.join(' AND ')}` : '';

  const [
    companyRows,
    lastUpdatedRows,
    riskLevelMetaRows,
    orgSummaryReport,
    jobClassificationRows,
    statsRows,
    overdueRows,
    complexAttentionRows,
    agentRows,
    aliasRows,
    levelSourceColRows,
    allRepRows,
  ] = await Promise.all([
    executeSql<{ name: string }>(`
      SELECT name
      FROM companies
      ORDER BY is_default DESC, id ASC
      LIMIT 1;
    `),
    executeSql<{
      last_updated_at: string | null;
      latest_jalali: string | null;
    }>(`
      SELECT
        MAX(ts)::text AS last_updated_at,
        (
          SELECT NULLIF(TRIM(assessment_date_jalali), '')
          FROM risk_assessments
          WHERE assessment_date IS NOT NULL
          ORDER BY assessment_date DESC, created_at DESC, id DESC
          LIMIT 1
        ) AS latest_jalali
      FROM (
        SELECT created_at AS ts FROM risk_assessments
        UNION ALL
        SELECT COALESCE(updated_at, created_at) AS ts FROM corrective_actions
        UNION ALL
        SELECT created_at AS ts FROM risk_factor_results
      ) t;
    `),
    executeSql<{
      rank: number | string;
      code: string;
      label_fa: string;
    }>(`
      SELECT rank, code, label_fa
      FROM risk_levels
      ORDER BY sort_order ASC, rank ASC;
    `),
    getOrgSummaryComplexReport({
      complexId: complexFilterId || null,
      allowedComplexIds: allowedIds,
    }),
    executeSql<{
      job_id: string;
      job_title: string;
      complex_id: string;
      complex_name: string;
      unit_id: string;
      unit_name: string;
      is_official: boolean;
      has_profile: boolean;
    }>(
      `
      SELECT
        ej.id AS job_id,
        ej.title AS job_title,
        ec.id AS complex_id,
        ec.name AS complex_name,
        eu.id AS unit_id,
        eu.name AS unit_name,
        COALESCE(ej.is_official, FALSE) AS is_official,
        EXISTS (
          SELECT 1
          FROM risk_assessments ra
          INNER JOIN risk_factor_results rfr ON rfr.assessment_id = ra.id
          WHERE ra.job_id = ej.id
            AND COALESCE(rfr.is_superseded, FALSE) = FALSE
        ) AS has_profile
      FROM exposure_jobs ej
      INNER JOIN exposure_units eu ON eu.id = ej.unit_id
      INNER JOIN exposure_complexes ec ON ec.id = ej.complex_id
      WHERE ej.is_active = TRUE
        AND ej.merged_into_job_id IS NULL
        AND eu.is_active = TRUE
        AND ec.is_active = TRUE
        ${ejComplexWhere}
      ORDER BY ec.name ASC, eu.name ASC, ej.title ASC;
    `,
      complexSqlParams
    ),
    executeSql<{
      high_risk_count: number | string;
      high_risk_without_action_count: number | string;
      in_progress_actions_count: number | string;
      pending_approval_actions_count: number | string;
    }>(
      `
      SELECT
        (
          SELECT COUNT(*)
          FROM vw_fact_risk fr
          WHERE fr.initial_level_rank >= 4
            AND fr.level_source <> 'catalog_default'
            ${complexSqlWhere}
        ) AS high_risk_count,
        (
          SELECT COUNT(*)
          FROM vw_fact_risk fr
          WHERE fr.initial_level_rank >= 4
            AND fr.level_source <> 'catalog_default'
            ${complexSqlWhere}
            AND NOT EXISTS (
              SELECT 1
              FROM vw_factor_action_links fal
              WHERE fal.factor_result_id = fr.factor_result_id
                AND fal.status_code <> 'rejected'
            )
        ) AS high_risk_without_action_count,
        (
          SELECT COUNT(*)
          FROM vw_fact_actions
          WHERE status_code = 'in_progress'
            ${actComplexWhere}
        ) AS in_progress_actions_count,
        (
          SELECT COUNT(*)
          FROM vw_fact_actions
          WHERE status_code IN ('proposed', 'approved')
            ${actComplexWhere}
        ) AS pending_approval_actions_count;
    `,
      complexSqlParams
    ),
    executeSql<{ overdue_count: number | string }>(
      `
      WITH latest_ra AS (
        SELECT DISTINCT ON (job_id)
          job_id,
          assessment_date
        FROM risk_assessments
        ORDER BY job_id, version DESC, id DESC
      )
      SELECT COUNT(*) AS overdue_count
      FROM latest_ra lra
      INNER JOIN exposure_jobs ej ON ej.id = lra.job_id
      INNER JOIN exposure_units eu ON eu.id = ej.unit_id
      INNER JOIN exposure_complexes ec ON ec.id = ej.complex_id
      WHERE lra.assessment_date IS NOT NULL
        AND lra.assessment_date < (CURRENT_DATE - INTERVAL '12 months')
        AND ej.is_active = TRUE
        AND ej.merged_into_job_id IS NULL
        AND eu.is_active = TRUE
        AND ec.is_active = TRUE
        ${ejComplexWhere};
    `,
      complexSqlParams
    ),
    executeSql<{
      complex_id: string;
      complex_name: string;
      total_risks: number | string;
      attention_risks: number | string;
    }>(
      `
      SELECT
        fr.complex_id,
        fr.complex_name,
        COUNT(*) FILTER (WHERE fr.initial_level_rank IS NOT NULL AND fr.level_source <> 'catalog_default') AS total_risks,
        COUNT(*) FILTER (WHERE fr.initial_level_rank >= 4 AND fr.level_source <> 'catalog_default') AS attention_risks
      FROM vw_fact_risk fr
      WHERE 1 = 1
        ${complexSqlWhere}
      GROUP BY fr.complex_id, fr.complex_name;
    `,
      complexSqlParams
    ),
    executeSql<{
      key: string;
      canonical_name: string;
    }>(`
      SELECT key, canonical_name
      FROM control_action_agent;
    `),
    executeSql<{
      agent_key: string;
      alias_norm: string;
    }>(`
      SELECT agent_key, alias_norm
      FROM control_action_alias;
    `),
    executeSql<{
      has_level_source: boolean;
    }>(`
      SELECT EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'risk_factor_results'
          AND column_name = 'level_source'
      ) AS has_level_source;
    `),
    fetchRepresentativeRfrRows(),
  ]);

  // --- Official View (Strictly org_summary_complex + exposure_jobs) ---
  let officialActive = 0;
  let nonOfficialActive = 0;
  let officialWithProfile = 0;
  let officialMissingProfile = 0;

  const missingByComplexMap = new Map<
    string,
    {
      complexId: string;
      complexName: string;
      count: number;
      unitsMap: Map<string, HomeMissingProfileUnitGroup>;
    }
  >();

  for (const job of jobClassificationRows) {
    if (job.is_official) {
      officialActive += 1;
      if (job.has_profile) {
        officialWithProfile += 1;
      } else {
        officialMissingProfile += 1;
        let cmpGroup = missingByComplexMap.get(job.complex_id);
        if (!cmpGroup) {
          cmpGroup = {
            complexId: job.complex_id,
            complexName: job.complex_name,
            count: 0,
            unitsMap: new Map(),
          };
          missingByComplexMap.set(job.complex_id, cmpGroup);
        }
        cmpGroup.count += 1;
        let unitGroup = cmpGroup.unitsMap.get(job.unit_id);
        if (!unitGroup) {
          unitGroup = {
            unitId: job.unit_id,
            unitName: job.unit_name,
            count: 0,
            jobTitles: [],
          };
          cmpGroup.unitsMap.set(job.unit_id, unitGroup);
        }
        unitGroup.count += 1;
        unitGroup.jobTitles.push(job.job_title);
      }
    } else {
      nonOfficialActive += 1;
    }
  }

  const missingProfilesByComplex: HomeMissingProfileComplexGroup[] = Array.from(
    missingByComplexMap.values()
  )
    .map((c) => ({
      complexId: c.complexId,
      complexName: c.complexName,
      count: c.count,
      units: Array.from(c.unitsMap.values()).sort((a, b) => {
        if (b.count !== a.count) return b.count - a.count;
        return a.unitName.localeCompare(b.unitName, 'fa');
      }),
    }))
    .sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.complexName.localeCompare(b.complexName, 'fa');
    });

  const officialTotals = complexFilterId
    ? orgSummaryReport.filteredTotals
    : orgSummaryReport.totals;

  const profileCoveragePercent =
    officialActive > 0
      ? Math.round((officialWithProfile / officialActive) * 1000) / 10
      : 0;

  const officialView: HomeOfficialViewDto = {
    source: 'org_summary_assessment',
    archiveSourceLabel: orgSummaryReport.archiveSourceLabel,
    complexFilterId: complexFilterId || null,
    totalRisks: officialTotals.risksTotal,
    acceptable: officialTotals.acceptable,
    low: officialTotals.low,
    medium: officialTotals.medium,
    levelSum: officialTotals.levelSum,
    levelSumDiff: officialTotals.levelSumDiff,
    acceptablePct: officialTotals.acceptablePct,
    lowPct: officialTotals.lowPct,
    mediumPct: officialTotals.mediumPct,
    complexCount: officialTotals.complexCount,
    complexes: orgSummaryReport.rows,
    archiveTotals: orgSummaryReport.archiveTotals,
    jobs: {
      officialActive,
      nonOfficialActive,
      officialWithProfile,
      officialMissingProfile,
      profileCoveragePercent,
    },
    missingProfilesByComplex,
    lastUpdatedAt: orgSummaryReport.lastUpdatedAt,
    lastEditedBy: orgSummaryReport.lastEditedBy,
    lastEditBatchId: orgSummaryReport.lastEditBatchId,
    recentEdits: orgSummaryReport.recentEdits,
  };

  // --- COHRA View (Strictly representative rows is_superseded = FALSE) ---
  const conflictMap = detectConflictingOelAgentKeys(
    allRepRows.map((r) => ({ factorName: r.factor_name, oel: r.oel }))
  );

  const allowedSet = allowedIds ? new Set(allowedIds) : null;
  const filteredReps = allRepRows.filter((r) => {
    if (allowedSet && !allowedSet.has(r.complex_id)) return false;
    if (complexFilterId && r.complex_id !== complexFilterId) return false;
    return true;
  });

  const rankCounter = new Map<number, number>();
  const highRiskFactorCounter = new Map<string, number>();
  const assessedUnitIds = new Set<string>();
  const assessedComplexIds = new Set<string>();

  let assessedCount = 0;
  let unassessedCount = 0;
  let aboveOelCount = 0;
  let nearOelCount = 0;
  let nonCohraCount = 0;
  let missingMeasurementCount = 0;
  let unknownAgentOrMissingOelCount = 0;
  let oelSuspectCount = 0;
  const suspectByRule = new Map<OelSuspectRuleKey, number>();
  const ratioCandidates: HomeCohraTopRatioItem[] = [];

  for (const r of filteredReps) {
    const rankNum = toNullableNum(r.initial_level_rank);
    const isAssessed = rankNum !== null && r.level_source !== 'catalog_default';

    // OEL suspect check runs dynamically on all representative rows (zero DB mutation!)
    const suspect = classifyOelSuspect(
      {
        factorName: r.factor_name,
        oel: r.oel,
        unitOfMeasure: r.unit_of_measure,
        measuredText: r.measured_text,
      },
      conflictMap
    );
    if (suspect.isSuspect && suspect.ruleKey) {
      oelSuspectCount += 1;
      suspectByRule.set(suspect.ruleKey, (suspectByRule.get(suspect.ruleKey) || 0) + 1);
    }

    if (isAssessed && rankNum !== null) {
      assessedCount += 1;
      assessedComplexIds.add(r.complex_id);
      assessedUnitIds.add(r.unit_name);
      rankCounter.set(rankNum, (rankCounter.get(rankNum) || 0) + 1);

      if (rankNum >= 4) {
        highRiskFactorCounter.set(
          r.factor_name,
          (highRiskFactorCounter.get(r.factor_name) || 0) + 1
        );
        const oelGroup = classifyHighRiskOelGroup({
          measuredValue: r.measured_value,
          oel: r.oel,
        });
        if (oelGroup === 'above_oel') {
          aboveOelCount += 1;
        } else {
          nearOelCount += 1;
        }

        const mv = toNullableNum(r.measured_value);
        const oel = toNullableNum(r.oel);
        if (mv !== null && mv > 0 && oel !== null && oel > 0) {
          ratioCandidates.push({
            factorResultId: toNum(r.factor_result_id),
            complexId: r.complex_id,
            complexName: r.complex_name,
            unitName: r.unit_name,
            jobTitle: r.job_title,
            factorName: r.factor_name,
            category: r.category,
            measuredValue: mv,
            oel,
            unitOfMeasure: r.unit_of_measure || null,
            ratio: Math.round((mv / oel) * 100) / 100,
            levelRank: rankNum,
            oelGroup,
          });
        }
      }
    } else {
      unassessedCount += 1;
      const bucket = classifyUnassessedBucket({
        category: r.category,
        measuredValue: r.measured_value,
        oel: r.oel,
      });
      if (bucket === 'non_cohra_category') nonCohraCount += 1;
      else if (bucket === 'missing_measurement') missingMeasurementCount += 1;
      else unknownAgentOrMissingOelCount += 1;
    }
  }

  ratioCandidates.sort((a, b) => {
    if (b.ratio !== a.ratio) return b.ratio - a.ratio;
    if (b.levelRank !== a.levelRank) return b.levelRank - a.levelRank;
    return a.factorName.localeCompare(b.factorName, 'fa');
  });

  const portfolioNormalized = normalizeRiskLevelsSummary(
    Array.from(rankCounter.entries()).map(([rank, count]) => ({ rank, count })),
    riskLevelMetaRows.map((m) => ({
      rank: toNum(m.rank),
      code: m.code,
      labelFa: m.label_fa,
    }))
  );

  // Enforce required explicit COHRA labels: ناچیز / پایین / متوسط / بالا / خیلی بالا
  const explicitLevelLabels: Record<number, string> = {
    1: 'ناچیز',
    2: 'پایین',
    3: 'متوسط',
    4: 'بالا',
    5: 'خیلی بالا',
  };
  const cohraLevels: HomePortfolioSegment[] = portfolioNormalized.levels.map((seg) => ({
    ...seg,
    labelFa: explicitLevelLabels[seg.rank] || seg.labelFa,
  }));

  const highRiskTotal = aboveOelCount + nearOelCount;
  const aboveOelPercent =
    highRiskTotal > 0 ? Math.round((aboveOelCount / highRiskTotal) * 1000) / 10 : 0;
  const nearOelPercent =
    highRiskTotal > 0 ? Math.round((nearOelCount / highRiskTotal) * 1000) / 10 : 0;

  const cohraCoveragePercent =
    filteredReps.length > 0
      ? Math.round((assessedCount / filteredReps.length) * 1000) / 10
      : 0;

  const suspectSummaryByRule = (Object.keys(OEL_SUSPECT_RULES) as OelSuspectRuleKey[])
    .map((ruleKey) => ({
      ruleKey,
      labelFa: OEL_SUSPECT_RULES[ruleKey].labelFa,
      count: suspectByRule.get(ruleKey) || 0,
    }))
    .filter((item) => item.count > 0);

  const cohraView: HomeCohraViewDto = {
    source: 'vw_fact_risk',
    subtitleFa: COHRA_VIEW_SUBTITLE_FA,
    totalRepresentatives: filteredReps.length,
    assessedCount,
    unassessedCount,
    coveragePercent: cohraCoveragePercent,
    levels: cohraLevels,
    highRiskSplit: {
      total: highRiskTotal,
      aboveOelCount,
      nearOelCount,
      aboveOelPercent,
      nearOelPercent,
    },
    topRatioQueue: ratioCandidates.slice(0, 10),
    unassessedBreakdown: {
      nonCohraCategory: {
        count: nonCohraCount,
        labelFa: 'ارگونومیک / روانی / بیولوژیکی (در روش COHRA نمره ER/HR ندارند و در ارزیابی رسمی سازمان پوشش داده می‌شوند)',
      },
      missingMeasurement: {
        count: missingMeasurementCount,
        labelFa: 'عوامل فیزیکی / شیمیایی بدون مقدار اندازه‌گیری',
      },
      unknownAgentOrMissingOel: {
        count: unknownAgentOrMissingOelCount,
        labelFa: 'عامل ناشناخته (فاقد کلید کاتالوگ/HR) یا بدون حد مجاز (OEL)',
      },
    },
    oelSuspect: {
      count: oelSuspectCount,
      summaryByRule: suspectSummaryByRule,
      bannerMessage:
        oelSuspectCount > 0
          ? `${formatFaInt(oelSuspectCount)} ردیف با حد مجاز در دست بازبینی؛ ریسک این ردیف‌ها ممکن است کمتر از واقع محاسبه شده باشد.`
          : null,
    },
  };

  // --- Legacy compatibility fields (maintained for App shell / existing badges) ---
  const hasLevelSourceColumn = Boolean(levelSourceColRows[0]?.has_level_source);
  const levelSourceWarning = buildLevelSourceWarningBanner({
    hasLevelSourceColumn,
    catalogDefaultCount: unassessedCount,
  });

  const totalUnitsSet = new Set<string>();
  for (const job of jobClassificationRows) {
    totalUnitsSet.add(job.unit_id);
  }
  const totalJobsLegacy = jobClassificationRows.length;
  const assessedJobsLegacy = jobClassificationRows.filter((j) => j.has_profile).length;
  const totalUnitsLegacy = totalUnitsSet.size;
  const assessedUnitsLegacy = Math.min(totalUnitsLegacy, assessedUnitIds.size);
  const unassessedUnitsLegacy = Math.max(0, totalUnitsLegacy - assessedUnitsLegacy);
  const coveragePercentLegacy =
    totalJobsLegacy > 0 ? Math.round((assessedJobsLegacy / totalJobsLegacy) * 1000) / 10 : 0;

  const statRow = statsRows[0];
  const overdueCount = toNum(overdueRows[0]?.overdue_count);

  const complexAttentionShare = buildComplexAttentionShare(
    complexAttentionRows.map((r) => ({
      complexId: r.complex_id,
      complexName: r.complex_name,
      totalRisks: toNum(r.total_risks),
      attentionRisks: toNum(r.attention_risks),
    }))
  );

  const topHighRiskFactors = aggregateTopHighRiskFactors(
    Array.from(highRiskFactorCounter.entries()).map(([factorName, count]) => ({
      factorName,
      count,
    })),
    agentRows.map((a) => ({
      key: a.key,
      canonicalName: a.canonical_name,
    })),
    aliasRows.map((al) => ({
      agentKey: al.agent_key,
      aliasNorm: al.alias_norm,
    })),
    6
  );

  const summary: HomeSummaryDto = {
    companyName:
      companyRows[0]?.name || 'پالایشگاه بندر امام خمینی (BIPC)',
    lastUpdatedAt:
      orgSummaryReport.lastUpdatedAt || lastUpdatedRows[0]?.last_updated_at || null,
    lastUpdatedJalali: lastUpdatedRows[0]?.latest_jalali || null,
    levelSourceWarning,
    portfolio: {
      totalRisks: portfolioNormalized.totalRisks,
      assessedComplexesCount: assessedComplexIds.size,
      levels: cohraLevels,
    },
    jobProgress: {
      assessedJobs: assessedJobsLegacy,
      totalJobs: totalJobsLegacy,
      coveragePercent: coveragePercentLegacy,
      assessedUnits: assessedUnitsLegacy,
      totalUnits: totalUnitsLegacy,
      unassessedUnits: unassessedUnitsLegacy,
    },
    stats: {
      highRiskCount: toNum(statRow?.high_risk_count),
      highRiskWithoutActionCount: toNum(statRow?.high_risk_without_action_count),
      inProgressActionsCount: toNum(statRow?.in_progress_actions_count),
      pendingApprovalActionsCount: toNum(statRow?.pending_approval_actions_count),
      overdueWorksheetsCount: overdueCount,
    },
    complexAttentionShare,
    topHighRiskFactors,
    officialView,
    cohraView,
    generatedAt: new Date().toISOString(),
  };

  cachedHomeSummaryByComplex.set(cacheKey, {
    data: summary,
    expiresAt: now + HOME_SUMMARY_CACHE_TTL_MS,
  });

  return summary;
}

