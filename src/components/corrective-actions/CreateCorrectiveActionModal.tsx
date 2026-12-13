import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  Info,
  Lock,
  Minus,
  Plus,
  Search,
  X,
} from 'lucide-react';
import type {
  ActionSuggestionCandidate,
  ControlActionAgentRecord,
  ControlActionLibraryItem,
  ControlHierarchyCode,
  ControlHierarchyType,
  ControlLevelReductionDefaultItem,
  CorrectiveActionItem,
  CorrectiveActionScopeType,
  FiveHazardCategory,
  HazardCategory,
  RiskRowDetailResponse,
  RiskRowListItem,
} from '../../types';
import {
  computeExpectedResidualCohra,
  resolveInitialCohraDimensions,
} from '../../services/mcdmEngine';
import {
  fetchAgentGroupRowsApi,
  fetchAgentRiskGroupsApi,
  fetchControlActionAgentsApi,
  fetchControlActionLibraryApi,
  fetchControlLevelReductionDefaultsApi,
  type CreateCorrectiveActionRequest,
} from '../../services/storageService';
import type { JointActionTriggerPayload } from './AgentGroupedRiskList';

export type CreateModalEntryContext =
  | { mode: 'create_unlocked' }
  | {
      mode: 'create_risk_row';
      detail: RiskRowDetailResponse;
      prefillSuggestion?: ActionSuggestionCandidate;
    }
  | {
      mode: 'create_agent_group';
      jointPayload: JointActionTriggerPayload;
      prefillSuggestion?: ActionSuggestionCandidate;
    }
  | {
      mode: 'edit';
      action: CorrectiveActionItem;
    };

interface CreateCorrectiveActionModalProps {
  isOpen: boolean;
  context: CreateModalEntryContext | null;
  onClose: () => void;
  onSubmitAction: (
    payload: CreateCorrectiveActionRequest,
    editingActionId: string | null
  ) => Promise<void>;
}

const CONTROL_LEVEL_OPTIONS: ReadonlyArray<{
  code: ControlHierarchyCode;
  simpleLabelFa: string;
  canonicalLabelFa: ControlHierarchyType;
}> = [
  {
    code: 'eliminate',
    simpleLabelFa: 'حذف',
    canonicalLabelFa: 'حذف خطر (Elimination)',
  },
  {
    code: 'substitute',
    simpleLabelFa: 'جایگزینی',
    canonicalLabelFa: 'جایگزینی (Substitution)',
  },
  {
    code: 'engineering',
    simpleLabelFa: 'مهندسی',
    canonicalLabelFa: 'کنترل‌های مهندسی و فنی (Engineering)',
  },
  {
    code: 'administrative',
    simpleLabelFa: 'اداری',
    canonicalLabelFa: 'کنترل‌های مدیریتی و اجرایی (Administrative)',
  },
  {
    code: 'ppe',
    simpleLabelFa: 'حفاظت فردی',
    canonicalLabelFa: 'تجهیزات حفاظت فردی (PPE)',
  },
  {
    code: 'monitoring',
    simpleLabelFa: 'پایش',
    canonicalLabelFa: 'پایش و اندازه‌گیری (Monitoring)',
  },
];

const SIMPLE_CONTROL_LABEL_BY_CODE: Record<ControlHierarchyCode, string> = {
  eliminate: 'حذف',
  substitute: 'جایگزینی',
  engineering: 'مهندسی',
  administrative: 'اداری',
  ppe: 'حفاظت فردی',
  monitoring: 'پایش',
};

const HIERARCHY_SORT_ORDER: Record<ControlHierarchyCode, number> = {
  eliminate: 1,
  substitute: 2,
  engineering: 3,
  administrative: 4,
  ppe: 5,
  monitoring: 6,
};

const DEFAULT_ROLE_BY_CONTROL_LEVEL: Record<ControlHierarchyCode, string> = {
  eliminate: 'process_engineering',
  substitute: 'process_engineering',
  engineering: 'maintenance_engineering',
  administrative: 'unit_supervisor',
  ppe: 'hse_expert',
  monitoring: 'occupational_hygienist',
};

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

const BUILTIN_LEVEL_REDUCTIONS: Record<
  ControlHierarchyCode,
  { erReduction: number; hrReduction: number }
> = {
  eliminate: { erReduction: 4, hrReduction: 2 },
  substitute: { erReduction: 3, hrReduction: 2 },
  engineering: { erReduction: 2, hrReduction: 1 },
  administrative: { erReduction: 1, hrReduction: 0 },
  ppe: { erReduction: 1, hrReduction: 0 },
  monitoring: { erReduction: 1, hrReduction: 0 },
};

const GENERIC_AGENT_KEY_BY_CATEGORY: Record<FiveHazardCategory, string> = {
  physical: 'phys_gen',
  chemical: 'chem_gen',
  ergonomic: 'erg_gen',
  biological: 'bio_gen',
  psychosocial: 'psy_gen',
};

const CATEGORY_LABEL_FA: Record<FiveHazardCategory, string> = {
  physical: 'فیزیکی',
  chemical: 'شیمیایی',
  ergonomic: 'ارگونومیک',
  biological: 'زیستی',
  psychosocial: 'روانی',
};

const SCOPE_OPTIONS: ReadonlyArray<{ value: CorrectiveActionScopeType; labelFa: string }> = [
  { value: 'job', labelFa: 'شغل' },
  { value: 'unit', labelFa: 'واحد' },
  { value: 'complex', labelFa: 'مجتمع' },
];

function normalizeLibraryAgentName(val: string): string {
  return String(val || '')
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200c\u200e\u200f\s]/g, '')
    .replace(/[^\p{L}\p{N}]/gu, '')
    .toLowerCase();
}

function normalizeForCompare(val: string): string {
  return String(val || '')
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200c\u200e\u200f\s]/g, '')
    .toLowerCase();
}

function formatJobUnitLabel(jobTitle: string, unitName?: string | null): string {
  const j = (jobTitle || '').replace(/\s+/g, ' ').trim();
  const u = (unitName || '').replace(/\s+/g, ' ').trim();
  if (!u || normalizeForCompare(j) === normalizeForCompare(u)) {
    return j;
  }
  return `${j} — ${u}`;
}

function getRiskLevelFa(score: number): string {
  if (score >= 5) return 'خیلی بالا';
  if (score === 4) return 'بالا';
  if (score === 3) return 'متوسط';
  if (score === 2) return 'پایین';
  return 'ناچیز';
}

function getRiskBadgeTone(score: number | null): string {
  if (score === null) return 'text-slate-700 bg-slate-100 border-slate-300';
  if (score >= 5) return 'text-red-900 bg-red-50 border-red-300';
  if (score === 4) return 'text-orange-900 bg-orange-50 border-orange-300';
  if (score === 3) return 'text-amber-800 bg-amber-50 border-amber-200';
  return 'text-emerald-800 bg-emerald-50 border-emerald-200';
}

function getRowEffectiveScore(row: Pick<RiskRowListItem, 'initialEr' | 'initialHr' | 'initialScore' | 'initialLevelRank'>): number {
  return resolveInitialCohraDimensions({
    initialEr: row.initialEr,
    initialHr: row.initialHr,
    initialScore: row.initialScore,
    initialLevelRank: row.initialLevelRank,
  }).initialScore;
}

function computeClientAutoDuePreview(params: {
  rows: ReadonlyArray<RiskRowListItem>;
  controlLevelCode: ControlHierarchyCode;
}): { dueDays: number; isoDate: string; jalaliDate: string } {
  let maxRisk = 1;
  let anyAboveOel = false;

  for (const r of params.rows) {
    const score = Math.max(Number(r.initialScore) || 0, Number(r.initialLevelRank) || 1);
    if (score > maxRisk) maxRisk = score;
    if (
      r.measuredValue !== null &&
      r.measuredValue !== undefined &&
      r.oel !== null &&
      r.oel !== undefined &&
      Number(r.oel) > 0 &&
      Number(r.measuredValue) > Number(r.oel)
    ) {
      anyAboveOel = true;
    }
  }

  if (params.rows.length === 0) {
    maxRisk = 3;
  }

  const isHighRisk = maxRisk >= 4;
  const isEngOrHigher =
    params.controlLevelCode === 'eliminate' ||
    params.controlLevelCode === 'substitute' ||
    params.controlLevelCode === 'engineering';

  let days = isHighRisk ? (isEngOrHigher ? 90 : 30) : isEngOrHigher ? 120 : 60;
  if (anyAboveOel) {
    days = Math.min(days, 30);
  }

  const d = new Date();
  d.setUTCDate(d.getUTCDate() + days);
  const isoDate = d.toISOString().slice(0, 10);
  const jalaliDate = d.toLocaleDateString('fa-IR');
  return { dueDays: days, isoDate, jalaliDate };
}

function resolveLibraryAgentForFactor(
  factorName: string,
  rowCategory: FiveHazardCategory,
  agents: ReadonlyArray<ControlActionAgentRecord>
): ControlActionAgentRecord | null {
  if (agents.length === 0) return null;
  const normInput = normalizeLibraryAgentName(factorName);

  // 1. Exact normalized alias match (category-independent)
  if (normInput) {
    for (const ag of agents) {
      const candidates = [ag.canonicalName, ...ag.aliases];
      if (candidates.some((c) => normalizeLibraryAgentName(c) === normInput)) {
        return ag;
      }
    }
  }

  // 2. Substring inclusion match (>= 4 chars), preferring longest alias
  if (normInput.length >= 4) {
    let best: { agent: ControlActionAgentRecord; len: number; isContained: number } | null = null;
    for (const ag of agents) {
      const candidates = [ag.canonicalName, ...ag.aliases];
      for (const c of candidates) {
        const aliasNorm = normalizeLibraryAgentName(c);
        if (aliasNorm.length < 4) continue;
        if (normInput.includes(aliasNorm) || aliasNorm.includes(normInput)) {
          const isContained = normInput.includes(aliasNorm) ? 0 : 1;
          if (
            !best ||
            aliasNorm.length > best.len ||
            (aliasNorm.length === best.len && isContained < best.isContained)
          ) {
            best = { agent: ag, len: aliasNorm.length, isContained };
          }
        }
      }
    }
    if (best) return best.agent;
  }

  // 3. Generic fallback for category
  const genericKey = GENERIC_AGENT_KEY_BY_CATEGORY[rowCategory] || 'chem_gen';
  return agents.find((a) => a.key === genericKey) || null;
}

type FactorOption = {
  factorName: string;
  category: FiveHazardCategory;
  categoryLabelFa: string;
  totalCount: number;
};

type FieldErrors = {
  factor?: string;
  rows?: string;
  title?: string;
  responsibleRole?: string;
  submit?: string;
};

export const CreateCorrectiveActionModal: React.FC<CreateCorrectiveActionModalProps> = ({
  isOpen,
  context,
  onClose,
  onSubmitAction,
}) => {
  // Reference datasets loaded once per modal open
  const [factorOptions, setFactorOptions] = useState<FactorOption[]>([]);
  const [isLoadingFactors, setIsLoadingFactors] = useState(false);
  const [libraryAgents, setLibraryAgents] = useState<ControlActionAgentRecord[]>([]);
  const [libraryItems, setLibraryItems] = useState<ControlActionLibraryItem[]>([]);
  const [levelDefaults, setLevelDefaults] = useState<ControlLevelReductionDefaultItem[]>([]);

  // Section 1: Which risk?
  const [selectedFactor, setSelectedFactor] = useState<FactorOption | null>(null);
  const [factorSearch, setFactorSearch] = useState('');
  const [isFactorListOpen, setIsFactorListOpen] = useState(false);
  const factorPickerRef = useRef<HTMLDivElement | null>(null);

  const [scopeType, setScopeType] = useState<CorrectiveActionScopeType>('job');
  const [scopeId, setScopeId] = useState<string>('');
  const [factorRows, setFactorRows] = useState<RiskRowListItem[]>([]);
  const [isLoadingRows, setIsLoadingRows] = useState(false);
  const [rowSearch, setRowSearch] = useState('');
  const [selectedRowIds, setSelectedRowIds] = useState<number[]>([]);
  const [isScopeManuallyEdited, setIsScopeManuallyEdited] = useState(false);
  const rowsLoadSeqRef = useRef(0);

  // Section 2: What action?
  const [selectedLibraryCardId, setSelectedLibraryCardId] = useState<number | 'custom'>('custom');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [controlLevelCode, setControlLevelCode] = useState<ControlHierarchyCode>('engineering');
  const [refChapter, setRefChapter] = useState<number | null>(null);
  const [refChunkId, setRefChunkId] = useState<number | null>(null);
  const [refText, setRefText] = useState<string>('');
  const [actionErReduction, setActionErReduction] = useState<number>(2);
  const [actionHrReduction, setActionHrReduction] = useState<number>(1);
  const [hasCustomCardReduction, setHasCustomCardReduction] = useState(false);

  // Section 3: Who & By when?
  const [responsibleRole, setResponsibleRole] = useState<string>(
    DEFAULT_ROLE_BY_CONTROL_LEVEL.engineering
  );
  const [isRoleManuallyEdited, setIsRoleManuallyEdited] = useState(false);
  const [isManualDueMode, setIsManualDueMode] = useState(false);
  const [manualDueInput, setManualDueInput] = useState('');

  // Section 4: Predicted Residual Risk (ER', HR')
  const [erPrime, setErPrime] = useState<number>(2);
  const [hrPrime, setHrPrime] = useState<number>(2);
  const [isResidualManuallyEdited, setIsResidualManuallyEdited] = useState(false);
  const [isMultiLevelPopoverOpen, setIsMultiLevelPopoverOpen] = useState(false);
  const multiLevelPopoverRef = useRef<HTMLDivElement | null>(null);

  // Validation & Submit state
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const section1Ref = useRef<HTMLElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const isLockedMode =
    context?.mode === 'create_risk_row' || context?.mode === 'create_agent_group';
  const isEditMode = context?.mode === 'edit';

  // Fetch all rows of a factor across paginated agent-groups/rows endpoint
  const loadRowsForFactor = async (
    factorName: string,
    category?: 'all' | FiveHazardCategory,
    filtersOverride?: JointActionTriggerPayload['activeFilters'],
    autoSelectIds?: number[] | 'all'
  ) => {
    const seq = ++rowsLoadSeqRef.current;
    setIsLoadingRows(true);
    try {
      const first = await fetchAgentGroupRowsApi({
        ...(filtersOverride || {}),
        factorName,
        category,
        page: 1,
        pageSize: 50,
      });
      if (seq !== rowsLoadSeqRef.current) return;

      let allRows = [...first.rows];
      if (first.totalPages > 1) {
        const pageNumbers: number[] = [];
        for (let p = 2; p <= first.totalPages; p++) {
          pageNumbers.push(p);
        }
        // Load remaining pages in small parallel chunks
        for (let i = 0; i < pageNumbers.length; i += 4) {
          const chunk = pageNumbers.slice(i, i + 4);
          const responses = await Promise.all(
            chunk.map((p) =>
              fetchAgentGroupRowsApi({
                ...(filtersOverride || {}),
                factorName,
                category,
                page: p,
                pageSize: 50,
              })
            )
          );
          if (seq !== rowsLoadSeqRef.current) return;
          for (const resp of responses) {
            allRows = allRows.concat(resp.rows);
          }
        }
      }

      // Deduplicate by factorResultId just in case
      const seen = new Set<number>();
      const deduped: RiskRowListItem[] = [];
      for (const r of allRows) {
        if (!seen.has(r.factorResultId)) {
          seen.add(r.factorResultId);
          deduped.push(r);
        }
      }

      setFactorRows(deduped);

      if (autoSelectIds === 'all') {
        setSelectedRowIds(deduped.map((r) => r.factorResultId));
      } else if (Array.isArray(autoSelectIds)) {
        setSelectedRowIds(autoSelectIds);
      }
    } catch (e) {
      console.error('Failed to load factor rows for modal:', e);
    } finally {
      if (seq === rowsLoadSeqRef.current) {
        setIsLoadingRows(false);
      }
    }
  };

  // Load distinct factors for unlocked mode
  const loadAllFactorOptions = async () => {
    setIsLoadingFactors(true);
    try {
      const first = await fetchAgentRiskGroupsApi({
        riskLevel: 'all',
        category: 'all',
        page: 1,
        pageSize: 50,
      });
      let groups = [...first.groups];
      if (first.totalPages > 1) {
        const restPages: number[] = [];
        for (let p = 2; p <= first.totalPages; p++) restPages.push(p);
        const resps = await Promise.all(
          restPages.map((p) =>
            fetchAgentRiskGroupsApi({
              riskLevel: 'all',
              category: 'all',
              page: p,
              pageSize: 50,
            })
          )
        );
        for (const r of resps) {
          groups = groups.concat(r.groups);
        }
      }
      setFactorOptions(
        groups.map((g) => ({
          factorName: g.factorName,
          category: g.category,
          categoryLabelFa: g.categoryLabelFa,
          totalCount: g.totalCount,
        }))
      );
    } catch (e) {
      console.error('Failed to load factor options:', e);
    } finally {
      setIsLoadingFactors(false);
    }
  };

  // Close popovers on outside click / Escape
  useEffect(() => {
    if (!isOpen) return;
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        isFactorListOpen &&
        factorPickerRef.current &&
        !factorPickerRef.current.contains(target)
      ) {
        setIsFactorListOpen(false);
      }
      if (
        isMultiLevelPopoverOpen &&
        multiLevelPopoverRef.current &&
        !multiLevelPopoverRef.current.contains(target)
      ) {
        setIsMultiLevelPopoverOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isFactorListOpen) {
          setIsFactorListOpen(false);
        } else if (isMultiLevelPopoverOpen) {
          setIsMultiLevelPopoverOpen(false);
        } else {
          onClose();
        }
      }
    };
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [isOpen, isFactorListOpen, isMultiLevelPopoverOpen, onClose]);

  // Initialize modal state whenever opened or context changes
  useEffect(() => {
    if (!isOpen || !context) return;

    setFieldErrors({});
    setIsSubmitting(false);
    setRowSearch('');
    setFactorSearch('');
    setIsFactorListOpen(false);
    setIsMultiLevelPopoverOpen(false);
    setIsScopeManuallyEdited(false);

    // Fetch library + agents + control defaults in parallel
    Promise.all([
      fetchControlActionAgentsApi().catch(() => []),
      fetchControlActionLibraryApi({ status: 'active' }).catch(() => []),
      fetchControlLevelReductionDefaultsApi().catch(() => []),
    ]).then(([agents, items, defaults]) => {
      setLibraryAgents(agents);
      setLibraryItems(items);
      setLevelDefaults(defaults);
    });

    const applySuggestionPrefill = (prefill?: ActionSuggestionCandidate) => {
      if (!prefill) {
        setSelectedLibraryCardId('custom');
        setTitle('');
        setDescription('');
        setControlLevelCode('engineering');
        setResponsibleRole(DEFAULT_ROLE_BY_CONTROL_LEVEL.engineering);
        setIsRoleManuallyEdited(false);
        setRefChapter(null);
        setRefChunkId(null);
        setRefText('');
        setActionErReduction(BUILTIN_LEVEL_REDUCTIONS.engineering.erReduction);
        setActionHrReduction(BUILTIN_LEVEL_REDUCTIONS.engineering.hrReduction);
        setHasCustomCardReduction(false);
        return;
      }

      const libIdStr = String(prefill.id || '');
      const numericLibId = libIdStr.startsWith('lib-') ? Number(libIdStr.slice(4)) : NaN;
      setSelectedLibraryCardId(
        Number.isInteger(numericLibId) && numericLibId > 0 ? numericLibId : 'custom'
      );
      setTitle(prefill.title || '');
      setDescription(prefill.description || '');
      const lvl = prefill.controlLevelCode || 'engineering';
      setControlLevelCode(lvl);
      setResponsibleRole(DEFAULT_ROLE_BY_CONTROL_LEVEL[lvl] || 'hse_expert');
      setIsRoleManuallyEdited(false);
      if (prefill.chapterNumber && prefill.chapterNumber >= 1) {
        setRefChapter(prefill.chapterNumber);
        setRefChunkId(prefill.chunkId ?? null);
        setRefText(
          prefill.chunkId
            ? `مرجع: فصل ${prefill.chapterNumber.toLocaleString('fa-IR')} بخش ${prefill.chunkId.toLocaleString('fa-IR')}`
            : `مرجع: فصل ${prefill.chapterNumber.toLocaleString('fa-IR')}`
        );
      } else {
        setRefChapter(null);
        setRefChunkId(null);
        setRefText('');
      }
      setActionErReduction(prefill.erReduction ?? BUILTIN_LEVEL_REDUCTIONS[lvl].erReduction);
      setActionHrReduction(prefill.hrReduction ?? BUILTIN_LEVEL_REDUCTIONS[lvl].hrReduction);
      setHasCustomCardReduction(true);
    };

    if (context.mode === 'create_unlocked') {
      setSelectedFactor(null);
      setFactorRows([]);
      setSelectedRowIds([]);
      setScopeType('job');
      setScopeId('');
      setIsManualDueMode(false);
      setManualDueInput('');
      setIsResidualManuallyEdited(false);
      applySuggestionPrefill(undefined);
      loadAllFactorOptions();
    } else if (context.mode === 'create_risk_row') {
      const rr = context.detail.riskRow;
      setSelectedFactor({
        factorName: rr.factorName,
        category: rr.category,
        categoryLabelFa: rr.categoryLabelFa,
        totalCount: 1,
      });
      setFactorRows([rr]);
      setSelectedRowIds([rr.factorResultId]);
      const chosenScope = context.prefillSuggestion?.suggestedScopeType || 'job';
      setScopeType(chosenScope);
      setScopeId(
        chosenScope === 'complex'
          ? rr.complexId
          : chosenScope === 'unit'
          ? rr.unitId
          : rr.jobId
      );
      setIsManualDueMode(false);
      setManualDueInput('');
      setIsResidualManuallyEdited(false);
      applySuggestionPrefill(context.prefillSuggestion);
    } else if (context.mode === 'create_agent_group') {
      const jp = context.jointPayload;
      setSelectedFactor({
        factorName: jp.factorName,
        category: jp.category,
        categoryLabelFa: CATEGORY_LABEL_FA[jp.category] || 'شیمیایی',
        totalCount: jp.totalMatchingRows,
      });
      const chosenScope =
        context.prefillSuggestion?.suggestedScopeType || jp.suggestedScope.scopeType || 'unit';
      setScopeType(chosenScope);
      setScopeId(
        chosenScope === jp.suggestedScope.scopeType ? jp.suggestedScope.scopeId || '' : ''
      );
      setIsManualDueMode(false);
      setManualDueInput('');
      setIsResidualManuallyEdited(false);
      applySuggestionPrefill(context.prefillSuggestion);
      loadRowsForFactor(
        jp.factorName,
        jp.category,
        jp.activeFilters,
        jp.manuallySelectedFactorIds.length > 0 ? jp.manuallySelectedFactorIds : 'all'
      );
    } else if (context.mode === 'edit') {
      const act = context.action;
      const firstLink = act.links?.[0];
      const factorGuess = firstLink?.factorName || act.hazardSource || '';
      const catGuess = (act.hazardCategory as FiveHazardCategory) || 'chemical';
      setSelectedFactor(
        factorGuess
          ? {
              factorName: factorGuess,
              category: catGuess,
              categoryLabelFa: CATEGORY_LABEL_FA[catGuess] || 'شیمیایی',
              totalCount: act.links?.length || 1,
            }
          : null
      );
      const linkedIds = (act.links || [])
        .map((l) => l.factorResultId)
        .filter((id): id is number => typeof id === 'number' && id > 0);
      setSelectedRowIds(linkedIds);
      setScopeType(act.scopeType || 'job');
      setScopeId(act.scopeId || act.jobId || '');
      setSelectedLibraryCardId('custom');
      setTitle(act.title || '');
      setDescription(act.description || '');
      const lvl = act.controlLevelCode || 'engineering';
      setControlLevelCode(lvl);
      setResponsibleRole(act.responsibleRole || DEFAULT_ROLE_BY_CONTROL_LEVEL[lvl]);
      setIsRoleManuallyEdited(true);
      const hasManualTimeline =
        Boolean(act.targetTimeline) && act.targetTimeline !== act.dueDateAuto;
      setIsManualDueMode(hasManualTimeline);
      setManualDueInput(hasManualTimeline ? act.targetTimeline : '');
      setRefChapter(act.chapterNumber || null);
      setRefChunkId(null);
      setRefText(
        act.referenceStandard && act.referenceStandard.includes('فصل')
          ? `مرجع: ${act.referenceStandard}`
          : ''
      );
      const def = BUILTIN_LEVEL_REDUCTIONS[lvl];
      setActionErReduction(def.erReduction);
      setActionHrReduction(def.hrReduction);
      setHasCustomCardReduction(false);
      setIsResidualManuallyEdited(false);
      loadAllFactorOptions();
      if (factorGuess) {
        loadRowsForFactor(factorGuess, catGuess, undefined, linkedIds);
      }
    }
  }, [isOpen, context]);

  // Available scope targets derived from loaded factorRows
  const targetOptions = useMemo(() => {
    const complexMap = new Map<string, string>();
    const unitMap = new Map<string, { name: string; complexName: string }>();
    const jobMap = new Map<string, { label: string }>();

    for (const r of factorRows) {
      if (r.complexId && !complexMap.has(r.complexId)) {
        complexMap.set(r.complexId, r.complexName);
      }
      if (r.unitId && !unitMap.has(r.unitId)) {
        unitMap.set(r.unitId, { name: r.unitName, complexName: r.complexName });
      }
      if (r.jobId && !jobMap.has(r.jobId)) {
        jobMap.set(r.jobId, { label: formatJobUnitLabel(r.jobTitle, r.unitName) });
      }
    }

    if (scopeType === 'complex') {
      return Array.from(complexMap.entries())
        .map(([id, label]) => ({ id, label }))
        .sort((a, b) => a.label.localeCompare(b.label, 'fa'));
    }
    if (scopeType === 'unit') {
      return Array.from(unitMap.entries())
        .map(([id, info]) => ({ id, label: info.name }))
        .sort((a, b) => a.label.localeCompare(b.label, 'fa'));
    }
    return Array.from(jobMap.entries())
      .map(([id, info]) => ({ id, label: info.label }))
      .sort((a, b) => a.label.localeCompare(b.label, 'fa'));
  }, [factorRows, scopeType]);

  // Auto-select single target when scopeType has only 1 target
  useEffect(() => {
    if (isLockedMode || !selectedFactor || factorRows.length === 0) return;
    if (targetOptions.length === 1 && scopeId !== targetOptions[0].id) {
      setScopeId(targetOptions[0].id);
    }
  }, [isLockedMode, selectedFactor, factorRows.length, targetOptions, scopeId]);

  // Rows matching selected scope + target (Section 1 unlocked view)
  const rowsInScope = useMemo(() => {
    if (isLockedMode) return factorRows;
    if (!scopeId) return factorRows;
    return factorRows.filter((r) => {
      if (scopeType === 'complex') return r.complexId === scopeId;
      if (scopeType === 'unit') return r.unitId === scopeId;
      return r.jobId === scopeId;
    });
  }, [factorRows, isLockedMode, scopeType, scopeId]);

  // When unlocked scope/target changes, default-check all rows in the chosen scope
  const handleSelectFactor = (opt: FactorOption) => {
    setSelectedFactor(opt);
    setFactorSearch(opt.factorName);
    setIsFactorListOpen(false);
    setScopeId('');
    setRowSearch('');
    setSelectedLibraryCardId('custom');
    setFieldErrors((prev) => ({ ...prev, factor: undefined, rows: undefined }));
    setIsResidualManuallyEdited(false);
    loadRowsForFactor(opt.factorName, opt.category, undefined, 'all');
  };

  const handleScopeTypeChange = (nextScope: CorrectiveActionScopeType, manual = true) => {
    if (manual) setIsScopeManuallyEdited(true);
    setScopeType(nextScope);
    setScopeId('');
    if (!isLockedMode && !isEditMode) {
      setSelectedRowIds(factorRows.map((r) => r.factorResultId));
    }
  };

  const handleScopeTargetChange = (nextTargetId: string) => {
    setIsScopeManuallyEdited(true);
    setScopeId(nextTargetId);
    if (!isLockedMode && !isEditMode) {
      const nextRows = !nextTargetId
        ? factorRows
        : factorRows.filter((r) => {
            if (scopeType === 'complex') return r.complexId === nextTargetId;
            if (scopeType === 'unit') return r.unitId === nextTargetId;
            return r.jobId === nextTargetId;
          });
      setSelectedRowIds(nextRows.map((r) => r.factorResultId));
      setFieldErrors((prev) => ({ ...prev, rows: undefined }));
    }
  };

  // Rows displayed after rowSearch inside Section 1
  const visibleRowsInScope = useMemo(() => {
    const q = normalizeForCompare(rowSearch);
    if (!q) return rowsInScope;
    return rowsInScope.filter((r) => {
      const hay = normalizeForCompare(`${r.jobTitle} ${r.unitName} ${r.complexName}`);
      return hay.includes(q);
    });
  }, [rowsInScope, rowSearch]);

  // Group visibleRowsInScope by jobId with deduplicated "شغل — واحد"
  const groupedJobRows = useMemo(() => {
    const map = new Map<
      string,
      {
        jobId: string;
        label: string;
        rows: RiskRowListItem[];
      }
    >();
    for (const r of visibleRowsInScope) {
      let grp = map.get(r.jobId);
      if (!grp) {
        grp = {
          jobId: r.jobId,
          label: formatJobUnitLabel(r.jobTitle, r.unitName),
          rows: [],
        };
        map.set(r.jobId, grp);
      }
      grp.rows.push(r);
    }
    return Array.from(map.values()).sort((a, b) => a.label.localeCompare(b.label, 'fa'));
  }, [visibleRowsInScope]);

  // Currently selected rows (for summary, PPE check, auto-due, ER'/HR')
  const selectedRows = useMemo(() => {
    if (context?.mode === 'create_risk_row') {
      return [context.detail.riskRow];
    }
    const idSet = new Set(selectedRowIds);
    return factorRows.filter((r) => idSet.has(r.factorResultId));
  }, [context, factorRows, selectedRowIds]);

  const lockedRowCount = useMemo(() => {
    if (context?.mode === 'create_risk_row') return 1;
    if (context?.mode === 'create_agent_group') {
      if (context.jointPayload.manuallySelectedFactorIds.length > 0) {
        return context.jointPayload.manuallySelectedFactorIds.length;
      }
      return Math.max(selectedRows.length, context.jointPayload.totalMatchingRows);
    }
    return selectedRows.length;
  }, [context, selectedRows.length]);

  const highestRiskRow = useMemo(() => {
    if (selectedRows.length === 0) return null;
    let best = selectedRows[0];
    let bestScore = getRowEffectiveScore(best);
    for (const r of selectedRows) {
      const s = getRowEffectiveScore(r);
      if (s > bestScore) {
        best = r;
        bestScore = s;
      } else if (s === bestScore) {
        const d1 = resolveInitialCohraDimensions(r);
        const d0 = resolveInitialCohraDimensions(best);
        if (d1.initialEr + d1.initialHr > d0.initialEr + d0.initialHr) {
          best = r;
        }
      }
    }
    return best;
  }, [selectedRows]);

  const highestInitialDims = useMemo(() => {
    if (!highestRiskRow) {
      return { initialEr: 3, initialHr: 3, initialScore: 3 };
    }
    return resolveInitialCohraDimensions({
      initialEr: highestRiskRow.initialEr,
      initialHr: highestRiskRow.initialHr,
      initialScore: highestRiskRow.initialScore,
      initialLevelRank: highestRiskRow.initialLevelRank,
    });
  }, [highestRiskRow]);

  // Active level reductions map (from DB defaults with builtin fallback)
  const levelReductionMap = useMemo(() => {
    const out: Record<ControlHierarchyCode, { erReduction: number; hrReduction: number }> = {
      ...BUILTIN_LEVEL_REDUCTIONS,
    };
    for (const d of levelDefaults) {
      out[d.controlLevelCode] = {
        erReduction: Number(d.erReduction),
        hrReduction: Number(d.hrReduction),
      };
    }
    return out;
  }, [levelDefaults]);

  const currentErReduction = hasCustomCardReduction
    ? actionErReduction
    : levelReductionMap[controlLevelCode]?.erReduction ?? 1;
  const currentHrReduction = hasCustomCardReduction
    ? actionHrReduction
    : levelReductionMap[controlLevelCode]?.hrReduction ?? 0;

  // Sync ER'/HR' defaults whenever selected rows or chosen action/control level change (until user manually tweaks ER'/HR')
  useEffect(() => {
    if (!isOpen || isResidualManuallyEdited) return;
    const calc = computeExpectedResidualCohra({
      initialEr: highestInitialDims.initialEr,
      initialHr: highestInitialDims.initialHr,
      initialScore: highestInitialDims.initialScore,
      erReduction: currentErReduction,
      hrReduction: currentHrReduction,
    });
    setErPrime(calc.predictedResidualEr);
    setHrPrime(calc.predictedResidualHr);
  }, [
    isOpen,
    isResidualManuallyEdited,
    highestInitialDims.initialEr,
    highestInitialDims.initialHr,
    highestInitialDims.initialScore,
    currentErReduction,
    currentHrReduction,
  ]);

  // Matched library actions for selectedFactor (alias-aware)
  const matchedLibraryCards = useMemo(() => {
    if (!selectedFactor || libraryItems.length === 0) return [];
    const matchedAgent = resolveLibraryAgentForFactor(
      selectedFactor.factorName,
      selectedFactor.category,
      libraryAgents
    );

    let items: ControlActionLibraryItem[] = [];
    if (matchedAgent) {
      items = libraryItems.filter(
        (item) => item.status === 'active' && item.agentKey === matchedAgent.key
      );
      if (items.length === 0) {
        const genericKey = GENERIC_AGENT_KEY_BY_CATEGORY[selectedFactor.category] || 'chem_gen';
        items = libraryItems.filter(
          (item) => item.status === 'active' && item.agentKey === genericKey
        );
      }
    } else {
      const normFactor = normalizeLibraryAgentName(selectedFactor.factorName);
      const specific = libraryItems.filter(
        (item) =>
          item.status === 'active' &&
          item.factorName &&
          normalizeLibraryAgentName(item.factorName) === normFactor
      );
      items =
        specific.length > 0
          ? specific
          : libraryItems.filter(
              (item) =>
                item.status === 'active' &&
                item.category === selectedFactor.category &&
                !item.factorName
            );
    }

    return [...items].sort((a, b) => {
      const ra = HIERARCHY_SORT_ORDER[a.controlLevelCode] ?? 9;
      const rb = HIERARCHY_SORT_ORDER[b.controlLevelCode] ?? 9;
      if (ra !== rb) return ra - rb;
      if (b.erReduction !== a.erReduction) return b.erReduction - a.erReduction;
      return a.id - b.id;
    });
  }, [selectedFactor, libraryAgents, libraryItems]);

  const handleSelectLibraryCard = (item: ControlActionLibraryItem) => {
    setSelectedLibraryCardId(item.id);
    setTitle(item.title);
    setDescription(item.description);
    setControlLevelCode(item.controlLevelCode);
    setActionErReduction(item.erReduction);
    setActionHrReduction(item.hrReduction);
    setHasCustomCardReduction(true);
    setIsResidualManuallyEdited(false);
    setFieldErrors((prev) => ({ ...prev, title: undefined }));

    if (!isRoleManuallyEdited) {
      setResponsibleRole(
        DEFAULT_ROLE_BY_CONTROL_LEVEL[item.controlLevelCode] || 'hse_expert'
      );
    }

    if (item.referenceChapter && item.referenceChapter >= 1) {
      setRefChapter(item.referenceChapter);
      setRefChunkId(item.referenceChunkId ?? null);
      setRefText(
        item.referenceChunkId
          ? `مرجع: فصل ${item.referenceChapter.toLocaleString('fa-IR')} بخش ${item.referenceChunkId.toLocaleString('fa-IR')}`
          : `مرجع: فصل ${item.referenceChapter.toLocaleString('fa-IR')}`
      );
    } else {
      setRefChapter(null);
      setRefChunkId(null);
      setRefText('');
    }

    // Apply suggested scope when in unlocked create mode & scope wasn't manually set
    if (!isLockedMode && !isEditMode && !isScopeManuallyEdited && item.suggestedScopeType) {
      handleScopeTypeChange(item.suggestedScopeType, false);
    }
  };

  const handleSelectCustomCard = () => {
    setSelectedLibraryCardId('custom');
    setHasCustomCardReduction(false);
    setRefChapter(null);
    setRefChunkId(null);
    setRefText('');
    setIsResidualManuallyEdited(false);
  };

  const handleControlLevelChange = (nextCode: ControlHierarchyCode) => {
    setControlLevelCode(nextCode);
    if (!isRoleManuallyEdited) {
      setResponsibleRole(DEFAULT_ROLE_BY_CONTROL_LEVEL[nextCode] || 'hse_expert');
    }
    if (selectedLibraryCardId === 'custom') {
      setHasCustomCardReduction(false);
      setIsResidualManuallyEdited(false);
    }
  };

  // PPE-only warning: controlLevelCode === 'ppe' and majority of selected rows have R >= 4
  const showPpeHighRiskWarning = useMemo(() => {
    if (controlLevelCode !== 'ppe' || selectedRows.length === 0) return false;
    const highCount = selectedRows.filter((r) => getRowEffectiveScore(r) >= 4).length;
    return highCount > selectedRows.length / 2;
  }, [controlLevelCode, selectedRows]);

  // Auto due date preview
  const autoDuePreview = useMemo(
    () =>
      computeClientAutoDuePreview({
        rows: selectedRows,
        controlLevelCode,
      }),
    [selectedRows, controlLevelCode]
  );

  // Predicted R' & ALARP check
  const predictedR = useMemo(
    () => Math.min(5, Math.max(1, Math.ceil(Math.sqrt(erPrime * hrPrime)))),
    [erPrime, hrPrime]
  );
  const showAlarpWarning = predictedR >= 4;

  // Multi-row different R breakdown for popover
  const multiRowPredictions = useMemo(() => {
    if (selectedRows.length === 0) return [];
    const deltaEr = isResidualManuallyEdited
      ? Math.max(0, highestInitialDims.initialEr - erPrime)
      : currentErReduction;
    const deltaHr = isResidualManuallyEdited
      ? Math.max(0, highestInitialDims.initialHr - hrPrime)
      : currentHrReduction;

    return selectedRows.map((r) => {
      const dims = resolveInitialCohraDimensions({
        initialEr: r.initialEr,
        initialHr: r.initialHr,
        initialScore: r.initialScore,
        initialLevelRank: r.initialLevelRank,
      });
      const rErPrime = Math.min(5, Math.max(1, Math.round(dims.initialEr - deltaEr)));
      const rHrPrime = Math.min(5, Math.max(1, Math.round(dims.initialHr - deltaHr)));
      const rScorePrime = Math.min(5, Math.max(1, Math.ceil(Math.sqrt(rErPrime * rHrPrime))));
      return {
        factorResultId: r.factorResultId,
        label: formatJobUnitLabel(r.jobTitle, r.unitName),
        initialScore: dims.initialScore,
        predictedScore: rScorePrime,
      };
    });
  }, [
    selectedRows,
    isResidualManuallyEdited,
    highestInitialDims.initialEr,
    highestInitialDims.initialHr,
    erPrime,
    hrPrime,
    currentErReduction,
    currentHrReduction,
  ]);

  const hasMultipleDistinctR = useMemo(() => {
    const distinct = new Set(multiRowPredictions.map((m) => m.initialScore));
    return distinct.size > 1;
  }, [multiRowPredictions]);

  // Filtered factor dropdown options
  const filteredFactorOptions = useMemo(() => {
    const q = normalizeForCompare(factorSearch);
    if (!q) return factorOptions;
    return factorOptions.filter((f) =>
      normalizeForCompare(`${f.factorName} ${f.categoryLabelFa}`).includes(q)
    );
  }, [factorOptions, factorSearch]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!context || isSubmitting) return;

    const errors: FieldErrors = {};
    if (!isLockedMode && !isEditMode && !selectedFactor) {
      errors.factor = 'انتخاب عامل زیان‌آور الزامی است.';
    }
    const useAllFilteredJoint =
      context.mode === 'create_agent_group' &&
      context.jointPayload.manuallySelectedFactorIds.length === 0;
    if (!isEditMode && !useAllFilteredJoint && selectedRowIds.length === 0) {
      errors.rows = 'حداقل یک ردیف ریسک باید انتخاب شود.';
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      errors.title = 'عنوان اقدام اصلاحی الزامی است.';
    }
    if (!responsibleRole) {
      errors.responsibleRole = 'انتخاب نقش مسئول الزامی است.';
    }

    if (errors.factor || errors.rows || errors.title || errors.responsibleRole) {
      setFieldErrors(errors);
      if (errors.factor || errors.rows) {
        section1Ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } else if (errors.title) {
        titleInputRef.current?.focus();
      }
      return;
    }

    setFieldErrors({});
    setIsSubmitting(true);

    try {
      const selectedControlOpt =
        CONTROL_LEVEL_OPTIONS.find((o) => o.code === controlLevelCode) ||
        CONTROL_LEVEL_OPTIONS[2];
      const selectedRoleOpt =
        ROLE_OPTIONS.find((r) => r.code === responsibleRole) || ROLE_OPTIONS[1];

      // Auto-resolve scopeId if not explicitly narrowed and all selected rows share 1 target
      let resolvedScopeId = scopeId;
      if (!resolvedScopeId && selectedRows.length > 0) {
        if (scopeType === 'job') {
          const uniq = Array.from(new Set(selectedRows.map((r) => r.jobId)));
          if (uniq.length === 1) resolvedScopeId = uniq[0];
        } else if (scopeType === 'unit') {
          const uniq = Array.from(new Set(selectedRows.map((r) => r.unitId)));
          if (uniq.length === 1) resolvedScopeId = uniq[0];
        } else if (scopeType === 'complex') {
          const uniq = Array.from(new Set(selectedRows.map((r) => r.complexId)));
          if (uniq.length === 1) resolvedScopeId = uniq[0];
        }
      }

      const initialR = highestInitialDims.initialScore;
      const computedReductionPct =
        initialR > 0
          ? Math.max(5, Math.min(100, Math.round(((initialR - predictedR) / initialR) * 100)))
          : 50;

      const resolvedChapter = refChapter && refChapter >= 1 ? refChapter : 1;
      const resolvedRefStandard = refChapter
        ? refChunkId
          ? `کتاب مرجع بهداشت حرفه‌ای و ارگونومی — فصل ${refChapter.toLocaleString('fa-IR')}، قطعه #${refChunkId}`
          : `کتاب مرجع بهداشت حرفه‌ای و ارگونومی — فصل ${refChapter.toLocaleString('fa-IR')}`
        : isEditMode && context.action.referenceStandard
        ? context.action.referenceStandard
        : 'کتابخانه‌ی اقدامات کنترل ریسک';

      const hazardSourceValue =
        selectedFactor?.factorName ||
        (isEditMode ? context.action.hazardSource : '') ||
        trimmedTitle;

      const hazardCatValue: HazardCategory =
        (selectedFactor?.category as HazardCategory) ||
        (isEditMode ? context.action.hazardCategory : 'chemical');

      const payload: CreateCorrectiveActionRequest = {
        chapterNumber: resolvedChapter,
        chapterTitle: `فصل ${resolvedChapter}`,
        hazardCategory: hazardCatValue,
        hazardSource: hazardSourceValue,
        controlLevelCode,
        controlLevel: selectedControlOpt.canonicalLabelFa,
        scopeType,
        scopeId: resolvedScopeId || null,
        title: trimmedTitle,
        description: description.trim() || trimmedTitle,
        responsibleRole: selectedRoleOpt.code,
        responsibleParty: selectedRoleOpt.labelFa,
        targetTimeline: isManualDueMode ? manualDueInput.trim() : '',
        estimatedCost: isEditMode ? context.action.estimatedCost : 'متوسط',
        riskReductionPercent: computedReductionPct,
        alarpImpact: `پیش‌بینی تغییر ریسک: R=${initialR} → R′=${predictedR} (${getRiskLevelFa(predictedR)})`,
        referenceStandard: resolvedRefStandard,
        initialRiskScore: `R = ${initialR} (${getRiskLevelFa(initialR)})`,
        residualRiskScore: `پیش‌بینی: R′ = ${predictedR} (${getRiskLevelFa(predictedR)})`,
        factorResultIds: useAllFilteredJoint ? [] : selectedRowIds,
        ...(useAllFilteredJoint && context.mode === 'create_agent_group'
          ? {
              selectAllFilteredForAgent: {
                factorName: context.jointPayload.factorName,
                category: context.jointPayload.category,
                filters: context.jointPayload.activeFilters,
              },
            }
          : {}),
        ...(!isEditMode ? { statusCode: 'proposed' } : {}),
      };

      await onSubmitAction(payload, isEditMode ? context.action.id : null);
    } catch (err: unknown) {
      setFieldErrors({
        submit: err instanceof Error ? err.message : 'خطا در ثبت اقدام اصلاحی',
      });
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!isOpen || !context) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-2 sm:p-4 bg-slate-900/55 backdrop-blur-xs"
      dir="rtl"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-action-modal-title"
    >
      <div className="bg-white rounded-2xl w-full max-w-2xl max-h-[92vh] flex flex-col shadow-2xl border border-slate-200 overflow-hidden text-right text-xs">
        {/* Fixed Modal Header */}
        <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3.5 sm:px-6 border-b border-slate-200 bg-white">
          <h2
            id="create-action-modal-title"
            className="text-sm sm:text-base font-black text-slate-900"
          >
            {isEditMode
              ? `ویرایش اقدام اصلاحی (${context.action.id})`
              : 'ثبت اقدام اصلاحی'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن پنجره"
            className="w-8 h-8 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Single-Column Body */}
        <form
          id="create-corrective-action-form"
          onSubmit={handleSubmit}
          noValidate
          className="flex-1 overflow-y-auto overflow-x-hidden px-4 py-4 sm:px-6 space-y-6"
          ref={(el) => {
            scrollContainerRef.current = el as unknown as HTMLDivElement | null;
          }}
        >
          {/* ========================================================== */}
          {/* SECTION 1: کدام ریسک؟ */}
          {/* ========================================================== */}
          <section ref={section1Ref} className="space-y-3">
            <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-slate-100">
              <h3 className="text-xs sm:text-sm font-black text-slate-900">
                ۱) کدام ریسک؟
              </h3>
            </div>

            {isLockedMode ? (
              <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                  <p className="text-xs font-bold text-slate-800 leading-relaxed tabular-nums">
                    عامل: <strong className="text-slate-950">{selectedFactor?.factorName || '—'}</strong>
                    {'، '}
                    <strong>{lockedRowCount.toLocaleString('fa-IR')}</strong> ردیف ریسک
                    {'، '}
                    بالاترین سطح{' '}
                    <strong className="font-mono">
                      {highestRiskRow && highestRiskRow.initialLevelRank === null && highestRiskRow.initialScore === null
                        ? 'R=نامشخص (ارزیابی‌نشده)'
                        : `R=${highestInitialDims.initialScore.toLocaleString('fa-IR')}`}
                    </strong>
                    {isLoadingRows ? ' (در حال دریافت...)' : ''}
                  </p>
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                {/* 1a. Searchable Factor Selector */}
                <div className="space-y-1" ref={factorPickerRef}>
                  <label className="block font-bold text-slate-800">
                    انتخاب عامل زیان‌آور <span className="text-rose-600">*</span>
                  </label>
                  <div className="relative">
                    <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                    <input
                      type="text"
                      value={factorSearch}
                      onFocus={() => setIsFactorListOpen(true)}
                      onChange={(e) => {
                        setFactorSearch(e.target.value);
                        setIsFactorListOpen(true);
                        if (selectedFactor && e.target.value !== selectedFactor.factorName) {
                          setSelectedFactor(null);
                          setFactorRows([]);
                          setSelectedRowIds([]);
                        }
                      }}
                      placeholder={
                        isLoadingFactors
                          ? 'در حال بارگذاری عوامل...'
                          : 'جست‌وجو و انتخاب عامل (مثلاً صدا، بنزن، نشستن طولانی)...'
                      }
                      aria-label="انتخاب عامل زیان‌آور"
                      className={`w-full pr-9 pl-8 py-2 rounded-xl border bg-slate-50 focus:bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 ${
                        fieldErrors.factor
                          ? 'border-rose-400 focus:ring-rose-200'
                          : 'border-slate-200 focus:ring-indigo-500/20'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => setIsFactorListOpen((v) => !v)}
                      aria-label="نمایش فهرست عوامل"
                      className="absolute left-2 top-2 p-0.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      <ChevronDown className="w-4 h-4" />
                    </button>

                    {isFactorListOpen && (
                      <div className="absolute right-0 left-0 top-full mt-1 z-30 max-h-56 overflow-y-auto rounded-xl bg-white border border-slate-200 shadow-lg divide-y divide-slate-100">
                        {isLoadingFactors ? (
                          <div className="p-3 text-slate-500 text-center">
                            در حال دریافت عوامل دارای ردیف ریسک...
                          </div>
                        ) : filteredFactorOptions.length === 0 ? (
                          <div className="p-3 text-slate-500 text-center">
                            عاملی مطابق با عبارت جست‌وجو یافت نشد.
                          </div>
                        ) : (
                          filteredFactorOptions.map((opt) => {
                            const active =
                              selectedFactor?.factorName === opt.factorName &&
                              selectedFactor?.category === opt.category;
                            return (
                              <button
                                key={`${opt.category}::${opt.factorName}`}
                                type="button"
                                onClick={() => handleSelectFactor(opt)}
                                className={`w-full px-3 py-2 text-right flex items-center justify-between gap-2 hover:bg-slate-50 cursor-pointer ${
                                  active ? 'bg-indigo-50/70 text-indigo-950 font-bold' : 'text-slate-800'
                                }`}
                              >
                                <span className="truncate">{opt.factorName}</span>
                                <span className="text-[11px] text-slate-500 shrink-0 tabular-nums">
                                  {opt.categoryLabelFa} · {opt.totalCount.toLocaleString('fa-IR')} ردیف
                                </span>
                              </button>
                            );
                          })
                        )}
                      </div>
                    )}
                  </div>
                  {fieldErrors.factor && (
                    <p className="text-[11px] text-rose-600 font-bold">{fieldErrors.factor}</p>
                  )}
                </div>

                {/* 1b. Scope & Target (shown once factor is picked or in edit mode) */}
                {(selectedFactor || isEditMode) && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label className="block font-bold text-slate-800">
                        دامنه <span className="text-rose-600">*</span>
                      </label>
                      <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 border border-slate-200">
                        {SCOPE_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            onClick={() => handleScopeTypeChange(opt.value)}
                            className={`py-1.5 px-2 rounded-lg text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                              scopeType === opt.value
                                ? 'bg-white text-slate-900 shadow-xs'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            {opt.labelFa}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label htmlFor="modal-scope-target" className="block font-bold text-slate-800">
                        هدف
                      </label>
                      <select
                        id="modal-scope-target"
                        value={scopeId}
                        onChange={(e) => handleScopeTargetChange(e.target.value)}
                        className="w-full py-2 px-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800 text-xs"
                      >
                        <option value="">
                          همه ({targetOptions.length.toLocaleString('fa-IR')} مورد)
                        </option>
                        {targetOptions.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                {/* 1c. Grouped Risk Rows List */}
                {selectedFactor && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800">
                        ردیف‌های ریسک <span className="text-rose-600">*</span>
                      </span>
                      <div className="flex items-center gap-2 text-[11px]">
                        <span className="font-bold text-slate-700 tabular-nums">
                          انتخاب‌شده: {selectedRowIds.length.toLocaleString('fa-IR')}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">
                          |
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedRowIds(rowsInScope.map((r) => r.factorResultId));
                            setFieldErrors((prev) => ({ ...prev, rows: undefined }));
                          }}
                          className="text-indigo-700 hover:text-indigo-900 font-bold cursor-pointer"
                        >
                          انتخاب همه
                        </button>
                        <span aria-hidden="true" className="text-slate-300">
                          /
                        </span>
                        <button
                          type="button"
                          onClick={() => setSelectedRowIds([])}
                          className="text-slate-600 hover:text-slate-900 font-bold cursor-pointer"
                        >
                          انتخاب هیچ
                        </button>
                      </div>
                    </div>

                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                      <input
                        type="text"
                        value={rowSearch}
                        onChange={(e) => setRowSearch(e.target.value)}
                        placeholder="جست‌وجو در شغل یا واحد..."
                        aria-label="جست‌وجو در ردیف‌های ریسک"
                        className="w-full pr-8 pl-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                      />
                    </div>

                    <div
                      className={`max-h-48 overflow-y-auto rounded-xl border divide-y divide-slate-100 bg-white ${
                        fieldErrors.rows ? 'border-rose-400' : 'border-slate-200'
                      }`}
                    >
                      {isLoadingRows ? (
                        <div className="p-4 text-center text-slate-500">
                          در حال بارگذاری ردیف‌های ریسک...
                        </div>
                      ) : groupedJobRows.length === 0 ? (
                        <div className="p-4 text-center text-slate-500">
                          ردیف ریسکی در این محدوده یافت نشد.
                        </div>
                      ) : (
                        groupedJobRows.map((grp) => {
                          const grpIds = grp.rows.map((r) => r.factorResultId);
                          const allChecked = grpIds.every((id) => selectedRowIds.includes(id));
                          const someChecked =
                            !allChecked && grpIds.some((id) => selectedRowIds.includes(id));
                          return (
                            <div key={grp.jobId} className="p-2.5 space-y-1.5">
                              <label className="flex items-center justify-between gap-2 cursor-pointer font-bold text-slate-900">
                                <span className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={allChecked}
                                    ref={(el) => {
                                      if (el) el.indeterminate = someChecked;
                                    }}
                                    onChange={(e) => {
                                      if (e.target.checked) {
                                        setSelectedRowIds((prev) =>
                                          Array.from(new Set([...prev, ...grpIds]))
                                        );
                                        setFieldErrors((prev) => ({ ...prev, rows: undefined }));
                                      } else {
                                        const rm = new Set(grpIds);
                                        setSelectedRowIds((prev) =>
                                          prev.filter((id) => !rm.has(id))
                                        );
                                      }
                                    }}
                                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                  />
                                  <span className="truncate">{grp.label}</span>
                                </span>
                                <span className="text-[11px] text-slate-500 font-normal shrink-0 tabular-nums">
                                  {grp.rows.length.toLocaleString('fa-IR')} ردیف
                                </span>
                              </label>

                              {grp.rows.map((rr) => {
                                const checked = selectedRowIds.includes(rr.factorResultId);
                                const rVal = getRowEffectiveScore(rr);
                                return (
                                  <label
                                    key={rr.factorResultId}
                                    className="flex items-center justify-between gap-2 pr-6 py-0.5 text-[11px] text-slate-700 cursor-pointer hover:bg-slate-50 rounded"
                                  >
                                    <span className="flex items-center gap-2 min-w-0">
                                      <input
                                        type="checkbox"
                                        checked={checked}
                                        onChange={(e) => {
                                          if (e.target.checked) {
                                            setSelectedRowIds((prev) =>
                                              Array.from(new Set([...prev, rr.factorResultId]))
                                            );
                                            setFieldErrors((prev) => ({ ...prev, rows: undefined }));
                                          } else {
                                            setSelectedRowIds((prev) =>
                                              prev.filter((id) => id !== rr.factorResultId)
                                            );
                                          }
                                        }}
                                        className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                                      />
                                      <span className="text-slate-600 tabular-nums">
                                        {rr.measuredText ||
                                          (rr.measuredValue !== null && rr.oel !== null
                                            ? `اندازه‌گیری: ${rr.measuredValue} / حد مجاز: ${rr.oel}`
                                            : `نفر در معرض: ${rr.workerCount.toLocaleString('fa-IR')}`)}
                                      </span>
                                    </span>
                                    <span
                                      className={`px-2 py-0.5 rounded border text-[10px] font-bold shrink-0 tabular-nums ${getRiskBadgeTone(
                                        rr.initialLevelRank === null && rr.initialScore === null ? null : rVal
                                      )}`}
                                    >
                                      {rr.initialLevelRank === null && rr.initialScore === null
                                        ? `R=— (${rr.initialLevelFa || 'ارزیابی‌نشده'})`
                                        : `R=${rVal.toLocaleString('fa-IR')} (${rr.initialLevelFa})`}
                                    </span>
                                  </label>
                                );
                              })}
                            </div>
                          );
                        })
                      )}
                    </div>
                    {fieldErrors.rows && (
                      <p className="text-[11px] text-rose-600 font-bold">{fieldErrors.rows}</p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>

          {/* ========================================================== */}
          {/* SECTION 2: چه اقدامی؟ */}
          {/* ========================================================== */}
          <section className="space-y-3">
            <div className="pb-1.5 border-b border-slate-100">
              <h3 className="text-xs sm:text-sm font-black text-slate-900">
                ۲) چه اقدامی؟
              </h3>
            </div>

            {/* Library Cards + Custom Action Card */}
            <div className="space-y-2">
              <span className="block text-[11px] font-bold text-slate-600">
                انتخاب از کتابخانه‌ی اقدامات یا ثبت دلخواه:
              </span>
              {!selectedFactor && (
                <p className="text-[11px] text-slate-500">
                  پس از انتخاب عامل زیان‌آور در بخش ۱، اقدامات پیشنهادی کتابخانه برای آن عامل نمایش داده می‌شود.
                </p>
              )}
              <div className="grid grid-cols-1 gap-2 max-h-56 overflow-y-auto pl-0.5">
                {selectedFactor &&
                  matchedLibraryCards.map((item) => {
                    const isSelected = selectedLibraryCardId === item.id;
                    const lvlLabel =
                      SIMPLE_CONTROL_LABEL_BY_CODE[item.controlLevelCode] || 'مهندسی';
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleSelectLibraryCard(item)}
                        className={`w-full text-right p-3 rounded-xl border transition-colors cursor-pointer space-y-1 ${
                          isSelected
                            ? 'border-emerald-500 bg-emerald-50/50 ring-1 ring-emerald-400'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="font-bold text-slate-900 leading-snug">
                            {item.title}
                          </span>
                          <span className="text-[11px] font-bold text-indigo-700 shrink-0 whitespace-nowrap">
                            {lvlLabel}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 line-clamp-2 leading-relaxed">
                          {item.description}
                        </p>
                        <div className="flex items-center gap-3 text-[10px] text-slate-500 tabular-nums">
                          <span>
                            کاهش ER: {item.erReduction.toLocaleString('fa-IR')}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            کاهش HR: {item.hrReduction.toLocaleString('fa-IR')}
                          </span>
                          {isSelected && (
                            <span className="mr-auto flex items-center gap-1 text-emerald-700 font-bold">
                              <Check className="w-3.5 h-3.5" />
                              انتخاب‌شده
                            </span>
                          )}
                        </div>
                      </button>
                    );
                  })}

                <button
                  type="button"
                  onClick={handleSelectCustomCard}
                  className={`w-full text-right p-3 rounded-xl border transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                    selectedLibraryCardId === 'custom'
                      ? 'border-indigo-500 bg-indigo-50/40 ring-1 ring-indigo-300'
                      : 'border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100'
                  }`}
                >
                  <div>
                    <span className="font-bold text-slate-900 block">
                      اقدام دلخواه (تایپ دستی)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      نوشتن آزاد عنوان، شرح و سطح کنترل
                    </span>
                  </div>
                  {selectedLibraryCardId === 'custom' && (
                    <span className="text-[11px] text-indigo-700 font-bold shrink-0">
                      فعال
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Editable Title */}
            <div className="space-y-1">
              <label htmlFor="action-title-input" className="block font-bold text-slate-800">
                عنوان اقدام <span className="text-rose-600">*</span>
              </label>
              <input
                ref={titleInputRef}
                id="action-title-input"
                type="text"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (e.target.value.trim()) {
                    setFieldErrors((prev) => ({ ...prev, title: undefined }));
                  }
                }}
                placeholder="عنوان دقیق اقدام کنترلی را وارد کنید..."
                className={`w-full px-3 py-2 rounded-xl border bg-slate-50 focus:bg-white text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 ${
                  fieldErrors.title
                    ? 'border-rose-400 focus:ring-rose-200'
                    : 'border-slate-200 focus:ring-indigo-500/20'
                }`}
              />
              {fieldErrors.title && (
                <p className="text-[11px] text-rose-600 font-bold">{fieldErrors.title}</p>
              )}
            </div>

            {/* Editable Description + Small Reference Line */}
            <div className="space-y-1">
              <label htmlFor="action-desc-input" className="block font-bold text-slate-800">
                شرح اقدام
              </label>
              <textarea
                id="action-desc-input"
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="جزئیات اجرایی و مشخصات فنی مداخله کنترلی..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-xs text-slate-800 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 leading-relaxed"
              />
              {refText && (
                <p className="text-[11px] text-slate-500">{refText}</p>
              )}
            </div>

            {/* Simple Persian Control Level Selector */}
            <div className="space-y-1.5">
              <label htmlFor="action-control-level" className="block font-bold text-slate-800">
                سطح کنترل <span className="text-rose-600">*</span>
              </label>
              <select
                id="action-control-level"
                value={controlLevelCode}
                onChange={(e) =>
                  handleControlLevelChange(e.target.value as ControlHierarchyCode)
                }
                className="w-full py-2 px-3 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-900 text-xs"
              >
                {CONTROL_LEVEL_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.simpleLabelFa}
                  </option>
                ))}
              </select>

              {showPpeHighRiskWarning && (
                <div
                  role="alert"
                  className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 flex items-center gap-2 text-[11px] font-bold"
                >
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                  <span>برای ریسک بالا باید کنترل بالادستی هم ثبت شود</span>
                </div>
              )}
            </div>
          </section>

          {/* ========================================================== */}
          {/* SECTION 3: چه کسی و تا کی؟ */}
          {/* ========================================================== */}
          <section className="space-y-3">
            <div className="pb-1.5 border-b border-slate-100">
              <h3 className="text-xs sm:text-sm font-black text-slate-900">
                ۳) چه کسی و تا کی؟
              </h3>
            </div>

            <div className="space-y-1">
              <label htmlFor="action-responsible-role" className="block font-bold text-slate-800">
                نقش مسئول اجرا <span className="text-rose-600">*</span>
              </label>
              <select
                id="action-responsible-role"
                value={responsibleRole}
                onChange={(e) => {
                  setResponsibleRole(e.target.value);
                  setIsRoleManuallyEdited(true);
                  setFieldErrors((prev) => ({ ...prev, responsibleRole: undefined }));
                }}
                className={`w-full py-2 px-3 rounded-xl border bg-slate-50 font-bold text-slate-900 text-xs ${
                  fieldErrors.responsibleRole ? 'border-rose-400' : 'border-slate-200'
                }`}
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.code} value={r.code}>
                    {r.labelFa}
                  </option>
                ))}
              </select>
              {fieldErrors.responsibleRole && (
                <p className="text-[11px] text-rose-600 font-bold">
                  {fieldErrors.responsibleRole}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label className="font-bold text-slate-800">مهلت اجرا</label>
                <button
                  type="button"
                  onClick={() => {
                    if (isManualDueMode) {
                      setIsManualDueMode(false);
                      setManualDueInput('');
                    } else {
                      setIsManualDueMode(true);
                      if (!manualDueInput) {
                        setManualDueInput(autoDuePreview.isoDate);
                      }
                    }
                  }}
                  className="text-[11px] font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer"
                >
                  {isManualDueMode ? 'بازگشت به مهلت خودکار' : 'تغییر دستی'}
                </button>
              </div>

              {isManualDueMode ? (
                <input
                  type="text"
                  value={manualDueInput}
                  onChange={(e) => setManualDueInput(e.target.value)}
                  placeholder="مثال: ۱۴۰۵/۰۴/۱۰ یا 2026-06-01"
                  aria-label="مهلت دستی"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white font-mono text-xs text-slate-900"
                />
              ) : (
                <div className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-slate-700 font-bold tabular-nums">
                  خودکار بر اساس سطح ریسک و کنترل
                </div>
              )}

              <p className="text-[11px] text-slate-500 tabular-nums">
                تاریخ محاسبه‌شده: {autoDuePreview.jalaliDate} ({autoDuePreview.dueDays.toLocaleString('fa-IR')} روزه)
              </p>
            </div>
          </section>

          {/* ========================================================== */}
          {/* SECTION 4: ریسک پس از اقدام (پیش‌بینی) */}
          {/* ========================================================== */}
          <section className="space-y-3">
            <div className="pb-1.5 border-b border-slate-100">
              <h3 className="text-xs sm:text-sm font-black text-slate-900">
                ۴) ریسک پس از اقدام (پیش‌بینی)
              </h3>
            </div>

            <div className="grid grid-cols-2 gap-3">
              {/* ER' Counter */}
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                <span className="block text-[11px] font-bold text-slate-700">
                  ER′ پیش‌بینی‌شده
                </span>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsResidualManuallyEdited(true);
                      setErPrime((v) => Math.max(1, v - 1));
                    }}
                    disabled={erPrime <= 1}
                    aria-label="کاهش ER′"
                    className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-base font-black text-slate-900 font-mono tabular-nums">
                    {erPrime.toLocaleString('fa-IR')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsResidualManuallyEdited(true);
                      setErPrime((v) => Math.min(5, v + 1));
                    }}
                    disabled={erPrime >= 5}
                    aria-label="افزایش ER′"
                    className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* HR' Counter */}
              <div className="p-3 rounded-xl border border-slate-200 bg-slate-50 space-y-1.5">
                <span className="block text-[11px] font-bold text-slate-700">
                  HR′ پیش‌بینی‌شده
                </span>
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setIsResidualManuallyEdited(true);
                      setHrPrime((v) => Math.max(1, v - 1));
                    }}
                    disabled={hrPrime <= 1}
                    aria-label="کاهش HR′"
                    className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-base font-black text-slate-900 font-mono tabular-nums">
                    {hrPrime.toLocaleString('fa-IR')}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setIsResidualManuallyEdited(true);
                      setHrPrime((v) => Math.min(5, v + 1));
                    }}
                    disabled={hrPrime >= 5}
                    aria-label="افزایش HR′"
                    className="w-9 h-9 rounded-lg border border-slate-200 bg-white hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {/* Live R -> R' Preview + Multi-Row Popover */}
            <div className="relative" ref={multiLevelPopoverRef}>
              <div className="p-3 rounded-xl border border-slate-200 bg-white flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-bold tabular-nums">
                  <span className="text-slate-600">تغییر پیش‌بینی‌شده ریسک:</span>
                  <span
                    className={`px-2 py-0.5 rounded border ${getRiskBadgeTone(
                      highestInitialDims.initialScore
                    )}`}
                  >
                    R فعلی: {highestInitialDims.initialScore.toLocaleString('fa-IR')} (
                    {getRiskLevelFa(highestInitialDims.initialScore)})
                  </span>
                  <span aria-hidden="true" className="text-slate-400">
                    ←
                  </span>
                  <span className={`px-2 py-0.5 rounded border ${getRiskBadgeTone(predictedR)}`}>
                    R′ پیش‌بینی‌شده: {predictedR.toLocaleString('fa-IR')} (
                    {getRiskLevelFa(predictedR)})
                  </span>
                </div>

                {hasMultipleDistinctR && (
                  <button
                    type="button"
                    onClick={() => setIsMultiLevelPopoverOpen((v) => !v)}
                    className="flex items-center gap-1 text-[11px] font-bold text-indigo-700 hover:text-indigo-900 cursor-pointer whitespace-nowrap"
                  >
                    <Info className="w-3.5 h-3.5" />
                    <span>فهرست همه سطوح ({multiRowPredictions.length.toLocaleString('fa-IR')})</span>
                  </button>
                )}
              </div>

              {isMultiLevelPopoverOpen && hasMultipleDistinctR && (
                <div
                  role="dialog"
                  aria-label="فهرست ریسک پیش‌بینی‌شده برای ردیف‌ها"
                  className="mt-2 p-3 rounded-xl bg-white border border-slate-200 shadow-lg space-y-2 max-h-48 overflow-y-auto text-[11px]"
                >
                  <div className="flex items-center justify-between font-bold text-slate-800 border-b border-slate-100 pb-1.5">
                    <span>پیش‌بینی به تفکیک ردیف ریسک</span>
                    <button
                      type="button"
                      onClick={() => setIsMultiLevelPopoverOpen(false)}
                      className="text-slate-400 hover:text-slate-700 cursor-pointer"
                    >
                      ✕
                    </button>
                  </div>
                  <div className="divide-y divide-slate-100">
                    {multiRowPredictions.map((rowPred) => (
                      <div
                        key={rowPred.factorResultId}
                        className="py-1.5 flex items-center justify-between gap-2 tabular-nums"
                      >
                        <span className="text-slate-700 truncate">{rowPred.label}</span>
                        <span className="inline-flex items-center gap-1.5 font-mono font-bold text-slate-900 shrink-0">
                          <span>R={rowPred.initialScore.toLocaleString('fa-IR')}</span>
                          <span aria-hidden="true">←</span>
                          <span>R′={rowPred.predictedScore.toLocaleString('fa-IR')}</span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {showAlarpWarning && (
              <div
                role="alert"
                className="p-2.5 rounded-xl bg-amber-50 border border-amber-300 text-amber-900 flex items-start gap-2 text-[11px] font-bold leading-relaxed"
              >
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <span>
                  هشدار ALARP: ریسک پیش‌بینی‌شده پس از این اقدام (
                  {predictedR.toLocaleString('fa-IR')}) همچنان بالا است؛ ثبت اقدام مکمل در سطح کنترل بالاتر پیشنهاد می‌شود.
                </span>
              </div>
            )}
          </section>

          {fieldErrors.submit && (
            <div
              role="alert"
              className="p-3 rounded-xl bg-rose-50 border border-rose-300 text-rose-900 text-xs font-bold"
            >
              {fieldErrors.submit}
            </div>
          )}
        </form>

        {/* Fixed Modal Footer */}
        <div className="shrink-0 flex items-center justify-end gap-2 px-4 py-3 sm:px-6 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            className="px-4 py-2 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer whitespace-nowrap"
          >
            انصراف
          </button>
          <button
            type="submit"
            form="create-corrective-action-form"
            disabled={isSubmitting}
            className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-black text-xs shadow-xs cursor-pointer whitespace-nowrap"
          >
            {isSubmitting
              ? 'در حال ثبت...'
              : isEditMode
              ? 'ذخیره تغییرات'
              : 'ثبت اقدام'}
          </button>
        </div>
      </div>
    </div>
  );
};
