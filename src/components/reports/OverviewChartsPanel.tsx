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
  LabelList,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import { AlertCircle } from 'lucide-react';
import type { AnalyticsOverviewDto } from '../../services/analyticsApiService';
import {
  deriveGroup1Metrics,
  OVERVIEW_COLORS,
  type ReportId,
} from '../../utils/managementReportTransform';
import { formatFaNumber, toFaDigits } from '../../utils/persianAndExport';
import { CustomRtlChartTooltip } from './SharedChartPrimitives';

interface OverviewChartsPanelProps {
  reportId: ReportId;
  overview: AnalyticsOverviewDto;
  isDark: boolean;
  onDrilldownComplex?: (complexId: string, complexName: string) => void;
  disableAnimation?: boolean;
}

const formatBarLabel = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n)) return '';
  return formatFaNumber(n);
};

export const OverviewChartsPanel: React.FC<OverviewChartsPanelProps> = ({
  reportId,
  overview,
  isDark,
  onDrilldownComplex,
  disableAnimation = false,
}) => {
  const g1 = React.useMemo(() => deriveGroup1Metrics(overview), [overview]);
  const axisTickColor = isDark ? '#cbd5e1' : '#334155';

  if (reportId === 'risk-by-complex') {
    return (
      <div className="space-y-4">
        <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 leading-relaxed">
          <div className="font-bold text-slate-800 dark:text-slate-100">{g1.levelMappingSubtitle}</div>
          <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-600 dark:text-slate-300 tabular-nums">
            <span>هر «ریسک» برابر یک ردیف شغل × عامل در ارزیابی‌ها است.</span>
            <span>
              جمع کل ارزیابی‌شده:{' '}
              <strong className="text-slate-900 dark:text-white font-mono">
                {formatFaNumber(g1.chart1Totals.evaluatedSum)}
              </strong>
            </span>
            {g1.hasHigherLevels && (
              <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-300 font-bold">
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                <span>
                  سطح بالا و خیلی بالا (رتبه ۴ و ۵):{' '}
                  {formatFaNumber(g1.chart1Totals.higherRisksSum)} مورد
                </span>
              </span>
            )}
          </div>
        </div>

        <div className="h-[360px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={g1.chart1ComplexRows}
              margin={{ top: 24, right: 16, left: 4, bottom: 38 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis
                dataKey="complexName"
                interval={0}
                angle={-15}
                textAnchor="end"
                height={58}
                tick={{ fontSize: 10, fill: axisTickColor }}
              />
              <YAxis
                tickFormatter={(v: number) => toFaDigits(v)}
                tick={{ fontSize: 11, fill: axisTickColor }}
              />
              <Tooltip content={<CustomRtlChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
              <Bar
                dataKey="evaluated"
                name="ارزیابی‌شده (جمع)"
                fill={OVERVIEW_COLORS.total}
                isAnimationActive={!disableAnimation}
                className={onDrilldownComplex ? 'cursor-pointer' : ''}
                onClick={(entry) => {
                  const row = entry as unknown as { complexId?: string; complexName?: string };
                  if (row?.complexId && onDrilldownComplex) {
                    onDrilldownComplex(row.complexId, row.complexName || '');
                  }
                }}
              >
                <LabelList
                  dataKey="evaluated"
                  position="top"
                  formatter={formatBarLabel}
                  style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
              <Bar
                dataKey="acceptable"
                name="قابل قبول"
                fill={OVERVIEW_COLORS.acceptable}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="acceptable"
                  position="top"
                  formatter={formatBarLabel}
                  style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
              <Bar
                dataKey="lowImportance"
                name="اهمیت کم"
                fill={OVERVIEW_COLORS.lowImportance}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="lowImportance"
                  position="top"
                  formatter={formatBarLabel}
                  style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
              <Bar
                dataKey="moderateImportance"
                name="اهمیت متوسط"
                fill={OVERVIEW_COLORS.moderateImportance}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="moderateImportance"
                  position="top"
                  formatter={formatBarLabel}
                  style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
              {g1.hasHigherLevels && (
                <Bar
                  dataKey="higherRisks"
                  name="بالا و خیلی بالا (رتبه ۴ و ۵)"
                  fill={OVERVIEW_COLORS.higherRisk}
                  isAnimationActive={!disableAnimation}
                >
                  <LabelList
                    dataKey="higherRisks"
                    position="top"
                    formatter={formatBarLabel}
                    style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
                  />
                </Bar>
              )}
            </BarChart>
          </ResponsiveContainer>
        </div>

        {/* Accessible explicit numeric breakdown cards so color is never the sole carrier of meaning */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5 text-xs tabular-nums">
          <div className="rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 p-2.5">
            <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300">کل ارزیابی‌شده</div>
            <div className="text-base font-black font-mono text-blue-900 dark:text-sky-300 mt-0.5">
              {formatFaNumber(g1.chart1Totals.evaluatedSum)}
            </div>
          </div>
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/50 dark:bg-emerald-950/30 p-2.5">
            <div className="text-[11px] font-bold text-emerald-800 dark:text-emerald-300">قابل قبول</div>
            <div className="text-base font-black font-mono text-emerald-700 dark:text-emerald-300 mt-0.5">
              {formatFaNumber(g1.chart1Totals.acceptableSum)}
            </div>
          </div>
          <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/50 dark:bg-amber-950/30 p-2.5">
            <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">اهمیت کم</div>
            <div className="text-base font-black font-mono text-amber-700 dark:text-amber-300 mt-0.5">
              {formatFaNumber(g1.chart1Totals.lowImportanceSum)}
            </div>
          </div>
          <div className="rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/50 dark:bg-red-950/30 p-2.5">
            <div className="text-[11px] font-bold text-red-800 dark:text-red-300">اهمیت متوسط</div>
            <div className="text-base font-black font-mono text-red-700 dark:text-red-300 mt-0.5">
              {formatFaNumber(g1.chart1Totals.moderateImportanceSum)}
            </div>
          </div>
          {g1.hasHigherLevels && (
            <div className="rounded-xl border border-rose-300 dark:border-rose-900/70 bg-rose-50/70 dark:bg-rose-950/40 p-2.5">
              <div className="text-[11px] font-bold text-rose-900 dark:text-rose-200">بالا و خیلی بالا (رتبه ۴ و ۵)</div>
              <div className="text-base font-black font-mono text-rose-900 dark:text-rose-200 mt-0.5">
                {formatFaNumber(g1.chart1Totals.higherRisksSum)}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  if (reportId === 'job-risk-distribution') {
    const barChartData = g1.chart2DistributionBars.map((b) => ({
      ...b,
      countAndPct: `${formatFaNumber(b.count)} (${toFaDigits(b.percent)}٪)`,
    }));

    return (
      <div className="space-y-4">
        <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 leading-relaxed">
          <div className="font-bold text-slate-800 dark:text-slate-100">{g1.levelMappingSubtitle}</div>
          <div className="mt-1 tabular-nums">
            مجموع کل ریسک‌های ارزیابی‌شده:{' '}
            <strong className="font-mono text-slate-900 dark:text-white">
              {formatFaNumber(g1.chart2Total)} ردیف
            </strong>
          </div>
        </div>

        <div className="h-[340px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={barChartData}
              margin={{ top: 28, right: 16, left: 4, bottom: 16 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis dataKey="label" tick={{ fontSize: 11, fill: axisTickColor }} />
              <YAxis
                tickFormatter={(v: number) => toFaDigits(v)}
                tick={{ fontSize: 11, fill: axisTickColor }}
              />
              <Tooltip content={<CustomRtlChartTooltip />} />
              <Bar dataKey="count" name="تعداد ریسک" isAnimationActive={!disableAnimation}>
                {barChartData.map((entry) => (
                  <Cell key={entry.key} fill={entry.color} />
                ))}
                <LabelList
                  dataKey="countAndPct"
                  position="top"
                  style={{ fontSize: 11, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (reportId === 'job-risk-share') {
    const activeSlices = g1.chart3DonutSlices.filter((s) => s.count > 0);
    return (
      <div className="space-y-4">
        <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 leading-relaxed">
          <div className="font-bold text-slate-800 dark:text-slate-100">{g1.levelMappingSubtitle}</div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-7 h-[320px] w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={activeSlices.length > 0 ? activeSlices : g1.chart3DonutSlices}
                  dataKey="count"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius={74}
                  outerRadius={112}
                  paddingAngle={2}
                  isAnimationActive={!disableAnimation}
                  label={({ percent }: { percent?: number }) =>
                    `${toFaDigits(Math.round((percent || 0) * 1000) / 10)}٪`
                  }
                >
                  {(activeSlices.length > 0 ? activeSlices : g1.chart3DonutSlices).map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<CustomRtlChartTooltip />} />
                <text
                  x="50%"
                  y="46%"
                  textAnchor="middle"
                  dominantBaseline="central"
                  style={{ fontSize: '20px', fontWeight: 900, fill: axisTickColor }}
                >
                  {formatFaNumber(g1.chart3CenterTotal)}
                </text>
                <text
                  x="50%"
                  y="56%"
                  textAnchor="middle"
                  dominantBaseline="central"
                  style={{ fontSize: '11px', fontWeight: 600, fill: isDark ? '#94a3b8' : '#64748b' }}
                >
                  کل ریسک‌ها
                </text>
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="md:col-span-5 space-y-2 tabular-nums">
            {g1.chart3DonutSlices.map((s) => (
              <div
                key={s.key}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3 py-2.5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-3 h-3 rounded-sm shrink-0"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 dark:text-white truncate">{s.label}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      معادل در جدول سطوح: {s.sourceLevelFa}
                    </div>
                  </div>
                </div>
                <div className="text-left font-mono shrink-0">
                  <div className="font-black text-slate-900 dark:text-white">
                    {formatFaNumber(s.count)}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {toFaDigits(s.percent)}٪
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (reportId === 'health-hazard-acceptability') {
    const slices = g1.chart4AcceptabilitySlices.filter((s) => s.count > 0);
    return (
      <div className="space-y-4">
        <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 leading-relaxed">
          <div className="font-bold text-slate-800 dark:text-slate-100">
            {g1.acceptabilityMappingSubtitle}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-12 gap-4 items-center">
          <div className="md:col-span-7 h-[320px] w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie
                  data={slices.length > 0 ? slices : g1.chart4AcceptabilitySlices}
                  dataKey="count"
                  nameKey="label"
                  cx="50%"
                  cy="50%"
                  innerRadius={74}
                  outerRadius={112}
                  paddingAngle={2}
                  isAnimationActive={!disableAnimation}
                  label={({ percent }: { percent?: number }) =>
                    `${toFaDigits(Math.round((percent || 0) * 1000) / 10)}٪`
                  }
                >
                  {(slices.length > 0 ? slices : g1.chart4AcceptabilitySlices).map((entry) => (
                    <Cell key={entry.key} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip content={<CustomRtlChartTooltip />} />
                <text
                  x="50%"
                  y="46%"
                  textAnchor="middle"
                  dominantBaseline="central"
                  style={{ fontSize: '20px', fontWeight: 900, fill: axisTickColor }}
                >
                  {formatFaNumber(g1.chart4Total)}
                </text>
                <text
                  x="50%"
                  y="56%"
                  textAnchor="middle"
                  dominantBaseline="central"
                  style={{ fontSize: '11px', fontWeight: 600, fill: isDark ? '#94a3b8' : '#64748b' }}
                >
                  مخاطرات ارزیابی‌شده
                </text>
              </PieChart>
            </ResponsiveContainer>
          </div>

          <div className="md:col-span-5 space-y-2.5 tabular-nums">
            {g1.chart4AcceptabilitySlices.map((s) => (
              <div
                key={s.key}
                className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-800/40 px-3.5 py-3 text-xs"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className="w-3.5 h-3.5 rounded-sm shrink-0"
                    style={{ backgroundColor: s.color }}
                    aria-hidden="true"
                  />
                  <div>
                    <div className="font-black text-slate-900 dark:text-white">{s.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      شامل: {s.detailLabel}
                    </div>
                  </div>
                </div>
                <div className="text-left font-mono shrink-0">
                  <div className="text-base font-black text-slate-900 dark:text-white">
                    {formatFaNumber(s.count)}
                  </div>
                  <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    {toFaDigits(s.percent)}٪
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // reportId === 'health-hazard-completion'
  return (
    <div className="space-y-4">
      <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 tabular-nums">
        <span>
          کل مشاغل مشمول:{' '}
          <strong className="font-mono text-slate-900 dark:text-white">
            {formatFaNumber(g1.chart5Totals.totalJobs)}
          </strong>
        </span>
        <span>
          ارزیابی انجام‌شده:{' '}
          <strong className="font-mono text-emerald-700 dark:text-emerald-300">
            {formatFaNumber(g1.chart5Totals.assessedJobs)}
          </strong>
        </span>
        <span>
          پوشش کل:{' '}
          <strong className="font-mono text-slate-900 dark:text-white">
            {toFaDigits(g1.chart5Totals.coveragePercent)}٪
          </strong>
        </span>
      </div>

      <div className="h-[350px] w-full" dir="ltr">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={g1.chart5CompletionRows}
            margin={{ top: 24, right: 16, left: 4, bottom: 38 }}
          >
            <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
            <XAxis
              dataKey="complexName"
              interval={0}
              angle={-15}
              textAnchor="end"
              height={58}
              tick={{ fontSize: 10, fill: axisTickColor }}
            />
            <YAxis
              tickFormatter={(v: number) => toFaDigits(v)}
              tick={{ fontSize: 11, fill: axisTickColor }}
            />
            <Tooltip content={<CustomRtlChartTooltip />} />
            <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
            <Bar
              dataKey="totalJobs"
              name="کل مشاغل مشمول"
              fill={OVERVIEW_COLORS.total}
              isAnimationActive={!disableAnimation}
            >
              <LabelList
                dataKey="totalJobs"
                position="top"
                formatter={formatBarLabel}
                style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
              />
            </Bar>
            <Bar
              dataKey="assessedJobs"
              name="ارزیابی انجام‌شده"
              fill={OVERVIEW_COLORS.acceptable}
              isAnimationActive={!disableAnimation}
            >
              <LabelList
                dataKey="assessedJobs"
                position="top"
                formatter={formatBarLabel}
                style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
              />
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};

export default OverviewChartsPanel;
