import { executeSql, type SqlParam } from '../db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import {
  evaluateRulesForRiskRowFromDb,
  loadActiveControlRulesFromDb,
  normalizeActionStatusCode,
} from '../services/correctiveActionRulesEngine.ts';
import {
  TOP_PRIORITY_SORT_LABEL_FA,
  getTopPrioritySqlOrderClause,
} from '../services/riskPriorityRanking.ts';
import {
  normalizeMcdmWeights,
  rankPriorityRiskRowsMcdm,
} from '../services/mcdmEngine.ts';
import type {
  AgentGroupRowsResponse,
  AgentGroupsResponse,
  AgentRiskGroupSummary,
  CorrectiveActionItem,
  CorrectiveActionScopeType,
  FiveHazardCategory,
  McdmCriterionKey,
  RiskMapCellCount,
  RiskMapComplexGroup,
  RiskMapResponse,
  RiskMapUnitRow,
  RiskRowDetailResponse,
  RiskRowListItem,
  TopPriorityMethod,
  TopPriorityRiskResponse,
} from '../types.ts';
import { hydrateActionItem } from './correctiveActionsService.ts';

export const TOP_PRIORITY_MCDM_LABEL_FA =
  'اولویت‌بندی چندمعیاره (MCDM: کاهش ریسک، سلسله‌مراتب کنترل، افراد در معرض، امکان‌پذیری، سرعت و هزینه)';

const FIVE_CATEGORIES: readonly FiveHazardCategory[] = [
  'physical',
  'chemical',
  'ergonomic',
  'biological',
  'psychosocial',
];

const CATEGORY_LABEL_FA: Record<FiveHazardCategory, string> = {
  physical: 'فیزیکی',
  chemical: 'شیمیایی',
  ergonomic: 'ارگونومیک',
  biological: 'زیستی',
  psychosocial: 'روانی',
};

function toFiveCategory(raw?: string | null): FiveHazardCategory {
  if (
    raw === 'physical' ||
    raw === 'chemical' ||
    raw === 'ergonomic' ||
    raw === 'biological' ||
    raw === 'psychosocial'
  ) {
    return raw;
  }
  return 'physical';
}

function emptyCategoryMap(): Record<FiveHazardCategory, RiskMapCellCount> {
  return {
    physical: { high: 0, total: 0 },
    chemical: { high: 0, total: 0 },
    ergonomic: { high: 0, total: 0 },
    biological: { high: 0, total: 0 },
    psychosocial: { high: 0, total: 0 },
  };
}

function normalizeAgentKeySqlSafe(name: string): string {
  return name
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

async function ensureReady(): Promise<void> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();
}

export interface AgentGroupFilterParams {
  search?: string;
  riskLevel?: 'all' | 'high' | 'moderate';
  category?: 'all' | FiveHazardCategory;
  complexId?: string;
  allowedComplexIds?: string[] | null;
  unitId?: string;
  withoutActionOnly?: boolean;
  page?: number;
  pageSize?: number;
}

function buildAgentRiskWhereClause(
  filters: AgentGroupFilterParams,
  alias = 'fr'
): { clause: string; params: SqlParam[] } {
  const p = alias ? `${alias}.` : '';
  const conds: string[] = [];
  const params: SqlParam[] = [];
  let idx = 1;

  if (filters.category && filters.category !== 'all') {
    conds.push(`${p}category = $${idx++}`);
    params.push(filters.category);
  }
  if (filters.riskLevel === 'high') {
    conds.push(`${p}initial_level_rank >= 4`);
  } else if (filters.riskLevel === 'moderate') {
    conds.push(`${p}initial_level_rank = 3`);
  }
  if (filters.complexId) {
    conds.push(`${p}complex_id = $${idx++}`);
    params.push(filters.complexId);
  }
  if (Array.isArray(filters.allowedComplexIds)) {
    if (filters.allowedComplexIds.length === 0) {
      conds.push('1 = 0');
    } else {
      conds.push(`${p}complex_id = ANY($${idx++}::text[])`);
      params.push(filters.allowedComplexIds as unknown as SqlParam);
    }
  }
  if (filters.unitId) {
    conds.push(`${p}unit_id = $${idx++}`);
    params.push(filters.unitId);
  }
  if (filters.withoutActionOnly) {
    conds.push(
      `NOT EXISTS (SELECT 1 FROM vw_factor_action_links fal WHERE fal.factor_result_id = ${p}factor_result_id AND fal.status_code <> 'rejected')`
    );
  }
  const searchClean = (filters.search || '').trim();
  if (searchClean) {
    conds.push(
      `(${p}factor_name ILIKE $${idx} OR ${p}job_title ILIKE $${idx} OR ${p}unit_name ILIKE $${idx} OR ${p}complex_name ILIKE $${idx})`
    );
    params.push(`%${searchClean}%`);
    idx++;
  }

  return {
    clause: conds.length > 0 ? `WHERE ${conds.join(' AND ')}` : '',
    params,
  };
}

function mapRiskRowItem(r: {
  factor_result_id: number | string;
  job_id: string;
  job_title: string;
  unit_id: string;
  unit_name: string;
  complex_id: string;
  complex_name: string;
  category: string;
  factor_key: string;
  factor_name: string;
  initial_er: number | null;
  initial_hr: number | null;
  initial_score: string | number | null;
  initial_level_rank: number | null;
  initial_level_fa: string;
  level_source?: string | null;
  level_basis?: string | null;
  worker_count: number | string;
  measured_value: string | number | null;
  measured_text: string | null;
  oel: string | number | null;
  unit_of_measure: string | null;
  exposure_to_oel_ratio: string | number | null;
  actions_count?: number | string | null;
  latest_status_code?: string | null;
}): RiskRowListItem {
  const category = toFiveCategory(r.category);
  const actionsCount = Number(r.actions_count ?? 0);
  const rawRank =
    r.initial_level_rank !== null && r.initial_level_rank !== undefined
      ? Number(r.initial_level_rank)
      : null;
  return {
    factorResultId: Number(r.factor_result_id),
    jobId: r.job_id,
    jobTitle: r.job_title,
    unitId: r.unit_id,
    unitName: r.unit_name,
    complexId: r.complex_id,
    complexName: r.complex_name,
    category,
    categoryLabelFa: CATEGORY_LABEL_FA[category],
    factorKey: r.factor_key,
    factorName: r.factor_name,
    initialEr: r.initial_er !== null && r.initial_er !== undefined ? Number(r.initial_er) : null,
    initialHr: r.initial_hr !== null && r.initial_hr !== undefined ? Number(r.initial_hr) : null,
    initialScore:
      r.initial_score !== null && r.initial_score !== undefined ? Number(r.initial_score) : null,
    initialLevelRank:
      rawRank !== null && Number.isFinite(rawRank)
        ? (Math.min(5, Math.max(1, rawRank)) as 1 | 2 | 3 | 4 | 5)
        : null,
    initialLevelFa: r.initial_level_fa || 'ارزیابی‌نشده',
    levelSource:
      r.level_source === 'measured' ||
      r.level_source === 'imported' ||
      r.level_source === 'manual' ||
      r.level_source === 'catalog_default'
        ? r.level_source
        : undefined,
    levelBasis: r.level_basis ?? null,
    workerCount: Number(r.worker_count) || 1,
    measuredValue:
      r.measured_value !== null && r.measured_value !== undefined
        ? Number(r.measured_value)
        : null,
    measuredText: r.measured_text,
    oel: r.oel !== null && r.oel !== undefined ? Number(r.oel) : null,
    unitOfMeasure: r.unit_of_measure,
    exposureToOelRatio:
      r.exposure_to_oel_ratio !== null && r.exposure_to_oel_ratio !== undefined
        ? Number(r.exposure_to_oel_ratio)
        : null,
    hasAction: actionsCount > 0,
    actionsCount,
    latestActionStatusCode: r.latest_status_code
      ? normalizeActionStatusCode(r.latest_status_code, null)
      : null,
  };
}

// ============================================================================
// 1. RISK MAP (Unit × Hazard Category, aggregated server-side)
// ============================================================================

export async function getRiskMapData(allowedComplexIds?: string[] | null): Promise<RiskMapResponse> {
  await ensureReady();
  const startedAt = performance.now();

  const hasScope = Array.isArray(allowedComplexIds);
  const scopeParams: SqlParam[] = hasScope && allowedComplexIds.length > 0
    ? [allowedComplexIds as unknown as SqlParam]
    : [];
  const complexScopeSql = hasScope
    ? allowedComplexIds.length === 0
      ? `AND 1 = 0`
      : `AND id = ANY($1::text[])`
    : '';
  const unitScopeSql = hasScope
    ? allowedComplexIds.length === 0
      ? `AND 1 = 0`
      : `AND c.id = ANY($1::text[])`
    : '';
  const factScopeSql = hasScope
    ? allowedComplexIds.length === 0
      ? `WHERE 1 = 0`
      : `WHERE complex_id = ANY($1::text[])`
    : '';
  const unmappedScopeSql = hasScope
    ? allowedComplexIds.length === 0
      ? `AND 1 = 0`
      : `AND complex_id = ANY($1::text[])`
    : '';

  const [complexRows, unitStatsRows, catAggRows, unmappedRows] = await Promise.all([
    executeSql<{ id: string; name: string; theme_color: string }>(
      `
      SELECT id, name, theme_color
      FROM exposure_complexes
      WHERE is_active = TRUE
        ${complexScopeSql}
      ORDER BY name ASC;
    `,
      scopeParams
    ),
    executeSql<{
      unit_id: string;
      unit_name: string;
      complex_id: string;
      complex_name: string;
      total_jobs: string | number;
      assessed_jobs: string | number;
    }>(
      `
      SELECT
        u.id AS unit_id,
        u.name AS unit_name,
        c.id AS complex_id,
        c.name AS complex_name,
        COUNT(DISTINCT j.id)::int AS total_jobs,
        COUNT(DISTINCT fr.job_id)::int AS assessed_jobs
      FROM exposure_units u
      INNER JOIN exposure_complexes c ON c.id = u.complex_id
      LEFT JOIN exposure_jobs j ON j.unit_id = u.id AND j.is_active = TRUE
      LEFT JOIN vw_fact_risk fr ON fr.job_id = j.id
      WHERE u.is_active = TRUE
        AND c.is_active = TRUE
        ${unitScopeSql}
      GROUP BY u.id, u.name, c.id, c.name
      ORDER BY c.name ASC, u.name ASC;
    `,
      scopeParams
    ),
    executeSql<{
      unit_id: string;
      category: string;
      high_count: string | number;
      total_count: string | number;
    }>(
      `
      SELECT
        unit_id,
        category,
        COUNT(*) FILTER (WHERE initial_level_rank >= 4)::int AS high_count,
        COUNT(*)::int AS total_count
      FROM vw_fact_risk
      ${factScopeSql}
      GROUP BY unit_id, category;
    `,
      scopeParams
    ),
    executeSql<{ cnt: string | number }>(
      `
      SELECT COUNT(*)::int AS cnt
      FROM vw_fact_risk
      WHERE (category IS NULL
         OR category NOT IN ('physical', 'chemical', 'ergonomic', 'biological', 'psychosocial'))
        ${unmappedScopeSql};
    `,
      scopeParams
    ),
  ]);

  const cellMap = new Map<string, Record<FiveHazardCategory, RiskMapCellCount>>();
  for (const r of catAggRows) {
    if (!r.unit_id) continue;
    let mapForUnit = cellMap.get(r.unit_id);
    if (!mapForUnit) {
      mapForUnit = emptyCategoryMap();
      cellMap.set(r.unit_id, mapForUnit);
    }
    const cat = toFiveCategory(r.category);
    mapForUnit[cat] = {
      high: Number(r.high_count) || 0,
      total: Number(r.total_count) || 0,
    };
  }

  const complexBucket = new Map<string, RiskMapComplexGroup>();
  for (const c of complexRows) {
    complexBucket.set(c.id, {
      complexId: c.id,
      complexName: c.name,
      themeColor: c.theme_color || 'teal',
      totalUnits: 0,
      assessedUnitsCount: 0,
      unassessedUnitsCount: 0,
      totalJobs: 0,
      assessedJobs: 0,
      hasAssessments: false,
      categories: emptyCategoryMap(),
      totalHigh: 0,
      totalFactors: 0,
      units: [],
    });
  }

  let totalUnits = 0;
  let assessedUnitsCount = 0;
  let unassessedUnitsCount = 0;
  let totalJobs = 0;
  let assessedJobs = 0;
  let totalRiskRows = 0;
  let totalHighRows = 0;

  for (const u of unitStatsRows) {
    const categories = cellMap.get(u.unit_id) || emptyCategoryMap();
    let unitHigh = 0;
    let unitTotal = 0;
    for (const cat of FIVE_CATEGORIES) {
      unitHigh += categories[cat].high;
      unitTotal += categories[cat].total;
    }
    const unitAssessedJobs = Number(u.assessed_jobs) || 0;
    const unitTotalJobs = Number(u.total_jobs) || 0;
    const hasAssessments = unitTotal > 0 || unitAssessedJobs > 0;

    const unitRow: RiskMapUnitRow = {
      unitId: u.unit_id,
      unitName: u.unit_name,
      complexId: u.complex_id,
      complexName: u.complex_name,
      totalJobs: unitTotalJobs,
      assessedJobs: unitAssessedJobs,
      hasAssessments,
      categories,
      totalHigh: unitHigh,
      totalFactors: unitTotal,
    };

    totalUnits += 1;
    if (hasAssessments) assessedUnitsCount += 1;
    else unassessedUnitsCount += 1;
    totalJobs += unitTotalJobs;
    assessedJobs += unitAssessedJobs;
    totalRiskRows += unitTotal;
    totalHighRows += unitHigh;

    const grp = complexBucket.get(u.complex_id);
    if (grp) {
      grp.totalUnits += 1;
      if (hasAssessments) grp.assessedUnitsCount += 1;
      else grp.unassessedUnitsCount += 1;
      grp.totalJobs += unitTotalJobs;
      grp.assessedJobs += unitAssessedJobs;
      grp.totalHigh += unitHigh;
      grp.totalFactors += unitTotal;
      if (hasAssessments) grp.hasAssessments = true;
      for (const cat of FIVE_CATEGORIES) {
        grp.categories[cat].high += categories[cat].high;
        grp.categories[cat].total += categories[cat].total;
      }
      grp.units.push(unitRow);
    }
  }

  const complexes = Array.from(complexBucket.values())
    .map((c) => {
      // Assessed units first (sorted by highest risk), unassessed units at the bottom
      c.units.sort((a, b) => {
        if (a.hasAssessments !== b.hasAssessments) return a.hasAssessments ? -1 : 1;
        if (b.totalHigh !== a.totalHigh) return b.totalHigh - a.totalHigh;
        if (b.totalFactors !== a.totalFactors) return b.totalFactors - a.totalFactors;
        return a.unitName.localeCompare(b.unitName, 'fa');
      });
      return c;
    })
    .sort((a, b) => {
      if (a.hasAssessments !== b.hasAssessments) return a.hasAssessments ? -1 : 1;
      if (b.totalHigh !== a.totalHigh) return b.totalHigh - a.totalHigh;
      return a.complexName.localeCompare(b.complexName, 'fa');
    });

  const queryDurationMs = Math.round((performance.now() - startedAt) * 100) / 100;

  return {
    complexes,
    summary: {
      totalComplexes: complexes.length,
      totalUnits,
      assessedUnitsCount,
      unassessedUnitsCount,
      totalJobs,
      assessedJobs,
      totalRiskRows,
      totalHighRows,
      unmappedCategoriesCount: Number(unmappedRows[0]?.cnt ?? 0),
      queryDurationMs,
    },
  };
}

// ============================================================================
// 2. TOP 10 PRIORITY RISK ROWS (Excludes approved / in_progress actions)
// ============================================================================

export async function getTopPriorityRiskRows(
  limit = 10,
  method: TopPriorityMethod = 'simple',
  allowedComplexIds?: string[] | null
): Promise<TopPriorityRiskResponse> {
  await ensureReady();
  const safeLimit = Math.min(25, Math.max(1, Number(limit) || 10));
  const activeMethod: TopPriorityMethod = method === 'mcdm' ? 'mcdm' : 'simple';
  const orderSql = getTopPrioritySqlOrderClause('fr');

  const topParams: SqlParam[] = [];
  let scopeClause = '';
  if (Array.isArray(allowedComplexIds)) {
    if (allowedComplexIds.length === 0) {
      return {
        items: [],
        sortCriteriaLabel: activeMethod === 'mcdm' ? TOP_PRIORITY_MCDM_LABEL_FA : TOP_PRIORITY_SORT_LABEL_FA,
        method: activeMethod,
      };
    }
    topParams.push(allowedComplexIds as unknown as SqlParam);
    scopeClause = `AND fr.complex_id = ANY($${topParams.length}::text[])`;
  }
  const limitPlaceholder = activeMethod === 'simple' ? `LIMIT $${topParams.length + 1}` : 'LIMIT 1500';
  if (activeMethod === 'simple') {
    topParams.push(safeLimit);
  }

  const rows = await executeSql<{
    factor_result_id: number;
    job_id: string;
    job_title: string;
    unit_id: string;
    unit_name: string;
    complex_id: string;
    complex_name: string;
    category: string;
    factor_key: string;
    factor_name: string;
    initial_er: number | null;
    initial_hr: number | null;
    initial_score: string | number | null;
    initial_level_rank: number | null;
    initial_level_fa: string;
    level_source: string | null;
    level_basis: string | null;
    worker_count: number;
    measured_value: string | number | null;
    measured_text: string | null;
    oel: string | number | null;
    unit_of_measure: string | null;
    exposure_to_oel_ratio: string | number | null;
    hazard_code: string | null;
    actions_count: number;
    latest_status_code: string | null;
  }>(
    `
    SELECT
      fr.factor_result_id,
      fr.job_id,
      fr.job_title,
      fr.unit_id,
      fr.unit_name,
      fr.complex_id,
      fr.complex_name,
      fr.category,
      fr.factor_key,
      fr.factor_name,
      fr.initial_er,
      fr.initial_hr,
      fr.initial_score,
      fr.initial_level_rank,
      fr.initial_level_fa,
      fr.level_source,
      fr.level_basis,
      fr.worker_count,
      fr.measured_value,
      fr.measured_text,
      fr.oel,
      fr.unit_of_measure,
      fr.exposure_to_oel_ratio,
      fr.hazard_code,
      COALESCE(act.actions_count, 0)::int AS actions_count,
      act.latest_status_code
    FROM vw_fact_risk fr
    LEFT JOIN LATERAL (
      SELECT
        COUNT(DISTINCT fal.action_id) FILTER (WHERE fal.status_code <> 'rejected')::int AS actions_count,
        MAX(fal.status_code) FILTER (WHERE fal.status_code <> 'rejected') AS latest_status_code
      FROM vw_factor_action_links fal
      WHERE fal.factor_result_id = fr.factor_result_id
    ) act ON TRUE
    WHERE fr.initial_level_rank IS NOT NULL
      AND fr.level_source <> 'catalog_default'
      ${scopeClause}
      AND NOT EXISTS (
        SELECT 1
        FROM vw_factor_action_links fal
        WHERE fal.factor_result_id = fr.factor_result_id
          AND fal.status_code IN ('approved', 'in_progress')
      )
    ORDER BY ${orderSql}
    ${limitPlaceholder};
    `,
    topParams
  );

  if (activeMethod === 'simple') {
    return {
      items: rows.map(mapRiskRowItem),
      sortCriteriaLabel: TOP_PRIORITY_SORT_LABEL_FA,
      method: 'simple',
    };
  }

  const weightRows = await executeSql<{ criterion_key: string; weight: string | number }>(`
    SELECT criterion_key, weight FROM mcdm_weight;
  `);
  const rawWeights: Partial<Record<McdmCriterionKey, number>> = {};
  for (const wr of weightRows) {
    rawWeights[wr.criterion_key as McdmCriterionKey] = Number(wr.weight);
  }
  const normalizedWeights = normalizeMcdmWeights(rawWeights);

  const mappedWithHazard = rows.map((r) => ({
    ...mapRiskRowItem(r),
    hazardCode: r.hazard_code,
  }));

  const mcdmRanked = rankPriorityRiskRowsMcdm(mappedWithHazard, normalizedWeights)
    .slice(0, safeLimit)
    .map(({ hazardCode: _hc, ...rest }) => rest);

  return {
    items: mcdmRanked,
    sortCriteriaLabel: TOP_PRIORITY_MCDM_LABEL_FA,
    method: 'mcdm',
  };
}

// ============================================================================
// 3. AGENT-GROUPED RISK LIST (Server-side filtering, aggregation & pagination)
// ============================================================================

export async function listAgentRiskGroups(
  filters: AgentGroupFilterParams
): Promise<AgentGroupsResponse> {
  await ensureReady();
  const page = Math.max(1, Number(filters.page) || 1);
  const pageSize = Math.min(50, Math.max(5, Number(filters.pageSize) || 15));
  const offset = (page - 1) * pageSize;

  const { clause, params } = buildAgentRiskWhereClause(filters, 'fr');
  const limitParamIdx = params.length + 1;
  const offsetParamIdx = params.length + 2;

  const [countRows, groupRows] = await Promise.all([
    executeSql<{ total_groups: string | number; total_rows: string | number }>(
      `
      WITH filtered AS (
        SELECT fr.factor_name, fr.category
        FROM vw_fact_risk fr
        ${clause}
      )
      SELECT
        (SELECT COUNT(*) FROM (SELECT DISTINCT factor_name, category FROM filtered) g)::int AS total_groups,
        COUNT(*)::int AS total_rows
      FROM filtered;
      `,
      params
    ),
    executeSql<{
      factor_name: string;
      category: string;
      total_count: string | number;
      high_count: string | number;
      moderate_count: string | number;
      actions_count: string | number;
    }>(
      `
      SELECT
        fr.factor_name,
        fr.category,
        COUNT(*)::int AS total_count,
        COUNT(*) FILTER (WHERE fr.initial_level_rank >= 4)::int AS high_count,
        COUNT(*) FILTER (WHERE fr.initial_level_rank = 3)::int AS moderate_count,
        COUNT(DISTINCT fal.action_id) FILTER (WHERE fal.status_code <> 'rejected')::int AS actions_count
      FROM vw_fact_risk fr
      LEFT JOIN vw_factor_action_links fal ON fal.factor_result_id = fr.factor_result_id
      ${clause}
      GROUP BY fr.factor_name, fr.category
      ORDER BY
        COUNT(*) FILTER (WHERE fr.initial_level_rank >= 4) DESC,
        COUNT(*) DESC,
        fr.factor_name ASC
      LIMIT $${limitParamIdx} OFFSET $${offsetParamIdx};
      `,
      [...params, pageSize, offset]
    ),
  ]);

  const totalGroups = Number(countRows[0]?.total_groups ?? 0);
  const totalMatchingRows = Number(countRows[0]?.total_rows ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalGroups / pageSize));

  const groups: AgentRiskGroupSummary[] = groupRows.map((g) => {
    const category = toFiveCategory(g.category);
    const actionsCount = Number(g.actions_count) || 0;
    return {
      factorName: g.factor_name,
      category,
      categoryLabelFa: CATEGORY_LABEL_FA[category],
      totalCount: Number(g.total_count) || 0,
      highCount: Number(g.high_count) || 0,
      moderateCount: Number(g.moderate_count) || 0,
      hasAction: actionsCount > 0,
      actionsCount,
    };
  });

  return {
    groups,
    totalGroups,
    totalMatchingRows,
    page,
    pageSize,
    totalPages,
  };
}

export async function listAgentGroupRiskRows(
  params: AgentGroupFilterParams & { factorName: string; category?: string }
): Promise<AgentGroupRowsResponse> {
  await ensureReady();
  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.min(50, Math.max(5, Number(params.pageSize) || 10));
  const offset = (page - 1) * pageSize;

  const baseWhere = buildAgentRiskWhereClause(params, 'fr');
  const conds: string[] = baseWhere.clause ? [baseWhere.clause.replace(/^WHERE\s+/i, '')] : [];
  const sqlParams: SqlParam[] = [...baseWhere.params];
  let idx = sqlParams.length + 1;

  conds.push(`fr.factor_name = $${idx++}`);
  sqlParams.push(params.factorName);

  if (params.category && params.category !== 'all') {
    conds.push(`fr.category = $${idx++}`);
    sqlParams.push(params.category);
  }

  const whereSql = `WHERE ${conds.join(' AND ')}`;
  const orderSql = getTopPrioritySqlOrderClause('fr');

  const [summaryRows, pagedRows] = await Promise.all([
    executeSql<{
      total_rows: string | number;
      distinct_units: string | number;
      single_unit_id: string | null;
      single_unit_name: string | null;
      distinct_complexes: string | number;
      single_complex_id: string | null;
      single_complex_name: string | null;
    }>(
      `
      SELECT
        COUNT(*)::int AS total_rows,
        COUNT(DISTINCT fr.unit_id)::int AS distinct_units,
        MIN(fr.unit_id) AS single_unit_id,
        MIN(fr.unit_name) AS single_unit_name,
        COUNT(DISTINCT fr.complex_id)::int AS distinct_complexes,
        MIN(fr.complex_id) AS single_complex_id,
        MIN(fr.complex_name) AS single_complex_name
      FROM vw_fact_risk fr
      ${whereSql};
      `,
      sqlParams
    ),
    executeSql<{
      factor_result_id: number;
      job_id: string;
      job_title: string;
      unit_id: string;
      unit_name: string;
      complex_id: string;
      complex_name: string;
      category: string;
      factor_key: string;
      factor_name: string;
      initial_er: number | null;
      initial_hr: number | null;
      initial_score: string | number | null;
      initial_level_rank: number | null;
      initial_level_fa: string;
      level_source: string | null;
      level_basis: string | null;
      worker_count: number;
      measured_value: string | number | null;
      measured_text: string | null;
      oel: string | number | null;
      unit_of_measure: string | null;
      exposure_to_oel_ratio: string | number | null;
      actions_count: number;
      latest_status_code: string | null;
    }>(
      `
      SELECT
        fr.factor_result_id,
        fr.job_id,
        fr.job_title,
        fr.unit_id,
        fr.unit_name,
        fr.complex_id,
        fr.complex_name,
        fr.category,
        fr.factor_key,
        fr.factor_name,
        fr.initial_er,
        fr.initial_hr,
        fr.initial_score,
        fr.initial_level_rank,
        fr.initial_level_fa,
        fr.level_source,
        fr.level_basis,
        fr.worker_count,
        fr.measured_value,
        fr.measured_text,
        fr.oel,
        fr.unit_of_measure,
        fr.exposure_to_oel_ratio,
        COALESCE(act.actions_count, 0)::int AS actions_count,
        act.latest_status_code
      FROM vw_fact_risk fr
      LEFT JOIN LATERAL (
        SELECT
          COUNT(DISTINCT fal.action_id) FILTER (WHERE fal.status_code <> 'rejected')::int AS actions_count,
          MAX(fal.status_code) FILTER (WHERE fal.status_code <> 'rejected') AS latest_status_code
        FROM vw_factor_action_links fal
        WHERE fal.factor_result_id = fr.factor_result_id
      ) act ON TRUE
      ${whereSql}
      ORDER BY ${orderSql}
      LIMIT $${idx} OFFSET $${idx + 1};
      `,
      [...sqlParams, pageSize, offset]
    ),
  ]);

  const totalRows = Number(summaryRows[0]?.total_rows ?? 0);
  const totalPages = Math.max(1, Math.ceil(totalRows / pageSize));
  const distinctUnits = Number(summaryRows[0]?.distinct_units ?? 0);
  const distinctComplexes = Number(summaryRows[0]?.distinct_complexes ?? 0);

  let suggestedScope: {
    scopeType: CorrectiveActionScopeType;
    scopeId: string | null;
    scopeLabel: string | null;
  } = {
    scopeType: 'complex',
    scopeId: summaryRows[0]?.single_complex_id ?? null,
    scopeLabel: summaryRows[0]?.single_complex_name
      ? `مجتمع: ${summaryRows[0].single_complex_name}`
      : null,
  };

  if (distinctUnits === 1 && summaryRows[0]?.single_unit_id) {
    suggestedScope = {
      scopeType: 'unit',
      scopeId: summaryRows[0].single_unit_id,
      scopeLabel: `واحد: ${summaryRows[0].single_unit_name}`,
    };
  } else if (distinctComplexes > 1) {
    suggestedScope = {
      scopeType: 'complex',
      scopeId: summaryRows[0]?.single_complex_id ?? null,
      scopeLabel: 'اقدام مشترک در سطح مجتمع / چند مجتمع',
    };
  }

  return {
    factorName: params.factorName,
    category: toFiveCategory(params.category || pagedRows[0]?.category),
    rows: pagedRows.map(mapRiskRowItem),
    totalRows,
    page,
    pageSize,
    totalPages,
    suggestedScope,
  };
}

/**
 * Resolves all matching factor_result_id values server-side when user selects
 * "همه‌ی ردیف‌های فیلترشده این عامل" for a joint corrective action.
 */
export async function resolveFilteredFactorIdsForAgent(params: {
  factorName: string;
  category?: string;
  filters?: AgentGroupFilterParams;
}): Promise<number[]> {
  await ensureReady();
  const baseWhere = buildAgentRiskWhereClause(params.filters || {}, 'fr');
  const conds: string[] = baseWhere.clause ? [baseWhere.clause.replace(/^WHERE\s+/i, '')] : [];
  const sqlParams: SqlParam[] = [...baseWhere.params];
  let idx = sqlParams.length + 1;

  conds.push(`fr.factor_name = $${idx++}`);
  sqlParams.push(params.factorName);

  if (params.category && params.category !== 'all') {
    conds.push(`fr.category = $${idx++}`);
    sqlParams.push(params.category);
  }

  const rows = await executeSql<{ factor_result_id: number }>(
    `
    SELECT fr.factor_result_id
    FROM vw_fact_risk fr
    WHERE ${conds.join(' AND ')}
    ORDER BY fr.initial_level_rank DESC NULLS LAST, fr.factor_result_id ASC;
    `,
    sqlParams
  );
  return rows.map((r) => Number(r.factor_result_id)).filter((n) => Number.isInteger(n) && n > 0);
}

// ============================================================================
// 4. RISK ROW DETAIL VIEW (Summary + 4 Tabs: Rules, Passport Controls, MCDM Placeholder, Workflow)
// ============================================================================

export async function getRiskRowDetail(
  factorResultId: number
): Promise<RiskRowDetailResponse | null> {
  await ensureReady();

  // Explicitly omit personal name columns (prepared_by, reviewed_by, approved_by)
  const riskRows = await executeSql<{
    factor_result_id: number;
    job_id: string;
    job_title: string;
    unit_id: string;
    unit_name: string;
    complex_id: string;
    complex_name: string;
    category: string;
    factor_key: string;
    factor_name: string;
    initial_er: number | null;
    initial_hr: number | null;
    initial_score: string | number | null;
    initial_level_rank: number | null;
    initial_level_fa: string;
    level_source: string | null;
    level_basis: string | null;
    worker_count: number;
    measured_value: string | number | null;
    measured_text: string | null;
    oel: string | number | null;
    al: string | number | null;
    unit_of_measure: string | null;
    exposure_to_oel_ratio: string | number | null;
    shift_hours: string | null;
    seg_code: string;
    hazard_code: string | null;
    hazard_group: string | null;
    consequence: string | null;
    recommended_controls: string | null;
    existing_controls_from_job: string | null;
    exposure_duration_hours: string | null;
  }>(
    `
    SELECT
      fr.factor_result_id,
      fr.job_id,
      fr.job_title,
      fr.unit_id,
      fr.unit_name,
      fr.complex_id,
      fr.complex_name,
      fr.category,
      fr.factor_key,
      fr.factor_name,
      fr.initial_er,
      fr.initial_hr,
      fr.initial_score,
      fr.initial_level_rank,
      fr.initial_level_fa,
      fr.level_source,
      fr.level_basis,
      fr.worker_count,
      fr.measured_value,
      fr.measured_text,
      fr.oel,
      fr.al,
      fr.unit_of_measure,
      fr.exposure_to_oel_ratio,
      fr.shift_hours,
      fr.seg_code,
      fr.hazard_code,
      fr.hazard_group,
      fr.consequence,
      fr.recommended_controls,
      j.existing_controls AS existing_controls_from_job,
      j.exposure_duration_hours
    FROM vw_fact_risk fr
    INNER JOIN exposure_jobs j ON j.id = fr.job_id
    WHERE fr.factor_result_id = $1
    LIMIT 1;
    `,
    [factorResultId]
  );

  if (riskRows.length === 0) return null;
  const r = riskRows[0];
  const normalizedName = normalizeAgentKeySqlSafe(r.factor_name);
  const rawKeySlug = r.factor_key.includes('::')
    ? r.factor_key.split('::').slice(1).join('::')
    : r.factor_key;

  const [passportRows, linkedActionIdRows, violations, allActiveRules] = await Promise.all([
    executeSql<{
      activity_title: string;
      task_type: string;
      duration_text: string | null;
      duration_hours: string | number | null;
      existing_controls: string | null;
      required_controls: string | null;
      evaluation_text: string | null;
    }>(
      `
      SELECT
        COALESCE(a.title, 'فعالیت شغلی') AS activity_title,
        COALESCE(a.task_type, 'روتین') AS task_type,
        eae.exposure_duration_text AS duration_text,
        eae.exposure_duration_hours AS duration_hours,
        eae.existing_controls,
        eae.required_controls,
        eae.evaluation_text
      FROM exposure_activity_exposures eae
      LEFT JOIN exposure_job_activities a ON a.id = eae.activity_id
      WHERE eae.job_id = $1
        AND eae.category::text = $2
        AND (
          eae.normalized_agent_name = $3
          OR eae.agent_name = $4
          OR eae.catalog_key = $5
          OR eae.catalog_key = $6
        )
      ORDER BY a.title ASC;
      `,
      [r.job_id, r.category, normalizedName, r.factor_name, rawKeySlug, r.factor_key]
    ),
    executeSql<{ action_id: string }>(
      `
      SELECT DISTINCT action_id
      FROM vw_factor_action_links
      WHERE factor_result_id = $1;
      `,
      [factorResultId]
    ),
    evaluateRulesForRiskRowFromDb(factorResultId),
    loadActiveControlRulesFromDb(),
  ]);

  const linkedActions: CorrectiveActionItem[] = [];
  for (const ar of linkedActionIdRows) {
    const item = await hydrateActionItem(ar.action_id);
    if (item) linkedActions.push(item);
  }

  const applicableRules = allActiveRules.filter(
    (rule) => rule.appliesTo === 'all' || rule.appliesTo === r.category
  );

  const nonRejectedActionsCount = linkedActions.filter(
    (a) => (a.statusCode || 'proposed') !== 'rejected'
  ).length;
  const latestNonRejected = linkedActions.find((a) => (a.statusCode || 'proposed') !== 'rejected');

  const baseItem = mapRiskRowItem({
    ...r,
    actions_count: nonRejectedActionsCount,
    latest_status_code: latestNonRejected?.statusCode || null,
  });

  const firstDuration = passportRows.find((p) => p.duration_text || p.duration_hours !== null);
  const exposureDurationText =
    firstDuration?.duration_text ||
    (firstDuration?.duration_hours !== null && firstDuration?.duration_hours !== undefined
      ? `${firstDuration.duration_hours} ساعت`
      : null) ||
    r.exposure_duration_hours ||
    r.shift_hours ||
    null;

  return {
    riskRow: {
      ...baseItem,
      al: r.al !== null && r.al !== undefined ? Number(r.al) : null,
      shiftHours: r.shift_hours,
      segCode: r.seg_code,
      exposureDurationText,
      hazardCode: r.hazard_code,
      hazardGroup: r.hazard_group,
      consequence: r.consequence,
      recommendedControls: r.recommended_controls,
      existingControlsFromJob: r.existing_controls_from_job,
    },
    passportControls: passportRows.map((p) => ({
      activityTitle: p.activity_title,
      taskType: p.task_type,
      durationText:
        p.duration_text ||
        (p.duration_hours !== null && p.duration_hours !== undefined
          ? `${p.duration_hours} ساعت`
          : null),
      existingControls: p.existing_controls,
      requiredControls: p.required_controls,
      evaluationText: p.evaluation_text,
    })),
    ruleEvaluation: {
      violations,
      applicableRules,
    },
    linkedActions,
  };
}
