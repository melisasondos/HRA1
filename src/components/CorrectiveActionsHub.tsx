import React, { useState, useEffect, useMemo } from 'react';
import { 
  TrendingDown, 
  CheckCircle2, 
  Clock, 
  AlertTriangle, 
  Search, 
  Plus, 
  Printer, 
  BookOpen, 
  Trash2, 
  RefreshCw,
  Sliders,
  SlidersHorizontal,
  MoreHorizontal,
  HelpCircle,
  FilterX,
  FileText,
  Save,
  RotateCcw,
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
  CorrectiveActionStatusCode,
  CorrectiveActionsDeepLink,
  McdmCriterionKey,
  McdmWeightsConfig,
  RiskMapResponse,
  RiskRowDetailResponse,
  TopPriorityMethod,
  TopPriorityRiskResponse
} from '../types';
import {
  AgentGroupsQueryFilters,
  CorrectiveActionApiError,
  CreateCorrectiveActionRequest,
  fetchCorrectiveActions,
  createCorrectiveActionApi,
  updateCorrectiveActionApi,
  transitionCorrectiveActionApi,
  recordResidualRiskApi,
  deleteCorrectiveActionApi,
  fetchControlRulesApi,
  updateControlRuleApi,
  fetchCorrectiveAuditLogsApi,
  fetchRiskMapApi,
  fetchTopPriorityRiskRowsApi,
  fetchAgentRiskGroupsApi,
  fetchRiskRowDetailApi,
  fetchMcdmWeightsApi,
  updateMcdmWeightsApi
} from '../services/storageService';
import { getInMemoryAuthToken, getStoredSession } from '../services/authService';
import {
  DEFAULT_MCDM_WEIGHTS,
  MCDM_CRITERIA_META,
  normalizeMcdmWeights,
} from '../services/mcdmEngine';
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
  CreateCorrectiveActionModal,
  type CreateModalEntryContext,
} from './corrective-actions/CreateCorrectiveActionModal';
import {
  BOOK_16_CHAPTERS_CORPUS
} from '../services/offlineAiHraEngine';

const CONTROL_LEVEL_OPTIONS: ReadonlyArray<{
  code: ControlHierarchyCode;
  labelFa: ControlHierarchyType;
  shortLabelFa: string;
  dropdownLabel: string;
}> = [
  {
    code: 'eliminate',
    labelFa: 'حذف خطر (Elimination)',
    shortLabelFa: 'حذف خطر',
    dropdownLabel: '۱. حذف خطر (Elimination - اثربخشی ۱۰۰٪)',
  },
  {
    code: 'substitute',
    labelFa: 'جایگزینی (Substitution)',
    shortLabelFa: 'جایگزینی',
    dropdownLabel: '۲. جایگزینی (Substitution - اثربخشی ۹۰٪)',
  },
  {
    code: 'engineering',
    labelFa: 'کنترل‌های مهندسی و فنی (Engineering)',
    shortLabelFa: 'کنترل مهندسی',
    dropdownLabel: '۳. کنترل‌های مهندسی و فنی (Engineering - اثربخشی ۸۰٪)',
  },
  {
    code: 'administrative',
    labelFa: 'کنترل‌های مدیریتی و اجرایی (Administrative)',
    shortLabelFa: 'کنترل مدیریتی',
    dropdownLabel: '۴. کنترل‌های مدیریتی و اجرایی (Administrative - اثربخشی ۵۰٪)',
  },
  {
    code: 'ppe',
    labelFa: 'تجهیزات حفاظت فردی (PPE)',
    shortLabelFa: 'تجهیزات حفاظت فردی',
    dropdownLabel: '۵. تجهیزات حفاظت فردی (PPE - اثربخشی ۳۰٪)',
  },
  {
    code: 'monitoring',
    labelFa: 'پایش و اندازه‌گیری (Monitoring)',
    shortLabelFa: 'پایش و اندازه‌گیری',
    dropdownLabel: '۶. پایش و اندازه‌گیری (Monitoring)',
  },
];

const ALLOWED_WEIGHT_EDITOR_ROLES = new Set([
  'admin',
  'hse_manager',
  'occupational_hygienist',
]);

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
    score >= 5
      ? 'خیلی بالا'
      : score === 4
      ? 'بالا'
      : score === 3
      ? 'متوسط'
      : score === 2
      ? 'پایین'
      : 'ناچیز';
  return { score, alarpWarning: score > 2, levelLabelFa };
}

interface CorrectiveActionsHubProps {
  deepLink?: CorrectiveActionsDeepLink | null;
}

export const CorrectiveActionsHub: React.FC<CorrectiveActionsHubProps> = ({
  deepLink,
}) => {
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

  // Modals & Popovers
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [addModalContext, setAddModalContext] = useState<CreateModalEntryContext | null>(null);
  const [isStandardsModalOpen, setIsStandardsModalOpen] = useState(false);
  const [isRulesModalOpen, setIsRulesModalOpen] = useState(false);
  const [isAuditModalOpen, setIsAuditModalOpen] = useState(false);
  const [isLibraryModalOpen, setIsLibraryModalOpen] = useState(false);
  const [isWeightsModalOpen, setIsWeightsModalOpen] = useState(false);
  const [isMoreMenuOpen, setIsMoreMenuOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isMoreFiltersOpen, setIsMoreFiltersOpen] = useState(false);

  const moreMenuRef = React.useRef<HTMLDivElement | null>(null);
  const helpPopoverRef = React.useRef<HTMLDivElement | null>(null);

  // Ranking Weights Modal State (for authorized roles)
  const sessionUser = getStoredSession();
  const canEditWeights = Boolean(
    sessionUser && ALLOWED_WEIGHT_EDITOR_ROLES.has(sessionUser.roleKey)
  );
  const [weightsConfig, setWeightsConfig] = useState<McdmWeightsConfig | null>(null);
  const [draftWeights, setDraftWeights] = useState<Record<McdmCriterionKey, number>>(
    DEFAULT_MCDM_WEIGHTS
  );
  const [isLoadingWeights, setIsLoadingWeights] = useState(false);
  const [isSavingWeights, setIsSavingWeights] = useState(false);
  const [weightsModalFeedback, setWeightsModalFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  // Phase B State: Risk Map, Top 10 Priorities, Agent Groups, Risk Row Detail, Joint Action
  const [riskMap, setRiskMap] = useState<RiskMapResponse | null>(null);
  const [isLoadingRiskMap, setIsLoadingRiskMap] = useState(false);
  const [highRiskWithoutActionCount, setHighRiskWithoutActionCount] = useState<number | null>(null);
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
  const [jointAiTarget, setJointAiTarget] = useState<JointActionTriggerPayload | null>(null);
  const [jointAiTab, setJointAiTab] = useState<'suggestions' | 'ranking'>('suggestions');
  const riskMapSectionRef = React.useRef<HTMLDivElement | null>(null);
  const topPrioritiesSectionRef = React.useRef<HTMLDivElement | null>(null);
  const agentGroupsSectionRef = React.useRef<HTMLDivElement | null>(null);
  const actionsListSectionRef = React.useRef<HTMLDivElement | null>(null);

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

  const loadHighRiskWithoutActionCount = async () => {
    if (!getInMemoryAuthToken()) return;
    try {
      const res = await fetchAgentRiskGroupsApi({
        riskLevel: 'high',
        withoutActionOnly: true,
        page: 1,
        pageSize: 5,
      });
      setHighRiskWithoutActionCount(res.totalMatchingRows);
    } catch (e) {
      if (e instanceof CorrectiveActionApiError && e.status === 401) return;
      console.error('Failed to load high risk without action count:', e);
    }
  };

  const refreshPhaseBViews = async (activeDetailId?: number | null) => {
    setAgentGroupsRefreshKey((k) => k + 1);
    await Promise.all([
      loadTopPriorities(topPriorityMethod),
      loadRiskMap(),
      loadHighRiskWithoutActionCount(),
    ]);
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

  const openWeightsModal = async () => {
    setIsWeightsModalOpen(true);
    setWeightsModalFeedback(null);
    setIsLoadingWeights(true);
    try {
      const cfg = await fetchMcdmWeightsApi();
      setWeightsConfig(cfg);
      setDraftWeights(cfg.weights);
    } catch (e: unknown) {
      setWeightsModalFeedback({
        type: 'error',
        message: e instanceof Error ? e.message : 'خطا در دریافت وزن‌های رتبه‌بندی',
      });
    } finally {
      setIsLoadingWeights(false);
    }
  };

  useEffect(() => {
    if (!getInMemoryAuthToken()) return;
    loadActions();
    loadRiskMap();
    loadTopPriorities();
    loadHighRiskWithoutActionCount();
  }, []);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (isMoreMenuOpen && moreMenuRef.current && !moreMenuRef.current.contains(target)) {
        setIsMoreMenuOpen(false);
      }
      if (isHelpOpen && helpPopoverRef.current && !helpPopoverRef.current.contains(target)) {
        setIsHelpOpen(false);
      }
    };
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsMoreMenuOpen(false);
        setIsHelpOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutsideClick);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleOutsideClick);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isMoreMenuOpen, isHelpOpen]);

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

  useEffect(() => {
    if (!deepLink) return;
    setSelectedRiskRowId(null);
    setSelectedRiskRowDetail(null);

    if (deepLink.target === 'library') {
      setIsLibraryModalOpen(true);
      return;
    }
    if (deepLink.target === 'rules') {
      setIsRulesModalOpen(true);
      return;
    }
    if (deepLink.target === 'create') {
      setAddModalContext({ mode: 'create_unlocked' });
      setIsAddModalOpen(true);
      return;
    }

    if (deepLink.target === 'agent-groups') {
      setActiveMapFilter(null);
      setAgentFilters((prev) => ({
        ...prev,
        riskLevel: deepLink.riskLevel || 'all',
        search: deepLink.search !== undefined ? deepLink.search : undefined,
        withoutActionOnly: deepLink.withoutActionOnly,
        complexId: deepLink.complexId,
        page: 1,
      }));
      window.setTimeout(() => {
        agentGroupsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
      return;
    }

    if (deepLink.target === 'actions-list') {
      if (deepLink.actionStatus) {
        setSelectedStatus(deepLink.actionStatus);
      }
      window.setTimeout(() => {
        actionsListSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
      return;
    }

    if (deepLink.target === 'top-priorities') {
      window.setTimeout(() => {
        topPrioritiesSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
      return;
    }

    if (deepLink.target === 'risk-map') {
      if (deepLink.complexId) {
        setAgentFilters((prev) => ({
          ...prev,
          complexId: deepLink.complexId,
          page: 1,
        }));
      }
      window.setTimeout(() => {
        riskMapSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    }
  }, [deepLink?.nonce]);

  const openCreateModal = () => {
    setAddModalContext({ mode: 'create_unlocked' });
    setIsAddModalOpen(true);
  };

  const openCreateModalForRiskRow = (
    detail: RiskRowDetailResponse,
    prefillSuggestion?: ActionSuggestionCandidate
  ) => {
    setAddModalContext({
      mode: 'create_risk_row',
      detail,
      prefillSuggestion,
    });
    setIsAddModalOpen(true);
  };

  const handleTriggerJointAction = (
    payload: JointActionTriggerPayload,
    prefillSuggestion?: ActionSuggestionCandidate
  ) => {
    setAddModalContext({
      mode: 'create_agent_group',
      jointPayload: payload,
      prefillSuggestion,
    });
    setIsAddModalOpen(true);
  };

  const openEditModal = (action: CorrectiveActionItem) => {
    setAddModalContext({
      mode: 'edit',
      action,
    });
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

  // Submit Create or Edit Action in PostgreSQL
  const handleManualSubmit = async (
    payload: CreateCorrectiveActionRequest,
    editingId: string | null
  ) => {
    setFeedbackBanner(null);
    if (editingId) {
      const updated = await updateCorrectiveActionApi(editingId, payload);
      setActions((prev) => prev.map((a) => (a.id === editingId ? updated : a)));
      setFeedbackBanner({
        type: 'success',
        message: `اقدام اصلاحی ${editingId} با موفقیت بروزرسانی شد.`,
      });
    } else {
      const created = await createCorrectiveActionApi({
        ...payload,
        statusCode: 'proposed',
      });
      setActions((prev) => [created, ...prev]);
      const linkedCount = created.links?.length || 0;
      setFeedbackBanner({
        type: 'success',
        message: `اقدام اصلاحی ${created.id} با وضعیت «پیشنهادی»${
          linkedCount > 0 ? ` و اتصال به ${linkedCount.toLocaleString('fa-IR')} ردیف ریسک` : ''
        } و مهلت خودکار ${created.dueDateAuto || '—'} ثبت شد.`,
      });
    }
    setIsAddModalOpen(false);
    setAddModalContext(null);
    refreshPhaseBViews();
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

  // Compact KPI Metrics (Ordered by Priority)
  const pendingApprovalCount = actions.filter(
    (a) => (a.statusCode || 'proposed') === 'proposed' || (!a.statusCode && a.status === 'پیشنهادی')
  ).length;
  const inProgressCount = actions.filter(
    (a) => a.statusCode === 'in_progress' || a.status === 'در حال اجرا'
  ).length;
  const completedCount = actions.filter(
    (a) => a.statusCode === 'done' || a.status === 'انجام‌شده' || a.status === 'تکمیل‌شده'
  ).length;

  const doneWithResidualActions = useMemo(
    () =>
      actions.filter(
        (a) =>
          (a.statusCode === 'done' || a.status === 'انجام‌شده' || a.status === 'تکمیل‌شده') &&
          Array.isArray(a.residualRisks) &&
          a.residualRisks.length > 0
      ),
    [actions]
  );

  const avgDoneEffectiveness = useMemo(() => {
    if (doneWithResidualActions.length === 0) return null;
    const sum = doneWithResidualActions.reduce((acc, a) => {
      const initialR = a.links?.[0]?.initialScore ?? null;
      const latestResScore = a.residualRisks?.[0]?.score ?? null;
      if (initialR && initialR > 0 && latestResScore !== null && latestResScore !== undefined) {
        const pct = Math.max(
          0,
          Math.min(100, Math.round(((initialR - latestResScore) / initialR) * 100))
        );
        return acc + pct;
      }
      return acc + (a.riskReductionPercent || 0);
    }, 0);
    return Math.round(sum / doneWithResidualActions.length);
  }, [doneWithResidualActions]);

  const normalizedModalWeights = useMemo(
    () => normalizeMcdmWeights(draftWeights),
    [draftWeights]
  );

  const hasActiveToolbarFilters =
    searchTerm.trim() !== '' ||
    selectedStatus !== 'all' ||
    selectedControlLevel !== 'all' ||
    selectedChapter !== 'all';

  const activeToolbarFilterLabels = useMemo(() => {
    const labels: string[] = [];
    if (searchTerm.trim() !== '') {
      labels.push(`جست‌وجو: «${searchTerm.trim()}»`);
    }
    if (selectedStatus !== 'all') {
      const statusFa =
        STATUS_LABELS_FA[selectedStatus as CorrectiveActionStatusCode] || selectedStatus;
      labels.push(`وضعیت: ${statusFa}`);
    }
    if (selectedControlLevel !== 'all') {
      const lvl = CONTROL_LEVEL_OPTIONS.find((o) => o.labelFa === selectedControlLevel);
      labels.push(`سطح کنترل: ${lvl?.shortLabelFa || selectedControlLevel}`);
    }
    if (selectedChapter !== 'all') {
      labels.push(
        selectedChapter === 0
          ? 'فصل: خارج از کتاب'
          : `فصل ${selectedChapter.toLocaleString('fa-IR')}`
      );
    }
    return labels;
  }, [searchTerm, selectedStatus, selectedControlLevel, selectedChapter]);

  const handleClearToolbarFilters = () => {
    setSearchTerm('');
    setSelectedStatus('all');
    setSelectedControlLevel('all');
    setSelectedChapter('all');
  };

  const handleFilterHighRiskWithoutAction = () => {
    setSelectedRiskRowId(null);
    setSelectedRiskRowDetail(null);
    setActiveMapFilter(null);
    setAgentFilters((prev) => ({
      ...prev,
      riskLevel: 'high',
      withoutActionOnly: true,
      page: 1,
    }));
    window.setTimeout(() => {
      agentGroupsSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 50);
  };

  const isHighRiskWithoutActionActive =
    agentFilters.riskLevel === 'high' && Boolean(agentFilters.withoutActionOnly);

  return (
    <div className="space-y-4 animate-fadeIn pb-12 text-right text-xs overflow-x-clip">
      {/* 1) Compact One-Line Light Header */}
      <header className="bg-white rounded-2xl border border-slate-200 px-4 py-3.5 sm:px-5 sm:py-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          {/* Right Side: Title + Help (?) Popover + 1-line Subtitle */}
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 relative" ref={helpPopoverRef}>
              <h1 className="text-base sm:text-lg font-black text-slate-900 leading-tight">
                اقدامات اصلاحی
              </h1>
              <button
                type="button"
                onClick={() => setIsHelpOpen((prev) => !prev)}
                aria-expanded={isHelpOpen}
                aria-label="راهنمای صفحه اقدامات اصلاحی"
                title="راهنمای صفحه"
                className="w-6 h-6 rounded-full border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 hover:text-slate-900 flex items-center justify-center transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <HelpCircle className="w-3.5 h-3.5" />
              </button>

              {isHelpOpen && (
                <div
                  role="dialog"
                  aria-label="راهنمای صفحه اقدامات اصلاحی"
                  className="absolute right-0 top-full mt-2 z-40 w-72 sm:w-80 p-3 rounded-xl bg-white border border-slate-200 shadow-lg text-[11px] text-slate-700 leading-relaxed"
                >
                  اقدام‌های پیشنهادی پس از بررسی قواعد کنترلی و تأیید کارشناس وارد اجرا می‌شوند؛ پس از تکمیل، ریسک باقی‌مانده برای کنترل اثربخشی ثبت می‌گردد.
                </div>
              )}
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              اولویت‌بندی و پیگیری اقدامات کنترل ریسک بهداشت حرفه‌ای و ارگونومی
            </p>
          </div>

          {/* Left Side: Primary Green Action Button + More Menu */}
          <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
            <button
              type="button"
              onClick={openCreateModal}
              className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-xs shadow-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>ثبت اقدام جدید</span>
            </button>

            <div className="relative" ref={moreMenuRef}>
              <button
                type="button"
                onClick={() => setIsMoreMenuOpen((prev) => !prev)}
                aria-expanded={isMoreMenuOpen}
                aria-haspopup="menu"
                className="flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              >
                <MoreHorizontal className="w-4 h-4 shrink-0" />
                <span>بیشتر</span>
              </button>

              {isMoreMenuOpen && (
                <div
                  role="menu"
                  className="absolute left-0 top-full mt-2 z-40 w-56 rounded-xl bg-white border border-slate-200 shadow-lg py-1.5 text-xs text-slate-800"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      loadRules();
                      setIsRulesModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-right hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>قواعد کنترلی</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      setIsLibraryModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-right hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <Sliders className="w-4 h-4 text-cyan-700 shrink-0" />
                    <span>کتابخانه‌ی اقدامات</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      setIsStandardsModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-right hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <BookOpen className="w-4 h-4 text-indigo-600 shrink-0" />
                    <span>مرجع کتاب</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      loadAuditLogs();
                      setIsAuditModalOpen(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-right hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <History className="w-4 h-4 text-slate-600 shrink-0" />
                    <span>لاگ ممیزی</span>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setIsMoreMenuOpen(false);
                      window.print();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-right hover:bg-slate-50 font-medium cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-slate-600 shrink-0" />
                    <span>گزارش ممیزی (چاپ)</span>
                  </button>

                  {canEditWeights && (
                    <>
                      <div className="my-1 border-t border-slate-100" />
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setIsMoreMenuOpen(false);
                          openWeightsModal();
                        }}
                        className="w-full flex items-center gap-2.5 px-3.5 py-2 text-right hover:bg-slate-50 font-medium cursor-pointer"
                      >
                        <SlidersHorizontal className="w-4 h-4 text-indigo-600 shrink-0" />
                        <span>تنظیم وزن‌های رتبه‌بندی</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      {/* 2) Compact Stat Cards Row (Light Surface, Ordered by Importance) */}
      <div
        className={
          avgDoneEffectiveness !== null
            ? 'grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5'
            : 'grid grid-cols-2 lg:grid-cols-4 gap-2.5'
        }
      >
        <button
          type="button"
          onClick={handleFilterHighRiskWithoutAction}
          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-right transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
            isHighRiskWithoutActionActive
              ? 'bg-rose-50 border-rose-400 ring-1 ring-rose-300'
              : 'bg-rose-50/70 border-rose-200 hover:bg-rose-50'
          }`}
          title="کلیک برای فیلتر فهرست روی ریسک بالا و خیلی بالا بدون اقدام"
        >
          <div className="min-w-0 space-y-0.5">
            <span className="text-[11px] font-bold text-rose-900 block leading-snug">
              ریسک سطح ۴ و ۵ بدون اقدام
            </span>
            <span className="text-[10px] text-rose-700 block">
              فیلتر نیازمند اقدام
            </span>
          </div>
          <span className="text-lg font-black text-rose-700 tabular-nums shrink-0">
            {highRiskWithoutActionCount !== null
              ? highRiskWithoutActionCount.toLocaleString('fa-IR')
              : '—'}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setSelectedStatus((prev) => (prev === 'proposed' ? 'all' : 'proposed'))
          }
          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-right transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
            selectedStatus === 'proposed'
              ? 'bg-amber-50/70 border-amber-300'
              : 'bg-white border-slate-200 hover:bg-slate-50'
          }`}
        >
          <span className="text-[11px] font-bold text-slate-700 leading-snug">
            در انتظار تأیید
          </span>
          <span className="text-lg font-black text-amber-700 tabular-nums shrink-0">
            {pendingApprovalCount.toLocaleString('fa-IR')}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setSelectedStatus((prev) => (prev === 'in_progress' ? 'all' : 'in_progress'))
          }
          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-right transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
            selectedStatus === 'in_progress'
              ? 'bg-indigo-50/70 border-indigo-300'
              : 'bg-white border-slate-200 hover:bg-slate-50'
          }`}
        >
          <span className="text-[11px] font-bold text-slate-700 leading-snug">
            در حال اجرا
          </span>
          <span className="text-lg font-black text-indigo-700 tabular-nums shrink-0">
            {inProgressCount.toLocaleString('fa-IR')}
          </span>
        </button>

        <button
          type="button"
          onClick={() =>
            setSelectedStatus((prev) => (prev === 'done' ? 'all' : 'done'))
          }
          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border text-right transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${
            selectedStatus === 'done'
              ? 'bg-emerald-50/70 border-emerald-300'
              : 'bg-white border-slate-200 hover:bg-slate-50'
          }`}
        >
          <span className="text-[11px] font-bold text-slate-700 leading-snug">
            انجام‌شده
          </span>
          <span className="text-lg font-black text-emerald-700 tabular-nums shrink-0">
            {completedCount.toLocaleString('fa-IR')}
          </span>
        </button>

        {avgDoneEffectiveness !== null && (
          <div className="col-span-2 sm:col-span-1 flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl border border-slate-200 bg-white text-right">
            <span className="text-[11px] font-bold text-slate-700 leading-snug">
              میانگین اثربخشی کاهش ریسک
            </span>
            <span className="text-lg font-black text-emerald-700 tabular-nums shrink-0">
              {avgDoneEffectiveness.toLocaleString('fa-IR')}٪
            </span>
          </div>
        )}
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

      {/* 3) Single-Line Toolbar: Search + Refresh + Status + Control Level + More Filters */}
      <div className="bg-white rounded-2xl border border-slate-200 p-3 shadow-xs space-y-2.5">
        <div className="flex flex-col lg:flex-row lg:items-center gap-2">
          {/* Search Input (wider) + Refresh Icon Button */}
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="جست‌وجو در عنوان اقدام، منبع مواجهه، واحد یا شرح..."
                aria-label="جست‌وجو در اقدامات اصلاحی"
                className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs font-medium text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
              />
            </div>

            <button
              type="button"
              onClick={() => {
                loadActions();
                loadHighRiskWithoutActionCount();
              }}
              disabled={isLoading}
              aria-label="تازه‌سازی"
              title="تازه‌سازی فهرست"
              className="p-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-600 transition-colors cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>

          {/* Inline Filters + More Filter Toggle */}
          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 shrink-0">
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              aria-label="فیلتر وضعیت"
              className="w-full sm:w-36 py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
            >
              <option value="all">وضعیت: همه</option>
              <option value="proposed">پیشنهادی</option>
              <option value="approved">تأییدشده</option>
              <option value="in_progress">در حال اجرا</option>
              <option value="done">انجام‌شده</option>
              <option value="rejected">تأییدنشده</option>
            </select>

            <select
              value={selectedControlLevel}
              onChange={(e) => setSelectedControlLevel(e.target.value as ControlHierarchyType | 'all')}
              aria-label="فیلتر سطح کنترل"
              className="w-full sm:w-44 py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
            >
              <option value="all">سطح کنترل: همه</option>
              {CONTROL_LEVEL_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.labelFa}>
                  {opt.shortLabelFa}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setIsMoreFiltersOpen((prev) => !prev)}
              aria-expanded={isMoreFiltersOpen}
              className={`col-span-2 sm:col-span-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isMoreFiltersOpen || selectedChapter !== 'all'
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-900'
                  : 'border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
              <span>فیلتر بیشتر</span>
            </button>
          </div>
        </div>

        {/* Collapsible More Filters Drawer (Closed by Default): Reference Book Chapter */}
        {isMoreFiltersOpen && (
          <div className="pt-2.5 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center gap-2 text-xs">
            <label
              htmlFor="chapter-filter-select"
              className="text-slate-600 font-bold shrink-0"
            >
              فصل کتاب مرجع:
            </label>
            <select
              id="chapter-filter-select"
              value={selectedChapter}
              onChange={(e) =>
                setSelectedChapter(e.target.value === 'all' ? 'all' : Number(e.target.value))
              }
              className="w-full sm:max-w-md py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800 text-xs"
            >
              <option value="all">همه فصول کتاب مرجع</option>
              <option value="0">خارج از کتاب (مرجع استاندارد سازمانی)</option>
              <option value="1">فصل ۱: روش نیمه کمی سنگاپور (MOM)</option>
              <option value="2">فصل ۲: خطرات بهداشتی مواد شیمیایی (COSHH)</option>
              <option value="3">فصل ۳: روش شیمیایی استرالیا</option>
              <option value="4">فصل ۴: روش فازی شیمیایی</option>
              <option value="5">فصل ۵: روش کمی سرطان و نسبت خطر</option>
              <option value="6">فصل ۶: ارزیابی ریسک تنش حرارتی (WBGT)</option>
              <option value="7">فصل ۷: ارزیابی ارتعاش دست-بازو و کل بدن</option>
              <option value="8">فصل ۸: ارزیابی صدای صنعتی</option>
              <option value="9">فصل ۹: معادله بلند کردن بار نایوش (NIOSH)</option>
              <option value="10">فصل ۱۰: روش ارگونومی REBA</option>
              <option value="11">فصل ۱۱: روش ارگونومی RULA</option>
              <option value="12">فصل ۱۲: روش سریع QEC</option>
              <option value="13">فصل ۱۳: عوامل بیولوژیکی و لژیونلا</option>
              <option value="14">فصل ۱۴: استرس شغلی و روانی-اجتماعی</option>
              <option value="15">فصل ۱۵: روش جامع COHRA</option>
              <option value="16">فصل ۱۶: خطای انسانی و ارزیابی قابلیت اطمینان</option>
            </select>
          </div>
        )}

        {/* Active Filter Indicator + Clear Filter */}
        {hasActiveToolbarFilters && (
          <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <div className="flex flex-wrap items-center gap-1.5 text-slate-600">
              <span className="font-bold text-indigo-800">فیلتر فعال:</span>
              {activeToolbarFilterLabels.map((lbl, idx) => (
                <React.Fragment key={lbl}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span className="text-slate-800 font-medium">{lbl}</span>
                </React.Fragment>
              ))}
            </div>
            <button
              type="button"
              onClick={handleClearToolbarFilters}
              className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold cursor-pointer whitespace-nowrap"
            >
              <FilterX className="w-3.5 h-3.5" />
              <span>پاک کردن فیلتر</span>
            </button>
          </div>
        )}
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
          <div ref={riskMapSectionRef}>
            <RiskMapGrid
              riskMap={riskMap}
              isLoading={isLoadingRiskMap}
              activeFilter={activeMapFilter}
              onSelectFilter={handleSelectRiskMapFilter}
              onClearFilter={handleClearMapFilter}
            />
          </div>

          {/* Phase B-3 + Phase C: Top 10 Priorities Queue (Simple default / Experimental MCDM toggle) */}
          <div ref={topPrioritiesSectionRef}>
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
          </div>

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
          <div ref={actionsListSectionRef} className="flex flex-wrap items-center justify-between gap-2 pt-2">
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
      {/* MODAL 1: RANKING WEIGHTS SETTINGS (Authorized Roles Only) */}
      {/* ========================================================= */}
      {isWeightsModalOpen && canEditWeights && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-2xl max-w-2xl w-full p-5 sm:p-6 shadow-xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5 text-indigo-600" />
                <h2 className="text-base font-black text-slate-900">
                  تنظیم وزن‌های رتبه‌بندی
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsWeightsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {isLoadingWeights ? (
              <div className="p-6 text-center text-slate-500 text-xs">
                در حال بارگذاری وزن معیارها...
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>وزن ۶ معیار تصمیم‌گیری (مجموع وزن‌ها به‌صورت خودکار روی ۱۰۰٪ تنظیم می‌شود):</span>
                  {weightsConfig?.updatedByRole && (
                    <span className="font-mono text-slate-500">
                      آخرین ذخیره: {weightsConfig.updatedByRole}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {MCDM_CRITERIA_META.map((meta) => {
                    const weightVal = normalizedModalWeights[meta.key] ?? 0;
                    const pct = Math.round(weightVal * 100);
                    return (
                      <div
                        key={meta.key}
                        className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span className="font-bold text-slate-800">{meta.labelFa}</span>
                          <span className="font-mono font-black text-indigo-700 tabular-nums">
                            {pct.toLocaleString('fa-IR')}٪
                          </span>
                        </div>
                        <input
                          type="range"
                          min={0}
                          max={80}
                          step={1}
                          value={pct}
                          onChange={(e) => {
                            setWeightsModalFeedback(null);
                            const clamped = Math.max(0, Math.min(100, Number(e.target.value))) / 100;
                            setDraftWeights(
                              normalizeMcdmWeights({ ...draftWeights, [meta.key]: clamped })
                            );
                          }}
                          className="w-full accent-indigo-600 cursor-pointer"
                          aria-label={meta.labelFa}
                        />
                        <span className="text-[10px] text-slate-500 block">
                          {meta.direction === 'cost' ? 'معیار هزینه (کمتر بهتر)' : 'معیار سود (بیشتر بهتر)'}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {weightsModalFeedback && (
                  <div
                    className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 ${
                      weightsModalFeedback.type === 'success'
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                        : 'bg-rose-50 border-rose-200 text-rose-900'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                    <span>{weightsModalFeedback.message}</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-slate-100">
                  <button
                    type="button"
                    onClick={() => {
                      setDraftWeights({ ...DEFAULT_MCDM_WEIGHTS });
                      setWeightsModalFeedback(null);
                    }}
                    className="flex items-center gap-1 px-3 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>بازنشانی پیش‌فرض</span>
                  </button>
                  <button
                    type="button"
                    disabled={isSavingWeights}
                    onClick={async () => {
                      setIsSavingWeights(true);
                      setWeightsModalFeedback(null);
                      try {
                        const updated = await updateMcdmWeightsApi(normalizedModalWeights);
                        setWeightsConfig(updated);
                        setDraftWeights(updated.weights);
                        setWeightsModalFeedback({
                          type: 'success',
                          message: 'وزن معیارها ذخیره شد و در لاگ ممیزی ثبت گردید.',
                        });
                        loadTopPriorities(topPriorityMethod);
                      } catch (e: unknown) {
                        setWeightsModalFeedback({
                          type: 'error',
                          message: e instanceof Error ? e.message : 'خطا در ذخیره وزن معیارها',
                        });
                      } finally {
                        setIsSavingWeights(false);
                      }
                    }}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingWeights ? 'در حال ذخیره...' : 'ذخیره وزن‌ها'}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 2: RISK-FIRST CREATE / EDIT ACTION */}
      {/* ========================================================= */}
      <CreateCorrectiveActionModal
        isOpen={isAddModalOpen}
        context={addModalContext}
        onClose={() => {
          setIsAddModalOpen(false);
          setAddModalContext(null);
        }}
        onSubmitAction={handleManualSubmit}
      />

      {/* ========================================================= */}
      {/* MODAL 3: BOOK REFERENCE (16 CHAPTERS) */}
      {/* ========================================================= */}
      {isStandardsModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div className="flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-indigo-700" />
                <h2 className="text-base font-black text-slate-900">
                  مرجع کتاب — استانداردها و معادلات ۱۶ فصل بهداشت حرفه‌ای و ارگونومی
                </h2>
              </div>
              <button
                onClick={() => setIsStandardsModalOpen(false)}
                className="text-slate-400 hover:text-slate-600 font-bold text-sm cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Chapter Browser List */}
            <div className="space-y-3">
              <h3 className="font-bold text-xs text-slate-800">
                فهرست روش‌ها و استانداردهای فصول ۱۶ گانه کتاب مرجع:
              </h3>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Object.values(BOOK_16_CHAPTERS_CORPUS).map((ch) => (
                  <div 
                    key={ch.chapterNumber}
                    className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 hover:bg-indigo-50/40 hover:border-indigo-200 transition-all space-y-2 text-[11px]"
                  >
                    <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                      <span className="font-black text-slate-900">
                        فصل {ch.chapterNumber.toLocaleString('fa-IR')}: {ch.title}
                      </span>
                      <span className="text-[10px] text-slate-500 font-bold tabular-nums">
                        {ch.decisionRuleCount.toLocaleString('fa-IR')} قاعده
                      </span>
                    </div>

                    <div className="space-y-1">
                      <div>
                        <span className="text-slate-500 font-bold block text-[10px]">روش ارزیابی:</span>
                        <span className="text-indigo-950 font-semibold">{ch.primaryMethod}</span>
                      </div>
                      <div>
                        <span className="text-slate-500 font-bold block text-[10px]">معادله یا الگوریتم:</span>
                        <code className="text-slate-900 bg-white px-2 py-0.5 rounded border border-slate-200 block dir-ltr text-left font-mono text-[10px]">
                          {ch.quantitativeFormula}
                        </code>
                      </div>
                      <div className="text-[10px] text-slate-600">
                        آستانه پذیرش: <strong className="text-emerald-700">{ch.acceptableThreshold}</strong>
                      </div>
                    </div>

                    <div className="pt-1.5 border-t border-slate-200 text-[10px] text-slate-500">
                      تمرکز کنترل: <strong>{ch.hierarchyFocus.split('/')[0]}</strong>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end pt-3 border-t border-slate-200">
              <button
                onClick={() => setIsStandardsModalOpen(false)}
                className="px-5 py-2 rounded-xl bg-slate-900 text-white font-bold text-xs cursor-pointer"
              >
                بستن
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
      {/* MODAL 6: JOINT AGENT SUGGESTIONS & RANKING */}
      {/* ========================================================= */}
      {jointAiTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-fadeIn">
          <div className="bg-white rounded-3xl max-w-4xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 pb-3">
              <div className="space-y-0.5">
                <div className="flex items-center gap-2">
                  <FileText className="w-5 h-5 text-indigo-600" />
                  <h2 className="text-base font-black text-slate-900">
                    پیشنهاد اقدام و رتبه‌بندی برای عامل «{jointAiTarget.factorName}»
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
