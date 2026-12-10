import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  Cell,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Download,
  FileSpreadsheet,
  Filter,
  Flame,
  Layers,
  Lock,
  Moon,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sun,
  TrendingDown,
  Users,
  Wrench,
} from 'lucide-react';
import type { ActiveTab, AuthUser, ComplexThemeColor, FiveHazardCategory } from '../types';
import {
  AnalyticsApiError,
  type AnalyticsDrilldownDto,
  type AnalyticsFilterState,
  type AnalyticsOverviewDto,
  type AnalyticsTrendDto,
  fetchAnalyticsDrilldown,
  fetchAnalyticsOverview,
  fetchAnalyticsTrend,
} from '../services/analyticsApiService';
import { loginUser } from '../services/authService';
import {
  exportTableToCsv,
  exportTableToExcel,
  formatFaNumber,
  getComplexTheme,
  toFaDigits,
} from '../utils/persianAndExport';

interface ManagementReportsDashboardProps {
  currentUser?: AuthUser | null;
  onNavigateToTab?: (tab: ActiveTab) => void;
}

const RISK_LEVEL_COLORS = {
  veryHigh: '#ef4444',
  moderate: '#fbbf24',
  low: '#34d399',
  negligible: '#a7f3d0',
} as const;

const ACTION_STATUS_COLORS = {
  open: '#64748b',
  inProgress: '#3b82f6',
  done: '#10b981',
  overdue: '#ef4444',
} as const;

const CATEGORY_OPTIONS: ReadonlyArray<{ value: FiveHazardCategory; label: string }> = [
  { value: 'physical', label: 'عوامل فیزیکی' },
  { value: 'chemical', label: 'مواد شیمیایی (CB)' },
  { value: 'ergonomic', label: 'عوامل ارگونومی' },
  { value: 'biological', label: 'عوامل بیولوژیکی' },
  { value: 'psychosocial', label: 'استرس شغلی و روانی' },
];

const RISK_RANK_OPTIONS: ReadonlyArray<{ value: '4' | '3' | '2' | '1'; label: string }> = [
  { value: '4', label: '۴ — خیلی بالا' },
  { value: '3', label: '۳ — متوسط' },
  { value: '2', label: '۲ — پایین' },
  { value: '1', label: '۱ — ناچیز' },
];

function ExportButtons({
  onCsv,
  onExcel,
  disabled = false,
}: {
  onCsv: () => void;
  onExcel: () => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={onCsv}
        disabled={disabled}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer transition"
        title="خروجی CSV سازگار با اکسل فارسی"
      >
        <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
        <span>CSV</span>
      </button>
      <button
        type="button"
        onClick={onExcel}
        disabled={disabled}
        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-40 cursor-pointer transition"
        title="خروجی اکسل (XLSX)"
      >
        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
        <span>اکسل</span>
      </button>
    </div>
  );
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
        {[1, 2, 3, 4, 5].map((i) => (
          <div
            key={i}
            className="h-28 rounded-2xl bg-slate-200/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700"
          />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="h-80 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700" />
        <div className="h-80 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700" />
      </div>
      <div className="h-72 rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700" />
    </div>
  );
}

interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
}

function CustomRtlChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      dir="rtl"
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-2.5 shadow-lg text-right text-xs backdrop-blur-xs"
    >
      {label && (
        <div className="font-black text-slate-900 dark:text-slate-100 pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
          {toFaDigits(label)}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: entry.color || '#0f766e' }}
              />
              <span>{entry.name}</span>
            </div>
            <span className="font-black font-mono tabular-nums text-slate-900 dark:text-white">
              {typeof entry.value === 'number' ? formatFaNumber(entry.value, entry.value % 1 === 0 ? 0 : 2) : toFaDigits(entry.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

function getRiskRankCellStyle(rank: number | null): string {
  if (rank === null) {
    return 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400';
  }
  if (rank >= 3.5) {
    return 'bg-red-100 dark:bg-red-950/60 text-red-900 dark:text-red-200 border border-red-200 dark:border-red-800/60';
  }
  if (rank >= 2.5) {
    return 'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60';
  }
  if (rank >= 1.5) {
    return 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60';
  }
  return 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/50';
}

function getActionStatusBadge(status: string): { label: string; className: string } {
  switch (status) {
    case 'done':
      return {
        label: 'انجام‌شده',
        className: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300',
      };
    case 'in_progress':
      return {
        label: 'در حال انجام',
        className: 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300',
      };
    case 'overdue':
      return {
        label: 'تأخیردار',
        className: 'bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300',
      };
    default:
      return {
        label: 'باز',
        className: 'bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300',
      };
  }
}

function getAssessmentStatusFa(status: string | null): string {
  if (status === 'approved') return 'تصویب‌شده';
  if (status === 'reviewed') return 'تایید فنی';
  if (status === 'draft') return 'پیش‌نویس';
  return 'ارزیابی نشده';
}

export const ManagementReportsDashboard: React.FC<ManagementReportsDashboardProps> = ({
  currentUser,
  onNavigateToTab,
}) => {
  const [isDark, setIsDark] = useState(false);
  const [filters, setFilters] = useState<AnalyticsFilterState>({});
  const [overview, setOverview] = useState<AnalyticsOverviewDto | null>(null);
  const [trend, setTrend] = useState<AnalyticsTrendDto | null>(null);
  const [selectedTrendJobId, setSelectedTrendJobId] = useState<string>('');
  const [rankingTab, setRankingTab] = useState<'units' | 'complexes'>('units');

  // Drill-down path state
  const [drillLevel, setDrillLevel] = useState<'none' | 'complex' | 'unit' | 'job'>('none');
  const [drillTarget, setDrillTarget] = useState<{
    complexId?: string;
    complexName?: string;
    complexTheme?: ComplexThemeColor;
    unitId?: string;
    unitName?: string;
    jobId?: string;
    jobTitle?: string;
  }>({});
  const [drillData, setDrillData] = useState<AnalyticsDrilldownDto | null>(null);
  const [drillLoading, setDrillLoading] = useState(false);
  const [drillError, setDrillError] = useState<string | null>(null);

  // Loading & auth state
  const [loading, setLoading] = useState(true);
  const [trendLoading, setTrendLoading] = useState(false);
  const [errorState, setErrorState] = useState<{
    status: number;
    message: string;
  } | null>(null);

  // Re-auth form when in-memory token was cleared after refresh
  const [reauthPassword, setReauthPassword] = useState('');
  const [reauthBusy, setReauthBusy] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);

  const hasClientAccess =
    !currentUser || currentUser.isAdmin || currentUser.allowedTabs.includes('analytics');

  const loadAll = useCallback(async (activeFilters: AnalyticsFilterState, trendJob: string) => {
    setLoading(true);
    setErrorState(null);
    try {
      const [overviewRes, trendRes] = await Promise.all([
        fetchAnalyticsOverview(activeFilters),
        fetchAnalyticsTrend(activeFilters, trendJob || undefined),
      ]);
      setOverview(overviewRes);
      setTrend(trendRes);
    } catch (err: unknown) {
      if (err instanceof AnalyticsApiError) {
        setErrorState({ status: err.status, message: err.message });
      } else {
        setErrorState({
          status: 500,
          message: err instanceof Error ? err.message : 'خطا در بارگذاری گزارش‌های مدیریتی',
        });
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!hasClientAccess) {
      setErrorState({
        status: 403,
        message: 'نقش سازمانی شما مجوز مشاهده گزارش‌های مدیریتی را ندارد.',
      });
      setLoading(false);
      return;
    }
    void loadAll(filters, selectedTrendJobId);
  }, [filters, hasClientAccess, loadAll]);

  const handleTrendJobChange = async (nextJobId: string) => {
    setSelectedTrendJobId(nextJobId);
    setTrendLoading(true);
    try {
      const t = await fetchAnalyticsTrend(filters, nextJobId || undefined);
      setTrend(t);
    } catch {
      // ignore minor trend switch failure
    } finally {
      setTrendLoading(false);
    }
  };

  const openDrilldown = async (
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
  ) => {
    setDrillLevel(level);
    setDrillTarget(target);
    setDrillLoading(true);
    setDrillError(null);
    try {
      const res = await fetchAnalyticsDrilldown(
        level,
        { complexId: target.complexId, unitId: target.unitId, jobId: target.jobId },
        filters
      );
      setDrillData(res);
      setDrillTarget({
        complexId: res.complex?.id ?? target.complexId,
        complexName: res.complex?.name ?? target.complexName,
        complexTheme: res.complex?.themeColor ?? target.complexTheme,
        unitId: res.unit?.id ?? target.unitId,
        unitName: res.unit?.name ?? target.unitName,
        jobId: res.job?.jobId ?? target.jobId,
        jobTitle: res.job?.jobTitle ?? target.jobTitle,
      });
    } catch (err: unknown) {
      setDrillError(err instanceof Error ? err.message : 'خطا در دریافت جزئیات');
    } finally {
      setDrillLoading(false);
    }
  };

  const closeDrilldown = () => {
    setDrillLevel('none');
    setDrillData(null);
    setDrillError(null);
  };

  const handleReauthSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser?.username || !reauthPassword) return;
    setReauthBusy(true);
    setReauthError(null);
    try {
      await loginUser(currentUser.username, reauthPassword);
      setReauthPassword('');
      await loadAll(filters, selectedTrendJobId);
    } catch (err: unknown) {
      setReauthError(err instanceof Error ? err.message : 'رمز عبور نادرست است');
    } finally {
      setReauthBusy(false);
    }
  };

  const availableUnits = useMemo(() => {
    if (!overview) return [];
    if (!filters.complexId) return overview.filterOptions.units;
    return overview.filterOptions.units.filter((u) => u.complexId === filters.complexId);
  }, [overview, filters.complexId]);

  const applyDatePreset = (monthsAgo: number) => {
    const end = new Date();
    const start = new Date();
    start.setMonth(start.getMonth() - monthsAgo);
    setFilters((prev) => ({
      ...prev,
      dateFrom: start.toISOString().slice(0, 10),
      dateTo: end.toISOString().slice(0, 10),
    }));
  };

  const resetFilters = () => {
    setFilters({});
    setSelectedTrendJobId('');
    closeDrilldown();
  };

  // =========================================================================
  // RENDER WRAPPER (RTL + Dark Mode Scope)
  // =========================================================================
  return (
    <div dir="rtl" className={isDark ? 'dark' : ''}>
      <div className="rounded-3xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 space-y-6 transition-colors duration-200 text-right">
        {/* TOP HEADER */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-teal-700 dark:bg-teal-600 text-white flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                  گزارش‌های مدیریتی و پایش ریسک‌های بهداشت حرفه‌ای
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  تحلیل برخط شاخص‌های COHRA، روند کنترل ریسک، استرس شغلی و اقدامات اصلاحی مبتنی بر نماهای تحلیلی پایگاه داده
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
            <button
              type="button"
              onClick={() => setIsDark((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition"
              title={isDark ? 'تغییر به حالت روز' : 'تغییر به حالت شب'}
            >
              {isDark ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-slate-600" />}
              <span>{isDark ? 'حالت روز' : 'حالت شب'}</span>
            </button>

            <button
              type="button"
              onClick={() => loadAll(filters, selectedTrendJobId)}
              disabled={loading}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer transition"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
              <span>بروزرسانی</span>
            </button>

            {onNavigateToTab && (
              <button
                type="button"
                onClick={() => onNavigateToTab('job-exposure-management')}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-[#065269] hover:bg-[#05475b] text-white cursor-pointer transition"
              >
                <span>مدیریت مواجهه مشاغل</span>
                <ChevronLeft className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {/* ACCESS DENIED (403) OR SESSION RE-CONFIRMATION (401) */}
        {errorState && errorState.status === 403 && (
          <div className="rounded-2xl border border-rose-200 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-10 text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-800 flex items-center justify-center mx-auto text-rose-600 dark:text-rose-400">
              <Lock className="w-7 h-7" />
            </div>
            <h2 className="text-base font-black text-slate-900 dark:text-white">عدم مجوز دسترسی به گزارش‌های مدیریتی</h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {errorState.message} تنها نقش‌های مجاز (مدیر ارشد سیستم، رئیس امور HSE و ممیز/بازرس ایمنی) اجازه مشاهده این گزارش‌ها را دارند.
            </p>
          </div>
        )}

        {errorState && errorState.status === 401 && (
          <div className="rounded-2xl border border-amber-200 dark:border-amber-800/60 bg-white dark:bg-slate-900 p-6 sm:p-8 max-w-md mx-auto space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-11 h-11 rounded-xl bg-amber-100 dark:bg-amber-950/60 text-amber-700 dark:text-amber-300 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">تأیید مجدد نشست کاربری</h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  برای دریافت داده‌های تحلیلی از سرور، رمز عبور حساب «{currentUser?.username}» را وارد نمایید.
                </p>
              </div>
            </div>
            <form onSubmit={handleReauthSubmit} className="space-y-3">
              <input
                type="password"
                value={reauthPassword}
                onChange={(e) => setReauthPassword(e.target.value)}
                placeholder="رمز عبور..."
                className="w-full rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                autoFocus
              />
              {reauthError && (
                <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">{reauthError}</p>
              )}
              <button
                type="submit"
                disabled={reauthBusy || !reauthPassword}
                className="w-full py-2.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white text-xs font-black disabled:opacity-50 cursor-pointer transition"
              >
                {reauthBusy ? 'در حال بررسی...' : 'تأیید و نمایش گزارش‌ها'}
              </button>
            </form>
          </div>
        )}

        {errorState && errorState.status !== 401 && errorState.status !== 403 && (
          <div className="rounded-2xl border border-rose-200 dark:border-rose-800 bg-rose-50/70 dark:bg-rose-950/40 p-5 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
              <span className="text-xs font-bold text-rose-800 dark:text-rose-200">{errorState.message}</span>
            </div>
            <button
              type="button"
              onClick={() => loadAll(filters, selectedTrendJobId)}
              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
            >
              تلاش مجدد
            </button>
          </div>
        )}

        {/* GLOBAL FILTER BAR */}
        {!errorState && (
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-black text-slate-800 dark:text-slate-100">
                <Filter className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                <span>فیلترهای سراسری گزارش</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => applyDatePreset(3)}
                  className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer transition"
                >
                  ۳ ماه اخیر
                </button>
                <button
                  type="button"
                  onClick={() => applyDatePreset(6)}
                  className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer transition"
                >
                  ۶ ماه اخیر
                </button>
                <button
                  type="button"
                  onClick={() => applyDatePreset(12)}
                  className="px-2 py-1 rounded-lg text-[11px] font-bold bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 cursor-pointer transition"
                >
                  ۱۲ ماه اخیر
                </button>
                <button
                  type="button"
                  onClick={resetFilters}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer transition"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>پاکسازی فیلترها</span>
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 text-xs">
              {/* Complex */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  مجتمع
                </label>
                <select
                  value={filters.complexId || ''}
                  onChange={(e) => {
                    const nextComplex = e.target.value || undefined;
                    setFilters((prev) => ({
                      ...prev,
                      complexId: nextComplex,
                      unitId: undefined,
                    }));
                  }}
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                >
                  <option value="">همه مجتمع‌ها ({toFaDigits(overview?.filterOptions.complexes.length ?? 0)})</option>
                  {(overview?.filterOptions.complexes || []).map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Unit */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  واحد عملیاتی
                </label>
                <select
                  value={filters.unitId || ''}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, unitId: e.target.value || undefined }))
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                >
                  <option value="">همه واحدها ({toFaDigits(availableUnits.length)})</option>
                  {availableUnits.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name}
                    </option>
                  ))}
                </select>
              </div>

              {/* Category */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  دسته‌ی عامل زیان‌آور
                </label>
                <select
                  value={filters.category || ''}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      category: (e.target.value as FiveHazardCategory) || undefined,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                >
                  <option value="">همه دسته‌های پنج‌گانه</option>
                  {CATEGORY_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Risk Level */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  سطح ریسک اولیه
                </label>
                <select
                  value={filters.riskRank || ''}
                  onChange={(e) =>
                    setFilters((prev) => ({
                      ...prev,
                      riskRank: (e.target.value as '1' | '2' | '3' | '4') || undefined,
                    }))
                  }
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                >
                  <option value="">همه سطوح ریسک</option>
                  {RISK_RANK_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Date From */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  از تاریخ ارزیابی (شمسی/میلادی)
                </label>
                <input
                  type="text"
                  value={filters.dateFrom || ''}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, dateFrom: e.target.value || undefined }))
                  }
                  placeholder="۱۴۰۳/۰۱/۰۱ یا 2024-03-20"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                />
              </div>

              {/* Date To */}
              <div>
                <label className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1">
                  تا تاریخ ارزیابی (شمسی/میلادی)
                </label>
                <input
                  type="text"
                  value={filters.dateTo || ''}
                  onChange={(e) =>
                    setFilters((prev) => ({ ...prev, dateTo: e.target.value || undefined }))
                  }
                  placeholder="۱۴۰۴/۱۲/۲۹ یا 2026-03-20"
                  className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-2 text-xs font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                />
              </div>
            </div>
          </section>
        )}

        {/* INTERACTIVE DRILL-DOWN BREADCRUMB & DRAWER PANEL */}
        {drillLevel !== 'none' && (
          <section className="rounded-2xl border-2 border-teal-600/40 dark:border-teal-500/40 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center gap-1.5 text-xs font-bold">
                <button
                  type="button"
                  onClick={closeDrilldown}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  نمای کلی سازمان
                </button>
                {drillTarget.complexId && (
                  <>
                    <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                    <button
                      type="button"
                      onClick={() =>
                        openDrilldown('complex', {
                          complexId: drillTarget.complexId,
                          complexName: drillTarget.complexName,
                          complexTheme: drillTarget.complexTheme,
                        })
                      }
                      className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                        drillLevel === 'complex'
                          ? 'bg-teal-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      مجتمع {drillTarget.complexName || drillTarget.complexId}
                    </button>
                  </>
                )}
                {drillTarget.unitId && (
                  <>
                    <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                    <button
                      type="button"
                      onClick={() =>
                        openDrilldown('unit', {
                          complexId: drillTarget.complexId,
                          complexName: drillTarget.complexName,
                          complexTheme: drillTarget.complexTheme,
                          unitId: drillTarget.unitId,
                          unitName: drillTarget.unitName,
                        })
                      }
                      className={`px-2.5 py-1 rounded-lg cursor-pointer ${
                        drillLevel === 'unit'
                          ? 'bg-teal-700 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      واحد {drillTarget.unitName || drillTarget.unitId}
                    </button>
                  </>
                )}
                {drillLevel === 'job' && drillTarget.jobId && (
                  <>
                    <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                    <span className="px-2.5 py-1 rounded-lg bg-teal-700 text-white">
                      شغل {drillTarget.jobTitle || drillTarget.jobId}
                    </span>
                  </>
                )}
              </div>

              <button
                type="button"
                onClick={closeDrilldown}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>بستن جزئیات</span>
              </button>
            </div>

            {drillLoading && (
              <div className="py-8 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                در حال بارگذاری جزئیات سطح انتخاب‌شده از پایگاه داده...
              </div>
            )}

            {drillError && (
              <div className="p-4 rounded-xl bg-rose-50 dark:bg-rose-950/50 text-rose-700 dark:text-rose-300 text-xs font-bold">
                {drillError}
              </div>
            )}

            {/* DRILL LEVEL: COMPLEX -> UNITS */}
            {!drillLoading && !drillError && drillData?.level === 'complex' && drillData.units && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-3 h-3 rounded-full shrink-0"
                      style={{ backgroundColor: getComplexTheme(drillData.complex?.themeColor).hex }}
                    />
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      واحدهای مجتمع {drillData.complex?.name} ({formatFaNumber(drillData.units.length)} واحد)
                    </h3>
                  </div>
                  <ExportButtons
                    onCsv={() =>
                      exportTableToCsv(
                        `units-${drillData.complex?.id || 'complex'}`,
                        ['واحد', 'کل مشاغل', 'مشاغل ارزیابی‌شده', 'ارزیابی‌نشده', 'تعداد پرسنل', 'تعداد خیلی بالا', 'میانگین اولیه', 'میانگین باقیمانده', 'شاخص ریسک وزندار'],
                        drillData.units!.map((u) => [
                          u.unitName,
                          u.totalJobs,
                          u.assessedJobs,
                          u.unassessedJobs,
                          u.workerCount,
                          u.veryHighCount,
                          u.avgInitialScore,
                          u.avgResidualScore,
                          u.weightedRiskIndex,
                        ])
                      )
                    }
                    onExcel={() =>
                      exportTableToExcel(
                        `units-${drillData.complex?.id || 'complex'}`,
                        'واحدهای مجتمع',
                        ['واحد', 'کل مشاغل', 'مشاغل ارزیابی‌شده', 'ارزیابی‌نشده', 'تعداد پرسنل', 'تعداد خیلی بالا', 'میانگین اولیه', 'میانگین باقیمانده', 'شاخص ریسک وزندار'],
                        drillData.units!.map((u) => [
                          u.unitName,
                          u.totalJobs,
                          u.assessedJobs,
                          u.unassessedJobs,
                          u.workerCount,
                          u.veryHighCount,
                          u.avgInitialScore,
                          u.avgResidualScore,
                          u.weightedRiskIndex,
                        ])
                      )
                    }
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 px-3 font-bold">واحد</th>
                        <th className="py-2 px-3 font-bold">پوشش ارزیابی</th>
                        <th className="py-2 px-3 font-bold">نفرات</th>
                        <th className="py-2 px-3 font-bold">ریسک خیلی بالا</th>
                        <th className="py-2 px-3 font-bold">میانگین اولیه ← باقیمانده</th>
                        <th className="py-2 px-3 font-bold">شاخص وزندار</th>
                        <th className="py-2 px-3 font-bold">عملیات</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {drillData.units.map((u) => (
                        <tr
                          key={u.unitId}
                          onClick={() =>
                            openDrilldown('unit', {
                              complexId: drillData.complex?.id,
                              complexName: drillData.complex?.name,
                              complexTheme: drillData.complex?.themeColor,
                              unitId: u.unitId,
                              unitName: u.unitName,
                            })
                          }
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
                        >
                          <td className="py-2.5 px-3 font-black text-slate-900 dark:text-white">{u.unitName}</td>
                          <td className="py-2.5 px-3">
                            {u.assessedJobs > 0 ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                {formatFaNumber(u.assessedJobs)} از {formatFaNumber(u.totalJobs)}
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500">
                                ارزیابی نشده ({formatFaNumber(u.totalJobs)} شغل)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 font-mono">{formatFaNumber(u.workerCount)}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-red-600 dark:text-red-400">
                            {formatFaNumber(u.veryHighCount)}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            {formatFaNumber(u.avgInitialScore, 2)} ← {formatFaNumber(u.avgResidualScore, 2)}
                          </td>
                          <td className="py-2.5 px-3 font-mono font-black">
                            {formatFaNumber(u.weightedRiskIndex, 2)}
                          </td>
                          <td className="py-2.5 px-3 text-teal-700 dark:text-teal-400 font-bold">
                            مشاهده مشاغل ➔
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* DRILL LEVEL: UNIT -> JOBS */}
            {!drillLoading && !drillError && drillData?.level === 'unit' && drillData.jobs && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-black text-slate-900 dark:text-white">
                    مشاغل واحد {drillData.unit?.name} — مجتمع {drillData.unit?.complexName} ({formatFaNumber(drillData.jobs.length)} شغل)
                  </h3>
                  <ExportButtons
                    onCsv={() =>
                      exportTableToCsv(
                        `jobs-${drillData.unit?.id || 'unit'}`,
                        ['عنوان شغل', 'گروه SEG', 'تعداد نفرات', 'وضعیت ارزیابی', 'نسخه', 'تاریخ ارزیابی', 'دسته غالب', 'خیلی بالا', 'متوسط', 'میانگین اولیه', 'میانگین باقیمانده'],
                        drillData.jobs!.map((j) => [
                          j.jobTitle,
                          j.segCode,
                          j.workerCount,
                          j.hasAssessment ? 'ارزیابی‌شده' : 'ارزیابی نشده',
                          j.assessmentVersion ?? '-',
                          j.assessmentDateJalali || '-',
                          j.dominantCategoryLabel,
                          j.veryHighCount,
                          j.moderateCount,
                          j.avgInitialScore,
                          j.avgResidualScore,
                        ])
                      )
                    }
                    onExcel={() =>
                      exportTableToExcel(
                        `jobs-${drillData.unit?.id || 'unit'}`,
                        'مشاغل واحد',
                        ['عنوان شغل', 'گروه SEG', 'تعداد نفرات', 'وضعیت ارزیابی', 'نسخه', 'تاریخ ارزیابی', 'دسته غالب', 'خیلی بالا', 'متوسط', 'میانگین اولیه', 'میانگین باقیمانده'],
                        drillData.jobs!.map((j) => [
                          j.jobTitle,
                          j.segCode,
                          j.workerCount,
                          j.hasAssessment ? 'ارزیابی‌شده' : 'ارزیابی نشده',
                          j.assessmentVersion ?? '-',
                          j.assessmentDateJalali || '-',
                          j.dominantCategoryLabel,
                          j.veryHighCount,
                          j.moderateCount,
                          j.avgInitialScore,
                          j.avgResidualScore,
                        ])
                      )
                    }
                  />
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-right border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2 px-3 font-bold">عنوان شغل</th>
                        <th className="py-2 px-3 font-bold">SEG</th>
                        <th className="py-2 px-3 font-bold">نفرات</th>
                        <th className="py-2 px-3 font-bold">وضعیت / نسخه</th>
                        <th className="py-2 px-3 font-bold">دسته غالب ریسک</th>
                        <th className="py-2 px-3 font-bold">خیلی بالا</th>
                        <th className="py-2 px-3 font-bold">اولیه ← باقیمانده</th>
                        <th className="py-2 px-3 font-bold">جزئیات عوامل</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                      {drillData.jobs.map((j) => (
                        <tr
                          key={j.jobId}
                          onClick={() =>
                            openDrilldown('job', {
                              complexId: drillData.unit?.complexId,
                              complexName: drillData.unit?.complexName,
                              complexTheme: drillData.unit?.themeColor,
                              unitId: drillData.unit?.id,
                              unitName: drillData.unit?.name,
                              jobId: j.jobId,
                              jobTitle: j.jobTitle,
                            })
                          }
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
                        >
                          <td className="py-2.5 px-3 font-black text-slate-900 dark:text-white">{j.jobTitle}</td>
                          <td className="py-2.5 px-3 font-mono text-slate-500 dark:text-slate-400">{j.segCode}</td>
                          <td className="py-2.5 px-3 font-mono">{formatFaNumber(j.workerCount)}</td>
                          <td className="py-2.5 px-3">
                            {j.hasAssessment ? (
                              <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                نسخه {toFaDigits(j.assessmentVersion)} ({toFaDigits(j.assessmentDateJalali)})
                              </span>
                            ) : (
                              <span className="text-slate-400 dark:text-slate-500 font-medium">ارزیابی نشده</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">{j.dominantCategoryLabel}</td>
                          <td className="py-2.5 px-3 font-mono font-bold text-red-600 dark:text-red-400">
                            {formatFaNumber(j.veryHighCount)}
                          </td>
                          <td className="py-2.5 px-3 font-mono">
                            {j.hasAssessment
                              ? `${formatFaNumber(j.avgInitialScore, 2)} ← ${formatFaNumber(j.avgResidualScore, 2)}`
                              : '—'}
                          </td>
                          <td className="py-2.5 px-3 text-teal-700 dark:text-teal-400 font-bold">
                            جزئیات عوامل ➔
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* DRILL LEVEL: JOB -> FACTORS + JOB MATRIX */}
            {!drillLoading && !drillError && drillData?.level === 'job' && drillData.job && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3.5 border border-slate-200 dark:border-slate-700">
                  <div className="space-y-1">
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      {drillData.job.jobTitle} — {drillData.job.unitName} ({drillData.job.complexName})
                    </h3>
                    <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                      <span>SEG: <strong className="font-mono">{drillData.job.segCode}</strong></span>
                      <span>تعداد شاغلین: <strong>{formatFaNumber(drillData.job.workerCount)} نفر</strong></span>
                      <span>
                        وضعیت:{' '}
                        <strong>
                          {drillData.job.hasAssessment
                            ? `${getAssessmentStatusFa(drillData.job.assessmentStatus)} (نسخه ${toFaDigits(drillData.job.assessmentVersion)} — ${toFaDigits(drillData.job.assessmentDateJalali)})`
                            : 'ارزیابی نشده'}
                        </strong>
                      </span>
                    </div>
                  </div>

                  {drillData.factors && drillData.factors.length > 0 && (
                    <ExportButtons
                      onCsv={() =>
                        exportTableToCsv(
                          `job-factors-${drillData.job?.jobId}`,
                          ['دسته', 'عامل', 'مقدار اندازه‌گیری', 'OEL', 'واحد', 'نمره اولیه', 'سطح اولیه', 'نمره باقیمانده', 'سطح باقیمانده', 'کاهش ریسک %', 'کنترل پیشنهادی'],
                          drillData.factors!.map((f) => [
                            f.categoryLabelFa,
                            f.factorName,
                            f.measuredText ?? f.measuredValue ?? '-',
                            f.oel ?? '-',
                            f.unitOfMeasure ?? '-',
                            f.initialScore ?? '-',
                            f.initialLevelFa,
                            f.residualScore ?? '-',
                            f.residualLevelFa ?? '-',
                            f.riskReductionPercent ?? '-',
                            f.recommendedControls ?? '-',
                          ])
                        )
                      }
                      onExcel={() =>
                        exportTableToExcel(
                          `job-factors-${drillData.job?.jobId}`,
                          'عوامل ریسک شغل',
                          ['دسته', 'عامل', 'مقدار اندازه‌گیری', 'OEL', 'واحد', 'نمره اولیه', 'سطح اولیه', 'نمره باقیمانده', 'سطح باقیمانده', 'کاهش ریسک %', 'کنترل پیشنهادی'],
                          drillData.factors!.map((f) => [
                            f.categoryLabelFa,
                            f.factorName,
                            f.measuredText ?? f.measuredValue ?? '-',
                            f.oel ?? '-',
                            f.unitOfMeasure ?? '-',
                            f.initialScore ?? '-',
                            f.initialLevelFa,
                            f.residualScore ?? '-',
                            f.residualLevelFa ?? '-',
                            f.riskReductionPercent ?? '-',
                            f.recommendedControls ?? '-',
                          ])
                        )
                      }
                    />
                  )}
                </div>

                {!drillData.job.hasAssessment ? (
                  <div className="p-8 text-center rounded-xl border border-dashed border-slate-300 dark:border-slate-700 text-xs text-slate-500 dark:text-slate-400">
                    برای این شغل هنوز کاربرگ COHRA ثبت و ذخیره نشده است (وضعیت: ارزیابی نشده).
                  </div>
                ) : (
                  <>
                    {/* Job Cumulative Matrix */}
                    {drillData.jobCumulativeMatrix && (
                      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                        <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                          <thead>
                            <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                              <th className="py-2 px-3 text-right">ماتریس تجمیعی این شغل</th>
                              <th className="py-2 px-2 text-red-700 dark:text-red-400">خیلی بالا</th>
                              <th className="py-2 px-2 text-amber-700 dark:text-amber-400">متوسط</th>
                              <th className="py-2 px-2 text-emerald-700 dark:text-emerald-400">پایین</th>
                              <th className="py-2 px-2 text-emerald-600 dark:text-emerald-300">ناچیز</th>
                              <th className="py-2 px-2">مجموع</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                            {drillData.jobCumulativeMatrix.map((row) => (
                              <tr
                                key={row.rowKey}
                                className={row.isTotalRow ? 'bg-slate-100/80 dark:bg-slate-800/80 font-black' : ''}
                              >
                                <td className="py-2 px-3 text-right font-bold">{row.label}</td>
                                <td className="py-2 px-2 font-mono">{formatFaNumber(row.veryHigh)} ({toFaDigits(row.veryHighPct)}%)</td>
                                <td className="py-2 px-2 font-mono">{formatFaNumber(row.moderate)} ({toFaDigits(row.moderatePct)}%)</td>
                                <td className="py-2 px-2 font-mono">{formatFaNumber(row.low)} ({toFaDigits(row.lowPct)}%)</td>
                                <td className="py-2 px-2 font-mono">{formatFaNumber(row.negligible)} ({toFaDigits(row.negligiblePct)}%)</td>
                                <td className="py-2 px-2 font-mono font-bold">{formatFaNumber(row.total)}</td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    )}

                    {/* Normalized Factors Table */}
                    <div className="overflow-x-auto">
                      <table className="w-full text-xs text-right border-collapse">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                            <th className="py-2 px-2.5 font-bold">دسته</th>
                            <th className="py-2 px-2.5 font-bold">عامل زیان‌آور</th>
                            <th className="py-2 px-2.5 font-bold">مقدار / OEL</th>
                            <th className="py-2 px-2.5 font-bold">ریسک اولیه</th>
                            <th className="py-2 px-2.5 font-bold">ریسک باقیمانده</th>
                            <th className="py-2 px-2.5 font-bold">کاهش %</th>
                            <th className="py-2 px-2.5 font-bold">کنترل‌های پیشنهادی</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800 tabular-nums">
                          {(drillData.factors || []).map((f) => {
                            const exceedsOel =
                              f.measuredValue !== null &&
                              f.oel !== null &&
                              f.oel > 0 &&
                              f.measuredValue > f.oel;
                            return (
                              <tr key={f.factorResultId} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                                <td className="py-2 px-2.5 font-bold text-slate-600 dark:text-slate-300">
                                  {f.categoryLabelFa}
                                </td>
                                <td className="py-2 px-2.5 font-bold text-slate-900 dark:text-white">
                                  <div>{f.factorName}</div>
                                  {f.hazardGroup && (
                                    <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                      {f.hazardGroup} {f.hazardCode ? `(${f.hazardCode})` : ''}
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5 font-mono">
                                  <span className={exceedsOel ? 'text-red-600 dark:text-red-400 font-black' : ''}>
                                    {toFaDigits(f.measuredText ?? f.measuredValue ?? '—')}
                                  </span>
                                  {f.oel !== null && (
                                    <span className="text-slate-400 dark:text-slate-500">
                                      {' '}/ {toFaDigits(f.oel)} {f.unitOfMeasure || ''}
                                    </span>
                                  )}
                                  {exceedsOel && (
                                    <span className="block text-[10px] font-sans font-bold text-red-600 dark:text-red-400">
                                      فراتر از OEL
                                    </span>
                                  )}
                                </td>
                                <td className="py-2 px-2.5">
                                  <span
                                    className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${getRiskRankCellStyle(
                                      f.initialLevelRank
                                    )}`}
                                  >
                                    {f.initialLevelFa}
                                    {f.initialScore !== null ? ` (${toFaDigits(f.initialScore)})` : ''}
                                  </span>
                                </td>
                                <td className="py-2 px-2.5">
                                  {f.residualLevelFa ? (
                                    <span
                                      className={`inline-block px-2 py-0.5 rounded-md text-[11px] font-bold ${getRiskRankCellStyle(
                                        f.residualLevelRank
                                      )}`}
                                    >
                                      {f.residualLevelFa}
                                      {f.residualScore !== null ? ` (${toFaDigits(f.residualScore)})` : ''}
                                    </span>
                                  ) : (
                                    '—'
                                  )}
                                </td>
                                <td className="py-2 px-2.5 font-mono">
                                  {f.riskReductionPercent !== null ? `${toFaDigits(f.riskReductionPercent)}%` : '—'}
                                </td>
                                <td className="py-2 px-2.5 text-[11px] text-slate-600 dark:text-slate-300 max-w-xs">
                                  {f.recommendedControls || '—'}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>

                    {drillData.jobTrainingCourses && drillData.jobTrainingCourses.length > 0 && (
                      <div className="pt-2 text-xs">
                        <span className="font-bold text-slate-700 dark:text-slate-200">دوره‌های آموزشی موردنیاز: </span>
                        <span className="text-slate-600 dark:text-slate-300">
                          {drillData.jobTrainingCourses.join(' • ')}
                        </span>
                      </div>
                    )}
                  </>
                )}
              </div>
            )}
          </section>
        )}

        {/* LOADING SKELETON */}
        {loading && !errorState && <DashboardSkeleton />}

        {/* MAIN DASHBOARD CONTENT */}
        {!loading && !errorState && overview && (
          <div className="space-y-6">
            {/* =============================================================== */}
            {/* 1. TOP 5 KPI CARDS                                              */}
            {/* =============================================================== */}
            <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-4">
              {/* KPI 1: Assessment Coverage */}
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 font-bold">
                  <span>پوشش ارزیابی مشاغل</span>
                  <CheckCircle2 className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                </div>
                <div className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                  {toFaDigits(overview.kpis.coveragePercent)}٪
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {formatFaNumber(overview.kpis.assessedJobs)} از {formatFaNumber(overview.kpis.totalJobs)} شغل
                  {' • '}
                  <span className="text-slate-600 dark:text-slate-300 font-bold">
                    {formatFaNumber(overview.kpis.unassessedJobs)} ارزیابی نشده
                  </span>
                </div>
              </div>

              {/* KPI 2: Very High Risk Count */}
              <div className="rounded-2xl border border-red-200/80 dark:border-red-900/60 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-red-700 dark:text-red-300 font-bold">
                  <span>تعداد ریسک‌های «خیلی بالا»</span>
                  <Flame className="w-4 h-4 text-red-600 dark:text-red-400" />
                </div>
                <div className="text-2xl font-black font-mono tabular-nums text-red-600 dark:text-red-400">
                  {formatFaNumber(overview.kpis.veryHighRiskCount)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  عوامل نیازمند مداخله مهندسی فوری
                </div>
              </div>

              {/* KPI 3: Risk Reduction % */}
              <div className="rounded-2xl border border-emerald-200/80 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-emerald-700 dark:text-emerald-300 font-bold">
                  <span>کاهش ریسک پس از کنترل</span>
                  <TrendingDown className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                </div>
                <div className="text-2xl font-black font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {toFaDigits(overview.kpis.riskReductionPercent)}٪
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  مقایسه نمره ریسک اولیه با باقیمانده
                </div>
              </div>

              {/* KPI 4: Overdue Corrective Actions */}
              <div className="rounded-2xl border border-amber-200/80 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-amber-800 dark:text-amber-300 font-bold">
                  <span>اقدام‌های اصلاحی تأخیردار</span>
                  <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                </div>
                <div className="text-2xl font-black font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  {formatFaNumber(overview.kpis.overdueActionsCount)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  اقدامات گذشته از موعد مقرر
                </div>
              </div>

              {/* KPI 5: Workers Above OEL */}
              <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/60 bg-white dark:bg-slate-900 p-4 space-y-2">
                <div className="flex items-center justify-between text-xs text-rose-800 dark:text-rose-300 font-bold">
                  <span>نفرات مواجهه بالاتر از OEL</span>
                  <Users className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                </div>
                <div className="text-2xl font-black font-mono tabular-nums text-rose-600 dark:text-rose-400">
                  {formatFaNumber(overview.kpis.workersAboveOelCount)} <span className="text-xs font-sans">نفر</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  در {formatFaNumber(overview.kpis.oelExceedanceFactorsCount)} عامل فراتر از حد مجاز
                </div>
              </div>
            </section>

            {/* SAFE EMPTY NOTICE WHEN NO WORKSHEETS EXIST */}
            {overview.kpis.assessedJobs === 0 && (
              <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      هنوز کاربرگ COHRA تکمیل‌شده‌ای در بازه انتخابی ثبت نشده است
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      همه {formatFaNumber(overview.kpis.totalJobs)} شغل سازمان در وضعیت «ارزیابی نشده» قرار دارند. با ذخیره کاربرگ هر شغل در ماژول «مدیریت مواجهه مشاغل»، نمودارها و ماتریس تجمیعی به‌صورت خودکار به‌روزرسانی می‌شوند.
                    </p>
                  </div>
                </div>
                {onNavigateToTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateToTab('job-exposure-management')}
                    className="px-4 py-2 rounded-xl bg-[#065269] text-white text-xs font-bold cursor-pointer"
                  >
                    ورود به ثبت کاربرگ مشاغل
                  </button>
                )}
              </div>
            )}

            {/* =============================================================== */}
            {/* 2. RISK BY CATEGORY STACKED BAR + CUMULATIVE MATRIX             */}
            {/* =============================================================== */}
            <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Stacked Bar Chart */}
              <div className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">
                    توزیع سطح ریسک به تفکیک دسته‌ی عامل
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    تعداد عوامل ارزیابی‌شده در چهار تراز خیلی بالا تا ناچیز برای پنج دسته خطرات
                  </p>
                </div>

                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={overview.riskByCategory}
                      margin={{ top: 10, right: 12, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                      <XAxis
                        dataKey="labelFa"
                        tick={{ fontSize: 11, fill: isDark ? '#cbd5e1' : '#334155' }}
                      />
                      <YAxis
                        tickFormatter={(v: number) => toFaDigits(v)}
                        tick={{ fontSize: 11, fill: isDark ? '#cbd5e1' : '#334155' }}
                      />
                      <Tooltip content={<CustomRtlChartTooltip />} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar dataKey="veryHigh" stackId="a" name="خیلی بالا" fill={RISK_LEVEL_COLORS.veryHigh} />
                      <Bar dataKey="moderate" stackId="a" name="متوسط" fill={RISK_LEVEL_COLORS.moderate} />
                      <Bar dataKey="low" stackId="a" name="پایین" fill={RISK_LEVEL_COLORS.low} />
                      <Bar dataKey="negligible" stackId="a" name="ناچیز" fill={RISK_LEVEL_COLORS.negligible} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Official COHRA Cumulative Matrix */}
              <div className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white">
                      ماتریس تجمیعی مخاطرات شغلی (منطبق با کاربرگ رسمی COHRA)
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      فراوانی و درصد سطح ریسک اولیه برگرفته از vw_fact_risk
                    </p>
                  </div>
                  <ExportButtons
                    onCsv={() =>
                      exportTableToCsv(
                        'cumulative-risk-matrix',
                        ['نام عامل زیان‌آور', 'خیلی بالا (تعداد)', 'خیلی بالا (%)', 'متوسط (تعداد)', 'متوسط (%)', 'پایین (تعداد)', 'پایین (%)', 'ناچیز (تعداد)', 'ناچیز (%)', 'مجموع'],
                        overview.cumulativeMatrix.map((m) => [
                          m.label,
                          m.veryHigh,
                          `${m.veryHighPct}%`,
                          m.moderate,
                          `${m.moderatePct}%`,
                          m.low,
                          `${m.lowPct}%`,
                          m.negligible,
                          `${m.negligiblePct}%`,
                          m.total,
                        ])
                      )
                    }
                    onExcel={() =>
                      exportTableToExcel(
                        'cumulative-risk-matrix',
                        'ماتریس تجمیعی COHRA',
                        ['نام عامل زیان‌آور', 'خیلی بالا (تعداد)', 'خیلی بالا (%)', 'متوسط (تعداد)', 'متوسط (%)', 'پایین (تعداد)', 'پایین (%)', 'ناچیز (تعداد)', 'ناچیز (%)', 'مجموع'],
                        overview.cumulativeMatrix.map((m) => [
                          m.label,
                          m.veryHigh,
                          `${m.veryHighPct}%`,
                          m.moderate,
                          `${m.moderatePct}%`,
                          m.low,
                          `${m.lowPct}%`,
                          m.negligible,
                          `${m.negligiblePct}%`,
                          m.total,
                        ])
                      )
                    }
                  />
                </div>

                <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                  <table className="w-full text-center text-[11px] border-collapse tabular-nums">
                    <thead>
                      <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold border-b border-slate-200 dark:border-slate-700">
                        <th className="py-2 px-3 text-right" rowSpan={2}>دسته‌بندی خطرات</th>
                        <th className="py-1.5 px-2 bg-red-500 text-white" colSpan={2}>خیلی بالا</th>
                        <th className="py-1.5 px-2 bg-amber-400 text-slate-900" colSpan={2}>متوسط</th>
                        <th className="py-1.5 px-2 bg-emerald-400 text-slate-900" colSpan={2}>پایین</th>
                        <th className="py-1.5 px-2 bg-emerald-200 text-slate-900" colSpan={2}>ناچیز</th>
                        <th className="py-1.5 px-2 bg-slate-200 dark:bg-slate-700" colSpan={2}>مجموع</th>
                      </tr>
                      <tr className="bg-slate-50 dark:bg-slate-800/80 text-[10px] font-bold border-b border-slate-200 dark:border-slate-700">
                        <th className="py-1 px-1.5 text-red-700 dark:text-red-300">تعداد</th>
                        <th className="py-1 px-1.5 text-red-700 dark:text-red-300">درصد</th>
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
              </div>
            </section>

            {/* =============================================================== */}
            {/* 3. INITIAL VS RESIDUAL BY COMPLEX + 4. WEIGHTED RISK RANKING    */}
            {/* =============================================================== */}
            <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Initial vs Residual Risk by Complex */}
              <div className="xl:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white">
                      مقایسه‌ی ریسک اولیه و باقیمانده (قبل و بعد از کنترل) به تفکیک مجتمع
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      برای باز کردن جزئیات واحدها (drill-down) روی نام یا ستون هر مجتمع کلیک کنید
                    </p>
                  </div>
                </div>

                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={overview.complexComparison}
                      margin={{ top: 10, right: 12, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                      <XAxis
                        dataKey="complexName"
                        tick={{ fontSize: 11, fill: isDark ? '#cbd5e1' : '#334155' }}
                      />
                      <YAxis
                        tickFormatter={(v: number) => toFaDigits(v)}
                        tick={{ fontSize: 11, fill: isDark ? '#cbd5e1' : '#334155' }}
                      />
                      <Tooltip content={<CustomRtlChartTooltip />} />
                      <Legend wrapperStyle={{ fontSize: '11px' }} />
                      <Bar
                        dataKey="avgInitialScore"
                        name="میانگین ریسک اولیه"
                        radius={[6, 6, 0, 0]}
                        className="cursor-pointer"
                        onClick={(entry) => {
                          const complexId = (entry as unknown as { complexId?: string })?.complexId;
                          const complexName = (entry as unknown as { complexName?: string })?.complexName;
                          const themeColor = (entry as unknown as { themeColor?: ComplexThemeColor })?.themeColor;
                          if (complexId) {
                            void openDrilldown('complex', {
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
                        className="cursor-pointer"
                        onClick={(entry) => {
                          const complexId = (entry as unknown as { complexId?: string })?.complexId;
                          const complexName = (entry as unknown as { complexName?: string })?.complexName;
                          const themeColor = (entry as unknown as { themeColor?: ComplexThemeColor })?.themeColor;
                          if (complexId) {
                            void openDrilldown('complex', {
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

                {/* Clickable Complex Quick Chips using exact Complex themeColor */}
                <div className="flex flex-wrap gap-2 pt-1">
                  {overview.complexComparison.map((c) => {
                    const theme = getComplexTheme(c.themeColor);
                    return (
                      <button
                        key={c.complexId}
                        type="button"
                        onClick={() =>
                          openDrilldown('complex', {
                            complexId: c.complexId,
                            complexName: c.complexName,
                            complexTheme: c.themeColor,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-[11px] font-bold cursor-pointer transition"
                      >
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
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

              {/* 4. Ranking of Units & Complexes by Worker-Weighted Risk Index */}
              <div className="xl:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white">
                      رتبه‌بندی بر اساس شاخص ریسک وزندار با تعداد نفرات
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      کلیک روی هر ردیف جزئیات سطح پایین‌تر را باز می‌کند
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <div className="inline-flex rounded-xl border border-slate-200 dark:border-slate-700 p-0.5 bg-slate-100 dark:bg-slate-800 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => setRankingTab('units')}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                          rankingTab === 'units'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        واحدها
                      </button>
                      <button
                        type="button"
                        onClick={() => setRankingTab('complexes')}
                        className={`px-2.5 py-1 rounded-lg cursor-pointer transition ${
                          rankingTab === 'complexes'
                            ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        مجتمع‌ها
                      </button>
                    </div>

                    <ExportButtons
                      onCsv={() => {
                        if (rankingTab === 'complexes') {
                          exportTableToCsv(
                            'complex-weighted-ranking',
                            ['رتبه', 'مجتمع', 'شاخص وزندار', 'بار ریسک نفرات', 'تعداد نفرات', 'ارزیابی‌شده / کل', 'خیلی بالا'],
                            overview.complexRanking.map((c, idx) => [
                              idx + 1,
                              c.complexName,
                              c.weightedRiskIndex,
                              c.workerWeightedLoad,
                              c.workerCount,
                              `${c.assessedJobs}/${c.totalJobs}`,
                              c.veryHighCount,
                            ])
                          );
                        } else {
                          exportTableToCsv(
                            'unit-weighted-ranking',
                            ['رتبه', 'واحد', 'مجتمع', 'شاخص وزندار', 'بار ریسک نفرات', 'تعداد نفرات', 'ارزیابی‌شده / کل', 'خیلی بالا'],
                            overview.unitRanking.map((u, idx) => [
                              idx + 1,
                              u.unitName,
                              u.complexName,
                              u.weightedRiskIndex,
                              u.workerWeightedLoad,
                              u.workerCount,
                              `${u.assessedJobs}/${u.totalJobs}`,
                              u.veryHighCount,
                            ])
                          );
                        }
                      }}
                      onExcel={() => {
                        if (rankingTab === 'complexes') {
                          exportTableToExcel(
                            'complex-weighted-ranking',
                            'رتبه‌بندی مجتمع‌ها',
                            ['رتبه', 'مجتمع', 'شاخص وزندار', 'بار ریسک نفرات', 'تعداد نفرات', 'ارزیابی‌شده / کل', 'خیلی بالا'],
                            overview.complexRanking.map((c, idx) => [
                              idx + 1,
                              c.complexName,
                              c.weightedRiskIndex,
                              c.workerWeightedLoad,
                              c.workerCount,
                              `${c.assessedJobs}/${c.totalJobs}`,
                              c.veryHighCount,
                            ])
                          );
                        } else {
                          exportTableToExcel(
                            'unit-weighted-ranking',
                            'رتبه‌بندی واحدها',
                            ['رتبه', 'واحد', 'مجتمع', 'شاخص وزندار', 'بار ریسک نفرات', 'تعداد نفرات', 'ارزیابی‌شده / کل', 'خیلی بالا'],
                            overview.unitRanking.map((u, idx) => [
                              idx + 1,
                              u.unitName,
                              u.complexName,
                              u.weightedRiskIndex,
                              u.workerWeightedLoad,
                              u.workerCount,
                              `${u.assessedJobs}/${u.totalJobs}`,
                              u.veryHighCount,
                            ])
                          );
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="overflow-x-auto max-h-80 overflow-y-auto">
                  {rankingTab === 'complexes' ? (
                    <table className="w-full text-xs text-right border-collapse tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-2">#</th>
                          <th className="py-2 px-2">مجتمع</th>
                          <th className="py-2 px-2">پوشش</th>
                          <th className="py-2 px-2">نفرات</th>
                          <th className="py-2 px-2">خیلی بالا</th>
                          <th className="py-2 px-2">شاخص وزندار</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overview.complexRanking.map((c, idx) => (
                          <tr
                            key={c.complexId}
                            onClick={() =>
                              openDrilldown('complex', {
                                complexId: c.complexId,
                                complexName: c.complexName,
                                complexTheme: c.themeColor,
                              })
                            }
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
                          >
                            <td className="py-2.5 px-2 font-mono text-slate-400">{toFaDigits(idx + 1)}</td>
                            <td className="py-2.5 px-2 font-black">
                              <div className="flex items-center gap-2">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: getComplexTheme(c.themeColor).hex }}
                                />
                                <span>{c.complexName}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 font-mono">
                              {c.assessedJobs > 0
                                ? `${formatFaNumber(c.assessedJobs)}/${formatFaNumber(c.totalJobs)}`
                                : 'ارزیابی نشده'}
                            </td>
                            <td className="py-2.5 px-2 font-mono">{formatFaNumber(c.workerCount)}</td>
                            <td className="py-2.5 px-2 font-mono font-bold text-red-600 dark:text-red-400">
                              {formatFaNumber(c.veryHighCount)}
                            </td>
                            <td className="py-2.5 px-2 font-mono font-black">
                              {formatFaNumber(c.weightedRiskIndex, 2)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  ) : (
                    <table className="w-full text-xs text-right border-collapse tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-2">#</th>
                          <th className="py-2 px-2">واحد / مجتمع</th>
                          <th className="py-2 px-2">وضعیت</th>
                          <th className="py-2 px-2">نفرات</th>
                          <th className="py-2 px-2">خیلی بالا</th>
                          <th className="py-2 px-2">شاخص وزندار</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overview.unitRanking.map((u, idx) => (
                          <tr
                            key={u.unitId}
                            onClick={() =>
                              openDrilldown('unit', {
                                complexId: u.complexId,
                                complexName: u.complexName,
                                complexTheme: u.themeColor,
                                unitId: u.unitId,
                                unitName: u.unitName,
                              })
                            }
                            className="hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer transition"
                          >
                            <td className="py-2.5 px-2 font-mono text-slate-400">{toFaDigits(idx + 1)}</td>
                            <td className="py-2.5 px-2">
                              <div className="flex items-center gap-2 font-black text-slate-900 dark:text-white">
                                <span
                                  className="w-2.5 h-2.5 rounded-full shrink-0"
                                  style={{ backgroundColor: getComplexTheme(u.themeColor).hex }}
                                />
                                <span>{u.unitName}</span>
                              </div>
                              <div className="text-[10px] text-slate-500 dark:text-slate-400 pr-4">
                                {u.complexName}
                              </div>
                            </td>
                            <td className="py-2.5 px-2 font-mono">
                              {u.hasAssessments
                                ? `${formatFaNumber(u.assessedJobs)}/${formatFaNumber(u.totalJobs)}`
                                : 'ارزیابی نشده'}
                            </td>
                            <td className="py-2.5 px-2 font-mono">{formatFaNumber(u.workerCount)}</td>
                            <td className="py-2.5 px-2 font-mono font-bold text-red-600 dark:text-red-400">
                              {formatFaNumber(u.veryHighCount)}
                            </td>
                            <td className="py-2.5 px-2 font-mono font-black">
                              {u.hasAssessments ? formatFaNumber(u.weightedRiskIndex, 2) : '—'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </div>
              </div>
            </section>

            {/* =============================================================== */}
            {/* 5. TOP 10 HIGHEST-RISK JOBS + 6. CORRECTIVE ACTIONS BY ASSIGNEE */}
            {/* =============================================================== */}
            <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* Top 10 Highest-Risk Jobs */}
              <div className="xl:col-span-7 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white">
                      ۱۰ شغل پرریسک و دسته‌ی غالب ریسک
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      کلیک روی هر شغل جزئیات کامل عوامل زیان‌آور و اندازه‌گیری‌ها را نمایش می‌دهد
                    </p>
                  </div>
                  <ExportButtons
                    disabled={overview.topHighRiskJobs.length === 0}
                    onCsv={() =>
                      exportTableToCsv(
                        'top-10-high-risk-jobs',
                        ['رتبه', 'شغل', 'مجتمع', 'واحد', 'نفرات', 'SEG', 'دسته غالب ریسک', 'خیلی بالا', 'میانگین اولیه', 'میانگین باقیمانده', 'تاریخ ارزیابی'],
                        overview.topHighRiskJobs.map((j, idx) => [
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
                        ])
                      )
                    }
                    onExcel={() =>
                      exportTableToExcel(
                        'top-10-high-risk-jobs',
                        '۱۰ شغل پرریسک',
                        ['رتبه', 'شغل', 'مجتمع', 'واحد', 'نفرات', 'SEG', 'دسته غالب ریسک', 'خیلی بالا', 'میانگین اولیه', 'میانگین باقیمانده', 'تاریخ ارزیابی'],
                        overview.topHighRiskJobs.map((j, idx) => [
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
                        ])
                      )
                    }
                  />
                </div>

                {overview.topHighRiskJobs.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    داده‌ای برای مشاغل ارزیابی‌شده در این فیلتر وجود ندارد (ارزیابی نشده).
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-right border-collapse tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-2">#</th>
                          <th className="py-2 px-2">شغل / واحد</th>
                          <th className="py-2 px-2">نفرات</th>
                          <th className="py-2 px-2">دسته غالب</th>
                          <th className="py-2 px-2">خیلی بالا</th>
                          <th className="py-2 px-2">اولیه ← باقیمانده</th>
                          <th className="py-2 px-2">تاریخ</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overview.topHighRiskJobs.map((j, idx) => (
                          <tr
                            key={j.jobId}
                            onClick={() =>
                              openDrilldown('job', {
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
                            <td className="py-2.5 px-2 font-mono text-slate-400">{toFaDigits(idx + 1)}</td>
                            <td className="py-2.5 px-2">
                              <div className="font-black text-slate-900 dark:text-white">{j.jobTitle}</div>
                              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: getComplexTheme(j.themeColor).hex }}
                                />
                                <span>{j.complexName} — {j.unitName}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 font-mono">{formatFaNumber(j.workerCount)}</td>
                            <td className="py-2.5 px-2 font-bold text-slate-700 dark:text-slate-200">
                              {j.dominantCategoryLabel}
                            </td>
                            <td className="py-2.5 px-2 font-mono font-bold text-red-600 dark:text-red-400">
                              {formatFaNumber(j.veryHighCount)}
                            </td>
                            <td className="py-2.5 px-2 font-mono">
                              {formatFaNumber(j.avgInitialScore, 2)} ← {formatFaNumber(j.avgResidualScore, 2)}
                            </td>
                            <td className="py-2.5 px-2 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                              {toFaDigits(j.assessmentDateJalali)}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>

              {/* Corrective Actions by Responsible Party */}
              <div className="xl:col-span-5 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Wrench className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                      <span>وضعیت اقدام‌های اصلاحی به تفکیک مسئول</span>
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      باز، در حال انجام، انجام‌شده و تأخیردار از vw_fact_actions
                    </p>
                  </div>
                  <ExportButtons
                    disabled={overview.actionsByResponsible.length === 0}
                    onCsv={() =>
                      exportTableToCsv(
                        'corrective-actions-by-responsible',
                        ['مسئول اجرا', 'باز', 'در حال انجام', 'انجام‌شده', 'تأخیردار', 'مجموع'],
                        overview.actionsByResponsible.map((a) => [
                          a.responsibleParty,
                          a.open,
                          a.inProgress,
                          a.done,
                          a.overdue,
                          a.total,
                        ])
                      )
                    }
                    onExcel={() =>
                      exportTableToExcel(
                        'corrective-actions-by-responsible',
                        'وضعیت اقدامات اصلاحی',
                        ['مسئول اجرا', 'باز', 'در حال انجام', 'انجام‌شده', 'تأخیردار', 'مجموع'],
                        overview.actionsByResponsible.map((a) => [
                          a.responsibleParty,
                          a.open,
                          a.inProgress,
                          a.done,
                          a.overdue,
                          a.total,
                        ])
                      )
                    }
                  />
                </div>

                {overview.actionsByResponsible.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    اقدام اصلاحی مرتبطی در این محدوده ثبت نشده است.
                  </div>
                ) : (
                  <>
                    <div className="h-52 w-full" dir="ltr">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={overview.actionsByResponsible}
                          margin={{ top: 8, right: 8, left: 0, bottom: 4 }}
                        >
                          <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                          <XAxis
                            dataKey="responsibleParty"
                            tick={{ fontSize: 10, fill: isDark ? '#cbd5e1' : '#334155' }}
                          />
                          <YAxis
                            tickFormatter={(v: number) => toFaDigits(v)}
                            tick={{ fontSize: 10, fill: isDark ? '#cbd5e1' : '#334155' }}
                          />
                          <Tooltip content={<CustomRtlChartTooltip />} />
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                          <Bar dataKey="open" stackId="s" name="باز" fill={ACTION_STATUS_COLORS.open} />
                          <Bar dataKey="inProgress" stackId="s" name="در حال انجام" fill={ACTION_STATUS_COLORS.inProgress} />
                          <Bar dataKey="done" stackId="s" name="انجام‌شده" fill={ACTION_STATUS_COLORS.done} />
                          <Bar dataKey="overdue" stackId="s" name="تأخیردار" fill={ACTION_STATUS_COLORS.overdue} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>

                    <div className="overflow-x-auto max-h-44 overflow-y-auto">
                      <table className="w-full text-[11px] text-right border-collapse tabular-nums">
                        <thead>
                          <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                            <th className="py-1.5 px-2">مسئول</th>
                            <th className="py-1.5 px-1.5">باز</th>
                            <th className="py-1.5 px-1.5">جاری</th>
                            <th className="py-1.5 px-1.5">تکمیل</th>
                            <th className="py-1.5 px-1.5">تأخیردار</th>
                            <th className="py-1.5 px-1.5">جمع</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                          {overview.actionsByResponsible.map((a) => (
                            <tr key={a.responsibleParty}>
                              <td className="py-1.5 px-2 font-bold text-slate-900 dark:text-white">{a.responsibleParty}</td>
                              <td className="py-1.5 px-1.5 font-mono">{formatFaNumber(a.open)}</td>
                              <td className="py-1.5 px-1.5 font-mono text-sky-600 dark:text-sky-400">{formatFaNumber(a.inProgress)}</td>
                              <td className="py-1.5 px-1.5 font-mono text-emerald-600 dark:text-emerald-400">{formatFaNumber(a.done)}</td>
                              <td className="py-1.5 px-1.5 font-mono font-bold text-red-600 dark:text-red-400">{formatFaNumber(a.overdue)}</td>
                              <td className="py-1.5 px-1.5 font-mono font-black">{formatFaNumber(a.total)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </>
                )}
              </div>
            </section>

            {/* =============================================================== */}
            {/* 7. 7-DIMENSION JOB STRESS HEATMAP PER UNIT                      */}
            {/* =============================================================== */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Activity className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    <span>نقشه‌ی حرارتی هفت بُعد استرس شغلی (HSE) در واحدها</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    مقایسه میانگین رتبه‌ی ریسک ابعاد تقاضا، کنترل، نقش، ارتباطات، حمایت مسئولین، حمایت همکاران و تغییرات
                  </p>
                </div>
                <ExportButtons
                  disabled={overview.stressHeatmap.units.length === 0}
                  onCsv={() =>
                    exportTableToCsv(
                      'job-stress-7-dimensions-heatmap',
                      [
                        'واحد',
                        'مجتمع',
                        ...overview.stressHeatmap.dimensions.map((d) => d.shortLabelFa),
                      ],
                      overview.stressHeatmap.units.map((u) => [
                        u.unitName,
                        u.complexName,
                        ...overview.stressHeatmap.dimensions.map((d) => {
                          const cell = u.cells[d.key];
                          return cell && cell.avgRank !== null
                            ? `${cell.levelFa} (${cell.avgRank})`
                            : 'ارزیابی نشده';
                        }),
                      ])
                    )
                  }
                  onExcel={() =>
                    exportTableToExcel(
                      'job-stress-7-dimensions-heatmap',
                      'نقشه حرارتی استرس شغلی',
                      [
                        'واحد',
                        'مجتمع',
                        ...overview.stressHeatmap.dimensions.map((d) => d.shortLabelFa),
                      ],
                      overview.stressHeatmap.units.map((u) => [
                        u.unitName,
                        u.complexName,
                        ...overview.stressHeatmap.dimensions.map((d) => {
                          const cell = u.cells[d.key];
                          return cell && cell.avgRank !== null
                            ? `${cell.levelFa} (${cell.avgRank})`
                            : 'ارزیابی نشده';
                        }),
                      ])
                    )
                  }
                />
              </div>

              {overview.stressHeatmap.units.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  هنوز ارزیابی استرس شغلی (۷ بُعد HSE) برای واحدها ثبت نشده است.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
                        <th className="py-2 px-3 text-right font-bold">واحد / مجتمع</th>
                        {overview.stressHeatmap.dimensions.map((dim) => (
                          <th key={dim.key} className="py-2 px-2 font-bold min-w-[92px]">
                            {dim.shortLabelFa}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {overview.stressHeatmap.units.map((u) => (
                        <tr
                          key={u.unitId}
                          onClick={() =>
                            openDrilldown('unit', {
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
                                className="w-2 h-2 rounded-full shrink-0"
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
              )}
            </section>

            {/* =============================================================== */}
            {/* 8. RISK TIME TREND ACROSS RISK_ASSESSMENTS.VERSION              */}
            {/* =============================================================== */}
            <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                    <span>روند زمانی و نسخه‌ای ریسک (بر اساس تاریخچه نسخه‌های ارزیابی)</span>
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    تغییرات میانگین ریسک اولیه و باقیمانده در نسخه‌های پیاپی ارزیابی برای شغل یا واحد انتخابی
                  </p>
                </div>

                <div className="w-full sm:w-80">
                  <select
                    value={selectedTrendJobId}
                    onChange={(e) => void handleTrendJobChange(e.target.value)}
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
                <div className="h-64 rounded-xl bg-slate-100 dark:bg-slate-800 animate-pulse" />
              ) : !trend || trend.points.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                  هنوز نسخه‌ای در تاریخچه ارزیابی‌های این محدوده ثبت نشده است.
                </div>
              ) : (
                <div className="h-72 w-full" dir="ltr">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart
                      data={trend.points.map((pt) => ({
                        ...pt,
                        axisLabel: `${pt.label} (${pt.assessmentDateJalali})`,
                      }))}
                      margin={{ top: 10, right: 16, left: 0, bottom: 8 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.25} />
                      <XAxis
                        dataKey="axisLabel"
                        tick={{ fontSize: 10, fill: isDark ? '#cbd5e1' : '#334155' }}
                      />
                      <YAxis
                        tickFormatter={(v: number) => toFaDigits(v)}
                        tick={{ fontSize: 11, fill: isDark ? '#cbd5e1' : '#334155' }}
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
                      />
                      <Line
                        type="monotone"
                        dataKey="avgResidualScore"
                        name="میانگین ریسک باقیمانده"
                        stroke="#10b981"
                        strokeWidth={2.5}
                        dot={{ r: 4 }}
                      />
                      <Line
                        type="monotone"
                        dataKey="veryHighCount"
                        name="تعداد عوامل خیلی بالا"
                        stroke="#f59e0b"
                        strokeWidth={2}
                        strokeDasharray="4 4"
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* =============================================================== */}
            {/* 9. TRAINING COURSES BY COMPLEX + 10. >12 MONTH OVERDUE REVIEWS  */}
            {/* =============================================================== */}
            <section className="grid grid-cols-1 xl:grid-cols-12 gap-5">
              {/* 9. Training Courses per Complex */}
              <div className="xl:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                      <BookOpen className="w-4 h-4 text-teal-600 dark:text-teal-400" />
                      <span>پرتکرارترین دوره‌های آموزشی موردنیاز در هر مجتمع</span>
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      استخراج‌شده از نیازهای آموزشی ثبت‌شده در آخرین نسخه ارزیابی مشاغل
                    </p>
                  </div>
                  <ExportButtons
                    disabled={overview.trainingCoursesByComplex.topOverall.length === 0}
                    onCsv={() =>
                      exportTableToCsv(
                        'training-courses-by-complex',
                        ['مجتمع', 'عنوان دوره آموزشی', 'تعداد مشاغل نیازمند', 'پوشش نفرات'],
                        overview.trainingCoursesByComplex.perComplex.flatMap((comp) =>
                          comp.courses.map((c) => [
                            comp.complexName,
                            c.courseName,
                            c.jobCount,
                            c.workerReach,
                          ])
                        )
                      )
                    }
                    onExcel={() =>
                      exportTableToExcel(
                        'training-courses-by-complex',
                        'دوره‌های آموزشی مجتمع‌ها',
                        ['مجتمع', 'عنوان دوره آموزشی', 'تعداد مشاغل نیازمند', 'پوشش نفرات'],
                        overview.trainingCoursesByComplex.perComplex.flatMap((comp) =>
                          comp.courses.map((c) => [
                            comp.complexName,
                            c.courseName,
                            c.jobCount,
                            c.workerReach,
                          ])
                        )
                      )
                    }
                  />
                </div>

                {overview.trainingCoursesByComplex.perComplex.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    هنوز دوره آموزشی در کاربرگ‌های ذخیره‌شده ثبت نشده است.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
                                className="w-2.5 h-2.5 rounded-full shrink-0"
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
                )}
              </div>

              {/* 10. Overdue-for-Review Worksheets (>12 Months) */}
              <div className="xl:col-span-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Calendar className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>فهرست کاربرگ‌های نیازمند بازنگری (بیش از ۱۲ ماه گذشته)</span>
                    </h2>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                      کاربرگ‌هایی که تاریخ آخرین ارزیابی آن‌ها بیش از یک سال گذشته است
                    </p>
                  </div>
                  <ExportButtons
                    disabled={overview.overdueReviews.length === 0}
                    onCsv={() =>
                      exportTableToCsv(
                        'overdue-review-worksheets-12m',
                        ['شغل', 'مجتمع', 'واحد', 'تعداد نفرات', 'نسخه', 'وضعیت', 'تاریخ آخرین ارزیابی (شمسی)', 'گذشت (ماه)'],
                        overview.overdueReviews.map((r) => [
                          r.jobTitle,
                          r.complexName,
                          r.unitName,
                          r.workerCount,
                          r.assessmentVersion,
                          getAssessmentStatusFa(r.assessmentStatus),
                          r.lastAssessmentDateJalali,
                          r.monthsSinceAssessment,
                        ])
                      )
                    }
                    onExcel={() =>
                      exportTableToExcel(
                        'overdue-review-worksheets-12m',
                        'نیازمند بازنگری ۱۲ ماهه',
                        ['شغل', 'مجتمع', 'واحد', 'تعداد نفرات', 'نسخه', 'وضعیت', 'تاریخ آخرین ارزیابی (شمسی)', 'گذشت (ماه)'],
                        overview.overdueReviews.map((r) => [
                          r.jobTitle,
                          r.complexName,
                          r.unitName,
                          r.workerCount,
                          r.assessmentVersion,
                          getAssessmentStatusFa(r.assessmentStatus),
                          r.lastAssessmentDateJalali,
                          r.monthsSinceAssessment,
                        ])
                      )
                    }
                  />
                </div>

                {overview.overdueReviews.length === 0 ? (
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
                ) : (
                  <div className="overflow-x-auto max-h-80 overflow-y-auto">
                    <table className="w-full text-xs text-right border-collapse tabular-nums">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                          <th className="py-2 px-2">شغل / واحد</th>
                          <th className="py-2 px-2">نسخه</th>
                          <th className="py-2 px-2">آخرین ارزیابی</th>
                          <th className="py-2 px-2">گذشت زمان</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {overview.overdueReviews.map((r) => (
                          <tr
                            key={r.jobId}
                            onClick={() =>
                              openDrilldown('job', {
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
                            <td className="py-2.5 px-2">
                              <div className="font-black text-slate-900 dark:text-white">{r.jobTitle}</div>
                              <div className="flex items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                <span
                                  className="w-2 h-2 rounded-full shrink-0"
                                  style={{ backgroundColor: getComplexTheme(r.themeColor).hex }}
                                />
                                <span>{r.complexName} — {r.unitName}</span>
                              </div>
                            </td>
                            <td className="py-2.5 px-2 font-mono">
                              نسخه {toFaDigits(r.assessmentVersion)} ({getAssessmentStatusFa(r.assessmentStatus)})
                            </td>
                            <td className="py-2.5 px-2 font-mono text-slate-600 dark:text-slate-300">
                              {toFaDigits(r.lastAssessmentDateJalali)}
                            </td>
                            <td className="py-2.5 px-2 font-mono font-black text-amber-700 dark:text-amber-400">
                              {formatFaNumber(r.monthsSinceAssessment, 1)} ماه
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </section>
          </div>
        )}
      </div>
    </div>
  );
};
