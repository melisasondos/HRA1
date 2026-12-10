import React, { useState, useEffect, useMemo, useRef } from 'react';
import { 
  GitMerge, 
  Building2, 
  Briefcase, 
  Users, 
  Activity, 
  CheckCircle2, 
  AlertTriangle, 
  ArrowRight, 
  ArrowDown, 
  ArrowLeft,
  Sparkles, 
  RefreshCw, 
  Layers, 
  ShieldCheck, 
  Clock, 
  Calendar, 
  Plus, 
  Trash2, 
  Edit, 
  Eye, 
  FileText, 
  Check, 
  X, 
  Search, 
  HelpCircle,
  TrendingDown,
  Info,
  ChevronDown,
  ChevronUp,
  Download,
  Printer
} from 'lucide-react';
import { 
  HraWorkflowCase, 
  HraFlowchartStepKey, 
  DepartmentItem, 
  JobPositionItem, 
  JobActivityItem, 
  SimilarExposureGroupItem, 
  OrganizationInfo, 
  HazardCategory,
  FiveHazardCategory,
  HarmfulAgentItem,
  ActiveTab
} from '../types';
import { 
  fetchOrganization, 
  fetchDepartments, 
  createDepartment, 
  updateDepartment, 
  deleteDepartment,
  fetchJobs, 
  createJob, 
  updateJob, 
  deleteJob,
  fetchActivities, 
  createActivity, 
  updateActivity,
  deleteActivity,
  fetchSegs, 
  createSeg, 
  updateSeg, 
  deleteSeg,
  fetchHarmfulAgents,
  fetchWorkflowCases, 
  createWorkflowCase, 
  updateWorkflowCase, 
  deleteWorkflowCase,
  triggerCaseAiRecommendation 
} from '../services/workflowService';
import { FIVE_CATEGORY_META } from '../db/jhaAndAgentsSeed';
import {
  PresetOptionItem,
  ComboSelectInput,
  MultiPresetTextarea,
  SEG_NAME_PRESETS,
  SEG_CODE_PRESETS,
  SEG_DESCRIPTION_PRESETS,
  TASK_NAME_PRESETS,
  EXPOSURE_ROUTE_PRESETS,
  UNIT_PRESETS,
  EXTRA_JHA_PRESETS,
  ASSESSOR_PRESETS,
  SHIFT_TYPE_PRESETS,
  ASSESSMENT_METHOD_PRESETS,
  EVALUATION_STANDARD_PRESETS,
  MEASUREMENT_VALUE_PRESETS,
  OEL_LIMIT_PRESETS,
  MEASUREMENT_DEVICE_PRESETS,
  SAMPLING_PLAN_PRESETS,
  SPECIALIST_COMMENT_PRESETS,
  RESPONSIBLE_PERSON_PRESETS,
  DEADLINE_PRESETS,
  REASSESSMENT_VALUE_PRESETS,
  WORKFLOW_CASE_TITLE_PRESETS,
  PETRO_UNIT_PRESETS,
  DEPT_CODE_PRESETS,
  LOCATION_PRESETS,
  PETRO_JOB_TITLE_PRESETS,
  JOB_CODE_PRESETS,
  HAZARD_SOURCE_PRESETS,
  COMPANY_DESCRIPTION_PRESETS,
  fromLines
} from './PresetInputControls';
import { OfficialCohraJobReportModal } from './OfficialCohraJobReportModal';
import { JobRiskAssessmentModal } from './JobRiskAssessmentModal';

interface HraWorkflowHubProps {
  onNavigateToCalculator?: (tab: ActiveTab, subMethod?: string) => void;
  activeCompany?: OrganizationInfo | null;
}

export const HraWorkflowHub: React.FC<HraWorkflowHubProps> = ({ 
  onNavigateToCalculator,
  activeCompany
}) => {
  const [activeTab, setActiveTab] = useState<'flowchart' | 'org_structure' | 'cases_table'>('flowchart');
  
  // Data state
  const [organization, setOrganization] = useState<OrganizationInfo | null>(activeCompany || null);
  const [departments, setDepartments] = useState<DepartmentItem[]>([]);
  const [jobs, setJobs] = useState<JobPositionItem[]>([]);
  const [activities, setActivities] = useState<JobActivityItem[]>([]);
  const [segs, setSegs] = useState<SimilarExposureGroupItem[]>([]);
  const [harmfulAgents, setHarmfulAgents] = useState<HarmfulAgentItem[]>([]);
  const [cases, setCases] = useState<HraWorkflowCase[]>([]);
  
  // Selection state
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(null);
  const [isCaseDetailsOpen, setIsCaseDetailsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isAiProcessing, setIsAiProcessing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null);

  // Modals
  const [isNewCaseModalOpen, setIsNewCaseModalOpen] = useState(false);
  const [isDeptModalOpen, setIsDeptModalOpen] = useState(false);
  const [isJobModalOpen, setIsJobModalOpen] = useState(false);
  const [isSegModalOpen, setIsSegModalOpen] = useState(false);
  const [isActivityModalOpen, setIsActivityModalOpen] = useState(false);
  const [isOfficialReportModalOpen, setIsOfficialReportModalOpen] = useState(false);
  const [reportTargetJobId, setReportTargetJobId] = useState<string | undefined>(undefined);
  const [reportTargetSegId, setReportTargetSegId] = useState<string | undefined>(undefined);

  // Risk Assessment & Smart AI Action Proposal Modal
  const [isRiskAssessmentModalOpen, setIsRiskAssessmentModalOpen] = useState(false);
  const [riskAssessmentTargetType, setRiskAssessmentTargetType] = useState<'job' | 'seg'>('job');
  const [riskAssessmentTargetData, setRiskAssessmentTargetData] = useState<JobPositionItem | SimilarExposureGroupItem | null>(null);

  // Editing items
  const [editingDept, setEditingDept] = useState<DepartmentItem | null>(null);
  const [editingJob, setEditingJob] = useState<JobPositionItem | null>(null);
  const [editingSeg, setEditingSeg] = useState<SimilarExposureGroupItem | null>(null);
  const [editingActivity, setEditingActivity] = useState<JobActivityItem | null>(null);
  const [taskJobFilter, setTaskJobFilter] = useState<string>('all');

  // Form states for modals
  const [deptForm, setDeptForm] = useState({ name: '', code: '', supervisor: '', location: '', employeeCount: 20, description: '' });
  const [jobForm, setJobForm] = useState({ departmentId: '', title: '', code: '', shiftType: 'نوبت‌کاری ۱۲ ساعته', workerCount: 5, description: '' });
  const [activityForm, setActivityForm] = useState({
    departmentId: '',
    jobId: '',
    name: '',
    taskType: 'روتین' as 'روتین' | 'غیرروتین' | 'اضطراری',
    segId: '',
    frequency: 'روزانه' as JobActivityItem['frequency'],
    durationMinutes: 120,
    description: ''
  });
  const [segForm, setSegForm] = useState({ code: '', name: '', departmentId: '', selectedJobTitles: [] as string[], memberCount: 10, identifiedHazards: '', description: '' });
  const [newCaseForm, setNewCaseForm] = useState({
    title: '',
    deptName: '',
    jobTitle: '',
    category: 'chemical' as HazardCategory,
    hazardName: ''
  });

  const saveTimerRef = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingPatchRef = useRef<Record<string, Partial<HraWorkflowCase>>>({});
  const patchSeqRef = useRef<Record<string, number>>({});

  useEffect(() => {
    return () => {
      Object.values(saveTimerRef.current).forEach(clearTimeout);
    };
  }, []);

  // Load all initial data from local server hard drive
  const loadAllData = async () => {
    setIsLoading(true);
    try {
      const [orgRes, deptRes, jobsRes, actRes, segsRes, agentsRes, casesRes] = await Promise.all([
        fetchOrganization(),
        fetchDepartments(),
        fetchJobs(),
        fetchActivities(),
        fetchSegs(),
        fetchHarmfulAgents(),
        fetchWorkflowCases()
      ]);
      setOrganization(orgRes);
      setDepartments(deptRes);
      setJobs(jobsRes);
      setActivities(actRes);
      setSegs(segsRes);
      setHarmfulAgents(agentsRes);
      setCases(casesRes);
      if (casesRes.length > 0 && !selectedCaseId) {
        setSelectedCaseId(casesRes[0].id);
      }
    } catch (err: any) {
      console.error('Error loading workflow data:', err);
      showMessage(err.message || 'خطا در بارگذاری اطلاعات از پایگاه داده محلی', 'error');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadAllData();
  }, []);

  useEffect(() => {
    if (activeCompany) {
      setOrganization(activeCompany);
    }
  }, [activeCompany]);

  const showMessage = (text: string, type: 'success' | 'error' = 'success') => {
    setStatusMessage({ text, type });
    setTimeout(() => setStatusMessage(null), 5000);
  };

  // Suggestion pools for SEG definition (selectable from 5-category bank & existing SEGs OR free-typed)
  const segSuggestionPools = useMemo(() => {
    const dedupe = (items: PresetOptionItem[]): PresetOptionItem[] => {
      const map = new Map<string, PresetOptionItem>();
      items.forEach((item) => {
        const val = (item.value || '').trim();
        if (!val) return;
        const existing = map.get(val);
        if (!existing || (!existing.hint && item.hint)) {
          map.set(val, { ...item, value: val });
        }
      });
      return Array.from(map.values());
    };

    const hazards: PresetOptionItem[] = dedupe([
      ...harmfulAgents.map((a) => ({
        value: a.name,
        category: a.category,
        hint: FIVE_CATEGORY_META[a.category]?.shortLabel || ''
      })),
      ...segs.flatMap((s) => (s.identifiedHazards || []).map((h) => ({ value: h, hint: 'ثبت‌شده در SEG' }))),
      { value: 'سر و صدای صنعتی (Noise)', category: 'physical', hint: 'فیزیکی' },
      { value: 'تنش حرارتی (گرما، رطوبت و حرارت تشعشعی - WBGT)', category: 'physical', hint: 'فیزیکی' },
      { value: 'بخارات بنزن (Benzene)', category: 'chemical', hint: 'شیمیایی' },
      { value: 'گاز سولفید هیدروژن (H2S) و گازهای سمی', category: 'chemical', hint: 'شیمیایی' },
      { value: 'بلند کردن دستی بار و پوسچر نامناسب', category: 'ergonomic', hint: 'ارگونومیک' },
      { value: 'عوامل بیولوژیکی و آئروسل‌های زیستی', category: 'biological', hint: 'بیولوژیک' },
      { value: 'استرس شغلی و نوبت‌کاری ۱۲ ساعته', category: 'psychosocial', hint: 'روانی' }
    ]);

    const names = dedupe([
      ...segs.map((s) => ({ value: s.name, hint: s.code })),
      ...SEG_NAME_PRESETS
    ]);

    const codes = dedupe([
      ...segs.map((s) => ({ value: s.code, hint: s.name })),
      ...SEG_CODE_PRESETS
    ]);

    const descriptions = dedupe([
      ...segs.map((s) => ({ value: s.description || '' })),
      ...SEG_DESCRIPTION_PRESETS
    ]);

    return { hazards, names, codes, descriptions };
  }, [harmfulAgents, segs]);

  const currentCase = cases.find(c => c.id === selectedCaseId) || cases[0];

  const toFiveCategory = (cat?: HazardCategory): FiveHazardCategory | undefined =>
    cat && cat !== 'comprehensive' ? cat : undefined;

  // Comprehensive list-or-type suggestion pools for Flowchart Steps 1 to 13
  const flowchartSuggestionPools = useMemo(() => {
    const dedupe = (items: PresetOptionItem[]): PresetOptionItem[] => {
      const map = new Map<string, PresetOptionItem>();
      items.forEach((item) => {
        const val = (item.value || '').trim();
        if (!val) return;
        const existing = map.get(val);
        if (!existing || (!existing.hint && item.hint) || (!existing.category && item.category)) {
          map.set(val, { ...item, value: val });
        }
      });
      return Array.from(map.values());
    };

    const deptOptions: PresetOptionItem[] = dedupe([
      ...departments.map((d) => ({ value: d.name, hint: d.code })),
      ...cases.map((c) => ({ value: c.organization.departmentName }))
    ]);

    const activeDeptId = currentCase?.organization.departmentId;
    const jobOptions: PresetOptionItem[] = dedupe([
      ...jobs
        .filter((j) => !activeDeptId || j.departmentId === activeDeptId)
        .map((j) => ({ value: j.title, hint: j.departmentName })),
      ...jobs.map((j) => ({ value: j.title, hint: j.departmentName })),
      ...cases.map((c) => ({ value: c.organization.jobTitle }))
    ]);

    const activeJobId = currentCase?.organization.jobId;
    const activityOptions: PresetOptionItem[] = dedupe([
      ...activities
        .filter((a) => activeJobId && a.jobId === activeJobId)
        .map((a) => ({
          value: a.name,
          hint: [a.taskType, a.segCode].filter(Boolean).join(' · ')
        })),
      ...activities.map((a) => ({
        value: a.name,
        hint: [a.jobTitle, a.segCode].filter(Boolean).join(' · ')
      })),
      ...cases.map((c) => ({ value: c.activitiesAndSeg.activityName })),
      ...TASK_NAME_PRESETS
    ]);

    const hazardNameOptions: PresetOptionItem[] = dedupe([
      ...harmfulAgents.map((a) => ({
        value: a.name,
        category: a.category,
        hint: a.oelLimit || FIVE_CATEGORY_META[a.category]?.shortLabel || ''
      })),
      ...segSuggestionPools.hazards,
      ...cases.map((c) => ({
        value: c.identifiedHazards.hazardName,
        category: toFiveCategory(c.identifiedHazards.category)
      }))
    ]);

    const exposureRouteOptions: PresetOptionItem[] = dedupe([
      ...harmfulAgents
        .filter((a) => a.exposureRoute)
        .map((a) => ({ value: a.exposureRoute!, category: a.category, hint: a.name })),
      ...EXPOSURE_ROUTE_PRESETS
    ]);

    const hazardSourceOptions: PresetOptionItem[] = dedupe([
      ...harmfulAgents.flatMap((a) =>
        (a.defaultCauses || []).map((cause) => ({
          value: cause,
          category: a.category,
          hint: a.name
        }))
      ),
      ...EXTRA_JHA_PRESETS.causes,
      ...cases.map((c) => ({
        value: c.identifiedHazards.hazardSources,
        category: toFiveCategory(c.identifiedHazards.category)
      }))
    ]);

    const unitOptions: PresetOptionItem[] = dedupe([
      ...harmfulAgents
        .filter((a) => a.unit)
        .map((a) => ({ value: a.unit!, category: a.category, hint: a.name })),
      ...UNIT_PRESETS
    ]);

    const oelLimitOptions: PresetOptionItem[] = dedupe([
      ...harmfulAgents
        .filter((a) => a.oelLimit)
        .map((a) => ({ value: a.oelLimit!, category: a.category, hint: a.name })),
      ...OEL_LIMIT_PRESETS
    ]);

    const existingControlOptions: PresetOptionItem[] = dedupe([
      ...harmfulAgents.flatMap((a) =>
        [
          ...(a.defaultSopControls || []),
          ...(a.defaultPpeControls || []),
          ...(a.defaultOtherControls || [])
        ].map((ctrl) => ({ value: ctrl, category: a.category, hint: a.name }))
      ),
      ...EXTRA_JHA_PRESETS.sop,
      ...EXTRA_JHA_PRESETS.ppe,
      ...EXTRA_JHA_PRESETS.otherControls
    ]);

    const specialistNameOptions: PresetOptionItem[] = dedupe([
      ...cases
        .filter((c) => c.specialistApproval?.specialistName)
        .map((c) => ({ value: c.specialistApproval!.specialistName })),
      ...ASSESSOR_PRESETS
    ]);

    const responsiblePersonOptions: PresetOptionItem[] = dedupe([
      ...departments
        .filter((d) => d.supervisor)
        .map((d) => ({ value: d.supervisor, hint: d.name })),
      ...RESPONSIBLE_PERSON_PRESETS
    ]);

    const caseTitleOptions: PresetOptionItem[] = dedupe([
      ...cases.map((c) => ({
        value: c.title,
        category: toFiveCategory(c.identifiedHazards.category)
      })),
      ...WORKFLOW_CASE_TITLE_PRESETS
    ]);

    return {
      deptOptions,
      jobOptions,
      activityOptions,
      hazardNameOptions,
      exposureRouteOptions,
      hazardSourceOptions,
      unitOptions,
      oelLimitOptions,
      existingControlOptions,
      specialistNameOptions,
      responsiblePersonOptions,
      caseTitleOptions
    };
  }, [departments, jobs, activities, harmfulAgents, segSuggestionPools.hazards, cases, currentCase]);

  const openNewCaseModal = () => {
    setNewCaseForm({
      title: '',
      deptName: currentCase?.organization.departmentName || departments[0]?.name || '',
      jobTitle: currentCase?.organization.jobTitle || jobs[0]?.title || '',
      category: 'chemical',
      hazardName: ''
    });
    setIsNewCaseModalOpen(true);
  };

  // =========================================================================
  // WORKFLOW ACTION HANDLERS
  // =========================================================================

  const handlePatchCaseFields = (updates: Partial<HraWorkflowCase>, immediate = false) => {
    if (!currentCase) return;
    const caseId = currentCase.id;
    const nextSeq = (patchSeqRef.current[caseId] || 0) + 1;
    patchSeqRef.current[caseId] = nextSeq;

    setCases((prev) => prev.map((c) => (c.id === caseId ? { ...c, ...updates } : c)));

    pendingPatchRef.current[caseId] = {
      ...(pendingPatchRef.current[caseId] || {}),
      ...updates
    };

    if (saveTimerRef.current[caseId]) {
      clearTimeout(saveTimerRef.current[caseId]);
    }

    const flushSave = async () => {
      const payload = pendingPatchRef.current[caseId];
      if (!payload) return;
      delete pendingPatchRef.current[caseId];
      try {
        const res = await updateWorkflowCase(caseId, payload);
        if (patchSeqRef.current[caseId] === nextSeq) {
          setCases((prev) => prev.map((c) => (c.id === res.id ? res : c)));
        }
      } catch (err: any) {
        showMessage(err.message || 'خطا در ذخیره‌سازی تغییرات پرونده', 'error');
      }
    };

    if (immediate) {
      void flushSave();
    } else {
      saveTimerRef.current[caseId] = setTimeout(flushSave, 450);
    }
  };

  const handleUpdateCaseStep = async (stepKey: HraFlowchartStepKey, updates: Partial<HraWorkflowCase>, note: string) => {
    if (!currentCase) return;
    const caseId = currentCase.id;
    if (saveTimerRef.current[caseId]) {
      clearTimeout(saveTimerRef.current[caseId]);
      delete saveTimerRef.current[caseId];
    }
    const buffered = pendingPatchRef.current[caseId] || {};
    delete pendingPatchRef.current[caseId];
    patchSeqRef.current[caseId] = (patchSeqRef.current[caseId] || 0) + 1;

    try {
      const updatedCaseData: Partial<HraWorkflowCase> = {
        ...buffered,
        ...updates,
        currentStep: stepKey,
        history: [
          ...(currentCase.history || []),
          {
            step: getStepLabel(stepKey),
            timestamp: new Date().toLocaleDateString('fa-IR'),
            user: 'کارشناس بهداشت حرفه‌ای',
            actionNote: note
          }
        ]
      };

      const res = await updateWorkflowCase(caseId, updatedCaseData);
      setCases(prev => prev.map(c => c.id === res.id ? res : c));
      showMessage(`پرونده با موفقیت به گام «${getStepLabel(stepKey)}» هدایت شد.`, 'success');
    } catch (err: any) {
      showMessage(err.message || 'خطا در پیشبرد پرونده', 'error');
    }
  };

  const handleRunAiRecommendation = async () => {
    if (!currentCase) return;
    setIsAiProcessing(true);
    try {
      const result = await triggerCaseAiRecommendation(currentCase.id);
      setCases(prev => prev.map(c => c.id === result.workflowCase.id ? result.workflowCase : c));
      showMessage('پیشنهادات اقدامات کنترلی توسط مدل ۱۶ فصل آفلاین با موفقیت تولید و پیوست شد.', 'success');
    } catch (err: any) {
      showMessage(err.message || 'خطا در اجرای استنتاج هوش مصنوعی', 'error');
    } finally {
      setIsAiProcessing(false);
    }
  };

  const handleCreateNewCase = async (caseData: any) => {
    try {
      const created = await createWorkflowCase(caseData);
      setCases(prev => [created, ...prev]);
      setSelectedCaseId(created.id);
      setIsCaseDetailsOpen(true);
      setIsNewCaseModalOpen(false);
      showMessage(`پرونده جدید ${created.caseNumber} با موفقیت ثبت شد و در فلوچارت فعال گردید.`, 'success');
    } catch (err: any) {
      showMessage(err.message || 'خطا در ثبت پرونده', 'error');
    }
  };

  const handleDeleteCase = async (id: string) => {
    if (!window.confirm('آیا از حذف این پرونده ارزیابی فلوچارت اطمینان دارید؟')) return;
    try {
      await deleteWorkflowCase(id);
      setCases(prev => prev.filter(c => c.id !== id));
      if (selectedCaseId === id) {
        setSelectedCaseId(cases.find(c => c.id !== id)?.id || null);
      }
      showMessage('پرونده با موفقیت حذف گردید.', 'success');
    } catch (err: any) {
      showMessage(err.message || 'خطا در حذف پرونده', 'error');
    }
  };

  // Helper for human-readable step label
  function getStepLabel(key: HraFlowchartStepKey): string {
    switch (key) {
      case 'step1_org_definition': return 'تعریف سازمان، واحد و شغل';
      case 'step2_activities_seg': return 'ثبت فعالیت‌ها و گروه‌های مواجهه مشابه (SEG)';
      case 'step3_hazard_identification': return 'شناسایی عوامل زیان‌آور';
      case 'step4_method_selection': return 'انتخاب روش ارزیابی مناسب';
      case 'step5_data_measurement': return 'ثبت داده‌ها، اندازه‌گیری‌ها و کنترل‌های موجود';
      case 'step6_data_completeness': return 'بررسی کامل بودن داده‌ها';
      case 'step6_missing_action': return 'تعیین اطلاعات یا اندازه‌گیری موردنیاز';
      case 'step7_risk_calculation': return 'محاسبه و تعیین سطح ریسک طبق روش';
      case 'step8_risk_acceptability': return 'بررسی اثربخشی کنترل و پذیرش ریسک';
      case 'step9_periodic_monitoring': return 'بستن اقدام و برنامه‌ریزی پایش دوره‌ای';
      case 'step10_ai_recommendation': return 'پیشنهاد اقدامات کنترلی با هوش مصنوعی';
      case 'step11_specialist_review': return 'بررسی و تأیید کارشناس بهداشت حرفه‌ای';
      case 'step12_action_assignment': return 'تعیین مسئول، مهلت و ثبت اجرای اقدام';
      case 'step13_reassessment': return 'ارزیابی مجدد و بررسی اثربخشی';
      default: return key;
    }
  }

  return (
    <div className="space-y-6 pb-16">
      
      {/* Notifications Alert */}
      {statusMessage && (
        <div className={`p-4 rounded-xl flex items-center justify-between shadow-md transition-all ${
          statusMessage.type === 'success' 
            ? 'bg-emerald-50 border border-emerald-200 text-emerald-900' 
            : 'bg-rose-50 border border-rose-200 text-rose-900'
        }`}>
          <div className="flex items-center gap-3">
            {statusMessage.type === 'success' ? <CheckCircle2 className="w-5 h-5 text-emerald-600" /> : <AlertTriangle className="w-5 h-5 text-rose-600" />}
            <span className="text-sm font-semibold">{statusMessage.text}</span>
          </div>
          <button onClick={() => setStatusMessage(null)} className="text-slate-400 hover:text-slate-600">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Header Card */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-2xl p-6 text-white shadow-xl border border-slate-800">
        <div className="space-y-2">
          <h1 className="text-2xl font-black tracking-tight text-white flex items-center gap-3">
            <GitMerge className="w-7 h-7 text-indigo-400" />
            چرخه فرآیندی ارزیابی ریسک بهداشت حرفه‌ای و چارت سازمانی
          </h1>
          <p className="text-sm text-slate-300 max-w-4xl leading-relaxed">
            اجرای گام‌به‌گام گردش‌کار استاندارد بهداشت حرفه‌ای شامل تعریف سازمان، واحدها و مشاغل، گروه‌های مواجهه مشابه (SEG)، ارزیابی ریسک، تصمیم‌گیری انشعاب‌های بله/خیر، هوش مصنوعی اقدامات اصلاحی ۱۶ فصل و چرخه پایش دوره‌ای.
          </p>
        </div>

        {/* Unified Navigation & Action Row */}
        <div className="flex flex-wrap items-center gap-1.5 mt-6 pt-5 border-t border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('flowchart')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              activeTab === 'flowchart'
                ? 'bg-indigo-600 text-white shadow-md'
                : 'bg-slate-800/70 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <GitMerge className="w-4 h-4 shrink-0" />
            <span>فلوچارت زنده و ارزیابی تعاملی</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('org_structure')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              activeTab === 'org_structure'
                ? 'bg-indigo-600 text-white shadow-md'
                : 'bg-slate-800/70 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <Building2 className="w-4 h-4 shrink-0" />
            <span>چارت سازمانی، مشاغل و گروه‌های SEG</span>
            <span className="bg-indigo-900/60 text-indigo-200 text-[10px] px-2 py-0.5 rounded-full font-bold">
              {departments.length} واحد | {jobs.length} شغل
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('cases_table')}
            className={`flex items-center gap-2 px-3.5 py-2 rounded-full text-xs font-bold transition whitespace-nowrap cursor-pointer ${
              activeTab === 'cases_table'
                ? 'bg-indigo-600 text-white shadow-md'
                : 'bg-slate-800/70 text-slate-300 hover:text-white hover:bg-slate-800'
            }`}
          >
            <FileText className="w-4 h-4 shrink-0" />
            <span>بایگانی پرونده‌ها و کارنامه‌ها</span>
            <span className="bg-indigo-900/60 text-indigo-200 text-[10px] px-2 py-0.5 rounded-full font-bold">
              {cases.length}
            </span>
          </button>

          <button
            type="button"
            onClick={openNewCaseModal}
            className="flex items-center gap-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white px-3.5 py-2 rounded-full font-bold text-xs shadow-md transition shadow-emerald-900/30 whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>افتتاح پرونده جدید فلوچارت</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setReportTargetJobId(currentCase?.organization.jobId);
              setReportTargetSegId(currentCase?.activitiesAndSeg.segId);
              setIsOfficialReportModalOpen(true);
            }}
            className="flex items-center gap-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white px-3.5 py-2 rounded-full font-bold text-xs shadow-md transition shadow-blue-900/30 whitespace-nowrap cursor-pointer"
            title="صدور کاربرگ رسمی ارزیابی ریسک به روش COHRA (استاندارد پتروشیمی FPC-PR-03-10)"
          >
            <Printer className="w-4 h-4 shrink-0" />
            <span>کاربرگ رسمی COHRA (FPC-PR-03-10)</span>
          </button>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* TAB 1: FLOWCHART WALKTHROUGH & CASE DETAILS */}
      {/* ========================================================================= */}
      {activeTab === 'flowchart' && (
        <div className="space-y-6">
          
          {/* Active Case Selector Strip (Collapsed by default; click to toggle details) */}
          <div
            onClick={() => {
              if (currentCase) setIsCaseDetailsOpen((prev) => !prev);
            }}
            className={`bg-white rounded-2xl p-4 sm:p-5 border transition shadow-sm space-y-3 ${
              currentCase
                ? 'border-slate-200 hover:border-indigo-300 cursor-pointer'
                : 'border-slate-200'
            }`}
          >
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-3">
                <span className="text-xs font-bold text-slate-500 whitespace-nowrap">پرونده فعال در فلوچارت:</span>
                <select
                  value={selectedCaseId || ''}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setSelectedCaseId(e.target.value)}
                  className="bg-slate-50 border border-slate-300 text-slate-800 text-xs font-bold rounded-xl px-3 py-2 outline-none focus:ring-2 focus:ring-indigo-500 min-w-[260px] sm:min-w-[300px]"
                >
                  {cases.map(c => (
                    <option key={c.id} value={c.id}>
                      {c.caseNumber} - {c.organization.departmentName} - {c.organization.jobTitle} ({getStepLabel(c.currentStep)})
                    </option>
                  ))}
                </select>
              </div>

              {currentCase && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className={`text-xs px-2.5 py-1 rounded-full font-bold border ${
                    currentCase.status === 'closed_monitored' 
                      ? 'bg-emerald-50 text-emerald-700 border-emerald-300' 
                      : currentCase.status === 'need_controls'
                      ? 'bg-rose-50 text-rose-700 border-rose-300'
                      : 'bg-amber-50 text-amber-700 border-amber-300'
                  }`}>
                    {currentCase.status === 'closed_monitored' ? 'بسته شده در پایش دوره‌ای' :
                     currentCase.status === 'need_controls' ? 'نیازمند اقدام کنترلی و هوش مصنوعی' : 'در جریان چرخه فلوچارت'}
                  </span>
                  <span className="text-xs font-bold text-slate-400">
                    تاریخ شروع: {currentCase.createdAt}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setIsCaseDetailsOpen((prev) => !prev);
                    }}
                    className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-black transition cursor-pointer whitespace-nowrap ${
                      isCaseDetailsOpen
                        ? 'bg-slate-900 hover:bg-slate-800 text-white'
                        : 'bg-indigo-600 hover:bg-indigo-700 text-white shadow-xs'
                    }`}
                  >
                    {isCaseDetailsOpen ? (
                      <>
                        <ChevronUp className="w-4 h-4" />
                        <span>بستن جزئیات</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="w-4 h-4" />
                        <span>مشاهده جزئیات فلوچارت</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </div>

            {/* Compact summary strip shown when details are collapsed */}
            {currentCase && !isCaseDetailsOpen && (
              <div className="pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                  <span>
                    <strong className="text-slate-900">{currentCase.organization.jobTitle}</strong>
                    <span className="text-slate-400 mx-1">·</span>
                    <span>{currentCase.organization.departmentName}</span>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    عامل زیان‌آور: <strong className="text-amber-800">{currentCase.identifiedHazards.hazardName}</strong>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    گام فعلی: <strong className="text-indigo-700">{getStepLabel(currentCase.currentStep)}</strong>
                  </span>
                  <span className="text-slate-300">|</span>
                  <span>
                    سطح ریسک: <strong className="text-slate-900">{currentCase.riskCalculation.riskLevel}</strong>
                  </span>
                </div>
                <span className="text-[11px] font-bold text-indigo-600">
                  برای باز شدن جزئیات و نقشه فلوچارت کلیک کنید
                </span>
              </div>
            )}
          </div>

          {currentCase ? (
            isCaseDetailsOpen ? (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 animate-fadeIn">
              
              {/* Left Column: Visual Flowchart Stepper Map (Matching the user's diagram) */}
              <div className="lg:col-span-5 space-y-4">
                <div className="bg-slate-900 rounded-2xl p-5 text-white border border-slate-800 shadow-lg">
                  <div className="flex items-center justify-between mb-4">
                    <h3 className="font-bold text-sm text-indigo-300 flex items-center gap-2">
                      <GitMerge className="w-4 h-4 text-indigo-400" />
                      نقشه پویای فلوچارت ارزیابی
                    </h3>
                    <span className="text-[11px] text-slate-400">گام‌های متوالی گردش‌کار</span>
                  </div>

                  {/* Flowchart Diagram Nodes */}
                  <div className="space-y-3 relative text-xs">
                    
                    {/* Step 1 */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step1_org_definition', {}, 'بازگشت به گام تعریف سازمان و شغل')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step1_org_definition'
                          ? 'bg-indigo-600/40 border-indigo-400 text-white font-bold ring-2 ring-indigo-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Building2 className="w-4 h-4 text-indigo-400" />
                        <span>۱. تعریف سازمان، واحد و شغل</span>
                      </div>
                      <span className="text-[10px] text-slate-400">{currentCase.organization.departmentName || 'ثبت شده'}</span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Step 2 */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step2_activities_seg', {}, 'بررسی فعالیت‌ها و SEG')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step2_activities_seg'
                          ? 'bg-indigo-600/40 border-indigo-400 text-white font-bold ring-2 ring-indigo-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Users className="w-4 h-4 text-teal-400" />
                        <span>۲. ثبت فعالیت‌ها و گروه‌های مواجهه (SEG)</span>
                      </div>
                      <span className="text-[10px] text-slate-400">{currentCase.activitiesAndSeg.segCode || 'SEG-01'}</span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Step 3 */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step3_hazard_identification', {}, 'بررسی شناسایی عوامل زیان‌آور')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step3_hazard_identification'
                          ? 'bg-indigo-600/40 border-indigo-400 text-white font-bold ring-2 ring-indigo-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <AlertTriangle className="w-4 h-4 text-amber-400" />
                        <span>۳. شناسایی عوامل زیان‌آور</span>
                      </div>
                      <span className="text-[10px] text-amber-300 font-medium">{currentCase.identifiedHazards.hazardName || 'عامل خطر'}</span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Step 4 */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step4_method_selection', {}, 'بررسی انتخاب روش ارزیابی')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step4_method_selection'
                          ? 'bg-indigo-600/40 border-indigo-400 text-white font-bold ring-2 ring-indigo-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <FileText className="w-4 h-4 text-sky-400" />
                        <span>۴. انتخاب روش ارزیابی مناسب</span>
                      </div>
                      <span className="text-[10px] text-slate-400">فصل {currentCase.selectedMethod.referenceChapter}</span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Step 5 */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step5_data_measurement', {}, 'ثبت داده‌ها و اندازه‌گیری')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step5_data_measurement'
                          ? 'bg-indigo-600/40 border-indigo-400 text-white font-bold ring-2 ring-indigo-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Activity className="w-4 h-4 text-purple-400" />
                        <span>۵. ثبت داده‌ها، اندازه‌گیری‌ها و کنترل‌ها</span>
                      </div>
                      <span className="text-[10px] text-purple-300 font-mono font-bold">{currentCase.dataAndMeasurements.measuredValue} {currentCase.dataAndMeasurements.unit}</span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Decision Step 6: Data Completeness */}
                    <div className="p-3 rounded-xl border border-dashed border-amber-500/50 bg-amber-950/20 text-amber-200">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-bold flex items-center gap-1.5">
                          <HelpCircle className="w-3.5 h-3.5 text-amber-400" />
                          داده‌های لازم کامل است؟
                        </span>
                        <span className="text-[10px] bg-amber-500/20 px-2 py-0.5 rounded font-bold">انشعاب تصمیم</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        <button
                          onClick={() => handleUpdateCaseStep('step6_missing_action', { dataCompleteness: { ...currentCase.dataCompleteness, isComplete: false } }, 'نیاز به تعیین اندازه‌گیری تکمیلی')}
                          className="bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/60 text-rose-300 py-1.5 px-2 rounded-lg text-[11px] font-bold text-center"
                        >
                          خیر ◄ تعیین اطلاعات موردنیاز
                        </button>
                        <button
                          onClick={() => handleUpdateCaseStep('step7_risk_calculation', { dataCompleteness: { ...currentCase.dataCompleteness, isComplete: true } }, 'تأیید کامل بودن داده‌ها و ورود به محاسبه ریسک')}
                          className="bg-emerald-950/60 hover:bg-emerald-900/80 border border-emerald-800/60 text-emerald-300 py-1.5 px-2 rounded-lg text-[11px] font-bold text-center"
                        >
                          بله ► محاسبه سطح ریسک
                        </button>
                      </div>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Step 7: Risk Calculation */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step7_risk_calculation', {}, 'مشاهده محاسبه سطح ریسک')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step7_risk_calculation'
                          ? 'bg-indigo-600/40 border-indigo-400 text-white font-bold ring-2 ring-indigo-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Activity className="w-4 h-4 text-rose-400" />
                        <span>۷. محاسبه و تعیین سطح ریسک طبق روش</span>
                      </div>
                      <span className="text-[10px] font-bold text-rose-300 bg-rose-950/60 px-2 py-0.5 rounded border border-rose-800/60">
                        {currentCase.riskCalculation.riskLevel}
                      </span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Decision Step 8: Risk Acceptability & Effective Controls */}
                    <div className="p-3 rounded-xl border border-dashed border-sky-500/50 bg-sky-950/20 text-sky-200">
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="font-bold flex items-center gap-1.5">
                          <HelpCircle className="w-3.5 h-3.5 text-sky-400" />
                          کنترل مؤثر و ریسک قابل قبول است؟
                        </span>
                        <span className="text-[10px] bg-sky-500/20 px-2 py-0.5 rounded font-bold">شرط خاتمه / اصلاح</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2 mt-2">
                        <button
                          onClick={() => handleUpdateCaseStep('step9_periodic_monitoring', { status: 'closed_monitored' }, 'تأیید اثربخشی کنترل و ورود به پایش دوره‌ای')}
                          className="bg-emerald-950/60 hover:bg-emerald-900/80 border border-emerald-800/60 text-emerald-300 py-1.5 px-2 rounded-lg text-[11px] font-bold text-center"
                        >
                          بله ◄ بستن و پایش دوره‌ای
                        </button>
                        <button
                          onClick={() => handleUpdateCaseStep('step10_ai_recommendation', { status: 'need_controls' }, 'ریسک غیرقابل قبول؛ ارجاع به موتور هوش مصنوعی')}
                          className="bg-rose-950/60 hover:bg-rose-900/80 border border-rose-800/60 text-rose-300 py-1.5 px-2 rounded-lg text-[11px] font-bold text-center"
                        >
                          خیر ► پیشنهاد هوش مصنوعی
                        </button>
                      </div>
                    </div>

                    {/* Step 10: AI Controls (Branch when NO) */}
                    <div className="flex justify-center text-rose-500"><ArrowDown className="w-3.5 h-3.5" /></div>
                    <div 
                      onClick={() => handleUpdateCaseStep('step10_ai_recommendation', {}, 'مشاهده پیشنهاد هوش مصنوعی')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step10_ai_recommendation'
                          ? 'bg-purple-600/40 border-purple-400 text-white font-bold ring-2 ring-purple-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Sparkles className="w-4 h-4 text-purple-400" />
                        <span>۱۰. پیشنهاد اقدامات کنترلی با هوش مصنوعی</span>
                      </div>
                      <span className="text-[10px] text-purple-300 font-bold bg-purple-950/60 px-2 py-0.5 rounded">مدل ۱۶ فصل</span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Step 11: Specialist Review */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step11_specialist_review', {}, 'بررسی و تأیید کارشناس بهداشت حرفه‌ای')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step11_specialist_review'
                          ? 'bg-indigo-600/40 border-indigo-400 text-white font-bold ring-2 ring-indigo-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <ShieldCheck className="w-4 h-4 text-indigo-400" />
                        <span>۱۱. بررسی و تأیید کارشناس بهداشت حرفه‌ای</span>
                      </div>
                      <span className="text-[10px] text-slate-400">{currentCase.specialistApproval?.isApproved ? 'تأیید شد' : 'در انتظار'}</span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Step 12: Action Assignment */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step12_action_assignment', {}, 'تعیین مسئول و مهلت اجرای اقدام')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step12_action_assignment'
                          ? 'bg-indigo-600/40 border-indigo-400 text-white font-bold ring-2 ring-indigo-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <Clock className="w-4 h-4 text-amber-400" />
                        <span>۱۲. تعیین مسئول، مهلت و ثبت اجرای اقدام</span>
                      </div>
                      <span className="text-[10px] text-amber-300">{currentCase.actionExecution?.responsiblePerson || 'تعیین نشده'}</span>
                    </div>

                    <div className="flex justify-center text-slate-600"><ArrowDown className="w-3.5 h-3.5" /></div>

                    {/* Step 13: Reassessment (Loops back to step 8) */}
                    <div 
                      onClick={() => handleUpdateCaseStep('step13_reassessment', {}, 'ارزیابی مجدد و اثربخشی')}
                      className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                        currentCase.currentStep === 'step13_reassessment'
                          ? 'bg-teal-600/40 border-teal-400 text-white font-bold ring-2 ring-teal-500'
                          : 'bg-slate-800/80 border-slate-700 text-slate-300 hover:bg-slate-800'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <RefreshCw className="w-4 h-4 text-teal-400" />
                        <span>۱۳. ارزیابی مجدد و بررسی اثربخشی</span>
                      </div>
                      <span className="text-[10px] text-teal-300">بازگشت به کنترل مؤثر</span>
                    </div>
                  </div>
                </div>

                {/* Audit & Workflow History Log */}
                <div className="bg-white rounded-2xl p-4 border border-slate-200 shadow-sm">
                  <h4 className="font-bold text-xs text-slate-700 mb-3 flex items-center gap-2">
                    <Clock className="w-4 h-4 text-indigo-500" />
                    تاریخچه تغییرات این پرونده در فلوچارت
                  </h4>
                  <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
                    {currentCase.history?.map((h, i) => (
                      <div key={i} className="text-[11px] p-2 bg-slate-50 rounded-lg border border-slate-100 flex items-start justify-between gap-2">
                        <div>
                          <span className="font-bold text-slate-800">{h.step}:</span>{' '}
                          <span className="text-slate-600">{h.actionNote}</span>
                        </div>
                        <span className="text-[10px] text-slate-400 whitespace-nowrap">{h.timestamp}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              {/* Right Column: Active Interactive Workspace for Current Step */}
              <div className="lg:col-span-7 space-y-5">
                
                {/* Active Step Panel */}
                <div className="bg-white rounded-2xl p-6 border border-slate-200 shadow-sm space-y-5">
                  <div className="flex items-center justify-between pb-4 border-b border-slate-100">
                    <div>
                      <span className="text-xs font-bold text-indigo-600 bg-indigo-50 px-2 py-0.5 rounded">
                        گام جاری فلوچارت
                      </span>
                      <h2 className="text-lg font-black text-slate-900 mt-1">
                        {getStepLabel(currentCase.currentStep)}
                      </h2>
                    </div>

                    <div className="text-left">
                      <span className="text-xs font-mono font-bold text-slate-400">کد پرونده:</span>
                      <p className="text-sm font-mono font-black text-slate-800">{currentCase.caseNumber}</p>
                    </div>
                  </div>

                  {/* 1. Step: Organization & Job Definition */}
                  {currentCase.currentStep === 'step1_org_definition' && (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        در این گام، سازمان، واحد عملیاتی و عنوان شغلی مورد نظر از فهرست انتخاب یا به‌صورت دلخواه تایپ می‌شود.
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">سازمان / مجتمع:</label>
                          <input 
                            type="text" 
                            disabled 
                            value={organization?.name || 'پتروشیمی بندرامام'} 
                            className="w-full bg-slate-100 border border-slate-200 text-xs font-medium rounded-xl p-2.5 text-slate-700" 
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">واحد سازمانی (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.organization.departmentName || ''}
                            options={flowchartSuggestionPools.deptOptions}
                            placeholder="انتخاب واحد عملیاتی یا تایپ نام واحد..."
                            inputClassName="font-bold text-slate-800"
                            onChange={(val) => {
                              const matchedDept = departments.find((d) => d.name.trim() === val.trim());
                              handlePatchCaseFields({
                                organization: {
                                  ...currentCase.organization,
                                  departmentId: matchedDept?.id || '',
                                  departmentName: val
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              const matchedDept = departments.find((d) => d.name.trim() === opt.value.trim());
                              handlePatchCaseFields(
                                {
                                  organization: {
                                    ...currentCase.organization,
                                    departmentId: matchedDept?.id || '',
                                    departmentName: opt.value
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">شغل مورد ارزیابی (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.organization.jobTitle || ''}
                            options={flowchartSuggestionPools.jobOptions}
                            placeholder="انتخاب عنوان شغلی یا تایپ شغل جدید..."
                            inputClassName="font-bold text-slate-800"
                            onChange={(val) => {
                              const matchedJob = jobs.find((j) => j.title.trim() === val.trim());
                              handlePatchCaseFields({
                                organization: {
                                  ...currentCase.organization,
                                  jobId: matchedJob?.id || '',
                                  jobTitle: val,
                                  shiftType: matchedJob?.shiftType || currentCase.organization.shiftType
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              const matchedJob = jobs.find((j) => j.title.trim() === opt.value.trim());
                              handlePatchCaseFields(
                                {
                                  organization: {
                                    ...currentCase.organization,
                                    jobId: matchedJob?.id || '',
                                    jobTitle: opt.value,
                                    shiftType: matchedJob?.shiftType || currentCase.organization.shiftType
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">الگوی شیفت کاری (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.organization.shiftType || ''}
                            options={SHIFT_TYPE_PRESETS}
                            placeholder="انتخاب نوع شیفت یا تایپ دستی..."
                            onChange={(val) => {
                              handlePatchCaseFields({
                                organization: {
                                  ...currentCase.organization,
                                  shiftType: val
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  organization: {
                                    ...currentCase.organization,
                                    shiftType: opt.value
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-end">
                        <button
                          onClick={() => handleUpdateCaseStep('step2_activities_seg', {}, 'تایید سازمان و ورود به ثبت فعالیت و SEG')}
                          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                        >
                          تایید و پیشروی به گام بعدی (ثبت فعالیت و SEG)
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 2. Step: Activities & SEG */}
                  {currentCase.currentStep === 'step2_activities_seg' && (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        انتخاب یا تایپ فعالیت‌های شغلی و تعیین <strong>گروه دارای مواجهه مشابه (SEG)</strong> متناظر با آن.
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 mb-1">شرح فعالیت شغلی (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.activitiesAndSeg.activityName}
                            options={flowchartSuggestionPools.activityOptions}
                            placeholder="انتخاب از وظایف شغل یا تایپ شرح فعالیت (مثال: نمونه‌برداری از خط لوله بنزن)"
                            onChange={(val) => {
                              handlePatchCaseFields({
                                activitiesAndSeg: { ...currentCase.activitiesAndSeg, activityName: val }
                              });
                            }}
                            onSelectOption={(opt) => {
                              const matchedAct = activities.find((a) => a.name.trim() === opt.value.trim());
                              const matchedSeg = matchedAct?.segId ? segs.find((s) => s.id === matchedAct.segId) : undefined;
                              handlePatchCaseFields(
                                {
                                  activitiesAndSeg: {
                                    ...currentCase.activitiesAndSeg,
                                    activityId: matchedAct?.id || currentCase.activitiesAndSeg.activityId,
                                    activityName: opt.value,
                                    segId: matchedSeg?.id || currentCase.activitiesAndSeg.segId,
                                    segCode: matchedSeg?.code || matchedAct?.segCode || currentCase.activitiesAndSeg.segCode,
                                    segName: matchedSeg?.name || matchedAct?.segName || currentCase.activitiesAndSeg.segName,
                                    similarExposedWorkers: matchedSeg?.memberCount || currentCase.activitiesAndSeg.similarExposedWorkers
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">گروه مواجهه مشابه SEG (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.activitiesAndSeg.segName || ''}
                            options={segSuggestionPools.names}
                            placeholder="انتخاب گروه SEG یا تایپ نام گروه جدید..."
                            inputClassName="font-bold text-slate-800"
                            onChange={(val) => {
                              const s = segs.find((seg) => seg.name.trim() === val.trim());
                              handlePatchCaseFields({
                                activitiesAndSeg: {
                                  ...currentCase.activitiesAndSeg,
                                  segId: s?.id || '',
                                  segCode: s?.code || currentCase.activitiesAndSeg.segCode,
                                  segName: val,
                                  similarExposedWorkers: s?.memberCount || currentCase.activitiesAndSeg.similarExposedWorkers
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              const s = segs.find((seg) => seg.name.trim() === opt.value.trim());
                              handlePatchCaseFields(
                                {
                                  activitiesAndSeg: {
                                    ...currentCase.activitiesAndSeg,
                                    segId: s?.id || '',
                                    segCode: s?.code || currentCase.activitiesAndSeg.segCode,
                                    segName: opt.value,
                                    similarExposedWorkers: s?.memberCount || currentCase.activitiesAndSeg.similarExposedWorkers
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">کد SEG (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.activitiesAndSeg.segCode || ''}
                            options={segSuggestionPools.codes}
                            dir="ltr"
                            placeholder="SEG-OPR-01"
                            inputClassName="font-mono text-slate-800"
                            onChange={(val) => {
                              handlePatchCaseFields({
                                activitiesAndSeg: { ...currentCase.activitiesAndSeg, segCode: val }
                              });
                            }}
                            onSelectOption={(opt) => {
                              const s = segs.find((seg) => seg.code.trim() === opt.value.trim());
                              handlePatchCaseFields(
                                {
                                  activitiesAndSeg: {
                                    ...currentCase.activitiesAndSeg,
                                    segId: s?.id || currentCase.activitiesAndSeg.segId,
                                    segCode: opt.value,
                                    segName: s?.name || currentCase.activitiesAndSeg.segName,
                                    similarExposedWorkers: s?.memberCount || currentCase.activitiesAndSeg.similarExposedWorkers
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">ماهیت فعالیت:</label>
                          <select
                            value={currentCase.activitiesAndSeg.routineness || 'روتین'}
                            onChange={(e) => {
                              handlePatchCaseFields(
                                {
                                  activitiesAndSeg: {
                                    ...currentCase.activitiesAndSeg,
                                    routineness: e.target.value as 'روتین' | 'غیرروتین / تعمیراتی'
                                  }
                                },
                                true
                              );
                            }}
                            className="w-full bg-white border border-slate-300 text-xs font-bold rounded-xl p-2.5 text-slate-800"
                          >
                            <option value="روتین">روتین (عملیاتی مستمر)</option>
                            <option value="غیرروتین / تعمیراتی">غیرروتین / تعمیراتی</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">تعداد شاغلین در این مواجهه:</label>
                          <input
                            type="number"
                            value={currentCase.activitiesAndSeg.similarExposedWorkers}
                            onChange={(e) => {
                              handlePatchCaseFields({
                                activitiesAndSeg: { ...currentCase.activitiesAndSeg, similarExposedWorkers: Number(e.target.value) }
                              });
                            }}
                            className="w-full bg-white border border-slate-300 text-xs font-medium rounded-xl p-2.5 text-slate-800"
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step1_org_definition', {}, 'بازگشت به گام ۱')}
                          className="text-slate-500 hover:text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          بازگشت به گام قبل
                        </button>
                        <button
                          onClick={() => handleUpdateCaseStep('step3_hazard_identification', {}, 'ورود به شناسایی عوامل زیان‌آور')}
                          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                        >
                          تایید و پیشروی به شناسایی عوامل زیان‌آور
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 3. Step: Hazard Identification */}
                  {currentCase.currentStep === 'step3_hazard_identification' && (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        شناسایی دقیق عامل زیان‌آور (انتخاب از بانک ۵ دسته کلی یا تایپ عامل جدید)، مسیر مواجهه و منبع انتشار.
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">حیطه خطر (Hazard Category):</label>
                          <select
                            value={currentCase.identifiedHazards.category}
                            onChange={(e) => {
                              handlePatchCaseFields(
                                {
                                  identifiedHazards: { ...currentCase.identifiedHazards, category: e.target.value as HazardCategory }
                                },
                                true
                              );
                            }}
                            className="w-full bg-white border border-slate-300 text-xs font-bold rounded-xl p-2.5 text-slate-800"
                          >
                            <option value="chemical">عوامل شیمیایی (بخارات سمی، گازها، حلال‌ها)</option>
                            <option value="physical">عوامل فیزیکی (صدا، گرما، ارتعاش، پرتوها)</option>
                            <option value="ergonomic">عوامل ارگونومیک (حمل بار، پوسچر، حرکات تکراری)</option>
                            <option value="biological">عوامل بیولوژیکی (لژیونلا، پساب، قارچ و باکتری)</option>
                            <option value="psychosocial">عوامل روانی-اجتماعی (استرس شغلی، نوبت‌کاری)</option>
                          </select>
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">نام عامل زیان‌آور (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.identifiedHazards.hazardName}
                            options={flowchartSuggestionPools.hazardNameOptions}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            placeholder="انتخاب از بانک عوامل ۵ دسته یا تایپ نام عامل..."
                            onChange={(val) => {
                              handlePatchCaseFields({
                                identifiedHazards: { ...currentCase.identifiedHazards, hazardName: val }
                              });
                            }}
                            onSelectOption={(opt) => {
                              const matchedAgent = harmfulAgents.find((a) => a.name.trim() === opt.value.trim());
                              handlePatchCaseFields(
                                {
                                  identifiedHazards: {
                                    ...currentCase.identifiedHazards,
                                    hazardName: opt.value,
                                    category: matchedAgent?.category || currentCase.identifiedHazards.category,
                                    exposureRoute: matchedAgent?.exposureRoute || currentCase.identifiedHazards.exposureRoute
                                  },
                                  dataAndMeasurements: matchedAgent
                                    ? {
                                        ...currentCase.dataAndMeasurements,
                                        unit: matchedAgent.unit || currentCase.dataAndMeasurements.unit,
                                        oelStandardLimit: matchedAgent.oelLimit || currentCase.dataAndMeasurements.oelStandardLimit
                                      }
                                    : currentCase.dataAndMeasurements
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div className="md:col-span-2">
                          <label className="block text-xs font-bold text-slate-700 mb-1">راه اصلی مواجهه (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.identifiedHazards.exposureRoute || ''}
                            options={flowchartSuggestionPools.exposureRouteOptions}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            placeholder="انتخاب مسیر مواجهه (تنفسی، صوتی، تماس پوستی...) یا تایپ دلخواه"
                            onChange={(val) => {
                              handlePatchCaseFields({
                                identifiedHazards: { ...currentCase.identifiedHazards, exposureRoute: val }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  identifiedHazards: { ...currentCase.identifiedHazards, exposureRoute: opt.value }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div className="md:col-span-2 text-xs">
                          <MultiPresetTextarea
                            label="منبع انتشار و نحوه مواجهه (انتخاب چندگانه از لیست یا تایپ):"
                            value={currentCase.identifiedHazards.hazardSources}
                            onChange={(val) => {
                              handlePatchCaseFields({
                                identifiedHazards: { ...currentCase.identifiedHazards, hazardSources: val }
                              });
                            }}
                            options={flowchartSuggestionPools.hazardSourceOptions}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            rows={3}
                            placeholder="از دکمه «انتخاب از لیست آماده» منابع نشت و عوامل بروز را برگزینید یا متن دلخواه تایپ کنید..."
                          />
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step2_activities_seg', {}, 'بازگشت به گام ۲')}
                          className="text-slate-500 hover:text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          بازگشت به گام قبل
                        </button>
                        <button
                          onClick={() => handleUpdateCaseStep('step4_method_selection', {}, 'ورود به انتخاب روش ارزیابی')}
                          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                        >
                          تایید و پیشروی به انتخاب روش ارزیابی
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 4. Step: Method Selection */}
                  {currentCase.currentStep === 'step4_method_selection' && (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        انتخاب روش ارزیابی تخصصی متناسب با عامل زیان‌آور از کارت‌های پیشنهادی، فهرست ۱۶ فصل کتاب یا تایپ روش دلخواه.
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-2xl border border-slate-200">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">نام روش ارزیابی (انتخاب از لیست ۱۶ فصل یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.selectedMethod.methodName || ''}
                            options={ASSESSMENT_METHOD_PRESETS}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            placeholder="انتخاب از فهرست روش‌های استاندارد یا تایپ روش دلخواه..."
                            inputClassName="font-bold text-slate-800"
                            onChange={(val) => {
                              handlePatchCaseFields({
                                selectedMethod: {
                                  ...currentCase.selectedMethod,
                                  methodName: val,
                                  chapterTitle: val
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              const chapterMatch = opt.hint?.match(/\d+/) || opt.hint?.match(/[۰-۹]+/);
                              const persianToEng = (s: string) => s.replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
                              const parsedChapter = chapterMatch ? Number(persianToEng(chapterMatch[0])) : currentCase.selectedMethod.referenceChapter;
                              handlePatchCaseFields(
                                {
                                  selectedMethod: {
                                    ...currentCase.selectedMethod,
                                    methodId: `method_${parsedChapter || 'custom'}`,
                                    methodName: opt.value,
                                    referenceChapter: parsedChapter || 1,
                                    chapterTitle: opt.hint ? `${opt.hint}: ${opt.value}` : opt.value
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">مرجع / استاندارد ارزیابی (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.selectedMethod.evaluationStandard || ''}
                            options={EVALUATION_STANDARD_PRESETS}
                            placeholder="انتخاب مرجع علمی یا تایپ استاندارد..."
                            onChange={(val) => {
                              handlePatchCaseFields({
                                selectedMethod: {
                                  ...currentCase.selectedMethod,
                                  evaluationStandard: val
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  selectedMethod: {
                                    ...currentCase.selectedMethod,
                                    evaluationStandard: opt.value
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>
                      </div>

                      <div className="space-y-3">
                        <label className="block text-xs font-bold text-slate-700">انتخاب سریع از روش‌های پرکاربرد کتاب دکتر جهانگیری:</label>
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          {[
                            { chapter: 1, id: 'ch1_singapore', name: 'روش نیمه‌کمی MOM سنگاپور (شیمیایی)', cat: 'chemical' },
                            { chapter: 2, id: 'ch2_coshh', name: 'باندبندی کنترلی COSHH Essentials (شیمیایی)', cat: 'chemical' },
                            { chapter: 5, id: 'ch5_epa_cancer', name: 'ارزیابی کمی ریسک سرطان EPA IRIS (شیمیایی)', cat: 'chemical' },
                            { chapter: 8, id: 'ch8_noise_iso', name: 'ارزیابی ریسک مواجهه با صدا و ISO 1999 (فیزیکی)', cat: 'physical' },
                            { chapter: 9, id: 'ch9_niosh', name: 'معادله ارگونومی بلند کردن بار NIOSH (ارگونومی)', cat: 'ergonomic' },
                            { chapter: 10, id: 'ch10_reba_rula', name: 'ارزیابی پوسچر REBA و RULA (ارگونومی)', cat: 'ergonomic' },
                            { chapter: 13, id: 'ch13_wbgt', name: 'ارزیابی تنش حرارتی محیطی WBGT (فیزیکی)', cat: 'physical' },
                            { chapter: 15, id: 'ch15_hse_stress', name: 'ارزیابی استرس شغلی استاندارد HSE (روانی)', cat: 'psychosocial' },
                          ].map(m => (
                            <div
                              key={m.id}
                              onClick={() => {
                                handleUpdateCaseStep('step4_method_selection', {
                                  selectedMethod: {
                                    methodId: m.id,
                                    methodName: m.name,
                                    referenceChapter: m.chapter,
                                    chapterTitle: `فصل ${m.chapter} کتاب دکتر جهانگیری: ${m.name}`,
                                    evaluationStandard: 'کتاب مرجع ارزیابی ریسک بهداشت حرفه‌ای دکتر جهانگیری'
                                  }
                                }, `انتخاب روش ${m.name}`);
                              }}
                              className={`p-3 rounded-xl border transition cursor-pointer flex items-center justify-between ${
                                currentCase.selectedMethod.methodId === m.id || currentCase.selectedMethod.methodName === m.name
                                  ? 'bg-indigo-50 border-indigo-500 ring-2 ring-indigo-500 text-indigo-950 font-bold'
                                  : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                              }`}
                            >
                              <div>
                                <span className="text-[10px] bg-slate-100 text-slate-600 px-1.5 py-0.5 rounded font-bold ml-1">
                                  فصل {m.chapter}
                                </span>
                                <span>{m.name}</span>
                              </div>
                              {(currentCase.selectedMethod.methodId === m.id || currentCase.selectedMethod.methodName === m.name) && (
                                <Check className="w-4 h-4 text-indigo-600" />
                              )}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step3_hazard_identification', {}, 'بازگشت به گام ۳')}
                          className="text-slate-500 hover:text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          بازگشت به گام قبل
                        </button>
                        <button
                          onClick={() => handleUpdateCaseStep('step5_data_measurement', {}, 'ورود به ثبت داده‌ها و اندازه‌گیری')}
                          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                        >
                          تایید و ورود به ثبت داده‌ها و اندازه‌گیری
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 5. Step: Data, Measurements & Controls */}
                  {currentCase.currentStep === 'step5_data_measurement' && (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        ثبت نتایج نمونه‌برداری محیطی/فردی، واحد سنجش، حد مجاز استاندارد (OEL)، تجهیز اندازه‌گیری و کنترل‌های موجود (انتخاب از لیست یا تایپ دستی).
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">مقدار اندازه‌گیری شده (انتخاب یا تایپ عدد):</label>
                          <ComboSelectInput
                            value={currentCase.dataAndMeasurements.measuredValue}
                            options={MEASUREMENT_VALUE_PRESETS}
                            placeholder="مثال: 1.85 یا 94 یا انتخاب وضعیت کیفی..."
                            inputClassName="font-bold text-slate-800"
                            onChange={(val) => {
                              handlePatchCaseFields({
                                dataAndMeasurements: { ...currentCase.dataAndMeasurements, measuredValue: val }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  dataAndMeasurements: { ...currentCase.dataAndMeasurements, measuredValue: opt.value }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">واحد اندازه‌گیری (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.dataAndMeasurements.unit}
                            options={flowchartSuggestionPools.unitOptions}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            dir="ltr"
                            placeholder="ppm, dBA, LI, mg/m³..."
                            onChange={(val) => {
                              handlePatchCaseFields({
                                dataAndMeasurements: { ...currentCase.dataAndMeasurements, unit: val }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  dataAndMeasurements: { ...currentCase.dataAndMeasurements, unit: opt.value }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">حد مجاز استاندارد OEL / Limit (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.dataAndMeasurements.oelStandardLimit}
                            options={flowchartSuggestionPools.oelLimitOptions}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            placeholder="مثال: 0.5 ppm یا 85 dBA..."
                            onChange={(val) => {
                              handlePatchCaseFields({
                                dataAndMeasurements: { ...currentCase.dataAndMeasurements, oelStandardLimit: val }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  dataAndMeasurements: { ...currentCase.dataAndMeasurements, oelStandardLimit: opt.value }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-xs font-bold text-slate-700 mb-1">تجهیز / روش اندازه‌گیری (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.dataAndMeasurements.measurementDevice || ''}
                            options={MEASUREMENT_DEVICE_PRESETS}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            placeholder="انتخاب دستگاه سنجش یا روش اندازه‌گیری..."
                            onChange={(val) => {
                              handlePatchCaseFields({
                                dataAndMeasurements: { ...currentCase.dataAndMeasurements, measurementDevice: val }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  dataAndMeasurements: { ...currentCase.dataAndMeasurements, measurementDevice: opt.value }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div className="md:col-span-2 text-xs">
                          <MultiPresetTextarea
                            label="کنترل‌های موجود فعلی (انتخاب چندگانه از لیست یا تایپ هر مورد در یک سطر):"
                            value={fromLines(currentCase.dataAndMeasurements.existingControls)}
                            onChange={(val) => {
                              const controls = val
                                .split(/[\n،,]+/)
                                .map((c) => c.trim())
                                .filter(Boolean);
                              handlePatchCaseFields({
                                dataAndMeasurements: { ...currentCase.dataAndMeasurements, existingControls: controls }
                              });
                            }}
                            options={flowchartSuggestionPools.existingControlOptions}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            rows={3}
                            placeholder="از دکمه «انتخاب از لیست آماده» کنترل‌های فنی، PPE و SOP را انتخاب کنید یا هر کنترل را در یک سطر تایپ نمایید..."
                          />
                        </div>
                      </div>

                      {/* Decision Checkpoint Notice */}
                      <div className="bg-amber-50 rounded-xl p-4 border border-amber-200 text-amber-900 text-xs flex items-center justify-between">
                        <div className="flex items-center gap-3">
                          <HelpCircle className="w-5 h-5 text-amber-600 shrink-0" />
                          <span>
                            <strong>تصمیم فلوچارت:</strong> آیا داده‌های لازم کامل است؟ در صورت وجود داده‌های معتبر روی «بله» و در صورت نیاز به نمونه‌برداری بیشتر روی «خیر» کلیک کنید.
                          </span>
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step6_missing_action', { dataCompleteness: { ...currentCase.dataCompleteness, isComplete: false } }, 'داده‌ها ناکامل است -> تعیین اندازه‌گیری تکمیلی')}
                          className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5 cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                          خیر؛ داده‌ها ناقص است (تعیین اندازه‌گیری تکمیلی)
                        </button>

                        <button
                          onClick={() => handleUpdateCaseStep('step7_risk_calculation', { dataCompleteness: { ...currentCase.dataCompleteness, isComplete: true } }, 'داده‌ها کامل است -> ورود به محاسبه ریسک')}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md flex items-center gap-1.5 cursor-pointer"
                        >
                          <Check className="w-4 h-4" />
                          بله؛ داده‌ها کامل است (محاسبه سطح ریسک)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 6. Step (Branch when NO): Missing Data Action Plan */}
                  {currentCase.currentStep === 'step6_missing_action' && (
                    <div className="space-y-4">
                      <div className="bg-rose-50 rounded-xl p-4 border border-rose-200 text-rose-900 text-xs flex items-start gap-3">
                        <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                        <div>
                          <strong>شاخه انشعاب «خیر - داده‌های لازم کامل نیست»:</strong>
                          <p className="mt-1 text-slate-700">
                            مطابق فلوچارت، هنگامی که اطلاعات مواجهه ناقص است، باید اندازه‌گیری تکمیلی و پروتکل نمونه‌برداری صنعتی معین شود و سپس پرونده مجدداً به گام «ثبت داده‌ها» بازگردد.
                          </p>
                        </div>
                      </div>

                      <div className="text-xs">
                        <MultiPresetTextarea
                          label="برنامه نمونه‌برداری و اندازه‌گیری تکمیلی موردنیاز (انتخاب چندگانه یا تایپ):"
                          value={currentCase.dataCompleteness.missingDetails || ''}
                          onChange={(val) => {
                            handlePatchCaseFields({
                              dataCompleteness: { ...currentCase.dataCompleteness, missingDetails: val }
                            });
                          }}
                          options={SAMPLING_PLAN_PRESETS}
                          currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                          rows={3}
                          placeholder="توضیح داده‌های مفقود یا انتخاب پروتکل نمونه‌برداری آماده از لیست..."
                        />
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-end">
                        <button
                          onClick={() => handleUpdateCaseStep('step5_data_measurement', {}, 'بازگشت به ثبت داده‌ها پس از برنامه‌ریزی اندازه‌گیری')}
                          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                        >
                          ثبت دستورکار و بازگشت به گام ثبت داده‌ها (Loop Back)
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 7. Step: Risk Calculation & Acceptability */}
                  {currentCase.currentStep === 'step7_risk_calculation' && (
                    <div className="space-y-5">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        محاسبه و تعیین سطح ریسک طبق متدولوژی انتخابی و بررسی شرط: <strong>«آیا کنترل مؤثر و ریسک قابل قبول است؟»</strong>
                      </p>

                      <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 grid grid-cols-1 md:grid-cols-3 gap-4">
                        <div>
                          <span className="text-[11px] text-slate-500 font-bold block mb-1">امتیاز / شاخص محاسبه شده:</span>
                          <span className="text-sm font-black font-mono text-slate-900 bg-white px-3 py-1.5 rounded-lg border border-slate-200 block">
                            {currentCase.riskCalculation.score || 'در انتظار محاسبه'}
                          </span>
                        </div>

                        <div>
                          <span className="text-[11px] text-slate-500 font-bold block mb-1">سطح خطر (Risk Level):</span>
                          <span className={`text-xs font-bold px-3 py-1.5 rounded-lg border block text-center ${
                            currentCase.riskCalculation.riskLevel === 'بسیار بالا' || currentCase.riskCalculation.riskLevel === 'بالا'
                              ? 'bg-rose-100 text-rose-800 border-rose-300 font-black'
                              : 'bg-emerald-100 text-emerald-800 border-emerald-300'
                          }`}>
                            {currentCase.riskCalculation.riskLevel}
                          </span>
                        </div>

                        <div>
                          <span className="text-[11px] text-slate-500 font-bold block mb-1">منطقه ALARP:</span>
                          <span className="text-xs font-bold text-slate-800 bg-white px-3 py-1.5 rounded-lg border border-slate-200 block text-center">
                            {currentCase.riskCalculation.alarpZone}
                          </span>
                        </div>
                      </div>

                      {/* Decision Checkpoint Notice */}
                      <div className="bg-sky-50 rounded-xl p-4 border border-sky-200 text-sky-950 text-xs">
                        <div className="flex items-center gap-2 mb-2">
                          <HelpCircle className="w-5 h-5 text-sky-600 shrink-0" />
                          <span className="font-bold text-sm">تصمیم فلوچارت: کنترل مؤثر و ریسک قابل قبول است؟</span>
                        </div>
                        <p className="text-slate-600 leading-relaxed">
                          اگر مقدار مواجهه زیر حد استاندارد است و کنترل‌های موجود کفایت می‌کنند، گزینه <strong>«بله»</strong> را انتخاب کنید تا پرونده بسته شده و وارد پایش دوره‌ای شود. اگر ریسک بالا یا غیرقابل تحمل است، گزینه <strong>«خیر»</strong> را بزنید تا مستقیماً به <strong>هوش مصنوعی آفلاین</strong> جهت پیشنهاد اقدامات اصلاحی ارجاع شود.
                        </p>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step10_ai_recommendation', {
                            status: 'need_controls',
                            riskCalculation: { ...currentCase.riskCalculation, isControlEffective: false, isRiskAcceptable: false }
                          }, 'ریسک غیرقابل قبول -> هدایت به هوش مصنوعی')}
                          className="bg-rose-600 hover:bg-rose-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md flex items-center gap-2"
                        >
                          <Sparkles className="w-4 h-4" />
                          خیر؛ ارجاع به هوش مصنوعی برای پیشنهاد اقدامات کنترلی
                        </button>

                        <button
                          onClick={() => handleUpdateCaseStep('step9_periodic_monitoring', {
                            status: 'closed_monitored',
                            riskCalculation: { ...currentCase.riskCalculation, isControlEffective: true, isRiskAcceptable: true }
                          }, 'کنترل موثر و ریسک پذیرفتنی -> بستن و پایش دوره‌ای')}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md flex items-center gap-2"
                        >
                          <Check className="w-4 h-4" />
                          بله؛ کنترل مؤثر است (بستن اقدام و پایش دوره‌ای)
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 8. Step (Branch YES): Periodic Monitoring */}
                  {currentCase.currentStep === 'step9_periodic_monitoring' && (
                    <div className="space-y-4">
                      <div className="bg-emerald-50 rounded-2xl p-5 border border-emerald-200 text-emerald-950 space-y-3">
                        <div className="flex items-center gap-3">
                          <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                          <div>
                            <h3 className="font-black text-sm">پرونده با موفقیت به چرخه پایش دوره‌ای هدایت شد</h3>
                            <p className="text-xs text-emerald-800 mt-0.5">
                              کنترل‌های موجود مؤثر بوده و تراز ریسک در محدوده پذیرفتنی ALARP قرار دارد.
                            </p>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-2">
                          <div className="bg-white p-3 rounded-xl border border-emerald-200">
                            <span className="text-slate-500 font-bold block mb-1">دوره تناوب پایش بعدی:</span>
                            <span className="font-bold text-slate-800">
                              {currentCase.periodicMonitoringPlan?.monitoringCycleMonths || 12} ماهه
                            </span>
                          </div>
                          <div className="bg-white p-3 rounded-xl border border-emerald-200">
                            <span className="text-slate-500 font-bold block mb-1">تاریخ پایش بعدی:</span>
                            <span className="font-bold text-slate-800">
                              {currentCase.periodicMonitoringPlan?.nextMonitoringDate || '۱۴۰۶/۰۸/۰۱'}
                            </span>
                          </div>
                        </div>

                        {/* Official COHRA Worksheet Generation Card (FPC-PR-03-10) */}
                        <div className="bg-gradient-to-r from-blue-900 to-indigo-900 text-white rounded-xl p-4 flex flex-col sm:flex-row items-center justify-between gap-4 mt-2 shadow-md">
                          <div className="flex items-center gap-3">
                            <div className="p-2.5 bg-blue-500/30 rounded-xl border border-blue-400/40">
                              <FileText className="w-5 h-5 text-blue-300" />
                            </div>
                            <div>
                              <div className="flex items-center gap-2">
                                <h4 className="font-bold text-xs text-white">صدور کاربرگ رسمی ارزیابی ریسک به روش COHRA</h4>
                                <span className="bg-blue-500/20 text-blue-300 text-[10px] px-2 py-0.5 rounded border border-blue-400/30 font-mono">FPC-PR-03-10</span>
                              </div>
                              <p className="text-[11px] text-blue-200 mt-0.5">
                                تولید کاربرگ شماره ۱ شامل عوامل فیزیکی، ۵۵ ماده شیمیایی CB، ارگونومی، بیولوژی، استرس و امضاهای مصوب
                              </p>
                            </div>
                          </div>
                          <button
                            onClick={() => {
                              setReportTargetJobId(currentCase.organization.jobId);
                              setReportTargetSegId(currentCase.activitiesAndSeg.segId);
                              setIsOfficialReportModalOpen(true);
                            }}
                            className="flex items-center gap-2 px-4 py-2.5 bg-emerald-500 hover:bg-emerald-600 text-slate-950 font-black rounded-xl text-xs transition shadow-lg whitespace-nowrap"
                          >
                            <Printer className="w-4 h-4" />
                            صدور و چاپ کاربرگ رسمی
                          </button>
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step7_risk_calculation', {}, 'بازگشت به محاسبه ریسک')}
                          className="text-slate-500 hover:text-slate-700 text-xs font-bold"
                        >
                          بازگشت به ارزیابی قبلی
                        </button>
                        <button
                          onClick={() => setActiveTab('cases_table')}
                          className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition"
                        >
                          مشاهده لیست پرونده‌های فعال
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 10. Step (Branch NO): AI Recommendation */}
                  {currentCase.currentStep === 'step10_ai_recommendation' && (
                    <div className="space-y-4">
                      <div className="bg-purple-50 rounded-2xl p-5 border border-purple-200 text-purple-950 space-y-3">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            <Sparkles className="w-6 h-6 text-purple-600 shrink-0" />
                            <div>
                              <h3 className="font-black text-sm">موتور هوش مصنوعی اقدامات کنترلی (مدل ۱۶ فصل آفلاین)</h3>
                              <p className="text-xs text-purple-800 mt-0.5">
                                تولید خودکار بسته‌های کنترلی مهندسی، مدیریتی و حفاظتی منطبق بر کتاب دکتر جهانگیری
                              </p>
                            </div>
                          </div>

                          <button
                            onClick={handleRunAiRecommendation}
                            disabled={isAiProcessing}
                            className="flex items-center gap-2 bg-purple-600 hover:bg-purple-700 disabled:opacity-60 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-md shadow-purple-600/30 transition"
                          >
                            <RefreshCw className={`w-3.5 h-3.5 ${isAiProcessing ? 'animate-spin' : ''}`} />
                            {isAiProcessing ? 'در حال پردازش مدل آفلاین...' : 'استعلام پیشنهاد هوش مصنوعی'}
                          </button>
                        </div>

                        {currentCase.aiAssistance ? (
                          <div className="space-y-3 mt-4">
                            {currentCase.aiAssistance.recommendedActions.map((act, idx) => (
                              <div key={idx} className="bg-white p-4 rounded-xl border border-purple-200 shadow-sm space-y-2 text-xs">
                                <div className="flex items-center justify-between">
                                  <span className="font-black text-purple-950 text-sm">{act.actionTitle}</span>
                                  <span className="bg-purple-100 text-purple-800 font-bold px-2 py-0.5 rounded text-[11px]">
                                    {act.level}
                                  </span>
                                </div>
                                <p className="text-slate-700 leading-relaxed">{act.description}</p>
                                <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-slate-100 text-[11px]">
                                  <span className="text-emerald-700 font-bold">
                                    کاهش ریسک پیش‌بینی شده: {act.expectedRiskReductionPercent}٪
                                  </span>
                                  <span className="text-indigo-700 font-bold">
                                    ضریب عدم تناسب ALARP: {act.disproportionRatio}
                                  </span>
                                  <span className="text-slate-500 font-medium">
                                    مرجع: {act.standardReference}
                                  </span>
                                </div>
                              </div>
                            ))}

                            <div className="bg-purple-100/60 p-3 rounded-xl text-[11px] text-purple-900 border border-purple-200">
                              <strong>تحلیل توجیه‌پذیری مدل هوش مصنوعی:</strong> {currentCase.aiAssistance.modelRationale}
                            </div>
                          </div>
                        ) : (
                          <div className="bg-white/60 p-4 rounded-xl border border-dashed border-purple-300 text-center text-xs text-purple-800">
                            روی دکمه «استعلام پیشنهاد هوش مصنوعی» کلیک کنید تا موتور آفلاین استنتاج بهترین کنترل مهندسی را استخراج کند.
                          </div>
                        )}
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step7_risk_calculation', {}, 'بازگشت به محاسبه ریسک')}
                          className="text-slate-500 hover:text-slate-700 text-xs font-bold"
                        >
                          بازگشت به گام قبل
                        </button>
                        <button
                          onClick={() => handleUpdateCaseStep('step11_specialist_review', {}, 'ارسال پیشنهاد هوش مصنوعی به کارشناس بهداشت جهت تایید')}
                          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md"
                        >
                          تایید و پیشروی به بررسی کارشناس بهداشت حرفه‌ای
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 11. Step: Specialist Review & Approval */}
                  {currentCase.currentStep === 'step11_specialist_review' && (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        بررسی و صحه‌گذاری فنی راهکارهای پیشنهادی هوش مصنوعی توسط کارشناس ارشد بهداشت حرفه‌ای مجتمع.
                      </p>

                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 space-y-3">
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                          <div>
                            <label className="block text-slate-700 font-bold mb-1">نام و امضای کارشناس (انتخاب یا تایپ):</label>
                            <ComboSelectInput
                              value={currentCase.specialistApproval?.specialistName || 'مهندس حسینی (ارزیاب بهداشت حرفه‌ای)'}
                              options={flowchartSuggestionPools.specialistNameOptions}
                              placeholder="انتخاب کارشناس ارزیاب یا تایپ نام..."
                              inputClassName="font-bold text-slate-800"
                              onChange={(val) => {
                                handlePatchCaseFields({
                                  specialistApproval: {
                                    specialistName: val,
                                    specialistLicense: 'HSE-EXP-8472',
                                    isApproved: currentCase.specialistApproval?.isApproved ?? true,
                                    approvalDate: new Date().toLocaleDateString('fa-IR'),
                                    technicalComments: currentCase.specialistApproval?.technicalComments || 'راهکار مهندسی حلقه بسته مورد تایید کامل است.'
                                  }
                                });
                              }}
                              onSelectOption={(opt) => {
                                handlePatchCaseFields(
                                  {
                                    specialistApproval: {
                                      specialistName: opt.value,
                                      specialistLicense: 'HSE-EXP-8472',
                                      isApproved: currentCase.specialistApproval?.isApproved ?? true,
                                      approvalDate: new Date().toLocaleDateString('fa-IR'),
                                      technicalComments: currentCase.specialistApproval?.technicalComments || 'راهکار مهندسی حلقه بسته مورد تایید کامل است.'
                                    }
                                  },
                                  true
                                );
                              }}
                            />
                          </div>

                          <div>
                            <label className="block text-slate-700 font-bold mb-1">وضعیت تاییدیه:</label>
                            <select
                              value={currentCase.specialistApproval?.isApproved ? 'approved' : 'pending'}
                              onChange={(e) => {
                                handlePatchCaseFields(
                                  {
                                    specialistApproval: {
                                      specialistName: currentCase.specialistApproval?.specialistName || 'مهندس حسینی',
                                      specialistLicense: 'HSE-EXP-8472',
                                      isApproved: e.target.value === 'approved',
                                      approvalDate: new Date().toLocaleDateString('fa-IR'),
                                      technicalComments: currentCase.specialistApproval?.technicalComments || ''
                                    }
                                  },
                                  true
                                );
                              }}
                              className="w-full bg-white border border-slate-300 rounded-xl p-2.5 text-xs font-bold text-slate-800"
                            >
                              <option value="approved">تأیید فنی شده و ابلاغ به اجرا</option>
                              <option value="pending">در انتظار بررسی تکمیلی</option>
                            </select>
                          </div>

                          <div className="md:col-span-2">
                            <MultiPresetTextarea
                              label="نظریه تخصصی و الزامات اجرایی (انتخاب چندگانه یا تایپ):"
                              value={currentCase.specialistApproval?.technicalComments || ''}
                              onChange={(val) => {
                                handlePatchCaseFields({
                                  specialistApproval: {
                                    specialistName: currentCase.specialistApproval?.specialistName || 'مهندس حسینی',
                                    specialistLicense: 'HSE-EXP-8472',
                                    isApproved: currentCase.specialistApproval?.isApproved ?? true,
                                    approvalDate: new Date().toLocaleDateString('fa-IR'),
                                    technicalComments: val
                                  }
                                });
                              }}
                              options={SPECIALIST_COMMENT_PRESETS}
                              hideCategoryFilter
                              rows={3}
                              placeholder="از لیست الزامات آماده انتخاب کنید یا ملاحظات فنی طرح مهندسی را تایپ نمایید..."
                            />
                          </div>
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step10_ai_recommendation', {}, 'بازگشت به پیشنهادات هوش مصنوعی')}
                          className="text-slate-500 hover:text-slate-700 text-xs font-bold"
                        >
                          بازگشت به گام قبل
                        </button>
                        <button
                          onClick={() => handleUpdateCaseStep('step12_action_assignment', {}, 'تایید کارشناس و ورود به تعیین مسئول و مهلت')}
                          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md"
                        >
                          تایید و پیشروی به تعیین مسئول و مهلت اقدام
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 12. Step: Action Assignment & Execution */}
                  {currentCase.currentStep === 'step12_action_assignment' && (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        تخصیص مسئول اجرا، تاریخ ضرب‌الاجل (Deadline)، بودجه و رصد پیشرفت فیزیکی پیاده‌سازی کنترل.
                      </p>

                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <label className="block text-slate-700 font-bold mb-1">واحد / مسئول مجری (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.actionExecution?.responsiblePerson || ''}
                            options={flowchartSuggestionPools.responsiblePersonOptions}
                            placeholder="انتخاب سرپرست/مسئول یا تایپ نام مجری..."
                            inputClassName="font-bold text-slate-800"
                            onChange={(val) => {
                              handlePatchCaseFields({
                                actionExecution: {
                                  assignedDepartment: currentCase.actionExecution?.assignedDepartment || 'تعمیرات و مهندسی',
                                  responsiblePerson: val,
                                  targetDeadline: currentCase.actionExecution?.targetDeadline || '۱۴۰۵/۱۱/۳۰',
                                  allocatedBudget: currentCase.actionExecution?.allocatedBudget || 'CAPEX سرمایه‌ای',
                                  executionProgressPercent: currentCase.actionExecution?.executionProgressPercent || 50,
                                  status: 'در حال اجرا'
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  actionExecution: {
                                    assignedDepartment: opt.hint || currentCase.actionExecution?.assignedDepartment || 'تعمیرات و مهندسی',
                                    responsiblePerson: opt.value,
                                    targetDeadline: currentCase.actionExecution?.targetDeadline || '۱۴۰۵/۱۱/۳۰',
                                    allocatedBudget: currentCase.actionExecution?.allocatedBudget || 'CAPEX سرمایه‌ای',
                                    executionProgressPercent: currentCase.actionExecution?.executionProgressPercent || 50,
                                    status: 'در حال اجرا'
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-slate-700 font-bold mb-1">مهلت اجرا Deadline (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.actionExecution?.targetDeadline || '۱۴۰۵/۱۱/۳۰'}
                            options={DEADLINE_PRESETS}
                            placeholder="انتخاب بازه زمانی یا تایپ تاریخ دقیق..."
                            onChange={(val) => {
                              handlePatchCaseFields({
                                actionExecution: {
                                  assignedDepartment: currentCase.actionExecution?.assignedDepartment || '',
                                  responsiblePerson: currentCase.actionExecution?.responsiblePerson || '',
                                  targetDeadline: val,
                                  allocatedBudget: currentCase.actionExecution?.allocatedBudget || '',
                                  executionProgressPercent: currentCase.actionExecution?.executionProgressPercent || 50,
                                  status: 'در حال اجرا'
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  actionExecution: {
                                    assignedDepartment: currentCase.actionExecution?.assignedDepartment || '',
                                    responsiblePerson: currentCase.actionExecution?.responsiblePerson || '',
                                    targetDeadline: opt.value,
                                    allocatedBudget: currentCase.actionExecution?.allocatedBudget || '',
                                    executionProgressPercent: currentCase.actionExecution?.executionProgressPercent || 50,
                                    status: 'در حال اجرا'
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-slate-700 font-bold mb-1">پیشرفت فیزیکی اجرا ({currentCase.actionExecution?.executionProgressPercent || 0}٪):</label>
                          <input
                            type="range"
                            min="0"
                            max="100"
                            step="5"
                            value={currentCase.actionExecution?.executionProgressPercent || 0}
                            onChange={(e) => {
                              handlePatchCaseFields(
                                {
                                  actionExecution: {
                                    assignedDepartment: currentCase.actionExecution?.assignedDepartment || '',
                                    responsiblePerson: currentCase.actionExecution?.responsiblePerson || '',
                                    targetDeadline: currentCase.actionExecution?.targetDeadline || '',
                                    allocatedBudget: currentCase.actionExecution?.allocatedBudget || '',
                                    executionProgressPercent: Number(e.target.value),
                                    status: Number(e.target.value) === 100 ? 'خاتمه‌یافته' : 'در حال اجرا'
                                  }
                                },
                                true
                              );
                            }}
                            className="w-full accent-indigo-600 mt-2"
                          />
                        </div>

                        <div>
                          <label className="block text-slate-700 font-bold mb-1">وضعیت اجرایی:</label>
                          <span className={`inline-block px-3 py-2 rounded-xl font-bold ${
                            currentCase.actionExecution?.executionProgressPercent === 100
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {currentCase.actionExecution?.executionProgressPercent === 100 ? 'اقدام با موفقیت پیاده‌سازی شد' : 'در دست اقدام و نصب تجهیزات'}
                          </span>
                        </div>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step11_specialist_review', {}, 'بازگشت به بررسی کارشناس')}
                          className="text-slate-500 hover:text-slate-700 text-xs font-bold cursor-pointer"
                        >
                          بازگشت به گام قبل
                        </button>
                        <button
                          onClick={() => handleUpdateCaseStep('step13_reassessment', {}, 'ورود به ارزیابی مجدد پس از اجرای کنترل')}
                          className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md cursor-pointer"
                        >
                          پیشروی به ارزیابی مجدد و اثربخشی (Re-assessment)
                          <ArrowLeft className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  )}

                  {/* 13. Step: Reassessment & Effectiveness Evaluation */}
                  {currentCase.currentStep === 'step13_reassessment' && (
                    <div className="space-y-4">
                      <p className="text-xs text-slate-600 leading-relaxed">
                        پس از پیاده‌سازی اقدام اصلاحی، اندازه‌گیری مجدد انجام شده و ریسک پسماند محاسبه می‌شود. سپس نتیجه به شرط اولیه <strong>«کنترل مؤثر و ریسک قابل قبول است؟»</strong> برمی‌گردد.
                      </p>

                      <div className="bg-slate-50 p-4 rounded-2xl border border-slate-200 grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                        <div>
                          <label className="block text-slate-700 font-bold mb-1">مقدار اندازه‌گیری مجدد پس از اصلاح (انتخاب یا تایپ):</label>
                          <ComboSelectInput
                            value={currentCase.reassessment?.newMeasuredValue || ''}
                            options={REASSESSMENT_VALUE_PRESETS}
                            currentCategory={toFiveCategory(currentCase.identifiedHazards.category)}
                            placeholder="انتخاب نتیجه یا تایپ مقدار جدید (مثال: 0.12 ppm)..."
                            inputClassName="font-bold text-slate-800"
                            onChange={(val) => {
                              handlePatchCaseFields({
                                reassessment: {
                                  reassessmentDate: new Date().toLocaleDateString('fa-IR'),
                                  newMeasuredValue: val,
                                  newRiskScore: val || 'زیر استاندارد',
                                  newRiskLevel: 'پایین',
                                  isResidualRiskAcceptable: true,
                                  reassessorName: currentCase.specialistApproval?.specialistName || 'مهندس حسینی',
                                  effectivenessVerdict: 'اثربخش کامل (هدایت به پایش دوره‌ای)',
                                  nextActionDecision: 'بستن اقدام و پایش دوره‌ای'
                                }
                              });
                            }}
                            onSelectOption={(opt) => {
                              handlePatchCaseFields(
                                {
                                  reassessment: {
                                    reassessmentDate: new Date().toLocaleDateString('fa-IR'),
                                    newMeasuredValue: opt.value,
                                    newRiskScore: opt.value,
                                    newRiskLevel: 'پایین',
                                    isResidualRiskAcceptable: true,
                                    reassessorName: currentCase.specialistApproval?.specialistName || 'مهندس حسینی',
                                    effectivenessVerdict: 'اثربخش کامل (هدایت به پایش دوره‌ای)',
                                    nextActionDecision: 'بستن اقدام و پایش دوره‌ای'
                                  }
                                },
                                true
                              );
                            }}
                          />
                        </div>

                        <div>
                          <label className="block text-slate-700 font-bold mb-1">تراز ریسک پسماند (Residual Risk):</label>
                          <span className="inline-block w-full bg-emerald-100 text-emerald-800 border border-emerald-300 rounded-xl p-2.5 font-black text-center">
                            پایین / پذیرفتنی ALARP (موفق)
                          </span>
                        </div>
                      </div>

                      {/* Loop Return Decision */}
                      <div className="bg-sky-50 rounded-xl p-4 border border-sky-200 text-sky-950 text-xs">
                        <span className="font-bold block mb-1">انشعاب فلوچارت: بازگشت به شرط «کنترل مؤثر و ریسک قابل قبول است؟»</span>
                        <p className="text-slate-600">
                          در صورت رضایت‌بخش بودن اندازه‌گیری جدید، پرونده بسته شده و پایش دوره‌ای فعال می‌گردد. در غیر این‌صورت، برای تعیین کنترل‌های بیشتر به حلقه هوش مصنوعی بازمی‌گردد.
                        </p>
                      </div>

                      {/* Official COHRA Report Link in Step 13 */}
                      <div className="bg-gradient-to-r from-slate-900 to-blue-950 text-white rounded-xl p-3.5 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs border border-blue-900">
                        <div className="flex items-center gap-2.5">
                          <FileText className="w-5 h-5 text-blue-400 shrink-0" />
                          <div>
                            <span className="font-bold text-white block">کاربرگ نهایی COHRA بعد از ارزیابی مجدد</span>
                            <span className="text-[11px] text-slate-300">چاپ کارنامه با لحاظ ریسک پسماند و تاییدات HSE (FPC-PR-03-10)</span>
                          </div>
                        </div>
                        <button
                          onClick={() => {
                            setReportTargetJobId(currentCase.organization.jobId);
                            setReportTargetSegId(currentCase.activitiesAndSeg.segId);
                            setIsOfficialReportModalOpen(true);
                          }}
                          className="flex items-center gap-1.5 px-3.5 py-1.5 bg-blue-600 hover:bg-blue-500 text-white font-bold rounded-lg text-xs transition"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          مشاهده و چاپ کاربرگ
                        </button>
                      </div>

                      <div className="pt-4 border-t border-slate-100 flex items-center justify-between">
                        <button
                          onClick={() => handleUpdateCaseStep('step10_ai_recommendation', {}, 'اقدام اثربخش نبود؛ ارجاع مجدد به هوش مصنوعی')}
                          className="bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-300 px-4 py-2.5 rounded-xl text-xs font-bold transition flex items-center gap-1.5"
                        >
                          <RefreshCw className="w-4 h-4" />
                          خیر؛ اثربخشی ناکافی (حلقه مجدد هوش مصنوعی)
                        </button>

                        <button
                          onClick={() => handleUpdateCaseStep('step9_periodic_monitoring', { status: 'closed_monitored' }, 'اثربخشی کامل تایید شد -> بستن پرونده و ورود به پایش دوره‌ای')}
                          className="bg-emerald-600 hover:bg-emerald-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold transition shadow-md flex items-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          بله؛ اثربخش بود (بستن اقدام و پایش دوره‌ای)
                        </button>
                      </div>
                    </div>
                  )}

                </div>
              </div>

            </div>
            ) : null
          ) : (
            <div className="bg-white rounded-2xl p-12 text-center border border-slate-200">
              <GitMerge className="w-12 h-12 text-slate-300 mx-auto mb-3" />
              <h3 className="text-base font-bold text-slate-700">هیچ پرونده ارزیابی فعالی انتخاب نشده است</h3>
              <p className="text-xs text-slate-500 mt-1">
                برای شروع یک پرونده جدید مطابق فلوچارت روی دکمه زیر کلیک کنید.
              </p>
              <button
                onClick={openNewCaseModal}
                className="mt-4 bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2.5 rounded-xl text-xs font-bold shadow-md cursor-pointer"
              >
                افتتاح پرونده جدید فلوچارت
              </button>
            </div>
          )}

        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: ORGANIZATIONAL STRUCTURE, JOBS & SEGs */}
      {/* ========================================================================= */}
      {activeTab === 'org_structure' && (
        <div className="space-y-6">
          
          {/* Organization Summary Banner */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <div className="w-12 h-12 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 font-black">
                <Building2 className="w-6 h-6" />
              </div>
              <div>
                <h3 className="font-black text-slate-900 text-base">{organization?.name || 'مجتمع پتروشیمی بندرامام'}</h3>
                <p className="text-xs text-slate-500 mt-0.5 max-w-2xl">{organization?.description}</p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => {
                  setEditingDept(null);
                  setDeptForm({ name: '', code: '', supervisor: '', location: '', employeeCount: 20, description: '' });
                  setIsDeptModalOpen(true);
                }}
                className="flex items-center gap-1.5 bg-indigo-50 hover:bg-indigo-100 text-indigo-700 px-3.5 py-2 rounded-xl text-xs font-bold border border-indigo-200 transition"
              >
                <Plus className="w-4 h-4" />
                تعریف واحد جدید
              </button>
              <button
                onClick={() => {
                  setEditingJob(null);
                  setJobForm({ departmentId: departments[0]?.id || '', title: '', code: '', shiftType: 'نوبت‌کاری ۱۲ ساعته', workerCount: 5, description: '' });
                  setIsJobModalOpen(true);
                }}
                className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-sm"
              >
                <Plus className="w-4 h-4" />
                تعریف شغل جدید
              </button>
              <button
                onClick={() => {
                  setEditingSeg(null);
                  setSegForm({ code: '', name: '', departmentId: departments[0]?.id || '', selectedJobTitles: [], memberCount: 10, identifiedHazards: '', description: '' });
                  setIsSegModalOpen(true);
                }}
                className="flex items-center gap-1.5 bg-teal-600 hover:bg-teal-700 text-white px-3.5 py-2 rounded-xl text-xs font-bold transition shadow-sm"
              >
                <Plus className="w-4 h-4" />
                تعریف گروه مواجهه مشابه (SEG)
              </button>
              <button
                onClick={() => {
                  setEditingActivity(null);
                  const firstJob = jobs[0];
                  setActivityForm({
                    departmentId: firstJob?.departmentId || departments[0]?.id || '',
                    jobId: firstJob?.id || '',
                    name: '',
                    taskType: 'روتین',
                    segId: segs[0]?.id || '',
                    frequency: 'روزانه',
                    durationMinutes: 120,
                    description: ''
                  });
                  setIsActivityModalOpen(true);
                }}
                className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 px-3.5 py-2 rounded-xl text-xs font-black transition shadow-sm"
              >
                <Plus className="w-4 h-4" />
                تعریف وظیفه و تخصیص SEG
              </button>
            </div>
          </div>

          {/* Departments & Jobs Matrix */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            
            {/* Units List */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                  <Building2 className="w-4 h-4 text-indigo-600" />
                  واحدهای سازمانی مجتمع ({departments.length})
                </h3>
              </div>

              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {departments.map(dept => {
                  const deptJobs = jobs.filter(j => j.departmentId === dept.id);
                  return (
                    <div key={dept.id} className="p-4 rounded-xl border border-slate-200 hover:border-indigo-300 transition bg-slate-50/50 space-y-2">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          <span className="font-bold text-sm text-slate-900">{dept.name}</span>
                          <span className="text-[10px] bg-slate-200 text-slate-700 px-1.5 py-0.5 rounded font-mono font-bold">
                            {dept.code}
                          </span>
                        </div>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingDept(dept);
                              setDeptForm({
                                name: dept.name,
                                code: dept.code,
                                supervisor: dept.supervisor,
                                location: dept.location,
                                employeeCount: dept.employeeCount,
                                description: dept.description || ''
                              });
                              setIsDeptModalOpen(true);
                            }}
                            className="p-1 text-slate-400 hover:text-indigo-600"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={async () => {
                              if (window.confirm(`آیا از حذف واحد "${dept.name}" اطمینان دارید؟`)) {
                                try {
                                  await deleteDepartment(dept.id);
                                  setDepartments(prev => prev.filter(d => d.id !== dept.id));
                                  showMessage('واحد با موفقیت حذف شد.', 'success');
                                } catch (e: any) {
                                  showMessage(e.message, 'error');
                                }
                              }
                            }}
                            className="p-1 text-slate-400 hover:text-rose-600"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-slate-500">{dept.description}</p>

                      <div className="flex flex-wrap items-center gap-3 pt-2 text-[11px] text-slate-600 border-t border-slate-200/60">
                        <span>سرپرست: <strong>{dept.supervisor}</strong></span>
                        <span>مکان: <strong>{dept.location}</strong></span>
                        <span>پرسنل: <strong>{dept.employeeCount} نفر</strong></span>
                        <span className="text-indigo-600 font-bold">{deptJobs.length} شغل تعریف‌شده</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Jobs List */}
            <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-bold text-sm text-slate-800 flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-indigo-600" />
                  مشاغل سازمانی ({jobs.length})
                </h3>
              </div>

              <div className="space-y-3 max-h-[460px] overflow-y-auto pr-1">
                {jobs.map(job => (
                  <div key={job.id} className="p-4 rounded-xl border border-slate-200 hover:border-indigo-300 transition bg-slate-50/50 space-y-2">
                    <div className="flex items-center justify-between">
                      <div>
                        <span className="font-bold text-sm text-slate-900">{job.title}</span>
                        <span className="text-[10px] bg-indigo-50 text-indigo-700 border border-indigo-200 px-1.5 py-0.5 rounded font-mono font-bold mr-2">
                          {job.code}
                        </span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          onClick={() => {
                            setEditingJob(job);
                            setJobForm({
                              departmentId: job.departmentId,
                              title: job.title,
                              code: job.code,
                              shiftType: job.shiftType,
                              workerCount: job.workerCount,
                              description: job.description || ''
                            });
                            setIsJobModalOpen(true);
                          }}
                          className="p-1 text-slate-400 hover:text-indigo-600"
                        >
                          <Edit className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={async () => {
                            if (window.confirm(`آیا از حذف شغل "${job.title}" اطمینان دارید؟`)) {
                              try {
                                await deleteJob(job.id);
                                setJobs(prev => prev.filter(j => j.id !== job.id));
                                showMessage('شغل با موفقیت حذف شد.', 'success');
                              } catch (e: any) {
                                showMessage(e.message, 'error');
                              }
                            }
                          }}
                          className="p-1 text-slate-400 hover:text-rose-600"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-xs text-slate-500">{job.description}</p>

                    <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] text-slate-600 border-t border-slate-200/60">
                      <div className="flex flex-wrap items-center gap-3">
                        <span>واحد: <strong className="text-indigo-700">{job.departmentName}</strong></span>
                        <span>شیفت: <strong>{job.shiftType}</strong></span>
                        <span>شاغلین: <strong>{job.workerCount} نفر</strong></span>
                      </div>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          onClick={() => {
                            setRiskAssessmentTargetType('job');
                            setRiskAssessmentTargetData(job);
                            setIsRiskAssessmentModalOpen(true);
                          }}
                          className="flex items-center gap-1 text-[11px] font-bold text-amber-800 hover:text-amber-950 bg-amber-100 hover:bg-amber-200 px-2.5 py-1 rounded-lg border border-amber-300 transition shadow-xs"
                          title="ارزیابی ریسک شغل و پیشنهاد هوشمند اقدام بر اساس نمره خطر کتاب"
                        >
                          <Sparkles className="w-3 h-3 text-amber-600" />
                          <span>نمره خطر و اقدام هوشمند</span>
                        </button>

                        <button
                          onClick={() => {
                            setReportTargetJobId(job.id);
                            setIsOfficialReportModalOpen(true);
                          }}
                          className="flex items-center gap-1 text-[11px] font-bold text-blue-700 hover:text-blue-900 bg-blue-50 hover:bg-blue-100 px-2.5 py-1 rounded-lg border border-blue-200 transition"
                          title="صدور کاربرگ رسمی COHRA برای این شغل"
                        >
                          <Printer className="w-3 h-3" />
                          <span>کاربرگ رسمی</span>
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

          </div>

          {/* Job Tasks & Per-Task SEG Assignment Section */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Layers className="w-4 h-4 text-amber-600" />
                  وظایف مشاغل و تخصیص گروه مواجهه مشابه (SEG) به هر وظیفه ({activities.length})
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  هر شغل می‌تواند چندین وظیفه مجزا (روتین، غیرروتین یا اضطراری) داشته باشد و برای هر وظیفه گروه مواجهه مشابه (SEG) اختصاصی جهت ارزیابی JHA تعیین شود.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={taskJobFilter}
                  onChange={(e) => setTaskJobFilter(e.target.value)}
                  className="bg-slate-50 border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800"
                >
                  <option value="all">همه مشاغل ({activities.length} وظیفه)</option>
                  {jobs.map(j => (
                    <option key={j.id} value={j.id}>
                      {j.title} ({activities.filter(a => a.jobId === j.id).length})
                    </option>
                  ))}
                </select>

                <button
                  onClick={() => {
                    setEditingActivity(null);
                    const targetJob = jobs.find(j => j.id === taskJobFilter) || jobs[0];
                    setActivityForm({
                      departmentId: targetJob?.departmentId || departments[0]?.id || '',
                      jobId: targetJob?.id || '',
                      name: '',
                      taskType: 'روتین',
                      segId: segs[0]?.id || '',
                      frequency: 'روزانه',
                      durationMinutes: 120,
                      description: ''
                    });
                    setIsActivityModalOpen(true);
                  }}
                  className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-400 text-slate-950 px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن وظیفه برای شغل</span>
                </button>

                {onNavigateToCalculator && (
                  <button
                    onClick={() => onNavigateToCalculator('jha-analysis')}
                    className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-1.5 rounded-xl text-xs font-bold transition cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    <span>ورود به فرم JHA</span>
                  </button>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {activities
                .filter(act => taskJobFilter === 'all' || act.jobId === taskJobFilter)
                .map(act => (
                  <div
                    key={act.id}
                    className="p-4 rounded-xl border border-slate-200 bg-slate-50/50 hover:border-amber-300 transition flex flex-col justify-between gap-2.5"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-amber-50 text-amber-800 border border-amber-200">
                          {act.taskType || 'روتین'}
                        </span>
                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => {
                              setEditingActivity(act);
                              setActivityForm({
                                departmentId: act.departmentId,
                                jobId: act.jobId,
                                name: act.name,
                                taskType: act.taskType || 'روتین',
                                segId: act.segId || '',
                                frequency: act.frequency || 'روزانه',
                                durationMinutes: act.durationMinutes || 120,
                                description: act.description || ''
                              });
                              setIsActivityModalOpen(true);
                            }}
                            className="p-1 text-slate-400 hover:text-indigo-600 cursor-pointer"
                            title="ویرایش وظیفه و گروه مواجهه (SEG)"
                          >
                            <Edit className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={async () => {
                              if (!window.confirm(`آیا از حذف وظیفه «${act.name}» اطمینان دارید؟`)) return;
                              try {
                                await deleteActivity(act.id);
                                setActivities(prev => prev.filter(a => a.id !== act.id));
                                showMessage('وظیفه شغلی حذف شد.', 'success');
                              } catch (err: any) {
                                showMessage(err.message, 'error');
                              }
                            }}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                            title="حذف وظیفه"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      <h4 className="font-bold text-xs text-slate-900 leading-snug">{act.name}</h4>
                      <div className="text-[11px] text-slate-500">
                        شغل: <strong className="text-slate-700">{act.jobTitle}</strong>
                      </div>
                      {act.description && (
                        <p className="text-[11px] text-slate-500 line-clamp-2">{act.description}</p>
                      )}
                    </div>

                    <div className="pt-2 border-t border-slate-200/80 space-y-1 text-[11px]">
                      <div className="flex items-center justify-between text-teal-800 bg-teal-50/70 px-2.5 py-1.5 rounded-lg border border-teal-200">
                        <span className="font-bold">SEG وظیفه:</span>
                        <span className="font-mono font-black truncate max-w-[170px]" title={act.segName}>
                          {act.segCode ? `${act.segCode}` : (act.segName || 'تخصیص نیافته')}
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-[10px] text-slate-500 pt-0.5">
                        <span>تناوب: {act.frequency}</span>
                        <span className="font-mono tabular-nums">{act.durationMinutes} دقیقه/شیفت</span>
                      </div>
                    </div>
                  </div>
                ))}
            </div>
          </div>

          {/* Similar Exposure Groups (SEGs) Section */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                  <Users className="w-4 h-4 text-teal-600" />
                  گروه‌های دارای مواجهه مشابه (Similar Exposure Groups - SEGs)
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  دسته‌بندی پرسنل و مشاغلی که به لحاظ شرایط محیطی، غلظت آلاینده‌ها و فعالیت‌ها پروفایل مواجهه یکسانی دارند.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {segs.map(seg => (
                <div key={seg.id} className="p-4 rounded-xl border border-teal-200 bg-teal-50/20 hover:bg-teal-50/40 transition space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-black bg-teal-100 text-teal-800 px-2 py-0.5 rounded border border-teal-200">
                      {seg.code}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingSeg(seg);
                          setSegForm({
                            code: seg.code,
                            name: seg.name,
                            departmentId: seg.departmentId || departments[0]?.id || '',
                            selectedJobTitles: seg.jobTitles || [],
                            memberCount: seg.memberCount || 10,
                            identifiedHazards: (seg.identifiedHazards || []).join('\n'),
                            description: seg.description || ''
                          });
                          setIsSegModalOpen(true);
                        }}
                        className="text-slate-400 hover:text-teal-700 p-1 cursor-pointer"
                        title="ویرایش گروه مواجهه مشابه (SEG)"
                      >
                        <Edit className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          if (window.confirm(`آیا از حذف گروه مواجهه "${seg.name}" اطمینان دارید؟`)) {
                            try {
                              await deleteSeg(seg.id);
                              setSegs(prev => prev.filter(s => s.id !== seg.id));
                              showMessage('گروه مواجهه با موفقیت حذف شد.', 'success');
                            } catch (e: any) {
                              showMessage(e.message, 'error');
                            }
                          }
                        }}
                        className="text-slate-400 hover:text-rose-600 p-1 cursor-pointer"
                        title="حذف گروه مواجهه"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div>
                    <h4 className="font-bold text-xs text-slate-900">{seg.name}</h4>
                    <p className="text-[11px] text-slate-500 mt-1">{seg.description}</p>
                  </div>

                  <div className="space-y-1 pt-2 border-t border-teal-100 text-[11px]">
                    <div className="text-slate-600">
                      واحد: <strong>{seg.departmentName}</strong> ({seg.memberCount} نفر)
                    </div>
                    <div className="text-slate-600">
                      مشاغل عضو: <span className="text-teal-700 font-bold">{seg.jobTitles.join('، ')}</span>
                    </div>
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {seg.identifiedHazards.map((h, i) => (
                        <span key={i} className="text-[10px] bg-amber-50 text-amber-800 border border-amber-200 px-1.5 py-0.2 rounded font-medium">
                          {h}
                        </span>
                      ))}
                    </div>
                  </div>

                  <div className="pt-2 border-t border-teal-100 flex flex-col sm:flex-row gap-1.5">
                    <button
                      onClick={() => {
                        setRiskAssessmentTargetType('seg');
                        setRiskAssessmentTargetData(seg);
                        setIsRiskAssessmentModalOpen(true);
                      }}
                      className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 rounded-xl text-xs font-bold transition shadow-xs"
                      title="ارزیابی ریسک گروه مواجهه و پیشنهاد هوشمند اقدام بر اساس نمره خطر کتاب"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-amber-600" />
                      <span>نمره خطر و اقدام هوشمند</span>
                    </button>

                    <button
                      onClick={() => {
                        setReportTargetSegId(seg.id);
                        if (seg.jobIds && seg.jobIds.length > 0) {
                          setReportTargetJobId(seg.jobIds[0]);
                        }
                        setIsOfficialReportModalOpen(true);
                      }}
                      className="flex-1 flex items-center justify-center gap-1 py-1.5 bg-teal-700 hover:bg-teal-800 text-white rounded-xl text-xs font-bold transition shadow-xs"
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>کاربرگ رسمی COHRA</span>
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: HRA WORKFLOW CASES REGISTRY TABLE */}
      {/* ========================================================================= */}
      {activeTab === 'cases_table' && (
        <div className="bg-white rounded-2xl p-5 border border-slate-200 shadow-sm space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <h3 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <FileText className="w-4 h-4 text-indigo-600" />
                بانک پرونده‌های ارزیابی ریسک بر اساس فلوچارت ({cases.length})
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                ماتریس وضعیت تمام پرونده‌ها از گام نخست تا پایش دوره‌ای و ثبت اقدامات هوش مصنوعی
              </p>
            </div>

            <button
              onClick={() => setIsNewCaseModalOpen(true)}
              className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-xl text-xs font-bold transition shadow-sm"
            >
              <Plus className="w-4 h-4" />
              افتتاح پرونده جدید
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                <tr>
                  <th className="p-3">کد پرونده</th>
                  <th className="p-3">واحد و شغل</th>
                  <th className="p-3">گروه SEG و فعالیت</th>
                  <th className="p-3">عامل زیان‌آور و متد</th>
                  <th className="p-3">سطح ریسک</th>
                  <th className="p-3">گام کنونی در فلوچارت</th>
                  <th className="p-3">وضعیت پرونده</th>
                  <th className="p-3 text-center">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {cases.map(c => (
                  <tr key={c.id} className="hover:bg-slate-50/70 transition">
                    <td className="p-3 font-mono font-bold text-slate-900">{c.caseNumber}</td>
                    <td className="p-3">
                      <div className="font-bold text-slate-800">{c.organization.jobTitle}</div>
                      <div className="text-[11px] text-slate-500">{c.organization.departmentName}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-medium text-slate-700">{c.activitiesAndSeg.segName}</div>
                      <div className="text-[10px] text-slate-400">{c.activitiesAndSeg.activityName}</div>
                    </td>
                    <td className="p-3">
                      <div className="font-bold text-amber-900">{c.identifiedHazards.hazardName}</div>
                      <div className="text-[10px] text-slate-500">{c.selectedMethod.methodName}</div>
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded font-bold text-[11px] ${
                        c.riskCalculation.riskLevel === 'بسیار بالا' || c.riskCalculation.riskLevel === 'بالا'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-emerald-100 text-emerald-800'
                      }`}>
                        {c.riskCalculation.riskLevel}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className="bg-indigo-50 text-indigo-700 border border-indigo-200 px-2 py-0.5 rounded text-[11px] font-bold">
                        {getStepLabel(c.currentStep)}
                      </span>
                    </td>
                    <td className="p-3">
                      <span className={`px-2 py-0.5 rounded font-bold text-[10px] ${
                        c.status === 'closed_monitored' ? 'bg-emerald-100 text-emerald-800' :
                        c.status === 'need_controls' ? 'bg-rose-100 text-rose-800' : 'bg-amber-100 text-amber-800'
                      }`}>
                        {c.status === 'closed_monitored' ? 'بسته در پایش دوره‌ای' :
                         c.status === 'need_controls' ? 'نیازمند اقدام هوش مصنوعی' : 'در دست ارزیابی'}
                      </span>
                    </td>
                    <td className="p-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => {
                            setReportTargetJobId(c.organization.jobId);
                            setReportTargetSegId(c.activitiesAndSeg.segId);
                            setIsOfficialReportModalOpen(true);
                          }}
                          className="bg-blue-50 hover:bg-blue-100 text-blue-700 p-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1"
                          title="صدور و چاپ کاربرگ رسمی COHRA (FPC-PR-03-10)"
                        >
                          <Printer className="w-3.5 h-3.5" />
                          کاربرگ
                        </button>
                        <button
                          onClick={() => {
                            setSelectedCaseId(c.id);
                            setIsCaseDetailsOpen(true);
                            setActiveTab('flowchart');
                          }}
                          className="bg-indigo-50 hover:bg-indigo-100 text-indigo-700 p-1.5 rounded-lg text-xs font-bold transition flex items-center gap-1"
                          title="مشاهده و هدایت در فلوچارت"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          هدایت
                        </button>
                        <button
                          onClick={() => handleDeleteCase(c.id)}
                          className="text-slate-400 hover:text-rose-600 p-1.5"
                          title="حذف پرونده"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: CREATE NEW FLOWCHART CASE */}
      {/* ========================================================================= */}
      {isNewCaseModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2 text-indigo-900">
                <Plus className="w-5 h-5 text-indigo-600" />
                <h3 className="font-black text-sm">افتتاح پرونده جدید ارزیابی فلوچارت HRA</h3>
              </div>
              <button onClick={() => setIsNewCaseModalOpen(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                const dept = departments.find((d) => d.name.trim() === newCaseForm.deptName.trim());
                const job = jobs.find((j) => j.title.trim() === newCaseForm.jobTitle.trim());
                const matchedAgent = harmfulAgents.find((a) => a.name.trim() === newCaseForm.hazardName.trim());
                const category = newCaseForm.category;

                handleCreateNewCase({
                  title:
                    newCaseForm.title.trim() ||
                    `ارزیابی ریسک ${newCaseForm.jobTitle || 'شغلی'} در ${newCaseForm.deptName || 'واحد'}`,
                  organization: {
                    orgId: 'ORG-BIPC',
                    orgName: organization?.name || 'مجتمع پتروشیمی بندرامام',
                    departmentId: dept?.id || '',
                    departmentName: newCaseForm.deptName.trim() || dept?.name || '',
                    jobId: job?.id || '',
                    jobTitle: newCaseForm.jobTitle.trim() || job?.title || '',
                    shiftType: job?.shiftType
                  },
                  activitiesAndSeg: {
                    activityName: 'فعالیت‌های معمول بهره‌برداری',
                    segCode: 'SEG-NEW',
                    segName: `گروه مواجهه ${newCaseForm.jobTitle.trim() || job?.title || 'واحد'}`,
                    similarExposedWorkers: job?.workerCount || 5,
                    routineness: 'روتین'
                  },
                  identifiedHazards: {
                    category,
                    hazardName: newCaseForm.hazardName.trim(),
                    hazardSources: matchedAgent?.defaultCauses?.[0] || 'فرآیند عملیاتی',
                    exposureRoute:
                      matchedAgent?.exposureRoute ||
                      (category === 'chemical' ? 'تنفسی' : category === 'physical' ? 'صوتی' : 'ارگونومیک')
                  },
                  selectedMethod: {
                    methodId: 'ch1_singapore',
                    methodName: 'روش ارزیابی تخصصی بر اساس کتاب دکتر جهانگیری',
                    referenceChapter: matchedAgent?.referenceChapter || 1,
                    chapterTitle: `فصل ${matchedAgent?.referenceChapter || 1} کتاب دکتر جهانگیری`,
                    evaluationStandard: 'کتاب مرجع دکتر جهانگیری'
                  },
                  currentStep: 'step1_org_definition',
                  status: 'active'
                });
              }}
              className="space-y-4 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">عنوان پرونده (انتخاب از الگو یا تایپ):</label>
                <ComboSelectInput
                  required
                  value={newCaseForm.title}
                  options={flowchartSuggestionPools.caseTitleOptions}
                  currentCategory={toFiveCategory(newCaseForm.category)}
                  placeholder="انتخاب عنوان آماده یا تایپ عنوان پرونده (مثال: ارزیابی مواجهه با گاز کلر)..."
                  inputClassName="bg-slate-50 text-slate-800"
                  onChange={(val) => setNewCaseForm((prev) => ({ ...prev, title: val }))}
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">واحد سازمانی (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={newCaseForm.deptName}
                    options={flowchartSuggestionPools.deptOptions}
                    placeholder="انتخاب واحد یا تایپ نام واحد..."
                    inputClassName="bg-slate-50 text-slate-800 font-bold"
                    onChange={(val) => setNewCaseForm((prev) => ({ ...prev, deptName: val }))}
                  />
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">شغل مربوطه (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={newCaseForm.jobTitle}
                    options={jobs.map((j) => ({ value: j.title, hint: j.departmentName }))}
                    placeholder="انتخاب شغل یا تایپ عنوان شغلی..."
                    inputClassName="bg-slate-50 text-slate-800 font-bold"
                    onChange={(val) => setNewCaseForm((prev) => ({ ...prev, jobTitle: val }))}
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">حیطه خطر:</label>
                  <select
                    value={newCaseForm.category}
                    onChange={(e) => setNewCaseForm((prev) => ({ ...prev, category: e.target.value as HazardCategory }))}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-800 font-bold"
                  >
                    <option value="chemical">شیمیایی</option>
                    <option value="physical">فیزیکی (صدا، گرما...)</option>
                    <option value="ergonomic">ارگونومی</option>
                    <option value="biological">بیولوژیک</option>
                    <option value="psychosocial">روانی-اجتماعی</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">عامل زیان‌آور اولیه (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={newCaseForm.hazardName}
                    options={flowchartSuggestionPools.hazardNameOptions}
                    currentCategory={toFiveCategory(newCaseForm.category)}
                    placeholder="انتخاب از بانک ۵ دسته یا تایپ عامل..."
                    inputClassName="bg-slate-50 text-slate-800"
                    onChange={(val) => setNewCaseForm((prev) => ({ ...prev, hazardName: val }))}
                    onSelectOption={(opt) => {
                      if (opt.category) {
                        setNewCaseForm((prev) => ({ ...prev, hazardName: opt.value, category: opt.category! }));
                      }
                    }}
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsNewCaseModalOpen(false)}
                  className="bg-slate-100 text-slate-600 px-4 py-2 rounded-xl font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl font-bold shadow-md cursor-pointer"
                >
                  ایجاد پرونده و شروع فلوچارت
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT DEPARTMENT */}
      {/* ========================================================================= */}
      {isDeptModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-black text-sm text-slate-900">
                {editingDept ? 'ویرایش واحد سازمانی' : 'تعریف واحد سازمانی جدید'}
              </h3>
              <button onClick={() => setIsDeptModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  if (editingDept) {
                    const res = await updateDepartment(editingDept.id, deptForm);
                    setDepartments(prev => prev.map(d => d.id === res.id ? res : d));
                    showMessage('واحد با موفقیت ویرایش شد.', 'success');
                  } else {
                    const res = await createDepartment(deptForm);
                    setDepartments(prev => [res, ...prev]);
                    showMessage('واحد جدید با موفقیت اضافه شد.', 'success');
                  }
                  setIsDeptModalOpen(false);
                } catch (err: any) {
                  showMessage(err.message, 'error');
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">نام واحد عملیاتی (انتخاب یا تایپ):</label>
                <ComboSelectInput
                  required
                  value={deptForm.name}
                  onChange={val => setDeptForm({ ...deptForm, name: val })}
                  options={PETRO_UNIT_PRESETS}
                  placeholder="مثال: واحد الفین (Olefin Plant)"
                  inputClassName="bg-slate-50 text-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">کد واحد (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={deptForm.code}
                    onChange={val => setDeptForm({ ...deptForm, code: val })}
                    options={DEPT_CODE_PRESETS}
                    placeholder="OLF-100"
                    dir="ltr"
                    inputClassName="bg-slate-50 text-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">تعداد شاغلین:</label>
                  <input
                    type="number"
                    value={deptForm.employeeCount}
                    onChange={e => setDeptForm({ ...deptForm, employeeCount: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-800"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">سرپرست واحد (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    value={deptForm.supervisor}
                    onChange={val => setDeptForm({ ...deptForm, supervisor: val })}
                    options={ASSESSOR_PRESETS}
                    placeholder="مهندس رضایی / سرپرست واحد"
                    inputClassName="bg-slate-50 text-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">مکان / سایت (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    value={deptForm.location}
                    onChange={val => setDeptForm({ ...deptForm, location: val })}
                    options={LOCATION_PRESETS}
                    placeholder="سایت ۳ - فرآورش"
                    inputClassName="bg-slate-50 text-slate-800"
                  />
                </div>
              </div>

              <MultiPresetTextarea
                label="توضیحات فرآیند (انتخاب یا تایپ):"
                value={deptForm.description}
                onChange={val => setDeptForm({ ...deptForm, description: val })}
                options={COMPANY_DESCRIPTION_PRESETS}
                hideCategoryFilter
                rows={2}
                placeholder="شرح فرآیندهای شیمیایی و تجهیزات اصلی..."
                textareaClassName="bg-slate-50 text-xs"
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsDeptModalOpen(false)}
                  className="bg-slate-100 text-slate-600 px-4 py-2 rounded-xl font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl font-bold shadow-md"
                >
                  {editingDept ? 'ذخیره تغییرات' : 'ایجاد واحد'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT JOB POSITION */}
      {/* ========================================================================= */}
      {isJobModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-black text-sm text-slate-900">
                {editingJob ? 'ویرایش عنوان شغل' : 'تعریف شغل جدید در چارت'}
              </h3>
              <button onClick={() => setIsJobModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const dept = departments.find(d => d.id === jobForm.departmentId);
                const payload = {
                  ...jobForm,
                  departmentName: dept?.name || ''
                };
                try {
                  if (editingJob) {
                    const res = await updateJob(editingJob.id, payload);
                    setJobs(prev => prev.map(j => j.id === res.id ? res : j));
                    showMessage('شغل با موفقیت ویرایش شد.', 'success');
                  } else {
                    const res = await createJob(payload);
                    setJobs(prev => [res, ...prev]);
                    showMessage('شغل جدید با موفقیت اضافه شد.', 'success');
                  }
                  setIsJobModalOpen(false);
                } catch (err: any) {
                  showMessage(err.message, 'error');
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">واحد سازمانی مربوطه:</label>
                <select
                  required
                  value={jobForm.departmentId}
                  onChange={e => setJobForm({ ...jobForm, departmentId: e.target.value })}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-800 font-bold"
                >
                  <option value="">-- انتخاب واحد --</option>
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">عنوان شغلی (انتخاب یا تایپ):</label>
                <ComboSelectInput
                  required
                  value={jobForm.title}
                  onChange={val => setJobForm({ ...jobForm, title: val })}
                  options={PETRO_JOB_TITLE_PRESETS}
                  placeholder="مثال: اپراتور سایت کوره الفین"
                  inputClassName="bg-slate-50 text-slate-800"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">کد شغل (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={jobForm.code}
                    onChange={val => setJobForm({ ...jobForm, code: val })}
                    options={JOB_CODE_PRESETS}
                    placeholder="OP-OLF-01"
                    dir="ltr"
                    inputClassName="bg-slate-50 text-slate-800 font-mono"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">تعداد شاغلین:</label>
                  <input
                    type="number"
                    value={jobForm.workerCount}
                    onChange={e => setJobForm({ ...jobForm, workerCount: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">نوع شیفت کاری (انتخاب یا تایپ):</label>
                <ComboSelectInput
                  value={jobForm.shiftType}
                  onChange={val => setJobForm({ ...jobForm, shiftType: val })}
                  options={SHIFT_TYPE_PRESETS}
                  placeholder="انتخاب از لیست یا تایپ الگوی شیفت..."
                  inputClassName="bg-slate-50 text-slate-800"
                />
              </div>

              <MultiPresetTextarea
                label="شرح شغل و وظایف (انتخاب یا تایپ):"
                value={jobForm.description}
                onChange={val => setJobForm({ ...jobForm, description: val })}
                options={TASK_NAME_PRESETS}
                hideCategoryFilter
                rows={2}
                placeholder="شرح وظایف اصلی و شرایط محیط کار..."
                textareaClassName="bg-slate-50 text-xs"
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsJobModalOpen(false)}
                  className="bg-slate-100 text-slate-600 px-4 py-2 rounded-xl font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="bg-indigo-600 hover:bg-indigo-700 text-white px-5 py-2 rounded-xl font-bold shadow-md"
                >
                  {editingJob ? 'ذخیره تغییرات' : 'ثبت شغل'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT SEG */}
      {/* ========================================================================= */}
      {isSegModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-xl w-full p-6 shadow-2xl space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-black text-sm text-slate-900">
                {editingSeg ? 'ویرایش گروه دارای مواجهه مشابه (SEG)' : 'تعریف گروه دارای مواجهه مشابه (SEG)'}
              </h3>
              <button
                type="button"
                onClick={() => {
                  setIsSegModalOpen(false);
                  setEditingSeg(null);
                }}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const dept = departments.find(d => d.id === segForm.departmentId);
                const hazardsList = segForm.identifiedHazards
                  .split(/[\n،,]+/)
                  .map(h => h.trim())
                  .filter(Boolean);
                const matchedJobs = jobs.filter(j => segForm.selectedJobTitles.includes(j.title));
                const payload = {
                  code: segForm.code.trim() || `SEG-${Date.now().toString().slice(-3)}`,
                  name: segForm.name.trim(),
                  departmentId: segForm.departmentId,
                  departmentName: dept?.name || '',
                  jobIds: matchedJobs.map(j => j.id),
                  jobTitles: segForm.selectedJobTitles.length > 0 ? segForm.selectedJobTitles : ['شاغلین واحد'],
                  memberCount: Number(segForm.memberCount) || 10,
                  identifiedHazards: hazardsList.length > 0 ? hazardsList : ['مواجهه شیمیایی و فیزیکی'],
                  description: segForm.description.trim()
                };
                try {
                  if (editingSeg) {
                    const updated = await updateSeg(editingSeg.id, payload);
                    setSegs(prev => prev.map(s => (s.id === updated.id ? updated : s)));
                    showMessage('گروه مواجهه مشابه (SEG) با موفقیت ویرایش گردید.', 'success');
                  } else {
                    const res = await createSeg(payload);
                    setSegs(prev => [res, ...prev]);
                    showMessage('گروه مواجهه مشابه (SEG) با موفقیت ثبت گردید.', 'success');
                  }
                  setIsSegModalOpen(false);
                  setEditingSeg(null);
                } catch (err: any) {
                  showMessage(err.message, 'error');
                }
              }}
              className="space-y-3.5 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">
                  نام گروه مواجهه مشابه (انتخاب از لیست یا تایپ):
                </label>
                <ComboSelectInput
                  required
                  value={segForm.name}
                  onChange={(val) => setSegForm({ ...segForm, name: val })}
                  options={segSuggestionPools.names}
                  placeholder="انتخاب از لیست آماده یا تایپ نام گروه (مثال: اپراتورهای سایت تفکیک الفین)"
                  inputClassName="bg-slate-50 font-bold text-slate-800"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">کد SEG (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    required
                    value={segForm.code}
                    onChange={(val) => setSegForm({ ...segForm, code: val })}
                    options={segSuggestionPools.codes}
                    placeholder="SEG-OLF-01"
                    dir="ltr"
                    inputClassName="bg-slate-50 font-mono text-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-700 mb-1">واحد مربوطه:</label>
                  <select
                    required
                    value={segForm.departmentId}
                    onChange={e => setSegForm({ ...segForm, departmentId: e.target.value })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-800 font-bold"
                  >
                    {departments.map(d => (
                      <option key={d.id} value={d.id}>{d.name}</option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Selectable list from 5-category harmful agents bank OR free typing */}
              <MultiPresetTextarea
                label="عوامل زیان‌آور مواجهه (انتخاب چندگانه از بانک ۵ دسته یا تایپ هر عامل در یک سطر):"
                value={segForm.identifiedHazards}
                onChange={(val) => setSegForm({ ...segForm, identifiedHazards: val })}
                options={segSuggestionPools.hazards}
                hideCategoryFilter
                rows={4}
                placeholder="از دکمه «انتخاب از لیست آماده» عوامل زیان‌آور را انتخاب کنید یا هر عامل را تایپ نمایید (با Enter یا «،» جدا کنید)..."
                textareaClassName="bg-slate-50"
              />

              {jobs.length > 0 && (
                <div>
                  <label className="block font-bold text-slate-700 mb-1">
                    مشاغل عضو این گروه مواجهه (اختیاری):
                  </label>
                  <div className="max-h-28 overflow-y-auto bg-slate-50 border border-slate-200 rounded-xl p-2 grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                    {jobs
                      .filter(j => !segForm.departmentId || j.departmentId === segForm.departmentId)
                      .map((j) => {
                        const checked = segForm.selectedJobTitles.includes(j.title);
                        return (
                          <label
                            key={j.id}
                            className={`flex items-center gap-2 px-2 py-1 rounded-lg cursor-pointer transition ${
                              checked ? 'bg-teal-50 text-teal-900 font-bold' : 'hover:bg-white text-slate-700'
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                setSegForm(prev => ({
                                  ...prev,
                                  selectedJobTitles: e.target.checked
                                    ? [...prev.selectedJobTitles, j.title]
                                    : prev.selectedJobTitles.filter(t => t !== j.title)
                                }));
                              }}
                              className="rounded border-slate-300 text-teal-600"
                            />
                            <span className="truncate text-[11px]">{j.title}</span>
                          </label>
                        );
                      })}
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">تعداد نفرات گروه:</label>
                  <input
                    type="number"
                    min={1}
                    value={segForm.memberCount}
                    onChange={e => setSegForm({ ...segForm, memberCount: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-800 font-mono"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block font-bold text-slate-700 mb-1">
                    توضیحات و همگنی مواجهه (انتخاب یا تایپ):
                  </label>
                  <ComboSelectInput
                    value={segForm.description}
                    onChange={(val) => setSegForm({ ...segForm, description: val })}
                    options={segSuggestionPools.descriptions}
                    placeholder="انتخاب توضیح همگنی مواجهه یا تایپ دستی..."
                    inputClassName="bg-slate-50 text-slate-800"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    setIsSegModalOpen(false);
                    setEditingSeg(null);
                  }}
                  className="bg-slate-100 text-slate-600 px-4 py-2 rounded-xl font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="bg-teal-600 hover:bg-teal-700 text-white px-5 py-2 rounded-xl font-bold shadow-md cursor-pointer"
                >
                  {editingSeg ? 'ذخیره تغییرات SEG' : 'ثبت گروه SEG'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: ADD / EDIT JOB TASK & ASSIGN PER-TASK SEG */}
      {/* ========================================================================= */}
      {isActivityModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <h3 className="font-black text-sm text-slate-900">
                {editingActivity ? 'ویرایش وظیفه شغلی و گروه مواجهه (SEG)' : 'تعریف وظیفه جدید برای شغل و تخصیص SEG'}
              </h3>
              <button onClick={() => setIsActivityModalOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={async (e) => {
                e.preventDefault();
                const selectedJob = jobs.find(j => j.id === activityForm.jobId);
                const selectedSeg = segs.find(s => s.id === activityForm.segId);
                const payload: Partial<JobActivityItem> = {
                  jobId: activityForm.jobId,
                  jobTitle: selectedJob?.title || '',
                  departmentId: selectedJob?.departmentId || activityForm.departmentId,
                  name: activityForm.name.trim(),
                  taskType: activityForm.taskType,
                  segId: selectedSeg?.id || '',
                  segCode: selectedSeg?.code || '',
                  segName: selectedSeg?.name || '',
                  frequency: activityForm.frequency,
                  durationMinutes: Number(activityForm.durationMinutes) || 120,
                  description: activityForm.description.trim()
                };

                try {
                  if (editingActivity) {
                    const updated = await updateActivity(editingActivity.id, payload);
                    setActivities(prev => prev.map(a => a.id === updated.id ? updated : a));
                    showMessage('وظیفه شغلی و گروه مواجهه اختصاصی آن ویرایش شد.', 'success');
                  } else {
                    const created = await createActivity(payload);
                    setActivities(prev => [created, ...prev]);
                    showMessage('وظیفه جدید با گروه مواجهه اختصاصی ثبت شد.', 'success');
                  }
                  setIsActivityModalOpen(false);
                } catch (err: any) {
                  showMessage(err.message || 'خطا در ذخیره‌سازی وظیفه شغلی', 'error');
                }
              }}
              className="space-y-3 text-xs"
            >
              <div>
                <label className="block font-bold text-slate-700 mb-1">شغل مربوطه *:</label>
                <select
                  required
                  value={activityForm.jobId}
                  onChange={(e) => {
                    const j = jobs.find(job => job.id === e.target.value);
                    setActivityForm({
                      ...activityForm,
                      jobId: e.target.value,
                      departmentId: j?.departmentId || activityForm.departmentId
                    });
                  }}
                  className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold text-slate-800"
                >
                  <option value="">-- انتخاب شغل --</option>
                  {jobs.map(j => (
                    <option key={j.id} value={j.id}>{j.title} ({j.departmentName})</option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block font-bold text-slate-700 mb-1">عنوان وظیفه (انتخاب یا تایپ) *:</label>
                <ComboSelectInput
                  required
                  value={activityForm.name}
                  onChange={(val) => setActivityForm({ ...activityForm, name: val })}
                  options={TASK_NAME_PRESETS}
                  placeholder="مثال: سرکشی و بهره‌برداری از تجهیزات کوره و تفکیک"
                  inputClassName="bg-slate-50 font-bold text-slate-900"
                />
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block font-bold text-slate-700 mb-1">نوع وظیفه:</label>
                  <select
                    value={activityForm.taskType}
                    onChange={(e) => setActivityForm({ ...activityForm, taskType: e.target.value as any })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-bold text-slate-800"
                  >
                    <option value="روتین">روتین</option>
                    <option value="غیرروتین">غیرروتین</option>
                    <option value="اضطراری">اضطراری</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">تناوب اجرا:</label>
                  <select
                    value={activityForm.frequency}
                    onChange={(e) => setActivityForm({ ...activityForm, frequency: e.target.value as any })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 text-slate-800"
                  >
                    <option value="مداوم">مداوم</option>
                    <option value="روزانه">روزانه</option>
                    <option value="هفتگی">هفتگی</option>
                    <option value="دوره‌ای / تعمیراتی">دوره‌ای / تعمیراتی</option>
                  </select>
                </div>

                <div>
                  <label className="block font-bold text-slate-700 mb-1">مدت (دقیقه):</label>
                  <input
                    type="number"
                    value={activityForm.durationMinutes}
                    onChange={(e) => setActivityForm({ ...activityForm, durationMinutes: Number(e.target.value) })}
                    className="w-full bg-slate-50 border border-slate-300 rounded-xl p-2.5 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block font-bold text-teal-800 mb-1">
                  گروه مواجهه مشابه (SEG) اختصاصی این وظیفه:
                </label>
                <select
                  value={activityForm.segId}
                  onChange={(e) => setActivityForm({ ...activityForm, segId: e.target.value })}
                  className="w-full bg-teal-50/50 border border-teal-300 rounded-xl p-2.5 font-bold text-teal-950"
                >
                  <option value="">-- انتخاب گروه مواجهه مشابه (SEG) --</option>
                  {segs.map(s => (
                    <option key={s.id} value={s.id}>[{s.code}] {s.name} ({s.memberCount} نفر)</option>
                  ))}
                </select>
              </div>

              <MultiPresetTextarea
                label="شرح وظیفه و شرایط مواجهه (انتخاب یا تایپ):"
                value={activityForm.description}
                onChange={(val) => setActivityForm({ ...activityForm, description: val })}
                options={HAZARD_SOURCE_PRESETS}
                hideCategoryFilter
                rows={2}
                placeholder="شرح شرایط محیطی و نحوه مواجهه در حین انجام این وظیفه..."
                textareaClassName="bg-slate-50 text-xs"
              />

              <div className="flex justify-end gap-2 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsActivityModalOpen(false)}
                  className="bg-slate-100 text-slate-600 px-4 py-2 rounded-xl font-bold"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="bg-amber-500 hover:bg-amber-400 text-slate-950 px-5 py-2 rounded-xl font-black shadow-md cursor-pointer"
                >
                  {editingActivity ? 'ذخیره تغییرات وظیفه' : 'ثبت وظیفه و تخصیص SEG'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: OFFICIAL COHRA JOB & SEG WORKSHEET (FPC-PR-03-10) */}
      {/* ========================================================================= */}
      {isOfficialReportModalOpen && (
        <OfficialCohraJobReportModal
          isOpen={isOfficialReportModalOpen}
          onClose={() => setIsOfficialReportModalOpen(false)}
          initialJobId={reportTargetJobId}
          initialSegId={reportTargetSegId}
          initialCaseId={selectedCaseId || undefined}
          jobs={jobs}
          segs={segs}
          departments={departments}
          cases={cases}
          organization={organization}
        />
      )}

      {/* ========================================================================= */}
      {/* MODAL: JOB & SEG QUANTITATIVE RISK ASSESSMENT & SMART AI ACTION PROPOSAL */}
      {/* ========================================================================= */}
      {isRiskAssessmentModalOpen && riskAssessmentTargetData && (
        <JobRiskAssessmentModal
          isOpen={isRiskAssessmentModalOpen}
          onClose={() => {
            setIsRiskAssessmentModalOpen(false);
            setRiskAssessmentTargetData(null);
          }}
          targetType={riskAssessmentTargetType}
          targetData={riskAssessmentTargetData}
          activeCompany={activeCompany || organization}
          onSavedSuccess={() => {
            loadAllData();
            showMessage('اقدام اصلاحی هوشمند با موفقیت در پایگاه داده PostgreSQL ذخیره شد.', 'success');
          }}
        />
      )}

    </div>
  );
};
