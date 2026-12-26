import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  Plus,
  Pencil,
  Trash2,
  Save,
  FileText,
  Layers,
  Check,
  AlertCircle,
  X,
  Search,
  Loader2,
  ClipboardList,
  ShieldAlert,
  History
} from 'lucide-react';
import {
  ActivityExposureItem,
  ExposureComplexItem,
  ExposureJobActivity,
  ExposureJobItem,
  ExposureUnitItem,
  FiveHazardCategory,
  JobCohraWorksheetData
} from '../types';
import {
  CATEGORY_LABELS,
  COHRA_EXPOSURE_CATALOG,
  computeJobUnionExposures,
  createInitialJobWorksheet,
  FIVE_CATEGORIES_ORDER
} from '../db/cohraExposureCatalog';
import { saveJobActivitiesAndCohra } from '../services/jobExposureService';
import { fetchAgentCatalog } from '../services/agentCatalogApiService';
import { EditableJobCohraWorksheet } from './EditableJobCohraWorksheet';
import { JobChangeHistoryModal } from './JobChangeHistoryModal';

interface JobDetailExposurePageProps {
  complex: ExposureComplexItem;
  unit: ExposureUnitItem;
  job: ExposureJobItem;
  onJobUpdated: (updatedJob: ExposureJobItem) => void;
  onBackToJobsList: () => void;
}

const toFaNum = (n: number | string) =>
  String(n).replace(/\d/g, d => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

const TASK_TYPES: Array<ExposureJobActivity['taskType']> = ['روتین', 'غیرروتین', 'اضطراری'];
const FREQUENCIES: Array<ExposureJobActivity['frequency']> = [
  'مداوم',
  'روزانه',
  'هفتگی',
  'دوره‌ای / تعمیراتی'
];

export const JobDetailExposurePage: React.FC<JobDetailExposurePageProps> = ({
  complex,
  unit,
  job,
  onJobUpdated,
  onBackToJobsList
}) => {
  const [activeView, setActiveView] = useState<'activities' | 'worksheet'>('activities');
  const [activities, setActivities] = useState<ExposureJobActivity[]>(
    () => (Array.isArray(job.activities) ? job.activities : [])
  );
  const [worksheet, setWorksheet] = useState<JobCohraWorksheetData>(() =>
    createInitialJobWorksheet(job)
  );
  const [selectedActivityId, setSelectedActivityId] = useState<string>(
    () => (job.activities && job.activities[0]?.id) || ''
  );
  const [activeCategoryFilter, setActiveCategoryFilter] = useState<FiveHazardCategory | 'all'>('all');

  const [saving, setSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [toast, setToast] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [unsavedLeaveConfirm, setUnsavedLeaveConfirm] = useState(false);
  const [historyModalOpen, setHistoryModalOpen] = useState(false);

  // Activity Modal
  const [activityModal, setActivityModal] = useState<{
    open: boolean;
    editingId?: string;
    title: string;
    taskType: ExposureJobActivity['taskType'];
    frequency: ExposureJobActivity['frequency'];
    durationMinutes: number;
    description: string;
  }>({
    open: false,
    title: '',
    taskType: 'روتین',
    frequency: 'روزانه',
    durationMinutes: 120,
    description: ''
  });

  // Exposure Item Modal (per activity)
  const [exposureModal, setExposureModal] = useState<{
    open: boolean;
    editingId?: string;
    category: FiveHazardCategory;
    mode: 'catalog' | 'custom';
    catalogKey: string;
    catalogSearch: string;
    agentName: string;
    unit: string;
    sourceOrDetails: string;
    consequence: string;
    exposureDurationText: string;
    exposureAmount: string;
    oelLimit: string;
    evaluation: string;
    existingControls: string;
    requiredControls: string;
    needsReview: boolean;
    isCustomAgent?: boolean;
    metadata?: Record<string, unknown>;
  }>({
    open: false,
    category: 'physical',
    mode: 'catalog',
    catalogKey: '',
    catalogSearch: '',
    agentName: '',
    unit: '',
    sourceOrDetails: '',
    consequence: '',
    exposureDurationText: '',
    exposureAmount: '',
    oelLimit: '',
    evaluation: '',
    existingControls: '',
    requiredControls: '',
    needsReview: false
  });

  // Confirm delete activity
  const [deleteConfirm, setDeleteConfirm] = useState<{
    kind: 'activity' | 'exposure';
    id: string;
    label: string;
  } | null>(null);

  const selectedActivity = useMemo(
    () => activities.find(a => a.id === selectedActivityId) || activities[0] || null,
    [activities, selectedActivityId]
  );

  // Compute live union across all activities of this job
  const unionedByCategory = useMemo(
    () => computeJobUnionExposures(activities, worksheet.rowsByKey),
    [activities, worksheet.rowsByKey]
  );

  const totalUnionedExposures = useMemo(
    () =>
      FIVE_CATEGORIES_ORDER.reduce(
        (sum, cat) => sum + unionedByCategory[cat].length,
        0
      ),
    [unionedByCategory]
  );

  const showNotice = (type: 'success' | 'error', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast(prev => (prev?.text === text ? null : prev));
    }, 4500);
  };

  const handlePersistAll = async (goBackAfter = false) => {
    setSaving(true);
    try {
      const updatedJob = await saveJobActivitiesAndCohra(job.id, activities, {
        ...worksheet,
        updatedAt: new Date().toISOString()
      });
      onJobUpdated(updatedJob);
      setHasUnsavedChanges(false);
      showNotice('success', `فعالیت‌ها، مواجهه‌های پنج‌گانه و کاربرگ COHRA شغل «${job.title}» با موفقیت ذخیره شد.`);
      if (goBackAfter) {
        onBackToJobsList();
      }
    } catch (err: any) {
      showNotice('error', err.message || 'خطا در ذخیره‌سازی اطلاعات شغل');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestBack = () => {
    if (hasUnsavedChanges) {
      setUnsavedLeaveConfirm(true);
    } else {
      onBackToJobsList();
    }
  };

  // Activity Modal Handlers
  const openCreateActivity = () => {
    setActivityModal({
      open: true,
      editingId: undefined,
      title: '',
      taskType: 'روتین',
      frequency: 'روزانه',
      durationMinutes: 120,
      description: ''
    });
  };

  const openEditActivity = (act: ExposureJobActivity) => {
    setActivityModal({
      open: true,
      editingId: act.id,
      title: act.title,
      taskType: act.taskType,
      frequency: act.frequency,
      durationMinutes: act.durationMinutes,
      description: act.description || ''
    });
  };

  const handleSaveActivity = (e: React.FormEvent) => {
    e.preventDefault();
    const cleanTitle = activityModal.title.trim();
    if (!cleanTitle) return;

    const now = new Date().toISOString();
    if (activityModal.editingId) {
      setActivities(prev =>
        prev.map(a =>
          a.id === activityModal.editingId
            ? {
                ...a,
                title: cleanTitle,
                taskType: activityModal.taskType,
                frequency: activityModal.frequency,
                durationMinutes: Math.max(5, Number(activityModal.durationMinutes) || 60),
                description: activityModal.description.trim(),
                updatedAt: now
              }
            : a
        )
      );
      showNotice('success', `فعالیت «${cleanTitle}» ویرایش شد.`);
    } else {
      const newId = `ACT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`;
      const created: ExposureJobActivity = {
        id: newId,
        title: cleanTitle,
        taskType: activityModal.taskType,
        frequency: activityModal.frequency,
        durationMinutes: Math.max(5, Number(activityModal.durationMinutes) || 60),
        description: activityModal.description.trim(),
        exposures: [],
        createdAt: now,
        updatedAt: now
      };
      setActivities(prev => [...prev, created]);
      setSelectedActivityId(newId);
      showNotice('success', `فعالیت «${cleanTitle}» اضافه شد.`);
    }
    setHasUnsavedChanges(true);
    setActivityModal(prev => ({ ...prev, open: false }));
  };

  const [unifiedCatalog, setUnifiedCatalog] = useState(COHRA_EXPOSURE_CATALOG);

  useEffect(() => {
    let active = true;
    fetchAgentCatalog({ inUseOnly: false, pageSize: 200 })
      .then((res) => {
        if (!active || !res.items?.length) return;
        const baseByKey = new Map(COHRA_EXPOSURE_CATALOG.map((item) => [item.catalogKey, item]));
        const merged = [...COHRA_EXPOSURE_CATALOG];
        const existingNorms = new Set(COHRA_EXPOSURE_CATALOG.map((c) => `${c.category}::${c.name.trim().toLowerCase()}`));
        for (const dto of res.items) {
          const normKey = `${dto.category}::${dto.nameFa.trim().toLowerCase()}`;
          if (baseByKey.has(dto.id) || existingNorms.has(normKey)) continue;
          existingNorms.add(normKey);
          merged.push({
            catalogKey: dto.id,
            category: dto.category,
            name: dto.nameFa,
            unit: dto.standardUnit || undefined,
            defaultConsequence: dto.reviewNote || '',
            defaults: {
              unit: dto.standardUnit || undefined,
              oelTwa: dto.oelTwa !== null ? String(dto.oelTwa) : '',
              consequence: dto.reviewNote || ''
            }
          });
        }
        setUnifiedCatalog(merged);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Exposure Modal Handlers
  const catalogForModalCategory = useMemo(() => {
    const q = exposureModal.catalogSearch.trim().toLowerCase();
    return unifiedCatalog.filter(
      item =>
        item.category === exposureModal.category &&
        (!q ||
          item.name.toLowerCase().includes(q) ||
          item.defaultConsequence.toLowerCase().includes(q))
    );
  }, [unifiedCatalog, exposureModal.category, exposureModal.catalogSearch]);

  const openCreateExposure = (preferredCategory?: FiveHazardCategory) => {
    if (!selectedActivity) return;
    const cat: FiveHazardCategory =
      preferredCategory ||
      (activeCategoryFilter !== 'all' ? activeCategoryFilter : 'physical');
    const firstCatalog = COHRA_EXPOSURE_CATALOG.find(c => c.category === cat);
    setExposureModal({
      open: true,
      editingId: undefined,
      category: cat,
      mode: 'catalog',
      catalogKey: firstCatalog?.catalogKey || '',
      catalogSearch: '',
      agentName: firstCatalog?.name || '',
      unit: firstCatalog?.unit || '',
      sourceOrDetails: '',
      consequence: firstCatalog?.defaultConsequence || '',
      exposureDurationText: '',
      exposureAmount: '',
      oelLimit: '',
      evaluation: '',
      existingControls: '',
      requiredControls: '',
      needsReview: false
    });
  };

  const openEditExposure = (exp: ActivityExposureItem) => {
    setExposureModal({
      open: true,
      editingId: exp.id,
      category: exp.category,
      mode: exp.catalogKey ? 'catalog' : 'custom',
      catalogKey: exp.catalogKey || '',
      catalogSearch: '',
      agentName: exp.agentName,
      unit: exp.unit || '',
      sourceOrDetails: exp.sourceOrDetails || '',
      consequence: exp.consequence || '',
      exposureDurationText: exp.exposureDurationText || '',
      exposureAmount: exp.exposureAmount || '',
      oelLimit: exp.oelLimit || '',
      evaluation: exp.evaluation || '',
      existingControls: exp.existingControls || '',
      requiredControls: exp.requiredControls || '',
      needsReview: Boolean(exp.needsReview),
      isCustomAgent: exp.isCustomAgent,
      metadata: exp.metadata
    });
  };

  const handleCategoryChangeInModal = (nextCat: FiveHazardCategory) => {
    const firstCatalog = COHRA_EXPOSURE_CATALOG.find(c => c.category === nextCat);
    setExposureModal(prev => ({
      ...prev,
      category: nextCat,
      catalogSearch: '',
      catalogKey: prev.mode === 'catalog' ? firstCatalog?.catalogKey || '' : '',
      agentName: prev.mode === 'catalog' ? firstCatalog?.name || '' : prev.agentName,
      unit: prev.mode === 'catalog' ? firstCatalog?.unit || '' : '',
      consequence: prev.mode === 'catalog' ? firstCatalog?.defaultConsequence || '' : prev.consequence
    }));
  };

  const handleSaveExposure = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedActivity) return;

    const cleanName = exposureModal.agentName.trim();
    if (!cleanName) return;

    const expPayload: ActivityExposureItem = {
      id:
        exposureModal.editingId ||
        `EXP-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
      category: exposureModal.category,
      catalogKey:
        exposureModal.mode === 'catalog' && exposureModal.catalogKey
          ? exposureModal.catalogKey
          : undefined,
      agentName: cleanName,
      unit: exposureModal.unit.trim() || undefined,
      sourceOrDetails: exposureModal.sourceOrDetails.trim() || undefined,
      consequence: exposureModal.consequence.trim() || undefined,
      exposureDurationText: exposureModal.exposureDurationText.trim() || undefined,
      exposureAmount: exposureModal.exposureAmount.trim() || undefined,
      oelLimit: exposureModal.oelLimit.trim() || undefined,
      evaluation: exposureModal.evaluation.trim() || undefined,
      existingControls: exposureModal.existingControls.trim() || undefined,
      requiredControls: exposureModal.requiredControls.trim() || undefined,
      needsReview: exposureModal.needsReview,
      isCustomAgent: exposureModal.mode === 'custom' ? exposureModal.isCustomAgent ?? true : false,
      metadata: exposureModal.metadata
    };

    setActivities(prev =>
      prev.map(act => {
        if (act.id !== selectedActivity.id) return act;
        const currentExps = act.exposures || [];
        const nextExps = exposureModal.editingId
          ? currentExps.map(item => (item.id === exposureModal.editingId ? expPayload : item))
          : [...currentExps, expPayload];
        return {
          ...act,
          exposures: nextExps,
          updatedAt: new Date().toISOString()
        };
      })
    );

    setHasUnsavedChanges(true);
    setExposureModal(prev => ({ ...prev, open: false }));
    showNotice(
      'success',
      exposureModal.editingId
        ? `مواجهه «${cleanName}» ویرایش شد.`
        : `مواجهه «${cleanName}» به فعالیت «${selectedActivity.title}» اضافه شد.`
    );
  };

  const handleExecuteDelete = () => {
    if (!deleteConfirm) return;
    if (deleteConfirm.kind === 'activity') {
      const remaining = activities.filter(a => a.id !== deleteConfirm.id);
      setActivities(remaining);
      if (selectedActivity?.id === deleteConfirm.id) {
        setSelectedActivityId(remaining[0]?.id || '');
      }
      showNotice('success', `فعالیت «${deleteConfirm.label}» حذف شد.`);
    } else if (deleteConfirm.kind === 'exposure' && selectedActivity) {
      setActivities(prev =>
        prev.map(act =>
          act.id === selectedActivity.id
            ? {
                ...act,
                exposures: (act.exposures || []).filter(e => e.id !== deleteConfirm.id),
                updatedAt: new Date().toISOString()
              }
            : act
        )
      );
      showNotice('success', `مواجهه «${deleteConfirm.label}» از این فعالیت حذف شد.`);
    }
    setHasUnsavedChanges(true);
    setDeleteConfirm(null);
  };

  const selectedExposuresFiltered = useMemo(() => {
    if (!selectedActivity) return [];
    const list = selectedActivity.exposures || [];
    if (activeCategoryFilter === 'all') return list;
    return list.filter(e => e.category === activeCategoryFilter);
  }, [selectedActivity, activeCategoryFilter]);

  return (
    <div className="space-y-4 pb-10 text-right animate-fadeIn">
      {/* ================================================================= */}
      {/* TOP JOB HEADER (Complex Name, Unit Name, Job Name + Global Save)   */}
      {/* ================================================================= */}
      <div className="no-print bg-white rounded-2xl border border-slate-200 p-4 sm:p-5 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-2 min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-bold text-slate-500">
              <span>مجتمع: <strong className="text-slate-900">{complex.name}</strong></span>
              <span aria-hidden="true">/</span>
              <span>واحد: <strong className="text-slate-900">{unit.name}</strong></span>
              {job.roleType && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{job.roleType}</span>
                </>
              )}
              {job.workType && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{job.workType}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{toFaNum(job.workerCount || 1)} نفر</span>
            </div>

            <h1 className="text-lg sm:text-xl font-black text-slate-900">
              {job.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setHistoryModalOpen(true)}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <History className="w-3.5 h-3.5 text-[#06556c]" />
              <span>مشاهده سوابق</span>
            </button>

            <button
              type="button"
              onClick={handleRequestBack}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white hover:bg-slate-50 text-slate-800 border border-slate-300 text-xs font-bold transition cursor-pointer whitespace-nowrap"
            >
              <ArrowRight className="w-3.5 h-3.5 text-slate-600" />
              <span>بازگشت به لیست مشاغل</span>
            </button>

            <button
              type="button"
              disabled={saving}
              onClick={() => handlePersistAll(false)}
              className={`flex items-center gap-1.5 px-4 py-2 rounded-xl text-white text-xs font-bold transition cursor-pointer disabled:opacity-50 whitespace-nowrap ${
                hasUnsavedChanges
                  ? 'bg-[#06556c] hover:bg-[#054558] ring-2 ring-[#06556c]/25'
                  : 'bg-slate-800 hover:bg-slate-900'
              }`}
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>
                {saving
                  ? 'در حال ذخیره...'
                  : hasUnsavedChanges
                  ? 'ذخیره نهایی تغییرات*'
                  : 'ذخیره فعالیت‌ها و کاربرگ'}
              </span>
            </button>
          </div>
        </div>

        {/* Navigation Segmented Switcher */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-100">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl">
            <button
              type="button"
              onClick={() => setActiveView('activities')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeView === 'activities'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-[#06556c]" />
              <span>۱. فعالیت‌ها و مواجهه‌های پنج‌گانه ({toFaNum(activities.length)})</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveView('worksheet')}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-bold transition cursor-pointer whitespace-nowrap ${
                activeView === 'worksheet'
                  ? 'bg-white text-slate-900 shadow-2xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-3.5 h-3.5 text-[#06556c]" />
              <span>۲. کاربرگ رسمی COHRA شغل ({toFaNum(totalUnionedExposures)} مورد اجتماع)</span>
            </button>
          </div>

          <div className="text-[11px] font-bold text-slate-500 tabular-nums">
            فیزیکی: {toFaNum(unionedByCategory.physical.length)} · شیمیایی: {toFaNum(unionedByCategory.chemical.length)} · ارگونومی: {toFaNum(unionedByCategory.ergonomic.length)} · بیولوژیکی: {toFaNum(unionedByCategory.biological.length)} · استرس: {toFaNum(unionedByCategory.psychosocial.length)}
          </div>
        </div>
      </div>

      {/* Inline Toast Feedback */}
      {toast && (
        <div
          className={`no-print flex items-center justify-between gap-3 px-4 py-2.5 rounded-xl border text-xs font-bold ${
            toast.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === 'success' ? (
              <Check className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{toast.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-500 hover:text-slate-800 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: ACTIVITIES & PER-ACTIVITY 5-CATEGORY EXPOSURES             */}
      {/* ================================================================= */}
      {activeView === 'activities' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
          {/* RIGHT PANEL (4 cols): Job Activities List */}
          <section className="lg:col-span-4 bg-white rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-100 flex items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-black text-slate-900">فعالیت‌های این شغل</h2>
                <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                  {toFaNum(activities.length)} فعالیت تعریف‌شده
                </span>
              </div>

              <button
                type="button"
                onClick={openCreateActivity}
                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold transition cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>فعالیت جدید</span>
              </button>
            </div>

            <div className="p-3 space-y-2.5 overflow-y-auto max-h-[600px] flex-1">
              {activities.length === 0 ? (
                <div className="text-center py-12 px-4 space-y-3">
                  <ClipboardList className="w-8 h-8 text-slate-300 mx-auto" />
                  <p className="text-xs font-bold text-slate-600">
                    هنوز فعالیتی برای «{job.title}» ثبت نشده است.
                  </p>
                  <button
                    type="button"
                    onClick={openCreateActivity}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>تعریف اولین فعالیت</span>
                  </button>
                </div>
              ) : (
                activities.map((act, idx) => {
                  const isSelected = selectedActivity?.id === act.id;
                  const expCount = act.exposures?.length || 0;
                  return (
                    <div
                      key={act.id}
                      onClick={() => setSelectedActivityId(act.id)}
                      className={`rounded-xl p-3.5 border transition cursor-pointer space-y-2 ${
                        isSelected
                          ? 'bg-sky-50/70 border-[#06556c]'
                          : 'bg-white border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-black text-slate-900 leading-snug">
                            {toFaNum(idx + 1)}. {act.title}
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-medium text-slate-500 mt-1 tabular-nums">
                            <span>{act.taskType}</span>
                            <span aria-hidden="true">·</span>
                            <span>{act.frequency}</span>
                            <span aria-hidden="true">·</span>
                            <span>{toFaNum(act.durationMinutes)} دقیقه</span>
                            <span aria-hidden="true">·</span>
                            <span className="text-[#06556c] font-bold">
                              {toFaNum(expCount)} مواجهه
                            </span>
                            {act.sourceTag && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="text-slate-600 font-bold">{act.sourceTag}</span>
                              </>
                            )}
                          </div>
                          {Array.isArray(act.importFlags) && act.importFlags.length > 0 && (
                            <div className="text-[10px] font-bold text-amber-700 mt-0.5">
                              {act.importFlags.join(' · ')}
                            </div>
                          )}
                        </div>

                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={e => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            onClick={() => openEditActivity(act)}
                            title="ویرایش فعالیت"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-[#06556c] hover:bg-white transition cursor-pointer"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setDeleteConfirm({
                                kind: 'activity',
                                id: act.id,
                                label: act.title
                              })
                            }
                            title="حذف فعالیت"
                            className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-white transition cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {act.description && (
                        <p className="text-[11px] text-slate-600 line-clamp-2">
                          {act.description}
                        </p>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* LEFT PANEL (8 cols): 5-Category Exposures for Selected Activity */}
          <section className="lg:col-span-8 bg-white rounded-2xl border border-slate-200 flex flex-col overflow-hidden">
            <div className="p-4 border-b border-slate-100 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-sm font-black text-slate-900 truncate">
                    {selectedActivity
                      ? `مواجهه‌های عوامل پنج‌گانه در فعالیت: ${selectedActivity.title}`
                      : 'مواجهه‌های عوامل پنج‌گانه فعالیت'}
                  </h2>
                  <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                    مواجهه‌های هر فعالیت در حیطه‌های فیزیکی، شیمیایی، ارگونومی، بیولوژیکی و استرس شغلی ثبت شده و اجتماع آن‌ها مستقیماً در کاربرگ COHRA قرار می‌گیرد.
                  </p>
                </div>

                <button
                  type="button"
                  disabled={!selectedActivity}
                  onClick={() => openCreateExposure()}
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] disabled:opacity-40 text-white text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن مواجهه</span>
                </button>
              </div>

              {/* Category Filter Segmented Control */}
              {selectedActivity && (
                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl">
                  <button
                    type="button"
                    onClick={() => setActiveCategoryFilter('all')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer tabular-nums ${
                      activeCategoryFilter === 'all'
                        ? 'bg-white text-slate-900 shadow-2xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    همه ({toFaNum(selectedActivity.exposures?.length || 0)})
                  </button>
                  {FIVE_CATEGORIES_ORDER.map(cat => {
                    const count = (selectedActivity.exposures || []).filter(
                      e => e.category === cat
                    ).length;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setActiveCategoryFilter(cat)}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer tabular-nums ${
                          activeCategoryFilter === cat
                            ? 'bg-white text-slate-900 shadow-2xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {CATEGORY_LABELS[cat].shortTitle} ({toFaNum(count)})
                      </button>
                    );
                  })}
                </div>
              )}

              {selectedActivity && selectedActivity.sourceTag && selectedActivity.description && (
                <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 text-[11px] text-slate-700 whitespace-pre-line leading-relaxed max-h-36 overflow-y-auto">
                  {selectedActivity.description}
                </div>
              )}
            </div>

            <div className="p-4 space-y-2.5 overflow-y-auto max-h-[600px] flex-1">
              {!selectedActivity ? (
                <div className="text-center py-14 text-xs font-bold text-slate-500">
                  ابتدا یک فعالیت را انتخاب یا ایجاد کنید تا مواجهه‌های پنج‌گانه آن را تعریف نمایید.
                </div>
              ) : selectedExposuresFiltered.length === 0 ? (
                <div className="text-center py-14 space-y-3">
                  <p className="text-xs font-bold text-slate-500">
                    مواجهه‌ای در این بخش برای فعالیت «{selectedActivity.title}» ثبت نشده است.
                  </p>
                  <button
                    type="button"
                    onClick={() => openCreateExposure()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-[#06556c] text-[#06556c] hover:bg-sky-50 text-xs font-bold cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>افزودن عامل مواجهه به این فعالیت</span>
                  </button>
                </div>
              ) : (
                selectedExposuresFiltered.map(exp => {
                  const catInfo = CATEGORY_LABELS[exp.category];
                  return (
                    <div
                      key={exp.id}
                      className="rounded-xl border border-slate-200 p-3.5 hover:bg-slate-50/70 transition flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                          <span className={catInfo.accent}>{catInfo.shortTitle}</span>
                          {exp.unit && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span className="text-slate-500 font-mono">{exp.unit}</span>
                            </>
                          )}
                          {exp.catalogKey && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span className="text-slate-500">استاندارد COHRA</span>
                            </>
                          )}
                          {exp.isCustomAgent && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span className="text-slate-500">عامل سفارشی</span>
                            </>
                          )}
                          {exp.needsReview && (
                            <>
                              <span aria-hidden="true" className="text-slate-300">·</span>
                              <span className="text-amber-700">نیازمند بازبینی</span>
                            </>
                          )}
                        </div>

                        <div className="text-sm font-black text-slate-900">
                          {exp.agentName}
                        </div>

                        {(exp.exposureDurationText || exp.exposureAmount || exp.oelLimit || exp.evaluation) && (
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-700 tabular-nums">
                            {exp.exposureDurationText && (
                              <span>مدت: <strong className="text-slate-900">{exp.exposureDurationText}</strong></span>
                            )}
                            {exp.exposureAmount && (
                              <span>میزان: <strong className="text-slate-900">{exp.exposureAmount}</strong></span>
                            )}
                            {exp.oelLimit && (
                              <span>حد مجاز: <strong className="text-slate-900">{exp.oelLimit}</strong></span>
                            )}
                            {exp.evaluation && (
                              <span>ارزیابی: <strong className="text-[#06556c]">{exp.evaluation}</strong></span>
                            )}
                          </div>
                        )}

                        {(exp.existingControls || exp.requiredControls) && (
                          <div className="text-[11px] text-slate-600 space-y-0.5">
                            {exp.existingControls && (
                              <div>کنترل موجود: {exp.existingControls}</div>
                            )}
                            {exp.requiredControls && (
                              <div>کنترل مورد نیاز: {exp.requiredControls}</div>
                            )}
                          </div>
                        )}

                        {(exp.sourceOrDetails || exp.consequence) && (
                          <div className="text-xs text-slate-600 space-y-0.5">
                            {exp.sourceOrDetails && (
                              <div>منبع/جزئیات: {exp.sourceOrDetails}</div>
                            )}
                            {exp.consequence && (
                              <div className="text-[11px] text-slate-500">
                                پیامد/کد خطر: {exp.consequence}
                              </div>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditExposure(exp)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-[#06556c] text-slate-700 hover:text-[#06556c] text-[11px] font-bold transition cursor-pointer"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>ویرایش</span>
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setDeleteConfirm({
                              kind: 'exposure',
                              id: exp.id,
                              label: exp.agentName
                            })
                          }
                          className="p-1.5 rounded-lg text-slate-500 hover:text-rose-700 hover:bg-rose-50 transition cursor-pointer"
                          title="حذف مواجهه"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Bottom Union Preview Footer inside Tab 1 */}
            <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs text-slate-700 font-medium">
                مجموع اجتماع مواجهه‌های ثبت‌شده برای کاربرگ این شغل:{' '}
                <strong className="text-slate-900 tabular-nums">{toFaNum(totalUnionedExposures)} مورد</strong>
              </div>
              <button
                type="button"
                onClick={() => setActiveView('worksheet')}
                className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold transition cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" />
                <span>مشاهده و ویرایش کاربرگ COHRA</span>
              </button>
            </div>
          </section>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: EDITABLE OFFICIAL COHRA WORKSHEET (STRICT UNION)           */}
      {/* ================================================================= */}
      {activeView === 'worksheet' && (
        <EditableJobCohraWorksheet
          complex={complex}
          unit={unit}
          job={job}
          activities={activities}
          worksheet={worksheet}
          saving={saving}
          hasUnsavedChanges={hasUnsavedChanges}
          onChangeWorksheet={next => {
            setWorksheet(next);
            setHasUnsavedChanges(true);
          }}
          onSaveAll={() => handlePersistAll(false)}
          onGoToActivitiesTab={() => setActiveView('activities')}
        />
      )}

      {/* ================================================================= */}
      {/* MODAL: ADD / EDIT ACTIVITY                                        */}
      {/* ================================================================= */}
      {activityModal.open && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900">
                {activityModal.editingId ? 'ویرایش فعالیت شغلی' : 'افزودن فعالیت جدید برای شغل'}
              </h3>
              <button
                type="button"
                onClick={() => setActivityModal(prev => ({ ...prev, open: false }))}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveActivity} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  عنوان فعالیت *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={activityModal.title}
                  onChange={e => setActivityModal(prev => ({ ...prev, title: e.target.value }))}
                  placeholder="مثلاً: نمونه‌گیری از شیرهای فرآیندی یا شستشوی تجهیزات"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    نوع فعالیت
                  </label>
                  <select
                    value={activityModal.taskType}
                    onChange={e =>
                      setActivityModal(prev => ({
                        ...prev,
                        taskType: e.target.value as ExposureJobActivity['taskType']
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white text-slate-900"
                  >
                    {TASK_TYPES.map(t => (
                      <option key={t} value={t}>{t}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    تناوب انجام
                  </label>
                  <select
                    value={activityModal.frequency}
                    onChange={e =>
                      setActivityModal(prev => ({
                        ...prev,
                        frequency: e.target.value as ExposureJobActivity['frequency']
                      }))
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white text-slate-900"
                  >
                    {FREQUENCIES.map(f => (
                      <option key={f} value={f}>{f}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  مدت زمان انجام در شیفت (دقیقه)
                </label>
                <input
                  type="number"
                  min={5}
                  value={activityModal.durationMinutes}
                  onChange={e =>
                    setActivityModal(prev => ({
                      ...prev,
                      durationMinutes: Math.max(5, parseInt(e.target.value, 10) || 30)
                    }))
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  شرح فعالیت و شرایط محیطی
                </label>
                <textarea
                  rows={2}
                  value={activityModal.description}
                  onChange={e =>
                    setActivityModal(prev => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="توضیحات نحوه انجام کار یا تجهیزات مورد استفاده..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActivityModal(prev => ({ ...prev, open: false }))}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer"
                >
                  {activityModal.editingId ? 'اعمال تغییرات' : 'افزودن فعالیت'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: ADD / EDIT 5-CATEGORY EXPOSURE ON SELECTED ACTIVITY        */}
      {/* ================================================================= */}
      {exposureModal.open && selectedActivity && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-xl max-h-[90vh] flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-black text-slate-900">
                  {exposureModal.editingId
                    ? 'ویرایش عامل مواجهه فعالیت'
                    : 'افزودن عامل مواجهه به فعالیت'}
                </h3>
                <p className="text-[11px] font-medium text-slate-500 mt-0.5">
                  فعالیت: {selectedActivity.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setExposureModal(prev => ({ ...prev, open: false }))}
                className="p-1 rounded-lg text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveExposure} className="p-5 space-y-4 overflow-y-auto flex-1">
              {/* 5 Category Selector */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  دسته عامل زیان‌آور (عوامل پنج‌گانه) *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5">
                  {FIVE_CATEGORIES_ORDER.map(cat => {
                    const active = exposureModal.category === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => handleCategoryChangeInModal(cat)}
                        className={`px-2 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                          active
                            ? 'bg-[#06556c] text-white border-[#06556c]'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {CATEGORY_LABELS[cat].shortTitle}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Catalog vs Custom Mode */}
              <div className="flex items-center gap-2 p-1 bg-slate-100 rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => {
                    const firstCatalog = COHRA_EXPOSURE_CATALOG.find(
                      c => c.category === exposureModal.category
                    );
                    setExposureModal(prev => ({
                      ...prev,
                      mode: 'catalog',
                      catalogKey: firstCatalog?.catalogKey || '',
                      agentName: firstCatalog?.name || prev.agentName,
                      unit: firstCatalog?.unit || '',
                      consequence: firstCatalog?.defaultConsequence || prev.consequence
                    }));
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    exposureModal.mode === 'catalog'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600'
                  }`}
                >
                  انتخاب از کاتالوگ استاندارد COHRA
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setExposureModal(prev => ({
                      ...prev,
                      mode: 'custom',
                      catalogKey: '',
                      agentName: prev.mode === 'catalog' ? '' : prev.agentName
                    }))
                  }
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer ${
                    exposureModal.mode === 'custom'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600'
                  }`}
                >
                  ورود عنوان دلخواه (سفارشی)
                </button>
              </div>

              {exposureModal.mode === 'catalog' ? (
                <div className="space-y-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5" />
                    <input
                      type="text"
                      value={exposureModal.catalogSearch}
                      onChange={e =>
                        setExposureModal(prev => ({ ...prev, catalogSearch: e.target.value }))
                      }
                      placeholder={`جستجو در فهرست ${CATEGORY_LABELS[exposureModal.category].shortTitle}...`}
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pr-8 pl-3 py-2 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]"
                    />
                  </div>
                  <div className="max-h-44 overflow-y-auto border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {catalogForModalCategory.map(item => {
                      const selected = exposureModal.catalogKey === item.catalogKey;
                      return (
                        <button
                          key={item.catalogKey}
                          type="button"
                          onClick={() =>
                            setExposureModal(prev => ({
                              ...prev,
                              catalogKey: item.catalogKey,
                              agentName: item.name,
                              unit: item.unit || '',
                              consequence: item.defaultConsequence
                            }))
                          }
                          className={`w-full text-right px-3 py-2 text-xs transition cursor-pointer flex items-center justify-between gap-2 ${
                            selected ? 'bg-sky-50 text-[#06556c] font-black' : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <span>{item.name}</span>
                          {item.unit && (
                            <span className="text-[10px] font-mono text-slate-500">{item.unit}</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      نام عامل مواجهه *
                    </label>
                    <input
                      type="text"
                      required
                      value={exposureModal.agentName}
                      onChange={e =>
                        setExposureModal(prev => ({ ...prev, agentName: e.target.value }))
                      }
                      placeholder="مثلاً: بخارات تولوئن یا پوسچر تکراری دست"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-700 mb-1">
                      واحد سنجش (اختیاری)
                    </label>
                    <input
                      type="text"
                      value={exposureModal.unit}
                      onChange={e =>
                        setExposureModal(prev => ({ ...prev, unit: e.target.value }))
                      }
                      placeholder="ppm / dB / Lux"
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900 font-mono"
                    />
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  منبع مواجهه و جزئیات در این فعالیت (اختیاری)
                </label>
                <input
                  type="text"
                  value={exposureModal.sourceOrDetails}
                  onChange={e =>
                    setExposureModal(prev => ({ ...prev, sourceOrDetails: e.target.value }))
                  }
                  placeholder="مثلاً: نشتی احتمالی در شیر نمونه‌گیری خط P-102"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  پیامد / کد خطر (Hazard Code / Consequence)
                </label>
                <input
                  type="text"
                  value={exposureModal.consequence}
                  onChange={e =>
                    setExposureModal(prev => ({ ...prev, consequence: e.target.value }))
                  }
                  placeholder="پیامد بهداشتی یا کد H-Statement..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs text-slate-900"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1 border-t border-slate-100">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    مدت مواجهه (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={exposureModal.exposureDurationText}
                    onChange={e =>
                      setExposureModal(prev => ({ ...prev, exposureDurationText: e.target.value }))
                    }
                    placeholder="مثلاً: ۱۵ دقیقه / ۴ ساعت ناپیوسته"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    میزان مواجهه اندازه‌گیری‌شده (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={exposureModal.exposureAmount}
                    onChange={e =>
                      setExposureModal(prev => ({ ...prev, exposureAmount: e.target.value }))
                    }
                    placeholder="مثلاً: 97 دیسی‌بل"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    حد مجاز OEL (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={exposureModal.oelLimit}
                    onChange={e =>
                      setExposureModal(prev => ({ ...prev, oelLimit: e.target.value }))
                    }
                    placeholder="مثلاً: 85 دیسی‌بل"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs text-slate-900"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    ارزیابی ثبت‌شده (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={exposureModal.evaluation}
                    onChange={e =>
                      setExposureModal(prev => ({ ...prev, evaluation: e.target.value }))
                    }
                    placeholder="مطلوب / 1 / 3"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    اقدامات کنترلی موجود (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={exposureModal.existingControls}
                    onChange={e =>
                      setExposureModal(prev => ({ ...prev, existingControls: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs text-slate-900"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    اقدامات کنترلی مورد نیاز (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={exposureModal.requiredControls}
                    onChange={e =>
                      setExposureModal(prev => ({ ...prev, requiredControls: e.target.value }))
                    }
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs text-slate-900"
                  />
                </div>
                <label className="sm:col-span-2 flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={exposureModal.needsReview}
                    onChange={e =>
                      setExposureModal(prev => ({ ...prev, needsReview: e.target.checked }))
                    }
                  />
                  <span>نیازمند بازبینی</span>
                </label>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setExposureModal(prev => ({ ...prev, open: false }))}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  disabled={!exposureModal.agentName.trim()}
                  className="px-5 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer disabled:opacity-40"
                >
                  {exposureModal.editingId ? 'ذخیره ویرایش' : 'افزودن به فعالیت'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: DELETE CONFIRMATION (ACTIVITY / EXPOSURE)                  */}
      {/* ================================================================= */}
      {deleteConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-sm p-5 space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900">تایید حذف</h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  آیا از حذف «{deleteConfirm.label}» اطمینان دارید؟
                </p>
              </div>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setDeleteConfirm(null)}
                className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="button"
                onClick={handleExecuteDelete}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
              >
                حذف
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* MODAL: UNSAVED CHANGES GUARD ON BACK                              */}
      {/* ================================================================= */}
      {unsavedLeaveConfirm && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-md p-5 space-y-4">
            <h3 className="text-sm font-black text-slate-900">تغییرات ذخیره‌نشده</h3>
            <p className="text-xs text-slate-600 leading-relaxed">
              تغییراتی در فعالیت‌ها یا مقادیر کاربرگ COHRA ایجاد کرده‌اید که هنوز در سامانه ذخیره نشده است. آیا پیش از بازگشت ذخیره شود؟
            </p>
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setUnsavedLeaveConfirm(false)}
                className="px-3.5 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                ادامه ویرایش
              </button>
              <button
                type="button"
                onClick={() => {
                  setUnsavedLeaveConfirm(false);
                  onBackToJobsList();
                }}
                className="px-3.5 py-2 rounded-xl border border-rose-200 text-xs font-bold text-rose-700 hover:bg-rose-50 cursor-pointer"
              >
                خروج بدون ذخیره
              </button>
              <button
                type="button"
                disabled={saving}
                onClick={async () => {
                  setUnsavedLeaveConfirm(false);
                  await handlePersistAll(true);
                }}
                className="px-4 py-2 rounded-xl bg-[#06556c] hover:bg-[#054558] text-white text-xs font-bold cursor-pointer"
              >
                ذخیره و بازگشت
              </button>
            </div>
          </div>
        </div>
      )}

      <JobChangeHistoryModal
        open={historyModalOpen}
        jobId={job.id}
        jobTitleFallback={job.title}
        complexNameFallback={complex.name}
        unitNameFallback={unit.name}
        onClose={() => setHistoryModalOpen(false)}
      />
    </div>
  );
};
