import { apiFetch } from './authService';
import type { ComplexThemeColor, FiveHazardCategory } from '../types';

export interface AnalyticsFilterState {
  complexId?: string;
  unitId?: string;
  category?: FiveHazardCategory | '';
  dateFrom?: string;
  dateTo?: string;
  riskRank?: '' | '1' | '2' | '3' | '4' | '5';
}

export interface CumulativeMatrixRowDto {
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

export interface AnalyticsOverviewDto {
  filtersApplied: Record<string, unknown>;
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
  cumulativeMatrix: CumulativeMatrixRowDto[];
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
    dimensions: Array<{ key: string; labelFa: string; shortLabelFa: string }>;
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

export interface AnalyticsTrendDto {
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

export interface AnalyticsDrilldownDto {
  level: 'complex' | 'unit' | 'job';
  complex?: { id: string; name: string; themeColor: ComplexThemeColor };
  unit?: {
    id: string;
    name: string;
    complexId: string;
    complexName: string;
    themeColor: ComplexThemeColor;
  };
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
  jobCumulativeMatrix?: CumulativeMatrixRowDto[];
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

export class AnalyticsApiError extends Error {
  public readonly status: number;
  public readonly code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AnalyticsApiError';
    this.status = status;
    this.code = code;
  }
}

function buildFilterQueryString(
  filters: AnalyticsFilterState,
  extra: Record<string, string | undefined> = {}
): string {
  const sp = new URLSearchParams();
  if (filters.complexId) sp.set('complexId', filters.complexId);
  if (filters.unitId) sp.set('unitId', filters.unitId);
  if (filters.category) sp.set('category', filters.category);
  if (filters.dateFrom) sp.set('dateFrom', filters.dateFrom);
  if (filters.dateTo) sp.set('dateTo', filters.dateTo);
  if (filters.riskRank) sp.set('riskRank', filters.riskRank);
  for (const [k, v] of Object.entries(extra)) {
    if (v) sp.set(k, v);
  }
  const qs = sp.toString();
  return qs ? `?${qs}` : '';
}

async function fetchAnalyticsJson<T>(url: string): Promise<T> {
  const res = await apiFetch(url);
  const body = (await res.json().catch(() => ({}))) as {
    error?: string;
    message?: string;
  };
  if (!res.ok) {
    throw new AnalyticsApiError(
      body.message || body.error || 'خطا در دریافت داده‌های گزارش مدیریتی',
      res.status,
      body.error
    );
  }
  return body as T;
}

export async function fetchAnalyticsOverview(
  filters: AnalyticsFilterState
): Promise<AnalyticsOverviewDto> {
  return fetchAnalyticsJson<AnalyticsOverviewDto>(
    `/api/analytics/overview${buildFilterQueryString(filters)}`
  );
}

export async function fetchAnalyticsTrend(
  filters: AnalyticsFilterState,
  jobId?: string
): Promise<AnalyticsTrendDto> {
  return fetchAnalyticsJson<AnalyticsTrendDto>(
    `/api/analytics/trend${buildFilterQueryString(filters, { jobId })}`
  );
}

export async function fetchAnalyticsDrilldown(
  level: 'complex' | 'unit' | 'job',
  target: { complexId?: string; unitId?: string; jobId?: string },
  filters: AnalyticsFilterState
): Promise<AnalyticsDrilldownDto> {
  return fetchAnalyticsJson<AnalyticsDrilldownDto>(
    `/api/analytics/drilldown${buildFilterQueryString(filters, {
      level,
      complexId: target.complexId,
      unitId: target.unitId,
      jobId: target.jobId,
    })}`
  );
}
