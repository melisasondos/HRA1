import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Building2,
  ChevronDown,
  ChevronLeft,
  Clock,
  FilePlus2,
  ListOrdered,
  PencilLine,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  X,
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
import { OrgSummaryEditModal } from './home/OrgSummaryEditModal';
import { OelSuspectModal } from './home/OelSuspectModal';

export type ModuleCategory =
  | 'all'
  | 'core_hra'
  | 'calculators'
  | 'ai_knowledge'
  | 'management';

type HomeDashboardViewMode = 'official' | 'cohra';

interface CommandCenterDashboardProps {
  records?: AssessmentRecord[];
  currentUser?: AuthUser | null;
  activeCompany?: OrganizationInfo | null;
  summary: HomeSummaryDto | null;
  isLoadingSummary: boolean;
  summaryError?: string | null;
  complexFilterId?: string | null;
  onChangeComplexFilter?: (complexId: string | null) => void;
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

const OFFICIAL_COLORS = {
  acceptable: '#2E9E62',
  low: '#E6B800',
  medium: '#F07C2E',
} as const;

function formatLastEditedFa(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return toFaDigits(iso.slice(0, 10));
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(parsed);
  } catch {
    return toFaDigits(iso.slice(0, 16));
  }
}

function HomeSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" aria-busy="true" aria-label="در حال بارگذاری داده‌ها">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="h-52 rounded-2xl bg-slate-200/70 border border-[#E3E8EE]" />
        <div className="h-52 rounded-2xl bg-slate-200/70 border border-[#E3E8EE]" />
      </div>
      <div className="h-72 rounded-2xl bg-slate-200/70 border border-[#E3E8EE]" />
    </div>
  );
}

export const CommandCenterDashboard: React.FC<CommandCenterDashboardProps> = ({
  currentUser,
  activeCompany,
  summary,
  isLoadingSummary,
  summaryError,
  complexFilterId = null,
  onChangeComplexFilter,
  onRefreshSummary,
  onNavigateCard,
  onOpenMegaMenu,
}) => {
  const [viewMode, setViewMode] = useState<HomeDashboardViewMode>('official');
  const [missingProfilesOpen, setMissingProfilesOpen] = useState(false);
  const [expandedMissingComplexIds, setExpandedMissingComplexIds] = useState<Record<string, boolean>>({});
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [suspectModalOpen, setSuspectModalOpen] = useState(false);

  const companyDisplayName =
    summary?.companyName ||
    activeCompany?.name ||
    'پالایشگاه بندر امام خمینی (BIPC)';

  const official = summary?.officialView;
  const cohra = summary?.cohraView;

  const activeComplexName = useMemo(() => {
    if (!complexFilterId || !official) return null;
    return (
      official.complexes.find((c) => c.matchedComplexId === complexFilterId)?.complex ||
      complexFilterId
    );
  }, [complexFilterId, official]);

  const lastEditedText = formatLastEditedFa(
    official?.lastUpdatedAt || summary?.lastUpdatedAt || null
  );

  const ringRadius = 42;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const profileCoveragePct = official
    ? Math.min(100, Math.max(0, official.jobs.profileCoveragePercent))
    : 0;
  const ringDashOffset = ringCircumference * (1 - profileCoveragePct / 100);

  const toggleComplexRow = (matchedComplexId: string | null) => {
    if (!matchedComplexId || !onChangeComplexFilter) return;
    if (complexFilterId === matchedComplexId) {
      onChangeComplexFilter(null);
    } else {
      onChangeComplexFilter(matchedComplexId);
    }
  };

  const toggleMissingComplexExpand = (cmpId: string) => {
    setExpandedMissingComplexIds((prev) => ({
      ...prev,
      [cmpId]: !prev[cmpId],
    }));
  };

  return (
    <div dir="rtl" className="space-y-5 pb-8 text-right">
      {/* Page Header */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="space-y-1 min-w-0">
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 tracking-tight">
            {viewMode === 'official'
              ? 'وضعیت رسمی سازمان'
              : 'سطح‌بندی ۵ مرحله‌ای COHRA — داده‌های اندازه‌گیری'}
          </h1>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
            <span className="font-bold text-[#24476B]">{companyDisplayName}</span>
            <span className="text-slate-300" aria-hidden="true">•</span>
            <span className="inline-flex items-center gap-1.5 text-slate-500 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>آخرین ویرایش:</span>
              <span className="font-bold text-slate-700">{lastEditedText}</span>
              {official?.lastEditedBy && (
                <span className="text-[11px] text-slate-400">
                  ({official.lastEditedBy})
                </span>
              )}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {activeComplexName && onChangeComplexFilter && (
            <button
              type="button"
              onClick={() => onChangeComplexFilter(null)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-[#24476B]/10 border border-[#24476B]/30 text-xs font-bold text-[#24476B] hover:bg-[#24476B]/15 cursor-pointer"
            >
              <span>فیلتر: {activeComplexName}</span>
              <X className="w-3.5 h-3.5" />
            </button>
          )}

          {currentUser?.isAdmin && official && (
            <button
              type="button"
              onClick={() => setEditModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-[#24476B]/40 hover:border-[#24476B] text-xs font-bold text-[#24476B] transition cursor-pointer"
            >
              <PencilLine className="w-3.5 h-3.5" />
              <span>ویرایش اعداد خلاصه</span>
            </button>
          )}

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
      </div>

      {/* Distinct Two-View Switcher */}
      <div
        role="tablist"
        aria-label="انتخاب دید گزارش صفحه اول"
        className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 p-1.5 rounded-2xl bg-[#EEF2F6] border border-[#E3E8EE]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'official'}
          onClick={() => setViewMode('official')}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-right transition cursor-pointer ${
            viewMode === 'official'
              ? 'bg-white border border-[#24476B]/30 shadow-sm text-slate-900'
              : 'text-slate-600 hover:text-slate-900 border border-transparent'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck
              className={`w-5 h-5 shrink-0 ${
                viewMode === 'official' ? 'text-[#2E9E62]' : 'text-slate-400'
              }`}
            />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black truncate">
                وضعیت رسمی سازمان
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                منبع: ردیف‌های شیت مجتمع‌ها (org_summary_assessment)
              </div>
            </div>
          </div>
          {official && (
            <span className="text-xs font-black tabular-nums text-[#24476B] shrink-0">
              {formatFaNumber(official.totalRisks)}
            </span>
          )}
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={viewMode === 'cohra'}
          onClick={() => setViewMode('cohra')}
          className={`flex items-center justify-between gap-3 px-4 py-3 rounded-xl text-right transition cursor-pointer ${
            viewMode === 'cohra'
              ? 'bg-white border border-[#24476B]/30 shadow-sm text-slate-900'
              : 'text-slate-600 hover:text-slate-900 border border-transparent'
          }`}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <BarChart3
              className={`w-5 h-5 shrink-0 ${
                viewMode === 'cohra' ? 'text-[#24476B]' : 'text-slate-400'
              }`}
            />
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-black truncate">
                سطح‌بندی ۵ مرحله‌ای COHRA
              </div>
              <div className="text-[11px] text-slate-500 truncate">
                داده‌های اندازه‌گیری (ردیف‌های نماینده، بدون تکرار)
              </div>
            </div>
          </div>
          {cohra && (
            <span className="text-xs font-black tabular-nums text-[#24476B] shrink-0">
              {formatFaNumber(cohra.totalRepresentatives)}
            </span>
          )}
        </button>
      </div>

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
      ) : viewMode === 'official' && official ? (
        /* =========================================================
         * VIEW 1 — وضعیت رسمی سازمان (SOURCE: org_summary_assessment)
         * ========================================================= */
        <div className="space-y-5">
          {/* Row 1: Official Risks KPI + 3-Segment Bar & Jobs/Profiles Progress */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Official KPI + 3-segment bar (NO مهم / بسیار مهم) */}
            <section className="lg:col-span-7 bg-white border border-[#E3E8EE] rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <div className="text-[11px] font-bold text-[#2E9E62]">
                    منبع: ردیف‌های شیت مجتمع‌ها (org_summary_assessment)
                  </div>
                  <h2 className="text-sm font-black text-slate-900">
                    جمع ریسک‌های ارزیابی‌شده‌ی{' '}
                    {activeComplexName
                      ? activeComplexName
                      : `${toFaDigits(official.complexCount)} مجتمع`}
                  </h2>
                </div>
                <div className="text-left">
                  <div className="text-3xl sm:text-4xl font-black text-[#24476B] tabular-nums">
                    {formatFaNumber(official.totalRisks)}
                  </div>
                </div>
              </div>

              {/* 3-segment bar: قابل قبول / کم‌اهمیت / اهمیت متوسط */}
              <div className="space-y-3">
                <div
                  className="h-9 w-full rounded-xl overflow-hidden flex border border-[#E3E8EE] bg-[#F4F6F9]"
                  role="img"
                  aria-label="توزیع سه‌بخشی ریسک‌های رسمی سازمان"
                >
                  {official.acceptable > 0 && (
                    <div
                      style={{
                        width: `${official.acceptablePct}%`,
                        backgroundColor: OFFICIAL_COLORS.acceptable,
                      }}
                      title={`قابل قبول: ${formatFaNumber(official.acceptable)} (${toFaDigits(official.acceptablePct)}٪)`}
                      className="h-full flex items-center justify-center text-xs font-black text-white tabular-nums px-1 overflow-hidden"
                    >
                      {official.acceptablePct >= 7 ? `${toFaDigits(official.acceptablePct)}٪` : ''}
                    </div>
                  )}
                  {official.low > 0 && (
                    <div
                      style={{
                        width: `${official.lowPct}%`,
                        backgroundColor: OFFICIAL_COLORS.low,
                      }}
                      title={`کم‌اهمیت: ${formatFaNumber(official.low)} (${toFaDigits(official.lowPct)}٪)`}
                      className="h-full flex items-center justify-center text-xs font-black text-slate-900 tabular-nums px-1 overflow-hidden"
                    >
                      {official.lowPct >= 7 ? `${toFaDigits(official.lowPct)}٪` : ''}
                    </div>
                  )}
                  {official.medium > 0 && (
                    <div
                      style={{
                        width: `${official.mediumPct}%`,
                        backgroundColor: OFFICIAL_COLORS.medium,
                      }}
                      title={`اهمیت متوسط: ${formatFaNumber(official.medium)} (${toFaDigits(official.mediumPct)}٪)`}
                      className="h-full flex items-center justify-center text-xs font-black text-white tabular-nums px-1 overflow-hidden"
                    >
                      {official.mediumPct >= 5 ? `${toFaDigits(official.mediumPct)}٪` : ''}
                    </div>
                  )}
                </div>

                {/* 3 Legend Boxes ONLY */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div className="rounded-xl border border-[#2E9E62]/30 bg-[#2E9E62]/5 px-3 py-2.5 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: OFFICIAL_COLORS.acceptable }}
                      />
                      <span>قابل قبول</span>
                    </div>
                    <div className="flex items-baseline justify-between tabular-nums">
                      <span className="text-lg font-black text-[#217A4A]">
                        {formatFaNumber(official.acceptable)}
                      </span>
                      <span className="text-xs font-bold text-slate-600">
                        {toFaDigits(official.acceptablePct)}٪
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#E6B800]/50 bg-[#E6B800]/10 px-3 py-2.5 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: OFFICIAL_COLORS.low }}
                      />
                      <span>کم‌اهمیت</span>
                    </div>
                    <div className="flex items-baseline justify-between tabular-nums">
                      <span className="text-lg font-black text-[#8A6D00]">
                        {formatFaNumber(official.low)}
                      </span>
                      <span className="text-xs font-bold text-slate-600">
                        {toFaDigits(official.lowPct)}٪
                      </span>
                    </div>
                  </div>

                  <div className="rounded-xl border border-[#F07C2E]/40 bg-[#F07C2E]/10 px-3 py-2.5 space-y-0.5">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-700">
                      <span
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: OFFICIAL_COLORS.medium }}
                      />
                      <span>اهمیت متوسط</span>
                    </div>
                    <div className="flex items-baseline justify-between tabular-nums">
                      <span className="text-lg font-black text-[#C25A14]">
                        {formatFaNumber(official.medium)}
                      </span>
                      <span className="text-xs font-bold text-slate-600">
                        {toFaDigits(official.mediumPct)}٪
                      </span>
                    </div>
                  </div>
                </div>
                {official.levelSumDiff !== 0 && (
                  <p className="text-[11px] text-slate-500 leading-relaxed tabular-nums">
                    مجموع سه سطح ({formatFaNumber(official.levelSum)}) با «کل ریسک‌ها» ({formatFaNumber(official.totalRisks)}) به میزان{' '}
                    {toFaDigits(official.levelSumDiff > 0 ? `+${official.levelSumDiff}` : official.levelSumDiff)} اختلاف دارد (ناشی از اختلاف جمع داخلی در ردیف‌های فایل ورودی)؛ درصدها بر پایه‌ی مجموع سه سطح محاسبه شده‌اند.
                  </p>
                )}
              </div>
            </section>

            {/* Jobs Count & Profile Coverage Card */}
            <section className="lg:col-span-5 bg-white border border-[#E3E8EE] rounded-2xl p-5 flex flex-col justify-between gap-4">
              {/* Official vs Non-Official jobs */}
              <div className="space-y-1.5 pb-3 border-b border-[#E3E8EE]">
                <div className="text-xs font-bold text-slate-500">تعداد مشاغل</div>
                <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
                  <span className="text-2xl sm:text-3xl font-black text-slate-900 tabular-nums">
                    {formatFaNumber(official.jobs.officialActive)}
                  </span>
                  <span className="text-xs font-bold text-slate-700">شغل رسمی فعال</span>
                  <span className="text-xs text-slate-400 tabular-nums">
                    ({formatFaNumber(official.jobs.nonOfficialActive)} شغل شناسنامه‌ای خارج از فهرست رسمی)
                  </span>
                </div>
              </div>

              {/* Profile Registration Progress */}
              <div className="flex items-center gap-4">
                <div className="relative w-24 h-24 shrink-0 flex items-center justify-center">
                  <svg
                    viewBox="0 0 104 104"
                    className="w-full h-full -rotate-90"
                    role="img"
                    aria-label={`پوشش ثبت شناسنامه مشاغل رسمی ${toFaDigits(profileCoveragePct)} درصد`}
                  >
                    <circle
                      cx="52"
                      cy="52"
                      r={ringRadius}
                      fill="none"
                      stroke="#E3E8EE"
                      strokeWidth="10"
                    />
                    <circle
                      cx="52"
                      cy="52"
                      r={ringRadius}
                      fill="none"
                      stroke="#2E9E62"
                      strokeWidth="10"
                      strokeLinecap="round"
                      strokeDasharray={ringCircumference}
                      strokeDashoffset={ringDashOffset}
                    />
                  </svg>
                  <div className="absolute inset-0 flex flex-col items-center justify-center">
                    <span className="text-base font-black text-slate-900 tabular-nums">
                      {toFaDigits(profileCoveragePct)}٪
                    </span>
                    <span className="text-[10px] text-slate-500">دارای شناسنامه</span>
                  </div>
                </div>

                <div className="flex-1 space-y-2 text-xs min-w-0">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">دارای شناسنامه</span>
                    <span className="font-black text-[#217A4A] tabular-nums">
                      {formatFaNumber(official.jobs.officialWithProfile)} از{' '}
                      {formatFaNumber(official.jobs.officialActive)}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-slate-600">شناسنامه ثبت‌نشده</span>
                    <span className="font-black text-slate-800 tabular-nums">
                      {formatFaNumber(official.jobs.officialMissingProfile)} شغل رسمی
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => setMissingProfilesOpen((v) => !v)}
                    className="w-full inline-flex items-center justify-between gap-2 px-3 py-1.5 rounded-xl border border-[#E3E8EE] bg-slate-50 hover:bg-slate-100 text-[11px] font-bold text-[#24476B] cursor-pointer transition"
                  >
                    <span>
                      {missingProfilesOpen
                        ? 'بستن فهرست شناسنامه ثبت‌نشده'
                        : 'مشاهده فهرست شناسنامه ثبت‌نشده'}
                    </span>
                    {missingProfilesOpen ? (
                      <ChevronDown className="w-3.5 h-3.5 shrink-0" />
                    ) : (
                      <ChevronLeft className="w-3.5 h-3.5 shrink-0" />
                    )}
                  </button>
                </div>
              </div>
            </section>
          </div>

          {/* Expandable Missing Profiles List grouped by Complex & Unit */}
          {missingProfilesOpen && (
            <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    مشاغل رسمی «شناسنامه ثبت‌نشده» ({formatFaNumber(official.jobs.officialMissingProfile)} شغل)
                  </h3>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    دسته‌بندی‌شده بر اساس مجتمع و واحد سازمانی. برای دیدن نام مشاغل هر مجتمع را باز کنید.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMissingProfilesOpen(false)}
                  className="text-xs font-bold text-slate-500 hover:text-slate-800 cursor-pointer"
                >
                  بستن
                </button>
              </div>

              {official.missingProfilesByComplex.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-400">
                  تمامی مشاغل رسمی در این محدوده دارای شناسنامه هستند.
                </div>
              ) : (
                <div className="space-y-2">
                  {official.missingProfilesByComplex.map((cmp) => {
                    const isExpanded = Boolean(expandedMissingComplexIds[cmp.complexId]);
                    return (
                      <div
                        key={cmp.complexId}
                        className="rounded-xl border border-[#E3E8EE] overflow-hidden"
                      >
                        <button
                          type="button"
                          onClick={() => toggleMissingComplexExpand(cmp.complexId)}
                          className="w-full flex items-center justify-between gap-2 px-4 py-2.5 bg-slate-50/80 hover:bg-slate-100 text-xs cursor-pointer text-right"
                        >
                          <div className="flex items-center gap-2 font-black text-slate-800">
                            <Building2 className="w-4 h-4 text-[#24476B]" />
                            <span>{cmp.complexName}</span>
                          </div>
                          <div className="flex items-center gap-2 tabular-nums">
                            <span className="font-bold text-slate-700">
                              {formatFaNumber(cmp.count)} شغل
                            </span>
                            {isExpanded ? (
                              <ChevronDown className="w-4 h-4 text-slate-400" />
                            ) : (
                              <ChevronLeft className="w-4 h-4 text-slate-400" />
                            )}
                          </div>
                        </button>

                        {isExpanded && (
                          <div className="divide-y divide-[#E3E8EE] bg-white px-4">
                            {cmp.units.map((u) => (
                              <div key={u.unitId} className="py-2.5 space-y-1">
                                <div className="flex items-center justify-between text-xs">
                                  <span className="font-bold text-slate-800">{u.unitName}</span>
                                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                                    {formatFaNumber(u.count)} شغل
                                  </span>
                                </div>
                                <p className="text-[11px] text-slate-500 leading-relaxed">
                                  {u.jobTitles.join('، ')}
                                </p>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}

          {/* 8-Complex Clickable Table with 3-Color Percentage Bar */}
          <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-slate-900">
                  جدول رسمی ۸ مجتمع
                </h2>
                <p className="text-[11px] text-slate-500">
                  با کلیک روی هر مجتمع، کل صفحه (هر دو دید رسمی و COHRA) روی همان مجتمع فیلتر می‌شود.
                </p>
              </div>
              {activeComplexName && onChangeComplexFilter && (
                <button
                  type="button"
                  onClick={() => onChangeComplexFilter(null)}
                  className="text-xs font-bold text-[#24476B] hover:underline cursor-pointer"
                >
                  نمایش همه مجتمع‌ها
                </button>
              )}
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#E3E8EE] text-slate-500 text-right">
                    <th className="py-2.5 px-2 font-bold">مجتمع</th>
                    <th className="py-2.5 px-2 font-bold text-center">مشاغل</th>
                    <th className="py-2.5 px-2 font-bold text-center">کل ریسک‌ها</th>
                    <th className="py-2.5 px-2 font-bold text-center text-[#217A4A]">قابل قبول</th>
                    <th className="py-2.5 px-2 font-bold text-center text-[#8A6D00]">کم‌اهمیت</th>
                    <th className="py-2.5 px-2 font-bold text-center text-[#C25A14]">اهمیت متوسط</th>
                    <th className="py-2.5 px-2 font-bold text-center text-slate-400">
                      مقایسه ({official.archiveSourceLabel})
                    </th>
                    <th className="py-2.5 px-2 font-bold min-w-[200px]">توزیع درصدی</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E3E8EE]">
                  {official.complexes.map((row) => {
                    const isSelected = Boolean(
                      complexFilterId && row.matchedComplexId === complexFilterId
                    );
                    return (
                      <tr
                        key={row.id}
                        onClick={() => toggleComplexRow(row.matchedComplexId)}
                        className={`transition cursor-pointer ${
                          isSelected
                            ? 'bg-[#24476B]/8 ring-1 ring-inset ring-[#24476B]/30'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-3 px-2 font-black text-slate-900 whitespace-nowrap">
                          {row.complex}
                        </td>
                        <td className="py-3 px-2 text-center tabular-nums text-slate-700">
                          {formatFaNumber(row.jobsUpdated)}
                        </td>
                        <td className="py-3 px-2 text-center tabular-nums font-black text-[#24476B]">
                          {formatFaNumber(row.risksTotal)}
                        </td>
                        <td className="py-3 px-2 text-center tabular-nums text-slate-700">
                          <div>{formatFaNumber(row.acceptable)}</div>
                          <div className="text-[10px] text-[#217A4A]">
                            {toFaDigits(row.acceptablePct)}٪
                          </div>
                        </td>
                        <td className="py-3 px-2 text-center tabular-nums text-slate-700">
                          <div>{formatFaNumber(row.low)}</div>
                          <div className="text-[10px] text-[#8A6D00]">
                            {toFaDigits(row.lowPct)}٪
                          </div>
                        </td>
                        <td className="py-3 px-2 text-center tabular-nums text-slate-700">
                          <div>{formatFaNumber(row.medium)}</div>
                          <div className="text-[10px] text-[#C25A14]">
                            {toFaDigits(row.mediumPct)}٪
                          </div>
                        </td>
                        <td className="py-3 px-2 text-center tabular-nums text-slate-400 whitespace-nowrap">
                          {row.archiveRisksTotal !== undefined ? (
                            <>
                              <div>{formatFaNumber(row.archiveRisksTotal)}</div>
                              {row.archiveRisksTotal !== row.risksTotal && (
                                <div className="text-[10px] text-amber-600">
                                  ({toFaDigits(row.risksTotal - row.archiveRisksTotal > 0 ? `+${row.risksTotal - row.archiveRisksTotal}` : row.risksTotal - row.archiveRisksTotal)})
                                </div>
                              )}
                            </>
                          ) : (
                            '—'
                          )}
                        </td>
                        <td className="py-3 px-2">
                          <div className="h-3.5 w-full rounded-full overflow-hidden flex bg-[#F4F6F9] border border-[#E3E8EE]">
                            {row.acceptable > 0 && (
                              <div
                                style={{
                                  width: `${row.acceptablePct}%`,
                                  backgroundColor: OFFICIAL_COLORS.acceptable,
                                }}
                                title={`قابل قبول: ${toFaDigits(row.acceptablePct)}٪`}
                              />
                            )}
                            {row.low > 0 && (
                              <div
                                style={{
                                  width: `${row.lowPct}%`,
                                  backgroundColor: OFFICIAL_COLORS.low,
                                }}
                                title={`کم‌اهمیت: ${toFaDigits(row.lowPct)}٪`}
                              />
                            )}
                            {row.medium > 0 && (
                              <div
                                style={{
                                  width: `${row.mediumPct}%`,
                                  backgroundColor: OFFICIAL_COLORS.medium,
                                }}
                                title={`اهمیت متوسط: ${toFaDigits(row.mediumPct)}٪`}
                              />
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      ) : viewMode === 'cohra' && cohra ? (
        /* =====================================================================
         * VIEW 2 — سطح‌بندی ۵ مرحله‌ای COHRA (SOURCE: vw_fact_risk, reps only)
         * ===================================================================== */
        <div className="space-y-5">
          {/* Mandatory COHRA Disclaimer Subtitle */}
          <div className="rounded-2xl border border-[#24476B]/20 bg-[#F4F7FA] px-4 py-3 text-xs text-slate-700 leading-relaxed">
            <strong className="text-[#24476B]">توضیح مهم: </strong>
            {cohra.subtitleFa}
          </div>

          {/* Gentle OEL Suspect Warning Banner */}
          {cohra.oelSuspect.bannerMessage && (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#FEF9E7] border border-[#E9A23B]/50 px-4 py-3 text-xs text-slate-800"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#E9A23B] shrink-0" />
                <span>{cohra.oelSuspect.bannerMessage}</span>
              </div>
              <button
                type="button"
                onClick={() => setSuspectModalOpen(true)}
                className="px-3 py-1.5 rounded-xl bg-white border border-[#E9A23B]/50 hover:bg-[#FEF3C7] text-xs font-bold text-[#9C5C00] cursor-pointer shrink-0"
              >
                مشاهده فهرست ({formatFaNumber(cohra.oelSuspect.count)})
              </button>
            </div>
          )}

          {/* Representative Total + Coverage + 5-Level Distribution (Assessed Denominator) */}
          <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-[#24476B]">
                  منبع: ردیف‌های نماینده‌ی ریسک (is_superseded = false)
                </div>
                <h2 className="text-sm font-black text-slate-900">
                  توزیع ۵ سطح COHRA (مخرج درصد: فقط {formatFaNumber(cohra.assessedCount)} ردیف ارزیابی‌شده)
                </h2>
              </div>

              <div className="flex flex-wrap items-baseline gap-2.5 text-left">
                <span className="text-3xl font-black text-[#24476B] tabular-nums">
                  {formatFaNumber(cohra.totalRepresentatives)}
                </span>
                <span className="text-xs font-bold text-slate-500 tabular-nums">
                  ({toFaDigits(cohra.coveragePercent)}٪ ردیف‌ها ارزیابی‌شده)
                </span>
              </div>
            </div>

            {/* 5-Level Bar */}
            <div
              className="h-9 w-full rounded-xl overflow-hidden flex border border-[#E3E8EE] bg-[#F4F6F9]"
              role="img"
              aria-label="توزیع ۵ سطح ریسک COHRA"
            >
              {cohra.levels
                .filter((seg) => seg.count > 0)
                .map((seg) => (
                  <div
                    key={seg.key}
                    style={{
                      width: `${seg.percent}%`,
                      backgroundColor: seg.color,
                    }}
                    title={`${seg.labelFa}: ${formatFaNumber(seg.count)} (${toFaDigits(seg.percent)}٪)`}
                    className="h-full flex items-center justify-center text-xs font-black text-white tabular-nums px-1 overflow-hidden"
                  >
                    {seg.percent >= 6 ? `${toFaDigits(seg.percent)}٪` : ''}
                  </div>
                ))}
            </div>

            {/* 5 Explicit Level Cards */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
              {cohra.levels.map((seg) => (
                <div
                  key={seg.key}
                  className="rounded-xl bg-[#F4F6F9]/80 border border-[#E3E8EE] px-3 py-2.5 space-y-1"
                >
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-xs shrink-0"
                      style={{ backgroundColor: seg.color }}
                    />
                    <span className="text-xs font-bold text-slate-700 truncate">
                      {seg.labelFa}
                    </span>
                  </div>
                  <div className="flex items-baseline justify-between tabular-nums">
                    <span
                      className={`text-base font-black ${
                        seg.count === 0 ? 'text-slate-400 font-medium' : 'text-slate-900'
                      }`}
                    >
                      {formatFaNumber(seg.count)}
                    </span>
                    <span className="text-[11px] font-bold text-slate-500">
                      {toFaDigits(seg.percent)}٪
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          {/* Row 2: Level 4 & 5 Split + 3 Unassessed Groups */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Level 4 & 5 Split */}
            <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    تفکیک سطوح ۴ و ۵ (بالا و خیلی بالا)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    تمایز میان مواجهه‌های بالاتر از حد مجاز و نزدیک به حد مجاز
                  </p>
                </div>
                <span className="text-xl font-black text-[#D1495B] tabular-nums">
                  {formatFaNumber(cohra.highRiskSplit.total)}
                </span>
              </div>

              <div className="h-5 w-full rounded-full overflow-hidden flex bg-[#F4F6F9] border border-[#E3E8EE]">
                {cohra.highRiskSplit.aboveOelCount > 0 && (
                  <div
                    style={{
                      width: `${cohra.highRiskSplit.aboveOelPercent}%`,
                      backgroundColor: '#8B1E2E',
                    }}
                  />
                )}
                {cohra.highRiskSplit.nearOelCount > 0 && (
                  <div
                    style={{
                      width: `${cohra.highRiskSplit.nearOelPercent}%`,
                      backgroundColor: '#E9A23B',
                    }}
                  />
                )}
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-[#8B1E2E]/30 bg-[#8B1E2E]/5 px-3.5 py-3 space-y-1">
                  <div className="text-xs font-bold text-[#8B1E2E]">بالاتر از حد مجاز</div>
                  <div className="flex items-baseline justify-between tabular-nums">
                    <span className="text-xl font-black text-[#8B1E2E]">
                      {formatFaNumber(cohra.highRiskSplit.aboveOelCount)}
                    </span>
                    <span className="text-xs font-bold text-slate-600">
                      {toFaDigits(cohra.highRiskSplit.aboveOelPercent)}٪
                    </span>
                  </div>
                </div>

                <div className="rounded-xl border border-[#E9A23B]/40 bg-[#E9A23B]/10 px-3.5 py-3 space-y-1">
                  <div className="text-xs font-bold text-[#9C5C00]">نزدیک به حد مجاز</div>
                  <div className="flex items-baseline justify-between tabular-nums">
                    <span className="text-xl font-black text-[#9C5C00]">
                      {formatFaNumber(cohra.highRiskSplit.nearOelCount)}
                    </span>
                    <span className="text-xs font-bold text-slate-600">
                      {toFaDigits(cohra.highRiskSplit.nearOelPercent)}٪
                    </span>
                  </div>
                </div>
              </div>
            </section>

            {/* 3 Unassessed Groups */}
            <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-black text-slate-900">
                    ردیف‌های ارزیابی‌نشده در COHRA ({formatFaNumber(cohra.unassessedCount)})
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    تفکیک‌شده در سه گروه مجزا
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                <div className="rounded-xl border border-[#E3E8EE] bg-slate-50/70 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-black text-slate-900">۱. </span>
                    {cohra.unassessedBreakdown.nonCohraCategory.labelFa}
                  </div>
                  <span className="text-base font-black text-slate-900 tabular-nums shrink-0">
                    {formatFaNumber(cohra.unassessedBreakdown.nonCohraCategory.count)}
                  </span>
                </div>

                <div className="rounded-xl border border-[#E3E8EE] bg-slate-50/70 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-black text-slate-900">۲. </span>
                    {cohra.unassessedBreakdown.missingMeasurement.labelFa}
                  </div>
                  <span className="text-base font-black text-slate-900 tabular-nums shrink-0">
                    {formatFaNumber(cohra.unassessedBreakdown.missingMeasurement.count)}
                  </span>
                </div>

                <div className="rounded-xl border border-[#E3E8EE] bg-slate-50/70 px-3.5 py-2.5 flex items-center justify-between gap-3">
                  <div className="text-xs text-slate-700 leading-relaxed">
                    <span className="font-black text-slate-900">۳. </span>
                    {cohra.unassessedBreakdown.unknownAgentOrMissingOel.labelFa}
                  </div>
                  <span className="text-base font-black text-slate-900 tabular-nums shrink-0">
                    {formatFaNumber(cohra.unassessedBreakdown.unknownAgentOrMissingOel.count)}
                  </span>
                </div>
              </div>
            </section>
          </div>

          {/* Top 10 Queue Ranked by Measured / OEL Ratio */}
          <section className="bg-white border border-[#E3E8EE] rounded-2xl p-5 space-y-3">
            <div>
              <h3 className="text-sm font-black text-slate-900">
                صف ۱۰ اولویت اول (مرتب‌شده بر اساس نسبت اندازه‌گیری به حد مجاز OEL)
              </h3>
              <p className="text-[11px] text-slate-500">
                ردیف‌های سطح ۴ و ۵ دارای مقدار اندازه‌گیری و حد مجاز معتبر
              </p>
            </div>

            {cohra.topRatioQueue.length === 0 ? (
              <div className="py-8 text-center text-xs text-slate-400">
                موردی در محدوده انتخاب‌شده یافت نشد.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="border-b border-[#E3E8EE] text-slate-500 text-right">
                      <th className="py-2 px-2 font-bold">#</th>
                      <th className="py-2 px-2 font-bold">مجتمع / واحد</th>
                      <th className="py-2 px-2 font-bold">شغل</th>
                      <th className="py-2 px-2 font-bold">عامل</th>
                      <th className="py-2 px-2 font-bold text-center">مقدار / حد مجاز</th>
                      <th className="py-2 px-2 font-bold text-center">نسبت به OEL</th>
                      <th className="py-2 px-2 font-bold text-center">وضعیت</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E3E8EE]">
                    {cohra.topRatioQueue.map((item, idx) => (
                      <tr key={item.factorResultId} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-2 font-bold text-slate-400 tabular-nums">
                          {toFaDigits(idx + 1)}
                        </td>
                        <td className="py-2.5 px-2 whitespace-nowrap">
                          <div className="font-bold text-slate-800">{item.complexName}</div>
                          <div className="text-[11px] text-slate-500">{item.unitName}</div>
                        </td>
                        <td className="py-2.5 px-2 text-slate-700">{item.jobTitle}</td>
                        <td className="py-2.5 px-2 font-bold text-slate-900">{item.factorName}</td>
                        <td className="py-2.5 px-2 text-center tabular-nums whitespace-nowrap text-slate-700">
                          {toFaDigits(item.measuredValue)} / {toFaDigits(item.oel)}{' '}
                          {item.unitOfMeasure || ''}
                        </td>
                        <td className="py-2.5 px-2 text-center font-black tabular-nums text-[#8B1E2E]">
                          {toFaDigits(item.ratio)}×
                        </td>
                        <td className="py-2.5 px-2 text-center whitespace-nowrap">
                          <span
                            className={`text-[11px] font-bold ${
                              item.oelGroup === 'above_oel'
                                ? 'text-[#8B1E2E]'
                                : 'text-[#9C5C00]'
                            }`}
                          >
                            {item.oelGroup === 'above_oel'
                              ? 'بالاتر از حد مجاز'
                              : 'نزدیک به حد مجاز'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* Quick Actions Footer */}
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
                <div className="text-xs font-black text-slate-900 truncate">۱۰ اولویت اول</div>
                <div className="text-[11px] text-slate-500 truncate">فهرست ریسک‌های فوری</div>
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
                <div className="text-xs font-black text-slate-900 truncate">ثبت اقدام اصلاحی</div>
                <div className="text-[11px] text-slate-500 truncate">ایجاد و اتصال به ریسک</div>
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
                <div className="text-xs font-black text-slate-900 truncate">گزارش مدیریتی</div>
                <div className="text-[11px] text-slate-500 truncate">نمودارها و پایش ریسک</div>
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
                <div className="text-xs font-black text-slate-900 truncate">ورود شناسنامه‌ی شغل</div>
                <div className="text-[11px] text-slate-500 truncate">مدیریت مواجهه مشاغل</div>
              </div>
            </div>
            <ChevronLeft className="w-4 h-4 text-slate-400 shrink-0" />
          </button>
        </div>
      </section>

      {/* Admin Edit Modal for org_summary_complex */}
      {official && (
        <OrgSummaryEditModal
          isOpen={editModalOpen}
          onClose={() => setEditModalOpen(false)}
          complexes={official.complexes}
          recentEdits={official.recentEdits}
          onSaved={async () => {
            if (onRefreshSummary) onRefreshSummary();
          }}
        />
      )}

      {/* Read-only Modal for OEL Suspect Rows */}
      <OelSuspectModal
        isOpen={suspectModalOpen}
        onClose={() => setSuspectModalOpen(false)}
        complexFilterId={complexFilterId}
      />
    </div>
  );
};
