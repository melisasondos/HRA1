import React from 'react';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronLeft,
  Clock,
  FilePlus2,
  ListOrdered,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';
import type {
  ActiveTab,
  AssessmentRecord,
  AuthUser,
  HomeSummaryDto,
  OrganizationInfo,
} from '../types';
import { formatFaNumber, toFaDigits } from '../utils/persianAndExport';
import type { HomeCardTargetKey } from '../utils/navigationCatalog';

export type ModuleCategory =
  | 'all'
  | 'core_hra'
  | 'calculators'
  | 'ai_knowledge'
  | 'management';

interface CommandCenterDashboardProps {
  records?: AssessmentRecord[];
  currentUser?: AuthUser | null;
  activeCompany?: OrganizationInfo | null;
  summary: HomeSummaryDto | null;
  isLoadingSummary: boolean;
  summaryError?: string | null;
  onRefreshSummary?: () => void;
  onNavigateCard: (
    cardKey: HomeCardTargetKey,
    extra?: { factorSearch?: string; complexId?: string }
  ) => void;
  onOpenMegaMenu: () => void;
  onNavigateToTab?: (tab: ActiveTab, subMethod?: string) => void;
  onOpenAICopilot?: (prefill: unknown) => void;
  onOpenSaved?: () => void;
  onOpenDeploymentGuide?: () => void;
  onOpenUserGuide?: () => void;
  onOpenCompanyManager?: () => void;
  activeCategoryView?: ModuleCategory | null;
  onChangeCategoryView?: (cat: ModuleCategory | null) => void;
  canGoBack?: boolean;
  onGoBack?: () => void;
  previousPageLabel?: string;
}

function formatUpdatedLabel(summary: HomeSummaryDto | null): string {
  if (!summary) return '—';
  if (summary.lastUpdatedJalali && summary.lastUpdatedJalali !== '-') {
    return toFaDigits(summary.lastUpdatedJalali);
  }
  if (!summary.lastUpdatedAt) return '—';
  const parsed = new Date(summary.lastUpdatedAt);
  if (Number.isNaN(parsed.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(parsed);
  } catch {
    return toFaDigits(summary.lastUpdatedAt.slice(0, 10));
  }
}

function HomeSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="در حال بارگذاری داده‌ها">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="h-52 rounded-2xl bg-slate-200/70 border border-[#E3E8EE]" />
        <div className="h-52 rounded-2xl bg-slate-200/70 border border-[#E3E8EE]" />
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map((idx) => (
          <div
            key={idx}
            className="h-28 rounded-2xl bg-slate-200/70 border border-[#E3E8EE]"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="h-72 rounded-2xl bg-slate-200/70 border border-[#E3E8EE]" />
        <div className="h-72 rounded-2xl bg-slate-200/70 border border-[#E3E8EE]" />
      </div>
    </div>
  );
}

export const CommandCenterDashboard: React.FC<CommandCenterDashboardProps> = ({
  activeCompany,
  summary,
  isLoadingSummary,
  summaryError,
  onRefreshSummary,
  onNavigateCard,
  onOpenMegaMenu,
}) => {
  const companyDisplayName =
    summary?.companyName ||
    activeCompany?.name ||
    'پالایشگاه بندر امام خمینی (BIPC)';
  const lastUpdatedText = formatUpdatedLabel(summary);

  const ringRadius = 46;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const coveragePct = summary ? Math.min(100, Math.max(0, summary.jobProgress.coveragePercent)) : 0;
  const ringDashOffset = ringCircumference * (1 - coveragePct / 100);

  const maxTopFactorCount = summary?.topHighRiskFactors?.length
    ? Math.max(...summary.topHighRiskFactors.map((f) => f.count), 1)
    : 1;

  return (
    <div dir="rtl" className="space-y-5 pb-8 text-right">
      {/* Top Page Title & Clean Metadata Line */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            وضعیت ریسک‌های بهداشت حرفه‌ای
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span className="font-bold text-[#24476B]">{companyDisplayName}</span>
            <span className="text-slate-300" aria-hidden="true">
              •
            </span>
            <span className="inline-flex items-center gap-1.5 text-slate-500 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>آخرین به‌روزرسانی داده:</span>
              <span className="font-bold text-slate-700">{lastUpdatedText}</span>
            </span>
          </div>
        </div>

        {onRefreshSummary && (
          <button
            type="button"
            onClick={onRefreshSummary}
            disabled={isLoadingSummary}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#E3E8EE] hover:border-[#24476B] text-xs font-bold text-slate-700 transition cursor-pointer disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 text-[#24476B] ${
                isLoadingSummary ? 'animate-spin' : ''
              }`}
            />
            <span>به‌روزرسانی</span>
          </button>
        )}
      </div>

      {summary?.levelSourceWarning?.show && summary.levelSourceWarning.message && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl bg-[#FEF9E7] border border-[#E9A23B]/40 px-3.5 py-2 text-xs text-slate-800"
        >
          <AlertTriangle
            className="w-4 h-4 text-[#E9A23B] shrink-0"
            aria-hidden="true"
          />
          <span>{summary.levelSourceWarning.message}</span>
        </div>
      )}

      {summaryError && (
        <div className="bg-white border border-[#D1495B]/40 rounded-2xl px-4 py-3 text-xs text-[#D1495B] flex items-center justify-between gap-3">
          <span>{summaryError}</span>
          {onRefreshSummary && (
            <button
              type="button"
              onClick={onRefreshSummary}
              className="px-3 py-1 rounded-lg border border-[#D1495B]/40 font-bold hover:bg-[#D1495B]/5 cursor-pointer shrink-0"
            >
              تلاش مجدد
            </button>
          )}
        </div>
      )}

      {isLoadingSummary && !summary ? (
        <HomeSkeleton />
      ) : (
        <>
          {/* Row 1: Two Summary Cards */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Card 1: سلامت مجموعه‌ی ریسک‌ها */}
            <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <h2 className="text-sm font-black text-slate-900">
                    سلامت مجموعه‌ی ریسک‌ها
                  </h2>
                  <p className="text-xs text-slate-500 tabular-nums">
                    {summary
                      ? `ریسک ارزیابی‌شده در ${toFaDigits(
                          summary.portfolio.assessedComplexesCount
                        )} مجتمع`
                      : 'اطلاعات ارزیابی در دسترس نیست'}
                  </p>
                </div>

                <div className="text-left">
                  <span className="text-2xl sm:text-3xl font-black text-[#24476B] tabular-nums">
                    {summary ? formatFaNumber(summary.portfolio.totalRisks) : '—'}
                  </span>
                </div>
              </div>

              {/* Horizontal Segmented Bar */}
              <div className="space-y-3">
                <div
                  className="h-8 w-full rounded-xl overflow-hidden flex border border-[#E3E8EE] bg-[#F4F6F9]"
                  role="img"
                  aria-label="توزیع سطوح ریسک ارزیابی‌شده"
                >
                  {summary && summary.portfolio.totalRisks > 0 ? (
                    summary.portfolio.levels
                      .filter((seg) => seg.count > 0)
                      .map((seg) => (
                        <div
                          key={seg.key}
                          style={{
                            width: `${seg.percent}%`,
                            backgroundColor: seg.color,
                            opacity: seg.opacity ?? 1,
                          }}
                          title={`${seg.labelFa}: ${formatFaNumber(seg.count)} (${toFaDigits(
                            seg.percent
                          )}٪)`}
                          className="h-full flex items-center justify-center text-[11px] font-black text-white tabular-nums transition-all overflow-hidden px-1"
                        >
                          {seg.percent >= 6 ? `${toFaDigits(seg.percent)}٪` : ''}
                        </div>
                      ))
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-slate-400">
                      —
                    </div>
                  )}
                </div>

                {/* Legend */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1">
                  {(summary?.portfolio.levels || []).map((seg) => {
                    const isZero = seg.count === 0;
                    return (
                      <div
                        key={seg.key}
                        className="flex flex-col gap-0.5 rounded-xl bg-[#F4F6F9]/70 border border-[#E3E8EE] px-2.5 py-2"
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 rounded-xs shrink-0"
                            style={{
                              backgroundColor: seg.color,
                              opacity: seg.opacity ?? 1,
                            }}
                            aria-hidden="true"
                          />
                          <span className="text-[11px] font-bold text-slate-700 truncate">
                            {seg.labelFa}
                          </span>
                        </div>
                        <div className="flex items-baseline justify-between gap-1 tabular-nums">
                          <span
                            className={`text-sm font-black ${
                              isZero ? 'text-slate-400 font-medium' : 'text-slate-900'
                            }`}
                          >
                            {isZero ? '۰' : formatFaNumber(seg.count)}
                          </span>
                          <span className="text-[11px] text-slate-500">
                            {toFaDigits(seg.percent)}٪
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </section>

            {/* Card 2: پیشرفت ارزیابی مشاغل */}
            <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-black text-slate-900">
                  پیشرفت ارزیابی مشاغل
                </h2>
                <span className="text-xs text-slate-500 tabular-nums">
                  پوشش کل مجتمع‌ها
                </span>
              </div>

              <div className="flex flex-col sm:flex-row items-center gap-5">
                {/* Pure SVG Progress Ring */}
                <div className="relative w-32 h-32 shrink-0 flex items-center justify-center">
                  <svg
                    viewBox="0 0 120 120"
                    className="w-full h-full -rotate-90"
                    role="img"
                    aria-label={`پیشرفت ارزیابی مشاغل ${toFaDigits(coveragePct)} درصد`}
                  >
                    <circle
                      cx="60"
                      cy="60"
                      r={ringRadius}
                      fill="none"
                      stroke="#E3E8EE"
                      strokeWidth="12"
                    />
                    <circle
                      cx="60"
                      cy="60"
                      r={ringRadius}
                      fill="none"
                      stroke="#2A9D8F"
                      strokeWidth="12"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
                    <span className="text-xl font-black text-slate-900 tabular-nums">
                      {summary ? `${toFaDigits(coveragePct)}٪` : '—'}
                    </span>
                    <span className="text-[10px] text-slate-500 font-medium">
                      تکمیل‌شده
                    </span>
                  </div>
                </div>

                {/* Job & Unit Counts */}
                <div className="flex-1 w-full space-y-2.5 text-xs">
                  <div className="p-3 rounded-xl bg-[#F4F6F9]/80 border border-[#E3E8EE] flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-medium">مشاغل ارزیابی‌شده</span>
                    <span className="font-black text-slate-900 text-sm tabular-nums">
                      {summary
                        ? `${formatFaNumber(summary.jobProgress.assessedJobs)} از ${formatFaNumber(
                            summary.jobProgress.totalJobs
                          )} شغل`
                        : '—'}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-[#F4F6F9]/80 border border-[#E3E8EE] flex items-center justify-between gap-2">
                    <span className="text-slate-600 font-medium">واحدهای دارای ارزیابی</span>
                    <span className="font-bold text-slate-800 tabular-nums">
                      {summary
                        ? `${formatFaNumber(summary.jobProgress.assessedUnits)} از ${formatFaNumber(
                            summary.jobProgress.totalUnits
                          )} واحد ارزیابی دارند`
                        : '—'}
                    </span>
                  </div>

                  {summary && summary.jobProgress.unassessedUnits > 0 ? (
                    <button
                      type="button"
                      onClick={() => onNavigateCard('unassessedUnits')}
                      className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl border border-[#D1495B]/30 bg-[#D1495B]/5 hover:bg-[#D1495B]/10 text-[#D1495B] font-bold transition cursor-pointer text-right"
                    >
                      <span className="tabular-nums">
                        {formatFaNumber(summary.jobProgress.unassessedUnits)} واحد هنوز ارزیابی نشده
                      </span>
                      <ChevronLeft className="w-4 h-4 shrink-0" />
                    </button>
                  ) : summary ? (
                    <div className="flex items-center gap-1.5 text-[#4CA66B] font-bold px-1">
                      <CheckCircle2 className="w-4 h-4 shrink-0" />
                      <span>تمامی واحدها دارای ارزیابی فعال هستند</span>
                    </div>
                  ) : null}
                </div>
              </div>
            </section>
          </div>

          {/* Row 2: Four Clickable Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {/* 1. ریسک سطح ۴ و ۵ */}
            <button
              type="button"
              onClick={() => onNavigateCard('highRisk')}
              className="bg-white border border-[#E3E8EE] hover:border-[#24476B] rounded-2xl p-4 text-right transition cursor-pointer flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  ریسک سطح ۴ و ۵
                </span>
                <ShieldAlert className="w-4 h-4 text-[#D1495B] shrink-0" />
              </div>
              <div className="space-y-1">
                <div
                  className={`text-2xl sm:text-3xl font-black tabular-nums ${
                    !summary
                      ? 'text-slate-400'
                      : summary.stats.highRiskCount === 0
                        ? 'text-slate-400 font-medium'
                        : 'text-[#D1495B]'
                  }`}
                >
                  {summary ? formatFaNumber(summary.stats.highRiskCount) : '—'}
                </div>
                <p className="text-[11px] text-slate-500">
                  مشاهده ردیف‌های با اولویت بالا
                </p>
              </div>
            </button>

            {/* 2. بدون هیچ اقدامی */}
            <button
              type="button"
              onClick={() => onNavigateCard('highRiskWithoutAction')}
              className="bg-white border border-[#E3E8EE] hover:border-[#24476B] rounded-2xl p-4 text-right transition cursor-pointer flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  بدون هیچ اقدامی
                </span>
                <AlertTriangle className="w-4 h-4 text-[#D1495B] shrink-0" />
              </div>
              <div className="space-y-1">
                <div
                  className={`text-2xl sm:text-3xl font-black tabular-nums ${
                    !summary
                      ? 'text-slate-400'
                      : summary.stats.highRiskWithoutActionCount === 0
                        ? 'text-slate-400 font-medium'
                        : 'text-[#D1495B]'
                  }`}
                >
                  {summary
                    ? formatFaNumber(summary.stats.highRiskWithoutActionCount)
                    : '—'}
                </div>
                <p className="text-[11px] text-slate-500">
                  از ریسک‌های سطح ۴ و ۵ بدون اقدام ثبت‌شده
                </p>
              </div>
            </button>

            {/* 3. اقدام در حال اجرا */}
            <button
              type="button"
              onClick={() => onNavigateCard('inProgressActions')}
              className="bg-white border border-[#E3E8EE] hover:border-[#24476B] rounded-2xl p-4 text-right transition cursor-pointer flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  اقدام در حال اجرا
                </span>
                <Activity className="w-4 h-4 text-[#2A9D8F] shrink-0" />
              </div>
              <div className="space-y-1">
                <div
                  className={`text-2xl sm:text-3xl font-black tabular-nums ${
                    !summary
                      ? 'text-slate-400'
                      : summary.stats.inProgressActionsCount === 0
                        ? 'text-slate-400 font-medium'
                        : 'text-[#2A9D8F]'
                  }`}
                >
                  {summary
                    ? formatFaNumber(summary.stats.inProgressActionsCount)
                    : '—'}
                </div>
                <p className="text-[11px] text-slate-500 tabular-nums">
                  {summary
                    ? `${formatFaNumber(
                        summary.stats.pendingApprovalActionsCount
                      )} در انتظار تأیید`
                    : '—'}
                </p>
              </div>
            </button>

            {/* 4. کاربرگ نیازمند بازنگری */}
            <button
              type="button"
              onClick={() => onNavigateCard('overdueWorksheets')}
              className="bg-white border border-[#E3E8EE] hover:border-[#24476B] rounded-2xl p-4 text-right transition cursor-pointer flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-700">
                  کاربرگ نیازمند بازنگری
                </span>
                <Clock className="w-4 h-4 text-[#E9A23B] shrink-0" />
              </div>
              <div className="space-y-1">
                <div
                  className={`text-2xl sm:text-3xl font-black tabular-nums ${
                    !summary
                      ? 'text-slate-400'
                      : summary.stats.overdueWorksheetsCount === 0
                        ? 'text-slate-400 font-medium'
                        : 'text-[#E9A23B]'
                  }`}
                >
                  {summary
                    ? formatFaNumber(summary.stats.overdueWorksheetsCount)
                    : '—'}
                </div>
                <p className="text-[11px] text-slate-500">
                  بیش از ۱۲ ماه از آخرین ارزیابی
                </p>
              </div>
            </button>
          </div>

          {/* Row 3: Two Pure SVG/CSS Horizontal Bar Charts */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Left/First: سهم ریسک‌های سطح ۴ و ۵ از کل ریسک هر مجتمع */}
            <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-black text-slate-900">
                  سهم ریسک‌های سطح ۴ و ۵ از کل ریسک هر مجتمع
                </h2>
                <p className="text-[11px] text-slate-500">
                  درصد و تعداد ریسک‌های سطح ۴ و ۵ از کل ریسک‌های ثبت‌شده در هر مجتمع (به ترتیب نزولی)
                </p>
              </div>

              {!summary || summary.complexAttentionShare.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">—</div>
              ) : (
                <div className="space-y-3">
                  {summary.complexAttentionShare.map((item) => (
                    <button
                      key={item.complexId}
                      type="button"
                      onClick={() =>
                        onNavigateCard('complexAttention', {
                          complexId: item.complexId,
                        })
                      }
                      className="w-full text-right group space-y-1 cursor-pointer block"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-bold text-slate-800 group-hover:text-[#24476B] truncate">
                          {item.complexName}
                        </span>
                        <div className="flex items-center gap-2 shrink-0 tabular-nums">
                          <span className="text-[11px] text-slate-500">
                            {formatFaNumber(item.attentionRisks)} از{' '}
                            {formatFaNumber(item.totalRisks)}
                          </span>
                          <span
                            className="font-black min-w-[44px] text-left"
                            style={{ color: item.color }}
                          >
                            {toFaDigits(item.attentionPercent)}٪
                          </span>
                        </div>
                      </div>

                      <div className="h-2.5 w-full rounded-full bg-[#F4F6F9] border border-[#E3E8EE] overflow-hidden">
                        <div
                          className="h-full rounded-full transition-all"
                          style={{
                            width: `${Math.min(100, Math.max(0, item.attentionPercent))}%`,
                            backgroundColor: item.color,
                          }}
                        />
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </section>

            {/* Right/Second: پرتکرارترین ریسک‌های سطح ۴ و ۵ */}
            <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 space-y-4">
              <div className="space-y-1">
                <h2 className="text-sm font-black text-slate-900">
                  پرتکرارترین ریسک‌های سطح ۴ و ۵
                </h2>
                <p className="text-[11px] text-slate-500">
                  ۶ عامل برتر با تجمیع نام‌های هم‌معنی؛ با کلیک به اقدامات اصلاحی همان عامل بروید
                </p>
              </div>

              {!summary || summary.topHighRiskFactors.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  مورد سطح ۴ و ۵ ثبت نشده است
                </div>
              ) : (
                <div className="space-y-3">
                  {summary.topHighRiskFactors.map((factor, idx) => {
                    const widthPct = Math.max(
                      6,
                      Math.round((factor.count / maxTopFactorCount) * 100)
                    );
                    const barColor = idx === 0 ? '#D1495B' : '#24476B';

                    return (
                      <button
                        key={factor.agentKey || factor.canonicalName}
                        type="button"
                        onClick={() =>
                          onNavigateCard('topFactor', {
                            factorSearch: factor.searchQuery,
                          })
                        }
                        className="w-full text-right group space-y-1 cursor-pointer block"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="font-bold text-slate-800 group-hover:text-[#24476B] truncate">
                            {factor.canonicalName}
                          </span>
                          <div className="flex items-center gap-2 shrink-0 tabular-nums">
                            <span className="font-black text-slate-900">
                              {formatFaNumber(factor.count)} ردیف
                            </span>
                            <ChevronLeft className="w-3.5 h-3.5 text-slate-400 group-hover:text-[#24476B]" />
                          </div>
                        </div>

                        <div className="h-2.5 w-full rounded-full bg-[#F4F6F9] border border-[#E3E8EE] overflow-hidden">
                          <div
                            className="h-full rounded-full transition-all"
                            style={{
                              width: `${widthPct}%`,
                              backgroundColor: barColor,
                            }}
                          />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Bottom Row: دسترسی سریع (۴ کارت کوچک + نمایش همه‌ی ماژول‌ها) */}
          <section className="space-y-3 pt-1">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-black text-slate-900">دسترسی سریع</h2>
              <button
                type="button"
                onClick={onOpenMegaMenu}
                className="inline-flex items-center gap-1 text-xs font-bold text-[#24476B] hover:underline cursor-pointer"
              >
                <span>نمایش همه‌ی ماژول‌ها</span>
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <button
                type="button"
                onClick={() => onNavigateCard('quickTopPriorities')}
                className="bg-white border border-[#E3E8EE] hover:border-[#24476B] rounded-2xl px-4 py-3.5 text-right transition cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#D1495B]/10 text-[#D1495B] flex items-center justify-center shrink-0">
                    <ListOrdered className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 truncate">
                      ۱۰ اولویت اول
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      فهرست ریسک‌های فوری
                    </div>
                  </div>
                </div>
                <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onNavigateCard('quickCreateAction')}
                className="bg-white border border-[#E3E8EE] hover:border-[#24476B] rounded-2xl px-4 py-3.5 text-right transition cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#4CA66B]/10 text-[#4CA66B] flex items-center justify-center shrink-0">
                    <PlusCircle className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 truncate">
                      ثبت اقدام اصلاحی
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      ایجاد و اتصال به ریسک
                    </div>
                  </div>
                </div>
                <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onNavigateCard('quickReports')}
                className="bg-white border border-[#E3E8EE] hover:border-[#24476B] rounded-2xl px-4 py-3.5 text-right transition cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#24476B]/10 text-[#24476B] flex items-center justify-center shrink-0">
                    <BarChart3 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 truncate">
                      گزارش مدیریتی
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      نمودارها و پایش ریسک
                    </div>
                  </div>
                </div>
                <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
              </button>

              <button
                type="button"
                onClick={() => onNavigateCard('quickJobExposure')}
                className="bg-white border border-[#E3E8EE] hover:border-[#24476B] rounded-2xl px-4 py-3.5 text-right transition cursor-pointer flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-9 h-9 rounded-xl bg-[#2A9D8F]/10 text-[#2A9D8F] flex items-center justify-center shrink-0">
                    <FilePlus2 className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-black text-slate-900 truncate">
                      ورود شناسنامه‌ی شغل
                    </div>
                    <div className="text-[11px] text-slate-500 truncate">
                      مدیریت مواجهه مشاغل
                    </div>
                  </div>
                </div>
                <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            </div>
          </section>
        </>
      )}
    </div>
  );
};
