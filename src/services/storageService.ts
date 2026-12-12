import {
  AssessmentRecord,
  AuditLogRecord,
  ControlRuleRecord,
  ControlRuleViolation,
  CorrectiveActionItem,
  ResidualRiskRecord,
  WorkerRecord,
} from '../types';
import defaultAssessments from '../../data/assessments.json';
import defaultWorkers from '../../data/workers.json';
import { apiFetch } from './authService';

export class CorrectiveActionApiError extends Error {
  public readonly blocked?: boolean;
  public readonly violations?: ControlRuleViolation[];
  public readonly status?: number;
  constructor(
    message: string,
    blocked?: boolean,
    violations?: ControlRuleViolation[],
    status?: number
  ) {
    super(message);
    this.name = 'CorrectiveActionApiError';
    this.blocked = blocked;
    this.violations = violations;
    this.status = status;
  }
}

const ASSESSMENTS_KEY = 'petrohra_persistent_assessments_v2';
const WORKERS_KEY = 'petrohra_persistent_workers_v2';
const ACTIONS_KEY = 'petrohra_corrective_actions_v2';

export async function fetchAssessments(): Promise<AssessmentRecord[]> {
  try {
    const local = localStorage.getItem(ASSESSMENTS_KEY);
    if (local) {
      const parsed = JSON.parse(local);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn('Error reading assessments from localStorage:', e);
  }
  return defaultAssessments as AssessmentRecord[];
}

export async function createAssessment(record: Omit<AssessmentRecord, 'id' | 'createdAt'>): Promise<AssessmentRecord> {
  const newRec: AssessmentRecord = {
    ...record,
    id: `REC-${Date.now().toString().slice(-4)}`,
    createdAt: new Date().toLocaleDateString('fa-IR') + ' ' + new Date().toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit' }),
  };

  const current = await fetchAssessments();
  const updated = [newRec, ...current];
  try {
    localStorage.setItem(ASSESSMENTS_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Error saving assessment to localStorage:', e);
  }
  return newRec;
}

export async function deleteAssessment(id: string): Promise<void> {
  const current = await fetchAssessments();
  const updated = current.filter(r => r.id !== id);
  localStorage.setItem(ASSESSMENTS_KEY, JSON.stringify(updated));
}

export async function fetchWorkers(): Promise<WorkerRecord[]> {
  try {
    const local = localStorage.getItem(WORKERS_KEY);
    if (local) {
      const parsed = JSON.parse(local);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn('Error reading workers from localStorage:', e);
  }
  return defaultWorkers as WorkerRecord[];
}

export async function createWorker(worker: Omit<WorkerRecord, 'id'> & { id?: string }): Promise<WorkerRecord> {
  const newWorker: WorkerRecord = {
    ...worker,
    id: worker.id?.trim() || `W-${Date.now().toString().slice(-4)}`,
  };

  const current = await fetchWorkers();
  const updated = [newWorker, ...current.filter(w => w.id !== newWorker.id)];
  try {
    localStorage.setItem(WORKERS_KEY, JSON.stringify(updated));
  } catch (e) {
    console.error('Error saving worker to localStorage:', e);
  }
  return newWorker;
}

export async function deleteWorker(id: string): Promise<void> {
  const current = await fetchWorkers();
  const updated = current.filter(w => w.id !== id);
  localStorage.setItem(WORKERS_KEY, JSON.stringify(updated));
}

// Corrective Actions Connected to PostgreSQL Backend
export async function fetchCorrectiveActions(): Promise<CorrectiveActionItem[]> {
  try {
    const res = await apiFetch('/api/corrective-actions');
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data)) {
        localStorage.setItem(ACTIONS_KEY, JSON.stringify(data));
        return data;
      }
    }
  } catch (e) {
    console.warn('Fetching corrective actions from server failed, falling back to local:', e);
  }

  try {
    const local = localStorage.getItem(ACTIONS_KEY);
    if (local) {
      const parsed = JSON.parse(local);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch (e) {}
  return [];
}

export interface CreateCorrectiveActionRequest extends Partial<CorrectiveActionItem> {
  factorResultIds?: number[];
  jobIds?: string[];
  linkNote?: string;
  selectAllFilteredForAgent?: {
    factorName: string;
    category?: string;
    filters?: AgentGroupsQueryFilters;
  };
}

export async function createCorrectiveActionApi(
  action: CreateCorrectiveActionRequest
): Promise<CorrectiveActionItem> {
  const res = await apiFetch('/api/corrective-actions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(action),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(
      data.message || data.error || 'خطا در ثبت اقدام اصلاحی',
      data.blocked,
      data.violations
    );
  }
  return data.action;
}

export async function updateCorrectiveActionApi(
  id: string,
  updates: CreateCorrectiveActionRequest
): Promise<CorrectiveActionItem> {
  const res = await apiFetch(`/api/corrective-actions/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(
      data.message || data.error || 'خطا در بروزرسانی اقدام اصلاحی',
      data.blocked,
      data.violations
    );
  }
  return data.action;
}

export async function transitionCorrectiveActionApi(
  id: string,
  statusCode: string
): Promise<CorrectiveActionItem> {
  const res = await apiFetch(`/api/corrective-actions/${id}/transition`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ statusCode }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(
      data.message || data.error || 'خطا در تغییر وضعیت اقدام اصلاحی',
      data.blocked,
      data.violations
    );
  }
  return data.action;
}

export async function recordResidualRiskApi(
  actionId: string,
  payload: {
    factorResultId?: number | null;
    er: number;
    hr: number;
    source: 'expert' | 'measurement';
    notes?: string;
  }
): Promise<{
  residualRisk: ResidualRiskRecord;
  alarpWarning: boolean;
  alarpWarningMessage: string | null;
  action: CorrectiveActionItem;
}> {
  const res = await apiFetch(`/api/corrective-actions/${actionId}/residual-risk`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.message || data.error || 'خطا در ثبت ریسک باقی‌مانده');
  }
  return data;
}

export async function deleteCorrectiveActionApi(id: string): Promise<void> {
  const res = await apiFetch(`/api/corrective-actions/${id}`, { method: 'DELETE' });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new CorrectiveActionApiError(data.message || data.error || 'خطا در حذف اقدام اصلاحی');
  }
}

export async function fetchControlRulesApi(): Promise<ControlRuleRecord[]> {
  const res = await apiFetch('/api/corrective-actions/rules');
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data.rules) ? data.rules : [];
}

export async function updateControlRuleApi(
  id: number,
  updates: Partial<{
    title: string;
    messageFa: string;
    isActive: boolean;
    conditionJson: Record<string, unknown>;
  }>
): Promise<ControlRuleRecord> {
  const res = await apiFetch(`/api/corrective-actions/rules/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.message || data.error || 'خطا در بروزرسانی قاعده');
  }
  return data.rule;
}

export async function fetchRiskRowsForLinkingApi(search?: string): Promise<{
  riskRows: Array<{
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
  }>;
  complexes: Array<{ id: string; name: string }>;
  units: Array<{ id: string; complexId: string; name: string }>;
  jobs: Array<{ id: string; unitId: string; complexId: string; title: string }>;
}> {
  const q = search ? `?search=${encodeURIComponent(search)}` : '';
  const res = await apiFetch(`/api/corrective-actions/risk-rows${q}`);
  const data = await res.json().catch(() => ({}));
  return {
    riskRows: Array.isArray(data.riskRows) ? data.riskRows : [],
    complexes: Array.isArray(data.complexes) ? data.complexes : [],
    units: Array.isArray(data.units) ? data.units : [],
    jobs: Array.isArray(data.jobs) ? data.jobs : [],
  };
}

export async function fetchCorrectiveAuditLogsApi(entityId?: string): Promise<AuditLogRecord[]> {
  const q = entityId ? `?entityId=${encodeURIComponent(entityId)}` : '';
  const res = await apiFetch(`/api/corrective-actions/audit-logs${q}`);
  const data = await res.json().catch(() => ({}));
  return Array.isArray(data.logs) ? data.logs : [];
}

export async function fetchRiskMapApi(): Promise<import('../types').RiskMapResponse> {
  const res = await apiFetch('/api/corrective-actions/risk-map');
  if (!res.ok) {
    throw new CorrectiveActionApiError('خطا در دریافت نقشه ریسک', undefined, undefined, res.status);
  }
  return res.json();
}

export async function fetchTopPriorityRiskRowsApi(
  limit = 10,
  method: import('../types').TopPriorityMethod = 'simple'
): Promise<import('../types').TopPriorityRiskResponse> {
  const res = await apiFetch(
    `/api/corrective-actions/top-priorities?limit=${encodeURIComponent(String(limit))}&method=${encodeURIComponent(method)}`
  );
  if (!res.ok) {
    throw new CorrectiveActionApiError(
      'خطا در دریافت ۱۰ اولویت اول ریسک',
      undefined,
      undefined,
      res.status
    );
  }
  return res.json();
}

export interface AgentGroupsQueryFilters {
  search?: string;
  riskLevel?: 'all' | 'high' | 'moderate';
  category?: 'all' | import('../types').FiveHazardCategory;
  complexId?: string;
  unitId?: string;
  withoutActionOnly?: boolean;
  page?: number;
  pageSize?: number;
}

function buildAgentFilterSearchParams(filters: AgentGroupsQueryFilters): URLSearchParams {
  const sp = new URLSearchParams();
  if (filters.search?.trim()) sp.set('search', filters.search.trim());
  if (filters.riskLevel && filters.riskLevel !== 'all') sp.set('riskLevel', filters.riskLevel);
  if (filters.category && filters.category !== 'all') sp.set('category', filters.category);
  if (filters.complexId) sp.set('complexId', filters.complexId);
  if (filters.unitId) sp.set('unitId', filters.unitId);
  if (filters.withoutActionOnly) sp.set('withoutActionOnly', 'true');
  if (filters.page) sp.set('page', String(filters.page));
  if (filters.pageSize) sp.set('pageSize', String(filters.pageSize));
  return sp;
}

export async function fetchAgentRiskGroupsApi(
  filters: AgentGroupsQueryFilters
): Promise<import('../types').AgentGroupsResponse> {
  const sp = buildAgentFilterSearchParams(filters);
  const res = await apiFetch(`/api/corrective-actions/agent-groups?${sp.toString()}`);
  if (!res.ok) {
    throw new CorrectiveActionApiError(
      'خطا در دریافت گروه‌بندی عوامل زیان‌آور',
      undefined,
      undefined,
      res.status
    );
  }
  return res.json();
}

export async function fetchAgentGroupRowsApi(
  params: AgentGroupsQueryFilters & { factorName: string; category?: string }
): Promise<import('../types').AgentGroupRowsResponse> {
  const sp = buildAgentFilterSearchParams(params);
  sp.set('factorName', params.factorName);
  if (params.category && params.category !== 'all') sp.set('category', params.category);
  const res = await apiFetch(`/api/corrective-actions/agent-groups/rows?${sp.toString()}`);
  if (!res.ok) {
    throw new CorrectiveActionApiError('خطا در دریافت ردیف‌های عامل');
  }
  return res.json();
}

export async function fetchRiskRowDetailApi(
  factorResultId: number
): Promise<import('../types').RiskRowDetailResponse> {
  const res = await apiFetch(`/api/corrective-actions/risk-rows/${factorResultId}`);
  if (!res.ok) {
    throw new CorrectiveActionApiError('خطا در دریافت جزئیات ردیف ریسک');
  }
  return res.json();
}

export async function fetchRiskRowSuggestionsApi(
  factorResultId: number
): Promise<import('../types').SuggestionsGenerationResponse> {
  const res = await apiFetch(`/api/corrective-actions/risk-rows/${factorResultId}/suggestions`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در دریافت پیشنهادهای اقدام اصلاحی');
  }
  return data;
}

export async function regenerateRiskRowSuggestionsApi(
  factorResultId: number
): Promise<import('../types').SuggestionsGenerationResponse> {
  const res = await apiFetch(
    `/api/corrective-actions/risk-rows/${factorResultId}/suggestions/generate`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ regenerate: true }),
    }
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در تولید مجدد پیشنهادهای اقدام اصلاحی');
  }
  return data;
}

export async function rankRiskRowSuggestionsApi(
  factorResultId: number,
  params: {
    method: import('../types').McdmMethod;
    weights?: Partial<Record<import('../types').McdmCriterionKey, number>>;
  }
): Promise<import('../types').McdmRankingResponse> {
  const res = await apiFetch(`/api/corrective-actions/risk-rows/${factorResultId}/rank`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در رتبه‌بندی چندمعیاره اقدامات');
  }
  return data;
}

export async function fetchAgentGroupSuggestionsApi(params: {
  factorName: string;
  category?: string;
  filters?: AgentGroupsQueryFilters;
  regenerate?: boolean;
}): Promise<import('../types').SuggestionsGenerationResponse> {
  const res = await apiFetch('/api/corrective-actions/agent-groups/suggestions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در دریافت پیشنهادهای گروه عامل');
  }
  return data;
}

export async function rankAgentGroupSuggestionsApi(params: {
  factorName: string;
  category?: string;
  filters?: AgentGroupsQueryFilters;
  method: import('../types').McdmMethod;
  weights?: Partial<Record<import('../types').McdmCriterionKey, number>>;
}): Promise<import('../types').McdmRankingResponse> {
  const res = await apiFetch('/api/corrective-actions/agent-groups/rank', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در رتبه‌بندی چندمعیاره گروه عامل');
  }
  return data;
}

export async function fetchMcdmWeightsApi(): Promise<import('../types').McdmWeightsConfig> {
  const res = await apiFetch('/api/corrective-actions/mcdm/weights');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در دریافت وزن معیارها');
  }
  return data;
}

export async function updateMcdmWeightsApi(
  weights: Partial<Record<import('../types').McdmCriterionKey, number>>
): Promise<import('../types').McdmWeightsConfig> {
  const res = await apiFetch('/api/corrective-actions/mcdm/weights', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ weights }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در ذخیره وزن معیارها');
  }
  return data.config;
}

export async function fetchControlActionAgentsApi(): Promise<
  import('../types').ControlActionAgentRecord[]
> {
  const res = await apiFetch('/api/corrective-actions/library/agents');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(
      data.error || 'خطا در دریافت فهرست عوامل کتابخانه اقدامات'
    );
  }
  return Array.isArray(data.agents) ? data.agents : [];
}

export async function fetchControlActionLibraryApi(filters?: {
  category?: string;
  status?: string;
  search?: string;
}): Promise<import('../types').ControlActionLibraryItem[]> {
  const sp = new URLSearchParams();
  if (filters?.category && filters.category !== 'all') sp.set('category', filters.category);
  if (filters?.status && filters.status !== 'all') sp.set('status', filters.status);
  if (filters?.search?.trim()) sp.set('search', filters.search.trim());
  const qs = sp.toString() ? `?${sp.toString()}` : '';
  const res = await apiFetch(`/api/corrective-actions/library${qs}`);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در دریافت کتابخانه اقدامات');
  }
  return Array.isArray(data.items) ? data.items : [];
}

export async function createControlActionLibraryApi(
  input: import('../types').ControlActionLibraryInput
): Promise<import('../types').ControlActionLibraryItem> {
  const res = await apiFetch('/api/corrective-actions/library', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در افزودن اقدام به کتابخانه');
  }
  return data.item;
}

export async function updateControlActionLibraryApi(
  id: number,
  updates: Partial<import('../types').ControlActionLibraryInput>
): Promise<import('../types').ControlActionLibraryItem> {
  const res = await apiFetch(`/api/corrective-actions/library/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(updates),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در ویرایش ردیف کتابخانه');
  }
  return data.item;
}

export async function toggleControlActionLibraryStatusApi(
  id: number,
  status: import('../types').ControlActionLibraryStatus
): Promise<import('../types').ControlActionLibraryItem> {
  const res = await apiFetch(`/api/corrective-actions/library/${id}/status`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در تغییر وضعیت ردیف کتابخانه');
  }
  return data.item;
}

export async function importControlActionLibraryJsonApi(
  payload: unknown
): Promise<{
  inserted: number;
  updated: number;
  agentsUpserted: number;
  aliasesSynced: number;
  legacyDeactivated: number;
  items: import('../types').ControlActionLibraryItem[];
}> {
  const body = Array.isArray(payload) ? { items: payload } : payload;
  const res = await apiFetch('/api/corrective-actions/library/import', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در ورود گروهی JSON به کتابخانه');
  }
  return data;
}

export async function fetchControlLevelReductionDefaultsApi(): Promise<
  import('../types').ControlLevelReductionDefaultItem[]
> {
  const res = await apiFetch('/api/corrective-actions/control-level-defaults');
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در دریافت جدول کاهش ریسک پیش‌فرض');
  }
  return Array.isArray(data.items) ? data.items : [];
}

export async function updateControlLevelReductionDefaultsApi(
  items: Array<{
    controlLevelCode: import('../types').ControlHierarchyCode;
    erReduction: number;
    hrReduction: number;
    feasibility: number;
    speed: number;
    relativeCost: number;
  }>
): Promise<import('../types').ControlLevelReductionDefaultItem[]> {
  const res = await apiFetch('/api/corrective-actions/control-level-defaults', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new CorrectiveActionApiError(data.error || 'خطا در ذخیره جدول کاهش ریسک پیش‌فرض');
  }
  return Array.isArray(data.items) ? data.items : [];
}

export async function requestAiCorrectiveActionRecommendation(params: {
  hazardCategory: string;
  chapterNumber: number;
  hazardSource: string;
  measuredLevel?: string | number;
  unit?: string;
  jobTitle?: string;
  currentControls?: string;
}): Promise<CorrectiveActionItem> {
  const res = await apiFetch('/api/corrective-actions/ai-recommend', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const data = await res.json();
  return data.recommendation;
}

export async function fetchDatabaseStatus(): Promise<any> {
  try {
    const res = await apiFetch('/api/system/db-status');
    if (res.ok) return await res.json();
  } catch (e) {}
  return { storage: 'LOCAL_SERVER_HARD_DRIVE', isLocalHardDrive: true, isCloudDatabase: false };
}

export async function fetchOfflineModelMetadata(): Promise<any> {
  try {
    const res = await apiFetch('/api/ai/offline-model-metadata');
    if (res.ok) return await res.json();
  } catch (e) {}
  return null;
}

export async function saveCorrectiveActions(actions: CorrectiveActionItem[]): Promise<void> {
  try {
    localStorage.setItem(ACTIONS_KEY, JSON.stringify(actions));
  } catch (e) {}
}
