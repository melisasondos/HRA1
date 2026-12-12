import test from 'node:test';
import assert from 'node:assert/strict';
import type { AnalyticsOverviewDto, AnalyticsTrendDto } from './analyticsApiService';
import {
  buildReportTableDataset,
  DEFAULT_REPORT_ID,
  deriveGroup1Metrics,
  filterReportCatalog,
  REPORT_CATALOG,
  REPORT_GROUPS,
  resolveInitialReportId,
} from '../utils/managementReportTransform';

function createMockOverview(options?: { includeHigherLevel?: boolean; includeRank5?: boolean }): AnalyticsOverviewDto {
  const includeHigher = options?.includeHigherLevel ?? true;
  const includeRank5 = options?.includeRank5 ?? false;

  const riskLevelsMeta = [
    { rank: 1, code: 'negligible', labelFa: 'ناچیز', labelEn: 'Negligible', colorHex: '#A7F3D0', sortOrder: 1 },
    { rank: 2, code: 'low', labelFa: 'پایین', labelEn: 'Low', colorHex: '#34D399', sortOrder: 2 },
    { rank: 3, code: 'moderate', labelFa: 'متوسط', labelEn: 'Moderate', colorHex: '#FBBF24', sortOrder: 3 },
    ...(includeHigher
      ? [{ rank: 4, code: 'very_high', labelFa: 'خیلی بالا', labelEn: 'Very High', colorHex: '#EF4444', sortOrder: 4 }]
      : []),
    ...(includeRank5
      ? [{ rank: 5, code: 'critical', labelFa: 'بحرانی', labelEn: 'Critical', colorHex: '#991B1B', sortOrder: 5 }]
      : []),
  ];

  const complexACounts: Record<number, number> = {
    1: 10,
    2: 40,
    3: 150,
  };
  if (includeHigher) complexACounts[4] = 50;
  if (includeRank5) complexACounts[5] = 12;

  const complexBCounts: Record<number, number> = {
    1: 5,
    2: 20,
    3: 90,
  };
  if (includeHigher) complexBCounts[4] = 30;

  const sumCounts = (counts: Record<number, number>) =>
    Object.values(counts).reduce((a, b) => a + b, 0);

  return {
    filtersApplied: {},
    filterOptions: {
      complexes: [
        { id: 'c1', name: 'پتروشیمی الف', themeColor: 'teal' },
        { id: 'c2', name: 'پتروشیمی ب', themeColor: 'crimson' },
      ],
      units: [
        { id: 'u1', complexId: 'c1', name: 'واحد ۱' },
        { id: 'u2', complexId: 'c2', name: 'واحد ۲' },
      ],
    },
    kpis: {
      totalJobs: 100,
      assessedJobs: 65,
      unassessedJobs: 35,
      coveragePercent: 65,
      veryHighRiskCount: includeHigher ? 80 : 0,
      riskReductionPercent: 24.5,
      overdueActionsCount: 4,
      workersAboveOelCount: 120,
      oelExceedanceFactorsCount: 18,
    },
    riskByCategory: [
      { category: 'physical', labelFa: 'عوامل فیزیکی', veryHigh: 50, moderate: 140, low: 35, negligible: 10, total: 235 },
      { category: 'chemical', labelFa: 'مواد شیمیایی', veryHigh: 30, moderate: 100, low: 25, negligible: 5, total: 160 },
    ],
    cumulativeMatrix: [
      {
        rowKey: 'physical',
        label: 'فیزیکی',
        hazardTypeSummary: 'صدا، گرما',
        veryHigh: 50,
        veryHighPct: 21.3,
        moderate: 140,
        moderatePct: 59.6,
        low: 35,
        lowPct: 14.9,
        negligible: 10,
        negligiblePct: 4.3,
        total: 235,
        isTotalRow: false,
      },
      {
        rowKey: 'total',
        label: 'جمع کل',
        hazardTypeSummary: 'همه',
        veryHigh: 80,
        veryHighPct: 20.3,
        moderate: 240,
        moderatePct: 60.8,
        low: 60,
        lowPct: 15.2,
        negligible: 15,
        negligiblePct: 3.8,
        total: 395,
        isTotalRow: true,
      },
    ],
    complexComparison: [
      {
        complexId: 'c1',
        complexName: 'پتروشیمی الف',
        themeColor: 'teal',
        totalJobs: 60,
        assessedJobs: 40,
        unassessedJobs: 20,
        avgInitialScore: 3.4,
        avgResidualScore: 2.3,
        veryHighInitialCount: 50,
        veryHighResidualCount: 10,
        factorCount: sumCounts(complexACounts),
      },
      {
        complexId: 'c2',
        complexName: 'پتروشیمی ب',
        themeColor: 'crimson',
        totalJobs: 40,
        assessedJobs: 25,
        unassessedJobs: 15,
        avgInitialScore: 3.1,
        avgResidualScore: 2.1,
        veryHighInitialCount: 30,
        veryHighResidualCount: 8,
        factorCount: sumCounts(complexBCounts),
      },
    ],
    complexRanking: [
      {
        complexId: 'c1',
        complexName: 'پتروشیمی الف',
        themeColor: 'teal',
        weightedRiskIndex: 42.5,
        workerWeightedLoad: 850,
        workerCount: 200,
        assessedJobs: 40,
        totalJobs: 60,
        veryHighCount: 50,
      },
    ],
    unitRanking: [
      {
        unitId: 'u1',
        unitName: 'واحد ۱',
        complexId: 'c1',
        complexName: 'پتروشیمی الف',
        themeColor: 'teal',
        weightedRiskIndex: 42.5,
        workerWeightedLoad: 850,
        workerCount: 200,
        assessedJobs: 40,
        totalJobs: 60,
        veryHighCount: 50,
        hasAssessments: true,
      },
    ],
    topHighRiskJobs: [
      {
        jobId: 'j1',
        jobTitle: 'اپراتور کمپرسور',
        unitId: 'u1',
        unitName: 'واحد ۱',
        complexId: 'c1',
        complexName: 'پتروشیمی الف',
        themeColor: 'teal',
        workerCount: 25,
        segCode: 'SEG-01',
        assessmentDateJalali: '۱۴۰۳/۰۸/۱۲',
        assessmentVersion: 2,
        veryHighCount: 4,
        moderateCount: 3,
        totalFactors: 8,
        avgInitialScore: 4.1,
        avgResidualScore: 2.8,
        dominantCategory: 'physical',
        dominantCategoryLabel: 'عوامل فیزیکی',
      },
    ],
    actionsByResponsible: [
      { responsibleParty: 'رئیس تعمیرات', open: 3, inProgress: 7, done: 5, overdue: 2, total: 17 },
      { responsibleParty: 'سرپرست ایمنی', open: 1, inProgress: 4, done: 6, overdue: 0, total: 11 },
    ],
    stressHeatmap: {
      dimensions: [{ key: 'demand', labelFa: 'تقاضا', shortLabelFa: 'تقاضا' }],
      units: [
        {
          unitId: 'u1',
          unitName: 'واحد ۱',
          complexId: 'c1',
          complexName: 'پتروشیمی الف',
          themeColor: 'teal',
          cells: {
            demand: { avgRank: 3.0, avgScore: 3.1, levelFa: 'متوسط', count: 12 },
          },
        },
      ],
    },
    trainingCoursesByComplex: {
      perComplex: [
        {
          complexId: 'c1',
          complexName: 'پتروشیمی الف',
          themeColor: 'teal',
          courses: [{ courseName: 'حفاظت شنوایی', jobCount: 14, workerReach: 90 }],
        },
      ],
      topOverall: [
        { courseName: 'حفاظت شنوایی', complexName: 'پتروشیمی الف', themeColor: 'teal', jobCount: 14, workerReach: 90 },
      ],
    },
    overdueReviews: [
      {
        jobId: 'j1',
        jobTitle: 'اپراتور کمپرسور',
        unitId: 'u1',
        unitName: 'واحد ۱',
        complexId: 'c1',
        complexName: 'پتروشیمی الف',
        themeColor: 'teal',
        workerCount: 25,
        assessmentVersion: 1,
        assessmentStatus: 'approved',
        lastAssessmentDate: '2023-05-01',
        lastAssessmentDateJalali: '۱۴۰۲/۰۲/۱۱',
        monthsSinceAssessment: 18.4,
      },
    ],
    riskLevelsMeta,
    riskByComplexAndLevel: [
      {
        complexId: 'c1',
        complexName: 'پتروشیمی الف',
        themeColor: 'teal',
        totalRisks: sumCounts(complexACounts),
        rankCounts: complexACounts,
      },
      {
        complexId: 'c2',
        complexName: 'پتروشیمی ب',
        themeColor: 'crimson',
        totalRisks: sumCounts(complexBCounts),
        rankCounts: complexBCounts,
      },
    ],
    inProgressActionsCount: 11,
  };
}

test('REPORT_CATALOG defines 15 unique reports across 5 groups in exact menu order', () => {
  assert.equal(REPORT_GROUPS.length, 5);
  assert.equal(REPORT_CATALOG.length, 15);
  const ids = new Set(REPORT_CATALOG.map((r) => r.id));
  assert.equal(ids.size, 15);
  REPORT_CATALOG.forEach((item, index) => {
    assert.equal(item.order, index + 1);
    assert.ok(item.title.length > 0);
    assert.ok(item.whatItTells.length > 10);
  });
});

test('resolveInitialReportId respects hash, then valid localStorage, then Chart 1 default', () => {
  assert.equal(resolveInitialReportId('#stress-heatmap', 'actions-by-responsible'), 'stress-heatmap');
  assert.equal(resolveInitialReportId('#invalid-hash', 'weighted-ranking'), 'weighted-ranking');
  assert.equal(resolveInitialReportId('', 'top-high-risk-jobs'), 'top-high-risk-jobs');
  assert.equal(resolveInitialReportId('', 'bad-stored-id'), DEFAULT_REPORT_ID);
  assert.equal(resolveInitialReportId(null, null), 'risk-by-complex');
});

test('filterReportCatalog matches normalized Persian characters (Arabic vs Persian yeh/kaf)', () => {
  const byTitle = filterReportCatalog('كيفيت');
  assert.equal(byTitle.length, 0);
  const byComplex = filterReportCatalog('مجتمع');
  assert.ok(byComplex.some((r) => r.id === 'risk-by-complex'));
  assert.ok(byComplex.some((r) => r.id === 'initial-vs-residual'));
});

test('deriveGroup1Metrics enforces sum invariant across Charts 1, 2, 3, and 4 (with higher level rank 4 & 5)', () => {
  const overview = createMockOverview({ includeHigherLevel: true, includeRank5: true });
  const g1 = deriveGroup1Metrics(overview);

  // Chart 1 total evaluated === sum of all level columns (including higher levels)
  assert.equal(g1.chart1Totals.evaluatedSum, 407);
  assert.equal(g1.chart1Totals.levelsSum, g1.chart1Totals.evaluatedSum);
  assert.equal(g1.hasHigherLevels, true);
  assert.equal(g1.chart1Totals.acceptableSum, 15);
  assert.equal(g1.chart1Totals.lowImportanceSum, 60);
  assert.equal(g1.chart1Totals.moderateImportanceSum, 240);
  assert.equal(g1.chart1Totals.higherRisksSum, 92); // 80 (rank 4) + 12 (rank 5)

  // Chart 2 sum === Chart 1 evaluated sum
  assert.equal(g1.chart2Total, g1.chart1Totals.evaluatedSum);

  // Chart 3 donut center total === Chart 2 sum
  assert.equal(g1.chart3CenterTotal, g1.chart2Total);

  // Chart 4 acceptability donut sum === Chart 1 evaluated sum
  assert.equal(g1.chart4Total, g1.chart1Totals.evaluatedSum);
  assert.equal(g1.chart4AcceptabilitySlices[0].count, 15 + 60); // rank 1 + 2
  assert.equal(g1.chart4AcceptabilitySlices[1].count, 240 + 92); // rank 3 + 4 + 5

  // Mapping subtitle reflects risk_levels labels dynamically
  assert.ok(g1.levelMappingSubtitle.includes('ناچیز'));
  assert.ok(g1.levelMappingSubtitle.includes('خیلی بالا'));
  assert.ok(g1.levelMappingSubtitle.includes('بحرانی'));

  // Chart 5 job completion totals
  assert.equal(g1.chart5Totals.totalJobs, 100);
  assert.equal(g1.chart5Totals.assessedJobs, 65);
  assert.equal(g1.chart5Totals.unassessedJobs, 35);

  // Intro KPIs
  assert.equal(g1.introKpis.totalRisksEvaluated, 407);
  assert.equal(g1.introKpis.inProgressActionsCount, 11);
  assert.equal(g1.introKpis.overdueReviewsCount, 1);
});

test('deriveGroup1Metrics omits higher-level bar when only ranks 1..3 exist', () => {
  const overview = createMockOverview({ includeHigherLevel: false, includeRank5: false });
  const g1 = deriveGroup1Metrics(overview);

  assert.equal(g1.hasHigherLevels, false);
  assert.equal(g1.chart1Totals.higherRisksSum, 0);
  assert.equal(g1.chart1Totals.evaluatedSum, g1.chart1Totals.levelsSum);
  assert.equal(g1.chart2DistributionBars.length, 3);
  assert.equal(g1.chart2Total, g1.chart1Totals.evaluatedSum);
});

test('buildReportTableDataset produces valid non-empty tables for all 15 reports', () => {
  const overview = createMockOverview({ includeHigherLevel: true });
  const trend: AnalyticsTrendDto = {
    mode: 'overall',
    selectableJobs: [],
    points: [
      {
        label: 'نسخه ۱',
        version: 1,
        assessmentDate: '2025-01-01',
        assessmentDateJalali: '۱۴۰۳/۱۰/۱۲',
        avgInitialScore: 3.4,
        avgResidualScore: 2.2,
        avgInitialRank: 3.1,
        avgResidualRank: 2.1,
        veryHighCount: 15,
        factorCount: 120,
        jobCount: 18,
        status: 'approved',
      },
    ],
  };

  for (const item of REPORT_CATALOG) {
    const ds = buildReportTableDataset(item.id, overview, trend, 'units');
    assert.ok(ds.headers.length >= 3, `${item.id} headers missing`);
    assert.ok(ds.rows.length >= 1, `${item.id} rows missing`);
    assert.ok(ds.fileBaseName.length > 0);
  }
});
