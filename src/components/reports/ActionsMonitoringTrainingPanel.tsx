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
  LineChart,
  Line,
} from 'recharts';
import { Award, ShieldCheck } from 'lucide-react';
import type { AnalyticsOverviewDto, AnalyticsTrendDto } from '../../services/analyticsApiService';
import type { ReportId } from '../../utils/managementReportTransform';
import { formatFaNumber, getComplexTheme, toFaDigits } from '../../utils/persianAndExport';
import {
  ACTION_STATUS_COLORS,
  CustomRtlChartTooltip,
  getAssessmentStatusFa,
  getRiskRankCellStyle,
} from './SharedChartPrimitives';
import type { DrilldownTriggerFn } from './RiskAnalysisChartsPanel';

interface ActionsMonitoringTrainingPanelProps {
  reportId: ReportId;
  overview: AnalyticsOverviewDto;
  trend: AnalyticsTrendDto | null;
  trendLoading: boolean;
  selectedTrendJobId: string;
  onChangeTrendJob: (jobId: string) => void;
  isDark: boolean;
  onOpenDrilldown: DrilldownTriggerFn;
  disableAnimation?: boolean;
}

export const ActionsMonitoringTrainingPanel: React.FC<
  ActionsMonitoringTrainingPanelProps
> = ({
  reportId,
  overview,
  trend,
  trendLoading,
  selectedTrendJobId,
  onChangeTrendJob,
  isDark,
  onOpenDrilldown,
  disableAnimation = false,
}) => {
  const axisTickColor = isDark ? '#cbd5e1' : '#334155';

  if (reportId === 'actions-by-responsible') {
    if (overview.actionsByResponsible.length === 0) {
      return (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          اقدام اصلاحی مرتبطی در این محدوده ثبت نشده است.
        </div>
      );
    }

    return (
      <div className="space-y-4">
        <div className="h-[320px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={overview.actionsByResponsible}
              margin={{ top: 10, right: 12, left: 0, bottom: 8 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis dataKey="responsibleParty" tick={{ fontSize: 10, fill: axisTickColor }} />
              <YAxis
                tickFormatter={(v: number) => toFaDigits(v)}
                tick={{ fontSize: 10, fill: axisTickColor }}
              />
              <Tooltip content={<CustomRtlChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar
                dataKey="open"
                stackId="s"
                name="باز"
                fill={ACTION_STATUS_COLORS.open}
                isAnimationActive={!disableAnimation}
              />
              <Bar
                dataKey="inProgress"
                stackId="s"
                name="در حال انجام"
                fill={ACTION_STATUS_COLORS.inProgress}
                isAnimationActive={!disableAnimation}
              />
              <Bar
                dataKey="done"
                stackId="s"
                name="انجام‌شده"
                fill={ACTION_STATUS_COLORS.done}
                isAnimationActive={!disableAnimation}
              />
              <Bar
                dataKey="overdue"
                stackId="s"
                name="تأخیردار"
                fill={ACTION_STATUS_COLORS.overdue}
                isAnimationActive={!disableAnimation}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
    );
  }

  if (reportId === 'risk-trend') {
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">
            انتخاب شغل برای مشاهده روند نسخه‌ای (یا تجمیع کل محدوده):
          </span>
          <div className="w-full sm:w-80">
            <select
              value={selectedTrendJobId}
              onChange={(e) => onChangeTrendJob(e.target.value)}
              aria-label="انتخاب شغل برای روند زمانی"
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
            >
              <option value="">تجمیع کل واحد / مجتمع انتخاب‌شده</option>
              {(trend?.selectableJobs || []).map((j) => (
                <option key={j.jobId} value={j.jobId}>
                  {j.jobTitle} ({j.unitName}) — {toFaDigits(j.versionCount)} نسخه
                </option>
              ))}
            </select>
          </div>
        </div>

        {trendLoading ? (
          <div className="h-72 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
        ) : !trend || trend.points.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
            هنوز نسخه‌ای در تاریخچه ارزیابی‌های این محدوده ثبت نشده است.
          </div>
        ) : (
          <div className="h-[320px] w-full" dir="ltr">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={trend.points.map((pt) => ({
                  ...pt,
                  axisLabel: `${pt.label} (${pt.assessmentDateJalali})`,
                }))}
                margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                <XAxis dataKey="axisLabel" tick={{ fontSize: 10, fill: axisTickColor }} />
                <YAxis
                  tickFormatter={(v: number) => toFaDigits(v)}
                  tick={{ fontSize: 11, fill: axisTickColor }}
                />
                <Tooltip content={<CustomRtlChartTooltip />} />
                <Legend wrapperStyle={{ fontSize: '11px' }} />
                <Line
                  type="monotone"
                  dataKey="avgInitialScore"
                  name="میانگین ریسک اولیه"
                  stroke="#ef4444"
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                  isAnimationActive={!disableAnimation}
                />
                <Line
                  type="monotone"
                  dataKey="avgResidualScore"
                  name="میانگین ریسک باقیمانده"
                  stroke="#10b981"
                  strokeWidth={2.5}
                  dot={{ r: 4 }}
                  isAnimationActive={!disableAnimation}
                />
                <Line
                  type="monotone"
                  dataKey="veryHighCount"
                  name="تعداد عوامل خیلی بالا"
                  stroke="#f59e0b"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                  isAnimationActive={!disableAnimation}
                />
              </LineChart>
            </ResponsiveContainer>
          </div>
        )}
      </div>
    );
  }

  if (reportId === 'stress-heatmap') {
    if (overview.stressHeatmap.units.length === 0) {
      return (
        <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
          هنوز ارزیابی استرس شغلی (۷ بُعد HSE) برای واحدها ثبت نشده است.
        </div>
      );
    }

    return (
      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
        <table className="w-full text-[11px] text-center border-collapse tabular-nums">
          <thead className="bg-slate-100 dark:bg-slate-800">
            <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
              <th className="py-2 px-3 text-right font-bold">واحد / مجتمع</th>
              {overview.stressHeatmap.dimensions.map((dim) => (
                <th key={dim.key} className="py-2 px-2 font-bold min-w-[92px]">
                  {dim.shortLabelFa}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
            {overview.stressHeatmap.units.map((u) => (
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
                className="hover:bg-slate-50 dark:hover:bg-slate-800/40 cursor-pointer"
              >
                <td className="py-2 px-3 text-right">
                  <div className="flex items-center gap-1.5 font-black text-slate-900 dark:text-white">
                    <span
                      className="w-2 h-2 rounded-sm shrink-0"
                      style={{ backgroundColor: getComplexTheme(u.themeColor).hex }}
                    />
                    <span>{u.unitName}</span>
                  </div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400 pr-3.5">
                    {u.complexName}
                  </div>
                </td>
                {overview.stressHeatmap.dimensions.map((dim) => {
                  const cell = u.cells[dim.key];
                  return (
                    <td key={dim.key} className="p-1.5">
                      <div
                        className={`rounded-lg py-1.5 px-1.5 font-bold ${getRiskRankCellStyle(
                          cell?.avgRank ?? null
                        )}`}
                      >
                        {cell && cell.avgRank !== null ? (
                          <>
                            <div>{cell.levelFa}</div>
                            <div className="text-[10px] font-mono opacity-80">
                              {formatFaNumber(cell.avgRank, 1)}
                            </div>
                          </>
                        ) : (
                          <span className="text-[10px] font-normal">ارزیابی نشده</span>
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );
  }

  if (reportId === 'training-courses') {
    if (overview.trainingCoursesByComplex.perComplex.length === 0) {
      return (
        <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
          هنوز دوره آموزشی در کاربرگ‌های ذخیره‌شده ثبت نشده است.
        </div>
      );
    }

    return (
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {overview.trainingCoursesByComplex.perComplex.map((comp) => {
          const theme = getComplexTheme(comp.themeColor);
          return (
            <div
              key={comp.complexId}
              className="rounded-xl border border-slate-200 dark:border-slate-700 p-3 space-y-2 bg-slate-50/70 dark:bg-slate-800/40"
            >
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-200 dark:border-slate-700">
                <div className="flex items-center gap-1.5 font-black text-xs text-slate-900 dark:text-white">
                  <span
                    className="w-2.5 h-2.5 rounded-sm shrink-0"
                    style={{ backgroundColor: theme.hex }}
                  />
                  <span>{comp.complexName}</span>
                </div>
                <Award className="w-3.5 h-3.5 text-slate-400" />
              </div>
              <ul className="space-y-1.5 text-[11px] tabular-nums">
                {comp.courses.map((c) => (
                  <li key={c.courseName} className="flex items-center justify-between gap-2">
                    <span className="text-slate-700 dark:text-slate-200 font-medium truncate">
                      {c.courseName}
                    </span>
                    <span className="font-mono font-bold text-slate-600 dark:text-slate-300 shrink-0">
                      {formatFaNumber(c.jobCount)} شغل ({formatFaNumber(c.workerReach)} نفر)
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    );
  }

  // reportId === 'overdue-reviews'
  if (overview.overdueReviews.length === 0) {
    return (
      <div className="py-10 text-center space-y-1.5 text-xs">
        <ShieldCheck className="w-8 h-8 text-emerald-500 mx-auto" />
        <div className="font-bold text-slate-700 dark:text-slate-200">
          هیچ کاربرگ ارزیابی‌شده‌ای با تأخیر بیش از ۱۲ ماه یافت نشد.
        </div>
        {overview.kpis.unassessedJobs > 0 && (
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            تعداد {formatFaNumber(overview.kpis.unassessedJobs)} شغل در وضعیت «ارزیابی نشده» قرار دارند.
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="overflow-x-auto max-h-[420px] overflow-y-auto rounded-xl border border-slate-200 dark:border-slate-700">
      <table className="w-full text-xs text-right border-collapse tabular-nums">
        <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800">
          <tr className="border-b border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
            <th className="py-2 px-3">شغل / واحد</th>
            <th className="py-2 px-3">نسخه</th>
            <th className="py-2 px-3">آخرین ارزیابی</th>
            <th className="py-2 px-3">گذشت زمان</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
          {overview.overdueReviews.map((r) => (
            <tr
              key={r.jobId}
              onClick={() =>
                onOpenDrilldown('job', {
                  complexId: r.complexId,
                  complexName: r.complexName,
                  complexTheme: r.themeColor,
                  unitId: r.unitId,
                  unitName: r.unitName,
                  jobId: r.jobId,
                  jobTitle: r.jobTitle,
                })
              }
              className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
            >
              <td className="py-2.5 px-3">
                <div className="font-black text-slate-900 dark:text-white">{r.jobTitle}</div>
                <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  <span
                    className="w-2 h-2 rounded-sm shrink-0"
                    style={{ backgroundColor: getComplexTheme(r.themeColor).hex }}
                  />
                  <span>
                    {r.complexName} — {r.unitName}
                  </span>
                </div>
              </td>
              <td className="py-2.5 px-3 font-mono">
                نسخه {toFaDigits(r.assessmentVersion)} ({getAssessmentStatusFa(r.assessmentStatus)})
              </td>
              <td className="py-2.5 px-3 font-mono text-slate-600 dark:text-slate-300">
                {toFaDigits(r.lastAssessmentDateJalali)}
              </td>
              <td className="py-2.5 px-3 font-mono font-black text-amber-700 dark:text-amber-400">
                {formatFaNumber(r.monthsSinceAssessment, 1)} ماه
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

export default ActionsMonitoringTrainingPanel;
