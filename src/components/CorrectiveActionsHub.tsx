import React, { useState, useEffect, useMemo } from 'react';
import { 
  Wrench, 
  Sparkles, 
  BrainCircuit, 
  TrendingDown, 
  Layers, 
  DollarSign, 
  ShieldCheck, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Search, 
  Plus, 
  Printer, 
  Scale, 
  Activity, 
  FileCheck2, 
  BookOpen, 
  Trash2, 
  RefreshCw,
  Sliders,
  ChevronDown,
  Info,
  CheckSquare,
  Building2,
  FileSpreadsheet,
  ShieldAlert,
  History,
  Link2,
  Edit3,
  Check,
  XCircle
} from 'lucide-react';
import {
  ActionSuggestionCandidate,
  AgentGroupsResponse,
  AuditLogRecord,
  ControlHierarchyCode,
  ControlHierarchyType,
  ControlRuleRecord,
  ControlRuleViolation,
  CorrectiveActionItem,
  CorrectiveActionScopeType,
  CorrectiveActionStatusCode,
  HazardCategory,
  RiskMapResponse,
  RiskRowDetailResponse,
  TopPriorityMethod,
  TopPriorityRiskResponse
} from '../types';
import {
  AgentGroupsQueryFilters,
  CorrectiveActionApiError,
  fetchCorrectiveActions,
  createCorrectiveActionApi,
  updateCorrectiveActionApi,
  transitionCorrectiveActionApi,
  recordResidualRiskApi,
  deleteCorrectiveActionApi,
  fetchControlRulesApi,
  updateControlRuleApi,
  fetchRiskRowsForLinkingApi,
  fetchCorrectiveAuditLogsApi,
  fetchRiskMapApi,
  fetchTopPriorityRiskRowsApi,
  fetchAgentRiskGroupsApi,
  fetchRiskRowDetailApi,
  requestAiCorrectiveActionRecommendation
} from '../services/storageService';
import { getInMemoryAuthToken } from '../services/authService';
import { RiskMapGrid, type ActiveRiskMapFilter } from './corrective-actions/RiskMapGrid';
import { TopPriorityQueue } from './corrective-actions/TopPriorityQueue';
import {
  AgentGroupedRiskList,
  type JointActionTriggerPayload,
} from './corrective-actions/AgentGroupedRiskList';
import { RiskRowDetailView } from './corrective-actions/RiskRowDetailView';
import { SuggestionsAndMcdmPanel } from './corrective-actions/SuggestionsAndMcdmPanel';
import { LibraryAndDefaultsModal } from './corrective-actions/LibraryAndDefaultsModal';
import {
  BOOK_16_CHAPTERS_CORPUS
} from '../services/offlineAiHraEngine';
import {
  ComboSelectInput,
  MultiPresetTextarea,
  PETRO_UNIT_PRESETS,
  MEASURED_LEVEL_PRESETS,
  HAZARD_SOURCE_PRESETS,
  CAP_TITLE_PRESETS,
  CAP_DESCRIPTION_PRESETS,
  DEADLINE_PRESETS
} from './PresetInputControls';

const CONTROL_LEVEL_OPTIONS: ReadonlyArray<{
  code: ControlHierarchyCode;
  labelFa: ControlHierarchyType;
  dropdownLabel: string;
}> = [
  {
    code: 'eliminate',
    labelFa: 'حذف خطر (Elimination)',
    dropdownLabel: '۱. حذف خطر (Elimination - اثربخشی ۱۰۰٪)',
  },
  {
    code: 'substitute',
    labelFa: 'جایگزینی (Substitution)',
    dropdownLabel: '۲. جایگزینی (Substitution - اثربخشی ۹۰٪)',
  },
  {
    code: 'engineering',
    labelFa: 'کنترل‌های مهندسی و فنی (Engineering)',
    dropdownLabel: '۳. کنترل‌های مهندسی و فنی (Engineering - اثربخشی ۸۰٪)',
  },
  {
    code: 'administrative',
    labelFa: 'کنترل‌های مدیریتی و اجرایی (Administrative)',
    dropdownLabel: '۴. کنترل‌های مدیریتی و اجرایی (Administrative - اثربخشی ۵۰٪)',
  },
  {
    code: 'ppe',
    labelFa: 'تجهیزات حفاظت فردی (PPE)',
    dropdownLabel: '۵. تجهیزات حفاظت فردی (PPE - اثربخشی ۳۰٪)',
  },
  {
    code: 'monitoring',
    labelFa: 'پایش و اندازه‌گیری (Monitoring)',
    dropdownLabel: '۶. پایش و اندازه‌گیری (Monitoring)',
  },
];

const ROLE_OPTIONS: ReadonlyArray<{ code: string; labelFa: string }> = [
  { code: 'hse_manager', labelFa: 'رئیس امور HSE' },
  { code: 'hse_expert', labelFa: 'کارشناس HSE' },
  { code: 'occupational_hygienist', labelFa: 'ارزیاب بهداشت حرفه‌ای' },
  { code: 'unit_manager', labelFa: 'مدیر واحد' },
  { code: 'unit_supervisor', labelFa: 'سرپرست واحد' },
  { code: 'maintenance_engineering', labelFa: 'واحد تعمیرات و مهندسی نگهداری' },
  { code: 'process_engineering', labelFa: 'مهندسی فرآیند و پروژه‌ها' },
  { code: 'occupational_physician', labelFa: 'طب کار' },
];

const STATUS_LABELS_FA: Record<CorrectiveActionStatusCode, string> = {
  proposed: 'پیشنهادی',
  approved: 'تأییدشده',
  in_progress: 'در حال اجرا',
  done: 'انجام‌شده',
  rejected: 'تأییدنشده',
};

function computeResidualPreview(er: number, hr: number): {
  score: number;
  alarpWarning: boolean;
  levelLabelFa: string;
} {
  const safeEr = Math.min(5, Math.max(1, Math.round(er || 1)));
  const safeHr = Math.min(5, Math.max(1, Math.round(hr || 1)));
  const score = Math.min(5, Math.max(1, Math.ceil(Math.sqrt(safeEr * safeHr))));
  const levelLabelFa =
    score >= 4 ? 'خیلی بالا' : score === 3 ? 'متوسط' : score === 2 ? 'پایین' : 'ناچیز';
  return { score, alarpWarning: score > 2, levelLabelFa };
}

type LinkingRiskRow = {
  factorResultId: number;
  jobId: string;
  jobTitle: string;
  unitId: string;
  unitName: string;
  complexId: string;
  complexName: string;
  category: string;
  factorName: string;
  initialEr: number | null;
  initialHr: number | null;
  initialScore: number | null;
  initialLevelRank: number;
  initialLevelFa: string;
  measuredValue: number | null;
  oel: number | null;
  unitOfMeasure: string | null;
};

export const CorrectiveActionsHub: React.FC = () => {
  const [actions, setActions] = useState<CorrectiveActionItem[]>([]);
  const [selectedChapter, setSelectedChapter] = useState<number | 'all'>('all');
  const [selectedControlLevel, setSelectedControlLevel] = useState<ControlHierarchyType | 'all'>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');
  const [isLoading, setIsLoading] = useState(false);

  // Inline feedback / rule violation banners
  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error' | 'warning';
    message: string;
    violations?: ControlRuleViolation[];
  } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [busyActionId, setBusyActionId] = useState<string | null>(null);

  // Modals
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingActionId, setEditingActionId] = useState<string | null>(null);
  const [isAiModalOpen, setIsAiModalOpen] = useState(false);
  const [isStandardsModalOpen, setIsStandardsModalOpen] = useState(false);
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isLibraryModalOpen, setIsLibraryModalOpen] = useState(false);
  const [isAiGenerating, setIsAiGenerating] = useState(false);
  const [aiGeneratedResult, setAiGeneratedResult] = useState<CorrectiveActionItem | null>(null);

  // Linking Data (Scope & Risk Rows)
  const [riskRowsForLinking, setRiskRowsForLinking] = useState<LinkingRiskRow[]>([]);
  const [complexes, setComplexes] = useState<Array<{ id: string; name: string }>>([]);
  const [units, setUnits] = useState<Array<{ id: string; complexId: string; name: string }>>([]);
  const [jobs, setJobs] = useState<Array<{ id: string; unitId: string; complexId: string; title: string }>>([]);
  const [riskRowSearch, setRiskRowSearch] = useState('');
  const [selectedFactorResultIds, setSelectedFactorResultIds] = useState<number[]>([]);

  // Phase B State: Risk Map, Top 10 Priorities, Agent Groups, Risk Row Detail, Joint Action
  const [riskMap, setRiskMap] = useState<RiskMapResponse | null>(null);
  const [isLoadingRiskMap, setIsLoadingRiskMap] = useState(false);
  const [topPriorities, setTopPriorities] = useState<TopPriorityRiskResponse | null>(null);
  const [topPriorityMethod, setTopPriorityMethod] = useState<TopPriorityMethod>('simple');
  const [isLoadingTopPriorities, setIsLoadingTopPriorities] = useState(false);
  const [agentFilters, setAgentFilters] = useState<AgentGroupsQueryFilters>({
    riskLevel: 'all',
    category: 'all',
    page: 1,
    pageSize: 15,
  });
  const [activeMapFilter, setActiveMapFilter] = useState<ActiveRiskMapFilter | null>(null);
  const [agentGroups, setAgentGroups] = useState<AgentGroupsResponse | null>(null);
  const [isLoadingAgentGroups, setIsLoadingAgentGroups] = useState(false);
  const [agentGroupsRefreshKey, setAgentGroupsRefreshKey] = useState(0);
  const [selectedRiskRowId, setSelectedRiskRowId] = useState<number | null>(null);
  const [selectedRiskRowDetail, setSelectedRiskRowDetail] = useState<RiskRowDetailResponse | null>(null);
  const [isLoadingDetail, setIsLoadingDetail] = useState(false);
  const [jointActionConfig, setJointActionConfig] = useState<
    (JointActionTriggerPayload & { selectionMode: 'all_filtered' | 'manual' }) | null
  >(null);
  const [jointAiTarget, setJointAiTarget] = useState<JointActionTriggerPayload | null>(null);
  const [jointAiTab, setJointAiTab] = useState<'suggestions' | 'ranking'>('suggestions');
  const agentGroupsSectionRef = React.useRef<HTMLDivElement | null>(null);

  // Rules & Audit Log State
  const [controlRules, setControlRules] = useState<ControlRuleRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogRecord[]>([]);
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null);
  const [editingRuleDraft, setEditingRuleDraft] = useState<{ title: string; messageFa: string }>({
    title: '',
    messageFa: '',
  });

  // Residual Risk Inline Drafts per Action Card
  const [residualDrafts, setResidualDrafts] = useState<
    Record<string, { er: number; hr: number; source: 'expert' | 'measurement'; notes: string; factorResultId?: number | null }>
  >({});

  // AI Recommendation Input State
  const [aiInput, setAiInput] = useState({
    hazardCategory: 'chemical' as HazardCategory,
    chapterNumber: 5,
    unit: 'واحد بازیافت و تفکیک آروماتیک',
    jobTitle: 'تکنسین نمونه‌برداری و پایش فرآیند',
    hazardSource: 'تماس تنفسی و پوستی با بخارات بنزن و اتیل‌بنزن در هنگام نمونه‌گیری باز',
    measuredLevel: '120 ug/m³ (فراتر از حد مجاز TLV-TWA)',
    currentControls: 'استفاده مقطعی از ماسک نیم‌صورت فیلتردار (بدون کنترل مهندسی در منبع)'
  });

  // Manual Add/Edit Form State
  const [newAction, setNewAction] = useState<Partial<CorrectiveActionItem>>({
    chapterNumber: 1,
    chapterTitle: 'فصل ۱: روش نیمه کمی سنگاپور (MOM)',
    hazardCategory: 'chemical',
    hazardSource: '',
    controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)',
    controlLevelCode: 'engineering',
    scopeType: 'job',
    scopeId: '',
    title: '',
    description: '',
    responsibleRole: 'hse_expert',
    responsibleParty: 'کارشناس HSE',
    targetTimeline: '',
    estimatedCost: 'متوسط (سرمایه‌ای محدود)',
    riskReductionPercent: 85,
    alarpImpact: 'دستیابی به محدوده ALARP با کنترل پایدار',
    status: 'پیشنهادی',
    statusCode: 'proposed',
    referenceStandard: 'کتاب دکتر مهدی جهانگیری و دستورالعمل BIPC-PR-03-10',
    initialRiskScore: 'ریسک اولیه بالا (سطح ۴)',
    residualRiskScore: '',
    disproportionFactor: '2.5 : 1 (توجیه‌پذیر)',
    aiRationale: ''
  });

  // Load from PostgreSQL API
  const loadActions = async () => {
    setIsLoading(true);
    try {
      const data = await fetchCorrectiveActions();
      setActions(data);
    } catch (e) {
      console.error('Failed to load actions:', e);
    } finally {
      setIsLoading(false);
    }
  };

  const loadRiskMap = async () => {
    if (!getInMemoryAuthToken()) return;
    setIsLoadingRiskMap(true);
    try {
      const data = await fetchRiskMapApi();
      setRiskMap(data);
    } catch (e) {
      if (e instanceof CorrectiveActionApiError && e.status === 401) return;
      console.error('Failed to load risk map:', e);
      setFeedbackBanner({ type: 'error', message: 'خطا در دریافت نقشه ریسک از سرور' });
    } finally {
      setIsLoadingRiskMap(false);
    }
  };

  const loadTopPriorities = async (methodOverride?: TopPriorityMethod) => {
    if (!getInMemoryAuthToken()) return;
    setIsLoadingTopPriorities(true);
    try {
      const m = methodOverride ?? topPriorityMethod;
      const data = await fetchTopPriorityRiskRowsApi(10, m);
      setTopPriorities(data);
    } catch (e) {
      if (e instanceof CorrectiveActionApiError && e.status === 401) return;
      console.error('Failed to load top priorities:', e);
      setFeedbackBanner({ type: 'error', message: 'خطا در دریافت ۱۰ اولویت اول ریسک' });
    } finally {
      setIsLoadingTopPriorities(false);
    }
  };

  const refreshPhaseBViews = async (activeDetailId?: number | null) => {
    setAgentGroupsRefreshKey((k) => k + 1);
    await Promise.all([loadTopPriorities(topPriorityMethod), loadRiskMap()]);
    const targetDetailId = activeDetailId !== undefined ? activeDetailId : selectedRiskRowId;
    if (targetDetailId) {
      try {
        const refreshedDetail = await fetchRiskRowDetailApi(targetDetailId);
        setSelectedRiskRowDetail(refreshedDetail);
      } catch (e) {
        console.error('Failed to refresh risk row detail:', e);
      }
    }
  };

  const loadLinkingContext = async (search?: string) => {
    try {
      const data = await fetchRiskRowsForLinkingApi(search);
      setRiskRowsForLinking(data.riskRows);
      setComplexes(data.complexes);
      setUnits(data.units);
      setJobs(data.jobs);
    } catch (e) {
      console.error('Failed to load linking data:', e);
    }
  };

  const loadRules = async () => {
    try {
      const rules = await fetchControlRulesApi();
      setControlRules(rules);
    } catch (e) {
      console.error('Failed to load control rules:', e);
    }
  };

  const loadAuditLogs = async (entityId?: string) => {
    try {
      const logs = await fetchCorrectiveAuditLogsApi(entityId);
      setAuditLogs(logs);
    } catch (e) {
      console.error('Failed to load audit logs:', e);
    }
  };

  useEffect(() => {
    if (!getInMemoryAuthToken()) return;
    loadActions();
    loadRiskMap();
    loadTopPriorities();
  }, []);

  useEffect(() => {
    if (!getInMemoryAuthToken()) return;
    let cancelled = false;
    const run = async () => {
      setIsLoadingAgentGroups(true);
      try {
        const res = await fetchAgentRiskGroupsApi(agentFilters);
        if (!cancelled) {
          setAgentGroups(res);
        }
      } catch (e) {
        if (e instanceof CorrectiveActionApiError && e.status === 401) return;
        console.error('Failed to load agent groups:', e);
        if (!cancelled) {
          setFeedbackBanner({ type: 'error', message: 'خطا در دریافت گروه‌بندی عوامل زیان‌آور' });
        }
      } finally {
        if (!cancelled) {
          setIsLoadingAgentGroups(false);
        }
      }
    };
    run();
    return () => {
      cancelled = true;
    };
  }, [
    agentFilters.search,
    agentFilters.riskLevel,
    agentFilters.category,
    agentFilters.complexId,
    agentFilters.unitId,
    agentFilters.withoutActionOnly,
    agentFilters.page,
    agentFilters.pageSize,
    agentGroupsRefreshKey,
  ]);

  const openRiskRowDetail = async (factorResultId: number) => {
    setSelectedRiskRowId(factorResultId);
    setIsLoadingDetail(true);
    try {
      const detail = await fetchRiskRowDetailApi(factorResultId);
      setSelectedRiskRowDetail(detail);
    } catch (e) {
      console.error('Failed to load risk row detail:', e);
      setSelectedRiskRowDetail(null);
      setFeedbackBanner({
        type: 'error',
        message: 'خطا در دریافت جزئیات ردیف ریسک',
      });
    } finally {
      setIsLoadingDetail(false);
    }
  };

  const handleSelectRiskMapFilter = (nextFilter: ActiveRiskMapFilter) => {
    setActiveMapFilter(nextFilter);
    setAgentFilters((prev) => ({
      ...prev,
      complexId: nextFilter.complexId || undefined,
      unitId: nextFilter.unitId || undefined,
      category: nextFilter.category || 'all',
      riskLevel: nextFilter.riskLevel || prev.riskLevel || 'all',
      page: 1,
    }));
    agentGroupsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const handleClearMapFilter = () => {
    setActiveMapFilter(null);
    setAgentFilters({
      riskLevel: 'all',
      category: 'all',
      page: 1,
      pageSize: 15,
    });
  };

  const openCreateModal = () => {
    setEditingActionId(null);
    setJointActionConfig(null);
    setSelectedFactorResultIds([]);
    setRiskRowSearch('');
    setNewAction({
      chapterNumber: 1,
      chapterTitle: 'فصل ۱: روش نیمه کمی سنگاپور (MOM)',
      hazardCategory: 'chemical',
      hazardSource: '',
      controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)',
      controlLevelCode: 'engineering',
      scopeType: 'job',
      scopeId: '',
      title: '',
      description: '',
      responsibleRole: 'hse_expert',
      responsibleParty: 'کارشناس HSE',
      targetTimeline: '',
      estimatedCost: 'متوسط (سرمایه‌ای محدود)',
      riskReductionPercent: 85,
      alarpImpact: 'دستیابی به محدوده ALARP با کنترل پایدار',
      status: 'پیشنهادی',
      statusCode: 'proposed',
      referenceStandard: 'کتاب دکتر مهدی جهانگیری و دستورالعمل BIPC-PR-03-10',
      initialRiskScore: '',
      residualRiskScore: '',
      disproportionFactor: '',
      aiRationale: ''
    });
    loadLinkingContext();
    setIsAddModalOpen(true);
  };

  const buildSuggestionPrefill = (prefillSuggestion?: ActionSuggestionCandidate) => {
    if (!prefillSuggestion) return {};
    const matchedOpt = CONTROL_LEVEL_OPTIONS.find(
      (o) => o.code === prefillSuggestion.controlLevelCode
    );
    const chapterNum =
      prefillSuggestion.sourceType === 'book' &&
      prefillSuggestion.referenceStatus === 'verified' &&
      prefillSuggestion.chapterNumber
        ? prefillSuggestion.chapterNumber
        : 1;
    const chapterTitle =
      BOOK_16_CHAPTERS_CORPUS[chapterNum]?.title
        ? `فصل ${chapterNum}: ${BOOK_16_CHAPTERS_CORPUS[chapterNum].title}`
        : `فصل ${chapterNum}`;
    const refText =
      prefillSuggestion.sourceType === 'book' &&
      prefillSuggestion.referenceStatus === 'verified' &&
      prefillSuggestion.chunkId &&
      prefillSuggestion.chapterNumber
        ? `کتاب مرجع دکتر جهانگیری — فصل ${prefillSuggestion.chapterNumber}، قطعه #${prefillSuggestion.chunkId}`
        : prefillSuggestion.sourceType === 'rule'
        ? 'قاعده الزامی سلسله‌مراتب کنترل (PetroHRA)'
        : 'شناسنامه‌ی شغل و مواجهه (PetroHRA)';
    const reductionPct = Math.min(95, Math.max(15, Math.round(prefillSuggestion.erReduction * 22 + 20)));
    return {
      chapterNumber: chapterNum,
      chapterTitle,
      controlLevelCode: matchedOpt?.code || prefillSuggestion.controlLevelCode || 'engineering',
      controlLevel: matchedOpt?.labelFa || prefillSuggestion.controlLevelLabelFa,
      title: prefillSuggestion.title,
      description: prefillSuggestion.description,
      riskReductionPercent: reductionPct,
      referenceStandard: refText,
      aiRationale: prefillSuggestion.rationale,
    };
  };

  const openCreateModalForRiskRow = (
    detail: RiskRowDetailResponse,
    prefillSuggestion?: ActionSuggestionCandidate
  ) => {
    const rr = detail.riskRow;
    const prefill = buildSuggestionPrefill(prefillSuggestion);
    const chosenScopeType = prefillSuggestion?.suggestedScopeType || 'job';
    const chosenScopeId =
      chosenScopeType === 'complex'
        ? rr.complexId
        : chosenScopeType === 'unit'
        ? rr.unitId
        : rr.jobId;
    setEditingActionId(null);
    setJointActionConfig(null);
    setSelectedFactorResultIds([rr.factorResultId]);
    setRiskRowSearch(rr.factorName);
    setNewAction({
      chapterNumber: 1,
      chapterTitle: 'فصل ۱: روش نیمه کمی سنگاپور (MOM)',
      hazardCategory: rr.category as HazardCategory,
      hazardSource: `${rr.factorName} — ${rr.jobTitle} (${rr.unitName})`,
      controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)',
      controlLevelCode: 'engineering',
      scopeType: chosenScopeType,
      scopeId: chosenScopeId,
      title: '',
      description: '',
      responsibleRole: 'hse_expert',
      responsibleParty: 'کارشناس HSE',
      targetTimeline: '',
      estimatedCost: 'متوسط (سرمایه‌ای محدود)',
      riskReductionPercent: 85,
      alarpImpact: 'دستیابی به محدوده ALARP با کنترل پایدار',
      status: 'پیشنهادی',
      statusCode: 'proposed',
      referenceStandard: 'کتاب دکتر مهدی جهانگیری و دستورالعمل BIPC-PR-03-10',
      initialRiskScore: `R = ${rr.initialScore ?? rr.initialLevelRank} (${rr.initialLevelFa})`,
      residualRiskScore: '',
      disproportionFactor: '',
      aiRationale: '',
      ...prefill,
    });
    loadLinkingContext(rr.factorName);
    setIsAddModalOpen(true);
  };

  const handleTriggerJointAction = (
    payload: JointActionTriggerPayload,
    prefillSuggestion?: ActionSuggestionCandidate
  ) => {
    const prefill = buildSuggestionPrefill(prefillSuggestion);
    setEditingActionId(null);
    setJointActionConfig({
      ...payload,
      selectionMode: payload.manuallySelectedFactorIds.length > 0 ? 'manual' : 'all_filtered',
    });
    setSelectedFactorResultIds(payload.manuallySelectedFactorIds);
    setRiskRowSearch(payload.factorName);
    setNewAction({
      chapterNumber: 1,
      chapterTitle: 'فصل ۱: روش نیمه کمی سنگاپور (MOM)',
      hazardCategory: payload.category as HazardCategory,
      hazardSource: payload.factorName,
      controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)',
      controlLevelCode: 'engineering',
      scopeType: payload.suggestedScope.scopeType,
      scopeId: payload.suggestedScope.scopeId || '',
      title: `اقدام کنترلی مشترک برای عامل «${payload.factorName}»`,
      description: '',
      responsibleRole: 'hse_expert',
      responsibleParty: 'کارشناس HSE',
      targetTimeline: '',
      estimatedCost: 'متوسط (سرمایه‌ای محدود)',
      riskReductionPercent: 85,
      alarpImpact: 'دستیابی به محدوده ALARP برای کل ردیف‌های متصل',
      status: 'پیشنهادی',
      statusCode: 'proposed',
      referenceStandard: 'کتاب دکتر مهدی جهانگیری و دستورالعمل BIPC-PR-03-10',
      initialRiskScore: '',
      residualRiskScore: '',
      disproportionFactor: '',
      aiRationale: '',
      ...prefill,
    });
    loadLinkingContext(payload.factorName);
    setIsAddModalOpen(true);
  };

  const openEditModal = (action: CorrectiveActionItem) => {
    setEditingActionId(action.id);
    setJointActionConfig(null);
    setSelectedFactorResultIds(
      (action.links || [])
        .map((l) => l.factorResultId)
        .filter((id): id is number => typeof id === 'number' && id > 0)
    );
    setRiskRowSearch('');
    setNewAction({
      ...action,
      controlLevelCode: action.controlLevelCode || 'engineering',
      scopeType: action.scopeType || 'job',
      scopeId: action.scopeId || action.jobId || '',
      responsibleRole: action.responsibleRole || 'hse_expert',
    });
    loadLinkingContext();
    setIsAddModalOpen(true);
  };

  // Status Workflow Transition in PostgreSQL
  const handleStatusTransition = async (id: string, nextStatusCode: CorrectiveActionStatusCode) => {
    setBusyActionId(id);
    setFeedbackBanner(null);
    try {
      const updated = await transitionCorrectiveActionApi(id, nextStatusCode);
      setActions((prev) => prev.map((a) => (a.id === id ? updated : a)));
      setFeedbackBanner({
        type: 'success',
        message: `وضعیت اقدام ${id} به «${STATUS_LABELS_FA[nextStatusCode]}» تغییر یافت.`,
      });
      refreshPhaseBViews();
    } catch (e: unknown) {
      if (e instanceof CorrectiveActionApiError) {
        setFeedbackBanner({
          type: 'error',
          message: e.message,
          violations: e.violations,
        });
      } else {
        setFeedbackBanner({
          type: 'error',
          message: 'خطا در تغییر وضعیت اقدام اصلاحی',
        });
      }
    } finally {
      setBusyActionId(null);
    }
  };

  // Record Residual Risk (COHRA ER/HR)
  const handleRecordResidualRisk = async (
    action: CorrectiveActionItem,
    customPayload?: { factorResultId?: number | null; er: number; hr: number; source: 'expert' | 'measurement'; notes?: string }
  ) => {
    const draft = customPayload || residualDrafts[action.id] || {
      er: 2,
      hr: 2,
      source: 'expert' as const,
      notes: '',
      factorResultId: action.links?.[0]?.factorResultId ?? action.factorResultId ?? null,
    };
    setBusyActionId(action.id);
    setFeedbackBanner(null);
    try {
      const result = await recordResidualRiskApi(action.id, {
        factorResultId: draft.factorResultId ?? action.links?.[0]?.factorResultId ?? action.factorResultId ?? null,
        er: draft.er,
        hr: draft.hr,
        source: draft.source,
        notes: draft.notes,
      });
      if (result.action) {
        setActions((prev) => prev.map((a) => (a.id === action.id ? result.action! : a)));
      }
      setFeedbackBanner({
        type: result.alarpWarning ? 'warning' : 'success',
        message: result.alarpWarning
          ? `${result.alarpWarningMessage} (R = ${result.residualRisk.score})`
          : `ریسک باقی‌مانده با موفقیت ثبت شد (R = ${result.residualRisk.score}).`,
      });
      refreshPhaseBViews();
    } catch (e: unknown) {
      setFeedbackBanner({
        type: 'error',
        message: e instanceof Error ? e.message : 'خطا در ثبت ریسک باقی‌مانده',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  // Delete Action in PostgreSQL
  const handleDeleteAction = async (id: string) => {
    setBusyActionId(id);
    setFeedbackBanner(null);
    try {
      await deleteCorrectiveActionApi(id);
      setActions(prev => prev.filter(a => a.id !== id));
      setConfirmDeleteId(null);
      setFeedbackBanner({
        type: 'success',
        message: `اقدام اصلاحی ${id} حذف شد و در لاگ ممیزی ثبت گردید.`,
      });
      refreshPhaseBViews();
    } catch (e: unknown) {
      setFeedbackBanner({
        type: 'error',
        message: e instanceof Error ? e.message : 'خطا در حذف اقدام اصلاحی',
      });
    } finally {
      setBusyActionId(null);
    }
  };

  // Submit Manual Action (Create or Edit)
  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAction.title || !newAction.hazardSource) {
      setFeedbackBanner({
        type: 'error',
        message: 'لطفاً عنوان اقدام اصلاحی و منبع خطر را وارد نمایید.',
      });
      return;
    }

    setFeedbackBanner(null);
    try {
      const useAllFilteredJoint =
        !editingActionId &&
        jointActionConfig !== null &&
        jointActionConfig.selectionMode === 'all_filtered';

      const payload = {
        ...newAction,
        factorResultIds: useAllFilteredJoint ? [] : selectedFactorResultIds,
        scopeType: (newAction.scopeType || 'job') as CorrectiveActionScopeType,
        scopeId: newAction.scopeId || null,
        responsibleRole: newAction.responsibleRole || 'hse_expert',
        ...(useAllFilteredJoint
          ? {
              selectAllFilteredForAgent: {
                factorName: jointActionConfig.factorName,
                category: jointActionConfig.category,
                filters: jointActionConfig.activeFilters,
              },
            }
          : {}),
      };
      if (editingActionId) {
        const updated = await updateCorrectiveActionApi(editingActionId, payload);
        setActions(prev => prev.map(a => a.id === editingActionId ? updated : a));
        setFeedbackBanner({
          type: 'success',
          message: `اقدام اصلاحی ${editingActionId} با موفقیت بروزرسانی شد.`,
        });
      } else {
        const created = await createCorrectiveActionApi({
          ...payload,
          statusCode: 'proposed',
        });
        setActions(prev => [created, ...prev]);
        const linkedCount = created.links?.length || 0;
        setFeedbackBanner({
          type: 'success',
          message: `اقدام اصلاحی ${created.id} با وضعیت «پیشنهادی»${linkedCount > 0 ? ` و اتصال به ${linkedCount.toLocaleString('fa-IR')} ردیف ریسک` : ''} و مهلت خودکار ${created.dueDateAuto || '—'} ثبت شد.`,
        });
      }
      setIsAddModalOpen(false);
      setJointActionConfig(null);
      refreshPhaseBViews();
    } catch (err: unknown) {
      setFeedbackBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در ثبت اقدام اصلاحی',
      });
    }
  };

  // Run AI Recommendation Engine (Offline Model)
  const handleRunAiRecommendation = async () => {
    setIsAiGenerating(true);
    setAiGeneratedResult(null);
    try {
      const rec = await requestAiCorrectiveActionRecommendation({
        hazardCategory: aiInput.hazardCategory,
        chapterNumber: Number(aiInput.chapterNumber),
        hazardSource: aiInput.hazardSource,
        measuredLevel: aiInput.measuredLevel,
        unit: aiInput.unit,
        jobTitle: aiInput.jobTitle,
        currentControls: aiInput.currentControls
      });
      setAiGeneratedResult(rec);
    } catch (e) {
      console.error('Offline AI Recommendation failed:', e);
      setFeedbackBanner({
        type: 'error',
        message: 'خطا در اجرای الگوریتم هوش مصنوعی آفلاین',
      });
    } finally {
      setIsAiGenerating(false);
    }
  };

  // Save AI Generated Action to Local Server Hard Drive
  const handleSaveAiRecommendation = async () => {
    if (!aiGeneratedResult) return;
    try {
      const created = await createCorrectiveActionApi({
        ...aiGeneratedResult,
        statusCode: 'proposed',
        status: 'پیشنهادی',
        responsibleRole: 'hse_expert',
        scopeType: 'job',
      });
      setActions(prev => [created, ...prev]);
      setIsAiModalOpen(false);
      setAiGeneratedResult(null);
      setFeedbackBanner({
        type: 'success',
        message: `اقدام پیشنهادی ${created.id} با وضعیت «پیشنهادی» ذخیره شد.`,
      });
      refreshPhaseBViews();
    } catch (e: unknown) {
      setFeedbackBanner({
        type: 'error',
        message: e instanceof Error ? e.message : 'خطا در ذخیره اقدام هوشمند',
      });
    }
  };

  // Filtered Actions
  const filteredActions = useMemo(() => {
    return actions.filter(act => {
      const matchChapter = selectedChapter === 'all' || act.chapterNumber === selectedChapter;
      const matchControl = selectedControlLevel === 'all' || act.controlLevel === selectedControlLevel;
      const actStatusCode = act.statusCode || 'proposed';
      const matchStatus = selectedStatus === 'all' || actStatusCode === selectedStatus || act.status === selectedStatus;
      const matchSearch = searchTerm === '' || 
        act.title.toLowerCase().includes(searchTerm.toLowerCase()) ||
        act.hazardSource.toLowerCase().includes(searchTerm.toLowerCase()) ||
        act.description.toLowerCase().includes(searchTerm.toLowerCase()) ||
        (act.responsibleRoleLabel || act.responsibleParty).toLowerCase().includes(searchTerm.toLowerCase()) ||
        (act.scopeLabel || '').toLowerCase().includes(searchTerm.toLowerCase());
      return matchChapter && matchControl && matchStatus && matchSearch;
    });
  }, [actions, selectedChapter, selectedControlLevel, selectedStatus, searchTerm]);

  // Strategic KPI Metrics
  const totalCount = actions.length;
  const completedCount = actions.filter(a => a.statusCode === 'done' || a.status === 'انجام‌شده' || a.status === 'تکمیل‌شده').length;
  const inProgressCount = actions.filter(a => a.statusCode === 'in_progress' || a.status === 'در حال اجرا').length;
  const approvedOrProposedCount = actions.filter(a => a.statusCode === 'approved' || a.statusCode === 'proposed').length;
  const avgReduction = Math.round(actions.reduce((acc, a) => acc + (a.riskReductionPercent || 80), 0) / (actions.length || 1));

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right text-xs">
      
      {/* Strategic Header & Research Objectives Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-indigo-500/20 relative overflow-hidden">
        <div className="relative z-10 space-y-4">
          <h1 className="text-xl sm:text-2xl font-black text-white leading-snug">
            تعیین و اولویت‌بندی هوشمند اقدامات اصلاحی بهداشت حرفه‌ای و ارگونومی (CAP Engine)
          </h1>
          
          <p className="text-xs text-slate-300 max-w-4xl leading-relaxed">
            این سامانه بر پایه تحلیل داده‌های مواجهه‌های شغلی و عوامل زیان‌آور بهداشتی در صنایع پتروشیمی (BIPC)، امکان شناسایی دقیق، کاهش وابستگی به قضاوت صرف انسانی، تخصیص بهینه منابع کنترلی (CAPEX/OPEX) بر پایه نسبت عدم تناسب فاحش (Gross Disproportion) و ارتقای نظام تصمیم‌گیری را فراهم می‌سازد.
          </p>

          {/* Quick Metrics Bar */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 pt-2 text-center">
            <div className="bg-white/10 rounded-2xl p-3 border border-white/10 backdrop-blur-sm">
              <span className="text-[11px] text-slate-300 block">کل اقدامات اصلاحی</span>
              <span className="text-xl font-black font-mono text-white mt-1 block">{totalCount}</span>
            </div>
            <div className="bg-white/10 rounded-2xl p-3 border border-white/10 backdrop-blur-sm">
              <span className="text-[11px] text-emerald-300 block">انجام‌شده</span>
              <span className="text-xl font-black font-mono text-emerald-400 mt-1 block">{completedCount}</span>
            </div>
            <div className="bg-white/10 rounded-2xl p-3 border border-white/10 backdrop-blur-sm">
              <span className="text-[11px] text-amber-300 block">در حال اجرا</span>
              <span className="text-xl font-black font-mono text-amber-300 mt-1 block">{inProgressCount}</span>
            </div>
            <div className="bg-white/10 rounded-2xl p-3 border border-white/10 backdrop-blur-sm">
              <span className="text-[11px] text-indigo-300 block">پیشنهادی / تأییدشده</span>
              <span className="text-xl font-black font-mono text-indigo-300 mt-1 block">{approvedOrProposedCount}</span>
            </div>
            <div className="bg-white/10 rounded-2xl p-3 border border-white/10 backdrop-blur-sm col-span-2 sm:col-span-1">
              <span className="text-[11px] text-cyan-300 block">میانگین اثربخشی کاهش ریسک</span>
              <span className="text-xl font-black font-mono text-cyan-300 mt-1 block">{avgReduction}٪</span>
            </div>
          </div>
        </div>
      </div>

      {feedbackBanner && (
        <div
          className={`rounded-2xl border p-4 shadow-xs space-y-2 ${
            feedbackBanner.type === 'error'
              ? 'bg-rose-50 border-rose-300 text-rose-950'
              : feedbackBanner.type === 'warning'
              ? 'bg-amber-50 border-amber-300 text-amber-950'
              : 'bg-emerald-50 border-emerald-300 text-emerald-950'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2 font-bold text-xs">
              {feedbackBanner.type === 'error' ? (
                <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
              ) : feedbackBanner.type === 'warning' ? (
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
              ) : (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              )}
              <span>{feedbackBanner.message}</span>
            </div>
            <button
              onClick={() => setFeedbackBanner(null)}
              className="text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer"
            >
              ✕
            </button>
          </div>
          {feedbackBanner.violations && feedbackBanner.violations.length > 0 && (
            <ul className="pr-6 list-disc space-y-1 text-[11px]">
              {feedbackBanner.violations.map((v, idx) => (
                <li key={`${v.ruleCode}-${idx}`}>
                  <strong className="font-mono">[{v.ruleCode}]</strong> {v.messageFa}
                  {v.factorName ? <span className="text-rose-700"> (عامل: {v.factorName})</span> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Action Control Panel */}
      <div className="bg-white rounded-3xl border border-slate-200 p-5 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
          
          {/* Search Input */}
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="جستجو در عنوان اقدام، منبع مواجهه شغلی، واحد عملیاتی یا استاندارد مرجع..."
              className="w-full pr-9 pl-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          {/* Action Trigger Buttons */}
          <div className="flex flex-wrap items-center gap-2">
            
            {/* Rules Inspector Button */}
            <button
              onClick={() => {
                loadRules();
                setIsRulesModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-amber-200 bg-amber-50 hover:bg-amber-100 text-amber-900 font-black text-xs transition-colors cursor-pointer"
              title="مشاهده و تنظیم قواعد الزامی سلسله‌مراتب کنترل (control_rule)"
            >
              <ShieldAlert className="w-4 h-4 text-amber-700" />
              <span>قواعد کنترلی</span>
            </button>

            {/* Library & Defaults Manager Button */}
            <button
              type="button"
              onClick={() => setIsLibraryModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-cyan-200 bg-cyan-50 hover:bg-cyan-100 text-cyan-950 font-black text-xs transition-colors cursor-pointer"
              title="مدیریت کتابخانه اقدامات کنترلی، ورود گروهی JSON و جدول کاهش ریسک پیش‌فرض"
            >
              <Sliders className="w-4 h-4 text-cyan-700" />
              <span>مدیریت کتابخانه اقدامات و پیش‌فرض سطوح</span>
            </button>

            {/* Audit Log Inspector Button */}
            <button
              onClick={() => {
                loadAuditLogs();
                setIsAuditModalOpen(true);
              }}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 font-bold text-xs transition-colors cursor-pointer"
              title="تاریخچه تغییرات و تأییدها (audit_log)"
            >
              <History className="w-4 h-4 text-slate-700" />
              <span>لاگ ممیزی</span>
            </button>

            {/* Offline Standards & Training Inspector Button */}
            <button
              onClick={() => setIsStandardsModalOpen(true)}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-black text-xs transition-colors cursor-pointer"
              title="مشاهده استانداردها، معادلات ریاضی و اعتبارسنجی ۱۶ فصل کتاب دکتر جهانگیری"
            >
              <BookOpen className="w-4 h-4 text-indigo-700" />
              <span>استانداردهای ۱۶ فصل (مدل آفلاین)</span>
            </button>

            {/* AI Recommendation Trigger Button */}
            <button
              onClick={() => setIsAiModalOpen(true)}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-indigo-700 hover:from-indigo-700 hover:to-indigo-800 text-white font-black text-xs shadow-md shadow-indigo-600/25 transition-all cursor-pointer"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>پیشنهاد هوشمند اقدام اصلاحی (AI)</span>
            </button>

            {/* Manual New Action */}
            <button
              onClick={openCreateModal}
              className="flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md shadow-emerald-600/20 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>ثبت اقدام جدید</span>
            </button>

            {/* Print Official Dossier */}
            <button
              onClick={() => window.print()}
              className="flex items-center gap-1.5 px-3 py-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors cursor-pointer"
              title="چاپ کارنامه رسمی اقدامات اصلاحی و پاسخگویی به ممیزی‌ها"
            >
              <Printer className="w-4 h-4 text-slate-600" />
              <span className="hidden sm:inline">گزارش ممیزی</span>
            </button>

            <button
              onClick={loadActions}
              disabled={isLoading}
              className="p-2.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600"
              title="بارگذاری مجدد از دیتابیس"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Filter Dropdowns */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100 text-xs">
          <div>
            <label className="block text-slate-600 font-bold mb-1">فیلتر بر اساس فصل کتاب مرجع (۱۶ فصل دکتر جهانگیری):</label>
            <select
              value={selectedChapter}
              onChange={(e) => setSelectedChapter(e.target.value === 'all' ? 'all' : Number(e.target.value))}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
            >
              <option value="all">همه فصول ۱۶ گانه کتاب مرجع</option>
              <option value="0">خارج از کتاب (مرجع استاندارد / سازمانی)</option>
              <option value="1">فصل ۱: روش نیمه کمی سنگاپور (MOM)</option>
              <option value="2">فصل ۲: خطرات بهداشتی مواد شیمیایی (COSHH)</option>
              <option value="3">فصل ۳: روش شیمیایی استرالیا (Safe Work)</option>
              <option value="4">فصل ۴: روش فازی شیمیایی</option>
              <option value="5">فصل ۵: روش کمی سرطان و نسبت خطر EPA</option>
              <option value="6">فصل ۶: ارزیابی ریسک تنش حرارتی (WBGT)</option>
              <option value="7">فصل ۷: ارزیابی ارتعاش دست-بازو و کل بدن</option>
              <option value="8">فصل ۸: ارزیابی صدای صنعتی (WSH & ISO 1999)</option>
              <option value="9">فصل ۹: معادله بلند کردن بار نایوش (NIOSH)</option>
              <option value="10">فصل ۱۰: روش ارگونومی REBA</option>
              <option value="11">فصل ۱۱: روش ارگونومی RULA</option>
              <option value="12">فصل ۱۲: روش سریع QEC</option>
              <option value="13">فصل ۱۳: عوامل بیولوژیکی و لژیونلا</option>
              <option value="14">فصل ۱۴: استرس شغلی HSE و روانی-اجتماعی</option>
              <option value="15">فصل ۱۵: روش جامع COHRA مجتمع</option>
              <option value="16">فصل ۱۶: خطای انسانی و Petro-HRA</option>
            </select>
          </div>

          <div>
            <label className="block text-slate-600 font-bold mb-1">سطح سلسله‌مراتب کنترل ریسک (۶ سطح):</label>
            <select
              value={selectedControlLevel}
              onChange={(e) => setSelectedControlLevel(e.target.value as any)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
            >
              <option value="all">همه سطوح کنترل (۶ گانه)</option>
              {CONTROL_LEVEL_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.labelFa}>
                  {opt.dropdownLabel}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-slate-600 font-bold mb-1">وضعیت گردش کار و تأیید:</label>
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              className="w-full p-2 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
            >
              <option value="all">همه وضعیت‌ها</option>
              <option value="proposed">پیشنهادی (Proposed)</option>
              <option value="approved">تأییدشده (Approved)</option>
              <option value="in_progress">در حال اجرا (In Progress)</option>
              <option value="done">انجام‌شده (Done)</option>
              <option value="rejected">تأییدنشده (Rejected)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Strategic Research Pillars Card */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-2xl bg-indigo-50/70 border border-indigo-200 space-y-1.5">
          <div className="flex items-center gap-2">
            <Scale className="w-4 h-4 text-indigo-700" />
            <h3 className="font-black text-xs text-indigo-950">کاهش وابستگی به قضاوت انسانی</h3>
          </div>
          <p className="text-[11px] text-indigo-900 leading-relaxed">
            استفاده از الگوریتم‌های هوش مصنوعی و مدل‌های ریاضیاتی (EPA، ISO 1999، NIOSH RNLE) جهت حذف سوگیری‌های سلیقه‌ای ارزیابان و تعیین قطعی اولویت‌ها.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200 space-y-1.5">
          <div className="flex items-center gap-2">
            <DollarSign className="w-4 h-4 text-emerald-700" />
            <h3 className="font-black text-xs text-emerald-950">تخصیص بهینه منابع کنترلی (ROSI)</h3>
          </div>
          <p className="text-[11px] text-emerald-900 leading-relaxed">
            محاسبه ضریب عدم تناسب فاحش (Gross Disproportion) و بازگشت سرمایه ایمنی جهت توجیه فنی و اقتصادی پروژه‌های سرمایه‌ای به هیئت مدیره.
          </p>
        </div>

        <div className="p-4 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5">
          <div className="flex items-center gap-2">
            <FileCheck2 className="w-4 h-4 text-amber-700" />
            <h3 className="font-black text-xs text-amber-950">بهبود مستمر و پاسخگویی نظارتی</h3>
          </div>
          <p className="text-[11px] text-amber-900 leading-relaxed">
            مستندسازی نظام‌مند اقدامات با قابلیت ردیابی در PostgreSQL، انطباق کامل با ماده ۹۲ قانون کار و الزامات نظارتی وزارت نفت و شرکت ملی صنایع پتروشیمی.
          </p>
        </div>
      </div>

      {selectedRiskRowId !== null ? (
        <RiskRowDetailView
          detail={selectedRiskRowDetail}
          isLoading={isLoadingDetail}
          busyActionId={busyActionId}
          onBack={() => {
            setSelectedRiskRowId(null);
            setSelectedRiskRowDetail(null);
          }}
          onCreateActionForRow={openCreateModalForRiskRow}
          onWeightsSaved={() => loadTopPriorities(topPriorityMethod)}
          onTransitionAction={handleStatusTransition}
          onRecordResidualRisk={async (actionId, payload) => {
            const target =
              selectedRiskRowDetail?.linkedActions.find((a) => a.id === actionId) ||
              actions.find((a) => a.id === actionId);
            if (!target) return;
            await handleRecordResidualRisk(target, payload);
          }}
        />
      ) : (
        <>
          {/* Phase B-1: Risk Map (Unit × Hazard Category CSS Grid) */}
          <RiskMapGrid
            riskMap={riskMap}
            isLoading={isLoadingRiskMap}
            activeFilter={activeMapFilter}
            onSelectFilter={handleSelectRiskMapFilter}
            onClearFilter={handleClearMapFilter}
          />

          {/* Phase B-3 + Phase C: Top 10 Priorities Queue (Simple default / Experimental MCDM toggle) */}
          <TopPriorityQueue
            items={topPriorities?.items || []}
            sortCriteriaLabel={
              topPriorities?.sortCriteriaLabel ||
              'مرتب‌سازی بر اساس سطح ریسک، تعداد افراد در معرض و نسبت به حد مجاز'
            }
            method={topPriorityMethod}
            isLoading={isLoadingTopPriorities}
            onMethodChange={(nextMethod) => {
              setTopPriorityMethod(nextMethod);
              loadTopPriorities(nextMethod);
            }}
            onSelectRiskRow={openRiskRowDetail}
          />

          {/* Phase B-2: Agent-Grouped Risk List (Server-Side Filtered & Paginated) */}
          <div ref={agentGroupsSectionRef}>
            <AgentGroupedRiskList
              filters={agentFilters}
              unitNameLabel={activeMapFilter?.unitName}
              complexOptions={
                riskMap?.complexes.map((c) => ({ id: c.complexId, name: c.complexName })) || []
              }
              groupsData={agentGroups}
              isLoadingGroups={isLoadingAgentGroups}
              onFiltersChange={setAgentFilters}
              onClearMapFilter={handleClearMapFilter}
              onSelectRiskRow={openRiskRowDetail}
              onTriggerJointAction={(payload) => handleTriggerJointAction(payload)}
              onOpenJointSuggestions={(payload) => {
                setJointAiTarget(payload);
                setJointAiTab('suggestions');
              }}
              refreshKey={agentGroupsRefreshKey}
            />
          </div>

          {/* Registered Corrective Actions Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
            <h2 className="text-sm font-black text-slate-900">
              فهرست اقدامات اصلاحی ثبت‌شده ({filteredActions.length.toLocaleString('fa-IR')})
            </h2>
          </div>

          {/* Action Items List */}
          <div className="space-y-4">
            {filteredActions.length === 0 ? (
              <div className="p-10 text-center bg-white rounded-3xl border border-slate-200 space-y-2">
                <AlertTriangle className="w-9 h-9 text-amber-500 mx-auto" />
                <h3 className="text-sm font-bold text-slate-800">هیچ اقدام اصلاحی منطبق بر فیلترهای انتخابی یافت نشد</h3>
                <p className="text-xs text-slate-500">می‌توانید از نقشه ریسک یا فهرست عوامل بالا اقدام جدید یا اقدام مشترک ثبت کنید.</p>
              </div>
            ) : (
          filteredActions.map((action) => {
            const statusCode: CorrectiveActionStatusCode = action.statusCode || 'proposed';
            const isDone = statusCode === 'done';
            const isInProgress = statusCode === 'in_progress';
            const isApproved = statusCode === 'approved';
            const isRejected = statusCode === 'rejected';
            const isBusy = busyActionId === action.id;

            let badgeColor = 'bg-slate-100 text-slate-700 border-slate-200';
            if (action.controlLevelCode === 'eliminate' || action.controlLevel.includes('حذف')) badgeColor = 'bg-rose-100 text-rose-800 border-rose-300';
            else if (action.controlLevelCode === 'substitute' || action.controlLevel.includes('جایگزینی')) badgeColor = 'bg-orange-100 text-orange-800 border-orange-300';
            else if (action.controlLevelCode === 'engineering' || action.controlLevel.includes('مهندسی')) badgeColor = 'bg-indigo-100 text-indigo-800 border-indigo-300';
            else if (action.controlLevelCode === 'administrative' || action.controlLevel.includes('مدیریتی')) badgeColor = 'bg-blue-100 text-blue-800 border-blue-300';
            else if (action.controlLevelCode === 'ppe' || action.controlLevel.includes('PPE')) badgeColor = 'bg-purple-100 text-purple-800 border-purple-300';
            else if (action.controlLevelCode === 'monitoring' || action.controlLevel.includes('پایش')) badgeColor = 'bg-teal-100 text-teal-800 border-teal-300';

            const statusBadgeClass = isDone
              ? 'bg-emerald-600 text-white border-emerald-600'
              : isInProgress
              ? 'bg-amber-500 text-slate-950 border-amber-500'
              : isApproved
              ? 'bg-indigo-600 text-white border-indigo-600'
              : isRejected
              ? 'bg-rose-100 text-rose-800 border-rose-300'
              : 'bg-slate-100 text-slate-800 border-slate-300';

            const residualDraft = residualDrafts[action.id] || {
              er: 2,
              hr: 2,
              source: 'expert' as const,
              notes: '',
              factorResultId: action.links?.[0]?.factorResultId ?? action.factorResultId ?? null,
            };
            const residualPreview = computeResidualPreview(residualDraft.er, residualDraft.hr);
            const latestResidual = action.residualRisks?.[0];
            const blockingViolations = (action.ruleViolations || []).filter((v) => v.blocking);

            return (
              <div 
                key={action.id}
                className={`bg-white rounded-3xl border p-5 shadow-xs transition-all hover:shadow-md ${
                  isDone ? 'border-emerald-300 bg-emerald-50/15' : 'border-slate-200'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between pb-3 border-b border-slate-100 gap-3">
                  
                  {/* Title and Badges */}
                  <div className="space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-black text-slate-500 bg-slate-100 px-2 py-0.5 rounded">
                        {action.id}
                      </span>
                      <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${badgeColor}`}>
                        {action.controlLevel}
                      </span>
                      {action.scopeLabel && (
                        <span className="text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-2.5 py-0.5 rounded-full">
                          {action.scopeLabel}
                        </span>
                      )}
                      <span className="text-[11px] font-bold text-indigo-700 bg-indigo-50 border border-indigo-200 px-2.5 py-0.5 rounded-full">
                        {action.chapterNumber === 0 ? 'خارج از کتاب' : action.chapterTitle}
                      </span>
                      <span className="text-[11px] font-bold text-emerald-800 bg-emerald-100 px-2.5 py-0.5 rounded-full flex items-center gap-1">
                        <TrendingDown className="w-3 h-3" />
                        <span>{action.riskReductionPercent}٪ کاهش ریسک</span>
                      </span>
                    </div>

                    <h2 className="text-sm font-black text-slate-900 mt-1">
                      {action.title}
                    </h2>
                  </div>

                  {/* Workflow Status Badge, Transition Actions, Edit & Delete */}
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`text-xs font-bold px-3 py-1.5 rounded-xl border ${statusBadgeClass}`}>
                      {STATUS_LABELS_FA[statusCode]}
                    </span>

                    {statusCode === 'proposed' && (
                      <>
                        <button
                          onClick={() => handleStatusTransition(action.id, 'approved')}
                          disabled={isBusy}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" />
                          <span>تأیید کارشناس</span>
                        </button>
                        <button
                          onClick={() => handleStatusTransition(action.id, 'rejected')}
                          disabled={isBusy}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>تأییدنشده</span>
                        </button>
                      </>
                    )}

                    {statusCode === 'approved' && (
                      <>
                        <button
                          onClick={() => handleStatusTransition(action.id, 'in_progress')}
                          disabled={isBusy}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          <Clock className="w-3.5 h-3.5" />
                          <span>شروع اجرا</span>
                        </button>
                        <button
                          onClick={() => handleStatusTransition(action.id, 'rejected')}
                          disabled={isBusy}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>تأییدنشده</span>
                        </button>
                      </>
                    )}

                    {statusCode === 'in_progress' && (
                      <button
                        onClick={() => handleStatusTransition(action.id, 'done')}
                        disabled={isBusy}
                        className="flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>ثبت نهایی (انجام‌شده)</span>
                      </button>
                    )}

                    <button
                      onClick={() => openEditModal(action)}
                      className="p-1.5 rounded-lg text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 transition-colors cursor-pointer"
                      title="ویرایش اقدام و ردیف‌های ریسک متصل"
                    >
                      <Edit3 className="w-4 h-4" />
                    </button>

                    {confirmDeleteId === action.id ? (
                      <div className="flex items-center gap-1 bg-rose-50 border border-rose-200 px-2 py-1 rounded-lg">
                        <button
                          onClick={() => handleDeleteAction(action.id)}
                          className="text-[11px] font-black text-rose-700 hover:text-rose-900 cursor-pointer"
                        >
                          تأیید حذف
                        </button>
                        <button
                          onClick={() => setConfirmDeleteId(null)}
                          className="text-[11px] font-bold text-slate-500 hover:text-slate-700 cursor-pointer"
                        >
                          انصراف
                        </button>
                      </div>
                    ) : (
                      <button
                        onClick={() => setConfirmDeleteId(action.id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                        title="حذف اقدام از دیتابیس"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Rule Violations Warning Box (Live Feedback) */}
                {blockingViolations.length > 0 && statusCode !== 'rejected' && (
                  <div className="mt-3 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 space-y-1 text-[11px]">
                    <div className="flex items-center gap-1.5 font-black">
                      <ShieldAlert className="w-4 h-4 text-rose-600" />
                      <span>موارد مسدودکننده تأیید / ثبت نهایی طبق قواعد کنترل ({blockingViolations.length.toLocaleString('fa-IR')}):</span>
                    </div>
                    <ul className="pr-5 list-disc space-y-0.5">
                      {blockingViolations.slice(0, 6).map((v, idx) => (
                        <li key={`${v.ruleCode}-${idx}`}>
                          <strong className="font-mono">[{v.ruleCode}]</strong> {v.messageFa}
                          {v.factorName ? <span className="text-rose-700"> — {v.factorName}</span> : null}
                        </li>
                      ))}
                      {blockingViolations.length > 6 && (
                        <li className="font-bold text-rose-700">
                          و {(blockingViolations.length - 6).toLocaleString('fa-IR')} مورد نقض دیگر در ردیف‌های متصل...
                        </li>
                      )}
                    </ul>
                  </div>
                )}

                {/* Details Body */}
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-4 text-xs">
                  <div className="md:col-span-2 space-y-3">
                    <div>
                      <span className="text-slate-500 font-bold block mb-0.5">منبع مواجهه و عامل زیان‌آور بهداشتی:</span>
                      <p className="text-slate-800 font-semibold">{action.hazardSource}</p>
                    </div>

                    <div>
                      <span className="text-slate-500 font-bold block mb-0.5">شرح مشخصات فنی و مداخله کنترلی:</span>
                      <p className="text-slate-700 leading-relaxed">{action.description}</p>
                    </div>

                    {/* Linked Risk Rows (action_risk_link) */}
                    {action.links && action.links.length > 0 && (
                      <div className="space-y-1">
                        <span className="text-slate-500 font-bold flex items-center gap-1 text-[11px]">
                          <Link2 className="w-3.5 h-3.5 text-indigo-600" />
                          <span>ردیف‌های ریسک متصل ({action.links.length.toLocaleString('fa-IR')}):</span>
                        </span>
                        <div className="flex flex-wrap gap-1.5">
                          {action.links.slice(0, 8).map((lk, idx) => (
                            <span
                              key={lk.id || `${lk.factorResultId}-${idx}`}
                              className="text-[10px] font-bold bg-indigo-50 border border-indigo-200 text-indigo-900 px-2.5 py-1 rounded-xl"
                            >
                              {lk.factorName || `ریسک #${lk.factorResultId}`}
                              {lk.jobTitle ? ` • ${lk.jobTitle}` : ''}
                              {lk.initialScore ? ` (R=${lk.initialScore})` : ''}
                            </span>
                          ))}
                          {action.links.length > 8 && (
                            <span className="text-[10px] font-bold bg-slate-100 border border-slate-200 text-slate-700 px-2.5 py-1 rounded-xl">
                              + {(action.links.length - 8).toLocaleString('fa-IR')} ردیف ریسک دیگر
                            </span>
                          )}
                        </div>
                      </div>
                    )}

                    {/* Residual Risk Entry & ALARP Warning */}
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-black text-[11px] text-slate-800">
                          ثبت و پایش ریسک باقی‌مانده (فرمول COHRA: R = ⌈√(ER×HR)⌉)
                        </span>
                        {latestResidual && (
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                              latestResidual.alarpWarning
                                ? 'bg-amber-100 text-amber-900 border-amber-300'
                                : 'bg-emerald-100 text-emerald-900 border-emerald-300'
                            }`}
                          >
                            آخرین ثبت: ER={latestResidual.er} × HR={latestResidual.hr} ⇐ R={latestResidual.score} ({latestResidual.levelLabelFa})
                          </span>
                        )}
                      </div>

                      {latestResidual?.alarpWarning && (
                        <div className="p-2 rounded-xl bg-amber-50 border border-amber-300 text-amber-950 text-[11px] font-bold flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>بازبرآورد و بررسی ALARP: امتیاز ریسک باقی‌مانده ({latestResidual.score}) بالاتر از ۲ است.</span>
                        </div>
                      )}

                      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end text-[11px]">
                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5">ER (۱ تا ۵):</label>
                          <select
                            value={residualDraft.er}
                            onChange={(e) =>
                              setResidualDrafts((prev) => ({
                                ...prev,
                                [action.id]: { ...residualDraft, er: Number(e.target.value) },
                              }))
                            }
                            className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono font-bold"
                          >
                            {[1, 2, 3, 4, 5].map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5">HR (۱ تا ۵):</label>
                          <select
                            value={residualDraft.hr}
                            onChange={(e) =>
                              setResidualDrafts((prev) => ({
                                ...prev,
                                [action.id]: { ...residualDraft, hr: Number(e.target.value) },
                              }))
                            }
                            className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono font-bold"
                          >
                            {[1, 2, 3, 4, 5].map((n) => (
                              <option key={n} value={n}>{n}</option>
                            ))}
                          </select>
                        </div>
                        <div>
                          <label className="block text-slate-600 font-bold mb-0.5">منبع داده:</label>
                          <select
                            value={residualDraft.source}
                            onChange={(e) =>
                              setResidualDrafts((prev) => ({
                                ...prev,
                                [action.id]: {
                                  ...residualDraft,
                                  source: e.target.value === 'measurement' ? 'measurement' : 'expert',
                                },
                              }))
                            }
                            className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-bold"
                          >
                            <option value="expert">کارشناس</option>
                            <option value="measurement">نتیجه اندازه‌گیری</option>
                          </select>
                        </div>
                        <div className="text-center p-1.5 rounded-lg bg-white border border-slate-200">
                          <span className="text-[10px] text-slate-500 block">پیش‌نمایش R:</span>
                          <strong className={`font-mono ${residualPreview.alarpWarning ? 'text-amber-700' : 'text-emerald-700'}`}>
                            {residualPreview.score} ({residualPreview.levelLabelFa})
                          </strong>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRecordResidualRisk(action)}
                          disabled={isBusy}
                          className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          ثبت ریسک باقی‌مانده
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Context & Resource Allocation Card */}
                  <div className="bg-slate-50 rounded-2xl p-4 border border-slate-200 space-y-2 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 font-bold">نقش مسئول (بدون نام شخص):</span>
                      <span className="text-slate-800 font-bold">{action.responsibleRoleLabel || action.responsibleParty}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 font-bold">مهلت خودکار (Auto Due):</span>
                      <span className="text-indigo-800 font-mono font-bold">{action.dueDateAuto || '—'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 font-bold">مهلت ثبت‌شده:</span>
                      <span className="text-slate-800 font-mono font-bold">{action.targetTimeline || action.dueDate || '—'}</span>
                    </div>
                    {action.approvedByRole && (
                      <div className="flex items-center justify-between">
                        <span className="text-slate-500 font-bold">تأییدکننده (نقش):</span>
                        <span className="text-emerald-800 font-mono font-bold">{action.approvedByRole}</span>
                      </div>
                    )}
                    <div className="flex items-center justify-between">
                      <span className="text-slate-500 font-bold">تخصیص هزینه:</span>
                      <span className={`font-bold ${action.estimatedCost.includes('CAPEX') ? 'text-indigo-700' : 'text-slate-700'}`}>
                        {action.estimatedCost}
                      </span>
                    </div>
                    <div className="pt-2 border-t border-slate-200 text-slate-500 space-y-1">
                      <span className="font-bold block">مبنا و انطباق با استاندارد:</span>
                      <span className="text-slate-700 text-[10px] block leading-snug">{action.referenceStandard}</span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })
        )}
          </div>
        </>
      )}

      {/* ========================================================= */}
      {/* MODAL 1: AI-POWERED CORRECTIVE ACTION RECOMMENDATION (OFFLINE MODEL) */}
      {/* ========================================================= */}
      {isAiModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-indigo-600" />
                <h2 className="text-base font-black text-slate-900">
                  دستیار هوشمند استنتاج اقدامات اصلاحی (مدل ۱۰۰٪ آفلاین)
                </h2>
              </div>
              <button
                onClick={() => setIsAiModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-2xl bg-indigo-50/80 border border-indigo-200/80 text-[11px]">
              <div className="flex items-center gap-1.5 text-indigo-950 font-bold">
                <BrainCircuit className="w-4 h-4 text-indigo-600" />
                <span>حالت مدل: اجرای ۱۰۰٪ آفلاین بر روی سرور محلی (بدون وابستگی به اینترنت)</span>
              </div>
              <span className="font-mono text-[10px] bg-indigo-600 text-white font-bold px-2 py-0.5 rounded-full">
                آموزش‌دیده بر اساس ۱۶ فصل دکتر جهانگیری
              </span>
            </div>

            <div className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">دسته عامل زیان‌آور بهداشتی:</label>
                  <select
                    value={aiInput.hazardCategory}
                    onChange={(e) => setAiInput({ ...aiInput, hazardCategory: e.target.value as any })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                  >
                    <option value="chemical">عوامل شیمیایی (بنزن، گازها، حلال‌ها، نانومواد)</option>
                    <option value="physical">عوامل فیزیکی (صدا، تنش حرارتی، ارتعاش)</option>
                    <option value="ergonomic">ارگونومی و بیومکانیک (معادله نایوش، RULA/REBA، حمل بار)</option>
                    <option value="biological">عوامل بیولوژیکی (لژیونلا، کولینگ تاور، پساب)</option>
                    <option value="psychosocial">عوامل روانی-اجتماعی (استرس HSE-MS و فرسودگی مسلش)</option>
                    <option value="comprehensive">ارزیابی جامع HRA و پیاده‌سازی اصل ALARP</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">فصل مبنایی کتاب مرجع دکتر مهدی جهانگیری:</label>
                  <select
                    value={aiInput.chapterNumber}
                    onChange={(e) => setAiInput({ ...aiInput, chapterNumber: Number(e.target.value) })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                  >
                    {Object.values(BOOK_16_CHAPTERS_CORPUS).map((c) => (
                      <option key={c.chapterNumber} value={c.chapterNumber}>
                        فصل {c.chapterNumber}: {c.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Chapter Mathematical Standard Preview */}
              {BOOK_16_CHAPTERS_CORPUS[aiInput.chapterNumber] && (
                <div className="p-2.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px] space-y-1">
                  <div className="flex items-center justify-between text-slate-700 font-bold">
                    <span>فرمول و استاندارد مرجع حاکم:</span>
                    <span className="font-mono text-indigo-700 text-[10px]">{BOOK_16_CHAPTERS_CORPUS[aiInput.chapterNumber].primaryMethod}</span>
                  </div>
                  <div className="font-mono text-slate-900 bg-white p-1.5 rounded-lg border border-slate-200 text-[10px] dir-ltr text-left">
                    {BOOK_16_CHAPTERS_CORPUS[aiInput.chapterNumber].quantitativeFormula}
                  </div>
                  <div className="text-[10px] text-slate-500">
                    آستانه پذیرش: <strong>{BOOK_16_CHAPTERS_CORPUS[aiInput.chapterNumber].acceptableThreshold}</strong>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">واحد فرآیندی / عملیاتی (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    value={aiInput.unit}
                    onChange={(val) => setAiInput({ ...aiInput, unit: val })}
                    options={PETRO_UNIT_PRESETS}
                    placeholder="انتخاب یا تایپ نام واحد..."
                    inputClassName="bg-slate-50 font-bold"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">تراز مواجهه اندازه‌گیری‌شده (انتخاب یا تایپ):</label>
                  <ComboSelectInput
                    value={aiInput.measuredLevel}
                    onChange={(val) => setAiInput({ ...aiInput, measuredLevel: val })}
                    options={MEASURED_LEVEL_PRESETS}
                    currentCategory={aiInput.hazardCategory === 'comprehensive' ? undefined : (aiInput.hazardCategory as any)}
                    placeholder="مثال: 96 dBA یا 100 ug/m3 یا LI: 2.8"
                    inputClassName="bg-slate-50 font-mono font-bold"
                  />
                </div>
              </div>

              <MultiPresetTextarea
                label="شرح منبع خطر و سناریوی مواجهه شغلی (انتخاب یا تایپ):"
                value={aiInput.hazardSource}
                onChange={(val) => setAiInput({ ...aiInput, hazardSource: val })}
                options={HAZARD_SOURCE_PRESETS}
                currentCategory={aiInput.hazardCategory === 'comprehensive' ? undefined : (aiInput.hazardCategory as any)}
                rows={2}
                placeholder="از لیست آماده انتخاب کنید یا سناریوی مواجهه را تایپ نمایید..."
                textareaClassName="bg-slate-50 text-xs"
              />

              <div className="flex justify-end pt-2">
                <button
                  type="button"
                  onClick={handleRunAiRecommendation}
                  disabled={isAiGenerating}
                  className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-xs shadow-md transition-all cursor-pointer"
                >
                  {isAiGenerating ? <RefreshCw className="w-4 h-4 animate-spin text-amber-300" /> : <Sparkles className="w-4 h-4 text-amber-300" />}
                  <span>اجرای استنتاج هوش مصنوعی آفلاین</span>
                </button>
              </div>
            </div>

            {/* AI Generated Result Preview */}
            {aiGeneratedResult && (
              <div className="p-4 rounded-2xl bg-indigo-50/90 border border-indigo-200 space-y-3 animate-fadeIn">
                <div className="flex items-center justify-between border-b border-indigo-200 pb-2">
                  <span className="font-black text-xs text-indigo-950 flex items-center gap-1.5">
                    <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    <span>پیشنهاد استنتاج‌شده توسط مدل آفلاین:</span>
                  </span>
                  <span className="font-mono text-[10px] bg-emerald-100 text-emerald-800 font-bold px-2 py-0.5 rounded-full">
                    {aiGeneratedResult.riskReductionPercent}٪ کاهش ریسک
                  </span>
                </div>

                <div className="space-y-1">
                  <div className="inline-block px-2 py-0.5 rounded-md bg-indigo-600 text-white text-[10px] font-bold">
                    {aiGeneratedResult.controlLevel}
                  </div>
                  <h3 className="font-black text-xs text-slate-900 mt-1">{aiGeneratedResult.title}</h3>
                  <p className="text-[11px] text-slate-700 leading-relaxed">{aiGeneratedResult.description}</p>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[10px] bg-white/70 p-2 rounded-xl border border-indigo-100">
                  <div>
                    <span className="text-slate-500 font-bold">ریسک اولیه: </span>
                    <span className="font-mono text-rose-700 font-black">{aiGeneratedResult.initialRiskScore}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold">ریسک ثانویه ALARP: </span>
                    <span className="font-mono text-emerald-700 font-black">{aiGeneratedResult.residualRiskScore}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold">نسبت عدم تناسب (GDR): </span>
                    <span className="font-mono text-amber-800 font-black">{aiGeneratedResult.disproportionFactor}</span>
                  </div>
                  <div>
                    <span className="text-slate-500 font-bold">بودجه مورد نیاز: </span>
                    <span className="font-bold text-slate-800">{aiGeneratedResult.estimatedCost}</span>
                  </div>
                </div>

                {aiGeneratedResult.dalySaved && (
                  <div className="flex items-center justify-between text-[10px] bg-emerald-50 border border-emerald-200 px-3 py-1.5 rounded-xl text-emerald-950 font-medium">
                    <span>شاخص سلامت نجات‌یافته: <strong>{aiGeneratedResult.dalySaved}</strong></span>
                    <span>{aiGeneratedResult.annualCostSavingEstimate}</span>
                  </div>
                )}

                <div className="p-2.5 rounded-xl bg-white/90 border border-indigo-100 text-[11px] text-indigo-900 space-y-1">
                  <strong className="block text-indigo-950">استدلال علمی هوش مصنوعی و بهینه‌سازی منابع (AI Rationale):</strong>
                  <p className="leading-relaxed">{aiGeneratedResult.aiRationale}</p>
                </div>

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    onClick={handleSaveAiRecommendation}
                    className="flex items-center gap-1.5 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs shadow-md cursor-pointer"
                  >
                    <CheckCircle2 className="w-4 h-4" />
                    <span>تأیید و ذخیره در هارد محلی سرور (Local Server Disk)</span>
                  </button>
                </div>
              </div>
            )}

          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 2: MANUAL ADD / EDIT ACTION */}
      {/* ========================================================= */}
      {isAddModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <h2 className="text-base font-black text-slate-900 flex items-center gap-2">
                <Plus className="w-5 h-5 text-emerald-600" />
                <span>{editingActionId ? `ویرایش اقدام اصلاحی (${editingActionId})` : 'ثبت اقدام اصلاحی جدید (وضعیت اولیه: پیشنهادی)'}</span>
              </h2>
              <button
                onClick={() => setIsAddModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleManualSubmit} className="space-y-3">
              {jointActionConfig && !editingActionId && (
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-2 text-xs">
                  <div className="font-black text-emerald-950">
                    ثبت اقدام مشترک برای عامل «{jointActionConfig.factorName}»
                  </div>
                  <div className="flex flex-wrap items-center gap-4 text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer font-bold text-slate-800">
                      <input
                        type="radio"
                        name="jointSelectionMode"
                        checked={jointActionConfig.selectionMode === 'all_filtered'}
                        onChange={() =>
                          setJointActionConfig((prev) =>
                            prev ? { ...prev, selectionMode: 'all_filtered' } : prev
                          )
                        }
                      />
                      <span>
                        همه‌ی ردیف‌های فیلترشده‌ی این عامل (
                        {jointActionConfig.totalMatchingRows.toLocaleString('fa-IR')} ردیف)
                      </span>
                    </label>
                    <label className="flex items-center gap-1.5 cursor-pointer font-bold text-slate-800">
                      <input
                        type="radio"
                        name="jointSelectionMode"
                        checked={jointActionConfig.selectionMode === 'manual'}
                        onChange={() =>
                          setJointActionConfig((prev) =>
                            prev ? { ...prev, selectionMode: 'manual' } : prev
                          )
                        }
                      />
                      <span>
                        انتخاب دستی ردیف‌ها (
                        {selectedFactorResultIds.length.toLocaleString('fa-IR')} ردیف)
                      </span>
                    </label>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">فصل کتاب مرجع دکتر جهانگیری:</label>
                  <select
                    value={newAction.chapterNumber}
                    onChange={(e) => {
                      const num = Number(e.target.value);
                      const title = BOOK_16_CHAPTERS_CORPUS[num]?.title || `فصل ${num}`;
                      setNewAction({
                        ...newAction,
                        chapterNumber: num,
                        chapterTitle: `فصل ${num}: ${title}`
                      });
                    }}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                  >
                    {Object.values(BOOK_16_CHAPTERS_CORPUS).map((c) => (
                      <option key={c.chapterNumber} value={c.chapterNumber}>
                        فصل {c.chapterNumber}: {c.title}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">سطح سلسله‌مراتب کنترل (۶ سطح):</label>
                  <select
                    value={newAction.controlLevelCode || 'engineering'}
                    onChange={(e) => {
                      const found = CONTROL_LEVEL_OPTIONS.find((o) => o.code === e.target.value);
                      setNewAction({
                        ...newAction,
                        controlLevelCode: (found?.code || 'engineering') as ControlHierarchyCode,
                        controlLevel: found?.labelFa || 'کنترل‌های مهندسی و فنی (Engineering)',
                      });
                    }}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                  >
                    {CONTROL_LEVEL_OPTIONS.map((opt) => (
                      <option key={opt.code} value={opt.code}>
                        {opt.dropdownLabel}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Scope & Multi-Risk Linking */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3 rounded-2xl border border-slate-200">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">دامنه اقدام اصلاحی:</label>
                  <select
                    value={newAction.scopeType || 'job'}
                    onChange={(e) =>
                      setNewAction({
                        ...newAction,
                        scopeType: e.target.value as CorrectiveActionScopeType,
                        scopeId: '',
                      })
                    }
                    className="w-full p-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="job">شغل (Job)</option>
                    <option value="unit">واحد (Unit)</option>
                    <option value="complex">مجتمع (Complex)</option>
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">انتخاب شغل / واحد / مجتمع هدف:</label>
                  <select
                    value={newAction.scopeId || ''}
                    onChange={(e) => setNewAction({ ...newAction, scopeId: e.target.value })}
                    className="w-full p-2 rounded-xl border border-slate-200 bg-white font-bold"
                  >
                    <option value="">انتخاب کنید...</option>
                    {(newAction.scopeType || 'job') === 'complex' &&
                      complexes.map((c) => (
                        <option key={c.id} value={c.id}>{c.name}</option>
                      ))}
                    {newAction.scopeType === 'unit' &&
                      units.map((u) => (
                        <option key={u.id} value={u.id}>{u.name}</option>
                      ))}
                    {(newAction.scopeType || 'job') === 'job' &&
                      jobs.map((j) => (
                        <option key={j.id} value={j.id}>{j.title}</option>
                      ))}
                  </select>
                </div>

                <div className="sm:col-span-2 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-slate-700 font-bold">
                      اتصال به یک یا چند ردیف ریسک (شغل × عامل) — انتخاب‌شده: {selectedFactorResultIds.length}
                    </label>
                    <input
                      type="text"
                      value={riskRowSearch}
                      onChange={(e) => {
                        setRiskRowSearch(e.target.value);
                        loadLinkingContext(e.target.value);
                      }}
                      placeholder="جستجو در ردیف‌های ریسک..."
                      className="px-3 py-1 rounded-lg border border-slate-200 bg-white text-[11px]"
                    />
                  </div>
                  <div className="max-h-36 overflow-y-auto bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {riskRowsForLinking.length === 0 ? (
                      <div className="p-2 text-slate-400 text-[11px]">ردیف ریسکی یافت نشد.</div>
                    ) : (
                      riskRowsForLinking.slice(0, 40).map((rr) => {
                        const checked = selectedFactorResultIds.includes(rr.factorResultId);
                        return (
                          <label
                            key={rr.factorResultId}
                            className="flex items-center justify-between gap-2 p-2 hover:bg-indigo-50/50 cursor-pointer text-[11px]"
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setSelectedFactorResultIds((prev) => [...prev, rr.factorResultId]);
                                    if (!newAction.hazardSource) {
                                      setNewAction((prev) => ({
                                        ...prev,
                                        hazardSource: rr.factorName,
                                        hazardCategory: (rr.category as HazardCategory) || prev.hazardCategory,
                                        scopeId: prev.scopeId || (prev.scopeType === 'unit' ? rr.unitId : prev.scopeType === 'complex' ? rr.complexId : rr.jobId),
                                      }));
                                    }
                                  } else {
                                    setSelectedFactorResultIds((prev) =>
                                      prev.filter((id) => id !== rr.factorResultId)
                                    );
                                  }
                                }}
                              />
                              <span className="font-bold text-slate-800">{rr.factorName}</span>
                              <span className="text-slate-500">({rr.jobTitle} — {rr.unitName})</span>
                            </div>
                            <span className="font-mono text-[10px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                              R={rr.initialScore ?? rr.initialLevelRank}
                              {rr.measuredValue !== null && rr.oel !== null ? ` | ${rr.measuredValue}/${rr.oel}` : ''}
                            </span>
                          </label>
                        );
                      })
                    )}
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">منبع خطر و عامل زیان‌آور شغلی (انتخاب یا تایپ):</label>
                <ComboSelectInput
                  required
                  value={newAction.hazardSource || ''}
                  onChange={(val) => setNewAction({ ...newAction, hazardSource: val })}
                  options={HAZARD_SOURCE_PRESETS}
                  placeholder="مثال: نشت بخارات آروماتیک در هنگام نمونه‌گیری"
                  inputClassName="bg-slate-50"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">عنوان اقدام اصلاحی (انتخاب یا تایپ):</label>
                <ComboSelectInput
                  required
                  value={newAction.title || ''}
                  onChange={(val) => setNewAction({ ...newAction, title: val })}
                  options={CAP_TITLE_PRESETS}
                  placeholder="مثال: نصب سامانه Closed Loop و ایزولاسیون منبع"
                  inputClassName="bg-slate-50 font-bold"
                />
              </div>

              <MultiPresetTextarea
                label="شرح مشخصات فنی و مداخله کنترلی (انتخاب یا تایپ):"
                value={newAction.description || ''}
                onChange={(val) => setNewAction({ ...newAction, description: val })}
                options={CAP_DESCRIPTION_PRESETS}
                hideCategoryFilter
                rows={3}
                placeholder="از لیست آماده انتخاب کنید یا شرح فنی اقدام را تایپ نمایید..."
                textareaClassName="bg-slate-50 text-xs"
              />

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">نقش مسئول اجرا (بدون نام شخص):</label>
                  <select
                    value={newAction.responsibleRole || 'hse_expert'}
                    onChange={(e) => {
                      const role = ROLE_OPTIONS.find((r) => r.code === e.target.value);
                      setNewAction({
                        ...newAction,
                        responsibleRole: role?.code || 'hse_expert',
                        responsibleParty: role?.labelFa || 'کارشناس HSE',
                      });
                    }}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold"
                  >
                    {ROLE_OPTIONS.map((r) => (
                      <option key={r.code} value={r.code}>
                        {r.labelFa}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">مهلت دستی (اختیاری — در صورت خالی بودن خودکار محاسبه می‌شود):</label>
                  <ComboSelectInput
                    value={newAction.targetTimeline || ''}
                    onChange={(val) => setNewAction({ ...newAction, targetTimeline: val })}
                    options={DEADLINE_PRESETS}
                    placeholder="مثال: 2026-06-01 یا ۱۴۰۵/۰۴/۱۰"
                    inputClassName="bg-slate-50 font-mono"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">درصد کاهش ریسک تخمینی:</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={newAction.riskReductionPercent}
                    onChange={(e) => setNewAction({ ...newAction, riskReductionPercent: Number(e.target.value) })}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t">
                <button
                  type="button"
                  onClick={() => setIsAddModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black shadow-md cursor-pointer"
                >
                  {editingActionId ? 'ذخیره تغییرات' : 'ثبت اقدام با وضعیت پیشنهادی'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 3: 16 CHAPTERS STANDARDS & OFFLINE MODEL INSPECTOR */}
      {/* ========================================================= */}
      {isStandardsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-indigo-700" />
                <h2 className="text-base font-black text-slate-900">
                  شناسنامه استانداردهای ۱۶ فصل کتاب مرجع و احراز اصالت مدل هوش مصنوعی آفلاین
                </h2>
              </div>
              <button
                onClick={() => setIsStandardsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            {/* Model Offline Badge */}
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-gradient-to-r from-slate-900 to-indigo-950 p-4 rounded-2xl text-white">
              <div className="border-l border-white/10 pl-2">
                <span className="text-[10px] text-slate-300 block">عنوان مدل:</span>
                <strong className="text-xs font-mono text-emerald-400">PetroHRA-Offline-V2</strong>
              </div>
              <div className="border-l border-white/10 pl-2">
                <span className="text-[10px] text-slate-300 block">مرجع آموزشی:</span>
                <strong className="text-xs text-white">۱۶ فصل کتاب دکتر مهدی جهانگیری</strong>
              </div>
              <div className="border-l border-white/10 pl-2">
                <span className="text-[10px] text-slate-300 block">محل استقرار دیتابیس:</span>
                <strong className="text-xs text-amber-300 font-mono">Local Server Hard Disk</strong>
              </div>
              <div>
                <span className="text-[10px] text-slate-300 block">وضعیت شبکه:</span>
                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 bg-emerald-500/20 px-2 py-0.5 rounded-full mt-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
                  ۱۰۰٪ آفلاین (بدون نیاز به اینترنت)
                </span>
              </div>
            </div>

            {/* Chapter Browser List */}
            <div className="space-y-3">
              <h3 className="font-bold text-xs text-slate-800">
                ماتریس تطابق الگوریتم‌های هوش مصنوعی با استانداردهای فصول ۱۶ گانه:
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.values(BOOK_16_CHAPTERS_CORPUS).map((ch) => (
                  <div 
                    key={ch.chapterNumber}
                    className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-indigo-50/50 hover:border-indigo-200 transition-all space-y-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                      <span className="font-black text-slate-900">
                        فصل {ch.chapterNumber}: {ch.title}
                      </span>
                      <span className="font-mono text-[9px] bg-slate-200 text-slate-800 px-1.5 py-0.5 rounded font-bold">
                        {ch.decisionRuleCount} قانون تصمیم
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div>
                        <span className="text-slate-500 font-bold block text-[10px]">روش استاندارد ارزیابی:</span>
                        <span className="text-indigo-950 font-semibold">{ch.primaryMethod}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-bold block text-[10px]">معادله ریاضی / الگوریتم کمی:</span>
                        <code className="text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200 block dir-ltr text-left font-mono text-[10px]">
                          {ch.quantitativeFormula}
                        </code>
                      </div>
                      <div className="text-[10px] text-slate-600">
                        آستانه پذیرش استاندارد: <strong className="text-emerald-700">{ch.acceptableThreshold}</strong>
                      </div>
                    </div>

                    <div className="pt-1.5 border-t border-slate-200 flex items-center justify-between">
                      <span className="text-[10px] text-slate-500">
                        تمرکز کنترل: <strong>{ch.hierarchyFocus.split('/')[0]}</strong>
                      </span>
                      <button
                        onClick={() => {
                          setAiInput({
                            ...aiInput,
                            chapterNumber: ch.chapterNumber,
                            hazardCategory: ch.category as any,
                            hazardSource: `مواجهه شغلی بر مبنای استاندارد ${ch.primaryMethod}`
                          });
                          setIsStandardsModalOpen(false);
                          setIsAiModalOpen(true);
                        }}
                        className="text-[10px] font-black text-indigo-700 hover:text-indigo-900 bg-white border border-indigo-200 hover:bg-indigo-50 px-2.5 py-1 rounded-lg transition-colors cursor-pointer"
                      >
                        تست استنتاج با این فصل ←
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t">
              <button
                onClick={() => setIsStandardsModalOpen(false)}
                className="px-5 py-2 rounded-xl bg-slate-900 text-white font-bold text-xs"
              >
                بستن شناسنامه
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 4: CONTROL RULES INSPECTOR & EDITOR (control_rule) */}
      {/* ========================================================= */}
      {isRulesModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-3xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-5 h-5 text-amber-600" />
                <h2 className="text-base font-black text-slate-900">
                  قواعد الزامی سلسله‌مراتب کنترل (جدول control_rule)
                </h2>
              </div>
              <button
                onClick={() => setIsRulesModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            <div className="space-y-3">
              {controlRules.map((rule) => {
                const isEditing = editingRuleId === rule.id;
                return (
                  <div
                    key={rule.id}
                    className={`p-4 rounded-2xl border space-y-2 ${
                      rule.isActive ? 'bg-slate-50 border-slate-200' : 'bg-slate-100/70 border-slate-200 opacity-75'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-black bg-indigo-100 text-indigo-900 px-2 py-0.5 rounded">
                          {rule.code}
                        </span>
                        <span className="text-[11px] font-bold bg-white border border-slate-200 px-2 py-0.5 rounded-full">
                          {rule.kind === 'restriction' ? 'ممنوعیت' : 'الزام'} | دامنه: {rule.appliesTo}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={async () => {
                            try {
                              const updated = await updateControlRuleApi(rule.id, { isActive: !rule.isActive });
                              setControlRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
                            } catch (e: unknown) {
                              setFeedbackBanner({
                                type: 'error',
                                message: e instanceof Error ? e.message : 'خطا در تغییر وضعیت قاعده',
                              });
                            }
                          }}
                          className={`px-2.5 py-1 rounded-lg text-[11px] font-bold cursor-pointer ${
                            rule.isActive
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {rule.isActive ? 'فعال' : 'غیرفعال'}
                        </button>
                        <button
                          onClick={() => {
                            if (isEditing) {
                              setEditingRuleId(null);
                            } else {
                              setEditingRuleId(rule.id);
                              setEditingRuleDraft({ title: rule.title, messageFa: rule.messageFa });
                            }
                          }}
                          className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold text-[11px] cursor-pointer"
                        >
                          {isEditing ? 'انصراف' : 'ویرایش متن'}
                        </button>
                      </div>
                    </div>

                    {isEditing ? (
                      <div className="space-y-2 pt-1">
                        <input
                          type="text"
                          value={editingRuleDraft.title}
                          onChange={(e) => setEditingRuleDraft({ ...editingRuleDraft, title: e.target.value })}
                          className="w-full p-2 rounded-xl border border-slate-300 bg-white font-bold text-xs"
                        />
                        <textarea
                          rows={2}
                          value={editingRuleDraft.messageFa}
                          onChange={(e) => setEditingRuleDraft({ ...editingRuleDraft, messageFa: e.target.value })}
                          className="w-full p-2 rounded-xl border border-slate-300 bg-white text-xs"
                        />
                        <button
                          onClick={async () => {
                            try {
                              const updated = await updateControlRuleApi(rule.id, editingRuleDraft);
                              setControlRules((prev) => prev.map((r) => (r.id === rule.id ? updated : r)));
                              setEditingRuleId(null);
                            } catch (e: unknown) {
                              setFeedbackBanner({
                                type: 'error',
                                message: e instanceof Error ? e.message : 'خطا در ذخیره قاعده',
                              });
                            }
                          }}
                          className="px-4 py-1.5 rounded-xl bg-indigo-600 text-white font-bold text-[11px] cursor-pointer"
                        >
                          ذخیره قاعده
                        </button>
                      </div>
                    ) : (
                      <>
                        <h3 className="font-black text-xs text-slate-900">{rule.title}</h3>
                        <p className="text-[11px] text-slate-700">{rule.messageFa}</p>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 5: AUDIT LOG INSPECTOR (audit_log) */}
      {/* ========================================================= */}
      {isAuditModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b pb-3">
              <div className="flex items-center gap-2">
                <History className="w-5 h-5 text-slate-700" />
                <h2 className="text-base font-black text-slate-900">
                  گزارش ممیزی تغییرات اقدامات اصلاحی (جدول audit_log)
                </h2>
              </div>
              <button
                onClick={() => setIsAuditModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm"
              >
                ✕
              </button>
            </div>

            {auditLogs.length === 0 ? (
              <div className="p-8 text-center text-slate-500 text-xs">
                هنوز رویدادی در لاگ ممیزی ثبت نشده است.
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                {auditLogs.map((log) => (
                  <div key={log.id} className="p-3 bg-white hover:bg-slate-50 text-[11px] space-y-1">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-black text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded">
                          {log.action}
                        </span>
                        <span className="font-mono text-slate-600">
                          {log.entity} • {log.entityId}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-800 font-bold">
                          نقش: {log.actorRole}
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-800 font-mono">
                          origin: {log.origin}
                        </span>
                      </div>
                      <span className="font-mono text-[10px] text-slate-500">{log.createdAt}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 6: JOINT AGENT AI SUGGESTIONS & MCDM RANKING (Phase C) */}
      {/* ========================================================= */}
      {jointAiTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-indigo-600" />
                  <h2 className="text-base font-black text-slate-900">
                    پیشنهاد و رتبه‌بندی هوشمند برای عامل «{jointAiTarget.factorName}»
                  </h2>
                </div>
                <p className="text-[11px] text-slate-500">
                  پوشش گروهی: {jointAiTarget.totalMatchingRows.toLocaleString('fa-IR')} ردیف ریسک منطبق با فیلتر
                  {jointAiTarget.suggestedScope.scopeLabel
                    ? ` · دامنه پیشنهادی: ${jointAiTarget.suggestedScope.scopeLabel}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setJointAiTarget(null)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="flex items-center gap-1.5 p-1.5 rounded-2xl bg-slate-100 border border-slate-200 w-fit">
              <button
                type="button"
                onClick={() => setJointAiTab('suggestions')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  jointAiTab === 'suggestions'
                    ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                پیشنهاد
              </button>
              <button
                type="button"
                onClick={() => setJointAiTab('ranking')}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-colors ${
                  jointAiTab === 'ranking'
                    ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                رتبه‌بندی
              </button>
            </div>

            <SuggestionsAndMcdmPanel
              activeSection={jointAiTab}
              mode="agent_group"
              agentGroupParams={{
                factorName: jointAiTarget.factorName,
                category: jointAiTarget.category,
                filters: jointAiTarget.activeFilters,
              }}
              riskContext={{
                initialLevelRank: 4,
                initialScore: 4,
              }}
              onCreateActionFromSuggestion={(cand) => {
                const savedTarget = jointAiTarget;
                setJointAiTarget(null);
                handleTriggerJointAction(savedTarget, cand);
              }}
              onWeightsSaved={() => loadTopPriorities(topPriorityMethod)}
            />
          </div>
        </div>
      )}

      <LibraryAndDefaultsModal
        isOpen={isLibraryModalOpen}
        onClose={() => setIsLibraryModalOpen(false)}
      />

    </div>
  );
};
