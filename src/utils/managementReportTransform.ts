import type { AnalyticsOverviewDto, AnalyticsTrendDto } from '../services/analyticsApiService';
import { formatFaNumber, toFaDigits } from './persianAndExport';

export type ReportGroupId =
  | 'official'
  | 'overview'
  | 'analysis'
  | 'actions'
  | 'monitoring'
  | 'training-review';

export type ReportId =
  | 'official-distribution-by-complex'
  | 'official-stacked-percent'
  | 'official-complex-comparison'
  | 'risk-by-complex'
  | 'job-risk-distribution'
  | 'job-risk-share'
  | 'health-hazard-acceptability'
  | 'health-hazard-completion'
  | 'risk-by-category'
  | 'cumulative-matrix'
  | 'initial-vs-residual'
  | 'weighted-ranking'
  | 'top-high-risk-jobs'
  | 'actions-by-responsible'
  | 'risk-trend'
  | 'stress-heatmap'
  | 'training-courses'
  | 'overdue-reviews';

export type ReportSourceBadge = 'official' | 'cohra';

export interface ReportCatalogItem {
  id: ReportId;
  order: number;
  groupId: ReportGroupId;
  groupTitle: string;
  title: string;
  whatItTells: string;
  hasDateFilter: boolean;
  defaultTableOpen: boolean;
  isNew: boolean;
  sourceBadge: ReportSourceBadge;
}

export interface ReportGroupDefinition {
  id: ReportGroupId;
  title: string;
  sourceBadge: ReportSourceBadge;
}

export const REPORT_GROUPS: ReadonlyArray<ReportGroupDefinition> = [
  { id: 'official', title: 'گزارش‌های رسمی سازمان (اکسل مرجع)', sourceBadge: 'official' },
  { id: 'overview', title: 'گروه ۱ — نمای کلی (COHRA)', sourceBadge: 'cohra' },
  { id: 'analysis', title: 'گروه ۲ — تحلیل ریسک (COHRA)', sourceBadge: 'cohra' },
  { id: 'actions', title: 'گروه ۳ — اقدامات (COHRA)', sourceBadge: 'cohra' },
  { id: 'monitoring', title: 'گروه ۴ — پایش و روند (COHRA)', sourceBadge: 'cohra' },
  { id: 'training-review', title: 'گروه ۵ — آموزش و بازنگری (COHRA)', sourceBadge: 'cohra' },
];

export const REPORT_CATALOG: ReadonlyArray<ReportCatalogItem> = [
  {
    id: 'official-distribution-by-complex',
    order: 1,
    groupId: 'official',
    groupTitle: 'گزارش‌های رسمی سازمان',
    title: 'توزیع ریسک‌های رسمی به تفکیک مجتمع',
    whatItTells:
      'تعداد ریسک‌های رسمی در سه سطح قابل قبول، کم‌اهمیت و اهمیت متوسط را مستقیماً از جدول org_summary_assessment (ردیف‌های شیت مجتمع‌ها) برای ۸ مجتمع مقایسه می‌کند.',
    hasDateFilter: false,
    defaultTableOpen: true,
    isNew: true,
    sourceBadge: 'official',
  },
  {
    id: 'official-stacked-percent',
    order: 2,
    groupId: 'official',
    groupTitle: 'گزارش‌های رسمی سازمان',
    title: 'درصد سه‌بخشی ریسک‌های رسمی در هر مجتمع',
    whatItTells:
      'سهم درصدی قابل قبول، کم‌اهمیت و اهمیت متوسط از کل ریسک‌های رسمی هر مجتمع را در قالب میله‌ی پشته‌ای ۱۰۰٪ نشان می‌دهد.',
    hasDateFilter: false,
    defaultTableOpen: false,
    isNew: true,
    sourceBadge: 'official',
  },
  {
    id: 'official-complex-comparison',
    order: 3,
    groupId: 'official',
    groupTitle: 'گزارش‌های رسمی سازمان',
    title: 'مقایسه‌ی کل ریسک‌ها و مشاغل رسمی مجتمع‌ها',
    whatItTells:
      'مجموع ریسک‌های رسمی ارزیابی‌شده و تعداد مشاغل ثبت‌شده در هر مجتمع را کنار یکدیگر مقایسه می‌کند.',
    hasDateFilter: false,
    defaultTableOpen: false,
    isNew: true,
    sourceBadge: 'official',
  },
  {
    id: 'risk-by-complex',
    order: 4,
    groupId: 'overview',
    groupTitle: 'گروه ۱ — نمای کلی',
    title: 'تعداد ریسک‌های ارزیابی‌شده به تفکیک مجتمع/شرکت',
    whatItTells:
      'تعداد کل ردیف‌های ریسک ارزیابی‌شده (شغل × عامل) و توزیع آن‌ها در سطوح ریسک COHRA را برای هر مجتمع نشان می‌دهد تا حجم مواجهه و کانون‌های اولویت‌دار مشخص شود.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: true,
    sourceBadge: 'cohra',
  },
  {
    id: 'job-risk-distribution',
    order: 5,
    groupId: 'overview',
    groupTitle: 'گروه ۱ — نمای کلی',
    title: 'توزیع سطح ریسک‌های ارزیابی‌شده مشاغل',
    whatItTells:
      'تعداد و درصد ردیف‌های ریسک ارزیابی‌شده را در هر سطح ریسک COHRA در کل محدوده انتخابی نمایش می‌دهد.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: true,
    sourceBadge: 'cohra',
  },
  {
    id: 'job-risk-share',
    order: 6,
    groupId: 'overview',
    groupTitle: 'گروه ۱ — نمای کلی',
    title: 'درصد ریسک‌های ارزیابی‌شده مشاغل',
    whatItTells:
      'سهم درصدی هر سطح ریسک COHRA از مجموع کل ریسک‌های ارزیابی‌شده مشاغل را به‌صورت نمودار حلقه‌ای همراه با جمع کل در مرکز نمایش می‌دهد.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: true,
    sourceBadge: 'cohra',
  },
  {
    id: 'health-hazard-acceptability',
    order: 7,
    groupId: 'overview',
    groupTitle: 'گروه ۱ — نمای کلی',
    title: 'درصد ارزیابی مخاطرات بهداشتی',
    whatItTells:
      'نسبت مخاطرات بهداشتی در محدوده قابل قبول در برابر غیرقابل قبول (نیازمند مداخله کنترلی) را مقایسه می‌کند.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: true,
    sourceBadge: 'cohra',
  },
  {
    id: 'health-hazard-completion',
    order: 8,
    groupId: 'overview',
    groupTitle: 'گروه ۱ — نمای کلی',
    title: 'تعداد مخاطرات بهداشتی انجام‌شده',
    whatItTells:
      'تعداد مشاغل مشمول ارزیابی مخاطرات بهداشتی را در برابر تعداد ارزیابی‌های انجام‌شده به تفکیک هر مجتمع مقایسه می‌کند.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: true,
    sourceBadge: 'cohra',
  },
  {
    id: 'risk-by-category',
    order: 9,
    groupId: 'analysis',
    groupTitle: 'گروه ۲ — تحلیل ریسک',
    title: 'توزیع سطح ریسک به تفکیک دسته‌ی عامل',
    whatItTells:
      'تعداد عوامل ارزیابی‌شده در پنج تراز خیلی بالا تا ناچیز (و موارد ارزیابی‌نشده) را برای پنج دسته خطرات (فیزیکی، شیمیایی، ارگونومی، بیولوژیکی و روانی) نشان می‌دهد.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'cumulative-matrix',
    order: 10,
    groupId: 'analysis',
    groupTitle: 'گروه ۲ — تحلیل ریسک',
    title: 'ماتریس تجمیعی مخاطرات شغلی (منطبق با کاربرگ رسمی COHRA)',
    whatItTells:
      'فراوانی و درصد سطح ریسک اولیه را در قالب ماتریس تجمیعی رسمی COHRA برای گروه‌های فیزیکی، شیمیایی و سایر مخاطرات ارائه می‌کند.',
    hasDateFilter: true,
    defaultTableOpen: true,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'initial-vs-residual',
    order: 11,
    groupId: 'analysis',
    groupTitle: 'گروه ۲ — تحلیل ریسک',
    title: 'مقایسه‌ی ریسک اولیه و باقیمانده (قبل و بعد از کنترل) به تفکیک مجتمع',
    whatItTells:
      'میانگین نمره ریسک اولیه و ریسک باقیمانده را برای سنجش اثربخشی کنترل‌ها در هر مجتمع مقایسه می‌کند و امکان بررسی جزئیات واحدها را می‌دهد.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'weighted-ranking',
    order: 12,
    groupId: 'analysis',
    groupTitle: 'گروه ۲ — تحلیل ریسک',
    title: 'رتبه‌بندی بر اساس شاخص ریسک وزندار با تعداد نفرات',
    whatItTells:
      'واحدها و مجتمع‌ها را بر اساس بار تجمعی ریسک متناسب با تعداد شاغلین در معرض مواجهه رتبه‌بندی می‌کند.',
    hasDateFilter: true,
    defaultTableOpen: true,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'top-high-risk-jobs',
    order: 13,
    groupId: 'analysis',
    groupTitle: 'گروه ۲ — تحلیل ریسک',
    title: '۱۰ شغل پرریسک و دسته‌ی غالب ریسک',
    whatItTells:
      'ده شغل دارای بیشترین تعداد عوامل خیلی بالا و بالاترین میانگین نمره ریسک را به همراه دسته غالب خطر معرفی می‌کند.',
    hasDateFilter: true,
    defaultTableOpen: true,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'actions-by-responsible',
    order: 14,
    groupId: 'actions',
    groupTitle: 'گروه ۳ — اقدامات',
    title: 'وضعیت اقدام‌های اصلاحی به تفکیک مسئول',
    whatItTells:
      'تعداد اقدامات اصلاحی باز، در حال انجام، انجام‌شده و تأخیردار را به تفکیک نقش یا واحد مسئول اجرا نشان می‌دهد.',
    hasDateFilter: false,
    defaultTableOpen: false,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'risk-trend',
    order: 15,
    groupId: 'monitoring',
    groupTitle: 'گروه ۴ — پایش و روند',
    title: 'روند زمانی و نسخه‌ای ریسک (بر اساس تاریخچه نسخه‌های ارزیابی)',
    whatItTells:
      'تغییرات میانگین ریسک اولیه، ریسک باقیمانده و عوامل خیلی بالا را در نسخه‌های پیاپی ارزیابی ردیابی می‌کند.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'stress-heatmap',
    order: 16,
    groupId: 'monitoring',
    groupTitle: 'گروه ۴ — پایش و روند',
    title: 'نقشه‌ی حرارتی هفت بُعد استرس شغلی (HSE) در واحدها',
    whatItTells:
      'میانگین رتبه و وضعیت ریسک هفت بُعد تقاضا، کنترل، نقش، ارتباطات، حمایت مسئولین، حمایت همکاران و تغییرات را در واحدها نمایش می‌دهد.',
    hasDateFilter: true,
    defaultTableOpen: true,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'training-courses',
    order: 17,
    groupId: 'training-review',
    groupTitle: 'گروه ۵ — آموزش و بازنگری',
    title: 'پرتکرارترین دوره‌های آموزشی موردنیاز در هر مجتمع',
    whatItTells:
      'دوره‌های آموزشی موردنیاز استخراج‌شده از آخرین کاربرگ ارزیابی مشاغل و تعداد نفرات تحت پوشش را در هر مجتمع نشان می‌دهد.',
    hasDateFilter: true,
    defaultTableOpen: false,
    isNew: false,
    sourceBadge: 'cohra',
  },
  {
    id: 'overdue-reviews',
    order: 18,
    groupId: 'training-review',
    groupTitle: 'گروه ۵ — آموزش و بازنگری',
    title: 'فهرست کاربرگ‌های نیازمند بازنگری (بیش از ۱۲ ماه گذشته)',
    whatItTells:
      'مشاغلی را که بیش از ۱۲ ماه از تاریخ آخرین ارزیابی آن‌ها گذشته است برای برنامه‌ریزی بازنگری ادواری فهرست می‌کند.',
    hasDateFilter: false,
    defaultTableOpen: true,
    isNew: false,
    sourceBadge: 'cohra',
  },
];

export const DEFAULT_REPORT_ID: ReportId = 'risk-by-complex';

export const OVERVIEW_COLORS = {
  total: '#1e3a8a', // آبی تیره (جمع)
  acceptable: '#16a34a', // سبز (قابل قبول)
  lowImportance: '#f59e0b', // نارنجی/زرد (اهمیت کم)
  moderateImportance: '#ef4444', // قرمز (اهمیت متوسط / غیرقابل قبول)
  higherRisk: '#991b1b', // قرمز تیره (سطح بالاتر: خیلی بالا)
} as const;

export const REPORT_ID_SET = new Set<string>(REPORT_CATALOG.map((r) => r.id));

export function isValidReportId(id: string | null | undefined): id is ReportId {
  return typeof id === 'string' && REPORT_ID_SET.has(id);
}

export function resolveInitialReportId(
  hash: string | null | undefined,
  storedId: string | null | undefined
): ReportId {
  const cleanedHash = String(hash || '').replace(/^#/, '').trim();
  if (isValidReportId(cleanedHash)) return cleanedHash;
  if (isValidReportId(storedId)) return storedId;
  return DEFAULT_REPORT_ID;
}

export function normalizeFaSearch(value: string): string {
  return String(value || '')
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200c\s]+/g, ' ')
    .trim()
    .toLowerCase();
}

export function filterReportCatalog(query: string): ReportCatalogItem[] {
  const q = normalizeFaSearch(query);
  if (!q) return [...REPORT_CATALOG];
  return REPORT_CATALOG.filter(
    (item) =>
      normalizeFaSearch(item.title).includes(q) ||
      normalizeFaSearch(item.groupTitle).includes(q)
  );
}

export interface Group1ComplexRow {
  complexId: string;
  complexName: string;
  evaluated: number;
  acceptable: number;
  lowImportance: number;
  moderateImportance: number;
  higherRisks: number;
}

export interface Group1DistributionBar {
  key: string;
  label: string;
  sourceLevelFa: string;
  rank: number;
  count: number;
  percent: number;
  color: string;
  isHigherLevel: boolean;
}

export interface Group1CompletionRow {
  complexId: string;
  complexName: string;
  totalJobs: number;
  assessedJobs: number;
  unassessedJobs: number;
  coveragePercent: number;
}

export interface Group1DerivedMetrics {
  riskLevels: Array<{
    rank: number;
    code: string;
    labelFa: string;
    colorHex: string;
  }>;
  hasHigherLevels: boolean;
  levelMappingSubtitle: string;
  acceptabilityMappingSubtitle: string;
  chart1ComplexRows: Group1ComplexRow[];
  chart1Totals: {
    evaluatedSum: number;
    acceptableSum: number;
    lowImportanceSum: number;
    moderateImportanceSum: number;
    higherRisksSum: number;
    levelsSum: number;
  };
  chart2DistributionBars: Group1DistributionBar[];
  chart2Total: number;
  chart3DonutSlices: Group1DistributionBar[];
  chart3CenterTotal: number;
  chart4AcceptabilitySlices: Array<{
    key: 'acceptable' | 'unacceptable';
    label: string;
    detailLabel: string;
    count: number;
    percent: number;
    color: string;
  }>;
  chart4Total: number;
  chart5CompletionRows: Group1CompletionRow[];
  chart5Totals: {
    totalJobs: number;
    assessedJobs: number;
    unassessedJobs: number;
    coveragePercent: number;
  };
  introKpis: {
    totalRisksEvaluated: number;
    acceptableCount: number;
    acceptablePercent: number;
    negligibleCount: number;
    lowCount: number;
    inProgressActionsCount: number;
    overdueReviewsCount: number;
  };
}

function round1(part: number, total: number): number {
  if (total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

const FALLBACK_RISK_LEVELS = [
  { rank: 1, code: 'negligible', labelFa: 'ناچیز', labelEn: 'Negligible', colorHex: '#A7F3D0', sortOrder: 1 },
  { rank: 2, code: 'low', labelFa: 'پایین', labelEn: 'Low', colorHex: '#34D399', sortOrder: 2 },
  { rank: 3, code: 'moderate', labelFa: 'متوسط', labelEn: 'Moderate', colorHex: '#FBBF24', sortOrder: 3 },
  { rank: 4, code: 'high', labelFa: 'بالا', labelEn: 'High', colorHex: '#F97316', sortOrder: 4 },
  { rank: 5, code: 'very_high', labelFa: 'خیلی بالا', labelEn: 'Very High', colorHex: '#EF4444', sortOrder: 5 },
];

export function deriveGroup1Metrics(overview: AnalyticsOverviewDto): Group1DerivedMetrics {
  const rawLevels =
    overview.riskLevelsMeta && overview.riskLevelsMeta.length > 0
      ? [...overview.riskLevelsMeta].sort((a, b) => a.sortOrder - b.sortOrder || a.rank - b.rank)
      : FALLBACK_RISK_LEVELS;

  const levelByRank = new Map<number, { rank: number; code: string; labelFa: string; colorHex: string }>();
  for (const rl of rawLevels) {
    levelByRank.set(rl.rank, {
      rank: rl.rank,
      code: rl.code,
      labelFa: rl.labelFa,
      colorHex: rl.colorHex,
    });
  }

  const rank1Label = levelByRank.get(1)?.labelFa || 'ناچیز';
  const rank2Label = levelByRank.get(2)?.labelFa || 'پایین';
  const rank3Label = levelByRank.get(3)?.labelFa || 'متوسط';

  // Build complex-level rows from riskByComplexAndLevel (or safe fallback from cumulativeMatrix/complexComparison)
  const complexSource =
    overview.riskByComplexAndLevel && overview.riskByComplexAndLevel.length > 0
      ? overview.riskByComplexAndLevel
      : overview.complexComparison.map((c) => ({
          complexId: c.complexId,
          complexName: c.complexName,
          themeColor: c.themeColor,
          totalRisks: c.factorCount,
          rankCounts: { 4: c.veryHighInitialCount } as Record<number, number>,
        }));

  const globalRankCounts = new Map<number, number>();
  const chart1ComplexRows: Group1ComplexRow[] = complexSource.map((c) => {
    let acceptable = 0;
    let lowImportance = 0;
    let moderateImportance = 0;
    let higherRisks = 0;
    let total = 0;

    for (const [rankStr, countVal] of Object.entries(c.rankCounts || {})) {
      const rank = Number(rankStr);
      const count = Number(countVal) || 0;
      total += count;
      globalRankCounts.set(rank, (globalRankCounts.get(rank) || 0) + count);
      if (rank <= 1) acceptable += count;
      else if (rank === 2) lowImportance += count;
      else if (rank === 3) moderateImportance += count;
      else higherRisks += count;
    }

    return {
      complexId: c.complexId,
      complexName: c.complexName,
      evaluated: total > 0 ? total : c.totalRisks || 0,
      acceptable,
      lowImportance,
      moderateImportance,
      higherRisks,
    };
  });

  // If fallback lacked rank 1..3 breakdown per complex, reconcile with cumulativeMatrix total row
  const matrixTotalRow = overview.cumulativeMatrix.find((r) => r.isTotalRow);
  if (!overview.riskByComplexAndLevel && matrixTotalRow) {
    globalRankCounts.set(1, matrixTotalRow.negligible);
    globalRankCounts.set(2, matrixTotalRow.low);
    globalRankCounts.set(3, matrixTotalRow.moderate);
    globalRankCounts.set(4, matrixTotalRow.veryHigh);
  }

  const evaluatedSum = chart1ComplexRows.reduce((s, r) => s + r.evaluated, 0);
  const acceptableSum = chart1ComplexRows.reduce((s, r) => s + r.acceptable, 0);
  const lowImportanceSum = chart1ComplexRows.reduce((s, r) => s + r.lowImportance, 0);
  const moderateImportanceSum = chart1ComplexRows.reduce((s, r) => s + r.moderateImportance, 0);
  const higherRisksSum = chart1ComplexRows.reduce((s, r) => s + r.higherRisks, 0);
  const levelsSum = acceptableSum + lowImportanceSum + moderateImportanceSum + higherRisksSum;

  const higherRanks = Array.from(
    new Set([
      ...rawLevels.filter((l) => l.rank >= 4).map((l) => l.rank),
      ...Array.from(globalRankCounts.keys()).filter((r) => r >= 4),
    ])
  ).sort((a, b) => a - b);

  const hasHigherLevels = higherRanks.some((r) => (globalRankCounts.get(r) || 0) > 0);

  const chart2DistributionBars: Group1DistributionBar[] = [
    {
      key: 'acceptable',
      label: 'قابل قبول',
      sourceLevelFa: rank1Label,
      rank: 1,
      count: acceptableSum,
      percent: round1(acceptableSum, evaluatedSum),
      color: OVERVIEW_COLORS.acceptable,
      isHigherLevel: false,
    },
    {
      key: 'lowImportance',
      label: 'اهمیت کم',
      sourceLevelFa: rank2Label,
      rank: 2,
      count: lowImportanceSum,
      percent: round1(lowImportanceSum, evaluatedSum),
      color: OVERVIEW_COLORS.lowImportance,
      isHigherLevel: false,
    },
    {
      key: 'moderateImportance',
      label: 'اهمیت متوسط',
      sourceLevelFa: rank3Label,
      rank: 3,
      count: moderateImportanceSum,
      percent: round1(moderateImportanceSum, evaluatedSum),
      color: OVERVIEW_COLORS.moderateImportance,
      isHigherLevel: false,
    },
  ];

  for (const hRank of higherRanks) {
    const hCount = globalRankCounts.get(hRank) || 0;
    if (hCount > 0 || hRank === 4) {
      const hMeta = levelByRank.get(hRank);
      const hLabel = hMeta?.labelFa || (hRank === 4 ? 'خیلی بالا' : `سطح ${hRank}`);
      if (hCount > 0) {
        chart2DistributionBars.push({
          key: `higher_${hRank}`,
          label: `${hLabel} (سطح بالاتر)`,
          sourceLevelFa: hLabel,
          rank: hRank,
          count: hCount,
          percent: round1(hCount, evaluatedSum),
          color: OVERVIEW_COLORS.higherRisk,
          isHigherLevel: true,
        });
      }
    }
  }

  const chart2Total = chart2DistributionBars.reduce((s, b) => s + b.count, 0);
  const chart3DonutSlices = chart2DistributionBars.map((b) => ({ ...b }));
  const chart3CenterTotal = chart2Total;

  // Chart 4: Acceptable (ranks 1+2: ناچیز و پایین) vs Unacceptable (ranks 3+4+: متوسط و خیلی بالا)
  const acceptableHealthCount = acceptableSum + lowImportanceSum;
  const unacceptableHealthCount = moderateImportanceSum + higherRisksSum;
  const chart4Total = acceptableHealthCount + unacceptableHealthCount;

  const chart4AcceptabilitySlices = [
    {
      key: 'acceptable' as const,
      label: 'قابل قبول',
      detailLabel: `${rank1Label} و ${rank2Label}`,
      count: acceptableHealthCount,
      percent: round1(acceptableHealthCount, chart4Total),
      color: OVERVIEW_COLORS.acceptable,
    },
    {
      key: 'unacceptable' as const,
      label: 'غیرقابل قبول',
      detailLabel:
        higherRisksSum > 0
          ? `${rank3Label} و سطوح بالاتر (${higherRanks.map((r) => levelByRank.get(r)?.labelFa || `سطح ${r}`).join('، ')})`
          : rank3Label,
      count: unacceptableHealthCount,
      percent: round1(unacceptableHealthCount, chart4Total),
      color: OVERVIEW_COLORS.moderateImportance,
    },
  ];

  // Chart 5: Completed vs Total Jobs across complexes
  const chart5CompletionRows: Group1CompletionRow[] = overview.complexComparison.map((c) => ({
    complexId: c.complexId,
    complexName: c.complexName,
    totalJobs: c.totalJobs,
    assessedJobs: c.assessedJobs,
    unassessedJobs: c.unassessedJobs,
    coveragePercent: round1(c.assessedJobs, c.totalJobs),
  }));
  const totalJobsSum = chart5CompletionRows.reduce((s, r) => s + r.totalJobs, 0);
  const assessedJobsSum = chart5CompletionRows.reduce((s, r) => s + r.assessedJobs, 0);

  const higherLabelsDesc = higherRanks
    .filter((r) => (globalRankCounts.get(r) || 0) > 0)
    .map(
      (r) =>
        `«${levelByRank.get(r)?.labelFa || `سطح ${toFaDigits(r)}`}» (رتبه ${toFaDigits(r)}: ${formatFaNumber(globalRankCounts.get(r) || 0)} مورد)`
    )
    .join('، ');

  const levelMappingSubtitle =
    `نگاشت از جدول risk_levels: قابل قبول ← «${rank1Label}» (رتبه ۱) | اهمیت کم ← «${rank2Label}» (رتبه ۲) | اهمیت متوسط ← «${rank3Label}» (رتبه ۳)` +
    (higherLabelsDesc ? ` | سطح بالاتر (نمایش جداگانه): ${higherLabelsDesc}` : '');

  const acceptabilityMappingSubtitle =
    `نگاشت از جدول risk_levels: قابل قبول ← «${rank1Label}» و «${rank2Label}» (رتبه ۱ و ۲: ${formatFaNumber(acceptableHealthCount)} مورد) | غیرقابل قبول ← «${rank3Label}» و سطوح بالاتر (${formatFaNumber(unacceptableHealthCount)} مورد)`;

  const inProgressActionsCount =
    overview.inProgressActionsCount !== undefined
      ? overview.inProgressActionsCount
      : overview.actionsByResponsible.reduce((s, a) => s + a.inProgress, 0);

  return {
    riskLevels: rawLevels.map((l) => ({
      rank: l.rank,
      code: l.code,
      labelFa: l.labelFa,
      colorHex: l.colorHex,
    })),
    hasHigherLevels,
    levelMappingSubtitle,
    acceptabilityMappingSubtitle,
    chart1ComplexRows,
    chart1Totals: {
      evaluatedSum,
      acceptableSum,
      lowImportanceSum,
      moderateImportanceSum,
      higherRisksSum,
      levelsSum,
    },
    chart2DistributionBars,
    chart2Total,
    chart3DonutSlices,
    chart3CenterTotal,
    chart4AcceptabilitySlices,
    chart4Total,
    chart5CompletionRows,
    chart5Totals: {
      totalJobs: totalJobsSum,
      assessedJobs: assessedJobsSum,
      unassessedJobs: Math.max(0, totalJobsSum - assessedJobsSum),
      coveragePercent: round1(assessedJobsSum, totalJobsSum),
    },
    introKpis: {
      totalRisksEvaluated: evaluatedSum,
      acceptableCount: acceptableHealthCount,
      acceptablePercent: round1(acceptableHealthCount, chart4Total),
      negligibleCount: acceptableSum,
      lowCount: lowImportanceSum,
      inProgressActionsCount,
      overdueReviewsCount: overview.overdueReviews.length,
    },
  };
}

export interface ReportTableDataset {
  fileBaseName: string;
  sheetName: string;
  headers: string[];
  rows: Array<Array<string | number>>;
}

export function buildReportTableDataset(
  reportId: ReportId,
  overview: AnalyticsOverviewDto,
  trend: AnalyticsTrendDto | null,
  rankingTab: 'units' | 'complexes' = 'units'
): ReportTableDataset {
  const g1 = deriveGroup1Metrics(overview);

  switch (reportId) {
    case 'risk-by-complex':
      return {
        fileBaseName: 'risk-by-complex',
        sheetName: 'ریسک به تفکیک مجتمع',
        headers: g1.hasHigherLevels
          ? ['مجتمع/شرکت', 'ارزیابی‌شده (جمع)', 'قابل قبول', 'اهمیت کم', 'اهمیت متوسط', 'خیلی بالا (سطح بالاتر)']
          : ['مجتمع/شرکت', 'ارزیابی‌شده (جمع)', 'قابل قبول', 'اهمیت کم', 'اهمیت متوسط'],
        rows: [
          ...g1.chart1ComplexRows.map((r) =>
            g1.hasHigherLevels
              ? [r.complexName, r.evaluated, r.acceptable, r.lowImportance, r.moderateImportance, r.higherRisks]
              : [r.complexName, r.evaluated, r.acceptable, r.lowImportance, r.moderateImportance]
          ),
          g1.hasHigherLevels
            ? [
                'جمع کل',
                g1.chart1Totals.evaluatedSum,
                g1.chart1Totals.acceptableSum,
                g1.chart1Totals.lowImportanceSum,
                g1.chart1Totals.moderateImportanceSum,
                g1.chart1Totals.higherRisksSum,
              ]
            : [
                'جمع کل',
                g1.chart1Totals.evaluatedSum,
                g1.chart1Totals.acceptableSum,
                g1.chart1Totals.lowImportanceSum,
                g1.chart1Totals.moderateImportanceSum,
              ],
        ],
      };

    case 'job-risk-distribution':
    case 'job-risk-share':
      return {
        fileBaseName: reportId,
        sheetName: 'توزیع سطح ریسک مشاغل',
        headers: ['سطح ریسک (برچسب گزارش)', 'سطح متناظر در risk_levels', 'تعداد', 'درصد'],
        rows: [
          ...g1.chart2DistributionBars.map((b) => [b.label, b.sourceLevelFa, b.count, `${b.percent}%`]),
          ['جمع کل', '—', g1.chart2Total, g1.chart2Total > 0 ? '100%' : '0%'],
        ],
      };

    case 'health-hazard-acceptability':
      return {
        fileBaseName: 'health-hazard-acceptability',
        sheetName: 'قابل قبول و غیرقابل قبول',
        headers: ['وضعیت پذیرش', 'سطوح مشمول (risk_levels)', 'تعداد', 'درصد'],
        rows: [
          ...g1.chart4AcceptabilitySlices.map((s) => [s.label, s.detailLabel, s.count, `${s.percent}%`]),
          ['جمع کل', '—', g1.chart4Total, g1.chart4Total > 0 ? '100%' : '0%'],
        ],
      };

    case 'health-hazard-completion':
      return {
        fileBaseName: 'health-hazard-completion',
        sheetName: 'مخاطرات انجام‌شده',
        headers: ['مجتمع/شرکت', 'کل مشاغل مشمول', 'ارزیابی انجام‌شده', 'ارزیابی‌نشده', 'درصد پوشش'],
        rows: [
          ...g1.chart5CompletionRows.map((c) => [
            c.complexName,
            c.totalJobs,
            c.assessedJobs,
            c.unassessedJobs,
            `${c.coveragePercent}%`,
          ]),
          [
            'جمع کل',
            g1.chart5Totals.totalJobs,
            g1.chart5Totals.assessedJobs,
            g1.chart5Totals.unassessedJobs,
            `${g1.chart5Totals.coveragePercent}%`,
          ],
        ],
      };

    case 'risk-by-category':
      return {
        fileBaseName: 'risk-by-category',
        sheetName: 'ریسک به تفکیک دسته',
        headers: ['دسته‌ی عامل', 'خیلی بالا', 'بالا', 'متوسط', 'پایین', 'ناچیز', 'ارزیابی‌نشده', 'مجموع ارزیابی‌شده'],
        rows: overview.riskByCategory.map((c) => [
          c.labelFa,
          c.veryHigh,
          c.high ?? 0,
          c.moderate,
          c.low,
          c.negligible,
          c.unassessed ?? 0,
          c.total,
        ]),
      };

    case 'cumulative-matrix':
      return {
        fileBaseName: 'cumulative-risk-matrix',
        sheetName: 'ماتریس تجمیعی COHRA',
        headers: [
          'دسته‌بندی خطرات',
          'خیلی بالا (تعداد)',
          'خیلی بالا (%)',
          'بالا (تعداد)',
          'بالا (%)',
          'متوسط (تعداد)',
          'متوسط (%)',
          'پایین (تعداد)',
          'پایین (%)',
          'ناچیز (تعداد)',
          'ناچیز (%)',
          'ارزیابی‌نشده',
          'مجموع ارزیابی‌شده',
        ],
        rows: overview.cumulativeMatrix.map((m) => [
          m.label,
          m.veryHigh,
          `${m.veryHighPct}%`,
          m.high ?? 0,
          `${m.highPct ?? 0}%`,
          m.moderate,
          `${m.moderatePct}%`,
          m.low,
          `${m.lowPct}%`,
          m.negligible,
          `${m.negligiblePct}%`,
          m.unassessed ?? 0,
          m.total,
        ]),
      };

    case 'initial-vs-residual':
      return {
        fileBaseName: 'initial-vs-residual-by-complex',
        sheetName: 'اولیه در برابر باقیمانده',
        headers: ['مجتمع', 'کل مشاغل', 'ارزیابی‌شده', 'تعداد عوامل', 'میانگین ریسک اولیه', 'میانگین ریسک باقیمانده'],
        rows: overview.complexComparison.map((c) => [
          c.complexName,
          c.totalJobs,
          c.assessedJobs,
          c.factorCount,
          c.avgInitialScore,
          c.avgResidualScore,
        ]),
      };

    case 'weighted-ranking':
      return rankingTab === 'complexes'
        ? {
            fileBaseName: 'complex-weighted-ranking',
            sheetName: 'رتبه‌بندی مجتمع‌ها',
            headers: ['رتبه', 'مجتمع', 'شاخص وزندار', 'بار ریسک نفرات', 'تعداد نفرات', 'ارزیابی‌شده / کل', 'خیلی بالا'],
            rows: overview.complexRanking.map((c, idx) => [
              idx + 1,
              c.complexName,
              c.weightedRiskIndex,
              c.workerWeightedLoad,
              c.workerCount,
              `${c.assessedJobs}/${c.totalJobs}`,
              c.veryHighCount,
            ]),
          }
        : {
            fileBaseName: 'unit-weighted-ranking',
            sheetName: 'رتبه‌بندی واحدها',
            headers: ['رتبه', 'واحد', 'مجتمع', 'شاخص وزندار', 'بار ریسک نفرات', 'تعداد نفرات', 'ارزیابی‌شده / کل', 'خیلی بالا'],
            rows: overview.unitRanking.map((u, idx) => [
              idx + 1,
              u.unitName,
              u.complexName,
              u.weightedRiskIndex,
              u.workerWeightedLoad,
              u.workerCount,
              `${u.assessedJobs}/${u.totalJobs}`,
              u.veryHighCount,
            ]),
          };

    case 'top-high-risk-jobs':
      return {
        fileBaseName: 'top-10-high-risk-jobs',
        sheetName: '۱۰ شغل پرریسک',
        headers: [
          'رتبه',
          'شغل',
          'مجتمع',
          'واحد',
          'نفرات',
          'SEG',
          'دسته غالب ریسک',
          'خیلی بالا',
          'میانگین اولیه',
          'میانگین باقیمانده',
          'تاریخ ارزیابی',
        ],
        rows: overview.topHighRiskJobs.map((j, idx) => [
          idx + 1,
          j.jobTitle,
          j.complexName,
          j.unitName,
          j.workerCount,
          j.segCode,
          j.dominantCategoryLabel,
          j.veryHighCount,
          j.avgInitialScore,
          j.avgResidualScore,
          j.assessmentDateJalali,
        ]),
      };

    case 'actions-by-responsible':
      return {
        fileBaseName: 'corrective-actions-by-responsible',
        sheetName: 'اقدامات اصلاحی',
        headers: ['مسئول اجرا', 'باز', 'در حال انجام', 'انجام‌شده', 'تأخیردار', 'مجموع'],
        rows: overview.actionsByResponsible.map((a) => [
          a.responsibleParty,
          a.open,
          a.inProgress,
          a.done,
          a.overdue,
          a.total,
        ]),
      };

    case 'risk-trend':
      return {
        fileBaseName: 'risk-version-trend',
        sheetName: 'روند زمانی و نسخه‌ای',
        headers: ['نسخه', 'تاریخ ارزیابی (شمسی)', 'تعداد مشاغل', 'تعداد عوامل', 'میانگین اولیه', 'میانگین باقیمانده', 'عوامل خیلی بالا'],
        rows: (trend?.points || []).map((pt) => [
          pt.label,
          pt.assessmentDateJalali,
          pt.jobCount,
          pt.factorCount,
          pt.avgInitialScore,
          pt.avgResidualScore,
          pt.veryHighCount,
        ]),
      };

    case 'stress-heatmap':
      return {
        fileBaseName: 'job-stress-7-dimensions-heatmap',
        sheetName: 'نقشه حرارتی استرس',
        headers: ['واحد', 'مجتمع', ...overview.stressHeatmap.dimensions.map((d) => d.shortLabelFa)],
        rows: overview.stressHeatmap.units.map((u) => [
          u.unitName,
          u.complexName,
          ...overview.stressHeatmap.dimensions.map((d) => {
            const cell = u.cells[d.key];
            return cell && cell.avgRank !== null ? `${cell.levelFa} (${cell.avgRank})` : 'ارزیابی نشده';
          }),
        ]),
      };

    case 'training-courses':
      return {
        fileBaseName: 'training-courses-by-complex',
        sheetName: 'دوره‌های آموزشی',
        headers: ['مجتمع', 'عنوان دوره آموزشی', 'تعداد مشاغل نیازمند', 'پوشش نفرات'],
        rows: overview.trainingCoursesByComplex.perComplex.flatMap((comp) =>
          comp.courses.map((c) => [comp.complexName, c.courseName, c.jobCount, c.workerReach])
        ),
      };

    case 'overdue-reviews':
      return {
        fileBaseName: 'overdue-review-worksheets-12m',
        sheetName: 'نیازمند بازنگری ۱۲ ماهه',
        headers: ['شغل', 'مجتمع', 'واحد', 'تعداد نفرات', 'نسخه', 'تاریخ آخرین ارزیابی (شمسی)', 'گذشت (ماه)'],
        rows: overview.overdueReviews.map((r) => [
          r.jobTitle,
          r.complexName,
          r.unitName,
          r.workerCount,
          r.assessmentVersion,
          r.lastAssessmentDateJalali,
          r.monthsSinceAssessment,
        ]),
      };

    default:
      return {
        fileBaseName: 'official-summary-report',
        sheetName: 'خلاصه رسمی',
        headers: ['توضیح'],
        rows: [['داده‌های این گزارش از جدول رسمی org_summary_assessment (ردیف‌های شیت مجتمع‌ها) خوانده می‌شود.']],
      };
  }
}
