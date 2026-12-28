import React, { useState, useEffect, useCallback } from 'react';
import {
  Database,
  Plus,
  Search,
  Edit,
  X,
  CheckCircle2,
  AlertTriangle,
  FlaskConical,
  Volume2,
  Activity,
  ShieldCheck,
  BrainCircuit,
  PowerOff,
  RotateCcw,
  ChevronRight,
  ChevronLeft,
  BookOpen,
  LogIn,
  Lock
} from 'lucide-react';
import { FiveHazardCategory } from '../types';
import { FIVE_CATEGORY_META } from '../db/jhaAndAgentsSeed';
import {
  AgentCatalogApiError,
  FORBIDDEN_ACCESS_FA_MESSAGE,
  SESSION_EXPIRED_FA_MESSAGE,
  checkDuplicateAgentCatalog,
  createAgentCatalogEntry,
  deactivateAgentCatalogEntry,
  fetchAgentCatalog,
  reactivateAgentCatalogEntry,
  updateAgentCatalogEntry,
  type AgentCatalogItemDto,
  type AgentCatalogSource,
  type AgentOelStatus
} from '../services/agentCatalogApiService';
import { clearInMemoryAuthToken } from '../services/authService';
import { toFaDigits } from '../utils/persianAndExport';
import { PageHeader } from './PageHeader';
import {
  OelAgentDetailDrawer,
  OelConflictsPanel,
  OelEd5ComparisonPanel,
  OelReviewQueuePanel
} from './OelEd6Panels';

const CATEGORY_ORDER: FiveHazardCategory[] = [
  'chemical',
  'physical',
  'ergonomic',
  'biological',
  'psychosocial'
];

const CATEGORY_ICON_MAP: Record<FiveHazardCategory, React.ElementType> = {
  chemical: FlaskConical,
  physical: Volume2,
  ergonomic: Activity,
  biological: ShieldCheck,
  psychosocial: BrainCircuit
};

const OEL_STATUS_META: Record<AgentOelStatus, { label: string; className: string }> = {
  verified: {
    label: 'تأییدشده',
    className: 'bg-emerald-50 text-emerald-800 border-emerald-200'
  },
  provisional: {
    label: 'موقت',
    className: 'bg-amber-50 text-amber-800 border-amber-200'
  },
  conflict: {
    label: 'متعارض',
    className: 'bg-rose-50 text-rose-800 border-rose-200'
  },
  none: {
    label: 'ندارد',
    className: 'bg-slate-50 text-slate-600 border-slate-200'
  }
};

const SOURCE_LABELS: Record<AgentCatalogSource, string> = {
  data: 'داده',
  book: 'کتاب',
  legacy: 'قدیمی',
  manual: 'دستی'
};

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24476B]/30 focus-visible:border-[#24476B]';

const PAGE_SIZE = 24;

interface CatalogFormState {
  category: FiveHazardCategory;
  subcategory: string;
  nameFa: string;
  nameEn: string;
  casNo: string;
  standardUnit: string;
  oelTwa: string;
  oelStel: string;
  oelC: string;
  oelSourceRef: string;
  oelStatus: AgentOelStatus;
  aliasesText: string;
  needsExpertReview: boolean;
  reviewNote: string;
}

const buildEmptyForm = (category: FiveHazardCategory = 'chemical'): CatalogFormState => ({
  category,
  subcategory: '',
  nameFa: '',
  nameEn: '',
  casNo: '',
  standardUnit: '',
  oelTwa: '',
  oelStel: '',
  oelC: '',
  oelSourceRef: '',
  oelStatus: 'none',
  aliasesText: '',
  needsExpertReview: false,
  reviewNote: ''
});

function parseOptionalNumber(raw: string): number | null {
  const clean = raw.trim();
  if (!clean) return null;
  const num = Number(clean);
  return Number.isFinite(num) ? num : null;
}

export interface CatalogLoadErrorState {
  kind: 'auth' | 'forbidden' | 'other';
  message: string;
}

export function classifyCatalogLoadError(err: unknown): CatalogLoadErrorState {
  if (err instanceof AgentCatalogApiError) {
    if (err.status === 401 || err.code === 'UNAUTHORIZED' || err.code === 'SESSION_EXPIRED') {
      return { kind: 'auth', message: SESSION_EXPIRED_FA_MESSAGE };
    }
    if (err.status === 403 || err.code === 'FORBIDDEN_MODULE_ACCESS') {
      return { kind: 'forbidden', message: FORBIDDEN_ACCESS_FA_MESSAGE };
    }
    return { kind: 'other', message: err.message || 'خطا در دریافت کاتالوگ واحد عوامل' };
  }
  const raw = err instanceof Error ? err.message.trim() : '';
  if (/unauthorized|session[_\s-]?expired|401/i.test(raw)) {
    return { kind: 'auth', message: SESSION_EXPIRED_FA_MESSAGE };
  }
  if (/forbidden|403/i.test(raw)) {
    return { kind: 'forbidden', message: FORBIDDEN_ACCESS_FA_MESSAGE };
  }
  return { kind: 'other', message: raw || 'خطا در دریافت کاتالوگ واحد عوامل' };
}

export interface AgentCatalogErrorPanelProps {
  error: CatalogLoadErrorState;
  onRequireLogin?: () => void;
  onRetry?: () => void;
}

export const AgentCatalogErrorPanel: React.FC<AgentCatalogErrorPanelProps> = ({
  error,
  onRequireLogin,
  onRetry
}) => {
  const Icon = error.kind === 'forbidden' ? Lock : AlertTriangle;
  return (
    <div
      role="alert"
      dir="rtl"
      className={`rounded-[10px] p-8 sm:p-10 border text-center space-y-4 ${
        error.kind === 'auth'
          ? 'bg-amber-50 border-amber-200 text-amber-950'
          : 'bg-rose-50 border-rose-200 text-rose-950'
      }`}
    >
      <div
        className={`w-11 h-11 rounded-full mx-auto flex items-center justify-center ${
          error.kind === 'auth' ? 'bg-amber-100 text-amber-800' : 'bg-rose-100 text-rose-700'
        }`}
      >
        <Icon className="w-5 h-5" aria-hidden="true" />
      </div>
      <p className="text-sm font-medium leading-relaxed">{error.message}</p>
      {error.kind === 'auth' && (
        <button
          type="button"
          onClick={() => {
            if (onRequireLogin) {
              onRequireLogin();
            } else {
              clearInMemoryAuthToken();
              if (typeof window !== 'undefined') window.location.reload();
            }
          }}
          className={`h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg bg-[#24476B] hover:bg-[#1B365D] text-white text-xs font-medium cursor-pointer ${FOCUS_RING}`}
        >
          <LogIn className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>ورود به سامانه</span>
        </button>
      )}
      {error.kind === 'other' && onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className={`h-9 inline-flex items-center justify-center gap-1.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium cursor-pointer ${FOCUS_RING}`}
        >
          <span>تلاش مجدد</span>
        </button>
      )}
    </div>
  );
};

export interface HarmfulAgentsRegistryViewProps {
  onRequireLogin?: () => void;
}

export const HarmfulAgentsRegistryView: React.FC<HarmfulAgentsRegistryViewProps> = ({
  onRequireLogin
}) => {
  const [items, setItems] = useState<AgentCatalogItemDto[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [countsByCategory, setCountsByCategory] = useState<Record<string, number>>({});

  const [selectedCategory, setSelectedCategory] = useState<'all' | FiveHazardCategory>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [inUseOnly, setInUseOnly] = useState(true);
  const [includeInactive, setIncludeInactive] = useState(false);

  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState<CatalogLoadErrorState | null>(null);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AgentCatalogItemDto | null>(null);
  const [form, setForm] = useState<CatalogFormState>(buildEmptyForm('chemical'));
  const [duplicateWarning, setDuplicateWarning] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [pendingToggle, setPendingToggle] = useState<{ item: AgentCatalogItemDto; nextActive: boolean } | null>(null);
  const [activeSubTab, setActiveSubTab] = useState<'catalog' | 'review-queue' | 'comparison' | 'conflicts'>('catalog');
  const [selectedOelAgent, setSelectedOelAgent] = useState<{ id: string; nameFa: string } | null>(null);

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 5000);
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQuery(searchQuery);
      setPage(1);
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

  const loadCatalog = useCallback(async () => {
    setIsLoading(true);
    setLoadError(null);
    try {
      const res = await fetchAgentCatalog({
        q: debouncedQuery,
        category: selectedCategory,
        inUseOnly,
        includeInactive,
        page,
        pageSize: PAGE_SIZE
      });
      setItems(res.items);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      setCountsByCategory(res.countsByCategory);
    } catch (err: unknown) {
      setItems([]);
      setLoadError(classifyCatalogLoadError(err));
    } finally {
      setIsLoading(false);
    }
  }, [debouncedQuery, selectedCategory, inUseOnly, includeInactive, page]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  // Live duplicate detection inside create/edit modal
  useEffect(() => {
    if (!isModalOpen) {
      setDuplicateWarning(null);
      return;
    }
    const cleanName = form.nameFa.trim();
    if (!cleanName && !form.nameEn.trim() && !form.casNo.trim()) {
      setDuplicateWarning(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      const dup = await checkDuplicateAgentCatalog({
        nameFa: form.nameFa,
        nameEn: form.nameEn,
        casNo: form.casNo,
        excludeId: editingItem?.id
      });
      if (dup) {
        setDuplicateWarning(`هشدار تکراری بودن: عامل «${dup.nameFa}» (${dup.id}) از طریق ${dup.matchedBy} ثبت شده است.`);
      } else {
        setDuplicateWarning(null);
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [isModalOpen, form.nameFa, form.nameEn, form.casNo, editingItem?.id]);

  const totalAcrossTabs = CATEGORY_ORDER.reduce((sum, cat) => sum + (countsByCategory[cat] || 0), 0);

  const openCreateModal = () => {
    setEditingItem(null);
    setForm(buildEmptyForm(selectedCategory === 'all' ? 'chemical' : selectedCategory));
    setDuplicateWarning(null);
    setIsModalOpen(true);
  };

  const openEditModal = (item: AgentCatalogItemDto) => {
    setEditingItem(item);
    setForm({
      category: item.category,
      subcategory: item.subcategory || '',
      nameFa: item.nameFa,
      nameEn: item.nameEn || '',
      casNo: item.casNo || '',
      standardUnit: item.standardUnit || '',
      oelTwa: item.oelTwa !== null ? String(item.oelTwa) : '',
      oelStel: item.oelStel !== null ? String(item.oelStel) : '',
      oelC: item.oelC !== null ? String(item.oelC) : '',
      oelSourceRef: item.oelSourceRef || '',
      oelStatus: item.oelStatus,
      aliasesText: item.aliases.map((a) => a.aliasRaw).join('\n'),
      needsExpertReview: item.needsExpertReview,
      reviewNote: item.reviewNote || ''
    });
    setDuplicateWarning(null);
    setIsModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.nameFa.trim()) {
      showToast('نام فارسی عامل الزامی است.', 'error');
      return;
    }
    setIsSaving(true);
    const aliases = form.aliasesText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    try {
      if (editingItem) {
        await updateAgentCatalogEntry(editingItem.id, {
          category: form.category,
          subcategory: form.subcategory.trim() || null,
          nameFa: form.nameFa.trim(),
          nameEn: form.nameEn.trim() || null,
          casNo: form.casNo.trim() || null,
          standardUnit: form.standardUnit.trim() || null,
          oelTwa: parseOptionalNumber(form.oelTwa),
          oelStel: parseOptionalNumber(form.oelStel),
          oelC: parseOptionalNumber(form.oelC),
          oelSourceRef: form.oelSourceRef.trim() || null,
          oelStatus: form.oelStatus,
          aliases,
          needsExpertReview: form.needsExpertReview,
          reviewNote: form.reviewNote.trim() || null
        });
        showToast(`عامل «${form.nameFa.trim()}» در کاتالوگ واحد به‌روزرسانی شد.`);
      } else {
        await createAgentCatalogEntry({
          category: form.category,
          subcategory: form.subcategory.trim() || null,
          nameFa: form.nameFa.trim(),
          nameEn: form.nameEn.trim() || null,
          casNo: form.casNo.trim() || null,
          standardUnit: form.standardUnit.trim() || null,
          oelTwa: parseOptionalNumber(form.oelTwa),
          oelStel: parseOptionalNumber(form.oelStel),
          oelC: parseOptionalNumber(form.oelC),
          oelSourceRef: form.oelSourceRef.trim() || null,
          oelStatus: form.oelStatus,
          aliases,
          needsExpertReview: form.needsExpertReview,
          reviewNote: form.reviewNote.trim() || null
        });
        showToast(`عامل جدید «${form.nameFa.trim()}» در کاتالوگ واحد ثبت شد.`);
      }
      setIsModalOpen(false);
      await loadCatalog();
    } catch (err: any) {
      showToast(err.message || 'خطا در ذخیره‌سازی عامل', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const confirmToggleActive = async () => {
    if (!pendingToggle) return;
    const { item, nextActive } = pendingToggle;
    try {
      if (nextActive) {
        await reactivateAgentCatalogEntry(item.id);
        showToast(`عامل «${item.nameFa}» مجدداً فعال شد.`);
      } else {
        await deactivateAgentCatalogEntry(item.id);
        showToast(`عامل «${item.nameFa}» غیرفعال شد (بدون حذف فیزیکی).`);
      }
      setPendingToggle(null);
      await loadCatalog();
    } catch (err: any) {
      showToast(err.message || 'خطا در تغییر وضعیت فعال‌بودن عامل', 'error');
      setPendingToggle(null);
    }
  };

  return (
    <div dir="rtl" className="space-y-5 pb-14 text-right text-slate-800 min-w-0 animate-fadeIn">
      {statusMessage && (
        <div
          role="status"
          className={`px-4 py-3 rounded-lg flex items-center justify-between gap-3 border ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-medium">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" aria-hidden="true" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-700 shrink-0" aria-hidden="true" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="بستن پیام"
            className={`p-1 rounded-md text-slate-600 hover:text-slate-900 hover:bg-black/5 cursor-pointer ${FOCUS_RING}`}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <PageHeader
        title="عوامل زیان‌آور محیط کار"
        countLabel={!isLoading && !loadError ? `${toFaDigits(total)} عامل` : undefined}
        description="کاتالوگ واحد پنج دسته: شیمیایی، فیزیکی، ارگونومیک، بیولوژیکی و روانی-اجتماعی (بدون حذف فیزیکی)"
        action={
          !loadError ? (
            <button
              type="button"
              onClick={openCreateModal}
              className={`h-9 inline-flex items-center justify-center gap-1.5 px-3.5 rounded-lg bg-[#24476B] hover:bg-[#1B365D] text-white text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${FOCUS_RING}`}
            >
              <Plus className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>ثبت عامل جدید</span>
            </button>
          ) : undefined
        }
      />

      {/* OEL Ed.6 Sub-navigation */}
      {!loadError && (
        <div className="border-b border-slate-200 overflow-x-auto">
          <nav
            aria-label="بخش‌های OEL ویرایش ششم"
            className="flex items-center gap-5 sm:gap-6 min-w-max"
          >
            {([
              { id: 'catalog', label: 'کاتالوگ عوامل' },
              { id: 'review-queue', label: 'صف بررسی کارشناس' },
              { id: 'comparison', label: 'مقایسه ویرایش ۵ و ۶' },
              { id: 'conflicts', label: 'تعارض‌ها و بازارزیابی' },
            ] as const).map((tab) => {
              const active = activeSubTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveSubTab(tab.id)}
                  className={`min-h-[40px] px-0.5 py-2 -mb-px border-b-2 text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 ${FOCUS_RING} ${
                    active
                      ? 'border-[#24476B] text-[#24476B] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300 font-medium'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </nav>
        </div>
      )}

      {loadError ? (
        <AgentCatalogErrorPanel
          error={loadError}
          onRequireLogin={onRequireLogin}
          onRetry={loadCatalog}
        />
      ) : activeSubTab === 'review-queue' ? (
        <OelReviewQueuePanel
          onOpenAgent={(id, nameFa) => setSelectedOelAgent({ id, nameFa })}
          onToast={showToast}
        />
      ) : activeSubTab === 'comparison' ? (
        <OelEd5ComparisonPanel />
      ) : activeSubTab === 'conflicts' ? (
        <OelConflictsPanel onToast={showToast} />
      ) : (
        <>
          {/* Category Underline Tabs */}
          <div className="space-y-4 min-w-0">
            <div className="border-b border-slate-200 overflow-x-auto">
          <nav
            role="tablist"
            aria-label="دسته‌بندی عوامل زیان‌آور"
            className="flex items-center gap-5 sm:gap-6 min-w-max"
          >
            <button
              type="button"
              role="tab"
              aria-selected={selectedCategory === 'all'}
              onClick={() => {
                setSelectedCategory('all');
                setPage(1);
              }}
              className={`min-h-[42px] inline-flex items-center gap-2 px-0.5 py-2.5 -mb-px border-b-2 text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 rounded-t-sm ${FOCUS_RING} ${
                selectedCategory === 'all'
                  ? 'border-[#24476B] text-[#24476B] font-semibold'
                  : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300 font-medium'
              }`}
            >
              <span>همه دسته‌ها</span>
              <span
                className={`text-[11px] font-normal tabular-nums px-1.5 py-0.5 rounded ${
                  selectedCategory === 'all'
                    ? 'bg-[#24476B]/10 text-[#24476B]'
                    : 'bg-slate-200/70 text-slate-600'
                }`}
              >
                {toFaDigits(totalAcrossTabs)}
              </span>
            </button>

            {CATEGORY_ORDER.map((catId) => {
              const meta = FIVE_CATEGORY_META[catId];
              const isActive = selectedCategory === catId;
              return (
                <button
                  key={catId}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => {
                    setSelectedCategory(catId);
                    setPage(1);
                  }}
                  className={`min-h-[42px] inline-flex items-center gap-2 px-0.5 py-2.5 -mb-px border-b-2 text-[13px] transition-colors cursor-pointer whitespace-nowrap shrink-0 rounded-t-sm ${FOCUS_RING} ${
                    isActive
                      ? 'border-[#24476B] text-[#24476B] font-semibold'
                      : 'border-transparent text-slate-600 hover:text-slate-900 hover:border-slate-300 font-medium'
                  }`}
                >
                  <span>{meta.shortLabel}</span>
                  <span
                    className={`text-[11px] font-normal tabular-nums px-1.5 py-0.5 rounded ${
                      isActive
                        ? 'bg-[#24476B]/10 text-[#24476B]'
                        : 'bg-slate-200/70 text-slate-600'
                    }`}
                  >
                    {toFaDigits(countsByCategory[catId] || 0)}
                  </span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Search + Filter Controls */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700">
            <label className="inline-flex items-center gap-2 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={inUseOnly}
                onChange={(e) => {
                  setInUseOnly(e.target.checked);
                  setPage(1);
                }}
                className="w-4 h-4 rounded border-slate-300 text-[#24476B] focus:ring-[#24476B]/30"
              />
              <span className="font-medium">فقط عوامل در استفاده</span>
            </label>

            <label className="inline-flex items-center gap-2 cursor-pointer select-none text-slate-600">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(e) => {
                  setIncludeInactive(e.target.checked);
                  setPage(1);
                }}
                className="w-4 h-4 rounded border-slate-300 text-[#24476B] focus:ring-[#24476B]/30"
              />
              <span>نمایش غیرفعال‌ها</span>
            </label>

            <span className="text-slate-500">
              نمایش <strong className="tabular-nums text-slate-800">{toFaDigits(items.length)}</strong> از{' '}
              <strong className="tabular-nums text-slate-800">{toFaDigits(total)}</strong> عامل
            </span>
          </div>

          <div className="relative w-full lg:w-80 shrink-0">
            <Search
              className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجوی نام فارسی، انگلیسی، CAS یا مترادف..."
              aria-label="جستجو در کاتالوگ عوامل"
              className={`w-full h-9 pl-3 pr-9 bg-white border border-slate-300 rounded-lg text-xs text-slate-800 placeholder:text-slate-500 transition-colors ${FOCUS_RING}`}
            />
          </div>
        </div>
      </div>

      {/* Catalog Grid */}
      {isLoading ? (
        <div className="bg-white rounded-[10px] p-12 border border-slate-200 text-center text-xs text-slate-600">
          در حال بارگذاری کاتالوگ واحد عوامل...
        </div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-[10px] p-12 border border-slate-200 text-center space-y-3">
          <Database className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
          <p className="text-xs font-medium text-slate-700">
            هیچ عاملی با فیلترهای انتخابی یافت نشد.
          </p>
          {inUseOnly && (
            <button
              type="button"
              onClick={() => setInUseOnly(false)}
              className={`h-9 inline-flex items-center gap-1.5 px-4 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium cursor-pointer ${FOCUS_RING}`}
            >
              نمایش همهٔ عوامل (شامل موارد کتاب و بدون مواجهه فعال)
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 min-w-0">
          {items.map((item) => {
            const Icon = CATEGORY_ICON_MAP[item.category];
            const catMeta = FIVE_CATEGORY_META[item.category];
            const oelMeta = OEL_STATUS_META[item.oelStatus];

            return (
              <article
                key={item.id}
                className={`bg-white rounded-[10px] p-4 sm:p-5 border transition-colors flex flex-col justify-between gap-3.5 min-w-0 ${
                  item.isActive ? 'border-slate-200 hover:border-slate-300' : 'border-slate-200 opacity-65 bg-slate-50/60'
                }`}
              >
                <div className="space-y-3 min-w-0">
                  <div className="flex items-start justify-between gap-3 min-w-0">
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-lg bg-slate-100 text-slate-600 flex items-center justify-center shrink-0 mt-0.5">
                        <Icon className="w-4 h-4" aria-hidden="true" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                            {catMeta.shortLabel}
                          </span>
                          <span
                            className={`text-[11px] font-medium px-2 py-0.5 rounded border ${oelMeta.className}`}
                            title="وضعیت حد مجاز OEL در کاتالوگ"
                          >
                            OEL: {oelMeta.label}
                          </span>
                          <span className="text-[11px] px-2 py-0.5 rounded bg-slate-50 text-slate-600 border border-slate-200 inline-flex items-center gap-1">
                            {item.source === 'book' && <BookOpen className="w-3 h-3" aria-hidden="true" />}
                            <span>{SOURCE_LABELS[item.source]}</span>
                          </span>
                          {!item.isActive && (
                            <span className="text-[11px] px-2 py-0.5 rounded bg-slate-200 text-slate-700">
                              غیرفعال
                            </span>
                          )}
                          {item.needsExpertReview && (
                            <span className="text-[11px] px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                              نیاز به بررسی
                            </span>
                          )}
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900 leading-snug break-words">
                          {item.nameFa}
                        </h3>
                        <div className="flex flex-wrap items-center gap-2 mt-0.5 text-[11px] text-slate-600">
                          <span dir="ltr" className="font-mono text-slate-500">
                            {item.id}
                          </span>
                          {item.nameEn && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span dir="ltr" className="font-mono text-slate-600">
                                {item.nameEn}
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => openEditModal(item)}
                        aria-label={`ویرایش ${item.nameFa}`}
                        title="ویرایش مشخصات عامل"
                        className={`p-1.5 rounded-lg text-slate-500 hover:text-[#24476B] hover:bg-slate-100 cursor-pointer ${FOCUS_RING}`}
                      >
                        <Edit className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingToggle({ item, nextActive: !item.isActive })}
                        aria-label={item.isActive ? `غیرفعال‌سازی ${item.nameFa}` : `فعال‌سازی ${item.nameFa}`}
                        title={item.isActive ? 'غیرفعال‌سازی (بدون حذف فیزیکی)' : 'فعال‌سازی مجدد'}
                        className={`p-1.5 rounded-lg cursor-pointer ${
                          item.isActive
                            ? 'text-slate-500 hover:text-rose-700 hover:bg-rose-50'
                            : 'text-emerald-700 hover:bg-emerald-50'
                        } ${FOCUS_RING}`}
                      >
                        {item.isActive ? (
                          <PowerOff className="w-3.5 h-3.5" aria-hidden="true" />
                        ) : (
                          <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {item.reviewNote && (
                    <p className="text-[11px] text-slate-600 leading-relaxed break-words bg-slate-50 border border-slate-200/70 rounded-lg px-2.5 py-1.5">
                      {item.reviewNote}
                    </p>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200/80 text-[11px] min-w-0">
                    <div>
                      <span className="text-slate-500 block mb-0.5">OEL (TWA / STEL)</span>
                      <span dir="ltr" className="font-mono tabular-nums font-medium text-slate-900">
                        {item.oelTwa !== null ? item.oelTwa : '—'}
                        {item.oelStel !== null ? ` / ${item.oelStel}` : ''}
                        {item.standardUnit && (item.oelTwa !== null || item.oelStel !== null) ? ` ${item.standardUnit}` : ''}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">شماره CAS</span>
                      <span dir="ltr" className="font-mono font-medium text-slate-900">
                        {item.casNo || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block mb-0.5">استفاده در داده‌ها</span>
                      <span className="font-medium text-slate-900 tabular-nums">
                        {toFaDigits(item.usageRiskCount)} ریسک · {toFaDigits(item.usageExposureCount)} مواجهه
                      </span>
                    </div>
                  </div>
                </div>

                <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px]">
                  <div className="text-slate-600 truncate min-w-0">
                    {item.aliases.length > 0 && (
                      <>
                        <span className="text-slate-500">مترادف‌ها ({toFaDigits(item.aliases.length)}): </span>
                        <span>{item.aliases.slice(0, 4).map((a) => a.aliasRaw).join('، ')}</span>
                      </>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedOelAgent({ id: item.id, nameFa: item.nameFa })}
                    className={`h-7 px-2.5 rounded-md border border-[#24476B]/30 bg-[#24476B]/[0.05] hover:bg-[#24476B] text-[#24476B] hover:text-white text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${FOCUS_RING}`}
                  >
                    حد رسمی ویرایش ۶
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3 pt-2 text-xs">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className={`h-9 inline-flex items-center gap-1 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer ${FOCUS_RING}`}
          >
            <ChevronRight className="w-4 h-4" />
            <span>قبلی</span>
          </button>
          <span className="text-slate-600 tabular-nums">
            صفحه <strong className="text-slate-900">{toFaDigits(page)}</strong> از{' '}
            <strong className="text-slate-900">{toFaDigits(totalPages)}</strong>
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className={`h-9 inline-flex items-center gap-1 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 disabled:opacity-40 cursor-pointer ${FOCUS_RING}`}
          >
            <span>بعدی</span>
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>
      )}
        </>
      )}

      {/* Soft Deactivate / Reactivate Inline Confirmation */}
      {pendingToggle && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl max-w-md w-full p-5 border border-slate-200 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900">
              {pendingToggle.nextActive ? 'فعال‌سازی مجدد عامل' : 'غیرفعال‌سازی عامل (بدون حذف فیزیکی)'}
            </h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              {pendingToggle.nextActive
                ? `آیا می‌خواهید عامل «${pendingToggle.item.nameFa}» دوباره فعال شود؟`
                : `عامل «${pendingToggle.item.nameFa}» حذف فیزیکی نمی‌شود و پیوند داده‌های تاریخی آن محفوظ می‌ماند؛ فقط وضعیت آن به غیرفعال تغییر می‌کند.`}
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setPendingToggle(null)}
                className="h-9 px-4 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={confirmToggleActive}
                className={`h-9 px-4 rounded-lg text-xs font-medium text-white cursor-pointer ${
                  pendingToggle.nextActive ? 'bg-[#24476B] hover:bg-[#1B365D]' : 'bg-rose-700 hover:bg-rose-800'
                }`}
              >
                تأیید
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-xl max-w-2xl w-full p-5 sm:p-6 border border-slate-200 space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="text-sm font-semibold text-slate-900">
                {editingItem ? `ویرایش عامل: ${editingItem.nameFa}` : 'ثبت عامل جدید در کاتالوگ واحد'}
              </h3>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1 rounded-md text-slate-500 hover:text-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {duplicateWarning && (
              <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                <span>{duplicateWarning}</span>
              </div>
            )}

            <form onSubmit={handleSave} className="space-y-4 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">دسته عامل *</label>
                  <select
                    value={form.category}
                    onChange={(e) => setForm({ ...form, category: e.target.value as FiveHazardCategory })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-slate-800 ${FOCUS_RING}`}
                  >
                    {CATEGORY_ORDER.map((catId) => (
                      <option key={catId} value={catId}>
                        {FIVE_CATEGORY_META[catId].shortLabel}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">زیردسته</label>
                  <input
                    type="text"
                    value={form.subcategory}
                    onChange={(e) => setForm({ ...form, subcategory: e.target.value })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-slate-800 ${FOCUS_RING}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">نام فارسی *</label>
                  <input
                    type="text"
                    required
                    value={form.nameFa}
                    onChange={(e) => setForm({ ...form, nameFa: e.target.value })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-slate-900 ${FOCUS_RING}`}
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">نام انگلیسی</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.nameEn}
                    onChange={(e) => setForm({ ...form, nameEn: e.target.value })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono text-slate-800 ${FOCUS_RING}`}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">شماره CAS</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.casNo}
                    onChange={(e) => setForm({ ...form, casNo: e.target.value })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono text-slate-800 ${FOCUS_RING}`}
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">واحد استاندارد</label>
                  <input
                    type="text"
                    dir="ltr"
                    value={form.standardUnit}
                    onChange={(e) => setForm({ ...form, standardUnit: e.target.value })}
                    placeholder="ppm / mg/m³ / dB"
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono text-slate-800 ${FOCUS_RING}`}
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">وضعیت OEL</label>
                  <select
                    value={form.oelStatus}
                    onChange={(e) => setForm({ ...form, oelStatus: e.target.value as AgentOelStatus })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-slate-800 ${FOCUS_RING}`}
                  >
                    <option value="none">ندارد</option>
                    <option value="provisional">موقت</option>
                    <option value="conflict">متعارض</option>
                    <option value="verified">تأییدشده</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-lg bg-slate-50 border border-slate-200">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">OEL TWA</label>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    value={form.oelTwa}
                    onChange={(e) => setForm({ ...form, oelTwa: e.target.value })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono ${FOCUS_RING}`}
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">OEL STEL</label>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    value={form.oelStel}
                    onChange={(e) => setForm({ ...form, oelStel: e.target.value })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono ${FOCUS_RING}`}
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">OEL C (سقف)</label>
                  <input
                    type="number"
                    step="any"
                    dir="ltr"
                    value={form.oelC}
                    onChange={(e) => setForm({ ...form, oelC: e.target.value })}
                    className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg font-mono ${FOCUS_RING}`}
                  />
                </div>
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">نام‌های مترادف (هر خط یک مترادف)</label>
                <textarea
                  rows={3}
                  value={form.aliasesText}
                  onChange={(e) => setForm({ ...form, aliasesText: e.target.value })}
                  placeholder="مثال: H2SO4&#10;اسید سولفوریک"
                  className={`w-full p-2.5 bg-white border border-slate-300 rounded-lg text-slate-800 ${FOCUS_RING}`}
                />
              </div>

              <div>
                <label className="block font-medium text-slate-700 mb-1">یادداشت بررسی کارشناسی / منبع</label>
                <input
                  type="text"
                  value={form.reviewNote}
                  onChange={(e) => setForm({ ...form, reviewNote: e.target.value })}
                  className={`w-full h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-slate-800 ${FOCUS_RING}`}
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="h-9 px-4 rounded-lg border border-slate-300 text-slate-700 font-medium hover:bg-slate-50 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={isSaving || Boolean(duplicateWarning)}
                  className={`h-9 px-5 rounded-lg bg-[#24476B] hover:bg-[#1B365D] text-white font-medium disabled:opacity-50 cursor-pointer ${FOCUS_RING}`}
                >
                  {isSaving ? 'در حال ذخیره...' : editingItem ? 'ذخیره تغییرات' : 'ثبت در کاتالوگ واحد'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {selectedOelAgent && (
        <OelAgentDetailDrawer
          agentId={selectedOelAgent.id}
          agentNameFa={selectedOelAgent.nameFa}
          onClose={() => setSelectedOelAgent(null)}
          onToast={showToast}
        />
      )}
    </div>
  );
};
