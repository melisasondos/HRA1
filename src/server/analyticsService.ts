import { executeSql, type SqlParam } from '../db/index.ts';
import {
  initLocalPostgresDatabase,
  waitForPendingPostgresSync,
} from '../db/postgresLocal.ts';
import { parseFlexibleDateToGregorianAndJalali } from '../db/jalaliDate.ts';
import type { ComplexThemeColor, FiveHazardCategory } from '../types.ts';

const VALID_CATEGORIES: ReadonlyArray<FiveHazardCategory> = [
  'physical',
  'chemical',
  'ergonomic',
  'biological',
  'psychosocial',
];

const VALID_THEMES: ReadonlyArray<ComplexThemeColor> = [
  'crimson',
  'emerald',
  'purple',
  'amber',
  'teal',
  'magenta',
  'blue',
  'slate',
];

export const CATEGORY_LABEL_FA: Record<FiveHazardCategory, string> = {
  physical: 'فیزیکی',
  chemical: 'شیمیایی (CB)',
  ergonomic: 'ارگونومی',
  biological: 'بیولوژیکی',
  psychosocial: 'استرس شغلی',
};

export const STRESS_SEVEN_DIMENSIONS: ReadonlyArray<{
  key: string;
  labelFa: string;
  shortLabelFa: string;
}> = [
  { key: 'psy_demands', labelFa: 'تقاضا (Demands)', shortLabelFa: 'تقاضا' },
  { key: 'psy_control', labelFa: 'کنترل (Control)', shortLabelFa: 'کنترل' },
  { key: 'psy_role', labelFa: 'نقش (Role)', shortLabelFa: 'نقش' },
  { key: 'psy_relationships', labelFa: 'ارتباطات (Relationships)', shortLabelFa: 'ارتباطات' },
  {
    key: 'psy_managers_support',
    labelFa: 'حمایت مسئولین (Managers’ Support)',
    shortLabelFa: 'حمایت مسئولین',
  },
  { key: 'psy_peer_support', labelFa: 'حمایت همکاران (Peer Support)', shortLabelFa: 'حمایت همکاران' },
  { key: 'psy_change', labelFa: 'تغییرات (Change)', shortLabelFa: 'تغییرات' },
];

export interface AnalyticsFilterInput {
  complexId?: string;
  allowedComplexIds?: string[] | null;
  unitId?: string;
  category?: FiveHazardCategory;
  dateFrom?: string;
  dateTo?: string;
  riskRank?: 1 | 2 | 3 | 4 | 5;
}

export interface CumulativeMatrixRow {
  rowKey: 'physical' | 'chemical' | 'ergo_bio_stress' | 'total';
  label: string;
  hazardTypeSummary: string;
  veryHigh: number;
  veryHighPct: number;
  high?: number;
  highPct?: number;
  moderate: number;
  moderatePct: number;
  low: number;
  lowPct: number;
  negligible: number;
  negligiblePct: number;
  unassessed?: number;
  total: number;
  isTotalRow: boolean;
}

export interface AnalyticsOverviewResponse {
  filtersApplied: AnalyticsFilterInput;
  filterOptions: {
    complexes: Array<{ id: string; name: string; themeColor: ComplexThemeColor }>;
    units: Array<{ id: string; complexId: string; name: string }>;
  };
  kpis: {
    totalJobs: number;
    assessedJobs: number;
    unassessedJobs: number;
    coveragePercent: number;
    veryHighRiskCount: number;
    riskReductionPercent: number;
    overdueActionsCount: number;
    workersAboveOelCount: number;
    oelExceedanceFactorsCount: number;
  };
  riskByCategory: Array<{
    category: FiveHazardCategory;
    labelFa: string;
    veryHigh: number;
    high?: number;
    moderate: number;
    low: number;
    negligible: number;
    unassessed?: number;
    total: number;
  }>;
  cumulativeMatrix: CumulativeMatrixRow[];
  complexComparison: Array<{
    complexId: string;
    complexName: string;
    themeColor: ComplexThemeColor;
    totalJobs: number;
    assessedJobs: number;
    unassessedJobs: number;
    avgInitialScore: number;
    avgResidualScore: number;
    veryHighInitialCount: number;
    veryHighResidualCount: number;
    factorCount: number;
  }>;
  complexRanking: Array<{
    complexId: string;
    complexName: string;
    themeColor: ComplexThemeColor;
    weightedRiskIndex: number;
    workerWeightedLoad: number;
    workerCount: number;
    assessedJobs: number;
    totalJobs: number;
    veryHighCount: number;
  }>;
  unitRanking: Array<{
    unitId: string;
    unitName: string;
    complexId: string;
    complexName: string;
    themeColor: ComplexThemeColor;
    weightedRiskIndex: number;
    workerWeightedLoad: number;
    workerCount: number;
    assessedJobs: number;
    totalJobs: number;
    veryHighCount: number;
    hasAssessments: boolean;
  }>;
  topHighRiskJobs: Array<{
    jobId: string;
    jobTitle: string;
    unitId: string;
    unitName: string;
    complexId: string;
    complexName: string;
    themeColor: ComplexThemeColor;
    workerCount: number;
    segCode: string;
    assessmentDateJalali: string;
    assessmentVersion: number;
    veryHighCount: number;
    moderateCount: number;
    totalFactors: number;
    avgInitialScore: number;
    avgResidualScore: number;
    dominantCategory: FiveHazardCategory;
    dominantCategoryLabel: string;
  }>;
  actionsByResponsible: Array<{
    responsibleParty: string;
    open: number;
    inProgress: number;
    done: number;
    overdue: number;
    total: number;
  }>;
  stressHeatmap: {
    dimensions: ReadonlyArray<{ key: string; labelFa: string; shortLabelFa: string }>;
    units: Array<{
      unitId: string;
      unitName: string;
      complexId: string;
      complexName: string;
      themeColor: ComplexThemeColor;
      cells: Record<
        string,
        {
          avgRank: number | null;
          avgScore: number | null;
          levelFa: string;
          count: number;
        }
      >;
    }>;
  };
  trainingCoursesByComplex: {
    perComplex: Array<{
      complexId: string;
      complexName: string;
      themeColor: ComplexThemeColor;
      courses: Array<{
        courseName: string;
        jobCount: number;
        workerReach: number;
      }>;
    }>;
    topOverall: Array<{
      courseName: string;
      complexName: string;
      themeColor: ComplexThemeColor;
      jobCount: number;
      workerReach: number;
    }>;
  };
  overdueReviews: Array<{
    jobId: string;
    jobTitle: string;
    unitId: string;
    unitName: string;
    complexId: string;
    complexName: string;
    themeColor: ComplexThemeColor;
    workerCount: number;
    assessmentVersion: number;
    assessmentStatus: string;
    lastAssessmentDate: string;
    lastAssessmentDateJalali: string;
    monthsSinceAssessment: number;
  }>;
  riskLevelsMeta?: Array<{
    rank: number;
    code: string;
    labelFa: string;
    labelEn: string;
    colorHex: string;
    sortOrder: number;
  }>;
  riskByComplexAndLevel?: Array<{
    complexId: string;
    complexName: string;
    themeColor: ComplexThemeColor;
    totalRisks: number;
    rankCounts: Record<number, number>;
  }>;
  inProgressActionsCount?: number;
}

export interface AnalyticsTrendResponse {
  mode: 'job' | 'unit' | 'complex' | 'overall';
  selectableJobs: Array<{
    jobId: string;
    jobTitle: string;
    unitName: string;
    complexName: string;
    versionCount: number;
  }>;
  points: Array<{
    label: string;
    version: number;
    assessmentDate: string;
    assessmentDateJalali: string;
    avgInitialScore: number;
    avgResidualScore: number;
    avgInitialRank: number;
    avgResidualRank: number;
    veryHighCount: number;
    factorCount: number;
    jobCount: number;
    status: string;
  }>;
}

export interface AnalyticsDrilldownResponse {
  level: 'complex' | 'unit' | 'job';
  complex?: { id: string; name: string; themeColor: ComplexThemeColor };
  unit?: { id: string; name: string; complexId: string; complexName: string; themeColor: ComplexThemeColor };
  job?: {
    jobId: string;
    jobTitle: string;
    complexId: string;
    complexName: string;
    themeColor: ComplexThemeColor;
    unitId: string;
    unitName: string;
    roleType: string;
    workType: string;
    segCode: string;
    workerCount: number;
    shiftPattern: string;
    hasAssessment: boolean;
    assessmentVersion: number | null;
    assessmentDateJalali: string | null;
    assessmentStatus: string | null;
    preparedBy: string | null;
    reviewedBy: string | null;
    approvedBy: string | null;
  };
  units?: Array<{
    unitId: string;
    unitName: string;
    totalJobs: number;
    assessedJobs: number;
    unassessedJobs: number;
    veryHighCount: number;
    avgInitialScore: number;
    avgResidualScore: number;
    weightedRiskIndex: number;
    workerCount: number;
  }>;
  jobs?: Array<{
    jobId: string;
    jobTitle: string;
    roleType: string;
    segCode: string;
    workerCount: number;
    hasAssessment: boolean;
    assessmentVersion: number | null;
    assessmentDateJalali: string | null;
    veryHighCount: number;
    moderateCount: number;
    factorCount: number;
    avgInitialScore: number;
    avgResidualScore: number;
    dominantCategoryLabel: string;
  }>;
  factors?: Array<{
    factorResultId: number;
    category: FiveHazardCategory;
    categoryLabelFa: string;
    factorKey: string;
    factorName: string;
    measuredText: string | null;
    measuredValue: number | null;
    oel: number | null;
    al: number | null;
    unitOfMeasure: string | null;
    initialEr: number | null;
    initialHr: number | null;
    initialScore: number | null;
    initialLevelRank: number | null;
    initialLevelFa: string;
    levelSource?: string;
    levelBasis?: string | null;
    residualScore: number | null;
    residualLevelRank: number | null;
    residualLevelFa: string | null;
    exposureToOelRatio: number | null;
    riskReductionPercent: number | null;
    hazardCode: string | null;
    hazardGroup: string | null;
    recommendedControls: string | null;
    isSuperseded?: boolean;
    supersededBy?: number | null;
    sourceUnitName?: string | null;
  }>;
  jobCumulativeMatrix?: CumulativeMatrixRow[];
  jobTrainingCourses?: string[];
  jobActions?: Array<{
    actionId: string;
    title: string;
    responsibleParty: string;
    status: string;
    riskReductionPercent: number;
    dueDate: string | null;
  }>;
}

function toSafeThemeColor(raw: unknown): ComplexThemeColor {
  if (typeof raw === 'string' && (VALID_THEMES as ReadonlyArray<string>).includes(raw)) {
    return raw as ComplexThemeColor;
  }
  return 'teal';
}

function toSafeCategory(raw: unknown): FiveHazardCategory {
  if (typeof raw === 'string' && (VALID_CATEGORIES as ReadonlyArray<string>).includes(raw)) {
    return raw as FiveHazardCategory;
  }
  return 'physical';
}

function toNum(v: unknown, fallback = 0): number {
  if (v === null || v === undefined) return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function toNullableNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function pctRound(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 100);
}

export function sanitizeAnalyticsFilters(raw: Record<string, unknown>): AnalyticsFilterInput {
  const cleanStr = (val: unknown): string | undefined => {
    if (typeof val !== 'string') return undefined;
    const trimmed = val.trim();
    return trimmed.length > 0 && trimmed.length <= 120 ? trimmed : undefined;
  };

  const complexId = cleanStr(raw.complexId);
  const unitId = cleanStr(raw.unitId);

  const rawCat = cleanStr(raw.category);
  const category =
    rawCat && (VALID_CATEGORIES as ReadonlyArray<string>).includes(rawCat)
      ? (rawCat as FiveHazardCategory)
      : undefined;

  const rawDateFrom = cleanStr(raw.dateFrom);
  const rawDateTo = cleanStr(raw.dateTo);
  const dateFrom = rawDateFrom
    ? parseFlexibleDateToGregorianAndJalali(rawDateFrom).gregorianDate ?? undefined
    : undefined;
  const dateTo = rawDateTo
    ? parseFlexibleDateToGregorianAndJalali(rawDateTo).gregorianDate ?? undefined
    : undefined;

  const rawRank = Number(raw.riskRank);
  const riskRank =
    Number.isInteger(rawRank) && rawRank >= 1 && rawRank <= 5
      ? (rawRank as 1 | 2 | 3 | 4 | 5)
      : undefined;

  return { complexId, unitId, category, dateFrom, dateTo, riskRank };
}

interface WhereClauseResult {
  clause: string;
  params: SqlParam[];
}

function buildFactRiskWhere(
  filters: AnalyticsFilterInput,
  options: {
    alias?: string;
    includeCategory?: boolean;
    includeRiskRank?: boolean;
    includeDateRange?: boolean;
  } = {}
): WhereClauseResult {
  const prefix = options.alias ? `${options.alias}.` : '';
  const conditions: string[] = [];
  const params: SqlParam[] = [];
  let idx = 1;

  if (filters.complexId) {
    conditions.push(`${prefix}complex_id = $${idx++}`);
    params.push(filters.complexId);
  }
  if (Array.isArray(filters.allowedComplexIds)) {
    if (filters.allowedComplexIds.length === 0) {
      conditions.push('1 = 0');
    } else {
      conditions.push(`${prefix}complex_id = ANY($${idx++}::text[])`);
      params.push(filters.allowedComplexIds as unknown as SqlParam);
    }
  }
  if (filters.unitId) {
    conditions.push(`${prefix}unit_id = $${idx++}`);
    params.push(filters.unitId);
  }
  if (options.includeCategory !== false && filters.category) {
    conditions.push(`${prefix}category = $${idx++}`);
    params.push(filters.category);
  }
  if (options.includeRiskRank !== false && filters.riskRank) {
    conditions.push(`${prefix}initial_level_rank = $${idx++}`);
    params.push(filters.riskRank);
  }
  if (options.includeDateRange !== false) {
    if (filters.dateFrom) {
      conditions.push(`${prefix}assessment_date >= $${idx++}::date`);
      params.push(filters.dateFrom);
    }
    if (filters.dateTo) {
      conditions.push(`${prefix}assessment_date <= $${idx++}::date`);
      params.push(filters.dateTo);
    }
  }

  return {
    clause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

function buildOrgWhere(filters: AnalyticsFilterInput, alias = 'o'): WhereClauseResult {
  const prefix = alias ? `${alias}.` : '';
  const conditions: string[] = [];
  const params: SqlParam[] = [];
  let idx = 1;

  if (filters.complexId) {
    conditions.push(`${prefix}complex_id = $${idx++}`);
    params.push(filters.complexId);
  }
  if (Array.isArray(filters.allowedComplexIds)) {
    if (filters.allowedComplexIds.length === 0) {
      conditions.push('1 = 0');
    } else {
      conditions.push(`${prefix}complex_id = ANY($${idx++}::text[])`);
      params.push(filters.allowedComplexIds as unknown as SqlParam);
    }
  }
  if (filters.unitId) {
    conditions.push(`${prefix}unit_id = $${idx++}`);
    params.push(filters.unitId);
  }

  return {
    clause: conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '',
    params,
  };
}

function buildCumulativeMatrixFromCategoryCounts(
  byCat: Map<FiveHazardCategory, { v5?: number; v4: number; v3: number; v2: number; v1: number; unassessed?: number }>
): CumulativeMatrixRow[] {
  const sumCats = (cats: FiveHazardCategory[]) => {
    let v5 = 0;
    let v4 = 0;
    let v3 = 0;
    let v2 = 0;
    let v1 = 0;
    let unassessed = 0;
    for (const c of cats) {
      const counts = byCat.get(c);
      if (counts) {
        v5 += counts.v5 ?? 0;
        v4 += counts.v4;
        v3 += counts.v3;
        v2 += counts.v2;
        v1 += counts.v1;
        unassessed += counts.unassessed ?? 0;
      }
    }
    const total = v5 + v4 + v3 + v2 + v1;
    return {
      veryHigh: v5,
      veryHighPct: pctRound(v5, total),
      high: v4,
      highPct: pctRound(v4, total),
      moderate: v3,
      moderatePct: pctRound(v3, total),
      low: v2,
      lowPct: pctRound(v2, total),
      negligible: v1,
      negligiblePct: pctRound(v1, total),
      unassessed,
      total,
    };
  };

  const phys = sumCats(['physical']);
  const chem = sumCats(['chemical']);
  const other = sumCats(['ergonomic', 'biological', 'psychosocial']);
  const overall = sumCats(['physical', 'chemical', 'ergonomic', 'biological', 'psychosocial']);

  return [
    {
      rowKey: 'physical',
      label: 'فیزیکی',
      hazardTypeSummary: 'صدا، ارتعاش، تنش حرارتی (WBGT)، روشنایی، پرتوها و میدان‌های الکترومغناطیسی',
      ...phys,
      isTotalRow: false,
    },
    {
      rowKey: 'chemical',
      label: 'مواد شیمیایی CB',
      hazardTypeSummary: 'مواجهه تنفسی و پوستی با مواد شیمیایی، حلال‌ها، گازها و ذرات صنعتی (کنترل باندینگ)',
      ...chem,
      isTotalRow: false,
    },
    {
      rowKey: 'ergo_bio_stress',
      label: 'ارگونومی، بیولوژی و استرس',
      hazardTypeSummary: 'ارگونومی (حمل بار و پوسچر)، عوامل بیولوژیکی و استرس شغلی ۷ بعدی HSE',
      ...other,
      isTotalRow: false,
    },
    {
      rowKey: 'total',
      label: 'مجموع کل خطرات',
      hazardTypeSummary: 'تجمیع کل مخاطرات پنج‌گانه شغلی (فیزیکی، شیمیایی، ارگونومی، بیولوژیکی و روانی)',
      ...overall,
      isTotalRow: true,
    },
  ];
}

export async function getAnalyticsOverview(
  filters: AnalyticsFilterInput
): Promise<AnalyticsOverviewResponse> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();

  const orgWhere = buildOrgWhere(filters, 'o');
  const riskWhereAll = buildFactRiskWhere(filters);
  const riskWhereOrgDate = buildFactRiskWhere(filters, {
    includeCategory: false,
    includeRiskRank: false,
    includeDateRange: true,
  });

  // 1. Filter Options (Complexes + Units from vw_dim_org)
  const complexRows = await executeSql<{
    complex_id: string;
    complex_name: string;
    complex_theme_color: string;
  }>(`
    SELECT DISTINCT complex_id, complex_name, complex_theme_color
    FROM vw_dim_org
    ORDER BY complex_name ASC;
  `);

  const unitRows = await executeSql<{
    unit_id: string;
    complex_id: string;
    unit_name: string;
  }>(`
    SELECT DISTINCT unit_id, complex_id, unit_name
    FROM vw_dim_org
    ORDER BY unit_name ASC;
  `);

  // 2. Coverage & Top KPIs
  const totalJobsRows = await executeSql<{ total_jobs: string | number }>(
    `SELECT COUNT(DISTINCT o.job_id) AS total_jobs FROM vw_dim_org o ${orgWhere.clause};`,
    orgWhere.params
  );
  const totalJobs = toNum(totalJobsRows[0]?.total_jobs);

  const assessedInScopeRows = await executeSql<{ assessed_jobs: string | number }>(
    `
    SELECT COUNT(DISTINCT job_id) AS assessed_jobs
    FROM vw_fact_risk
    ${riskWhereOrgDate.clause ? `${riskWhereOrgDate.clause} AND` : 'WHERE'}
      initial_level_rank IS NOT NULL AND level_source <> 'catalog_default';
    `,
    riskWhereOrgDate.params
  );
  const assessedJobs = toNum(assessedInScopeRows[0]?.assessed_jobs);
  const unassessedJobs = Math.max(0, totalJobs - assessedJobs);
  const coveragePercent = totalJobs > 0 ? Math.round((assessedJobs / totalJobs) * 1000) / 10 : 0;

  const riskKpiRows = await executeSql<{
    very_high_count: string | number;
    sum_initial_score: string | number;
    sum_residual_score: string | number;
  }>(
    `
    SELECT
      COUNT(*) FILTER (WHERE initial_level_rank >= 4 AND level_source <> 'catalog_default') AS very_high_count,
      COALESCE(SUM(initial_score) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default' AND initial_score IS NOT NULL AND initial_score > 0 AND residual_score IS NOT NULL), 0) AS sum_initial_score,
      COALESCE(SUM(residual_score) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default' AND initial_score IS NOT NULL AND initial_score > 0 AND residual_score IS NOT NULL), 0) AS sum_residual_score
    FROM vw_fact_risk
    ${riskWhereAll.clause};
    `,
    riskWhereAll.params
  );
  const veryHighRiskCount = toNum(riskKpiRows[0]?.very_high_count);
  const sumInitialScore = toNum(riskKpiRows[0]?.sum_initial_score);
  const sumResidualScore = toNum(riskKpiRows[0]?.sum_residual_score);
  const riskReductionPercent =
    sumInitialScore > 0
      ? Math.round(((sumInitialScore - sumResidualScore) / sumInitialScore) * 1000) / 10
      : 0;

  const oelRows = await executeSql<{
    workers_above_oel: string | number;
    exceedance_factors: string | number;
  }>(
    `
    WITH filtered AS (
      SELECT job_id, worker_count, measured_value, oel
      FROM vw_fact_risk
      ${riskWhereAll.clause}
    ),
    exceeding_rows AS (
      SELECT job_id, worker_count
      FROM filtered
      WHERE measured_value IS NOT NULL
        AND oel IS NOT NULL
        AND oel > 0
        AND measured_value > oel
    ),
    exceeding_jobs AS (
      SELECT DISTINCT job_id, worker_count
      FROM exceeding_rows
    )
    SELECT
      COALESCE((SELECT SUM(worker_count) FROM exceeding_jobs), 0) AS workers_above_oel,
      (SELECT COUNT(*) FROM exceeding_rows) AS exceedance_factors;
    `,
    riskWhereAll.params
  );
  const workersAboveOelCount = toNum(oelRows[0]?.workers_above_oel);
  const oelExceedanceFactorsCount = toNum(oelRows[0]?.exceedance_factors);

  // Actions Filter (apply complex/unit/category if present; org-wide actions with NULL complex_id included only when no complex/unit selected)
  const actionConditions: string[] = [];
  const actionParams: SqlParam[] = [];
  let aIdx = 1;
  if (Array.isArray(filters.allowedComplexIds)) {
    if (filters.allowedComplexIds.length === 0) {
      actionConditions.push(`1 = 0`);
    } else {
      actionConditions.push(`complex_id = ANY($${aIdx++}::text[])`);
      actionParams.push(filters.allowedComplexIds as unknown as SqlParam);
    }
  }
  if (filters.complexId) {
    actionConditions.push(`complex_id = $${aIdx++}`);
    actionParams.push(filters.complexId);
  }
  if (filters.unitId) {
    actionConditions.push(`unit_id = $${aIdx++}`);
    actionParams.push(filters.unitId);
  }
  if (filters.category) {
    actionConditions.push(`hazard_category = $${aIdx++}`);
    actionParams.push(filters.category);
  }
  const actionWhereClause =
    actionConditions.length > 0 ? `WHERE ${actionConditions.join(' AND ')}` : '';

  const overdueActionsRows = await executeSql<{ cnt: string | number }>(
    `
    SELECT COUNT(*) AS cnt
    FROM vw_fact_actions
    ${actionWhereClause ? `${actionWhereClause} AND` : 'WHERE'} status = 'overdue';
    `,
    actionParams
  );
  const overdueActionsCount = toNum(overdueActionsRows[0]?.cnt);

  // 3. Risk Distribution by Category + Cumulative Matrix
  const catDistRows = await executeSql<{
    category: string;
    v5: string | number;
    v4: string | number;
    v3: string | number;
    v2: string | number;
    v1: string | number;
    unassessed: string | number;
    total: string | number;
  }>(
    `
    SELECT
      category,
      COUNT(*) FILTER (WHERE initial_level_rank = 5 AND level_source <> 'catalog_default') AS v5,
      COUNT(*) FILTER (WHERE initial_level_rank = 4 AND level_source <> 'catalog_default') AS v4,
      COUNT(*) FILTER (WHERE initial_level_rank = 3 AND level_source <> 'catalog_default') AS v3,
      COUNT(*) FILTER (WHERE initial_level_rank = 2 AND level_source <> 'catalog_default') AS v2,
      COUNT(*) FILTER (WHERE initial_level_rank = 1 AND level_source <> 'catalog_default') AS v1,
      COUNT(*) FILTER (WHERE initial_level_rank IS NULL OR level_source = 'catalog_default') AS unassessed,
      COUNT(*) AS total
    FROM vw_fact_risk
    ${riskWhereAll.clause}
    GROUP BY category;
    `,
    riskWhereAll.params
  );

  const byCatMap = new Map<
    FiveHazardCategory,
    { v5: number; v4: number; v3: number; v2: number; v1: number; unassessed: number; total: number }
  >();
  for (const r of catDistRows) {
    const cat = toSafeCategory(r.category);
    const v5 = toNum(r.v5);
    const v4 = toNum(r.v4);
    const v3 = toNum(r.v3);
    const v2 = toNum(r.v2);
    const v1 = toNum(r.v1);
    byCatMap.set(cat, {
      v5,
      v4,
      v3,
      v2,
      v1,
      unassessed: toNum(r.unassessed),
      total: v5 + v4 + v3 + v2 + v1,
    });
  }

  const riskByCategory = VALID_CATEGORIES.map((cat) => {
    const c = byCatMap.get(cat) || { v5: 0, v4: 0, v3: 0, v2: 0, v1: 0, unassessed: 0, total: 0 };
    return {
      category: cat,
      labelFa: CATEGORY_LABEL_FA[cat],
      veryHigh: c.v5,
      high: c.v4,
      moderate: c.v3,
      low: c.v2,
      negligible: c.v1,
      unassessed: c.unassessed,
      total: c.total,
    };
  });

  const cumulativeMatrix = buildCumulativeMatrixFromCategoryCounts(byCatMap);

  const riskLevelMetaRows = await executeSql<{
    rank: string | number;
    code: string;
    label_fa: string;
    label_en: string;
    color_hex: string;
    sort_order: string | number;
  }>(`
    SELECT rank, code, label_fa, label_en, color_hex, sort_order
    FROM risk_levels
    ORDER BY sort_order ASC, rank ASC;
  `);

  const riskLevelsMeta = riskLevelMetaRows.map((rl) => ({
    rank: toNum(rl.rank, 1),
    code: rl.code,
    labelFa: rl.label_fa,
    labelEn: rl.label_en,
    colorHex: rl.color_hex,
    sortOrder: toNum(rl.sort_order, 1),
  }));

  const complexRankCountRows = await executeSql<{
    complex_id: string;
    initial_level_rank: string | number;
    cnt: string | number;
  }>(
    `
    SELECT
      complex_id,
      initial_level_rank,
      COUNT(*) AS cnt
    FROM vw_fact_risk
    ${riskWhereAll.clause ? `${riskWhereAll.clause} AND` : 'WHERE'}
      initial_level_rank IS NOT NULL AND level_source <> 'catalog_default'
    GROUP BY complex_id, initial_level_rank;
    `,
    riskWhereAll.params
  );

  const complexRankMap = new Map<string, Record<number, number>>();
  for (const r of complexRankCountRows) {
    const counts = complexRankMap.get(r.complex_id) || {};
    const rank = toNum(r.initial_level_rank, 0);
    if (rank >= 1) {
      counts[rank] = (counts[rank] || 0) + toNum(r.cnt);
    }
    complexRankMap.set(r.complex_id, counts);
  }

  // 4. Complex Comparison (Initial vs Residual) & Ranking (Worker-Weighted Risk Index)
  const complexRankData = await queryComplexAggregation(filters);
  const unitRankData = await queryUnitAggregation(filters);

  // 5. Top 10 Highest-Risk Jobs with Dominant Hazard Category
  const topJobsRows = await executeSql<{
    job_id: string;
    job_title: string;
    unit_id: string;
    unit_name: string;
    complex_id: string;
    complex_name: string;
    complex_theme_color: string;
    worker_count: string | number;
    seg_code: string;
    assessment_date_jalali: string;
    assessment_version: string | number;
    vh_count: string | number;
    mod_count: string | number;
    total_factors: string | number;
    avg_initial_score: string | number;
    avg_residual_score: string | number;
    dominant_category: string;
  }>(
    `
    WITH filtered AS (
      SELECT *
      FROM vw_fact_risk
      ${riskWhereAll.clause ? `${riskWhereAll.clause} AND` : 'WHERE'}
        initial_level_rank IS NOT NULL AND level_source <> 'catalog_default'
    ),
    job_cat_rank AS (
      SELECT
        job_id,
        category,
        ROW_NUMBER() OVER (
          PARTITION BY job_id
          ORDER BY
            COUNT(*) FILTER (WHERE initial_level_rank = 5) DESC,
            COUNT(*) FILTER (WHERE initial_level_rank = 4) DESC,
            AVG(initial_level_rank) DESC,
            AVG(COALESCE(initial_score, initial_level_rank::numeric)) DESC,
            COUNT(*) DESC
        ) AS rn
      FROM filtered
      GROUP BY job_id, category
    ),
    job_agg AS (
      SELECT
        job_id,
        job_title,
        unit_id,
        unit_name,
        complex_id,
        complex_name,
        complex_theme_color,
        MAX(worker_count) AS worker_count,
        MAX(seg_code) AS seg_code,
        MAX(assessment_date_jalali) AS assessment_date_jalali,
        MAX(assessment_version) AS assessment_version,
        COUNT(*) FILTER (WHERE initial_level_rank >= 4) AS vh_count,
        COUNT(*) FILTER (WHERE initial_level_rank = 3) AS mod_count,
        COUNT(*) AS total_factors,
        ROUND(COALESCE(AVG(COALESCE(initial_score, initial_level_rank::numeric)), 0), 2) AS avg_initial_score,
        ROUND(COALESCE(AVG(COALESCE(residual_score, residual_level_rank::numeric, initial_score, initial_level_rank::numeric)), 0), 2) AS avg_residual_score
      FROM filtered
      GROUP BY job_id, job_title, unit_id, unit_name, complex_id, complex_name, complex_theme_color
    )
    SELECT
      ja.*,
      jcr.category AS dominant_category
    FROM job_agg ja
    LEFT JOIN job_cat_rank jcr ON jcr.job_id = ja.job_id AND jcr.rn = 1
    ORDER BY ja.vh_count DESC, ja.avg_initial_score DESC, ja.worker_count DESC
    LIMIT 10;
    `,
    riskWhereAll.params
  );

  const topHighRiskJobs = topJobsRows.map((r) => {
    const domCat = toSafeCategory(r.dominant_category);
    return {
      jobId: r.job_id,
      jobTitle: r.job_title,
      unitId: r.unit_id,
      unitName: r.unit_name,
      complexId: r.complex_id,
      complexName: r.complex_name,
      themeColor: toSafeThemeColor(r.complex_theme_color),
      workerCount: toNum(r.worker_count, 1),
      segCode: r.seg_code || 'SEG-01',
      assessmentDateJalali: r.assessment_date_jalali || '-',
      assessmentVersion: toNum(r.assessment_version, 1),
      veryHighCount: toNum(r.vh_count),
      moderateCount: toNum(r.mod_count),
      totalFactors: toNum(r.total_factors),
      avgInitialScore: toNum(r.avg_initial_score),
      avgResidualScore: toNum(r.avg_residual_score),
      dominantCategory: domCat,
      dominantCategoryLabel: CATEGORY_LABEL_FA[domCat],
    };
  });

  // 6. Corrective Actions Status Breakdown by Responsible Party (vw_fact_actions)
  const actionGroupRows = await executeSql<{
    responsible_party: string;
    open_cnt: string | number;
    in_progress_cnt: string | number;
    done_cnt: string | number;
    overdue_cnt: string | number;
    total_cnt: string | number;
  }>(
    `
    SELECT
      COALESCE(NULLIF(BTRIM(responsible_party), ''), 'تعیین‌نشده') AS responsible_party,
      COUNT(*) FILTER (WHERE status = 'open') AS open_cnt,
      COUNT(*) FILTER (WHERE status = 'in_progress') AS in_progress_cnt,
      COUNT(*) FILTER (WHERE status = 'done') AS done_cnt,
      COUNT(*) FILTER (WHERE status = 'overdue') AS overdue_cnt,
      COUNT(*) AS total_cnt
    FROM vw_fact_actions
    ${actionWhereClause}
    GROUP BY COALESCE(NULLIF(BTRIM(responsible_party), ''), 'تعیین‌نشده')
    ORDER BY overdue_cnt DESC, total_cnt DESC;
    `,
    actionParams
  );

  const actionsByResponsible = actionGroupRows.map((r) => ({
    responsibleParty: r.responsible_party,
    open: toNum(r.open_cnt),
    inProgress: toNum(r.in_progress_cnt),
    done: toNum(r.done_cnt),
    overdue: toNum(r.overdue_cnt),
    total: toNum(r.total_cnt),
  }));

  // 7. 7-Dimension Job Stress Heatmap per Unit (vw_fact_risk WHERE category = 'psychosocial')
  const stressFilters: AnalyticsFilterInput = {
    complexId: filters.complexId,
    unitId: filters.unitId,
    dateFrom: filters.dateFrom,
    dateTo: filters.dateTo,
    riskRank: filters.riskRank,
    allowedComplexIds: filters.allowedComplexIds,
  };
  const stressWhere = buildFactRiskWhere(stressFilters, {
    includeCategory: false,
    includeRiskRank: true,
    includeDateRange: true,
  });

  const stressRows = await executeSql<{
    unit_id: string;
    unit_name: string;
    complex_id: string;
    complex_name: string;
    complex_theme_color: string;
    dim_key: string;
    avg_rank: string | number;
    avg_score: string | number;
    cnt: string | number;
  }>(
    `
    SELECT
      unit_id,
      unit_name,
      complex_id,
      complex_name,
      complex_theme_color,
      REPLACE(factor_key, 'psychosocial::', '') AS dim_key,
      ROUND(AVG(initial_level_rank) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default'), 2) AS avg_rank,
      ROUND(AVG(COALESCE(initial_score, initial_level_rank::numeric)) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default'), 2) AS avg_score,
      COUNT(*) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default') AS cnt
    FROM vw_fact_risk
    ${stressWhere.clause ? `${stressWhere.clause} AND` : 'WHERE'} category = 'psychosocial'
    GROUP BY unit_id, unit_name, complex_id, complex_name, complex_theme_color, REPLACE(factor_key, 'psychosocial::', '')
    ORDER BY complex_name ASC, unit_name ASC;
    `,
    stressWhere.params
  );

  const stressUnitMap = new Map<
    string,
    {
      unitId: string;
      unitName: string;
      complexId: string;
      complexName: string;
      themeColor: ComplexThemeColor;
      cells: Record<
        string,
        { avgRank: number | null; avgScore: number | null; levelFa: string; count: number }
      >;
    }
  >();

  for (const r of stressRows) {
    let unitEntry = stressUnitMap.get(r.unit_id);
    if (!unitEntry) {
      const emptyCells: Record<
        string,
        { avgRank: number | null; avgScore: number | null; levelFa: string; count: number }
      > = {};
      for (const dim of STRESS_SEVEN_DIMENSIONS) {
        emptyCells[dim.key] = { avgRank: null, avgScore: null, levelFa: 'ارزیابی نشده', count: 0 };
      }
      unitEntry = {
        unitId: r.unit_id,
        unitName: r.unit_name,
        complexId: r.complex_id,
        complexName: r.complex_name,
        themeColor: toSafeThemeColor(r.complex_theme_color),
        cells: emptyCells,
      };
      stressUnitMap.set(r.unit_id, unitEntry);
    }

    const avgRankNullable = toNullableNum(r.avg_rank);
    if (unitEntry.cells[r.dim_key] && avgRankNullable !== null) {
      const levelFa =
        avgRankNullable >= 4.5
          ? 'خیلی بالا'
          : avgRankNullable >= 3.5
            ? 'بالا'
            : avgRankNullable >= 2.5
              ? 'متوسط'
              : avgRankNullable >= 1.5
                ? 'پایین'
                : 'ناچیز';
      unitEntry.cells[r.dim_key] = {
        avgRank: avgRankNullable,
        avgScore: toNullableNum(r.avg_score),
        levelFa,
        count: toNum(r.cnt),
      };
    }
  }

  // 8. Frequent Required Training Courses per Complex (vw_fact_training_courses)
  const tcWhere = buildFactRiskWhere(filters, {
    includeCategory: false,
    includeRiskRank: false,
    includeDateRange: true,
  });

  const tcRows = await executeSql<{
    complex_id: string;
    complex_name: string;
    complex_theme_color: string;
    course_name: string;
    job_count: string | number;
    worker_reach: string | number;
  }>(
    `
    SELECT
      complex_id,
      complex_name,
      complex_theme_color,
      course_name,
      COUNT(DISTINCT job_id) AS job_count,
      COALESCE(SUM(worker_count), 0) AS worker_reach
    FROM vw_fact_training_courses
    ${tcWhere.clause}
    GROUP BY complex_id, complex_name, complex_theme_color, course_name
    ORDER BY complex_name ASC, job_count DESC, worker_reach DESC, course_name ASC;
    `,
    tcWhere.params
  );

  const tcComplexMap = new Map<
    string,
    {
      complexId: string;
      complexName: string;
      themeColor: ComplexThemeColor;
      courses: Array<{ courseName: string; jobCount: number; workerReach: number }>;
    }
  >();

  for (const r of tcRows) {
    let entry = tcComplexMap.get(r.complex_id);
    if (!entry) {
      entry = {
        complexId: r.complex_id,
        complexName: r.complex_name,
        themeColor: toSafeThemeColor(r.complex_theme_color),
        courses: [],
      };
      tcComplexMap.set(r.complex_id, entry);
    }
    if (entry.courses.length < 6) {
      entry.courses.push({
        courseName: r.course_name,
        jobCount: toNum(r.job_count),
        workerReach: toNum(r.worker_reach),
      });
    }
  }

  const topOverallCourses = [...tcRows]
    .sort((a, b) => toNum(b.job_count) - toNum(a.job_count) || toNum(b.worker_reach) - toNum(a.worker_reach))
    .slice(0, 12)
    .map((r) => ({
      courseName: r.course_name,
      complexName: r.complex_name,
      themeColor: toSafeThemeColor(r.complex_theme_color),
      jobCount: toNum(r.job_count),
      workerReach: toNum(r.worker_reach),
    }));

  // 9. Overdue Assessments (>12 months since assessment_date) from latest assessment joined with vw_dim_org & vw_dim_date
  const overdueOrgWhere = buildOrgWhere(filters, 'o');
  const overdueReviewRows = await executeSql<{
    job_id: string;
    job_title: string;
    unit_id: string;
    unit_name: string;
    complex_id: string;
    complex_name: string;
    complex_theme_color: string;
    worker_count: string | number;
    version: string | number;
    status: string;
    assessment_date: string;
    assessment_date_jalali: string;
    months_since: string | number;
  }>(
    `
    WITH latest_ra AS (
      SELECT DISTINCT ON (job_id)
        id,
        job_id,
        version,
        assessment_date,
        assessment_date_jalali,
        status::text AS status
      FROM risk_assessments
      ORDER BY job_id, version DESC, id DESC
    )
    SELECT
      o.job_id,
      o.job_title,
      o.unit_id,
      o.unit_name,
      o.complex_id,
      o.complex_name,
      o.complex_theme_color,
      o.worker_count,
      lra.version,
      lra.status,
      TO_CHAR(lra.assessment_date, 'YYYY-MM-DD') AS assessment_date,
      COALESCE(NULLIF(lra.assessment_date_jalali, ''), dd.jalali_date, '-') AS assessment_date_jalali,
      ROUND(((CURRENT_DATE - lra.assessment_date)::numeric / 30.4375), 1) AS months_since
    FROM vw_dim_org o
    INNER JOIN latest_ra lra ON lra.job_id = o.job_id
    LEFT JOIN vw_dim_date dd ON dd.date_key = lra.assessment_date
    ${overdueOrgWhere.clause ? `${overdueOrgWhere.clause} AND` : 'WHERE'}
      lra.assessment_date IS NOT NULL
      AND lra.assessment_date < (CURRENT_DATE - INTERVAL '12 months')
    ORDER BY lra.assessment_date ASC, o.complex_name ASC, o.unit_name ASC;
    `,
    overdueOrgWhere.params
  );

  const overdueReviews = overdueReviewRows.map((r) => ({
    jobId: r.job_id,
    jobTitle: r.job_title,
    unitId: r.unit_id,
    unitName: r.unit_name,
    complexId: r.complex_id,
    complexName: r.complex_name,
    themeColor: toSafeThemeColor(r.complex_theme_color),
    workerCount: toNum(r.worker_count, 1),
    assessmentVersion: toNum(r.version, 1),
    assessmentStatus: r.status || 'draft',
    lastAssessmentDate: r.assessment_date || '-',
    lastAssessmentDateJalali: r.assessment_date_jalali || '-',
    monthsSinceAssessment: toNum(r.months_since),
  }));

  const riskByComplexAndLevel = complexRows
    .filter((c) => {
      if (Array.isArray(filters.allowedComplexIds) && !filters.allowedComplexIds.includes(c.complex_id)) {
        return false;
      }
      return !filters.complexId || c.complex_id === filters.complexId;
    })
    .map((c) => {
      const rankCounts = complexRankMap.get(c.complex_id) || {};
      const totalRisks = Object.values(rankCounts).reduce((s, n) => s + n, 0);
      return {
        complexId: c.complex_id,
        complexName: c.complex_name,
        themeColor: toSafeThemeColor(c.complex_theme_color),
        totalRisks,
        rankCounts,
      };
    });

  const inProgressActionsCount = actionsByResponsible.reduce((s, a) => s + a.inProgress, 0);

  return {
    filtersApplied: filters,
    filterOptions: {
      complexes: complexRows.map((c) => ({
        id: c.complex_id,
        name: c.complex_name,
        themeColor: toSafeThemeColor(c.complex_theme_color),
      })),
      units: unitRows.map((u) => ({
        id: u.unit_id,
        complexId: u.complex_id,
        name: u.unit_name,
      })),
    },
    kpis: {
      totalJobs,
      assessedJobs,
      unassessedJobs,
      coveragePercent,
      veryHighRiskCount,
      riskReductionPercent,
      overdueActionsCount,
      workersAboveOelCount,
      oelExceedanceFactorsCount,
    },
    riskByCategory,
    cumulativeMatrix,
    complexComparison: complexRankData.comparison,
    complexRanking: complexRankData.ranking,
    unitRanking: unitRankData,
    topHighRiskJobs,
    actionsByResponsible,
    stressHeatmap: {
      dimensions: STRESS_SEVEN_DIMENSIONS,
      units: Array.from(stressUnitMap.values()),
    },
    trainingCoursesByComplex: {
      perComplex: Array.from(tcComplexMap.values()),
      topOverall: topOverallCourses,
    },
    overdueReviews,
    riskLevelsMeta,
    riskByComplexAndLevel,
    inProgressActionsCount,
  };
}

/**
 * Queries complex-level initial vs residual scores & worker-weighted risk index
 * using a single numbered parameter sequence across CTEs.
 */
async function queryComplexAggregation(filters: AnalyticsFilterInput): Promise<{
  comparison: AnalyticsOverviewResponse['complexComparison'];
  ranking: AnalyticsOverviewResponse['complexRanking'];
}> {
  const params: SqlParam[] = [];
  let idx = 1;
  const orgConds: string[] = [];
  const riskConds: string[] = [];

  if (filters.complexId) {
    const p = `$${idx++}`;
    params.push(filters.complexId);
    orgConds.push(`o.complex_id = ${p}`);
    riskConds.push(`fr.complex_id = ${p}`);
  }
  if (filters.unitId) {
    const p = `$${idx++}`;
    params.push(filters.unitId);
    orgConds.push(`o.unit_id = ${p}`);
    riskConds.push(`fr.unit_id = ${p}`);
  }
  if (filters.category) {
    const p = `$${idx++}`;
    params.push(filters.category);
    riskConds.push(`fr.category = ${p}`);
  }
  if (filters.riskRank) {
    const p = `$${idx++}`;
    params.push(filters.riskRank);
    riskConds.push(`fr.initial_level_rank = ${p}`);
  }
  if (filters.dateFrom) {
    const p = `$${idx++}`;
    params.push(filters.dateFrom);
    riskConds.push(`fr.assessment_date >= ${p}::date`);
  }
  if (filters.dateTo) {
    const p = `$${idx++}`;
    params.push(filters.dateTo);
    riskConds.push(`fr.assessment_date <= ${p}::date`);
  }

  const orgWhere = orgConds.length > 0 ? `WHERE ${orgConds.join(' AND ')}` : '';
  const riskWhere = riskConds.length > 0 ? `WHERE ${riskConds.join(' AND ')}` : '';

  const rows = await executeSql<{
    complex_id: string;
    complex_name: string;
    complex_theme_color: string;
    total_jobs: string | number;
    total_workers: string | number;
    assessed_jobs: string | number;
    factor_count: string | number;
    avg_initial_score: string | number;
    avg_residual_score: string | number;
    vh_initial: string | number;
    vh_residual: string | number;
    weighted_risk_index: string | number;
    worker_weighted_load: string | number;
  }>(
    `
    WITH org_counts AS (
      SELECT
        o.complex_id,
        o.complex_name,
        o.complex_theme_color,
        COUNT(DISTINCT o.job_id) AS total_jobs,
        COALESCE(SUM(o.worker_count), 0) AS total_workers
      FROM vw_dim_org o
      ${orgWhere}
      GROUP BY o.complex_id, o.complex_name, o.complex_theme_color
    ),
    job_risk AS (
      SELECT
        fr.complex_id,
        fr.job_id,
        MAX(fr.worker_count) AS job_workers,
        COUNT(*) AS factors_in_job,
        AVG(COALESCE(fr.initial_score, fr.initial_level_rank::numeric)) AS job_avg_init,
        AVG(COALESCE(fr.residual_score, fr.residual_level_rank::numeric, fr.initial_score, fr.initial_level_rank::numeric)) AS job_avg_res,
        COUNT(*) FILTER (WHERE fr.initial_level_rank >= 4) AS vh_init,
        COUNT(*) FILTER (WHERE fr.residual_level_rank >= 4) AS vh_res
      FROM vw_fact_risk fr
      ${riskWhere ? `${riskWhere} AND` : 'WHERE'}
        fr.initial_level_rank IS NOT NULL AND fr.level_source <> 'catalog_default'
      GROUP BY fr.complex_id, fr.job_id
    ),
    complex_risk AS (
      SELECT
        jr.complex_id,
        COUNT(DISTINCT jr.job_id) AS assessed_jobs,
        COALESCE(SUM(jr.factors_in_job), 0) AS factor_count,
        ROUND(COALESCE(AVG(jr.job_avg_init), 0), 2) AS avg_initial_score,
        ROUND(COALESCE(AVG(jr.job_avg_res), 0), 2) AS avg_residual_score,
        COALESCE(SUM(jr.vh_init), 0) AS vh_initial,
        COALESCE(SUM(jr.vh_res), 0) AS vh_residual,
        ROUND(
          COALESCE(SUM(jr.job_avg_init * jr.job_workers) / NULLIF(SUM(jr.job_workers), 0), 0),
          2
        ) AS weighted_risk_index,
        ROUND(COALESCE(SUM(jr.job_avg_init * jr.job_workers), 0), 1) AS worker_weighted_load
      FROM job_risk jr
      GROUP BY jr.complex_id
    )
    SELECT
      oc.complex_id,
      oc.complex_name,
      oc.complex_theme_color,
      oc.total_jobs,
      oc.total_workers,
      COALESCE(cr.assessed_jobs, 0) AS assessed_jobs,
      COALESCE(cr.factor_count, 0) AS factor_count,
      COALESCE(cr.avg_initial_score, 0) AS avg_initial_score,
      COALESCE(cr.avg_residual_score, 0) AS avg_residual_score,
      COALESCE(cr.vh_initial, 0) AS vh_initial,
      COALESCE(cr.vh_residual, 0) AS vh_residual,
      COALESCE(cr.weighted_risk_index, 0) AS weighted_risk_index,
      COALESCE(cr.worker_weighted_load, 0) AS worker_weighted_load
    FROM org_counts oc
    LEFT JOIN complex_risk cr ON cr.complex_id = oc.complex_id
    ORDER BY COALESCE(cr.weighted_risk_index, 0) DESC, oc.complex_name ASC;
    `,
    params
  );

  const comparison = rows.map((r) => {
    const totalJobs = toNum(r.total_jobs);
    const assessedJobs = toNum(r.assessed_jobs);
    return {
      complexId: r.complex_id,
      complexName: r.complex_name,
      themeColor: toSafeThemeColor(r.complex_theme_color),
      totalJobs,
      assessedJobs,
      unassessedJobs: Math.max(0, totalJobs - assessedJobs),
      avgInitialScore: toNum(r.avg_initial_score),
      avgResidualScore: toNum(r.avg_residual_score),
      veryHighInitialCount: toNum(r.vh_initial),
      veryHighResidualCount: toNum(r.vh_residual),
      factorCount: toNum(r.factor_count),
    };
  });

  const ranking = rows.map((r) => ({
    complexId: r.complex_id,
    complexName: r.complex_name,
    themeColor: toSafeThemeColor(r.complex_theme_color),
    weightedRiskIndex: toNum(r.weighted_risk_index),
    workerWeightedLoad: toNum(r.worker_weighted_load),
    workerCount: toNum(r.total_workers),
    assessedJobs: toNum(r.assessed_jobs),
    totalJobs: toNum(r.total_jobs),
    veryHighCount: toNum(r.vh_initial),
  }));

  return { comparison, ranking };
}

async function queryUnitAggregation(
  filters: AnalyticsFilterInput
): Promise<AnalyticsOverviewResponse['unitRanking']> {
  const params: SqlParam[] = [];
  let idx = 1;
  const orgConds: string[] = [];
  const riskConds: string[] = [];

  if (filters.complexId) {
    const p = `$${idx++}`;
    params.push(filters.complexId);
    orgConds.push(`o.complex_id = ${p}`);
    riskConds.push(`fr.complex_id = ${p}`);
  }
  if (filters.unitId) {
    const p = `$${idx++}`;
    params.push(filters.unitId);
    orgConds.push(`o.unit_id = ${p}`);
    riskConds.push(`fr.unit_id = ${p}`);
  }
  if (filters.category) {
    const p = `$${idx++}`;
    params.push(filters.category);
    riskConds.push(`fr.category = ${p}`);
  }
  if (filters.riskRank) {
    const p = `$${idx++}`;
    params.push(filters.riskRank);
    riskConds.push(`fr.initial_level_rank = ${p}`);
  }
  if (filters.dateFrom) {
    const p = `$${idx++}`;
    params.push(filters.dateFrom);
    riskConds.push(`fr.assessment_date >= ${p}::date`);
  }
  if (filters.dateTo) {
    const p = `$${idx++}`;
    params.push(filters.dateTo);
    riskConds.push(`fr.assessment_date <= ${p}::date`);
  }

  const orgWhere = orgConds.length > 0 ? `WHERE ${orgConds.join(' AND ')}` : '';
  const riskWhere = riskConds.length > 0 ? `WHERE ${riskConds.join(' AND ')}` : '';

  const rows = await executeSql<{
    unit_id: string;
    unit_name: string;
    complex_id: string;
    complex_name: string;
    complex_theme_color: string;
    total_jobs: string | number;
    total_workers: string | number;
    assessed_jobs: string | number;
    vh_count: string | number;
    weighted_risk_index: string | number;
    worker_weighted_load: string | number;
  }>(
    `
    WITH org_units AS (
      SELECT
        o.unit_id,
        o.unit_name,
        o.complex_id,
        o.complex_name,
        o.complex_theme_color,
        COUNT(DISTINCT o.job_id) AS total_jobs,
        COALESCE(SUM(o.worker_count), 0) AS total_workers
      FROM vw_dim_org o
      ${orgWhere}
      GROUP BY o.unit_id, o.unit_name, o.complex_id, o.complex_name, o.complex_theme_color
    ),
    job_risk AS (
      SELECT
        fr.unit_id,
        fr.job_id,
        MAX(fr.worker_count) AS job_workers,
        AVG(COALESCE(fr.initial_score, fr.initial_level_rank::numeric)) AS job_avg_init,
        COUNT(*) FILTER (WHERE fr.initial_level_rank >= 4) AS vh_init
      FROM vw_fact_risk fr
      ${riskWhere ? `${riskWhere} AND` : 'WHERE'}
        fr.initial_level_rank IS NOT NULL AND fr.level_source <> 'catalog_default'
      GROUP BY fr.unit_id, fr.job_id
    ),
    unit_risk AS (
      SELECT
        jr.unit_id,
        COUNT(DISTINCT jr.job_id) AS assessed_jobs,
        COALESCE(SUM(jr.vh_init), 0) AS vh_count,
        ROUND(
          COALESCE(SUM(jr.job_avg_init * jr.job_workers) / NULLIF(SUM(jr.job_workers), 0), 0),
          2
        ) AS weighted_risk_index,
        ROUND(COALESCE(SUM(jr.job_avg_init * jr.job_workers), 0), 1) AS worker_weighted_load
      FROM job_risk jr
      GROUP BY jr.unit_id
    )
    SELECT
      ou.unit_id,
      ou.unit_name,
      ou.complex_id,
      ou.complex_name,
      ou.complex_theme_color,
      ou.total_jobs,
      ou.total_workers,
      COALESCE(ur.assessed_jobs, 0) AS assessed_jobs,
      COALESCE(ur.vh_count, 0) AS vh_count,
      COALESCE(ur.weighted_risk_index, 0) AS weighted_risk_index,
      COALESCE(ur.worker_weighted_load, 0) AS worker_weighted_load
    FROM org_units ou
    LEFT JOIN unit_risk ur ON ur.unit_id = ou.unit_id
    ORDER BY
      (CASE WHEN COALESCE(ur.assessed_jobs, 0) > 0 THEN 0 ELSE 1 END) ASC,
      COALESCE(ur.weighted_risk_index, 0) DESC,
      COALESCE(ur.vh_count, 0) DESC,
      ou.unit_name ASC
    LIMIT 30;
    `,
    params
  );

  return rows.map((r) => {
    const assessedJobs = toNum(r.assessed_jobs);
    return {
      unitId: r.unit_id,
      unitName: r.unit_name,
      complexId: r.complex_id,
      complexName: r.complex_name,
      themeColor: toSafeThemeColor(r.complex_theme_color),
      weightedRiskIndex: toNum(r.weighted_risk_index),
      workerWeightedLoad: toNum(r.worker_weighted_load),
      workerCount: toNum(r.total_workers),
      assessedJobs,
      totalJobs: toNum(r.total_jobs),
      veryHighCount: toNum(r.vh_count),
      hasAssessments: assessedJobs > 0,
    };
  });
}

/**
 * Returns versioned risk progression across `risk_assessments.version`
 * for either a single selected job or aggregated over a unit/complex/org.
 */
export async function getAnalyticsTrend(
  filters: AnalyticsFilterInput & { jobId?: string }
): Promise<AnalyticsTrendResponse> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();

  const selectableJobsParams: SqlParam[] = [];
  const sjConds: string[] = [
    `j.is_active = TRUE`,
    `u.is_active = TRUE`,
    `c.is_active = TRUE`,
  ];
  let sjIdx = 1;

  if (Array.isArray(filters.allowedComplexIds)) {
    if (filters.allowedComplexIds.length === 0) {
      sjConds.push(`1 = 0`);
    } else {
      sjConds.push(`c.id = ANY($${sjIdx++}::text[])`);
      selectableJobsParams.push(filters.allowedComplexIds as unknown as SqlParam);
    }
  }
  if (filters.complexId) {
    sjConds.push(`c.id = $${sjIdx++}`);
    selectableJobsParams.push(filters.complexId);
  }
  if (filters.unitId) {
    sjConds.push(`u.id = $${sjIdx++}`);
    selectableJobsParams.push(filters.unitId);
  }

  const sjWhere = `WHERE ${sjConds.join(' AND ')}`;
  const selectableJobRows = await executeSql<{
    job_id: string;
    job_title: string;
    unit_name: string;
    complex_name: string;
    version_count: string | number;
  }>(
    `
    SELECT
      j.id AS job_id,
      j.title AS job_title,
      u.name AS unit_name,
      c.name AS complex_name,
      COUNT(ra.id) AS version_count
    FROM risk_assessments ra
    INNER JOIN exposure_jobs j ON j.id = ra.job_id
    INNER JOIN exposure_units u ON u.id = j.unit_id
    INNER JOIN exposure_complexes c ON c.id = j.complex_id
    ${sjWhere}
    GROUP BY j.id, j.title, u.name, c.name
    ORDER BY COUNT(ra.id) DESC, j.title ASC
    LIMIT 100;
    `,
    selectableJobsParams
  );

  const selectableJobs = selectableJobRows.map((r) => ({
    jobId: r.job_id,
    jobTitle: r.job_title,
    unitName: r.unit_name,
    complexName: r.complex_name,
    versionCount: toNum(r.version_count, 1),
  }));

  const safeJobId =
    filters.jobId && filters.jobId.trim().length > 0 ? filters.jobId.trim() : undefined;

  const mode: AnalyticsTrendResponse['mode'] = safeJobId
    ? 'job'
    : filters.unitId
      ? 'unit'
      : filters.complexId
        ? 'complex'
        : 'overall';

  const trendParams: SqlParam[] = [];
  const tConds: string[] = [
    `j.is_active = TRUE`,
    `u.is_active = TRUE`,
    `c.is_active = TRUE`,
  ];
  let tIdx = 1;

  if (Array.isArray(filters.allowedComplexIds)) {
    if (filters.allowedComplexIds.length === 0) {
      tConds.push(`1 = 0`);
    } else {
      tConds.push(`j.complex_id = ANY($${tIdx++}::text[])`);
      trendParams.push(filters.allowedComplexIds as unknown as SqlParam);
    }
  }
  if (safeJobId) {
    tConds.push(`ra.job_id = $${tIdx++}`);
    trendParams.push(safeJobId);
  } else {
    if (filters.complexId) {
      tConds.push(`j.complex_id = $${tIdx++}`);
      trendParams.push(filters.complexId);
    }
    if (filters.unitId) {
      tConds.push(`j.unit_id = $${tIdx++}`);
      trendParams.push(filters.unitId);
    }
  }
  if (filters.category) {
    tConds.push(`rfr.category = $${tIdx++}::hazard_category`);
    trendParams.push(filters.category);
  }

  const tWhere = `WHERE ${tConds.join(' AND ')}`;

  if (safeJobId) {
    const jobTrendRows = await executeSql<{
      version: string | number;
      assessment_date: string;
      assessment_date_jalali: string;
      status: string;
      avg_initial_score: string | number;
      avg_residual_score: string | number;
      avg_initial_rank: string | number;
      avg_residual_rank: string | number;
      vh_count: string | number;
      factor_count: string | number;
    }>(
      `
      SELECT
        ra.version,
        COALESCE(TO_CHAR(ra.assessment_date, 'YYYY-MM-DD'), '') AS assessment_date,
        COALESCE(NULLIF(ra.assessment_date_jalali, ''), dd.jalali_date, '-') AS assessment_date_jalali,
        ra.status::text AS status,
        ROUND(COALESCE(AVG(COALESCE(rfr.initial_score, rfr.initial_level_rank::numeric)) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default'), 0), 2) AS avg_initial_score,
        ROUND(COALESCE(AVG(COALESCE(rfr.residual_score, rfr.residual_level_rank::numeric, rfr.initial_score, rfr.initial_level_rank::numeric)) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default'), 0), 2) AS avg_residual_score,
        ROUND(COALESCE(AVG(rfr.initial_level_rank) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default'), 0), 2) AS avg_initial_rank,
        ROUND(COALESCE(AVG(COALESCE(rfr.residual_level_rank, rfr.initial_level_rank)) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default'), 0), 2) AS avg_residual_rank,
        COUNT(rfr.id) FILTER (WHERE rfr.initial_level_rank >= 4 AND rfr.level_source <> 'catalog_default') AS vh_count,
        COUNT(rfr.id) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default') AS factor_count
      FROM risk_assessments ra
      INNER JOIN exposure_jobs j ON j.id = ra.job_id
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      LEFT JOIN dim_date dd ON dd.date_key = ra.assessment_date
      LEFT JOIN risk_factor_results rfr ON rfr.assessment_id = ra.id AND COALESCE(rfr.is_superseded, FALSE) = FALSE
      ${tWhere}
      GROUP BY ra.id, ra.version, ra.assessment_date, ra.assessment_date_jalali, dd.jalali_date, ra.status
      ORDER BY ra.version ASC, ra.id ASC;
      `,
      trendParams
    );

    return {
      mode,
      selectableJobs,
      points: jobTrendRows.map((r) => ({
        label: `نسخه ${toNum(r.version, 1)}`,
        version: toNum(r.version, 1),
        assessmentDate: r.assessment_date || '-',
        assessmentDateJalali: r.assessment_date_jalali || '-',
        avgInitialScore: toNum(r.avg_initial_score),
        avgResidualScore: toNum(r.avg_residual_score),
        avgInitialRank: toNum(r.avg_initial_rank),
        avgResidualRank: toNum(r.avg_residual_rank),
        veryHighCount: toNum(r.vh_count),
        factorCount: toNum(r.factor_count),
        jobCount: 1,
        status: r.status || 'draft',
      })),
    };
  }

  const aggTrendRows = await executeSql<{
    version: string | number;
    assessment_date: string;
    assessment_date_jalali: string;
    avg_initial_score: string | number;
    avg_residual_score: string | number;
    avg_initial_rank: string | number;
    avg_residual_rank: string | number;
    vh_count: string | number;
    factor_count: string | number;
    job_count: string | number;
  }>(
    `
    SELECT
      ra.version,
      COALESCE(MAX(TO_CHAR(ra.assessment_date, 'YYYY-MM-DD')), '') AS assessment_date,
      COALESCE(MAX(NULLIF(ra.assessment_date_jalali, '')), MAX(dd.jalali_date), '-') AS assessment_date_jalali,
      ROUND(COALESCE(AVG(COALESCE(rfr.initial_score, rfr.initial_level_rank::numeric)) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default'), 0), 2) AS avg_initial_score,
      ROUND(COALESCE(AVG(COALESCE(rfr.residual_score, rfr.residual_level_rank::numeric, rfr.initial_score, rfr.initial_level_rank::numeric)) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default'), 0), 2) AS avg_residual_score,
      ROUND(COALESCE(AVG(rfr.initial_level_rank) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default'), 0), 2) AS avg_initial_rank,
      ROUND(COALESCE(AVG(COALESCE(rfr.residual_level_rank, rfr.initial_level_rank)) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default'), 0), 2) AS avg_residual_rank,
      COUNT(rfr.id) FILTER (WHERE rfr.initial_level_rank >= 4 AND rfr.level_source <> 'catalog_default') AS vh_count,
      COUNT(rfr.id) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default') AS factor_count,
      COUNT(DISTINCT ra.job_id) FILTER (WHERE rfr.initial_level_rank IS NOT NULL AND rfr.level_source <> 'catalog_default') AS job_count
    FROM risk_assessments ra
    INNER JOIN exposure_jobs j ON j.id = ra.job_id
    INNER JOIN exposure_units u ON u.id = j.unit_id
    INNER JOIN exposure_complexes c ON c.id = j.complex_id
    LEFT JOIN dim_date dd ON dd.date_key = ra.assessment_date
    LEFT JOIN risk_factor_results rfr ON rfr.assessment_id = ra.id AND COALESCE(rfr.is_superseded, FALSE) = FALSE
    ${tWhere}
    GROUP BY ra.version
    ORDER BY ra.version ASC;
    `,
    trendParams
  );

  return {
    mode,
    selectableJobs,
    points: aggTrendRows.map((r) => ({
      label: `نسخه ${toNum(r.version, 1)}`,
      version: toNum(r.version, 1),
      assessmentDate: r.assessment_date || '-',
      assessmentDateJalali: r.assessment_date_jalali || '-',
      avgInitialScore: toNum(r.avg_initial_score),
      avgResidualScore: toNum(r.avg_residual_score),
      avgInitialRank: toNum(r.avg_initial_rank),
      avgResidualRank: toNum(r.avg_residual_rank),
      veryHighCount: toNum(r.vh_count),
      factorCount: toNum(r.factor_count),
      jobCount: toNum(r.job_count),
      status: 'aggregated',
    })),
  };
}

/**
 * Interactive drill-down query supporting:
 * complex -> units list
 * unit -> jobs list (including "ارزیابی نشده" jobs safely)
 * job -> normalized factor rows, matrix, courses, and actions
 */
export async function getAnalyticsDrilldown(params: {
  level: 'complex' | 'unit' | 'job';
  complexId?: string;
  unitId?: string;
  jobId?: string;
  filters: AnalyticsFilterInput;
}): Promise<AnalyticsDrilldownResponse> {
  await initLocalPostgresDatabase();
  await waitForPendingPostgresSync();

  if (params.level === 'complex') {
    if (!params.complexId) {
      throw new Error('شناسه مجتمع برای باز کردن جزئیات الزامی است.');
    }

    const compRows = await executeSql<{
      complex_id: string;
      complex_name: string;
      complex_theme_color: string;
    }>(
      `
      SELECT DISTINCT complex_id, complex_name, complex_theme_color
      FROM vw_dim_org
      WHERE complex_id = $1
      LIMIT 1;
      `,
      [params.complexId]
    );
    if (compRows.length === 0) {
      throw new Error('مجتمع مورد نظر یافت نشد.');
    }
    if (
      Array.isArray(params.filters.allowedComplexIds) &&
      !params.filters.allowedComplexIds.includes(compRows[0].complex_id)
    ) {
      const err = new Error('شما مجاز به مشاهده اطلاعات این مجتمع نیستید.') as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }

    const sqlParams: SqlParam[] = [params.complexId];
    let pIdx = 2;
    const riskConds: string[] = [`fr.complex_id = $1`];

    if (params.filters.category) {
      riskConds.push(`fr.category = $${pIdx++}`);
      sqlParams.push(params.filters.category);
    }
    if (params.filters.riskRank) {
      riskConds.push(`fr.initial_level_rank = $${pIdx++}`);
      sqlParams.push(params.filters.riskRank);
    }
    if (params.filters.dateFrom) {
      riskConds.push(`fr.assessment_date >= $${pIdx++}::date`);
      sqlParams.push(params.filters.dateFrom);
    }
    if (params.filters.dateTo) {
      riskConds.push(`fr.assessment_date <= $${pIdx++}::date`);
      sqlParams.push(params.filters.dateTo);
    }

    const unitRows = await executeSql<{
      unit_id: string;
      unit_name: string;
      total_jobs: string | number;
      worker_count: string | number;
      assessed_jobs: string | number;
      vh_count: string | number;
      avg_initial_score: string | number;
      avg_residual_score: string | number;
      weighted_risk_index: string | number;
    }>(
      `
      WITH org_units AS (
        SELECT
          o.unit_id,
          o.unit_name,
          COUNT(DISTINCT o.job_id) AS total_jobs,
          COALESCE(SUM(o.worker_count), 0) AS worker_count
        FROM vw_dim_org o
        WHERE o.complex_id = $1
        GROUP BY o.unit_id, o.unit_name
      ),
      job_risk AS (
        SELECT
          fr.unit_id,
          fr.job_id,
          MAX(fr.worker_count) AS job_workers,
          AVG(COALESCE(fr.initial_score, fr.initial_level_rank::numeric)) AS job_avg_init,
          AVG(COALESCE(fr.residual_score, fr.residual_level_rank::numeric, fr.initial_score, fr.initial_level_rank::numeric)) AS job_avg_res,
          COUNT(*) FILTER (WHERE fr.initial_level_rank >= 4) AS vh_init
        FROM vw_fact_risk fr
        WHERE ${riskConds.join(' AND ')}
          AND fr.initial_level_rank IS NOT NULL
          AND fr.level_source <> 'catalog_default'
        GROUP BY fr.unit_id, fr.job_id
      ),
      unit_risk AS (
        SELECT
          jr.unit_id,
          COUNT(DISTINCT jr.job_id) AS assessed_jobs,
          COALESCE(SUM(jr.vh_init), 0) AS vh_count,
          ROUND(COALESCE(AVG(jr.job_avg_init), 0), 2) AS avg_initial_score,
          ROUND(COALESCE(AVG(jr.job_avg_res), 0), 2) AS avg_residual_score,
          ROUND(
            COALESCE(SUM(jr.job_avg_init * jr.job_workers) / NULLIF(SUM(jr.job_workers), 0), 0),
            2
          ) AS weighted_risk_index
        FROM job_risk jr
        GROUP BY jr.unit_id
      )
      SELECT
        ou.unit_id,
        ou.unit_name,
        ou.total_jobs,
        ou.worker_count,
        COALESCE(ur.assessed_jobs, 0) AS assessed_jobs,
        COALESCE(ur.vh_count, 0) AS vh_count,
        COALESCE(ur.avg_initial_score, 0) AS avg_initial_score,
        COALESCE(ur.avg_residual_score, 0) AS avg_residual_score,
        COALESCE(ur.weighted_risk_index, 0) AS weighted_risk_index
      FROM org_units ou
      LEFT JOIN unit_risk ur ON ur.unit_id = ou.unit_id
      ORDER BY
        (CASE WHEN COALESCE(ur.assessed_jobs, 0) > 0 THEN 0 ELSE 1 END) ASC,
        COALESCE(ur.weighted_risk_index, 0) DESC,
        ou.unit_name ASC;
      `,
      sqlParams
    );

    return {
      level: 'complex',
      complex: {
        id: compRows[0].complex_id,
        name: compRows[0].complex_name,
        themeColor: toSafeThemeColor(compRows[0].complex_theme_color),
      },
      units: unitRows.map((u) => {
        const totalJobs = toNum(u.total_jobs);
        const assessedJobs = toNum(u.assessed_jobs);
        return {
          unitId: u.unit_id,
          unitName: u.unit_name,
          totalJobs,
          assessedJobs,
          unassessedJobs: Math.max(0, totalJobs - assessedJobs),
          veryHighCount: toNum(u.vh_count),
          avgInitialScore: toNum(u.avg_initial_score),
          avgResidualScore: toNum(u.avg_residual_score),
          weightedRiskIndex: toNum(u.weighted_risk_index),
          workerCount: toNum(u.worker_count),
        };
      }),
    };
  }

  if (params.level === 'unit') {
    if (!params.unitId) {
      throw new Error('شناسه واحد برای باز کردن جزئیات مشاغل الزامی است.');
    }

    const unitMetaRows = await executeSql<{
      unit_id: string;
      unit_name: string;
      complex_id: string;
      complex_name: string;
      complex_theme_color: string;
    }>(
      `
      SELECT DISTINCT unit_id, unit_name, complex_id, complex_name, complex_theme_color
      FROM vw_dim_org
      WHERE unit_id = $1
      LIMIT 1;
      `,
      [params.unitId]
    );
    if (unitMetaRows.length === 0) {
      throw new Error('واحد مورد نظر یافت نشد.');
    }
    if (
      Array.isArray(params.filters.allowedComplexIds) &&
      !params.filters.allowedComplexIds.includes(unitMetaRows[0].complex_id)
    ) {
      const err = new Error('شما مجاز به مشاهده اطلاعات این مجتمع نیستید.') as Error & { statusCode?: number };
      err.statusCode = 403;
      throw err;
    }

    const sqlParams: SqlParam[] = [params.unitId];
    let pIdx = 2;
    const riskConds: string[] = [`fr.unit_id = $1`];

    if (params.filters.category) {
      riskConds.push(`fr.category = $${pIdx++}`);
      sqlParams.push(params.filters.category);
    }
    if (params.filters.riskRank) {
      riskConds.push(`fr.initial_level_rank = $${pIdx++}`);
      sqlParams.push(params.filters.riskRank);
    }
    if (params.filters.dateFrom) {
      riskConds.push(`fr.assessment_date >= $${pIdx++}::date`);
      sqlParams.push(params.filters.dateFrom);
    }
    if (params.filters.dateTo) {
      riskConds.push(`fr.assessment_date <= $${pIdx++}::date`);
      sqlParams.push(params.filters.dateTo);
    }

    const jobRows = await executeSql<{
      job_id: string;
      job_title: string;
      role_type: string;
      seg_code: string;
      worker_count: string | number;
      assessment_version: string | number | null;
      assessment_date_jalali: string | null;
      vh_count: string | number;
      mod_count: string | number;
      factor_count: string | number;
      avg_initial_score: string | number;
      avg_residual_score: string | number;
      dominant_category: string | null;
    }>(
      `
      WITH org_jobs AS (
        SELECT
          o.job_id,
          o.job_title,
          o.role_type,
          o.seg_code,
          o.worker_count
        FROM vw_dim_org o
        WHERE o.unit_id = $1
      ),
      filtered AS (
        SELECT *
        FROM vw_fact_risk fr
        WHERE ${riskConds.join(' AND ')}
      ),
      job_cat_rank AS (
        SELECT
          job_id,
          category,
          ROW_NUMBER() OVER (
            PARTITION BY job_id
            ORDER BY
              COUNT(*) FILTER (WHERE initial_level_rank >= 4 AND level_source <> 'catalog_default') DESC,
              AVG(initial_level_rank) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default') DESC NULLS LAST,
              COUNT(*) DESC
          ) AS rn
        FROM filtered
        GROUP BY job_id, category
      ),
      job_risk AS (
        SELECT
          job_id,
          MAX(assessment_version) AS assessment_version,
          MAX(assessment_date_jalali) AS assessment_date_jalali,
          COUNT(*) FILTER (WHERE initial_level_rank >= 4 AND level_source <> 'catalog_default') AS vh_count,
          COUNT(*) FILTER (WHERE initial_level_rank = 3 AND level_source <> 'catalog_default') AS mod_count,
          COUNT(*) AS factor_count,
          ROUND(COALESCE(AVG(COALESCE(initial_score, initial_level_rank::numeric)) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default'), 0), 2) AS avg_initial_score,
          ROUND(COALESCE(AVG(COALESCE(residual_score, residual_level_rank::numeric, initial_score, initial_level_rank::numeric)) FILTER (WHERE initial_level_rank IS NOT NULL AND level_source <> 'catalog_default'), 0), 2) AS avg_residual_score
        FROM filtered
        GROUP BY job_id
      )
      SELECT
        oj.job_id,
        oj.job_title,
        oj.role_type,
        oj.seg_code,
        oj.worker_count,
        jr.assessment_version,
        jr.assessment_date_jalali,
        COALESCE(jr.vh_count, 0) AS vh_count,
        COALESCE(jr.mod_count, 0) AS mod_count,
        COALESCE(jr.factor_count, 0) AS factor_count,
        COALESCE(jr.avg_initial_score, 0) AS avg_initial_score,
        COALESCE(jr.avg_residual_score, 0) AS avg_residual_score,
        jcr.category AS dominant_category
      FROM org_jobs oj
      LEFT JOIN job_risk jr ON jr.job_id = oj.job_id
      LEFT JOIN job_cat_rank jcr ON jcr.job_id = oj.job_id AND jcr.rn = 1
      ORDER BY
        (CASE WHEN jr.assessment_version IS NOT NULL THEN 0 ELSE 1 END) ASC,
        COALESCE(jr.vh_count, 0) DESC,
        COALESCE(jr.avg_initial_score, 0) DESC,
        oj.job_title ASC;
      `,
      sqlParams
    );

    return {
      level: 'unit',
      complex: {
        id: unitMetaRows[0].complex_id,
        name: unitMetaRows[0].complex_name,
        themeColor: toSafeThemeColor(unitMetaRows[0].complex_theme_color),
      },
      unit: {
        id: unitMetaRows[0].unit_id,
        name: unitMetaRows[0].unit_name,
        complexId: unitMetaRows[0].complex_id,
        complexName: unitMetaRows[0].complex_name,
        themeColor: toSafeThemeColor(unitMetaRows[0].complex_theme_color),
      },
      jobs: jobRows.map((j) => {
        const hasAssessment = j.assessment_version !== null;
        return {
          jobId: j.job_id,
          jobTitle: j.job_title,
          roleType: j.role_type,
          segCode: j.seg_code || 'SEG-01',
          workerCount: toNum(j.worker_count, 1),
          hasAssessment,
          assessmentVersion: toNullableNum(j.assessment_version),
          assessmentDateJalali: j.assessment_date_jalali || null,
          veryHighCount: toNum(j.vh_count),
          moderateCount: toNum(j.mod_count),
          factorCount: toNum(j.factor_count),
          avgInitialScore: toNum(j.avg_initial_score),
          avgResidualScore: toNum(j.avg_residual_score),
          dominantCategoryLabel: hasAssessment && j.dominant_category
            ? CATEGORY_LABEL_FA[toSafeCategory(j.dominant_category)]
            : 'ارزیابی نشده',
        };
      }),
    };
  }

  // level === 'job'
  if (!params.jobId) {
    throw new Error('شناسه شغل برای مشاهده جزئیات عوامل الزامی است.');
  }

  const jobOrgRows = await executeSql<{
    job_id: string;
    job_title: string;
    complex_id: string;
    complex_name: string;
    complex_theme_color: string;
    unit_id: string;
    unit_name: string;
    role_type: string;
    work_type: string;
    seg_code: string;
    worker_count: string | number;
    shift_pattern: string;
  }>(
    `
    SELECT
      job_id, job_title, complex_id, complex_name, complex_theme_color,
      unit_id, unit_name, role_type, work_type, seg_code, worker_count, shift_pattern
    FROM vw_dim_org
    WHERE job_id = $1
    LIMIT 1;
    `,
    [params.jobId]
  );

  if (jobOrgRows.length === 0) {
    throw new Error('شغل مورد نظر یافت نشد.');
  }

  const jobMeta = jobOrgRows[0];
  if (
    Array.isArray(params.filters.allowedComplexIds) &&
    !params.filters.allowedComplexIds.includes(jobMeta.complex_id)
  ) {
    const err = new Error('شما مجاز به مشاهده اطلاعات این مجتمع نیستید.') as Error & { statusCode?: number };
    err.statusCode = 403;
    throw err;
  }

  const latestAssessmentRows = await executeSql<{
    version: string | number;
    assessment_date_jalali: string | null;
    status: string;
    prepared_by: string | null;
    reviewed_by: string | null;
    approved_by: string | null;
  }>(
    `
    SELECT version, assessment_date_jalali, status::text AS status, prepared_by, reviewed_by, approved_by
    FROM risk_assessments
    WHERE job_id = $1
    ORDER BY version DESC, id DESC
    LIMIT 1;
    `,
    [params.jobId]
  );

  const factorSqlParams: SqlParam[] = [params.jobId];
  let fIdx = 2;
  const fConds: string[] = [`job_id = $1`];
  if (params.filters.category) {
    fConds.push(`category = $${fIdx++}`);
    factorSqlParams.push(params.filters.category);
  }
  if (params.filters.riskRank) {
    fConds.push(`initial_level_rank = $${fIdx++}`);
    factorSqlParams.push(params.filters.riskRank);
  }

  const factorRows = await executeSql<{
    factor_result_id: string | number;
    category: string;
    factor_key: string;
    factor_name: string;
    measured_text: string | null;
    measured_value: string | number | null;
    oel: string | number | null;
    al: string | number | null;
    unit_of_measure: string | null;
    initial_er: string | number | null;
    initial_hr: string | number | null;
    initial_score: string | number | null;
    initial_level_rank: string | number | null;
    initial_level_fa: string;
    level_source: string | null;
    level_basis: string | null;
    residual_score: string | number | null;
    residual_level_rank: string | number | null;
    residual_level_fa: string | null;
    exposure_to_oel_ratio: string | number | null;
    risk_reduction_percent: string | number | null;
    hazard_code: string | null;
    hazard_group: string | null;
    recommended_controls: string | null;
    is_superseded: boolean | null;
    superseded_by: string | number | null;
    source_unit_name: string | null;
  }>(
    `
    WITH latest_assessments AS (
      SELECT DISTINCT ON (ra.job_id, COALESCE(ra.merged_from_job_id, ''))
        ra.id,
        ra.job_id,
        ra.merged_from_job_id,
        ra.version,
        ra.created_at
      FROM risk_assessments ra
      WHERE ra.job_id = $1
      ORDER BY ra.job_id, COALESCE(ra.merged_from_job_id, ''), ra.version DESC, ra.id DESC
    ),
    job_all_factors AS (
      SELECT
        rfr.id AS factor_result_id,
        la.job_id,
        rfr.category::text AS category,
        rfr.factor_key,
        rfr.factor_name,
        rfr.measured_text,
        rfr.measured_value,
        rfr.oel,
        rfr.al,
        rfr.unit_of_measure,
        rfr.initial_er,
        rfr.initial_hr,
        rfr.initial_score,
        rfr.initial_level_rank,
        COALESCE(rl_init.label_fa, 'ارزیابی‌نشده') AS initial_level_fa,
        rfr.level_source,
        rfr.level_basis,
        rfr.residual_score,
        rfr.residual_level_rank,
        rl_res.label_fa AS residual_level_fa,
        CASE
          WHEN rfr.oel IS NOT NULL AND rfr.oel > 0 AND rfr.measured_value IS NOT NULL
            THEN ROUND(rfr.measured_value / rfr.oel, 4)
          ELSE NULL
        END AS exposure_to_oel_ratio,
        CASE
          WHEN rfr.initial_score IS NOT NULL AND rfr.initial_score > 0 AND rfr.residual_score IS NOT NULL
            THEN ROUND(((rfr.initial_score - rfr.residual_score) / rfr.initial_score) * 100.0, 2)
          ELSE NULL
        END AS risk_reduction_percent,
        rfr.hazard_code,
        rfr.hazard_group,
        rfr.recommended_controls,
        COALESCE(rfr.is_superseded, FALSE) AS is_superseded,
        rfr.superseded_by,
        COALESCE(NULLIF(BTRIM(rfr.source_unit_name), ''), su.name, u.name) AS source_unit_name
      FROM risk_factor_results rfr
      INNER JOIN latest_assessments la ON la.id = rfr.assessment_id
      INNER JOIN exposure_jobs j ON j.id = la.job_id
      INNER JOIN exposure_units u ON u.id = j.unit_id
      LEFT JOIN exposure_jobs sj ON sj.id = la.merged_from_job_id
      LEFT JOIN exposure_units su ON su.id = sj.unit_id
      LEFT JOIN risk_levels rl_init ON rl_init.rank = rfr.initial_level_rank
      LEFT JOIN risk_levels rl_res ON rl_res.rank = rfr.residual_level_rank
    )
    SELECT *
    FROM job_all_factors
    WHERE ${fConds.join(' AND ')}
    ORDER BY
      initial_level_rank DESC NULLS LAST,
      category ASC,
      factor_name ASC,
      is_superseded ASC,
      factor_result_id ASC;
    `,
    factorSqlParams
  );

  // Cumulative Matrix for this job from vw_fact_risk (respecting unfiltered job totals or filtered)
  const jobCatDistRows = await executeSql<{
    category: string;
    v5: string | number;
    v4: string | number;
    v3: string | number;
    v2: string | number;
    v1: string | number;
    unassessed: string | number;
  }>(
    `
    SELECT
      category,
      COUNT(*) FILTER (WHERE initial_level_rank = 5 AND level_source <> 'catalog_default') AS v5,
      COUNT(*) FILTER (WHERE initial_level_rank = 4 AND level_source <> 'catalog_default') AS v4,
      COUNT(*) FILTER (WHERE initial_level_rank = 3 AND level_source <> 'catalog_default') AS v3,
      COUNT(*) FILTER (WHERE initial_level_rank = 2 AND level_source <> 'catalog_default') AS v2,
      COUNT(*) FILTER (WHERE initial_level_rank = 1 AND level_source <> 'catalog_default') AS v1,
      COUNT(*) FILTER (WHERE initial_level_rank IS NULL OR level_source = 'catalog_default') AS unassessed
    FROM vw_fact_risk
    WHERE job_id = $1
    GROUP BY category;
    `,
    [params.jobId]
  );

  const jobCatMap = new Map<
    FiveHazardCategory,
    { v5: number; v4: number; v3: number; v2: number; v1: number; unassessed: number }
  >();
  for (const r of jobCatDistRows) {
    jobCatMap.set(toSafeCategory(r.category), {
      v5: toNum(r.v5),
      v4: toNum(r.v4),
      v3: toNum(r.v3),
      v2: toNum(r.v2),
      v1: toNum(r.v1),
      unassessed: toNum(r.unassessed),
    });
  }

  const courseRows = await executeSql<{ course_name: string }>(
    `SELECT course_name FROM vw_fact_training_courses WHERE job_id = $1 ORDER BY course_name ASC;`,
    [params.jobId]
  );

  const actionRows = await executeSql<{
    action_id: string;
    title: string;
    responsible_party: string;
    status: string;
    risk_reduction_percent: string | number;
    due_date: string | null;
  }>(
    `
    SELECT action_id, title, responsible_party, status, risk_reduction_percent, TO_CHAR(due_date, 'YYYY-MM-DD') AS due_date
    FROM vw_fact_actions
    WHERE job_id = $1
    ORDER BY created_at DESC;
    `,
    [params.jobId]
  );

  const hasAssessment = latestAssessmentRows.length > 0;
  const la = latestAssessmentRows[0];

  return {
    level: 'job',
    complex: {
      id: jobMeta.complex_id,
      name: jobMeta.complex_name,
      themeColor: toSafeThemeColor(jobMeta.complex_theme_color),
    },
    unit: {
      id: jobMeta.unit_id,
      name: jobMeta.unit_name,
      complexId: jobMeta.complex_id,
      complexName: jobMeta.complex_name,
      themeColor: toSafeThemeColor(jobMeta.complex_theme_color),
    },
    job: {
      jobId: jobMeta.job_id,
      jobTitle: jobMeta.job_title,
      complexId: jobMeta.complex_id,
      complexName: jobMeta.complex_name,
      themeColor: toSafeThemeColor(jobMeta.complex_theme_color),
      unitId: jobMeta.unit_id,
      unitName: jobMeta.unit_name,
      roleType: jobMeta.role_type,
      workType: jobMeta.work_type,
      segCode: jobMeta.seg_code,
      workerCount: toNum(jobMeta.worker_count, 1),
      shiftPattern: jobMeta.shift_pattern,
      hasAssessment,
      assessmentVersion: la ? toNum(la.version, 1) : null,
      assessmentDateJalali: la?.assessment_date_jalali || null,
      assessmentStatus: la?.status || null,
      preparedBy: la?.prepared_by || null,
      reviewedBy: la?.reviewed_by || null,
      approvedBy: la?.approved_by || null,
    },
    factors: factorRows.map((f) => {
      const cat = toSafeCategory(f.category);
      return {
        factorResultId: toNum(f.factor_result_id),
        category: cat,
        categoryLabelFa: CATEGORY_LABEL_FA[cat],
        factorKey: f.factor_key,
        factorName: f.factor_name,
        measuredText: f.measured_text,
        measuredValue: toNullableNum(f.measured_value),
        oel: toNullableNum(f.oel),
        al: toNullableNum(f.al),
        unitOfMeasure: f.unit_of_measure,
        initialEr: toNullableNum(f.initial_er),
        initialHr: toNullableNum(f.initial_hr),
        initialScore: toNullableNum(f.initial_score),
        initialLevelRank: toNullableNum(f.initial_level_rank),
        initialLevelFa: f.initial_level_fa || 'ارزیابی‌نشده',
        levelSource: f.level_source || undefined,
        levelBasis: f.level_basis || null,
        residualScore: toNullableNum(f.residual_score),
        residualLevelRank: toNullableNum(f.residual_level_rank),
        residualLevelFa: f.residual_level_fa,
        exposureToOelRatio: toNullableNum(f.exposure_to_oel_ratio),
        riskReductionPercent: toNullableNum(f.risk_reduction_percent),
        hazardCode: f.hazard_code,
        hazardGroup: f.hazard_group,
        recommendedControls: f.recommended_controls,
        isSuperseded: Boolean(f.is_superseded),
        supersededBy: toNullableNum(f.superseded_by),
        sourceUnitName: f.source_unit_name || null,
      };
    }),
    jobCumulativeMatrix: buildCumulativeMatrixFromCategoryCounts(jobCatMap),
    jobTrainingCourses: courseRows.map((c) => c.course_name),
    jobActions: actionRows.map((a) => ({
      actionId: a.action_id,
      title: a.title,
      responsibleParty: a.responsible_party,
      status: a.status,
      riskReductionPercent: toNum(a.risk_reduction_percent),
      dueDate: a.due_date,
    })),
  };
}
