import { executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { normalizeLibraryAgentName } from './correctiveActionSuggestionsService.ts';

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

let cachedHomeSummary: {
  data: HomeSummaryDto;
  expiresAt: number;
} | null = null;

export function invalidateHomeSummaryCache(): void {
  cachedHomeSummary = null;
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

export async function getHomeSummary(options?: {
  bypassCache?: boolean;
}): Promise<HomeSummaryDto> {
  const now = Date.now();
  if (!options?.bypassCache && cachedHomeSummary && cachedHomeSummary.expiresAt > now) {
    return cachedHomeSummary.data;
  }

  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const [
    companyRows,
    lastUpdatedRows,
    rankCountRows,
    riskLevelMetaRows,
    orgProgressRows,
    statsRows,
    overdueRows,
    complexAttentionRows,
    highRiskFactorRows,
    agentRows,
    aliasRows,
    levelSourceColRows,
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
      cnt: number | string;
    }>(`
      SELECT
        initial_level_rank AS rank,
        COUNT(*) AS cnt
      FROM vw_fact_risk
      WHERE initial_level_rank IS NOT NULL
        AND level_source <> 'catalog_default'
      GROUP BY initial_level_rank;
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
    executeSql<{
      total_jobs: number | string;
      assessed_jobs: number | string;
      total_units: number | string;
      assessed_units: number | string;
      assessed_complexes: number | string;
    }>(`
      SELECT
        (SELECT COUNT(DISTINCT job_id) FROM vw_dim_org) AS total_jobs,
        (SELECT COUNT(DISTINCT job_id) FROM vw_fact_risk WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default') AS assessed_jobs,
        (SELECT COUNT(DISTINCT unit_id) FROM vw_dim_org) AS total_units,
        (SELECT COUNT(DISTINCT unit_id) FROM vw_fact_risk WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default') AS assessed_units,
        (SELECT COUNT(DISTINCT complex_id) FROM vw_fact_risk WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default') AS assessed_complexes;
    `),
    executeSql<{
      high_risk_count: number | string;
      high_risk_without_action_count: number | string;
      in_progress_actions_count: number | string;
      pending_approval_actions_count: number | string;
    }>(`
      SELECT
        (
          SELECT COUNT(*)
          FROM vw_fact_risk fr
          WHERE fr.initial_level_rank >= 4
            AND fr.level_source <> 'catalog_default'
        ) AS high_risk_count,
        (
          SELECT COUNT(*)
          FROM vw_fact_risk fr
          WHERE fr.initial_level_rank >= 4
            AND fr.level_source <> 'catalog_default'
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
        ) AS in_progress_actions_count,
        (
          SELECT COUNT(*)
          FROM vw_fact_actions
          WHERE status_code IN ('proposed', 'approved')
        ) AS pending_approval_actions_count;
    `),
    executeSql<{ overdue_count: number | string }>(`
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
        AND eu.is_active = TRUE
        AND ec.is_active = TRUE;
    `),
    executeSql<{
      complex_id: string;
      complex_name: string;
      total_risks: number | string;
      attention_risks: number | string;
    }>(`
      SELECT
        complex_id,
        complex_name,
        COUNT(*) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default') AS total_risks,
        COUNT(*) FILTER (WHERE initial_level_rank >= 4 AND level_source <> 'catalog_default') AS attention_risks
      FROM vw_fact_risk
      GROUP BY complex_id, complex_name;
    `),
    executeSql<{
      factor_name: string;
      cnt: number | string;
    }>(`
      SELECT factor_name, COUNT(*) AS cnt
      FROM vw_fact_risk
      WHERE initial_level_rank >= 4
        AND level_source <> 'catalog_default'
      GROUP BY factor_name;
    `),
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
  ]);

  const hasLevelSourceColumn = Boolean(levelSourceColRows[0]?.has_level_source);
  let catalogDefaultCount = 0;
  if (hasLevelSourceColumn) {
    const defaultCountRows = await executeSql<{ cnt: number | string }>(`
      SELECT COUNT(*) AS cnt
      FROM vw_fact_risk
      WHERE level_source = 'catalog_default';
    `);
    catalogDefaultCount = toNum(defaultCountRows[0]?.cnt, 0);
  }
  const levelSourceWarning = buildLevelSourceWarningBanner({
    hasLevelSourceColumn,
    catalogDefaultCount,
  });

  const portfolioNormalized = normalizeRiskLevelsSummary(
    rankCountRows.map((r) => ({ rank: toNum(r.rank), count: toNum(r.cnt) })),
    riskLevelMetaRows.map((m) => ({
      rank: toNum(m.rank),
      code: m.code,
      labelFa: m.label_fa,
    }))
  );

  const orgRow = orgProgressRows[0];
  const totalJobs = toNum(orgRow?.total_jobs);
  const assessedJobs = Math.min(totalJobs, toNum(orgRow?.assessed_jobs));
  const totalUnits = toNum(orgRow?.total_units);
  const assessedUnits = Math.min(totalUnits, toNum(orgRow?.assessed_units));
  const unassessedUnits = Math.max(0, totalUnits - assessedUnits);
  const coveragePercent =
    totalJobs > 0 ? Math.round((assessedJobs / totalJobs) * 1000) / 10 : 0;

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
    highRiskFactorRows.map((r) => ({
      factorName: r.factor_name,
      count: toNum(r.cnt),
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
    lastUpdatedAt: lastUpdatedRows[0]?.last_updated_at || null,
    lastUpdatedJalali: lastUpdatedRows[0]?.latest_jalali || null,
    levelSourceWarning,
    portfolio: {
      totalRisks: portfolioNormalized.totalRisks,
      assessedComplexesCount: toNum(orgRow?.assessed_complexes),
      levels: portfolioNormalized.levels,
    },
    jobProgress: {
      assessedJobs,
      totalJobs,
      coveragePercent,
      assessedUnits,
      totalUnits,
      unassessedUnits,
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
    generatedAt: new Date().toISOString(),
  };

  cachedHomeSummary = {
    data: summary,
    expiresAt: now + HOME_SUMMARY_CACHE_TTL_MS,
  };

  return summary;
}
