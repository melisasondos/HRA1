import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookMarked,
  CheckCircle2,
  Edit3,
  FileJson,
  Plus,
  Save,
  ShieldAlert,
  Sliders,
  ToggleLeft,
  ToggleRight,
  Upload,
} from 'lucide-react';
import type {
  ControlActionLibraryInput,
  ControlActionLibraryItem,
  ControlActionLibraryStatus,
  ControlHierarchyCode,
  ControlLevelReductionDefaultItem,
  CorrectiveActionScopeType,
  FiveHazardCategory,
} from '../../types';
import { getStoredSession } from '../../services/authService';
import {
  createControlActionLibraryApi,
  fetchControlActionLibraryApi,
  fetchControlLevelReductionDefaultsApi,
  importControlActionLibraryJsonApi,
  toggleControlActionLibraryStatusApi,
  updateControlActionLibraryApi,
  updateControlLevelReductionDefaultsApi,
} from '../../services/storageService';

const ALLOWED_LIBRARY_ROLES = new Set([
  'admin',
  'hse_manager',
  'occupational_hygienist',
]);

const CATEGORY_OPTIONS: ReadonlyArray<{ value: FiveHazardCategory; labelFa: string }> = [
  { value: 'physical', labelFa: 'فیزیکی' },
  { value: 'chemical', labelFa: 'شیمیایی' },
  { value: 'ergonomic', labelFa: 'ارگونومی' },
  { value: 'biological', labelFa: 'بیولوژیکی' },
  { value: 'psychosocial', labelFa: 'روانی-اجتماعی' },
];

const CONTROL_LEVEL_OPTIONS: ReadonlyArray<{ code: ControlHierarchyCode; labelFa: string }> = [
  { code: 'eliminate', labelFa: 'حذف خطر (Elimination)' },
  { code: 'substitute', labelFa: 'جایگزینی (Substitution)' },
  { code: 'engineering', labelFa: 'کنترل‌های مهندسی و فنی (Engineering)' },
  { code: 'administrative', labelFa: 'کنترل‌های مدیریتی و اجرایی (Administrative)' },
  { code: 'ppe', labelFa: 'تجهیزات حفاظت فردی (PPE)' },
  { code: 'monitoring', labelFa: 'پایش و اندازه‌گیری (Monitoring)' },
];

const SCOPE_OPTIONS: ReadonlyArray<{ value: CorrectiveActionScopeType; labelFa: string }> = [
  { value: 'job', labelFa: 'شغل' },
  { value: 'unit', labelFa: 'واحد' },
  { value: 'complex', labelFa: 'مجتمع' },
];

const EMPTY_FORM: ControlActionLibraryInput = {
  category: 'chemical',
  factorKey: '',
  factorName: '',
  title: '',
  description: '',
  controlLevelCode: 'engineering',
  suggestedScopeType: 'unit',
  erReduction: 1,
  hrReduction: 0,
  feasibility: 4,
  speed: 3,
  relativeCost: 3,
  referenceChapter: null,
  referenceChunkId: null,
  status: 'active',
};

const SAMPLE_IMPORT_JSON = JSON.stringify(
  [
    {
      category: 'chemical',
      factorKey: 'chem_h2s',
      factorName: 'سولفید هیدروژن (H2S)',
      title: 'نصب دتکتور ثابت سولفید هیدروژن و اینترلاک تهویه اضطراری',
      description:
        'استقرار حسگرهای ثابت H2S با آستانه هشدار اول ۵ ppm و آستانه دوم ۱۰ ppm متصل به اتاق کنترل و سیستم تخلیه اضطراری.',
      controlLevelCode: 'engineering',
      suggestedScopeType: 'unit',
      erReduction: 1,
      hrReduction: 0,
      feasibility: 4,
      speed: 3,
      relativeCost: 3,
      referenceChapter: 2,
      status: 'active',
    },
  ],
  null,
  2
);

interface LibraryAndDefaultsModalProps {
  isOpen: boolean;
  onClose: () => void;
  onChanged?: () => void;
}

export const LibraryAndDefaultsModal: React.FC<LibraryAndDefaultsModalProps> = ({
  isOpen,
  onClose,
  onChanged,
}) => {
  const [activeTab, setActiveTab] = useState<'library' | 'defaults'>('library');
  const [items, setItems] = useState<ControlActionLibraryItem[]>([]);
  const [defaultsList, setDefaultsList] = useState<ControlLevelReductionDefaultItem[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Filters
  const [categoryFilter, setCategoryFilter] = useState<'all' | FiveHazardCategory>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ControlActionLibraryStatus>('all');
  const [searchTerm, setSearchTerm] = useState('');

  // Form Add/Edit
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [formState, setFormState] = useState<ControlActionLibraryInput>(EMPTY_FORM);

  // Bulk JSON Import
  const [showImportPanel, setShowImportPanel] = useState(false);
  const [importJsonText, setImportJsonText] = useState('');

  const session = getStoredSession();
  const canManage = Boolean(session && ALLOWED_LIBRARY_ROLES.has(session.roleKey));

  const loadAll = async () => {
    setIsLoading(true);
    setFeedback(null);
    try {
      const [libItems, defaultItems] = await Promise.all([
        fetchControlActionLibraryApi(),
        fetchControlLevelReductionDefaultsApi(),
      ]);
      setItems(libItems);
      setDefaultsList(defaultItems);
    } catch (e: unknown) {
      setFeedback({
        type: 'error',
        message: e instanceof Error ? e.message : 'خطا در دریافت اطلاعات کتابخانه و جدول پیش‌فرض',
      });
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadAll();
    }
  }, [isOpen]);

  const filteredItems = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return items.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false;
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (q) {
        const hay = [
          item.title,
          item.description,
          item.factorName || 'عمومی دسته',
          item.agentCanonicalName || '',
          item.agentKey || '',
          item.factorKey || '',
          item.controlLevelLabelFa,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, categoryFilter, statusFilter, searchTerm]);

  if (!isOpen) return null;

  const openAddForm = () => {
    setEditingId(null);
    setFormState({ ...EMPTY_FORM });
    setShowForm(true);
    setShowImportPanel(false);
    setFeedback(null);
  };

  const openEditForm = (item: ControlActionLibraryItem) => {
    setEditingId(item.id);
    setFormState({
      category: item.category,
      factorKey: item.factorKey || '',
      factorName: item.factorName || '',
      title: item.title,
      description: item.description,
      controlLevelCode: item.controlLevelCode,
      suggestedScopeType: item.suggestedScopeType,
      erReduction: item.erReduction,
      hrReduction: item.hrReduction,
      feasibility: item.feasibility,
      speed: item.speed,
      relativeCost: item.relativeCost,
      referenceChapter: item.referenceChapter,
      referenceChunkId: item.referenceChunkId,
      status: item.status,
    });
    setShowForm(true);
    setShowImportPanel(false);
    setFeedback(null);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const payload: ControlActionLibraryInput = {
        ...formState,
        factorKey: formState.factorKey?.trim() ? formState.factorKey.trim() : null,
        factorName: formState.factorName?.trim() ? formState.factorName.trim() : null,
        referenceChapter:
          formState.referenceChapter !== null &&
          formState.referenceChapter !== undefined &&
          Number(formState.referenceChapter) > 0
            ? Number(formState.referenceChapter)
            : null,
        referenceChunkId:
          formState.referenceChunkId !== null &&
          formState.referenceChunkId !== undefined &&
          Number(formState.referenceChunkId) > 0
            ? Number(formState.referenceChunkId)
            : null,
      };
      if (editingId !== null) {
        const updated = await updateControlActionLibraryApi(editingId, payload);
        setItems((prev) => prev.map((r) => (r.id === editingId ? updated : r)));
        setFeedback({ type: 'success', message: 'ردیف کتابخانه با موفقیت ویرایش و در لاگ ممیزی ثبت شد.' });
      } else {
        const created = await createControlActionLibraryApi(payload);
        setItems((prev) => [created, ...prev]);
        setFeedback({ type: 'success', message: 'اقدام جدید به کتابخانه اضافه و در لاگ ممیزی ثبت شد.' });
      }
      setShowForm(false);
      setEditingId(null);
      onChanged?.();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در ذخیره ردیف کتابخانه',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleStatus = async (item: ControlActionLibraryItem) => {
    if (!canManage) return;
    const nextStatus: 'active' | 'draft' = item.status === 'active' ? 'draft' : 'active';
    setIsSaving(true);
    setFeedback(null);
    try {
      const updated = await toggleControlActionLibraryStatusApi(item.id, nextStatus);
      setItems((prev) => prev.map((r) => (r.id === item.id ? updated : r)));
      setFeedback({
        type: 'success',
        message:
          nextStatus === 'active'
            ? `ردیف «${item.title}» فعال شد.`
            : `ردیف «${item.title}» به پیش‌نویس منتقل شد.`,
      });
      onChanged?.();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در تغییر وضعیت ردیف کتابخانه',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportJsonText(reader.result);
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleSubmitBulkImport = async () => {
    if (!canManage) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const parsed = JSON.parse(importJsonText);
      const isStructured =
        parsed &&
        typeof parsed === 'object' &&
        !Array.isArray(parsed) &&
        Array.isArray((parsed as { agents?: unknown[] }).agents) &&
        Array.isArray((parsed as { actions?: unknown[] }).actions);
      const rawItems = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown[] }).items)
        ? (parsed as { items: unknown[] }).items
        : null;
      if (!isStructured && (!rawItems || rawItems.length === 0)) {
        throw new Error(
          'ساختار JSON باید دارای کلیدهای agents و actions یا آرایه‌ی غیرخالی (یا کلید items) باشد.'
        );
      }
      const res = await importControlActionLibraryJsonApi(isStructured ? parsed : rawItems);
      await loadAll();
      setShowImportPanel(false);
      setImportJsonText('');
      setFeedback({
        type: 'success',
        message: isStructured
          ? `ورود گروهی با موفقیت انجام شد: ${res.agentsUpserted.toLocaleString('fa-IR')} عامل، ${res.aliasesSynced.toLocaleString('fa-IR')} نام مترادف، ${res.inserted.toLocaleString('fa-IR')} اقدام جدید، ${res.updated.toLocaleString('fa-IR')} به‌روزرسانی و ${res.legacyDeactivated.toLocaleString('fa-IR')} اقدام قدیمی غیرفعال شد.`
          : `ورود گروهی با موفقیت انجام شد: ${res.inserted.toLocaleString('fa-IR')} مورد جدید و ${res.updated.toLocaleString('fa-IR')} مورد به‌روزرسانی شده.`,
      });
      onChanged?.();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در پردازش و ورود فایل JSON',
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateDefaultCell = (
    code: ControlHierarchyCode,
    field: 'erReduction' | 'hrReduction' | 'feasibility' | 'speed' | 'relativeCost',
    value: number
  ) => {
    setDefaultsList((prev) =>
      prev.map((row) => (row.controlLevelCode === code ? { ...row, [field]: value } : row))
    );
  };

  const handleSaveDefaults = async () => {
    if (!canManage) return;
    setIsSaving(true);
    setFeedback(null);
    try {
      const saved = await updateControlLevelReductionDefaultsApi(
        defaultsList.map((row) => ({
          controlLevelCode: row.controlLevelCode,
          erReduction: Number(row.erReduction),
          hrReduction: Number(row.hrReduction),
          feasibility: Number(row.feasibility),
          speed: Number(row.speed),
          relativeCost: Number(row.relativeCost),
        }))
      );
      setDefaultsList(saved);
      setFeedback({
        type: 'success',
        message: 'جدول کاهش ریسک پیش‌فرض سطوح کنترل ذخیره و در لاگ ممیزی ثبت شد.',
      });
      onChanged?.();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در ذخیره جدول کاهش پیش‌فرض',
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-3xl max-w-5xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[92vh] overflow-y-auto">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
          <div className="flex items-center gap-2">
            <BookMarked className="w-5 h-5 text-indigo-700" />
            <div>
              <h2 className="text-base font-black text-slate-900">
                مدیریت کتابخانه اقدامات کنترلی و جدول کاهش پیش‌فرض
              </h2>
              <p className="text-[11px] text-slate-500">
                موتور پیشنهاد کاملاً آفلاین بدون نیاز به اینترنت و مدل زبانی
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700 font-bold text-sm cursor-pointer px-2 py-1"
          >
            ✕
          </button>
        </div>

        {/* RBAC Info Banner */}
        {!canManage && (
          <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-bold flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
            <span>
              حالت فقط‌خواندنی: فقط نقش‌های «مدیر سیستم»، «رئیس امور HSE» و «کارشناس بهداشت حرفه‌ای» مجاز به ویرایش یا ورود گروهی هستند.
            </span>
          </div>
        )}

        {/* Feedback */}
        {feedback && (
          <div
            className={`p-3 rounded-2xl border text-xs font-bold flex items-center gap-2 ${
              feedback.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Tabs */}
        <div className="flex flex-wrap items-center gap-2 p-1.5 rounded-2xl bg-slate-100 border border-slate-200 w-fit">
          <button
            type="button"
            onClick={() => setActiveTab('library')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              activeTab === 'library'
                ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BookMarked className="w-3.5 h-3.5" />
            <span>کتابخانه اقدامات ({items.length.toLocaleString('fa-IR')})</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('defaults')}
            className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold cursor-pointer ${
              activeTab === 'defaults'
                ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sliders className="w-3.5 h-3.5" />
            <span>جدول کاهش ریسک پیش‌فرض سطوح کنترل</span>
          </button>
        </div>

        {/* TAB 1: CONTROL ACTION LIBRARY */}
        {activeTab === 'library' && (
          <div className="space-y-4">
            {/* Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[260px]">
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="جستجو در عنوان، شرح یا عامل..."
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs flex-1 min-w-[180px]"
                />
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value as 'all' | FiveHazardCategory)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                >
                  <option value="all">همه دسته‌ها</option>
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.labelFa}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value as 'all' | ControlActionLibraryStatus)}
                  className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold"
                >
                  <option value="all">همه وضعیت‌ها</option>
                  <option value="active">فعال</option>
                  <option value="draft">پیش‌نویس</option>
                  <option value="inactive">غیرفعال (قدیمی)</option>
                </select>
              </div>

              {canManage && (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setShowImportPanel((v) => !v);
                      setShowForm(false);
                    }}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-bold text-xs cursor-pointer"
                  >
                    <FileJson className="w-3.5 h-3.5" />
                    <span>ورود گروهی JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={openAddForm}
                    className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>افزودن اقدام به کتابخانه</span>
                  </button>
                </div>
              )}
            </div>

            {/* Bulk JSON Import Panel */}
            {showImportPanel && canManage && (
              <div className="p-4 rounded-2xl bg-indigo-50/50 border border-indigo-200 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-black text-indigo-950">
                    ورود گروهی اقدامات از فایل یا متن JSON
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setImportJsonText(SAMPLE_IMPORT_JSON)}
                      className="px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-800 font-bold text-[11px] cursor-pointer"
                    >
                      درج نمونه JSON
                    </button>
                    <label className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-indigo-200 text-indigo-800 font-bold text-[11px] cursor-pointer">
                      <Upload className="w-3.5 h-3.5" />
                      <span>انتخاب فایل .json</span>
                      <input
                        type="file"
                        accept=".json,application/json"
                        onChange={handleFileImport}
                        className="hidden"
                      />
                    </label>
                  </div>
                </div>
                <textarea
                  rows={6}
                  dir="ltr"
                  value={importJsonText}
                  onChange={(e) => setImportJsonText(e.target.value)}
                  placeholder='[{"category":"chemical","factorName":"بنزن","title":"...","description":"...","controlLevelCode":"engineering"}]'
                  className="w-full p-2.5 rounded-xl border border-indigo-200 bg-white font-mono text-[11px]"
                />
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowImportPanel(false)}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="button"
                    disabled={isSaving || !importJsonText.trim()}
                    onClick={handleSubmitBulkImport}
                    className="px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black cursor-pointer disabled:opacity-50"
                  >
                    {isSaving ? 'در حال ورود...' : 'اجرای ورود گروهی'}
                  </button>
                </div>
              </div>
            )}

            {/* Add/Edit Inline Form */}
            {showForm && canManage && (
              <form
                onSubmit={handleSaveForm}
                className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs"
              >
                <div className="flex items-center justify-between">
                  <h3 className="font-black text-slate-900">
                    {editingId !== null ? `ویرایش ردیف #${editingId}` : 'افزودن ردیف جدید به کتابخانه'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => {
                      setShowForm(false);
                      setEditingId(null);
                    }}
                    className="text-slate-500 hover:text-slate-800 font-bold cursor-pointer"
                  >
                    بستن
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">دسته عامل زیان‌آور *</label>
                    <select
                      value={formState.category}
                      onChange={(e) =>
                        setFormState({ ...formState, category: e.target.value as FiveHazardCategory })
                      }
                      className="w-full p-2 rounded-xl border border-slate-200 bg-white font-bold"
                    >
                      {CATEGORY_OPTIONS.map((c) => (
                        <option key={c.value} value={c.value}>
                          {c.labelFa}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">نام عامل (خالی = اقدام عمومی دسته)</label>
                    <input
                      type="text"
                      value={formState.factorName || ''}
                      onChange={(e) => setFormState({ ...formState, factorName: e.target.value })}
                      placeholder="مثلاً صدا، بنزن (یا خالی بگذارید)"
                      className="w-full p-2 rounded-xl border border-slate-200 bg-white"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">کد عامل (اختیاری)</label>
                    <input
                      type="text"
                      dir="ltr"
                      value={formState.factorKey || ''}
                      onChange={(e) => setFormState({ ...formState, factorKey: e.target.value })}
                      placeholder="مثلاً physical::phy_noise"
                      className="w-full p-2 rounded-xl border border-slate-200 bg-white font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block font-bold text-slate-700 mb-1">عنوان اقدام کنترلی *</label>
                    <input
                      type="text"
                      required
                      value={formState.title}
                      onChange={(e) => setFormState({ ...formState, title: e.target.value })}
                      className="w-full p-2 rounded-xl border border-slate-200 bg-white font-bold"
                    />
                  </div>
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">سطح کنترل *</label>
                    <select
                      value={formState.controlLevelCode}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          controlLevelCode: e.target.value as ControlHierarchyCode,
                        })
                      }
                      className="w-full p-2 rounded-xl border border-slate-200 bg-white font-bold"
                    >
                      {CONTROL_LEVEL_OPTIONS.map((opt) => (
                        <option key={opt.code} value={opt.code}>
                          {opt.labelFa}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">شرح اجرایی اقدام *</label>
                  <textarea
                    rows={2}
                    required
                    value={formState.description}
                    onChange={(e) => setFormState({ ...formState, description: e.target.value })}
                    className="w-full p-2 rounded-xl border border-slate-200 bg-white"
                  />
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-6 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">دامنه</label>
                    <select
                      value={formState.suggestedScopeType || 'unit'}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          suggestedScopeType: e.target.value as CorrectiveActionScopeType,
                        })
                      }
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-bold"
                    >
                      {SCOPE_OPTIONS.map((s) => (
                        <option key={s.value} value={s.value}>
                          {s.labelFa}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">کاهش ER (۰..۳)</label>
                    <input
                      type="number"
                      min={0}
                      max={3}
                      value={formState.erReduction ?? 1}
                      onChange={(e) => setFormState({ ...formState, erReduction: Number(e.target.value) })}
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">کاهش HR (۰..۲)</label>
                    <input
                      type="number"
                      min={0}
                      max={2}
                      value={formState.hrReduction ?? 0}
                      onChange={(e) => setFormState({ ...formState, hrReduction: Number(e.target.value) })}
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">امکان‌پذیری (۱..۵)</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={formState.feasibility ?? 4}
                      onChange={(e) => setFormState({ ...formState, feasibility: Number(e.target.value) })}
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">سرعت (۱..۵)</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={formState.speed ?? 3}
                      onChange={(e) => setFormState({ ...formState, speed: Number(e.target.value) })}
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">هزینه نسبی (۱..۵)</label>
                    <input
                      type="number"
                      min={1}
                      max={5}
                      value={formState.relativeCost ?? 3}
                      onChange={(e) => setFormState({ ...formState, relativeCost: Number(e.target.value) })}
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">شماره فصل کتاب (اختیاری)</label>
                    <input
                      type="number"
                      min={1}
                      max={16}
                      value={formState.referenceChapter ?? ''}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          referenceChapter: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">شناسه بند کتاب (اختیاری)</label>
                    <input
                      type="number"
                      min={1}
                      value={formState.referenceChunkId ?? ''}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          referenceChunkId: e.target.value ? Number(e.target.value) : null,
                        })
                      }
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">وضعیت</label>
                    <select
                      value={formState.status || 'active'}
                      onChange={(e) =>
                        setFormState({
                          ...formState,
                          status:
                            e.target.value === 'inactive'
                              ? 'inactive'
                              : e.target.value === 'draft'
                              ? 'draft'
                              : 'active',
                        })
                      }
                      className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-bold"
                    >
                      <option value="active">فعال (Active)</option>
                      <option value="draft">پیش‌نویس (Draft)</option>
                      <option value="inactive">غیرفعال (Inactive)</option>
                    </select>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setShowForm(false);
                      setEditingId(null);
                    }}
                    className="px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold cursor-pointer"
                  >
                    انصراف
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'در حال ذخیره...' : 'ذخیره ردیف'}</span>
                  </button>
                </div>
              </form>
            )}

            {/* Library Items List */}
            {isLoading && items.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500">در حال بارگذاری کتابخانه اقدامات...</div>
            ) : filteredItems.length === 0 ? (
              <div className="p-8 text-center text-xs text-slate-500 border border-slate-200 rounded-2xl bg-slate-50">
                هیچ ردیفی در کتابخانه با این فیلترها یافت نشد.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                {filteredItems.map((item) => {
                  const catLabel =
                    CATEGORY_OPTIONS.find((c) => c.value === item.category)?.labelFa || item.category;
                  return (
                    <div
                      key={item.id}
                      className={`p-3.5 text-xs space-y-1.5 ${
                        item.status !== 'active' ? 'bg-slate-50 opacity-75' : 'bg-white'
                      }`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="space-y-1 min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 font-bold text-slate-800">
                              {catLabel}
                            </span>
                            <span className="px-2 py-0.5 rounded-lg bg-cyan-50 border border-cyan-200 font-bold text-cyan-900">
                              {item.agentCanonicalName || item.factorName || 'عمومی دسته'}
                            </span>
                            {item.agentKey && (
                              <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 font-mono text-[10px] text-slate-600">
                                {item.agentKey}
                              </span>
                            )}
                            <span className="px-2 py-0.5 rounded-lg bg-indigo-50 border border-indigo-200 font-bold text-indigo-900">
                              {item.controlLevelLabelFa}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-lg border font-bold ${
                                item.status === 'active'
                                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                                  : item.status === 'inactive'
                                  ? 'bg-rose-50 border-rose-200 text-rose-800'
                                  : 'bg-slate-200 border-slate-300 text-slate-700'
                              }`}
                            >
                              {item.status === 'active'
                                ? 'فعال'
                                : item.status === 'inactive'
                                ? 'غیرفعال'
                                : 'پیش‌نویس'}
                            </span>
                            {item.referenceChapter && (
                              <span className="text-slate-500 font-mono">
                                فصل {item.referenceChapter}
                                {item.referenceChunkId ? ` · #${item.referenceChunkId}` : ''}
                              </span>
                            )}
                          </div>
                          <h4 className="font-black text-slate-900">{item.title}</h4>
                          <p className="text-[11px] text-slate-600 leading-relaxed">
                            {item.description}
                          </p>
                          <div className="text-[10px] font-mono text-slate-500 tabular-nums">
                            ΔER={item.erReduction} · ΔHR={item.hrReduction} · امکان‌پذیری={item.feasibility} · سرعت={item.speed} · هزینه={item.relativeCost}
                          </div>
                        </div>

                        {canManage && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => openEditForm(item)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
                            >
                              <Edit3 className="w-3 h-3" />
                              <span>ویرایش</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSaving}
                              onClick={() => handleToggleStatus(item)}
                              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                            >
                              {item.status === 'active' ? (
                                <>
                                  <ToggleLeft className="w-3.5 h-3.5 text-amber-600" />
                                  <span>غیرفعال</span>
                                </>
                              ) : (
                                <>
                                  <ToggleRight className="w-3.5 h-3.5 text-emerald-600" />
                                  <span>فعال‌سازی</span>
                                </>
                              )}
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 2: CONTROL LEVEL REDUCTION DEFAULTS */}
        {activeTab === 'defaults' && (
          <div className="space-y-4 text-xs">
            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700">
              این مقادیر برای برآورد پیش‌فرض کاهش ER/HR و معیارهای رتبه‌بندی MCDM (امکان‌پذیری، سرعت، هزینه نسبی) هنگامی که اقدام کتابخانه یا شناسه ریسک عدد اختصاصی ندارد به کار می‌روند. کاهش ریسک در سطوح بالاتر سلسله‌مراتب باید همیشه بزرگ‌تر یا مساوی سطوح پایین‌تر باشد (حذف ≥ جایگزینی ≥ مهندسی ≥ مدیریتی ≥ PPE ≥ پایش).
            </div>

            <div className="overflow-x-auto border border-slate-200 rounded-2xl">
              <table className="w-full text-right border-collapse">
                <thead className="bg-slate-100 text-slate-700 text-[11px]">
                  <tr>
                    <th className="p-3 font-black">سطح کنترل</th>
                    <th className="p-3 font-black">کاهش ER (۰..۳)</th>
                    <th className="p-3 font-black">کاهش HR (۰..۲)</th>
                    <th className="p-3 font-black">امکان‌پذیری (۱..۵)</th>
                    <th className="p-3 font-black">سرعت اجرا (۱..۵)</th>
                    <th className="p-3 font-black">هزینه نسبی (۱..۵)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {defaultsList.map((row) => (
                    <tr key={row.controlLevelCode} className="bg-white">
                      <td className="p-3 font-bold text-slate-900">
                        <div>{row.labelFa}</div>
                        <span className="font-mono text-[10px] text-slate-500">
                          {row.controlLevelCode}
                        </span>
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          min={0}
                          max={3}
                          disabled={!canManage}
                          value={row.erReduction}
                          onChange={(e) =>
                            handleUpdateDefaultCell(
                              row.controlLevelCode,
                              'erReduction',
                              Number(e.target.value)
                            )
                          }
                          className="w-20 p-1.5 rounded-lg border border-slate-200 font-mono text-center disabled:bg-slate-100"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          min={0}
                          max={2}
                          disabled={!canManage}
                          value={row.hrReduction}
                          onChange={(e) =>
                            handleUpdateDefaultCell(
                              row.controlLevelCode,
                              'hrReduction',
                              Number(e.target.value)
                            )
                          }
                          className="w-20 p-1.5 rounded-lg border border-slate-200 font-mono text-center disabled:bg-slate-100"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          min={1}
                          max={5}
                          disabled={!canManage}
                          value={row.feasibility}
                          onChange={(e) =>
                            handleUpdateDefaultCell(
                              row.controlLevelCode,
                              'feasibility',
                              Number(e.target.value)
                            )
                          }
                          className="w-20 p-1.5 rounded-lg border border-slate-200 font-mono text-center disabled:bg-slate-100"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          min={1}
                          max={5}
                          disabled={!canManage}
                          value={row.speed}
                          onChange={(e) =>
                            handleUpdateDefaultCell(
                              row.controlLevelCode,
                              'speed',
                              Number(e.target.value)
                            )
                          }
                          className="w-20 p-1.5 rounded-lg border border-slate-200 font-mono text-center disabled:bg-slate-100"
                        />
                      </td>
                      <td className="p-2.5">
                        <input
                          type="number"
                          min={1}
                          max={5}
                          disabled={!canManage}
                          value={row.relativeCost}
                          onChange={(e) =>
                            handleUpdateDefaultCell(
                              row.controlLevelCode,
                              'relativeCost',
                              Number(e.target.value)
                            )
                          }
                          className="w-20 p-1.5 rounded-lg border border-slate-200 font-mono text-center disabled:bg-slate-100"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {canManage && (
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={handleSaveDefaults}
                  className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{isSaving ? 'در حال ذخیره...' : 'ذخیره جدول کاهش پیش‌فرض'}</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
