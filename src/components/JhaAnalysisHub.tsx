import React, { useState, useEffect, useMemo } from 'react';
import {
  FileText,
  Plus,
  Trash2,
  Printer,
  CheckCircle2,
  AlertTriangle,
  X,
  Briefcase,
  Users,
  Sparkles,
  Database,
  Save,
  Layers,
  ListChecks,
  Search,
  Check,
  Eye,
  Edit3,
  ArrowRight
} from 'lucide-react';
import {
  DepartmentItem,
  FiveHazardCategory,
  HarmfulAgentItem,
  JhaConsequenceRow,
  JhaFormRecord,
  JhaHazardEntry,
  JobActivityItem,
  JobPositionItem,
  OrganizationInfo,
  SimilarExposureGroupItem
} from '../types';
import { FIVE_CATEGORY_META } from '../db/jhaAndAgentsSeed';
import {
  fetchDepartments,
  fetchJobs,
  fetchActivities,
  createActivity,
  updateActivity,
  fetchSegs,
  createSeg,
  fetchHarmfulAgents,
  fetchJhaForms,
  createJhaForm,
  updateJhaForm,
  deleteJhaForm
} from '../services/workflowService';
import { apiFetch } from '../services/authService';
import {
  PresetOptionItem,
  EXTRA_JHA_PRESETS,
  TASK_NAME_PRESETS,
  ASSESSOR_PRESETS,
  SEG_NAME_PRESETS,
  SEG_CODE_PRESETS,
  SEG_DESCRIPTION_PRESETS,
  ComboSelectInput,
  MultiPresetTextarea,
  toLines,
  fromLines
} from './PresetInputControls';

interface JhaAnalysisHubProps {
  activeCompany?: OrganizationInfo | null;
  onNavigateToAgents?: () => void;
}

const computeRiskZone = (
  severity: number,
  probability: number
): 'low' | 'moderate' | 'high' | 'critical' => {
  const s = Math.max(1, Math.min(10, severity || 1));
  const p = Math.max(1, Math.min(10, probability || 1));
  const r = s * p;
  if (s >= 7 || r >= 21) return 'critical';
  if (r >= 10) return 'moderate';
  return 'low';
};

const getRiskCellStyle = (severity: number, probability: number) => {
  const zone = computeRiskZone(severity, probability);
  if (zone === 'critical' || zone === 'high') {
    return {
      bg: 'bg-rose-600 text-white',
      printBg: 'bg-rose-200 text-rose-950 font-black',
      label: 'بحرانی / غیرقابل قبول'
    };
  }
  if (zone === 'moderate') {
    return {
      bg: 'bg-amber-400 text-slate-950',
      printBg: 'bg-amber-200 text-amber-950 font-black',
      label: 'متوسط / ALARP'
    };
  }
  return {
    bg: 'bg-emerald-500 text-white',
    printBg: 'bg-emerald-200 text-emerald-950 font-bold',
    label: 'پایین / قابل قبول'
  };
};

const formatRiskDisplay = (severity: number, probability: number) => {
  const score = severity * probability;
  if (severity >= 7 && probability === 1) {
    return `${score} (${probability}×${severity})`;
  }
  return String(score);
};


export const JhaAnalysisHub: React.FC<JhaAnalysisHubProps> = ({
  activeCompany,
  onNavigateToAgents
}) => {
  // Reference Master Data
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [jobs, setJobs] = useState<JobPositionItem[]>([]);
  const [activities, setActivities] = useState<JobActivityItem[]>([]);
  const [segs, setSegs] = useState<SimilarExposureGroupItem[]>([]);
  const [agents, setAgents] = useState<HarmfulAgentItem[]>([]);
  const [jhaForms, setJhaForms] = useState<JhaFormRecord[]>([]);

  // UI state: starts in clean Jobs Directory ('list'), switches to 'editor' for View/Edit or Create New
  const [viewMode, setViewMode] = useState<'list' | 'editor'>('list');
  const [listSearch, setListSearch] = useState('');
  const [selectedFormId, setSelectedFormId] = useState<string>('');
  const [draftForm, setDraftForm] = useState<JhaFormRecord | null>(null);
  const [unsavedDraftConfirm, setUnsavedDraftConfirm] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Modals
  const [isAgentPickerOpen, setIsAgentPickerOpen] = useState(false);
  const [pickerCategory, setPickerCategory] = useState<'all' | FiveHazardCategory>('all');
  const [isPrintModalOpen, setIsPrintModalOpen] = useState(false);
  const [isQuickTaskModalOpen, setIsQuickTaskModalOpen] = useState(false);
  const [isQuickSegModalOpen, setIsQuickSegModalOpen] = useState(false);
  const [aiLoadingHazardId, setAiLoadingHazardId] = useState<string | null>(null);
  const [consequencePickerHazardId, setConsequencePickerHazardId] = useState<string | null>(null);
  const [consequencePickerSearch, setConsequencePickerSearch] = useState('');
  const [consequencePickerOnlyCat, setConsequencePickerOnlyCat] = useState(true);

  // Quick Task Form state (with per-task SEG)
  const [quickTaskForm, setQuickTaskForm] = useState({
    jobId: '',
    name: '',
    taskType: 'روتین' as 'روتین' | 'غیرروتین' | 'اضطراری',
    segId: '',
    frequency: 'روزانه' as JobActivityItem['frequency'],
    durationMinutes: 120,
    description: ''
  });

  // Quick SEG Form state
  const [quickSegForm, setQuickSegForm] = useState({
    code: '',
    name: '',
    departmentId: '',
    memberCount: 5,
    description: ''
  });

  const showToast = (text: string, type: 'success' | 'error' = 'success') => {
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 5000);
  };

  const loadAll = async () => {
    setIsLoading(true);
    try {
      const [deptsRes, jobsRes, actsRes, segsRes, agentsRes, formsRes] = await Promise.all([
        fetchDepartments(),
        fetchJobs(),
        fetchActivities(),
        fetchSegs(),
        fetchHarmfulAgents(),
        fetchJhaForms()
      ]);
      setDepartments(deptsRes);
      setJobs(jobsRes);
      setActivities(actsRes);
      setSegs(segsRes);
      setAgents(agentsRes);
      setJhaForms(formsRes);
      if (formsRes.length > 0 && !selectedFormId) {
        setSelectedFormId(formsRes[0].id);
      }
    } catch (err: any) {
      showToast(err.message || 'خطا در دریافت اطلاعات فرم‌های JHA', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const activeForm = useMemo(() => {
    if (draftForm) return draftForm;
    return jhaForms.find((f) => f.id === selectedFormId) || jhaForms[0] || null;
  }, [draftForm, jhaForms, selectedFormId]);

  // All saved forms belonging to the active job (for switching tasks in editor/preview)
  const formsForActiveJob = useMemo(() => {
    if (!activeForm?.jobId) return [];
    return jhaForms.filter((f) => f.jobId === activeForm.jobId);
  }, [jhaForms, activeForm?.jobId]);

  // Tasks belonging to active form's job
  const tasksForActiveJob = useMemo(() => {
    if (!activeForm?.jobId) return activities;
    return activities.filter((a) => a.jobId === activeForm.jobId);
  }, [activities, activeForm?.jobId]);

  // Jobs grouped for the initial uncluttered directory view
  const jobDirectoryEntries = useMemo(() => {
    const groups = new Map<
      string,
      {
        jobId: string;
        jobTitle: string;
        departmentName: string;
        forms: JhaFormRecord[];
        totalHazards: number;
        maxRisk: number;
        hasCriticalSeverity: boolean;
      }
    >();

    jhaForms.forEach((form) => {
      const key = form.jobId || form.jobTitle || form.id;
      const existing = groups.get(key);
      const formHazards = form.hazards || [];
      const formMaxRisk = Math.max(
        0,
        ...formHazards.flatMap((h) => h.consequences.map((c) => c.riskScore || 0))
      );
      const formHasCrit = formHazards.some((h) => h.consequences.some((c) => c.severity >= 7));

      if (!existing) {
        groups.set(key, {
          jobId: form.jobId,
          jobTitle: form.jobTitle || 'شغل بدون عنوان',
          departmentName: form.departmentName || '—',
          forms: [form],
          totalHazards: formHazards.length,
          maxRisk: formMaxRisk,
          hasCriticalSeverity: formHasCrit
        });
      } else {
        existing.forms.push(form);
        existing.totalHazards += formHazards.length;
        existing.maxRisk = Math.max(existing.maxRisk, formMaxRisk);
        existing.hasCriticalSeverity = existing.hasCriticalSeverity || formHasCrit;
      }
    });

    const entries = Array.from(groups.values());
    if (!listSearch.trim()) return entries;
    const q = listSearch.trim().toLowerCase();
    return entries.filter(
      (entry) =>
        entry.jobTitle.toLowerCase().includes(q) ||
        entry.departmentName.toLowerCase().includes(q) ||
        entry.forms.some(
          (f) =>
            f.taskName.toLowerCase().includes(q) ||
            f.documentCode.toLowerCase().includes(q) ||
            (f.segName || '').toLowerCase().includes(q) ||
            (f.segCode || '').toLowerCase().includes(q)
        )
    );
  }, [jhaForms, listSearch]);

  const jobsWithoutJha = useMemo(() => {
    const assessedJobIds = new Set(jhaForms.map((f) => f.jobId).filter(Boolean));
    return jobs.filter((j) => !assessedJobIds.has(j.id));
  }, [jobs, jhaForms]);

  // Dynamic suggestion pools combining curated presets, 5-category harmful agents bank, activities, SEGs, and saved JHA forms
  const jhaSuggestionPools = useMemo(() => {
    const dedupe = (items: PresetOptionItem[]): PresetOptionItem[] => {
      const map = new Map<string, PresetOptionItem>();
      items.forEach((item) => {
        const val = (item.value || '').trim();
        if (!val) return;
        const existing = map.get(val);
        if (!existing || (!existing.category && item.category)) {
          map.set(val, { ...item, value: val });
        }
      });
      return Array.from(map.values());
    };

    const mergeHazardField = (
      presets: PresetOptionItem[],
      agentField:
        | 'defaultCauses'
        | 'defaultConsequences'
        | 'defaultSopControls'
        | 'defaultPpeControls'
        | 'defaultOtherControls'
        | 'defaultLegalRequirements'
        | 'defaultRecommendations',
      jhaExtractor: (h: JhaHazardEntry) => string[]
    ) => {
      const collected: PresetOptionItem[] = [...presets];
      agents.forEach((a) => {
        (a[agentField] || []).forEach((val) => {
          collected.push({ value: val, category: a.category });
        });
      });
      jhaForms.forEach((f) => {
        f.hazards.forEach((h) => {
          (jhaExtractor(h) || []).forEach((val) => {
            collected.push({ value: val, category: h.category });
          });
        });
      });
      return dedupe(collected);
    };

    const hazardTitles: PresetOptionItem[] = dedupe([
      ...agents.map((a) => ({ value: a.name, category: a.category, hint: a.code })),
      ...jhaForms.flatMap((f) =>
        f.hazards.map((h) => ({ value: h.hazardTitle, category: h.category }))
      )
    ]);

    const taskNames: PresetOptionItem[] = dedupe([
      ...activities.map((a) => ({ value: a.name, hint: a.jobTitle })),
      ...jhaForms.map((f) => ({ value: f.taskName, hint: f.jobTitle })),
      ...TASK_NAME_PRESETS
    ]);

    const assessorNames: PresetOptionItem[] = dedupe([
      ...jhaForms.map((f) => ({ value: f.assessorName })),
      ...ASSESSOR_PRESETS
    ]);

    const segNames: PresetOptionItem[] = dedupe([
      ...segs.map((s) => ({ value: s.name, hint: s.code })),
      ...SEG_NAME_PRESETS
    ]);

    const segCodes: PresetOptionItem[] = dedupe([
      ...segs.map((s) => ({ value: s.code, hint: s.name })),
      ...SEG_CODE_PRESETS
    ]);

    const segDescriptions: PresetOptionItem[] = dedupe([
      ...segs.map((s) => ({ value: s.description || '' })),
      ...SEG_DESCRIPTION_PRESETS
    ]);

    return {
      hazardTitles,
      taskNames,
      assessorNames,
      segNames,
      segCodes,
      segDescriptions,
      causes: mergeHazardField(EXTRA_JHA_PRESETS.causes, 'defaultCauses', (h) => h.causes),
      consequences: mergeHazardField(EXTRA_JHA_PRESETS.consequences, 'defaultConsequences', (h) =>
        h.consequences.map((c) => c.consequence)
      ),
      sop: mergeHazardField(EXTRA_JHA_PRESETS.sop, 'defaultSopControls', (h) => h.existingControls.sop),
      ppe: mergeHazardField(EXTRA_JHA_PRESETS.ppe, 'defaultPpeControls', (h) => h.existingControls.ppe),
      otherControls: mergeHazardField(
        EXTRA_JHA_PRESETS.otherControls,
        'defaultOtherControls',
        (h) => h.existingControls.other
      ),
      legal: mergeHazardField(
        EXTRA_JHA_PRESETS.legal,
        'defaultLegalRequirements',
        (h) => h.legalRequirements
      ),
      recommendations: mergeHazardField(
        EXTRA_JHA_PRESETS.recommendations,
        'defaultRecommendations',
        (h) => h.recommendations
      )
    };
  }, [agents, jhaForms, activities, segs]);

  const activeFormTaskOptions = useMemo(() => {
    const map = new Map<string, PresetOptionItem>();
    tasksForActiveJob.forEach((t) =>
      map.set(t.name, { value: t.name, hint: 'وظیفه این شغل' })
    );
    jhaSuggestionPools.taskNames.forEach((opt) => {
      if (!map.has(opt.value)) map.set(opt.value, opt);
    });
    return Array.from(map.values());
  }, [tasksForActiveJob, jhaSuggestionPools.taskNames]);

  const updateActiveFormLocal = (updater: (prev: JhaFormRecord) => JhaFormRecord) => {
    if (draftForm) {
      setDraftForm((prev) => (prev ? updater(prev) : null));
      return;
    }
    if (!activeForm) return;
    setJhaForms((prev) => prev.map((f) => (f.id === activeForm.id ? updater(f) : f)));
  };

  // Persist current JHA form (create if draftForm, update if existing) + sync per-task SEG
  const handleSaveActiveForm = async () => {
    if (!activeForm) return;
    setIsSaving(true);
    try {
      let saved: JhaFormRecord;
      if (draftForm) {
        const job = jobs.find((j) => j.id === draftForm.jobId);
        const dept = departments.find((d) => d.id === job?.departmentId);
        const payload: Partial<JhaFormRecord> = {
          ...draftForm,
          id: undefined,
          documentCode:
            draftForm.documentCode.trim() ||
            `BIPC-JHA-${(job?.code || 'JOB').slice(0, 6)}-${Date.now().toString().slice(-3)}`,
          organizationId: activeCompany?.id || draftForm.organizationId || 'ORG-BIPC',
          organizationName:
            activeCompany?.name || draftForm.organizationName || 'پتروشیمی بندر امام خمینی (BIPC)',
          departmentId: dept?.id || job?.departmentId || draftForm.departmentId || '',
          departmentName: dept?.name || job?.departmentName || draftForm.departmentName || '',
          jobTitle: job?.title || draftForm.jobTitle || '',
          taskName: draftForm.taskName.trim() || 'وظیفه شغلی',
          assessorName: draftForm.assessorName.trim() || 'کارشناس بهداشت حرفه‌ای'
        };
        saved = await createJhaForm(payload);
        setJhaForms((prev) => [saved, ...prev]);
        setDraftForm(null);
        setSelectedFormId(saved.id);
      } else {
        saved = await updateJhaForm(activeForm.id, activeForm);
        setJhaForms((prev) => prev.map((f) => (f.id === saved.id ? saved : f)));
      }

      // Sync task's SEG & taskType if taskId is linked
      if (saved.taskId && saved.segId) {
        const linkedTask = activities.find((a) => a.id === saved.taskId);
        if (
          linkedTask &&
          (linkedTask.segId !== saved.segId || linkedTask.taskType !== saved.taskType)
        ) {
          const updatedAct = await updateActivity(linkedTask.id, {
            segId: saved.segId,
            segCode: saved.segCode,
            segName: saved.segName,
            taskType: saved.taskType
          });
          setActivities((prev) => prev.map((a) => (a.id === updatedAct.id ? updatedAct : a)));
        }
      }

      setUnsavedDraftConfirm(false);
      showToast(`فرم JHA (${saved.documentCode}) و گروه مواجهه وظیفه با موفقیت ذخیره شد.`);
    } catch (err: any) {
      showToast(err.message || 'خطا در ذخیره‌سازی فرم JHA', 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteJhaForm = async (form: JhaFormRecord) => {
    if (!window.confirm(`آیا از حذف فرم JHA مربوط به «${form.taskName}» اطمینان دارید؟`)) return;
    try {
      await deleteJhaForm(form.id);
      const remaining = jhaForms.filter((f) => f.id !== form.id);
      setJhaForms(remaining);
      if (selectedFormId === form.id) {
        const nextSameJob = remaining.find((f) => f.jobId === form.jobId);
        setSelectedFormId(nextSameJob?.id || remaining[0]?.id || '');
        if (!nextSameJob && viewMode === 'editor') {
          setViewMode('list');
        }
      }
      showToast('فرم JHA حذف شد.');
    } catch (err: any) {
      showToast(err.message || 'خطا در حذف فرم JHA', 'error');
    }
  };

  // Add hazard from 5-category Harmful Agent Bank
  const handleAddHazardFromAgent = (agent: HarmfulAgentItem) => {
    if (!activeForm) return;
    const defaultConseq: JhaConsequenceRow[] =
      agent.defaultConsequences.length > 0
        ? agent.defaultConsequences.map((c, idx) => ({
            id: `JC-${Date.now()}-${idx}`,
            consequence: c,
            severity: idx === 0 ? 5 : 3,
            probability: 3,
            riskScore: (idx === 0 ? 5 : 3) * 3,
            riskZone: computeRiskZone(idx === 0 ? 5 : 3, 3)
          }))
        : [
            {
              id: `JC-${Date.now()}-0`,
              consequence: 'آسیب یا بیماری شغلی مرتبط',
              severity: 4,
              probability: 3,
              riskScore: 12,
              riskZone: 'moderate'
            }
          ];

    const newHazard: JhaHazardEntry = {
      id: `JHAZ-${Date.now()}`,
      agentId: agent.id,
      category: agent.category,
      hazardTitle: agent.name,
      causes: agent.defaultCauses.length > 0 ? [...agent.defaultCauses] : ['عدم کنترل منبع مواجهه'],
      consequences: defaultConseq,
      existingControls: {
        sop: [...agent.defaultSopControls],
        ppe: [...agent.defaultPpeControls],
        other: [...agent.defaultOtherControls]
      },
      legalRequirements: [...agent.defaultLegalRequirements],
      recommendations: [...agent.defaultRecommendations]
    };

    updateActiveFormLocal((prev) => ({
      ...prev,
      hazards: [...prev.hazards, newHazard]
    }));
    setIsAgentPickerOpen(false);
    showToast(`عامل «${agent.name}» از بانک ۵ دسته با مقادیر پیش‌فرض به جدول JHA اضافه شد.`);
  };

  // Add blank custom hazard
  const handleAddCustomHazard = () => {
    if (!activeForm) return;
    const newHazard: JhaHazardEntry = {
      id: `JHAZ-${Date.now()}`,
      category: 'physical',
      hazardTitle: 'عامل زیان‌آور / خطر جدید',
      causes: [''],
      consequences: [
        {
          id: `JC-${Date.now()}`,
          consequence: 'پیامد احتمالی',
          severity: 3,
          probability: 3,
          riskScore: 9,
          riskZone: 'low'
        }
      ],
      existingControls: {
        sop: [],
        ppe: [],
        other: []
      },
      legalRequirements: ['آیین‌نامه حفاظت و بهداشت کار'],
      recommendations: ['']
    };
    updateActiveFormLocal((prev) => ({
      ...prev,
      hazards: [...prev.hazards, newHazard]
    }));
  };

  const updateHazard = (hazardId: string, updater: (h: JhaHazardEntry) => JhaHazardEntry) => {
    updateActiveFormLocal((prev) => ({
      ...prev,
      hazards: prev.hazards.map((h) => (h.id === hazardId ? updater(h) : h))
    }));
  };

  const removeHazard = (hazardId: string) => {
    updateActiveFormLocal((prev) => ({
      ...prev,
      hazards: prev.hazards.filter((h) => h.id !== hazardId)
    }));
  };

  const handleAiSuggestForHazard = async (hazard: JhaHazardEntry) => {
    if (!activeForm) return;
    setAiLoadingHazardId(hazard.id);
    try {
      const maxScore = Math.max(...hazard.consequences.map((c) => c.riskScore), 9);
      const res = await apiFetch('/api/corrective-actions/ai-recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          hazardCategory: hazard.category,
          hazardSource: hazard.hazardTitle,
          jobTitle: activeForm.jobTitle,
          unit: activeForm.departmentName,
          riskScore: String(maxScore),
          riskLevel: maxScore >= 20 ? 'بحرانی' : maxScore >= 10 ? 'متوسط' : 'پایین',
          chapterNumber:
            hazard.category === 'chemical'
              ? 1
              : hazard.category === 'physical'
              ? 8
              : hazard.category === 'ergonomic'
              ? 11
              : hazard.category === 'biological'
              ? 4
              : 6
        })
      });
      const json = await res.json();
      if (json.success && json.recommendation) {
        const recText = `${json.recommendation.title}: ${json.recommendation.description} (${json.recommendation.referenceStandard})`;
        updateHazard(hazard.id, (h) => ({
          ...h,
          recommendations: [...h.recommendations.filter(Boolean), recText]
        }));
        showToast('پیشنهاد مهندسی هوشمند به ردیف پیشنهادات این خطر اضافه شد.');
      }
    } catch {
      showToast('خطا در دریافت پیشنهاد هوشمند', 'error');
    } finally {
      setAiLoadingHazardId(null);
    }
  };

  // Quick Task creation (defines Task + per-task SEG directly)
  const handleCreateQuickTask = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetJobId = quickTaskForm.jobId || activeForm?.jobId || '';
    const job = jobs.find((j) => j.id === targetJobId);
    const seg = segs.find((s) => s.id === quickTaskForm.segId);

    try {
      const created = await createActivity({
        jobId: targetJobId,
        jobTitle: job?.title || '',
        departmentId: job?.departmentId || '',
        name: quickTaskForm.name.trim(),
        taskType: quickTaskForm.taskType,
        segId: seg?.id || '',
        segCode: seg?.code || '',
        segName: seg?.name || '',
        frequency: quickTaskForm.frequency,
        durationMinutes: Number(quickTaskForm.durationMinutes) || 120,
        description: quickTaskForm.description.trim()
      });

      setActivities((prev) => [created, ...prev]);

      if (activeForm) {
        updateActiveFormLocal((prev) => ({
          ...prev,
          taskId: created.id,
          taskName: created.name,
          taskType: created.taskType || 'روتین',
          segId: created.segId || prev.segId,
          segCode: created.segCode || prev.segCode,
          segName: created.segName || prev.segName
        }));
      }

      setIsQuickTaskModalOpen(false);
      showToast(`وظیفه «${created.name}» با گروه مواجهه اختصاصی ثبت شد.`);
    } catch (err: any) {
      showToast(err.message || 'خطا در تعریف وظیفه', 'error');
    }
  };

  // Quick SEG creation
  const handleCreateQuickSeg = async (e: React.FormEvent) => {
    e.preventDefault();
    const deptId =
      quickSegForm.departmentId || activeForm?.departmentId || departments[0]?.id || '';
    const dept = departments.find((d) => d.id === deptId);
    try {
      const created = await createSeg({
        code: quickSegForm.code.trim() || `SEG-${Date.now().toString().slice(-3)}`,
        name: quickSegForm.name.trim(),
        departmentId: deptId,
        departmentName: dept?.name || '',
        jobTitles: activeForm?.jobTitle ? [activeForm.jobTitle] : ['اپراتورهای واحد'],
        memberCount: Number(quickSegForm.memberCount) || 5,
        identifiedHazards: ['مخاطرات اختصاصی وظیفه'],
        description: quickSegForm.description.trim() || 'گروه مواجهه مشابه در سطح وظیفه JHA'
      });

      setSegs((prev) => [created, ...prev]);
      if (activeForm) {
        updateActiveFormLocal((prev) => ({
          ...prev,
          segId: created.id,
          segCode: created.code,
          segName: created.name
        }));
      }
      setIsQuickSegModalOpen(false);
      showToast(`گروه مواجهه مشابه (${created.code}) ایجاد و تخصیص یافت.`);
    } catch (err: any) {
      showToast(err.message || 'خطا در ایجاد SEG', 'error');
    }
  };

  // Enter full creation/editor screen for a new JHA worksheet (prioritizing jobs without JHA yet)
  const startCreateWorksheet = (preselectedJobId?: string) => {
    const targetJob =
      (preselectedJobId ? jobs.find((j) => j.id === preselectedJobId) : undefined) ||
      jobsWithoutJha[0] ||
      jobs[0];
    const dept = departments.find((d) => d.id === targetJob?.departmentId);
    const jobTasks = targetJob ? activities.filter((a) => a.jobId === targetJob.id) : [];
    const firstTask = jobTasks[0];
    const linkedSeg = segs.find((s) => s.id === firstTask?.segId) || segs[0];

    const newDraft: JhaFormRecord = {
      id: `DRAFT-${Date.now()}`,
      documentCode: targetJob
        ? `BIPC-JHA-${(targetJob.code || 'JOB').slice(0, 6)}-${String(jhaForms.length + 1).padStart(2, '0')}`
        : `BIPC-JHA-${Date.now().toString().slice(-3)}`,
      organizationId: activeCompany?.id || 'ORG-BIPC',
      organizationName: activeCompany?.name || 'پتروشیمی بندر امام خمینی (BIPC)',
      departmentId: dept?.id || targetJob?.departmentId || '',
      departmentName: dept?.name || targetJob?.departmentName || '',
      jobId: targetJob?.id || '',
      jobTitle: targetJob?.title || '',
      taskId: firstTask?.id || '',
      taskName: firstTask?.name || '',
      taskType: firstTask?.taskType || 'روتین',
      segId: linkedSeg?.id || '',
      segCode: linkedSeg?.code || '',
      segName: linkedSeg?.name || 'تعیین نشده',
      assessorName: 'کارشناس ارشد بهداشت حرفه‌ای',
      assessmentDate: new Date().toLocaleDateString('fa-IR'),
      hazards: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    setDraftForm(newDraft);
    setUnsavedDraftConfirm(false);
    setViewMode('editor');
  };

  const handleOpenJobEditor = (formId: string) => {
    setDraftForm(null);
    setSelectedFormId(formId);
    setViewMode('editor');
  };

  const handleOpenJobPreview = (formId: string) => {
    setDraftForm(null);
    setSelectedFormId(formId);
    setIsPrintModalOpen(true);
  };

  return (
    <div className="space-y-6 pb-16 text-right animate-fadeIn">
      {/* Toast Notification */}
      {statusMessage && (
        <div
          className={`p-4 rounded-xl flex items-center justify-between border shadow-sm print:hidden ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          <div className="flex items-center gap-2 text-xs font-bold">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span>{statusMessage.text}</span>
          </div>
          <button onClick={() => setStatusMessage(null)} className="text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VIEW 1: UNCLUTTERED JOBS DIRECTORY (INITIAL SCREEN) */}
      {/* ========================================================================= */}
      {viewMode === 'list' ? (
        <div className="space-y-5 print:hidden">
          {/* Clean Top Bar */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <h1 className="text-lg sm:text-xl font-black text-slate-900 flex items-center gap-2">
                <FileText className="w-5 h-5 text-indigo-600 shrink-0" />
                <span>شناسایی خطرات و ارزیابی ریسک به روش JHA</span>
              </h1>
              <p className="text-xs text-slate-600">
                فهرست مشاغلی که کاربرگ ارزیابی ریسک JHA برای آن‌ها تدوین شده است؛ برای مشاهده، ویرایش یا ایجاد کاربرگ برای سایر مشاغل اقدام کنید.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {onNavigateToAgents && (
                <button
                  onClick={onNavigateToAgents}
                  className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 px-3.5 py-2.5 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <Database className="w-4 h-4 text-slate-600" />
                  <span>بانک عوامل ۵ دسته</span>
                </button>
              )}
              <button
                onClick={() => startCreateWorksheet()}
                className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2.5 rounded-xl text-xs font-bold shadow-xs transition cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>ایجاد کاربرگ جدید</span>
              </button>
            </div>
          </div>

          {/* Search & Compact Summary Bar */}
          <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-xs space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="relative flex-1 max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
                <input
                  type="text"
                  value={listSearch}
                  onChange={(e) => setListSearch(e.target.value)}
                  placeholder="جستجوی نام شغل، واحد، وظیفه یا گروه مواجهه..."
                  className="w-full pr-9 pl-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                <span>
                  <strong className="text-slate-900 tabular-nums">{jobDirectoryEntries.length}</strong> شغل دارای کاربرگ
                </span>
                <span aria-hidden="true" className="text-slate-300">·</span>
                <span>
                  <strong className="text-slate-900 tabular-nums">{jhaForms.length}</strong> کاربرگ وظیفه
                </span>
                {jobsWithoutJha.length > 0 && (
                  <>
                    <span aria-hidden="true" className="text-slate-300">·</span>
                    <span>
                      <strong className="text-amber-700 tabular-nums">{jobsWithoutJha.length}</strong> شغل بدون کاربرگ
                    </span>
                  </>
                )}
              </div>
            </div>

            {/* Jobs Table */}
            {isLoading ? (
              <div className="py-12 text-center text-xs text-slate-500">
                در حال بارگذاری فهرست مشاغل و کاربرگ‌های JHA...
              </div>
            ) : jobDirectoryEntries.length === 0 ? (
              <div className="py-12 text-center space-y-3 border-t border-slate-100">
                <FileText className="w-10 h-10 text-slate-300 mx-auto" />
                <p className="text-xs font-bold text-slate-700">
                  {listSearch.trim()
                    ? 'شغل یا کاربرگی مطابق جستجو یافت نشد.'
                    : 'هنوز برای هیچ شغلی کاربرگ JHA ثبت نشده است.'}
                </p>
                <button
                  onClick={() => startCreateWorksheet()}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>ایجاد اولین کاربرگ JHA</span>
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200 rounded-xl">
                <table className="w-full text-right text-xs">
                  <thead className="bg-slate-50 text-slate-700 font-bold border-b border-slate-200">
                    <tr>
                      <th className="py-3 px-3 w-12 text-center">ردیف</th>
                      <th className="py-3 px-4">عنوان شغل و واحد</th>
                      <th className="py-3 px-4">کاربرگ‌های وظیفه و گروه مواجهه (SEG)</th>
                      <th className="py-3 px-4 w-44">خطرات و بیشینه ریسک</th>
                      <th className="py-3 px-4 w-56 text-center">عملیات</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {jobDirectoryEntries.map((entry, idx) => {
                      const primaryForm = entry.forms[0];
                      const riskZoneLabel =
                        entry.hasCriticalSeverity || entry.maxRisk >= 21
                          ? { text: 'بحرانی', cls: 'text-rose-700 font-black' }
                          : entry.maxRisk >= 10
                          ? { text: 'متوسط (ALARP)', cls: 'text-amber-700 font-bold' }
                          : { text: 'قابل قبول', cls: 'text-emerald-700 font-bold' };

                      return (
                        <tr
                          key={entry.jobId || entry.jobTitle}
                          className="hover:bg-slate-50/80 transition align-top"
                        >
                          <td className="py-3.5 px-3 text-center font-mono tabular-nums font-bold text-slate-500">
                            {idx + 1}
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="font-black text-slate-900 text-sm">{entry.jobTitle}</div>
                            <div className="text-[11px] text-slate-500 mt-0.5">
                              {entry.departmentName}
                              <span aria-hidden="true" className="mx-1.5 text-slate-300">·</span>
                              <span className="tabular-nums">{entry.forms.length} کاربرگ وظیفه</span>
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="space-y-1.5">
                              {entry.forms.map((f) => (
                                <div
                                  key={f.id}
                                  className="flex flex-wrap items-center justify-between gap-2 py-1 border-b border-slate-100 last:border-b-0"
                                >
                                  <div className="min-w-0">
                                    <span className="font-bold text-slate-800">{f.taskName}</span>
                                    <span className="text-[11px] text-slate-500 mr-2">
                                      ({f.taskType})
                                    </span>
                                    <div className="text-[11px] text-teal-800 mt-0.5">
                                      SEG: {f.segCode ? `[${f.segCode}] ` : ''}
                                      {f.segName || 'تعیین نشده'}
                                      <span aria-hidden="true" className="mx-1.5 text-slate-300">·</span>
                                      <span className="font-mono text-slate-500">{f.documentCode}</span>
                                    </div>
                                  </div>
                                  {entry.forms.length > 1 && (
                                    <div className="flex items-center gap-1 shrink-0">
                                      <button
                                        type="button"
                                        onClick={() => handleOpenJobPreview(f.id)}
                                        className="px-2 py-1 rounded-lg text-[11px] font-bold text-slate-700 hover:bg-slate-200 transition cursor-pointer"
                                      >
                                        نمایش
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenJobEditor(f.id)}
                                        className="px-2 py-1 rounded-lg text-[11px] font-bold text-indigo-700 hover:bg-indigo-100 transition cursor-pointer"
                                      >
                                        ویرایش
                                      </button>
                                    </div>
                                  )}
                                </div>
                              ))}
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="font-mono tabular-nums font-bold text-slate-800">
                              {entry.totalHazards} ردیف خطر
                            </div>
                            <div className={`text-[11px] mt-0.5 tabular-nums ${riskZoneLabel.cls}`}>
                              بیشینه R = {entry.maxRisk} · {riskZoneLabel.text}
                            </div>
                          </td>

                          <td className="py-3.5 px-4">
                            <div className="flex items-center justify-center gap-1.5 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleOpenJobPreview(primaryForm.id)}
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-bold text-xs transition cursor-pointer whitespace-nowrap"
                              >
                                <Eye className="w-3.5 h-3.5 text-slate-600" />
                                <span>نمایش</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => handleOpenJobEditor(primaryForm.id)}
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 font-bold text-xs transition cursor-pointer whitespace-nowrap"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                                <span>ویرایش</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => startCreateWorksheet(entry.jobId)}
                                className="p-1.5 rounded-lg border border-slate-200 text-slate-500 hover:text-indigo-700 hover:border-indigo-300 transition cursor-pointer"
                                title="افزودن کاربرگ وظیفه جدید برای این شغل"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* Quiet footer cue for remaining unassessed jobs */}
            {jobsWithoutJha.length > 0 && (
              <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <span>
                  سایر مشاغل بدون کاربرگ JHA ({jobsWithoutJha.length} شغل):{' '}
                  <span className="text-slate-500">
                    {jobsWithoutJha.slice(0, 4).map((j) => j.title).join('، ')}
                    {jobsWithoutJha.length > 4 ? ' و...' : ''}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => startCreateWorksheet(jobsWithoutJha[0]?.id)}
                  className="font-bold text-indigo-700 hover:underline cursor-pointer whitespace-nowrap"
                >
                  + ایجاد کاربرگ برای سایر مشاغل
                </button>
              </div>
            )}
          </div>
        </div>
      ) : (
        /* ========================================================================= */
        /* VIEW 2: FULL CREATE / EDIT WORKSHEET WORKSPACE */
        /* ========================================================================= */
        <div className="space-y-5 print:hidden">
          {/* Editor Top Navigation & Actions Bar */}
          <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    if (draftForm) {
                      setUnsavedDraftConfirm(true);
                    } else {
                      setViewMode('list');
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition cursor-pointer whitespace-nowrap"
                >
                  <ArrowRight className="w-4 h-4" />
                  <span>بازگشت به فهرست مشاغل</span>
                </button>

                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h1 className="text-base sm:text-lg font-black text-slate-900">
                      {draftForm
                        ? 'ایجاد کاربرگ JHA جدید'
                        : `ویرایش کاربرگ JHA — ${activeForm?.jobTitle || ''}`}
                    </h1>
                    {draftForm && (
                      <span className="px-2 py-0.5 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-black">
                        پیش‌نویس ذخیره نشده
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500">
                    {draftForm
                      ? 'شغل، وظیفه، گروه مواجهه (SEG) و جدول خطرات را تکمیل و سپس دکمه «ثبت و ذخیره کاربرگ جدید» را بزنید.'
                      : activeForm
                      ? `${activeForm.taskName} · کد مدرک: ${activeForm.documentCode}`
                      : ''}
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                {onNavigateToAgents && (
                  <button
                    onClick={onNavigateToAgents}
                    className="flex items-center gap-1.5 bg-slate-100 hover:bg-slate-200 text-slate-800 px-3 py-2 rounded-xl text-xs font-bold transition cursor-pointer whitespace-nowrap"
                  >
                    <Database className="w-4 h-4 text-slate-600" />
                    <span>بانک عوامل ۵ دسته</span>
                  </button>
                )}
                {activeForm && (
                  <>
                    <button
                      onClick={handleSaveActiveForm}
                      disabled={isSaving}
                      className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    >
                      <Save className="w-4 h-4" />
                      <span>
                        {isSaving
                          ? 'در حال ذخیره...'
                          : draftForm
                          ? 'ثبت و ذخیره کاربرگ جدید'
                          : 'ذخیره تغییرات'}
                      </span>
                    </button>
                    <button
                      onClick={() => setIsPrintModalOpen(true)}
                      className="flex items-center gap-1.5 bg-slate-900 hover:bg-slate-800 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-xs cursor-pointer whitespace-nowrap"
                      title="پیش‌نمایش و چاپ فرم رسمی JHA"
                    >
                      <Printer className="w-4 h-4 text-amber-400" />
                      <span>کاربرگ رسمی</span>
                    </button>
                    {!draftForm && (
                      <button
                        onClick={() => handleDeleteJhaForm(activeForm)}
                        className="p-2 rounded-xl border border-slate-200 text-slate-400 hover:text-rose-600 hover:border-rose-200 transition cursor-pointer"
                        title="حذف این کاربرگ JHA"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>

            {unsavedDraftConfirm && draftForm && (
              <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-300 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2 font-bold text-amber-950">
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>این کاربرگ جدید هنوز در پایگاه داده ذخیره نشده است. قبل از بازگشت ذخیره شود؟</span>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSaving}
                    onClick={async () => {
                      await handleSaveActiveForm();
                      setViewMode('list');
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer whitespace-nowrap"
                  >
                    ذخیره و بازگشت به فهرست
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDraftForm(null);
                      setUnsavedDraftConfirm(false);
                      setViewMode('list');
                    }}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-bold cursor-pointer whitespace-nowrap"
                  >
                    خروج بدون ذخیره
                  </button>
                  <button
                    type="button"
                    onClick={() => setUnsavedDraftConfirm(false)}
                    className="px-3 py-1.5 rounded-lg bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold cursor-pointer"
                  >
                    ادامه ویرایش
                  </button>
                </div>
              </div>
            )}

            {/* When editing a job with multiple tasks (or adding another task to same job), show clean task tabs */}
            {!draftForm && activeForm && formsForActiveJob.length > 0 && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-bold text-slate-500">
                  کاربرگ‌های وظایف این شغل:
                </span>
                {formsForActiveJob.map((f) => {
                  const isCurrent = f.id === activeForm.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setSelectedFormId(f.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-bold transition cursor-pointer ${
                        isCurrent
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                      }`}
                    >
                      {f.taskName}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => startCreateWorksheet(activeForm.jobId)}
                  className="px-3 py-1.5 rounded-lg text-xs font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200 transition cursor-pointer flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>کاربرگ وظیفه جدید برای این شغل</span>
                </button>
              </div>
            )}
          </div>

          {/* Active Form Workspace */}
          {!activeForm ? (
            <div className="bg-white rounded-2xl p-12 border border-slate-200 text-center space-y-3">
              <FileText className="w-10 h-10 text-slate-300 mx-auto" />
              <p className="text-xs font-bold text-slate-700">
                کاربرگی برای ویرایش انتخاب نشده است.
              </p>
              <button
                onClick={() => startCreateWorksheet()}
                className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 transition cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>ایجاد کاربرگ جدید</span>
              </button>
            </div>
          ) : (
            <div className="space-y-5">
              {/* Card 1: Job, Task & Per-Task SEG Assignment Metadata */}
              <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-xs space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
                  <div className="flex items-center gap-2">
                    <Briefcase className="w-4 h-4 text-indigo-600" />
                    <h2 className="text-sm font-black text-slate-900">
                      مشخصات شغل، وظیفه و گروه مواجهه مشابه (SEG) مختص این وظیفه
                    </h2>
                  </div>
                  <span className="text-[11px] font-mono font-bold text-slate-500">
                    {activeForm.documentCode}
                  </span>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                  <div>
                    <label className="block font-bold text-slate-700 mb-1">شغل (Job):</label>
                    <select
                      value={activeForm.jobId}
                      onChange={(e) => {
                        const job = jobs.find((j) => j.id === e.target.value);
                        const dept = departments.find((d) => d.id === job?.departmentId);
                        const jobTasks = activities.filter((a) => a.jobId === e.target.value);
                        const firstTask = jobTasks[0];
                        const linkedSeg = segs.find((s) => s.id === firstTask?.segId);
                        updateActiveFormLocal((prev) => ({
                          ...prev,
                          jobId: e.target.value,
                          jobTitle: job?.title || '',
                          departmentId: dept?.id || job?.departmentId || prev.departmentId,
                          departmentName: dept?.name || job?.departmentName || prev.departmentName,
                          ...(draftForm
                            ? {
                                taskId: firstTask?.id || '',
                                taskName: firstTask?.name || '',
                                taskType: firstTask?.taskType || 'روتین',
                                segId: linkedSeg?.id || firstTask?.segId || prev.segId,
                                segCode: linkedSeg?.code || firstTask?.segCode || prev.segCode,
                                segName: linkedSeg?.name || firstTask?.segName || prev.segName,
                                documentCode: `BIPC-JHA-${(job?.code || 'JOB').slice(0, 6)}-${String(
                                  jhaForms.length + 1
                                ).padStart(2, '0')}`
                              }
                            : {})
                        }));
                      }}
                      className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900"
                    >
                      {[...jobsWithoutJha, ...jobs.filter((j) => !jobsWithoutJha.some((u) => u.id === j.id))].map(
                        (j) => {
                          const hasNoWorksheet = jobsWithoutJha.some((u) => u.id === j.id);
                          return (
                            <option key={j.id} value={j.id}>
                              {j.title} ({j.departmentName}){hasNoWorksheet ? ' — بدون کاربرگ' : ''}
                            </option>
                          );
                        }
                      )}
                    </select>
                  </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-slate-700">انتخاب وظیفه تعریف‌شده:</label>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickTaskForm({
                        jobId: activeForm.jobId,
                        name: '',
                        taskType: 'روتین',
                        segId: activeForm.segId || segs[0]?.id || '',
                        frequency: 'روزانه',
                        durationMinutes: 120,
                        description: ''
                      });
                      setIsQuickTaskModalOpen(true);
                    }}
                    className="text-[10px] font-bold text-indigo-600 hover:underline cursor-pointer"
                  >
                    + تعریف وظیفه جدید
                  </button>
                </div>
                <select
                  value={activeForm.taskId || ''}
                  onChange={(e) => {
                    const t = activities.find((a) => a.id === e.target.value);
                    if (!t) {
                      updateActiveFormLocal((prev) => ({ ...prev, taskId: '' }));
                      return;
                    }
                    const linkedSeg = segs.find((s) => s.id === t.segId);
                    updateActiveFormLocal((prev) => ({
                      ...prev,
                      taskId: t.id,
                      taskName: t.name,
                      taskType: t.taskType || prev.taskType,
                      segId: linkedSeg?.id || t.segId || prev.segId,
                      segCode: linkedSeg?.code || t.segCode || prev.segCode,
                      segName: linkedSeg?.name || t.segName || prev.segName
                    }));
                  }}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900"
                >
                  <option value="">-- انتخاب از وظایف شغل (یا تایپ دستی) --</option>
                  {tasksForActiveJob.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.taskType || 'روتین'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  عنوان وظیفه در فرم JHA (انتخاب یا تایپ):
                </label>
                <ComboSelectInput
                  value={activeForm.taskName}
                  onChange={(val) =>
                    updateActiveFormLocal((prev) => ({ ...prev, taskName: val }))
                  }
                  options={activeFormTaskOptions}
                  placeholder="انتخاب از لیست یا تایپ عنوان وظیفه..."
                  inputClassName="bg-slate-50 font-bold text-slate-900"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">نوع وظیفه:</label>
                <select
                  value={activeForm.taskType}
                  onChange={(e) =>
                    updateActiveFormLocal((prev) => ({
                      ...prev,
                      taskType: e.target.value as 'روتین' | 'غیرروتین' | 'اضطراری'
                    }))
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold text-slate-900"
                >
                  <option value="روتین">روتین</option>
                  <option value="غیرروتین">غیرروتین</option>
                  <option value="اضطراری">اضطراری</option>
                </select>
              </div>
            </div>

            {/* Per-Task SEG Assignment + Metadata */}
            <div className="grid grid-cols-1 md:grid-cols-12 gap-3 text-xs pt-2 border-t border-slate-100">
              <div className="md:col-span-6">
                <div className="flex items-center justify-between mb-1">
                  <label className="font-bold text-teal-800 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-teal-600" />
                    <span>گروه مواجهه مشابه (SEG) اختصاصی این وظیفه:</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickSegForm({
                        code: '',
                        name: '',
                        departmentId: activeForm.departmentId,
                        memberCount: 5,
                        description: ''
                      });
                      setIsQuickSegModalOpen(true);
                    }}
                    className="text-[10px] font-bold text-teal-700 hover:underline cursor-pointer"
                  >
                    + تعریف SEG جدید
                  </button>
                </div>
                <select
                  value={activeForm.segId || ''}
                  onChange={(e) => {
                    const seg = segs.find((s) => s.id === e.target.value);
                    updateActiveFormLocal((prev) => ({
                      ...prev,
                      segId: seg?.id || '',
                      segCode: seg?.code || '',
                      segName: seg?.name || 'تعیین نشده'
                    }));
                  }}
                  className="w-full bg-teal-50/50 border border-teal-300 rounded-xl p-2.5 font-bold text-teal-950"
                >
                  <option value="">-- انتخاب گروه مواجهه مشابه (SEG) برای این وظیفه --</option>
                  {segs.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.code}] {s.name} ({s.memberCount} نفر)
                    </option>
                  ))}
                </select>
              </div>

              <div className="md:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">کد مدرک:</label>
                <input
                  type="text"
                  value={activeForm.documentCode}
                  onChange={(e) =>
                    updateActiveFormLocal((prev) => ({ ...prev, documentCode: e.target.value }))
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono text-slate-800"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">ارزیاب (انتخاب یا تایپ):</label>
                <ComboSelectInput
                  value={activeForm.assessorName}
                  onChange={(val) =>
                    updateActiveFormLocal((prev) => ({ ...prev, assessorName: val }))
                  }
                  options={jhaSuggestionPools.assessorNames}
                  placeholder="انتخاب یا تایپ نام ارزیاب..."
                  inputClassName="bg-slate-50 text-slate-800"
                />
              </div>

              <div className="md:col-span-2">
                <label className="block font-bold text-slate-700 mb-1">تاریخ ارزیابی:</label>
                <input
                  type="text"
                  value={activeForm.assessmentDate}
                  onChange={(e) =>
                    updateActiveFormLocal((prev) => ({ ...prev, assessmentDate: e.target.value }))
                  }
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono text-slate-800"
                />
              </div>
            </div>
          </div>

          {/* Card 2: Hazards Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-3 bg-white rounded-2xl p-4 border border-slate-200 shadow-xs">
            <div className="flex items-center gap-2">
              <Layers className="w-4 h-4 text-indigo-600" />
              <span className="text-xs sm:text-sm font-black text-slate-900">
                جدول خطرات و ماتریس ارزیابی ریسک JHA ({activeForm.hazards.length} ردیف خطر)
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() => {
                  setPickerCategory('all');
                  setIsAgentPickerOpen(true);
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>افزودن خطر از بانک ۵ دسته کلی</span>
              </button>

              <button
                onClick={handleAddCustomHazard}
                className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>افزودن خطر سفارشی</span>
              </button>
            </div>
          </div>

          {/* Card 3: Interactive Hazard Entries List */}
          {activeForm.hazards.length === 0 ? (
            <div className="bg-white rounded-2xl p-10 border border-dashed border-slate-300 text-center space-y-3">
              <p className="text-xs font-bold text-slate-600">
                هنوز خطری برای وظیفه «{activeForm.taskName}» ثبت نشده است.
              </p>
              <button
                onClick={() => setIsAgentPickerOpen(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-bold hover:bg-indigo-700 cursor-pointer"
              >
                <Database className="w-3.5 h-3.5" />
                <span>انتخاب از عوامل زیان‌آور ۵ دسته کلی</span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              {activeForm.hazards.map((hazard, hIndex) => {
                const maxRisk = Math.max(...hazard.consequences.map((c) => c.riskScore), 0);
                const hasHighSeverity = hazard.consequences.some((c) => c.severity >= 7);

                return (
                  <div
                    key={hazard.id}
                    className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden"
                  >
                    {/* Hazard Card Header */}
                    <div className="px-5 py-3.5 bg-slate-50 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="w-6 h-6 rounded-lg bg-slate-900 text-white text-xs font-mono tabular-nums font-bold flex items-center justify-center">
                          {hIndex + 1}
                        </span>

                        <select
                          value={hazard.category}
                          onChange={(e) =>
                            updateHazard(hazard.id, (h) => ({
                              ...h,
                              category: e.target.value as FiveHazardCategory
                            }))
                          }
                          className="bg-white border border-slate-300 rounded-lg px-2 py-1 text-[11px] font-bold text-slate-700"
                        >
                          {Object.values(FIVE_CATEGORY_META).map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.shortLabel}
                            </option>
                          ))}
                        </select>

                        <div className="min-w-[230px] sm:min-w-[320px] flex-1">
                          <ComboSelectInput
                            compact
                            value={hazard.hazardTitle}
                            onChange={(val) =>
                              updateHazard(hazard.id, (h) => ({ ...h, hazardTitle: val }))
                            }
                            onSelectOption={(opt) => {
                              const matchedAgent = agents.find((a) => a.name === opt.value);
                              if (!matchedAgent) return;
                              updateHazard(hazard.id, (h) => {
                                const isBlankDefaults =
                                  (h.causes.filter(Boolean).length === 0 ||
                                    h.hazardTitle === 'عامل زیان‌آور / خطر جدید') &&
                                  h.existingControls.sop.filter(Boolean).length === 0 &&
                                  h.existingControls.ppe.filter(Boolean).length === 0;
                                if (!isBlankDefaults) {
                                  return {
                                    ...h,
                                    agentId: matchedAgent.id,
                                    category: matchedAgent.category,
                                    hazardTitle: matchedAgent.name
                                  };
                                }
                                const nextCons: JhaConsequenceRow[] =
                                  matchedAgent.defaultConsequences.length > 0
                                    ? matchedAgent.defaultConsequences.map((c, idx) => ({
                                        id: `JC-${Date.now()}-${idx}`,
                                        consequence: c,
                                        severity: idx === 0 ? 5 : 3,
                                        probability: 3,
                                        riskScore: (idx === 0 ? 5 : 3) * 3,
                                        riskZone: computeRiskZone(idx === 0 ? 5 : 3, 3)
                                      }))
                                    : h.consequences;
                                return {
                                  ...h,
                                  agentId: matchedAgent.id,
                                  category: matchedAgent.category,
                                  hazardTitle: matchedAgent.name,
                                  causes:
                                    matchedAgent.defaultCauses.length > 0
                                      ? [...matchedAgent.defaultCauses]
                                      : h.causes,
                                  consequences: nextCons,
                                  existingControls: {
                                    sop: [...matchedAgent.defaultSopControls],
                                    ppe: [...matchedAgent.defaultPpeControls],
                                    other: [...matchedAgent.defaultOtherControls]
                                  },
                                  legalRequirements: [...matchedAgent.defaultLegalRequirements],
                                  recommendations: [...matchedAgent.defaultRecommendations]
                                };
                              });
                            }}
                            options={jhaSuggestionPools.hazardTitles}
                            currentCategory={hazard.category}
                            placeholder="انتخاب از عوامل بانک یا تایپ عنوان خطر..."
                            inputClassName="font-black text-slate-900"
                          />
                        </div>
                      </div>

                      <div className="flex items-center gap-2">
                        <span
                          className={`text-[11px] font-mono tabular-nums font-bold px-2.5 py-1 rounded-lg ${
                            hasHighSeverity || maxRisk >= 21
                              ? 'bg-rose-100 text-rose-800'
                              : maxRisk >= 10
                              ? 'bg-amber-100 text-amber-800'
                              : 'bg-emerald-100 text-emerald-800'
                          }`}
                        >
                          بیشینه R = {maxRisk}
                        </span>

                        <button
                          onClick={() => handleAiSuggestForHazard(hazard)}
                          disabled={aiLoadingHazardId === hazard.id}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-purple-50 hover:bg-purple-100 text-purple-800 border border-purple-200 text-[11px] font-bold transition cursor-pointer"
                          title="تولید پیشنهاد اصلاحی هوشمند با موتور ۱۶ فصل"
                        >
                          <Sparkles className="w-3.5 h-3.5 text-purple-600" />
                          <span>
                            {aiLoadingHazardId === hazard.id ? 'در حال پردازش...' : 'پیشنهاد AI'}
                          </span>
                        </button>

                        <button
                          onClick={() => removeHazard(hazard.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 cursor-pointer"
                          title="حذف این ردیف خطر"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Hazard Body */}
                    <div className="p-5 space-y-4 text-xs">
                      {/* Row A: Causes & Consequences + Risk Matrix S / P / R */}
                      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                        {/* Causes */}
                        <div className="lg:col-span-4">
                          <MultiPresetTextarea
                            label="علت‌های بروز خطر (هر سطر یک علت):"
                            value={fromLines(hazard.causes)}
                            onChange={(val) =>
                              updateHazard(hazard.id, (h) => ({
                                ...h,
                                causes: toLines(val)
                              }))
                            }
                            options={jhaSuggestionPools.causes}
                            currentCategory={hazard.category}
                            rows={Math.max(4, hazard.consequences.length + 1)}
                            placeholder="از لیست آماده انتخاب کنید یا علت را بنویسید..."
                            textareaClassName="bg-slate-50"
                          />
                        </div>

                        {/* Multi-Consequence + S / P / R Risk Matrix Table */}
                        <div className="lg:col-span-8 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="font-bold text-slate-700">
                              پیامدها و ماتریس ریسک JHA (شدت S × احتمال P = R):
                            </label>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => {
                                  setConsequencePickerSearch('');
                                  setConsequencePickerOnlyCat(true);
                                  setConsequencePickerHazardId((prev) =>
                                    prev === hazard.id ? null : hazard.id
                                  );
                                }}
                                className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[10px] font-bold border transition cursor-pointer ${
                                  consequencePickerHazardId === hazard.id
                                    ? 'bg-indigo-600 text-white border-indigo-600'
                                    : 'bg-white hover:bg-indigo-50 text-indigo-700 border-indigo-200'
                                }`}
                              >
                                <ListChecks className="w-3 h-3" />
                                <span>انتخاب پیامد از لیست</span>
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  updateHazard(hazard.id, (h) => ({
                                    ...h,
                                    consequences: [
                                      ...h.consequences,
                                      {
                                        id: `JC-${Date.now()}`,
                                        consequence: '',
                                        severity: 3,
                                        probability: 3,
                                        riskScore: 9,
                                        riskZone: 'low'
                                      }
                                    ]
                                  }))
                                }
                                className="text-[11px] font-bold text-indigo-700 hover:underline flex items-center gap-1 cursor-pointer"
                              >
                                <Plus className="w-3 h-3" />
                                <span>افزودن ردیف پیامد</span>
                              </button>
                            </div>
                          </div>

                          {/* Multi-Select Consequence Presets Drawer */}
                          {consequencePickerHazardId === hazard.id && (
                            <div className="p-2.5 rounded-xl bg-slate-50 border border-indigo-200 shadow-xs space-y-2 animate-fadeIn">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <div className="relative flex-1 min-w-[160px]">
                                  <Search className="w-3 h-3 text-slate-400 absolute right-2.5 top-2" />
                                  <input
                                    type="text"
                                    value={consequencePickerSearch}
                                    onChange={(e) => setConsequencePickerSearch(e.target.value)}
                                    placeholder="جستجو در پیامدهای آماده..."
                                    className="w-full pr-7 pl-2 py-1 bg-white border border-slate-200 rounded-lg text-[11px] text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setConsequencePickerOnlyCat((prev) => !prev)}
                                  className="px-2 py-1 rounded-lg bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-[10px] font-bold cursor-pointer"
                                >
                                  {consequencePickerOnlyCat ? 'نمایش همه دسته‌ها' : 'فقط همین دسته'}
                                </button>
                              </div>

                              <div className="max-h-36 overflow-y-auto space-y-1">
                                {(consequencePickerOnlyCat
                                  ? jhaSuggestionPools.consequences.filter(
                                      (o) => !o.category || o.category === hazard.category
                                    )
                                  : jhaSuggestionPools.consequences
                                )
                                  .filter(
                                    (o) =>
                                      !consequencePickerSearch.trim() ||
                                      o.value
                                        .toLowerCase()
                                        .includes(consequencePickerSearch.trim().toLowerCase())
                                  )
                                  .map((opt) => {
                                    const exists = hazard.consequences.some(
                                      (c) => c.consequence.trim() === opt.value.trim()
                                    );
                                    return (
                                      <button
                                        key={opt.value}
                                        type="button"
                                        onClick={() =>
                                          updateHazard(hazard.id, (h) => {
                                            if (exists) {
                                              const filtered = h.consequences.filter(
                                                (c) => c.consequence.trim() !== opt.value.trim()
                                              );
                                              return {
                                                ...h,
                                                consequences:
                                                  filtered.length > 0 ? filtered : h.consequences
                                              };
                                            }
                                            const cleaned = h.consequences.filter(
                                              (c) =>
                                                c.consequence.trim() !== '' &&
                                                c.consequence.trim() !== 'پیامد احتمالی'
                                            );
                                            return {
                                              ...h,
                                              consequences: [
                                                ...cleaned,
                                                {
                                                  id: `JC-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
                                                  consequence: opt.value,
                                                  severity: 4,
                                                  probability: 3,
                                                  riskScore: 12,
                                                  riskZone: 'moderate'
                                                }
                                              ]
                                            };
                                          })
                                        }
                                        className={`w-full text-right px-2.5 py-1.5 rounded-lg text-[11px] flex items-center justify-between gap-2 transition cursor-pointer ${
                                          exists
                                            ? 'bg-emerald-50 text-emerald-900 border border-emerald-200 font-bold'
                                            : 'bg-white hover:bg-indigo-50 text-slate-700 border border-slate-100'
                                        }`}
                                      >
                                        <span>{opt.value}</span>
                                        {exists ? (
                                          <span className="flex items-center gap-0.5 text-[10px] text-emerald-700 shrink-0 font-bold">
                                            <Check className="w-3 h-3" />
                                            در جدول است
                                          </span>
                                        ) : (
                                          <span className="text-[10px] text-indigo-600 shrink-0 font-bold">
                                            + افزودن به جدول
                                          </span>
                                        )}
                                      </button>
                                    );
                                  })}
                              </div>
                            </div>
                          )}

                          <div className="border border-slate-200 rounded-xl overflow-hidden">
                            <table className="w-full text-right text-xs">
                              <thead className="bg-slate-100 text-slate-700 font-bold border-b border-slate-200">
                                <tr>
                                  <th className="p-2">پیامد (Consequence)</th>
                                  <th className="p-2 w-16 text-center">شدت (S)</th>
                                  <th className="p-2 w-16 text-center">احتمال (P)</th>
                                  <th className="p-2 w-24 text-center">ریسک (R)</th>
                                  <th className="p-2 w-10 text-center">حذف</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {hazard.consequences.map((cRow) => {
                                  const style = getRiskCellStyle(cRow.severity, cRow.probability);
                                  return (
                                    <tr key={cRow.id}>
                                      <td className="p-1.5">
                                        <ComboSelectInput
                                          compact
                                          value={cRow.consequence}
                                          onChange={(val) =>
                                            updateHazard(hazard.id, (h) => ({
                                              ...h,
                                              consequences: h.consequences.map((c) =>
                                                c.id === cRow.id
                                                  ? { ...c, consequence: val }
                                                  : c
                                              )
                                            }))
                                          }
                                          options={jhaSuggestionPools.consequences}
                                          currentCategory={hazard.category}
                                          placeholder="انتخاب از لیست یا تایپ شرح پیامد..."
                                          inputClassName="font-medium text-slate-800"
                                        />
                                      </td>
                                      <td className="p-1.5 text-center">
                                        <input
                                          type="number"
                                          min={1}
                                          max={10}
                                          value={cRow.severity}
                                          onChange={(e) => {
                                            const sev = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                                            updateHazard(hazard.id, (h) => ({
                                              ...h,
                                              consequences: h.consequences.map((c) =>
                                                c.id === cRow.id
                                                  ? {
                                                      ...c,
                                                      severity: sev,
                                                      riskScore: sev * c.probability,
                                                      riskZone: computeRiskZone(sev, c.probability)
                                                    }
                                                  : c
                                              )
                                            }));
                                          }}
                                          className="w-14 bg-white border border-slate-200 rounded-lg p-1.5 text-center font-mono tabular-nums font-bold"
                                        />
                                      </td>
                                      <td className="p-1.5 text-center">
                                        <input
                                          type="number"
                                          min={1}
                                          max={10}
                                          value={cRow.probability}
                                          onChange={(e) => {
                                            const prob = Math.max(1, Math.min(10, Number(e.target.value) || 1));
                                            updateHazard(hazard.id, (h) => ({
                                              ...h,
                                              consequences: h.consequences.map((c) =>
                                                c.id === cRow.id
                                                  ? {
                                                      ...c,
                                                      probability: prob,
                                                      riskScore: c.severity * prob,
                                                      riskZone: computeRiskZone(c.severity, prob)
                                                    }
                                                  : c
                                              )
                                            }));
                                          }}
                                          className="w-14 bg-white border border-slate-200 rounded-lg p-1.5 text-center font-mono tabular-nums font-bold"
                                        />
                                      </td>
                                      <td className="p-1.5 text-center">
                                        <span
                                          className={`inline-block w-full py-1 px-2 rounded-lg font-mono tabular-nums font-black text-xs ${style.bg}`}
                                          title={style.label}
                                        >
                                          {formatRiskDisplay(cRow.severity, cRow.probability)}
                                        </span>
                                      </td>
                                      <td className="p-1.5 text-center">
                                        <button
                                          type="button"
                                          disabled={hazard.consequences.length <= 1}
                                          onClick={() =>
                                            updateHazard(hazard.id, (h) => ({
                                              ...h,
                                              consequences: h.consequences.filter(
                                                (c) => c.id !== cRow.id
                                              )
                                            }))
                                          }
                                          className="p-1 text-slate-400 hover:text-rose-600 disabled:opacity-30 cursor-pointer"
                                        >
                                          <X className="w-3.5 h-3.5" />
                                        </button>
                                      </td>
                                    </tr>
                                  );
                                })}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>

                      {/* Row B: Existing Controls (SOP | PPE | Other) */}
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
                        <MultiPresetTextarea
                          label="اقدامات کنترلی موجود — SOP:"
                          value={fromLines(hazard.existingControls.sop)}
                          onChange={(val) =>
                            updateHazard(hazard.id, (h) => ({
                              ...h,
                              existingControls: {
                                ...h.existingControls,
                                sop: toLines(val)
                              }
                            }))
                          }
                          options={jhaSuggestionPools.sop}
                          currentCategory={hazard.category}
                          rows={3}
                          placeholder="روش اجرایی / دستورالعمل..."
                          textareaClassName="bg-slate-50"
                        />

                        <MultiPresetTextarea
                          label="اقدامات کنترلی موجود — PPE:"
                          value={fromLines(hazard.existingControls.ppe)}
                          onChange={(val) =>
                            updateHazard(hazard.id, (h) => ({
                              ...h,
                              existingControls: {
                                ...h.existingControls,
                                ppe: toLines(val)
                              }
                            }))
                          }
                          options={jhaSuggestionPools.ppe}
                          currentCategory={hazard.category}
                          rows={3}
                          placeholder="گوشی ایمنی، ماسک، دستکش..."
                          textareaClassName="bg-slate-50"
                        />

                        <MultiPresetTextarea
                          label="سایر اقدامات کنترلی موجود:"
                          value={fromLines(hazard.existingControls.other)}
                          onChange={(val) =>
                            updateHazard(hazard.id, (h) => ({
                              ...h,
                              existingControls: {
                                ...h.existingControls,
                                other: toLines(val)
                              }
                            }))
                          }
                          options={jhaSuggestionPools.otherControls}
                          currentCategory={hazard.category}
                          rows={3}
                          placeholder="تهویه، PM، آموزش، کلینیک..."
                          textareaClassName="bg-slate-50"
                        />
                      </div>

                      {/* Row C: Legal Requirements & Recommendations */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-2 border-t border-slate-100">
                        <MultiPresetTextarea
                          label="الزامات قانونی (هر سطر یک مورد):"
                          value={fromLines(hazard.legalRequirements)}
                          onChange={(val) =>
                            updateHazard(hazard.id, (h) => ({
                              ...h,
                              legalRequirements: toLines(val)
                            }))
                          }
                          options={jhaSuggestionPools.legal}
                          currentCategory={hazard.category}
                          rows={3}
                          placeholder="آیین‌نامه معاینات شغلی، پایش عوامل زیان‌آور..."
                          textareaClassName="bg-slate-50"
                        />

                        <MultiPresetTextarea
                          label="پیشنهادات اصلاحی و پیشگیرانه (هر سطر یک مورد):"
                          value={fromLines(hazard.recommendations)}
                          onChange={(val) =>
                            updateHazard(hazard.id, (h) => ({
                              ...h,
                              recommendations: toLines(val)
                            }))
                          }
                          options={jhaSuggestionPools.recommendations}
                          currentCategory={hazard.category}
                          rows={3}
                          placeholder="پیشنهادات کنترلی مهندسی، مدیریتی و آموزشی..."
                          textareaClassName="bg-slate-50"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
              </div>
            )}

              {/* Sticky Bottom Save & Print Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white p-4 rounded-2xl shadow-lg">
                <div className="text-xs">
                  <span className="font-bold text-amber-300 block">
                    وظیفه جاری: {activeForm.taskName || 'تعیین نشده'}
                  </span>
                  <span className="text-[11px] text-slate-300">
                    گروه مواجهه (SEG): {activeForm.segCode ? `[${activeForm.segCode}] ` : ''}
                    {activeForm.segName || 'تعیین نشده'}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    onClick={handleSaveActiveForm}
                    disabled={isSaving}
                    className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs transition cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>
                      {isSaving
                        ? 'در حال ذخیره...'
                        : draftForm
                        ? 'ثبت و ذخیره کاربرگ جدید'
                        : 'ذخیره نهایی فرم JHA و SEG وظیفه'}
                    </span>
                  </button>
                  <button
                    onClick={() => setIsPrintModalOpen(true)}
                    className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-white font-bold text-xs border border-white/20 transition cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-amber-400" />
                    <span>چاپ کاربرگ رسمی JHA</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: PICK HAZARD FROM 5-CATEGORY HARMFUL AGENTS BANK */}
      {/* ========================================================================= */}
      {isAgentPickerOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto print:hidden">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl max-h-[90vh] overflow-y-auto space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div>
                <h3 className="font-black text-base text-slate-900">
                  انتخاب عامل زیان‌آور از بانک ۵ دسته کلی
                </h3>
                <p className="text-[11px] text-slate-500">
                  با انتخاب هر عامل، علل، پیامدها، کنترل‌های SOP/PPE، الزامات قانونی و پیشنهادات به صورت خودکار درج می‌شوند.
                </p>
              </div>
              <button
                onClick={() => setIsAgentPickerOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                onClick={() => setPickerCategory('all')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                  pickerCategory === 'all'
                    ? 'bg-slate-900 text-white'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                همه ({agents.length})
              </button>
              {Object.values(FIVE_CATEGORY_META).map((m) => (
                <button
                  key={m.id}
                  onClick={() => setPickerCategory(m.id)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
                    pickerCategory === m.id
                      ? 'bg-indigo-600 text-white'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
                >
                  {m.shortLabel} ({agents.filter((a) => a.category === m.id).length})
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-[55vh] overflow-y-auto">
              {agents
                .filter((a) => pickerCategory === 'all' || a.category === pickerCategory)
                .map((agent) => (
                  <button
                    key={agent.id}
                    type="button"
                    onClick={() => handleAddHazardFromAgent(agent)}
                    className="p-3.5 rounded-2xl border border-slate-200 hover:border-indigo-400 hover:bg-indigo-50/30 text-right transition flex flex-col justify-between gap-2 cursor-pointer"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                          {FIVE_CATEGORY_META[agent.category].shortLabel}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400">{agent.code}</span>
                      </div>
                      <h4 className="text-xs font-black text-slate-900">{agent.name}</h4>
                      <p className="text-[11px] text-slate-500 mt-1 line-clamp-2">
                        {agent.description}
                      </p>
                    </div>
                    <span className="text-[11px] font-bold text-indigo-700">
                      + افزودن به جدول JHA
                    </span>
                  </button>
                ))}
            </div>
          </div>
        </div>
      )}



      {/* ========================================================================= */}
      {/* MODAL: QUICK CREATE TASK WITH DEDICATED SEG */}
      {/* ========================================================================= */}
      {isQuickTaskModalOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-black text-sm text-slate-900">
                تعریف وظیفه شغلی و تخصیص گروه مواجهه (SEG)
              </h3>
              <button
                onClick={() => setIsQuickTaskModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateQuickTask} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold text-slate-700 mb-1">شغل مربوطه:</label>
                <select
                  value={quickTaskForm.jobId}
                  onChange={(e) => setQuickTaskForm({ ...quickTaskForm, jobId: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold"
                >
                  {jobs.map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  عنوان وظیفه * (انتخاب یا تایپ):
                </label>
                <ComboSelectInput
                  required
                  value={quickTaskForm.name}
                  onChange={(val) => setQuickTaskForm({ ...quickTaskForm, name: val })}
                  options={jhaSuggestionPools.taskNames}
                  placeholder="انتخاب از لیست وظایف یا تایپ دستی..."
                  inputClassName="bg-slate-50 font-bold"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">نوع وظیفه:</label>
                  <select
                    value={quickTaskForm.taskType}
                    onChange={(e) =>
                      setQuickTaskForm({
                        ...quickTaskForm,
                        taskType: e.target.value as 'روتین' | 'غیرروتین' | 'اضطراری'
                      })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold"
                  >
                    <option value="روتین">روتین</option>
                    <option value="غیرروتین">غیرروتین</option>
                    <option value="اضطراری">اضطراری</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">مدت مواجهه (دقیقه):</label>
                  <input
                    type="number"
                    value={quickTaskForm.durationMinutes}
                    onChange={(e) =>
                      setQuickTaskForm({
                        ...quickTaskForm,
                        durationMinutes: Number(e.target.value)
                      })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-teal-800 mb-1">
                  گروه مواجهه مشابه (SEG) مختص این وظیفه:
                </label>
                <select
                  value={quickTaskForm.segId}
                  onChange={(e) => setQuickTaskForm({ ...quickTaskForm, segId: e.target.value })}
                  className="w-full bg-teal-50/50 border border-teal-300 rounded-xl p-2.5 font-bold text-teal-950"
                >
                  <option value="">-- انتخاب SEG --</option>
                  {segs.map((s) => (
                    <option key={s.id} value={s.id}>
                      [{s.code}] {s.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsQuickTaskModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-indigo-600 text-white font-bold shadow-sm cursor-pointer"
                >
                  ثبت وظیفه و SEG
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: QUICK CREATE SEG FOR TASK */}
      {/* ========================================================================= */}
      {isQuickSegModalOpen && (
        <div className="fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-black text-sm text-slate-900">
                تعریف گروه مواجهه مشابه (SEG) جدید برای وظیفه
              </h3>
              <button
                onClick={() => setIsQuickSegModalOpen(false)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleCreateQuickSeg} className="space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">کد SEG (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={quickSegForm.code}
                    onChange={(val) => setQuickSegForm({ ...quickSegForm, code: val })}
                    options={jhaSuggestionPools.segCodes}
                    placeholder="SEG-TSK-01"
                    dir="ltr"
                    inputClassName="bg-slate-50 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">تعداد نفرات:</label>
                  <input
                    type="number"
                    value={quickSegForm.memberCount}
                    onChange={(e) =>
                      setQuickSegForm({ ...quickSegForm, memberCount: Number(e.target.value) })
                    }
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  نام گروه مواجهه * (انتخاب یا تایپ):
                </label>
                <ComboSelectInput
                  required
                  value={quickSegForm.name}
                  onChange={(val) => setQuickSegForm({ ...quickSegForm, name: val })}
                  options={jhaSuggestionPools.segNames}
                  placeholder="انتخاب از گروه‌های مواجهه یا تایپ نام جدید..."
                  inputClassName="bg-slate-50 font-bold"
                />
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  توضیح همگنی مواجهه (انتخاب یا تایپ):
                </label>
                <ComboSelectInput
                  value={quickSegForm.description}
                  onChange={(val) =>
                    setQuickSegForm({ ...quickSegForm, description: val })
                  }
                  options={jhaSuggestionPools.segDescriptions}
                  placeholder="انتخاب توضیح همگنی مواجهه یا تایپ..."
                  inputClassName="bg-slate-50"
                />
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsQuickSegModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-slate-100 text-slate-700 font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-5 py-2 rounded-xl bg-teal-600 text-white font-bold shadow-sm cursor-pointer"
                >
                  ثبت SEG و تخصیص به وظیفه
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: OFFICIAL PRINTABLE A4 LANDSCAPE JHA WORKSHEET (MATCHING PDF LAYOUT) */}
      {/* ========================================================================= */}
      {isPrintModalOpen && activeForm && (
        <div className="fixed inset-0 z-[70] bg-slate-900/85 backdrop-blur-sm flex items-start justify-center p-2 sm:p-5 overflow-y-auto print:static print:bg-white print:p-0">
          <div className="bg-white rounded-2xl max-w-[1300px] w-full shadow-2xl overflow-hidden print:shadow-none print:rounded-none print:max-w-full">
            {/* Top Modal Toolbar (Hidden when printing) */}
            <div className="px-5 py-3.5 bg-slate-900 text-white flex flex-wrap items-center justify-between gap-3 print:hidden">
              <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
                <div className="flex items-center gap-2">
                  <Printer className="w-4 h-4 text-amber-400" />
                  <span>پیش‌نمایش کاربرگ رسمی JHA</span>
                </div>
                {!draftForm && formsForActiveJob.length > 1 && (
                  <select
                    value={activeForm.id}
                    onChange={(e) => setSelectedFormId(e.target.value)}
                    className="bg-slate-800 border border-slate-700 rounded-lg px-2.5 py-1 text-xs font-bold text-white"
                  >
                    {formsForActiveJob.map((f) => (
                      <option key={f.id} value={f.id}>
                        وظیفه: {f.taskName} ({f.segCode || f.segName})
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex items-center gap-2">
                {draftForm && (
                  <button
                    type="button"
                    onClick={handleSaveActiveForm}
                    disabled={isSaving}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-black text-xs cursor-pointer"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSaving ? 'در حال ذخیره...' : 'ثبت و ذخیره کاربرگ'}</span>
                  </button>
                )}
                {viewMode === 'list' && (
                  <button
                    onClick={() => {
                      setIsPrintModalOpen(false);
                      setViewMode('editor');
                    }}
                    className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    <span>ویرایش این کاربرگ</span>
                  </button>
                )}
                <button
                  onClick={() => window.print()}
                  className="flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>چاپ / خروجی PDF (A4 افقی)</span>
                </button>
                <button
                  onClick={() => setIsPrintModalOpen(false)}
                  className="p-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Official Printable JHA Sheet */}
            <div className="p-4 sm:p-6 text-slate-950 space-y-3 print:p-2" dir="rtl">
              {/* Official Document Header Grid */}
              <table className="w-full border-collapse border border-slate-800 text-[11px]">
                <tbody>
                  <tr>
                    <td className="border border-slate-800 p-2 w-1/4 font-black text-center bg-slate-50">
                      <div>{activeForm.organizationName}</div>
                      <div className="text-[10px] font-bold text-slate-600 mt-0.5">
                        واحد: {activeForm.departmentName || '—'}
                      </div>
                    </td>
                    <td className="border border-slate-800 p-2 w-2/4 text-center bg-slate-100">
                      <div className="font-black text-sm text-slate-950">
                        فرم شناسایی خطرات و ارزیابی ریسک به روش JHA
                      </div>
                      <div className="font-mono font-bold text-[11px] tracking-wider text-slate-700 mt-0.5">
                        JOB HAZARD ANALYSIS (JHA)
                      </div>
                    </td>
                    <td className="border border-slate-800 p-2 w-1/4 text-[10px] space-y-0.5 bg-slate-50">
                      <div>
                        <span className="font-bold">کد مدرک:</span>{' '}
                        <span className="font-mono font-black">{activeForm.documentCode}</span>
                      </div>
                      <div>
                        <span className="font-bold">ارزیاب:</span> {activeForm.assessorName}
                      </div>
                      <div>
                        <span className="font-bold">تاریخ:</span>{' '}
                        <span className="font-mono">{activeForm.assessmentDate}</span>
                      </div>
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Job / Task / Task Type / SEG Header Box */}
              <table className="w-full border-collapse border border-slate-800 text-xs">
                <tbody>
                  <tr>
                    <td className="border border-slate-800 p-2 bg-slate-100 font-black w-28">شغل:</td>
                    <td className="border border-slate-800 p-2 font-bold">{activeForm.jobTitle}</td>
                    <td className="border border-slate-800 p-2 bg-slate-100 font-black w-28">نوع وظیفه:</td>
                    <td className="border border-slate-800 p-2 font-bold w-32 text-center">
                      {activeForm.taskType}
                    </td>
                  </tr>
                  <tr>
                    <td className="border border-slate-800 p-2 bg-slate-100 font-black">وظیفه:</td>
                    <td className="border border-slate-800 p-2 font-bold">{activeForm.taskName}</td>
                    <td className="border border-slate-800 p-2 bg-teal-50 font-black text-teal-950">
                      گروه مواجهه (SEG):
                    </td>
                    <td className="border border-slate-800 p-2 font-bold text-teal-950 bg-teal-50/40">
                      {activeForm.segCode ? `[${activeForm.segCode}] ` : ''}
                      {activeForm.segName}
                    </td>
                  </tr>
                </tbody>
              </table>

              {/* Main JHA Table (Exact PDF RTL Columns & Row-Span Grouping) */}
              <table className="w-full border-collapse border border-slate-800 text-[10.5px] leading-relaxed">
                <thead>
                  <tr className="bg-slate-200 text-slate-950 font-black text-center">
                    <th rowSpan={2} className="border border-slate-800 p-1.5 w-8">
                      ردیف
                    </th>
                    <th rowSpan={2} className="border border-slate-800 p-1.5 w-28">
                      خطر
                    </th>
                    <th rowSpan={2} className="border border-slate-800 p-1.5 w-44">
                      علت
                    </th>
                    <th rowSpan={2} className="border border-slate-800 p-1.5 w-36">
                      پیامد
                    </th>
                    <th colSpan={3} className="border border-slate-800 p-1">
                      اقدامات کنترلی موجود
                    </th>
                    <th rowSpan={2} className="border border-slate-800 p-1.5 w-36">
                      الزام قانونی
                    </th>
                    <th colSpan={3} className="border border-slate-800 p-1">
                      Risk Matrix
                    </th>
                    <th rowSpan={2} className="border border-slate-800 p-1.5">
                      پیشنهادات
                    </th>
                  </tr>
                  <tr className="bg-slate-100 text-slate-900 font-bold text-center">
                    <th className="border border-slate-800 p-1 w-28">SOP</th>
                    <th className="border border-slate-800 p-1 w-24">PPE</th>
                    <th className="border border-slate-800 p-1 w-32">سایر اقدامات</th>
                    <th className="border border-slate-800 p-1 w-9">S</th>
                    <th className="border border-slate-800 p-1 w-9">P</th>
                    <th className="border border-slate-800 p-1 w-14">R</th>
                  </tr>
                </thead>
                <tbody>
                  {activeForm.hazards.map((hazard, hIdx) => {
                    const consequences =
                      hazard.consequences.length > 0
                        ? hazard.consequences
                        : [
                            {
                              id: 'empty',
                              consequence: '—',
                              severity: 1,
                              probability: 1,
                              riskScore: 1,
                              riskZone: 'low' as const
                            }
                          ];
                    const rowSpan = consequences.length;

                    return consequences.map((cRow, cIdx) => {
                      const style = getRiskCellStyle(cRow.severity, cRow.probability);
                      const isFirst = cIdx === 0;

                      return (
                        <tr key={`${hazard.id}-${cRow.id}`} className="align-top">
                          {isFirst && (
                            <>
                              <td
                                rowSpan={rowSpan}
                                className="border border-slate-800 p-1.5 text-center font-mono font-bold"
                              >
                                {hIdx + 1}
                              </td>
                              <td
                                rowSpan={rowSpan}
                                className="border border-slate-800 p-1.5 font-black text-slate-900"
                              >
                                {hazard.hazardTitle}
                              </td>
                              <td rowSpan={rowSpan} className="border border-slate-800 p-1.5">
                                {hazard.causes.map((cause, i) => (
                                  <div key={i}>
                                    {i + 1}- {cause}
                                  </div>
                                ))}
                              </td>
                            </>
                          )}

                          {/* Consequence row */}
                          <td className="border border-slate-800 p-1.5 font-medium">
                            {cRow.consequence}
                          </td>

                          {isFirst && (
                            <>
                              <td rowSpan={rowSpan} className="border border-slate-800 p-1.5">
                                {hazard.existingControls.sop.length > 0
                                  ? hazard.existingControls.sop.map((s, i) => (
                                      <div key={i}>
                                        {i + 1}- {s}
                                      </div>
                                    ))
                                  : '—'}
                              </td>
                              <td rowSpan={rowSpan} className="border border-slate-800 p-1.5">
                                {hazard.existingControls.ppe.length > 0
                                  ? hazard.existingControls.ppe.map((p, i) => (
                                      <div key={i}>
                                        {i + 1}- {p}
                                      </div>
                                    ))
                                  : '—'}
                              </td>
                              <td rowSpan={rowSpan} className="border border-slate-800 p-1.5">
                                {hazard.existingControls.other.length > 0
                                  ? hazard.existingControls.other.map((o, i) => (
                                      <div key={i}>
                                        {i + 1}- {o}
                                      </div>
                                    ))
                                  : '—'}
                              </td>
                              <td rowSpan={rowSpan} className="border border-slate-800 p-1.5">
                                {hazard.legalRequirements.map((l, i) => (
                                  <div key={i}>
                                    {i + 1}- {l}
                                  </div>
                                ))}
                              </td>
                            </>
                          )}

                          {/* Risk Matrix S / P / R */}
                          <td className="border border-slate-800 p-1.5 text-center font-mono tabular-nums font-bold">
                            {cRow.severity}
                          </td>
                          <td className="border border-slate-800 p-1.5 text-center font-mono tabular-nums font-bold">
                            {cRow.probability}
                          </td>
                          <td
                            className={`border border-slate-800 p-1.5 text-center font-mono tabular-nums ${style.printBg}`}
                          >
                            {formatRiskDisplay(cRow.severity, cRow.probability)}
                          </td>

                          {isFirst && (
                            <td rowSpan={rowSpan} className="border border-slate-800 p-1.5">
                              {hazard.recommendations.map((rec, i) => (
                                <div key={i}>
                                  {i + 1}- {rec}
                                </div>
                              ))}
                            </td>
                          )}
                        </tr>
                      );
                    });
                  })}
                </tbody>
              </table>

              {/* Legend & Sign-off */}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-600 pt-1">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-bold">راهنمای ماتریس ریسک (R = S × P):</span>
                  <span className="px-2 py-0.5 rounded bg-emerald-200 text-emerald-950 font-bold">
                    سبز: R ≤ 9 (با S &lt; 7) قابل قبول
                  </span>
                  <span className="px-2 py-0.5 rounded bg-amber-200 text-amber-950 font-bold">
                    زرد: 10 ≤ R ≤ 20 نیازمند کنترل ALARP
                  </span>
                  <span className="px-2 py-0.5 rounded bg-rose-200 text-rose-950 font-bold">
                    قرمز: R ≥ 21 یا شدت S ≥ 7 بحرانی / مداخله فوری
                  </span>
                </div>
                <div className="font-bold">
                  تایید و امضای کارشناس بهداشت حرفه‌ای / سرپرست HSE
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
