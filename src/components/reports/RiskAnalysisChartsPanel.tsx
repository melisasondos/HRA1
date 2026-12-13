import React from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import type { AnalyticsOverviewDto } from '../../services/analyticsApiService';
import type { ComplexThemeColor } from '../../types';
import type { ReportId } from '../../utils/managementReportTransform';
import { formatFaNumber, getComplexTheme, toFaDigits } from '../../utils/persianAndExport';
import { CustomRtlChartTooltip, RISK_LEVEL_COLORS } from './SharedChartPrimitives';

export interface DrilldownTriggerFn {
  (
    level: 'complex' | 'unit' | 'job',
    target: {
      complexId?: string;
      complexName?: string;
      complexTheme?: ComplexThemeColor;
      unitId?: string;
      unitName?: string;
      jobId?: string;
      jobTitle?: string;
    }
  ): void;
}

interface RiskAnalysisChartsPanelProps {
  reportId: ReportId;
  overview: AnalyticsOverviewDto;
  isDark: boolean;
  rankingTab: 'units' | 'complexes';
  onChangeRankingTab: (tab: 'units' | 'complexes') => void;
  onOpenDrilldown: DrilldownTriggerFn;
  disableAnimation?: boolean;
}

export const RiskAnalysisChartsPanel: React.FC<RiskAnalysisChartsPanelProps> = ({
  reportId,
  overview,
  isDark,
  rankingTab,
  onChangeRankingTab,
  onOpenDrilldown,
  disableAnimation = false,
}) => {
  const axisTickColor = isDark ? '#cbd5e1' : '#334155';

  if (reportId === 'risk-by-category') {
    return (
      <div className="h-[340px] w-full" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={overview.riskByCategory}
            margin={{ top: 10, right: 12, left: 0, bottom: 8 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
            <XAxis dataKey="labelFa" tick={{ fontSize: 11, fill: axisTickColor }} />
            <YAxis
              tickFormatter={(v: number) => toFaDigits(v)}
              tick={{ fontSize: 11, fill: axisTickColor }}
            />
            <Tooltip content={<CustomRtlChartTooltip />} />
            <Legend wrapperStyle={{ fontSize: '11px' }} />
            <Bar
              dataKey="veryHigh"
              stackId="a"
              name="خیلی بالا"
              fill={RISK_LEVEL_COLORS.veryHigh}
              isAnimationActive={!disableAnimation}
            />
            <Bar
              dataKey="high"
              stackId="a"
              name="بالا"
              fill={RISK_LEVEL_COLORS.high}
              isAnimationActive={!disableAnimation}
            />
            <Bar
              dataKey="moderate"
              stackId="a"
              name="متوسط"
              fill={RISK_LEVEL_COLORS.moderate}
              isAnimationActive={!disableAnimation}
            />
            <Bar
              dataKey="low"
              stackId="a"
              name="پایین"
              fill={RISK_LEVEL_COLORS.low}
              isAnimationActive={!disableAnimation}
            />
            <Bar
              dataKey="negligible"
              stackId="a"
              name="ناچیز"
              fill={RISK_LEVEL_COLORS.negligible}
              isAnimationActive={!disableAnimation}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (reportId === 'cumulative-matrix') {
    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
        <table className="w-full text-center text-[11px] border-collapse tabular-nums">
          <thead>
            <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold border-b border-slate-200 dark:border-slate-700">
              <th className="py-2 px-3 text-right" rowSpan={2}>
                دسته‌بندی خطرات
              </th>
              <th className="py-1.5 px-2 bg-red-600 text-white" colSpan={2}>
                خیلی بالا
              </th>
              <th className="py-1.5 px-2 bg-orange-500 text-white" colSpan={2}>
                بالا
              </th>
              <th className="py-1.5 px-2 bg-amber-400 text-slate-900" colSpan={2}>
                متوسط
              </th>
              <th className="py-1.5 px-2 bg-emerald-400 text-slate-900" colSpan={2}>
                پایین
              </th>
              <th className="py-1.5 px-2 bg-emerald-200 text-slate-900" colSpan={2}>
                ناچیز
              </th>
              <th className="py-1.5 px-2 bg-slate-100 dark:bg-slate-700/70 text-slate-700 dark:text-slate-200" rowSpan={2}>
                ارزیابی‌نشده
              </th>
              <th className="py-1.5 px-2 bg-slate-200 dark:bg-slate-700" colSpan={2}>
                مجموع ارزیابی‌شده
              </th>
            </tr>
            <tr className="bg-slate-50 dark:bg-slate-800/80 text-[10px] font-bold border-b border-slate-200 dark:border-slate-700">
              <th className="py-1 px-1.5 text-red-700 dark:text-red-300">تعداد</th>
              <th className="py-1 px-1.5 text-red-700 dark:text-red-300">درصد</th>
              <th className="py-1 px-1.5 text-orange-700 dark:text-orange-300">تعداد</th>
              <th className="py-1 px-1.5 text-orange-700 dark:text-orange-300">درصد</th>
              <th className="py-1 px-1.5 text-amber-800 dark:text-amber-300">تعداد</th>
              <th className="py-1 px-1.5 text-amber-800 dark:text-amber-300">درصد</th>
              <th className="py-1 px-1.5 text-emerald-800 dark:text-emerald-300">تعداد</th>
              <th className="py-1 px-1.5 text-emerald-800 dark:text-emerald-300">درصد</th>
              <th className="py-1 px-1.5 text-emerald-700 dark:text-emerald-300">تعداد</th>
              <th className="py-1 px-1.5 text-emerald-700 dark:text-emerald-300">درصد</th>
              <th className="py-1 px-1.5">تعداد</th>
              <th className="py-1 px-1.5">درصد</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
            {overview.cumulativeMatrix.map((row) => (
              <tr
                key={row.rowKey}
                className={
                  row.isTotalRow
                    ? 'bg-slate-100 dark:bg-slate-800/90 font-black'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }
              >
                <td className="py-2.5 px-3 text-right">
                  <div className="font-black text-slate-900 dark:text-white">{row.label}</div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 font-normal mt-0.5">
                    {row.hazardTypeSummary}
                  </div>
                </td>
                <td className="py-2 px-1.5 font-mono font-bold text-red-600 dark:text-red-400">
                  {formatFaNumber(row.veryHigh)}
                </td>
                <td className="py-2 px-1.5 font-mono">{toFaDigits(row.veryHighPct)}٪</td>
                <td className="py-2 px-1.5 font-mono font-bold text-orange-600 dark:text-orange-400">
                  {formatFaNumber(row.high ?? 0)}
                </td>
                <td className="py-2 px-1.5 font-mono">{toFaDigits(row.highPct ?? 0)}٪</td>
                <td className="py-2 px-1.5 font-mono font-bold text-amber-600 dark:text-amber-400">
                  {formatFaNumber(row.moderate)}
                </td>
                <td className="py-2 px-1.5 font-mono">{toFaDigits(row.moderatePct)}٪</td>
                <td className="py-2 px-1.5 font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {formatFaNumber(row.low)}
                </td>
                <td className="py-2 px-1.5 font-mono">{toFaDigits(row.lowPct)}٪</td>
                <td className="py-2 px-1.5 font-mono font-bold text-emerald-500 dark:text-emerald-300">
                  {formatFaNumber(row.negligible)}
                </td>
                <td className="py-2 px-1.5 font-mono">{toFaDigits(row.negligiblePct)}٪</td>
                <td className="py-2 px-1.5 font-mono text-slate-500 dark:text-slate-400">
                  {formatFaNumber(row.unassessed ?? 0)}
                </td>
                <td className="py-2 px-1.5 font-mono font-black bg-slate-50 dark:bg-slate-800/60">
                  {formatFaNumber(row.total)}
                </td>
                <td className="py-2 px-1.5 font-mono bg-slate-50 dark:bg-slate-800/60">
                  {row.total > 0 ? '۱۰۰٪' : '۰٪'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (reportId === 'initial-vs-residual') {
    return (
      <div className="space-y-4">
        <div className="h-[340px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={overview.complexComparison}
              margin={{ top: 10, right: 12, left: 0, bottom: 24 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis
                dataKey="complexName"
                interval={0}
                angle={-12}
                textAnchor="end"
                height={48}
                tick={{ fontSize: 10, fill: axisTickColor }}
              />
              <YAxis
                tickFormatter={(v: number) => toFaDigits(v)}
                tick={{ fontSize: 11, fill: axisTickColor }}
              />
              <Tooltip content={<CustomRtlChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar
                dataKey="avgInitialScore"
                name="میانگین ریسک اولیه"
                radius={[6, 6, 0, 0]}
                isAnimationActive={!disableAnimation}
                className="cursor-pointer"
                onClick={(entry) => {
                  const complexId = (entry as unknown as { complexId?: string })?.complexId;
                  const complexName = (entry as unknown as { complexName?: string })?.complexName;
                  const themeColor = (entry as unknown as { themeColor?: ComplexThemeColor })
                    ?.themeColor;
                  if (complexId) {
                    onOpenDrilldown('complex', {
                      complexId,
                      complexName,
                      complexTheme: themeColor,
                    });
                  }
                }}
              >
                {overview.complexComparison.map((c) => (
                  <Cell key={c.complexId} fill={getComplexTheme(c.themeColor).hex} />
                ))}
              </Bar>
              <Bar
                dataKey="avgResidualScore"
                name="میانگین ریسک باقیمانده"
                fill="#10b981"
                radius={[6, 6, 0, 0]}
                isAnimationActive={!disableAnimation}
                className="cursor-pointer"
                onClick={(entry) => {
                  const complexId = (entry as unknown as { complexId?: string })?.complexId;
                  const complexName = (entry as unknown as { complexName?: string })?.complexName;
                  const themeColor = (entry as unknown as { themeColor?: ComplexThemeColor })
                    ?.themeColor;
                  if (complexId) {
                    onOpenDrilldown('complex', {
                      complexId,
                      complexName,
                      complexTheme: themeColor,
                    });
                  }
                }}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="flex flex-wrap gap-2">
          {overview.complexComparison.map((c) => {
            const theme = getComplexTheme(c.themeColor);
            return (
              <button
                key={c.complexId}
                type="button"
                onClick={() =>
                  onOpenDrilldown('complex', {
                    complexId: c.complexId,
                    complexName: c.complexName,
                    complexTheme: c.themeColor,
                  })
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-bold cursor-pointer transition"
              >
                <span
                  className="w-2.5 h-2.5 rounded-sm shrink-0"
                  style={{ backgroundColor: theme.hex }}
                />
                <span>{c.complexName}</span>
                <span className="text-[10px] font-mono text-slate-400">
                  ({formatFaNumber(c.assessedJobs)}/{formatFaNumber(c.totalJobs)})
                </span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  if (reportId === 'weighted-ranking') {
    return (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800 text-xs font-bold">
            <button
              type="button"
              onClick={() => onChangeRankingTab('units')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition ${
                rankingTab === 'units'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              واحدها
            </button>
            <button
              type="button"
              onClick={() => onChangeRankingTab('complexes')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition ${
                rankingTab === 'complexes'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              مجتمع‌ها
            </button>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400">
            کلیک روی هر ردیف جزئیات سطح پایین‌تر را باز می‌کند
          </span>
        </div>

        <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
          {rankingTab === 'complexes' ? (
            <table className="w-full text-xs text-right border-collapse tabular-nums">
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">مجتمع</th>
                  <th className="py-2 px-3">پوشش</th>
                  <th className="py-2 px-3">نفرات</th>
                  <th className="py-2 px-3" title="مجموع ریسک‌های رتبه ۴ (بالا) و ۵ (خیلی بالا)">بالا / خیلی بالا</th>
                  <th className="py-2 px-3">شاخص وزندار</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {overview.complexRanking.map((c, idx) => (
                  <tr
                    key={c.complexId}
                    onClick={() =>
                      onOpenDrilldown('complex', {
                        complexId: c.complexId,
                        complexName: c.complexName,
                        complexTheme: c.themeColor,
                      })
                    }
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
                  >
                    <td className="py-2.5 px-3 font-mono text-slate-400">{toFaDigits(idx + 1)}</td>
                    <td className="py-2.5 px-3 font-black">
                      <div className="flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: getComplexTheme(c.themeColor).hex }}
                        />
                        <span>{c.complexName}</span>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {c.assessedJobs > 0
                        ? `${formatFaNumber(c.assessedJobs)}/${formatFaNumber(c.totalJobs)}`
                        : 'ارزیابی نشده'}
                    </td>
                    <td className="py-2.5 px-3 font-mono">{formatFaNumber(c.workerCount)}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-red-600 dark:text-red-400">
                      {formatFaNumber(c.veryHighCount)}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-black">
                      {formatFaNumber(c.weightedRiskIndex, 2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <table className="w-full text-xs text-right border-collapse tabular-nums">
              <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
                <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                  <th className="py-2 px-3">#</th>
                  <th className="py-2 px-3">واحد / مجتمع</th>
                  <th className="py-2 px-3">وضعیت</th>
                  <th className="py-2 px-3">نفرات</th>
                  <th className="py-2 px-3" title="مجموع ریسک‌های رتبه ۴ (بالا) و ۵ (خیلی بالا)">بالا / خیلی بالا</th>
                  <th className="py-2 px-3">شاخص وزندار</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {overview.unitRanking.map((u, idx) => (
                  <tr
                    key={u.unitId}
                    onClick={() =>
                      onOpenDrilldown('unit', {
                        complexId: u.complexId,
                        complexName: u.complexName,
                        complexTheme: u.themeColor,
                        unitId: u.unitId,
                        unitName: u.unitName,
                      })
                    }
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
                  >
                    <td className="py-2.5 px-3 font-mono text-slate-400">{toFaDigits(idx + 1)}</td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white">
                        <span
                          className="w-2.5 h-2.5 rounded-sm shrink-0"
                          style={{ backgroundColor: getComplexTheme(u.themeColor).hex }}
                        />
                        <span>{u.unitName}</span>
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 pr-4">
                        {u.complexName}
                      </div>
                    </td>
                    <td className="py-2.5 px-3 font-mono">
                      {u.hasAssessments
                        ? `${formatFaNumber(u.assessedJobs)}/${formatFaNumber(u.totalJobs)}`
                        : 'ارزیابی نشده'}
                    </td>
                    <td className="py-2.5 px-3 font-mono">{formatFaNumber(u.workerCount)}</td>
                    <td className="py-2.5 px-3 font-mono font-bold text-red-600 dark:text-red-400">
                      {formatFaNumber(u.veryHighCount)}
                    </td>
                    <td className="py-2.5 px-3 font-mono font-black">
                      {u.hasAssessments ? formatFaNumber(u.weightedRiskIndex, 2) : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    );
  }

  // reportId === 'top-high-risk-jobs'
  if (overview.topHighRiskJobs.length === 0) {
    return (
      <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
        داده‌ای برای مشاغل ارزیابی‌شده در این فیلتر وجود ندارد (ارزیابی نشده).
      </div>
    );
  }

  return (
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
      <table className="w-full text-xs text-right border-collapse tabular-nums">
        <thead className="bg-slate-100 dark:bg-slate-800">
          <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
            <th className="py-2 px-3">#</th>
            <th className="py-2 px-3">شغل / واحد</th>
            <th className="py-2 px-3">نفرات</th>
            <th className="py-2 px-3">دسته غالب</th>
            <th className="py-2 px-3" title="مجموع ریسک‌های رتبه ۴ (بالا) و ۵ (خیلی بالا)">بالا / خیلی بالا</th>
            <th className="py-2 px-3">اولیه ← باقیمانده</th>
            <th className="py-2 px-3">تاریخ</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
          {overview.topHighRiskJobs.map((j, idx) => (
            <tr
              key={j.jobId}
              onClick={() =>
                onOpenDrilldown('job', {
                  complexId: j.complexId,
                  complexName: j.complexName,
                  complexTheme: j.themeColor,
                  unitId: j.unitId,
                  unitName: j.unitName,
                  jobId: j.jobId,
                  jobTitle: j.jobTitle,
                })
              }
              className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
            >
              <td className="py-2.5 px-3 font-mono text-slate-400">{toFaDigits(idx + 1)}</td>
              <td className="py-2.5 px-3">
                <div className="font-black text-slate-900 dark:text-white">{j.jobTitle}</div>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  <span
                    className="w-2 h-2 rounded-sm shrink-0"
                    style={{ backgroundColor: getComplexTheme(j.themeColor).hex }}
                  />
                  <span>
                    {j.complexName} — {j.unitName}
                  </span>
                </div>
              </td>
              <td className="py-2.5 px-3 font-mono">{formatFaNumber(j.workerCount)}</td>
              <td className="py-2.5 px-3 font-bold text-slate-700 dark:text-slate-200">
                {j.dominantCategoryLabel}
              </td>
              <td className="py-2.5 px-3 font-mono font-bold text-red-600 dark:text-red-400">
                {formatFaNumber(j.veryHighCount)}
              </td>
              <td className="py-2.5 px-3 font-mono">
                {formatFaNumber(j.avgInitialScore, 2)} ← {formatFaNumber(j.avgResidualScore, 2)}
              </td>
              <td className="py-2.5 px-3 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                {toFaDigits(j.assessmentDateJalali)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default RiskAnalysisChartsPanel;
