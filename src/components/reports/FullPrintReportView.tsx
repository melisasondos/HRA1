import React from 'react';
import { Printer, X } from 'lucide-react';
import type {
  AnalyticsFilterState,
  AnalyticsOverviewDto,
  AnalyticsTrendDto,
} from '../../services/analyticsApiService';
import {
  buildReportTableDataset,
  deriveGroup1Metrics,
  REPORT_CATALOG,
  type ReportGroupId,
} from '../../utils/managementReportTransform';
import { formatFaNumber, toFaDigits } from '../../utils/persianAndExport';
import type { OrgSummaryComplexReportDto } from '../../types';
import OfficialExcelChartsPanel from './OfficialExcelChartsPanel';
import OverviewChartsPanel from './OverviewChartsPanel';
import RiskAnalysisChartsPanel from './RiskAnalysisChartsPanel';
import ActionsMonitoringTrainingPanel from './ActionsMonitoringTrainingPanel';

interface FullPrintReportViewProps {
  overview: AnalyticsOverviewDto;
  orgSummary?: OrgSummaryComplexReportDto | null;
  trend: AnalyticsTrendDto | null;
  selectedTrendJobId: string;
  rankingTab: 'units' | 'complexes';
  filters: AnalyticsFilterState;
  onClose: () => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  physical: 'عوامل فیزیکی',
  chemical: 'مواد شیمیایی (CB)',
  ergonomic: 'عوامل ارگونومی',
  biological: 'عوامل بیولوژیکی',
  psychosocial: 'استرس شغلی و روانی',
};

const RANK_LABELS: Record<string, string> = {
  '5': 'خیلی بالا (۵)',
  '4': 'بالا (۴)',
  '3': 'متوسط (۳)',
  '2': 'پایین (۲)',
  '1': 'ناچیز (۱)',
};

const TABLE_NATIVE_REPORT_IDS = new Set([
  'cumulative-matrix',
  'weighted-ranking',
  'top-high-risk-jobs',
  'stress-heatmap',
  'overdue-reviews',
]);

const GROUP_PANEL_MAP: Record<ReportGroupId, 'official' | 'overview' | 'analysis' | 'other'> = {
  official: 'official',
  overview: 'overview',
  analysis: 'analysis',
  actions: 'other',
  monitoring: 'other',
  'training-review': 'other',
};

const noopDrilldown = () => {};
const noopChangeRanking = () => {};
const noopChangeTrendJob = () => {};

export const FullPrintReportView: React.FC<FullPrintReportViewProps> = ({
  overview,
  orgSummary,
  trend,
  selectedTrendJobId,
  rankingTab,
  filters,
  onClose,
}) => {
  const g1 = React.useMemo(() => deriveGroup1Metrics(overview), [overview]);

  const activeFilterChips = React.useMemo(() => {
    const items: string[] = [];
    if (filters.complexId) {
      const comp = overview.filterOptions.complexes.find((c) => c.id === filters.complexId);
      items.push(`مجتمع: ${comp?.name || filters.complexId}`);
    } else {
      items.push('مجتمع: همه مجتمع‌ها');
    }
    if (filters.unitId) {
      const unit = overview.filterOptions.units.find((u) => u.id === filters.unitId);
      items.push(`واحد: ${unit?.name || filters.unitId}`);
    }
    if (filters.category) {
      items.push(`دسته: ${CATEGORY_LABELS[filters.category] || filters.category}`);
    }
    if (filters.riskRank) {
      items.push(`سطح ریسک: ${RANK_LABELS[filters.riskRank] || filters.riskRank}`);
    }
    if (filters.dateFrom || filters.dateTo) {
      items.push(
        `بازه زمانی: ${toFaDigits(filters.dateFrom || 'ابتدا')} تا ${toFaDigits(filters.dateTo || 'اکنون')}`
      );
    }
    return items;
  }, [filters, overview.filterOptions]);

  const printDateJalali = React.useMemo(
    () => new Date().toLocaleDateString('fa-IR', { year: 'numeric', month: 'long', day: 'numeric' }),
    []
  );

  return (
    <div
      id="full-print-report"
      dir="rtl"
      className="fixed inset-0 z-50 overflow-y-auto bg-slate-100 text-slate-900 print:static print:inset-auto print:overflow-visible print:bg-white"
    >
      {/* Sticky Print Toolbar (hidden during print) */}
      <div className="sticky top-0 z-20 bg-slate-900 text-white border-b border-slate-800 px-4 sm:px-6 py-3 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <div>
          <h2 className="text-sm font-black">
            پیش‌نمایش گزارش کامل چاپی (A4 — شامل هر {toFaDigits(REPORT_CATALOG.length)} نمودار و جدول داده)
          </h2>
          <p className="text-[11px] text-slate-300 mt-0.5">
            تمام نمودارها بدون انیمیشن و با فونت Vazirmatn در قالب استاندارد A4 آماده چاپ یا ذخیره PDF هستند.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white text-xs font-black cursor-pointer transition"
          >
            <Printer className="w-4 h-4" />
            <span>چاپ / ذخیره PDF (A4)</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-bold border border-slate-700 cursor-pointer transition"
          >
            <X className="w-4 h-4" />
            <span>بازگشت به داشبورد</span>
          </button>
        </div>
      </div>

      {/* Printable A4 Container */}
      <div className="max-w-[210mm] mx-auto my-6 bg-white p-6 sm:p-8 shadow-sm border border-slate-200 space-y-6 print:max-w-none print:my-0 print:p-0 print:border-0 print:shadow-none">
        {/* Document Header */}
        <header className="border-b-2 border-slate-800 pb-4 space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-bold text-teal-800">
                سامانه ارزیابی ریسک بهداشت حرفه‌ای و ارگونومی (PetroHRA)
              </p>
              <h1 className="text-xl font-black text-slate-900 mt-1">
                گزارش جامع مدیریتی و پایش ریسک‌های بهداشت حرفه‌ای
              </h1>
            </div>
            <div className="text-left text-xs tabular-nums">
              <div className="font-bold text-slate-800">تاریخ چاپ: {printDateJalali}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">
                تعداد کل گزارش‌ها: {toFaDigits(REPORT_CATALOG.length)} نمودار و جدول
              </div>
            </div>
          </div>

          {/* Active Filters */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-[11px] text-slate-700 flex flex-wrap items-center gap-x-4 gap-y-1">
            <span className="font-black text-slate-900">فیلترهای فعال:</span>
            {activeFilterChips.map((chip, idx) => (
              <span key={idx} className="font-medium">
                {idx > 0 ? '· ' : ''}
                {chip}
              </span>
            ))}
          </div>

          {/* Summary KPI Strip */}
          <div className="grid grid-cols-4 gap-2.5 text-xs tabular-nums">
            <div className="rounded-lg border border-slate-200 p-2.5">
              <div className="text-[10px] font-bold text-slate-500">کل ریسک‌های ارزیابی‌شده</div>
              <div className="text-base font-black font-mono text-slate-900 mt-0.5">
                {formatFaNumber(g1.introKpis.totalRisksEvaluated)}
              </div>
            </div>
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-2.5">
              <div className="text-[10px] font-bold text-emerald-800">درصد قابل قبول</div>
              <div className="text-base font-black font-mono text-emerald-700 mt-0.5">
                {toFaDigits(g1.introKpis.acceptablePercent)}٪
              </div>
            </div>
            <div className="rounded-lg border border-sky-200 bg-sky-50/40 p-2.5">
              <div className="text-[10px] font-bold text-sky-800">اقدام‌های در حال اجرا</div>
              <div className="text-base font-black font-mono text-sky-700 mt-0.5">
                {formatFaNumber(g1.introKpis.inProgressActionsCount)}
              </div>
            </div>
            <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-2.5">
              <div className="text-[10px] font-bold text-amber-800">کاربرگ‌های نیازمند بازنگری</div>
              <div className="text-base font-black font-mono text-amber-700 mt-0.5">
                {formatFaNumber(g1.introKpis.overdueReviewsCount)}
              </div>
            </div>
          </div>
        </header>

        {/* All Reports in Menu Order */}
        <div className="space-y-8">
          {REPORT_CATALOG.map((item) => {
            const panelKind = GROUP_PANEL_MAP[item.groupId];
            if (panelKind === 'official' && !orgSummary) return null;
            const dataset = buildReportTableDataset(item.id, overview, trend, rankingTab);
            const showExtraTable = panelKind !== 'official' && !TABLE_NATIVE_REPORT_IDS.has(item.id);

            return (
              <article
                key={item.id}
                className="border border-slate-200 rounded-xl p-4 space-y-3 break-inside-avoid print:break-inside-avoid [&_.overflow-y-auto]:max-h-none [&_.overflow-y-auto]:overflow-visible"
              >
                <div className="border-b border-slate-200 pb-2.5">
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold text-teal-700">
                    <span>
                      شماره {toFaDigits(item.order)} از {toFaDigits(REPORT_CATALOG.length)} · {item.groupTitle}
                    </span>
                    <span
                      className={`px-1.5 py-0.5 rounded border text-[9px] font-black ${
                        item.sourceBadge === 'official'
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-sky-50 text-sky-800 border-sky-200'
                      }`}
                    >
                      {item.sourceBadge === 'official' ? 'رسمی' : 'COHRA'}
                    </span>
                  </div>
                  <h2 className="text-sm font-black text-slate-900 mt-0.5">{item.title}</h2>
                  <p className="text-[11px] text-slate-600 mt-1 leading-relaxed">{item.whatItTells}</p>
                </div>

                <div>
                  {panelKind === 'official' && orgSummary && (
                    <OfficialExcelChartsPanel
                      reportId={item.id}
                      orgSummary={orgSummary}
                      complexFilterId={filters.complexId || undefined}
                      isDark={false}
                      disableAnimation={true}
                    />
                  )}
                  {panelKind === 'overview' && (
                    <OverviewChartsPanel
                      reportId={item.id}
                      overview={overview}
                      isDark={false}
                      disableAnimation={true}
                    />
                  )}
                  {panelKind === 'analysis' && (
                    <RiskAnalysisChartsPanel
                      reportId={item.id}
                      overview={overview}
                      isDark={false}
                      rankingTab={rankingTab}
                      onChangeRankingTab={noopChangeRanking}
                      onOpenDrilldown={noopDrilldown}
                      disableAnimation={true}
                    />
                  )}
                  {panelKind === 'other' && (
                    <ActionsMonitoringTrainingPanel
                      reportId={item.id}
                      overview={overview}
                      trend={trend}
                      trendLoading={false}
                      selectedTrendJobId={selectedTrendJobId}
                      onChangeTrendJob={noopChangeTrendJob}
                      isDark={false}
                      onOpenDrilldown={noopDrilldown}
                      disableAnimation={true}
                    />
                  )}
                </div>

                {showExtraTable && (
                  <div className="pt-2 border-t border-slate-100">
                    <div className="text-[10px] font-black text-slate-600 mb-1.5">
                      جدول داده‌های نمودار ({formatFaNumber(dataset.rows.length)} ردیف)
                    </div>
                    <table className="w-full text-[10px] text-right border-collapse tabular-nums border border-slate-200">
                      <thead className="bg-slate-100 text-slate-800 border-b border-slate-200">
                        <tr>
                          {dataset.headers.map((h, hIdx) => (
                            <th key={hIdx} className="py-1.5 px-2 font-bold border-l border-slate-200 last:border-l-0">
                              {h}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200">
                        {dataset.rows.length === 0 ? (
                          <tr>
                            <td
                              colSpan={Math.max(1, dataset.headers.length)}
                              className="py-3 px-2 text-center text-slate-500"
                            >
                              داده‌ای در این فیلتر ثبت نشده است.
                            </td>
                          </tr>
                        ) : (
                          dataset.rows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={
                                String(row[0] || '').includes('جمع کل')
                                  ? 'bg-slate-100 font-black'
                                  : ''
                              }
                            >
                              {row.map((cell, cIdx) => (
                                <td
                                  key={cIdx}
                                  className="py-1 px-2 border-l border-slate-100 last:border-l-0"
                                >
                                  {typeof cell === 'number'
                                    ? formatFaNumber(cell, cell % 1 === 0 ? 0 : 2)
                                    : toFaDigits(cell)}
                                </td>
                              ))}
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      </div>
    </div>
  );
};

export default FullPrintReportView;
