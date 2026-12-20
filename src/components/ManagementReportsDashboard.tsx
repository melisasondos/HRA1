import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  Filter,
  Image as ImageIcon,
  Layers,
  Lock,
  Moon,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  Wrench,
} from 'lucide-react';
import type {
  ActiveTab,
  AuthUser,
  ComplexThemeColor,
  FiveHazardCategory,
  OrgSummaryComplexReportDto,
  ReportsDeepLink,
} from '../types';
import { fetchOrgSummaryComplex } from '../services/homeSummaryService';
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
import {
  buildReportTableDataset,
  DEFAULT_REPORT_ID,
  deriveGroup1Metrics,
  filterReportCatalog,
  isValidReportId,
  REPORT_CATALOG,
  REPORT_GROUPS,
  resolveInitialReportId,
  type ReportGroupId,
  type ReportId,
} from '../utils/managementReportTransform';
import { copyTableDataToClipboard, exportReportToPng } from '../utils/reportExportUtils';
import {
  CollapsibleDataTable,
  getAssessmentStatusFa,
  getRiskRankCellStyle,
} from './reports/SharedChartPrimitives';

const OfficialExcelChartsPanel = React.lazy(() => import('./reports/OfficialExcelChartsPanel'));
const OverviewChartsPanel = React.lazy(() => import('./reports/OverviewChartsPanel'));
const RiskAnalysisChartsPanel = React.lazy(() => import('./reports/RiskAnalysisChartsPanel'));
const ActionsMonitoringTrainingPanel = React.lazy(
  () => import('./reports/ActionsMonitoringTrainingPanel')
);
const FullPrintReportView = React.lazy(() => import('./reports/FullPrintReportView'));

interface ManagementReportsDashboardProps {
  currentUser?: AuthUser | null;
  onNavigateToTab?: (tab: ActiveTab) => void;
  deepLink?: ReportsDeepLink | null;
}

const STORAGE_REPORT_KEY = 'petrohra_active_report_id';

const CATEGORY_OPTIONS: ReadonlyArray<{ value: FiveHazardCategory; label: string }> = [
  { value: 'physical', label: 'عوامل فیزیکی' },
  { value: 'chemical', label: 'مواد شیمیایی (CB)' },
  { value: 'ergonomic', label: 'عوامل ارگونومی' },
  { value: 'biological', label: 'عوامل بیولوژیکی' },
  { value: 'psychosocial', label: 'استرس شغلی و روانی' },
];

const RISK_RANK_OPTIONS: ReadonlyArray<{ value: '5' | '4' | '3' | '2' | '1'; label: string }> = [
  { value: '5', label: '۵ — خیلی بالا' },
  { value: '4', label: '۴ — بالا' },
  { value: '3', label: '۳ — متوسط' },
  { value: '2', label: '۲ — پایین' },
  { value: '1', label: '۱ — ناچیز' },
];

function readStoredReportId(): string | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage.getItem(STORAGE_REPORT_KEY) : null;
  } catch {
    return null;
  }
}

function writeStoredReportId(reportId: ReportId): void {
  try {
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(STORAGE_REPORT_KEY, reportId);
    }
  } catch {
    // ignore storage failures (private mode / quota)
  }
}

function SmallExportButtons({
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 animate-pulse">
      <div className="lg:col-span-3 h-[420px] rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700" />
      <div className="lg:col-span-9 space-y-4">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="h-24 rounded-2xl bg-slate-200/80 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700"
            />
          ))}
        </div>
        <div className="h-[460px] rounded-2xl bg-slate-200/70 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700" />
      </div>
    </div>
  );
}

function ChartSuspenseFallback() {
  return (
    <div className="h-[340px] w-full rounded-xl bg-slate-100 dark:bg-slate-800/70 animate-pulse flex items-center justify-center text-xs font-bold text-slate-500 dark:text-slate-400">
      در حال بارگذاری نمودار...
    </div>
  );
}

export const ManagementReportsDashboard: React.FC<ManagementReportsDashboardProps> = ({
  currentUser,
  onNavigateToTab,
  deepLink,
}) => {
  const [isDark, setIsDark] = useState(false);
  const [filters, setFilters] = useState<AnalyticsFilterState>({});
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false);

  const [overview, setOverview] = useState<AnalyticsOverviewDto | null>(null);
  const [orgSummary, setOrgSummary] = useState<OrgSummaryComplexReportDto | null>(null);
  const [trend, setTrend] = useState<AnalyticsTrendDto | null>(null);
  const [selectedTrendJobId, setSelectedTrendJobId] = useState<string>('');
  const [rankingTab, setRankingTab] = useState<'units' | 'complexes'>('units');

  // Navigation & menu state
  const [activeReportId, setActiveReportId] = useState<ReportId>(() => {
    const hash = typeof window !== 'undefined' ? window.location.hash : '';
    return resolveInitialReportId(hash, readStoredReportId());
  });
  const [menuSearch, setMenuSearch] = useState('');
  const [expandedGroups, setExpandedGroups] = useState<Record<ReportGroupId, boolean>>({
    official: true,
    overview: true,
    analysis: true,
    actions: true,
    monitoring: true,
    'training-review': true,
  });

  // Table open/closed preference per report + feedback states
  const [tableOpenByReport, setTableOpenByReport] = useState<Partial<Record<ReportId, boolean>>>({});
  const [copiedFeedback, setCopiedFeedback] = useState(false);
  const [pngBusy, setPngBusy] = useState(false);
  const [singlePrintActive, setSinglePrintActive] = useState(false);
  const [fullPrintOpen, setFullPrintOpen] = useState(false);

  const chartContainerRef = useRef<HTMLDivElement | null>(null);
  const menuItemRefs = useRef<Array<HTMLButtonElement | null>>([]);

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

  const selectReport = useCallback((nextId: ReportId) => {
    setActiveReportId(nextId);
    writeStoredReportId(nextId);
    if (typeof window !== 'undefined') {
      const targetHash = `#${nextId}`;
      if (window.location.hash !== targetHash) {
        try {
          window.history.replaceState(null, '', targetHash);
        } catch {
          window.location.hash = targetHash;
        }
      }
    }
    const targetItem = REPORT_CATALOG.find((item) => item.id === nextId);
    if (targetItem) {
      setExpandedGroups((prev) =>
        prev[targetItem.groupId] ? prev : { ...prev, [targetItem.groupId]: true }
      );
    }
  }, []);

  useEffect(() => {
    if (!deepLink) return;
    if (deepLink.openFullPrint) {
      setFullPrintOpen(true);
      return;
    }
    setFullPrintOpen(false);
    if (deepLink.reportId && isValidReportId(deepLink.reportId)) {
      selectReport(deepLink.reportId);
    }
  }, [deepLink?.nonce, selectReport]);

  // Sync URL hash changes (e.g. direct hash edit or pasted link)
  useEffect(() => {
    const onHashChange = () => {
      const cleaned = window.location.hash.replace(/^#/, '').trim();
      if (isValidReportId(cleaned)) {
        setActiveReportId(cleaned);
        writeStoredReportId(cleaned);
      }
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  // Ensure initial hash reflects active report ID
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const expected = `#${activeReportId}`;
      if (window.location.hash !== expected) {
        try {
          window.history.replaceState(null, '', expected);
        } catch {
          // ignore
        }
      }
    }
  }, [activeReportId]);

  useEffect(() => {
    const onAfterPrint = () => {
      setSinglePrintActive(false);
    };
    window.addEventListener('afterprint', onAfterPrint);
    return () => window.removeEventListener('afterprint', onAfterPrint);
  }, []);

  const loadAll = useCallback(async (activeFilters: AnalyticsFilterState, trendJob: string) => {
    setLoading(true);
    setErrorState(null);
    try {
      const [overviewRes, trendRes, orgSummaryRes] = await Promise.all([
        fetchAnalyticsOverview(activeFilters),
        fetchAnalyticsTrend(activeFilters, trendJob || undefined),
        fetchOrgSummaryComplex({ complexId: activeFilters.complexId || null }).catch(() => null),
      ]);
      setOverview(overviewRes);
      setTrend(trendRes);
      if (orgSummaryRes) setOrgSummary(orgSummaryRes);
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

  const activeReportIndex = useMemo(() => {
    const idx = REPORT_CATALOG.findIndex((r) => r.id === activeReportId);
    return idx >= 0 ? idx : 0;
  }, [activeReportId]);

  const activeReport = REPORT_CATALOG[activeReportIndex] || REPORT_CATALOG[0];
  const prevReport = activeReportIndex > 0 ? REPORT_CATALOG[activeReportIndex - 1] : null;
  const nextReport =
    activeReportIndex < REPORT_CATALOG.length - 1 ? REPORT_CATALOG[activeReportIndex + 1] : null;

  const filteredCatalog = useMemo(() => filterReportCatalog(menuSearch), [menuSearch]);

  const groupedVisibleCatalog = useMemo(() => {
    return REPORT_GROUPS.map((grp) => ({
      ...grp,
      items: filteredCatalog.filter((item) => item.groupId === grp.id),
    })).filter((grp) => grp.items.length > 0);
  }, [filteredCatalog]);

  // Flat list of visible sidebar items for keyboard ArrowUp/ArrowDown navigation
  const visibleFlatItems = useMemo(() => {
    const isSearching = menuSearch.trim().length > 0;
    return groupedVisibleCatalog.flatMap((grp) =>
      isSearching || expandedGroups[grp.id] ? grp.items : []
    );
  }, [groupedVisibleCatalog, expandedGroups, menuSearch]);

  const g1Metrics = useMemo(() => (overview ? deriveGroup1Metrics(overview) : null), [overview]);

  const activeDataset = useMemo(() => {
    if (activeReport.groupId === 'official') {
      if (!orgSummary) return null;
      const rows = filters.complexId
        ? orgSummary.rows.filter((r) => r.matchedComplexId === filters.complexId)
        : orgSummary.rows;
      const effectiveRows = rows.length > 0 ? rows : orgSummary.rows;
      if (activeReport.id === 'official-stacked-percent') {
        return {
          fileBaseName: 'official-risk-stacked-percent',
          sheetName: 'درصد رسمی مجتمع‌ها',
          headers: ['مجتمع', 'قابل قبول (٪)', 'کم‌اهمیت (٪)', 'اهمیت متوسط (٪)', 'کل ریسک‌ها'],
          rows: effectiveRows.map((r) => [
            r.complex,
            r.acceptablePct,
            r.lowPct,
            r.mediumPct,
            r.risksTotal,
          ]),
        };
      }
      if (activeReport.id === 'official-complex-comparison') {
        return {
          fileBaseName: 'official-complex-comparison',
          sheetName: 'مقایسه رسمی مجتمع‌ها',
          headers: ['مجتمع', 'تعداد مشاغل ثبت‌شده', 'کل ریسک‌های رسمی', 'قابل قبول', 'کم‌اهمیت', 'اهمیت متوسط'],
          rows: effectiveRows.map((r) => [
            r.complex,
            r.jobsUpdated,
            r.risksTotal,
            r.acceptable,
            r.low,
            r.medium,
          ]),
        };
      }
      return {
        fileBaseName: 'official-risk-distribution',
        sheetName: 'توزیع رسمی مجتمع‌ها',
        headers: ['مجتمع', 'کل ریسک‌ها', 'قابل قبول', 'کم‌اهمیت', 'اهمیت متوسط', 'قابل قبول (٪)', 'کم‌اهمیت (٪)', 'اهمیت متوسط (٪)'],
        rows: effectiveRows.map((r) => [
          r.complex,
          r.risksTotal,
          r.acceptable,
          r.low,
          r.medium,
          r.acceptablePct,
          r.lowPct,
          r.mediumPct,
        ]),
      };
    }
    return overview
      ? buildReportTableDataset(activeReport.id, overview, trend, rankingTab)
      : null;
  }, [overview, orgSummary, filters.complexId, activeReport.id, activeReport.groupId, trend, rankingTab]);

  const isTableOpen =
    tableOpenByReport[activeReport.id] ?? activeReport.defaultTableOpen;

  const handleToggleTable = () => {
    setTableOpenByReport((prev) => ({
      ...prev,
      [activeReport.id]: !(prev[activeReport.id] ?? activeReport.defaultTableOpen),
    }));
  };

  const handleCopyData = async () => {
    if (!activeDataset) return;
    const ok = await copyTableDataToClipboard(activeDataset.headers, activeDataset.rows);
    if (ok) {
      setCopiedFeedback(true);
      window.setTimeout(() => setCopiedFeedback(false), 2000);
    }
  };

  const handleDownloadPng = async () => {
    if (!activeDataset || pngBusy) return;
    setPngBusy(true);
    try {
      await exportReportToPng({
        chartContainer: chartContainerRef.current,
        title: activeReport.title,
        subtitle: activeReport.whatItTells,
        headers: activeDataset.headers,
        rows: activeDataset.rows,
        fileBaseName: activeDataset.fileBaseName,
      });
    } finally {
      setPngBusy(false);
    }
  };

  const handlePrintActiveChart = () => {
    setSinglePrintActive(true);
    window.setTimeout(() => {
      window.print();
    }, 120);
  };

  const handleSidebarKeyDown = (e: React.KeyboardEvent, itemIndex: number) => {
    if (visibleFlatItems.length === 0) return;
    let nextIdx = -1;
    if (e.key === 'ArrowDown') {
      nextIdx = (itemIndex + 1) % visibleFlatItems.length;
    } else if (e.key === 'ArrowUp') {
      nextIdx = (itemIndex - 1 + visibleFlatItems.length) % visibleFlatItems.length;
    } else if (e.key === 'Home') {
      nextIdx = 0;
    } else if (e.key === 'End') {
      nextIdx = visibleFlatItems.length - 1;
    }
    if (nextIdx >= 0) {
      e.preventDefault();
      menuItemRefs.current[nextIdx]?.focus();
    }
  };

  const activeFilterSummaryText = useMemo(() => {
    if (!overview) return 'همه مجتمع‌ها';
    const parts: string[] = [];
    if (filters.complexId) {
      const c = overview.filterOptions.complexes.find((x) => x.id === filters.complexId);
      parts.push(`مجتمع: ${c?.name || filters.complexId}`);
    } else {
      parts.push('مجتمع: همه مجتمع‌ها');
    }
    if (filters.unitId) {
      const u = overview.filterOptions.units.find((x) => x.id === filters.unitId);
      parts.push(`واحد: ${u?.name || filters.unitId}`);
    }
    if (filters.dateFrom || filters.dateTo) {
      parts.push(
        `بازه زمانی: ${toFaDigits(filters.dateFrom || 'ابتدا')} تا ${toFaDigits(filters.dateTo || 'اکنون')}`
      );
    }
    return parts.join(' · ');
  }, [overview, filters]);

  const activeFilterCount =
    (filters.complexId ? 1 : 0) +
    (filters.unitId ? 1 : 0) +
    (filters.category ? 1 : 0) +
    (filters.riskRank ? 1 : 0) +
    (filters.dateFrom ? 1 : 0) +
    (filters.dateTo ? 1 : 0);

  return (
    <>
      <div dir="rtl" className={`${isDark ? 'dark' : ''} ${fullPrintOpen ? 'print:hidden' : ''}`}>
        <div className="rounded-3xl bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-800 p-4 sm:p-6 space-y-5 transition-colors duration-200 text-right print:border-0 print:rounded-none print:bg-white print:text-slate-900 print:p-0">
          {/* TOP HEADER */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800 print:hidden">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-teal-700 dark:bg-teal-600 text-white flex items-center justify-center shrink-0">
                <BarChart3 className="w-5 h-5" />
              </div>
              <div>
                <h1 className="text-lg sm:text-2xl font-black text-slate-900 dark:text-white tracking-tight">
                  گزارش‌های مدیریتی و پایش ریسک‌های بهداشت حرفه‌ای
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  مشاهده متمرکز ۱۵ گزارش تحلیلی COHRA، روند کنترل ریسک، استرس شغلی و اقدامات اصلاحی
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start md:self-auto">
              <button
                type="button"
                onClick={() => setFullPrintOpen(true)}
                disabled={loading || !overview}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-black bg-teal-700 hover:bg-teal-800 text-white disabled:opacity-40 cursor-pointer transition"
              >
                <Printer className="w-4 h-4" />
                <span>گزارش کامل چاپی</span>
              </button>

              <button
                type="button"
                onClick={() => setIsDark((prev) => !prev)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer transition"
                title={isDark ? 'تغییر به حالت روز' : 'تغییر به حالت شب'}
              >
                {isDark ? (
                  <Sun className="w-4 h-4 text-amber-400" />
                ) : (
                  <Moon className="w-4 h-4 text-slate-600" />
                )}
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
              <h2 className="text-base font-black text-slate-900 dark:text-white">
                عدم مجوز دسترسی به گزارش‌های مدیریتی
              </h2>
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
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">
                    تأیید مجدد نشست کاربری
                  </h2>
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
                  <p className="text-[11px] font-bold text-rose-600 dark:text-rose-400">
                    {reauthError}
                  </p>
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
                <span className="text-xs font-bold text-rose-800 dark:text-rose-200">
                  {errorState.message}
                </span>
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

          {/* INTERACTIVE DRILL-DOWN BREADCRUMB & DRAWER PANEL */}
          {drillLevel !== 'none' && (
            <section className="rounded-2xl border-2 border-teal-600/40 dark:border-teal-500/40 bg-white dark:bg-slate-900 p-4 sm:p-5 space-y-4 print:hidden">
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
                        className="w-3 h-3 rounded-sm shrink-0"
                        style={{
                          backgroundColor: getComplexTheme(drillData.complex?.themeColor).hex,
                        }}
                      />
                      <h3 className="text-sm font-black text-slate-900 dark:text-white">
                        واحدهای مجتمع {drillData.complex?.name} ({formatFaNumber(drillData.units.length)} واحد)
                      </h3>
                    </div>
                    <SmallExportButtons
                      onCsv={() =>
                        exportTableToCsv(
                          `units-${drillData.complex?.id || 'complex'}`,
                          [
                            'واحد',
                            'کل مشاغل',
                            'مشاغل ارزیابی‌شده',
                            'ارزیابی‌نشده',
                            'تعداد پرسنل',
                            'تعداد خیلی بالا',
                            'میانگین اولیه',
                            'میانگین باقیمانده',
                            'شاخص ریسک وزندار',
                          ],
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
                          [
                            'واحد',
                            'کل مشاغل',
                            'مشاغل ارزیابی‌شده',
                            'ارزیابی‌نشده',
                            'تعداد پرسنل',
                            'تعداد خیلی بالا',
                            'میانگین اولیه',
                            'میانگین باقیمانده',
                            'شاخص ریسک وزندار',
                          ],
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
                            <td className="py-2.5 px-3 font-black text-slate-900 dark:text-white">
                              {u.unitName}
                            </td>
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
                              {formatFaNumber(u.avgInitialScore, 2)} ←{' '}
                              {formatFaNumber(u.avgResidualScore, 2)}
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
                    <SmallExportButtons
                      onCsv={() =>
                        exportTableToCsv(
                          `jobs-${drillData.unit?.id || 'unit'}`,
                          [
                            'عنوان شغل',
                            'گروه SEG',
                            'تعداد نفرات',
                            'وضعیت ارزیابی',
                            'نسخه',
                            'تاریخ ارزیابی',
                            'دسته غالب',
                            'خیلی بالا',
                            'متوسط',
                            'میانگین اولیه',
                            'میانگین باقیمانده',
                          ],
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
                          [
                            'عنوان شغل',
                            'گروه SEG',
                            'تعداد نفرات',
                            'وضعیت ارزیابی',
                            'نسخه',
                            'تاریخ ارزیابی',
                            'دسته غالب',
                            'خیلی بالا',
                            'متوسط',
                            'میانگین اولیه',
                            'میانگین باقیمانده',
                          ],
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
                            <td className="py-2.5 px-3 font-black text-slate-900 dark:text-white">
                              {j.jobTitle}
                            </td>
                            <td className="py-2.5 px-3 font-mono text-slate-500 dark:text-slate-400">
                              {j.segCode}
                            </td>
                            <td className="py-2.5 px-3 font-mono">{formatFaNumber(j.workerCount)}</td>
                            <td className="py-2.5 px-3">
                              {j.hasAssessment ? (
                                <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                                  نسخه {toFaDigits(j.assessmentVersion)} ({toFaDigits(j.assessmentDateJalali)})
                                </span>
                              ) : (
                                <span className="text-slate-400 dark:text-slate-500 font-medium">
                                  ارزیابی نشده
                                </span>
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
                        <span>
                          SEG: <strong className="font-mono">{drillData.job.segCode}</strong>
                        </span>
                        <span>
                          تعداد شاغلین: <strong>{formatFaNumber(drillData.job.workerCount)} نفر</strong>
                        </span>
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
                      <SmallExportButtons
                        onCsv={() =>
                          exportTableToCsv(
                            `job-factors-${drillData.job?.jobId}`,
                            [
                              'دسته',
                              'عامل',
                              'وضعیت',
                              'خط مبدأ',
                              'مقدار اندازه‌گیری',
                              'OEL',
                              'واحد',
                              'نمره اولیه',
                              'سطح اولیه',
                              'نمره باقیمانده',
                              'سطح باقیمانده',
                              'کاهش ریسک %',
                              'کنترل پیشنهادی',
                            ],
                            drillData.factors!.map((f) => [
                              f.categoryLabelFa,
                              f.factorName,
                              f.isSuperseded
                                ? `مورد دیگر از خط ${f.sourceUnitName || drillData.unit?.name || 'نامشخص'}`
                                : 'نماینده',
                              f.sourceUnitName || drillData.unit?.name || '-',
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
                            [
                              'دسته',
                              'عامل',
                              'وضعیت',
                              'خط مبدأ',
                              'مقدار اندازه‌گیری',
                              'OEL',
                              'واحد',
                              'نمره اولیه',
                              'سطح اولیه',
                              'نمره باقیمانده',
                              'سطح باقیمانده',
                              'کاهش ریسک %',
                              'کنترل پیشنهادی',
                            ],
                            drillData.factors!.map((f) => [
                              f.categoryLabelFa,
                              f.factorName,
                              f.isSuperseded
                                ? `مورد دیگر از خط ${f.sourceUnitName || drillData.unit?.name || 'نامشخص'}`
                                : 'نماینده',
                              f.sourceUnitName || drillData.unit?.name || '-',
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
                      {drillData.jobCumulativeMatrix && (
                        <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700">
                          <table className="w-full text-[11px] text-center border-collapse tabular-nums">
                            <thead>
                              <tr className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
                                <th className="py-2 px-3 text-right">ماتریس تجمیعی این شغل</th>
                                <th className="py-2 px-2 text-red-700 dark:text-red-400">خیلی بالا</th>
                                <th className="py-2 px-2 text-orange-700 dark:text-orange-400">بالا</th>
                                <th className="py-2 px-2 text-amber-700 dark:text-amber-400">متوسط</th>
                                <th className="py-2 px-2 text-emerald-700 dark:text-emerald-400">پایین</th>
                                <th className="py-2 px-2 text-emerald-600 dark:text-emerald-300">ناچیز</th>
                                <th className="py-2 px-2 text-slate-500 dark:text-slate-400">ارزیابی‌نشده</th>
                                <th className="py-2 px-2">مجموع ارزیابی‌شده</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                              {drillData.jobCumulativeMatrix.map((row) => (
                                <tr
                                  key={row.rowKey}
                                  className={
                                    row.isTotalRow
                                      ? 'bg-slate-100/80 dark:bg-slate-800/80 font-black'
                                      : ''
                                  }
                                >
                                  <td className="py-2 px-3 text-right font-bold">{row.label}</td>
                                  <td className="py-2 px-2 font-mono">
                                    {formatFaNumber(row.veryHigh)} ({toFaDigits(row.veryHighPct)}%)
                                  </td>
                                  <td className="py-2 px-2 font-mono">
                                    {formatFaNumber(row.high ?? 0)} ({toFaDigits(row.highPct ?? 0)}%)
                                  </td>
                                  <td className="py-2 px-2 font-mono">
                                    {formatFaNumber(row.moderate)} ({toFaDigits(row.moderatePct)}%)
                                  </td>
                                  <td className="py-2 px-2 font-mono">
                                    {formatFaNumber(row.low)} ({toFaDigits(row.lowPct)}%)
                                  </td>
                                  <td className="py-2 px-2 font-mono">
                                    {formatFaNumber(row.negligible)} ({toFaDigits(row.negligiblePct)}%)
                                  </td>
                                  <td className="py-2 px-2 font-mono text-slate-500 dark:text-slate-400">
                                    {formatFaNumber(row.unassessed ?? 0)}
                                  </td>
                                  <td className="py-2 px-2 font-mono font-bold">
                                    {formatFaNumber(row.total)}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      )}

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
                                <tr
                                  key={f.factorResultId}
                                  className={
                                    f.isSuperseded
                                      ? 'bg-slate-50/70 dark:bg-slate-800/30 opacity-80 hover:opacity-100'
                                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                                  }
                                >
                                  <td className="py-2 px-2.5 font-bold text-slate-600 dark:text-slate-300">
                                    {f.categoryLabelFa}
                                  </td>
                                  <td className="py-2 px-2.5 font-bold text-slate-900 dark:text-white">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span>{f.factorName}</span>
                                      <span
                                        className={
                                          f.isSuperseded
                                            ? 'text-[10px] font-medium px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-700/70 text-slate-600 dark:text-slate-300'
                                            : 'text-[10px] font-medium px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300'
                                        }
                                      >
                                        {f.isSuperseded
                                          ? `مورد دیگر از خط ${f.sourceUnitName || drillData.unit?.name || 'نامشخص'}`
                                          : 'نماینده'}
                                      </span>
                                    </div>
                                    {f.hazardGroup && (
                                      <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                                        {f.hazardGroup} {f.hazardCode ? `(${f.hazardCode})` : ''}
                                      </span>
                                    )}
                                  </td>
                                  <td className="py-2 px-2.5 font-mono">
                                    <span
                                      className={
                                        exceedsOel
                                          ? 'text-red-600 dark:text-red-400 font-black'
                                          : ''
                                      }
                                    >
                                      {toFaDigits(f.measuredText ?? f.measuredValue ?? '—')}
                                    </span>
                                    {f.oel !== null && (
                                      <span className="text-slate-400 dark:text-slate-500">
                                        {' '}
                                        / {toFaDigits(f.oel)} {f.unitOfMeasure || ''}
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
                                      {f.initialLevelRank === null ? 'ارزیابی‌نشده' : f.initialLevelFa}
                                      {f.initialLevelRank !== null && f.initialScore !== null
                                        ? ` (${toFaDigits(f.initialScore)})`
                                        : ''}
                                    </span>
                                    {f.levelBasis && (
                                      <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                                        {toFaDigits(f.levelBasis)}
                                      </div>
                                    )}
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
                                    {f.riskReductionPercent !== null
                                      ? `${toFaDigits(f.riskReductionPercent)}%`
                                      : '—'}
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
                          <span className="font-bold text-slate-700 dark:text-slate-200">
                            دوره‌های آموزشی موردنیاز:{' '}
                          </span>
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

          {/* MAIN WORKSPACE: SIDEBAR MENU + SINGLE ACTIVE CHART */}
          {!loading && !errorState && overview && g1Metrics && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              {/* DESKTOP RIGHT SIDEBAR MENU */}
              <aside
                aria-label="فهرست نمودارهای گزارش مدیریتی"
                className="hidden lg:block lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3.5 space-y-3 lg:sticky lg:top-20 print:hidden"
              >
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="search"
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="جستجو در عنوان نمودار..."
                    aria-label="جستجو در عنوان نمودارها"
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pr-8 pl-3 py-2 text-xs font-medium text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                  />
                </div>

                {groupedVisibleCatalog.length === 0 ? (
                  <div className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    نموداری مطابق «{menuSearch}» یافت نشد.
                  </div>
                ) : (
                  <nav className="space-y-2 max-h-[calc(100vh-12rem)] overflow-y-auto pl-0.5">
                    {(() => {
                      let flatPointer = 0;
                      return groupedVisibleCatalog.map((group) => {
                        const isSearching = menuSearch.trim().length > 0;
                        const isOpen = isSearching || expandedGroups[group.id];
                        return (
                          <div
                            key={group.id}
                            className="border border-slate-100 dark:border-slate-800 rounded-xl overflow-hidden"
                          >
                            <button
                              type="button"
                              aria-expanded={isOpen}
                              onClick={() =>
                                setExpandedGroups((prev) => ({
                                  ...prev,
                                  [group.id]: !prev[group.id],
                                }))
                              }
                              className="w-full flex items-center justify-between gap-2 px-3 py-2 bg-slate-50/90 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] font-black text-slate-800 dark:text-slate-100 cursor-pointer transition"
                            >
                              <span>{group.title}</span>
                              <div className="flex items-center gap-1.5 text-slate-400 shrink-0">
                                <span className="font-mono text-[10px]">
                                  {toFaDigits(group.items.length)}
                                </span>
                                {isOpen ? (
                                  <ChevronDown className="w-3.5 h-3.5" />
                                ) : (
                                  <ChevronLeft className="w-3.5 h-3.5" />
                                )}
                              </div>
                            </button>

                            {isOpen && (
                              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 bg-white dark:bg-slate-900">
                                {group.items.map((item) => {
                                  const isActive = item.id === activeReport.id;
                                  const refIndex = flatPointer++;
                                  return (
                                    <button
                                      key={item.id}
                                      ref={(el) => {
                                        menuItemRefs.current[refIndex] = el;
                                      }}
                                      type="button"
                                      aria-current={isActive ? 'page' : undefined}
                                      onClick={() => selectReport(item.id)}
                                      onKeyDown={(e) => handleSidebarKeyDown(e, refIndex)}
                                      className={`w-full text-right px-3 py-2 text-[11px] leading-snug flex items-start gap-2 cursor-pointer transition focus:outline-hidden focus:ring-2 focus:ring-inset focus:ring-teal-600 ${
                                        isActive
                                          ? 'bg-teal-50 dark:bg-teal-950/60 text-teal-900 dark:text-teal-200 font-black border-r-3 border-teal-700 dark:border-teal-400'
                                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/50 font-medium'
                                      }`}
                                    >
                                      <span className="font-mono text-[10px] text-slate-400 shrink-0 mt-0.5">
                                        {toFaDigits(item.order)}.
                                      </span>
                                      <span className="flex-1">{item.title}</span>
                                      <span
                                        className={`shrink-0 text-[9px] font-black mt-0.5 ${
                                          item.sourceBadge === 'official'
                                            ? 'text-[#217A4A] dark:text-emerald-300'
                                            : 'text-[#24476B] dark:text-sky-300'
                                        }`}
                                      >
                                        {item.sourceBadge === 'official' ? 'رسمی' : 'COHRA'}
                                      </span>
                                    </button>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      });
                    })()}
                  </nav>
                )}
              </aside>

              {/* MAIN CONTENT AREA */}
              <div className="lg:col-span-9 space-y-4 min-w-0">
                {/* MOBILE CHART DROPDOWN */}
                <div className="lg:hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 space-y-2 print:hidden">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="mobile-report-select"
                      className="text-xs font-black text-slate-800 dark:text-slate-100"
                    >
                      انتخاب گزارش ({toFaDigits(activeReport.order)} از {toFaDigits(REPORT_CATALOG.length)})
                    </label>
                    <input
                      type="search"
                      value={menuSearch}
                      onChange={(e) => setMenuSearch(e.target.value)}
                      placeholder="فیلتر فهرست..."
                      aria-label="فیلتر فهرست نمودارها در موبایل"
                      className="w-40 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-2.5 py-1 text-[11px] text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                    />
                  </div>
                  <select
                    id="mobile-report-select"
                    value={activeReport.id}
                    onChange={(e) => selectReport(e.target.value as ReportId)}
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-900 dark:text-white focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                  >
                    {groupedVisibleCatalog.map((grp) => (
                      <optgroup key={grp.id} label={grp.title}>
                        {grp.items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {toFaDigits(item.order)}. [{item.sourceBadge === 'official' ? 'رسمی' : 'COHRA'}] {item.title}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>

                {/* SAFE EMPTY NOTICE WHEN NO WORKSHEETS EXIST */}
                {overview.kpis.assessedJobs === 0 && (
                  <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 flex flex-wrap items-center justify-between gap-4 print:hidden">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0">
                        <ShieldAlert className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-black text-slate-900 dark:text-white">
                          هنوز کاربرگ COHRA تکمیل‌شده‌ای در بازه انتخابی ثبت نشده است
                        </h3>
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                          همه {formatFaNumber(overview.kpis.totalJobs)} شغل در وضعیت «ارزیابی نشده» هستند.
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

                {/* INTRO LANDING 4 KPI CARDS (Visible cleanly above Chart 1) */}
                {activeReport.id === DEFAULT_REPORT_ID && (
                  <section
                    aria-label="شاخص‌های خلاصه نمای کلی"
                    className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3 print:hidden"
                  >
                    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-slate-500 dark:text-slate-400">
                        <span>کل ریسک‌های ارزیابی‌شده</span>
                        <Layers className="w-4 h-4 text-blue-800 dark:text-sky-400" />
                      </div>
                      <div className="text-2xl font-black font-mono tabular-nums text-slate-900 dark:text-white">
                        {formatFaNumber(g1Metrics.introKpis.totalRisksEvaluated)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        در {formatFaNumber(overview.kpis.assessedJobs)} از {formatFaNumber(overview.kpis.totalJobs)} شغل
                      </div>
                    </div>

                    <div className="rounded-2xl border border-emerald-200/90 dark:border-emerald-900/60 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-emerald-800 dark:text-emerald-300">
                        <span>درصد قابل قبول</span>
                        <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      </div>
                      <div className="text-2xl font-black font-mono tabular-nums text-emerald-700 dark:text-emerald-300">
                        {toFaDigits(g1Metrics.introKpis.acceptablePercent)}٪
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        {formatFaNumber(g1Metrics.introKpis.acceptableCount)} مورد (ناچیز + پایین)
                      </div>
                    </div>

                    <div className="rounded-2xl border border-sky-200/90 dark:border-sky-900/60 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-sky-800 dark:text-sky-300">
                        <span>تعداد اقدام‌های در حال اجرا</span>
                        <Wrench className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                      </div>
                      <div className="text-2xl font-black font-mono tabular-nums text-sky-700 dark:text-sky-300">
                        {formatFaNumber(g1Metrics.introKpis.inProgressActionsCount)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                        تأخیردار: {formatFaNumber(overview.kpis.overdueActionsCount)} اقدام
                      </div>
                    </div>

                    <div className="rounded-2xl border border-amber-200/90 dark:border-amber-900/60 bg-white dark:bg-slate-900 p-4 space-y-1.5">
                      <div className="flex items-center justify-between text-xs font-bold text-amber-800 dark:text-amber-300">
                        <span>تعداد کاربرگ‌های نیازمند بازنگری</span>
                        <Clock className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      </div>
                      <div className="text-2xl font-black font-mono tabular-nums text-amber-700 dark:text-amber-300">
                        {formatFaNumber(g1Metrics.introKpis.overdueReviewsCount)}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        کاربرگ‌های با بیش از ۱۲ ماه گذشته
                      </div>
                    </div>
                  </section>
                )}

                {/* SINGLE ACTIVE CHART CARD */}
                <section
                  aria-labelledby="active-report-heading"
                  className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 sm:p-6 space-y-4 print:border-0 print:p-0"
                >
                  {/* Print-only Single Chart Header */}
                  <div className="hidden print:block border-b-2 border-slate-800 pb-3 mb-3">
                    <div className="flex items-center justify-between text-[11px] text-slate-600">
                      <span className="font-bold text-teal-800">
                        گزارش مدیریتی PetroHRA · {activeReport.groupTitle}
                      </span>
                      <span className="tabular-nums">
                        تاریخ چاپ: {new Date().toLocaleDateString('fa-IR')}
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-700 mt-1">
                      فیلترها: {activeFilterSummaryText}
                    </div>
                  </div>

                  {/* Chart Header: Title + 1-sentence Explanation + Action Toolbar */}
                  <div className="flex flex-col xl:flex-row xl:items-start justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold tabular-nums">
                        <span
                          className={`px-2 py-0.5 rounded-md border ${
                            activeReport.sourceBadge === 'official'
                              ? 'bg-[#2E9E62]/10 border-[#2E9E62]/30 text-[#217A4A] dark:text-emerald-300'
                              : 'bg-[#24476B]/10 border-[#24476B]/30 text-[#24476B] dark:text-sky-300'
                          }`}
                        >
                          {activeReport.sourceBadge === 'official' ? 'رسمی' : 'COHRA'}
                        </span>
                        <span className="text-teal-700 dark:text-teal-400">
                          {activeReport.groupTitle} · نمودار {toFaDigits(activeReport.order)} از {toFaDigits(REPORT_CATALOG.length)}
                        </span>
                      </div>
                      <h2
                        id="active-report-heading"
                        className="text-base sm:text-lg font-black text-slate-900 dark:text-white"
                      >
                        {activeReport.title}
                      </h2>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        <strong className="text-slate-800 dark:text-slate-100">
                          این نمودار چه می‌گوید؟{' '}
                        </strong>
                        {activeReport.whatItTells}
                      </p>
                    </div>

                    {/* Action Buttons */}
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 print:hidden">
                      <button
                        type="button"
                        onClick={handleCopyData}
                        disabled={!activeDataset}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer transition"
                      >
                        {copiedFeedback ? (
                          <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        )}
                        <span>{copiedFeedback ? 'کپی شد' : 'کپی داده'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          activeDataset &&
                          exportTableToCsv(
                            activeDataset.fileBaseName,
                            activeDataset.headers,
                            activeDataset.rows
                          )
                        }
                        disabled={!activeDataset}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer transition"
                      >
                        <Download className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>CSV</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          activeDataset &&
                          exportTableToExcel(
                            activeDataset.fileBaseName,
                            activeDataset.sheetName,
                            activeDataset.headers,
                            activeDataset.rows
                          )
                        }
                        disabled={!activeDataset}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-emerald-200 dark:border-emerald-800/70 bg-emerald-50/70 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 disabled:opacity-40 cursor-pointer transition"
                      >
                        <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                        <span>اکسل</span>
                      </button>

                      <button
                        type="button"
                        onClick={handleDownloadPng}
                        disabled={!activeDataset || pngBusy}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 disabled:opacity-40 cursor-pointer transition"
                      >
                        <ImageIcon className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>{pngBusy ? 'در حال ساخت...' : 'دانلود PNG'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={handlePrintActiveChart}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 cursor-pointer transition"
                      >
                        <Printer className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                        <span>چاپ این نمودار</span>
                      </button>
                    </div>
                  </div>

                  {/* Screen-reader confirmation for copy */}
                  <div className="sr-only" aria-live="polite">
                    {copiedFeedback ? 'داده‌های جدول در حافظه کپی شد.' : ''}
                  </div>

                  {/* FILTER BAR (Complex + Optional Date Range + Expandable Advanced Filters) */}
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-3 print:hidden">
                    <div className="flex flex-wrap items-end gap-3 text-xs">
                      <div className="w-full sm:w-56">
                        <label
                          htmlFor="filter-complex-select"
                          className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                        >
                          مجتمع / شرکت
                        </label>
                        <select
                          id="filter-complex-select"
                          value={filters.complexId || ''}
                          onChange={(e) => {
                            const nextComplex = e.target.value || undefined;
                            setFilters((prev) => ({
                              ...prev,
                              complexId: nextComplex,
                              unitId: undefined,
                            }));
                          }}
                          className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                        >
                          <option value="">
                            همه مجتمع‌ها ({toFaDigits(overview.filterOptions.complexes.length)})
                          </option>
                          {overview.filterOptions.complexes.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      {activeReport.hasDateFilter && (
                        <>
                          <div className="w-full sm:w-44">
                            <label
                              htmlFor="filter-date-from"
                              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                            >
                              از تاریخ (شمسی/میلادی)
                            </label>
                            <input
                              id="filter-date-from"
                              type="text"
                              value={filters.dateFrom || ''}
                              onChange={(e) =>
                                setFilters((prev) => ({
                                  ...prev,
                                  dateFrom: e.target.value || undefined,
                                }))
                              }
                              placeholder="۱۴۰۳/۰۱/۰۱"
                              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                            />
                          </div>

                          <div className="w-full sm:w-44">
                            <label
                              htmlFor="filter-date-to"
                              className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1"
                            >
                              تا تاریخ (شمسی/میلادی)
                            </label>
                            <input
                              id="filter-date-to"
                              type="text"
                              value={filters.dateTo || ''}
                              onChange={(e) =>
                                setFilters((prev) => ({
                                  ...prev,
                                  dateTo: e.target.value || undefined,
                                }))
                              }
                              placeholder="۱۴۰۴/۱۲/۲۹"
                              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono text-slate-800 dark:text-slate-100 placeholder:text-slate-400 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                            />
                          </div>

                          <div className="flex flex-wrap items-center gap-1 pb-0.5">
                            <button
                              type="button"
                              onClick={() => applyDatePreset(3)}
                              className="px-2 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              ۳ ماه اخیر
                            </button>
                            <button
                              type="button"
                              onClick={() => applyDatePreset(6)}
                              className="px-2 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              ۶ ماه اخیر
                            </button>
                            <button
                              type="button"
                              onClick={() => applyDatePreset(12)}
                              className="px-2 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 cursor-pointer"
                            >
                              ۱۲ ماه اخیر
                            </button>
                          </div>
                        </>
                      )}

                      <div className="flex items-center gap-1.5 mr-auto">
                        <button
                          type="button"
                          onClick={() => setShowAdvancedFilters((prev) => !prev)}
                          aria-expanded={showAdvancedFilters}
                          className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-[11px] font-bold border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          <SlidersHorizontal className="w-3.5 h-3.5 text-teal-600 dark:text-teal-400" />
                          <span>فیلترهای پیشرفته</span>
                        </button>

                        {activeFilterCount > 0 && (
                          <button
                            type="button"
                            onClick={resetFilters}
                            className="inline-flex items-center gap-1 px-2.5 py-2 rounded-xl text-[11px] font-bold text-rose-700 dark:text-rose-300 bg-rose-50 dark:bg-rose-950/50 hover:bg-rose-100 dark:hover:bg-rose-900/50 cursor-pointer"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            <span>پاکسازی ({toFaDigits(activeFilterCount)})</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {showAdvancedFilters && (
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-700 text-xs">
                        <div>
                          <label
                            htmlFor="filter-unit-select"
                            className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                          >
                            واحد عملیاتی
                          </label>
                          <select
                            id="filter-unit-select"
                            value={filters.unitId || ''}
                            onChange={(e) =>
                              setFilters((prev) => ({
                                ...prev,
                                unitId: e.target.value || undefined,
                              }))
                            }
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                          >
                            <option value="">همه واحدها ({toFaDigits(availableUnits.length)})</option>
                            {availableUnits.map((u) => (
                              <option key={u.id} value={u.id}>
                                {u.name}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="filter-category-select"
                            className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                          >
                            دسته‌ی عامل زیان‌آور
                          </label>
                          <select
                            id="filter-category-select"
                            value={filters.category || ''}
                            onChange={(e) =>
                              setFilters((prev) => ({
                                ...prev,
                                category: (e.target.value as FiveHazardCategory) || undefined,
                              }))
                            }
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                          >
                            <option value="">همه دسته‌های پنج‌گانه</option>
                            {CATEGORY_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label
                            htmlFor="filter-rank-select"
                            className="block text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1"
                          >
                            سطح ریسک اولیه
                          </label>
                          <select
                            id="filter-rank-select"
                            value={filters.riskRank || ''}
                            onChange={(e) =>
                              setFilters((prev) => ({
                                ...prev,
                                riskRank: (e.target.value as AnalyticsFilterState['riskRank']) || undefined,
                              }))
                            }
                            className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-bold text-slate-800 dark:text-slate-100 focus:outline-hidden focus:ring-2 focus:ring-teal-600"
                          >
                            <option value="">همه سطوح ریسک</option>
                            {RISK_RANK_OPTIONS.map((opt) => (
                              <option key={opt.value} value={opt.value}>
                                {opt.label}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* LAZY-LOADED ACTIVE CHART BODY */}
                  <div ref={chartContainerRef} className="min-h-[260px]">
                    <Suspense fallback={<ChartSuspenseFallback />}>
                      {activeReport.groupId === 'official' && orgSummary && (
                        <OfficialExcelChartsPanel
                          reportId={activeReport.id}
                          orgSummary={orgSummary}
                          complexFilterId={filters.complexId}
                          isDark={singlePrintActive ? false : isDark}
                          disableAnimation={singlePrintActive}
                        />
                      )}

                      {activeReport.groupId === 'overview' && (
                        <OverviewChartsPanel
                          reportId={activeReport.id}
                          overview={overview}
                          isDark={singlePrintActive ? false : isDark}
                          disableAnimation={singlePrintActive}
                          onDrilldownComplex={(complexId, complexName) =>
                            openDrilldown('complex', { complexId, complexName })
                          }
                        />
                      )}

                      {activeReport.groupId === 'analysis' && (
                        <RiskAnalysisChartsPanel
                          reportId={activeReport.id}
                          overview={overview}
                          isDark={singlePrintActive ? false : isDark}
                          rankingTab={rankingTab}
                          onChangeRankingTab={setRankingTab}
                          onOpenDrilldown={openDrilldown}
                          disableAnimation={singlePrintActive}
                        />
                      )}

                      {(activeReport.groupId === 'actions' ||
                        activeReport.groupId === 'monitoring' ||
                        activeReport.groupId === 'training-review') && (
                        <ActionsMonitoringTrainingPanel
                          reportId={activeReport.id}
                          overview={overview}
                          trend={trend}
                          trendLoading={trendLoading}
                          selectedTrendJobId={selectedTrendJobId}
                          onChangeTrendJob={handleTrendJobChange}
                          isDark={singlePrintActive ? false : isDark}
                          onOpenDrilldown={openDrilldown}
                          disableAnimation={singlePrintActive}
                        />
                      )}
                    </Suspense>
                  </div>

                  {/* COLLAPSIBLE DATA TABLE */}
                  {activeDataset && (
                    <CollapsibleDataTable
                      headers={activeDataset.headers}
                      rows={activeDataset.rows}
                      isOpen={isTableOpen || singlePrintActive}
                      onToggle={handleToggleTable}
                      caption={activeReport.title}
                    />
                  )}

                  {/* PREVIOUS / NEXT REPORT NAVIGATION */}
                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5 pt-3 border-t border-slate-200 dark:border-slate-800 print:hidden">
                    <button
                      type="button"
                      disabled={!prevReport}
                      onClick={() => prevReport && selectReport(prevReport.id)}
                      className="flex items-center justify-start gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition text-right"
                    >
                      <ChevronRight className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-bold">
                          قبلی
                        </div>
                        <div className="text-xs font-black text-slate-800 dark:text-slate-100 truncate max-w-[240px]">
                          {prevReport ? prevReport.title : 'اولین گزارش'}
                        </div>
                      </div>
                    </button>

                    <div className="text-center text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400 self-center">
                      {toFaDigits(activeReport.order)} / ۱۵
                    </div>

                    <button
                      type="button"
                      disabled={!nextReport}
                      onClick={() => nextReport && selectReport(nextReport.id)}
                      className="flex items-center justify-end gap-2 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/60 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer transition text-left"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 font-bold">
                          بعدی
                        </div>
                        <div className="text-xs font-black text-slate-800 dark:text-slate-100 truncate max-w-[240px]">
                          {nextReport ? nextReport.title : 'آخرین گزارش'}
                        </div>
                      </div>
                      <ChevronLeft className="w-4 h-4 text-teal-700 dark:text-teal-400 shrink-0" />
                    </button>
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* FULL A4 PRINT REPORT OVERLAY */}
      {fullPrintOpen && overview && (
        <Suspense
          fallback={
            <div className="fixed inset-0 z-50 bg-white flex items-center justify-center text-sm font-bold text-slate-700">
              در حال آماده‌سازی نسخه کامل چاپی (A4)...
            </div>
          }
        >
          <FullPrintReportView
            overview={overview}
            orgSummary={orgSummary}
            trend={trend}
            selectedTrendJobId={selectedTrendJobId}
            rankingTab={rankingTab}
            filters={filters}
            onClose={() => setFullPrintOpen(false)}
          />
        </Suspense>
      )}
    </>
  );
};

export default ManagementReportsDashboard;
