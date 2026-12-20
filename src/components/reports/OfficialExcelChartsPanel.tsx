import React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  LabelList,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { OrgSummaryComplexReportDto } from '../../types';
import type { ReportId } from '../../utils/managementReportTransform';
import { formatFaNumber, toFaDigits } from '../../utils/persianAndExport';
import { CustomRtlChartTooltip } from './SharedChartPrimitives';

interface OfficialExcelChartsPanelProps {
  reportId: ReportId;
  orgSummary: OrgSummaryComplexReportDto;
  complexFilterId?: string;
  isDark: boolean;
  disableAnimation?: boolean;
}

const OFFICIAL_COLORS = {
  total: '#24476B',
  acceptable: '#2E9E62',
  low: '#E6B800',
  medium: '#F07C2E',
  jobs: '#2A9D8F',
} as const;

const formatBarVal = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n === 0) return '';
  return formatFaNumber(n);
};

const formatPctVal = (v: unknown) => {
  const n = Number(v);
  if (!Number.isFinite(n) || n < 5) return '';
  return `${toFaDigits(n)}٪`;
};

export const OfficialExcelChartsPanel: React.FC<OfficialExcelChartsPanelProps> = ({
  reportId,
  orgSummary,
  complexFilterId,
  isDark,
  disableAnimation = false,
}) => {
  const axisTickColor = isDark ? '#cbd5e1' : '#334155';

  const visibleRows = React.useMemo(() => {
    if (!complexFilterId) return orgSummary.rows;
    const filtered = orgSummary.rows.filter(
      (r) => r.matchedComplexId === complexFilterId
    );
    return filtered.length > 0 ? filtered : orgSummary.rows;
  }, [orgSummary.rows, complexFilterId]);

  const activeTotals = complexFilterId ? orgSummary.filteredTotals : orgSummary.totals;

  return (
    <div className="space-y-4">
      <div className="text-[11px] text-slate-600 dark:text-slate-300 bg-[#F2FBF6] dark:bg-emerald-950/30 border border-[#2E9E62]/30 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 tabular-nums">
        <div className="font-bold text-[#217A4A] dark:text-emerald-300">
          منبع رسمی سازمان (org_summary_assessment — ردیف‌های شیت مجتمع‌ها) — بدون «مهم» و «بسیار مهم»
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            کل ریسک‌ها: <strong>{formatFaNumber(activeTotals.risksTotal)}</strong>
          </span>
          <span className="text-[#217A4A] dark:text-emerald-300">
            قابل قبول: <strong>{formatFaNumber(activeTotals.acceptable)}</strong> ({toFaDigits(activeTotals.acceptablePct)}٪)
          </span>
          <span className="text-[#8A6D00] dark:text-amber-300">
            کم‌اهمیت: <strong>{formatFaNumber(activeTotals.low)}</strong> ({toFaDigits(activeTotals.lowPct)}٪)
          </span>
          <span className="text-[#C25A14] dark:text-orange-300">
            اهمیت متوسط: <strong>{formatFaNumber(activeTotals.medium)}</strong> ({toFaDigits(activeTotals.mediumPct)}٪)
          </span>
          {!complexFilterId && (
            <span className="text-slate-500 dark:text-slate-400">
              مقایسه ({orgSummary.archiveSourceLabel}): {formatFaNumber(orgSummary.archiveTotals.risksTotal)}
            </span>
          )}
        </div>
      </div>

      {reportId === 'official-distribution-by-complex' && (
        <div className="h-[380px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={visibleRows}
              margin={{ top: 24, right: 16, left: 4, bottom: 44 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis
                dataKey="complex"
                interval={0}
                angle={-15}
                textAnchor="end"
                height={62}
                tick={{ fontSize: 10, fill: axisTickColor }}
              />
              <YAxis
                tickFormatter={(v: number) => toFaDigits(v)}
                tick={{ fontSize: 11, fill: axisTickColor }}
              />
              <Tooltip content={<CustomRtlChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
              <Bar
                dataKey="acceptable"
                name="قابل قبول"
                fill={OFFICIAL_COLORS.acceptable}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="acceptable"
                  position="top"
                  formatter={formatBarVal}
                  style={{ fontSize: 9, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
              <Bar
                dataKey="low"
                name="کم‌اهمیت"
                fill={OFFICIAL_COLORS.low}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="low"
                  position="top"
                  formatter={formatBarVal}
                  style={{ fontSize: 9, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
              <Bar
                dataKey="medium"
                name="اهمیت متوسط"
                fill={OFFICIAL_COLORS.medium}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="medium"
                  position="top"
                  formatter={formatBarVal}
                  style={{ fontSize: 9, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {reportId === 'official-stacked-percent' && (
        <div className="h-[380px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={visibleRows}
              margin={{ top: 20, right: 16, left: 4, bottom: 44 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis
                dataKey="complex"
                interval={0}
                angle={-15}
                textAnchor="end"
                height={62}
                tick={{ fontSize: 10, fill: axisTickColor }}
              />
              <YAxis
                domain={[0, 100]}
                tickFormatter={(v: number) => `${toFaDigits(v)}٪`}
                tick={{ fontSize: 11, fill: axisTickColor }}
              />
              <Tooltip content={<CustomRtlChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
              <Bar
                dataKey="acceptablePct"
                name="قابل قبول (٪)"
                stackId="pct"
                fill={OFFICIAL_COLORS.acceptable}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="acceptablePct"
                  position="center"
                  formatter={formatPctVal}
                  style={{ fontSize: 10, fontWeight: 800, fill: '#ffffff' }}
                />
              </Bar>
              <Bar
                dataKey="lowPct"
                name="کم‌اهمیت (٪)"
                stackId="pct"
                fill={OFFICIAL_COLORS.low}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="lowPct"
                  position="center"
                  formatter={formatPctVal}
                  style={{ fontSize: 10, fontWeight: 800, fill: '#0f172a' }}
                />
              </Bar>
              <Bar
                dataKey="mediumPct"
                name="اهمیت متوسط (٪)"
                stackId="pct"
                fill={OFFICIAL_COLORS.medium}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="mediumPct"
                  position="center"
                  formatter={formatPctVal}
                  style={{ fontSize: 10, fontWeight: 800, fill: '#ffffff' }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}

      {reportId === 'official-complex-comparison' && (
        <div className="h-[380px] w-full" dir="ltr">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={visibleRows}
              margin={{ top: 24, right: 16, left: 4, bottom: 44 }}
            >
              <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
              <XAxis
                dataKey="complex"
                interval={0}
                angle={-15}
                textAnchor="end"
                height={62}
                tick={{ fontSize: 10, fill: axisTickColor }}
              />
              <YAxis
                yAxisId="left"
                tickFormatter={(v: number) => toFaDigits(v)}
                tick={{ fontSize: 11, fill: axisTickColor }}
              />
              <YAxis
                yAxisId="right"
                orientation="right"
                tickFormatter={(v: number) => toFaDigits(v)}
                tick={{ fontSize: 11, fill: axisTickColor }}
              />
              <Tooltip content={<CustomRtlChartTooltip />} />
              <Legend wrapperStyle={{ fontSize: '11px', paddingTop: '4px' }} />
              <Bar
                yAxisId="left"
                dataKey="risksTotal"
                name="کل ریسک‌های رسمی"
                fill={OFFICIAL_COLORS.total}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="risksTotal"
                  position="top"
                  formatter={formatBarVal}
                  style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
              <Bar
                yAxisId="right"
                dataKey="jobsUpdated"
                name="تعداد مشاغل ثبت‌شده"
                fill={OFFICIAL_COLORS.jobs}
                isAnimationActive={!disableAnimation}
              >
                <LabelList
                  dataKey="jobsUpdated"
                  position="top"
                  formatter={formatBarVal}
                  style={{ fontSize: 10, fontWeight: 700, fill: axisTickColor }}
                />
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      )}
    </div>
  );
};

export default OfficialExcelChartsPanel;
