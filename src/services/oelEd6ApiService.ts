import { apiFetch } from './authService';

export type OelStatus = 'draft' | 'expert_verified' | 'rejected';
export type QuarantineIssue =
  | 'multi_limit'
  | 'ppm_ge_100'
  | 'non_numeric'
  | 'no_limit'
  | 'unitless';
export type QuarantineReviewStatus = 'needs_review' | 'accepted_as_note' | 'ignored' | 'resolved';

export interface OfficialOelDto {
  id: number;
  agentId: string | null;
  edition: number;
  editionYear: string | null;
  cas: string | null;
  nameFa: string;
  nameEn: string | null;
  twa8hValue: number | null;
  twa8hUnit: string | null;
  stelValue: number | null;
  stelUnit: string | null;
  ceilingValue: number | null;
  ceilingUnit: string | null;
  notations: string | null;
  skin: boolean;
  particulateFraction: string | null;
  mw: number | null;
  sourcePage: string | null;
  sourceNote: string | null;
  status: OelStatus;
  verifiedByUserId: number | null;
  verifiedAt: string | null;
}

export interface AgentOelBundleDto {
  agentId: string;
  officialEd6: OfficialOelDto[];
  comparisonEd5: Array<{
    id: number;
    edition: number;
    editionYear: string;
    nameFa: string;
    twa8hValue: number | null;
    twa8hUnit: string | null;
    stelValue: number | null;
    stelUnit: string | null;
    ceilingValue: number | null;
    ceilingUnit: string | null;
    sourceNote: string | null;
  }>;
  mapping: {
    mappingType: 'exact' | 'group' | 'particulate_nos' | 'none';
    note: string | null;
    confirmedByExpert: boolean;
  } | null;
  profileLimitsUnverified: Array<{
    value: string;
    unit: string | null;
    count: number;
    labelFa: string;
  }>;
  latestMeasurement: {
    found: boolean;
    labelFa: string;
    fallbackLevel: 0 | 1 | 2 | null;
    matchLevel: 'unit' | 'job_group' | 'complex' | null;
    measurement: {
      measurementYear: number;
      metric: string;
      value: number | null;
      censoredFlag: boolean;
      censoredBelow: number | null;
      valueUnit: string | null;
      sourceFile: string;
      sourceRef: string;
    } | null;
  } | null;
  evaluation: {
    oel_edition: 6;
    status: string;
    statusDetailFa: string;
    ratio: number | null;
    nearLimitThreshold: number;
    exposure_year: number | null;
    fallback_level: 0 | 1 | 2 | null;
    shift_hours: number | null;
    adjusted_limit: number | null;
    display_rounded_limit: number | null;
    base_limit: number | null;
    limit_unit: string | null;
    shift_rule_year: number | null;
    shift_rule_method: string | null;
    shift_rule_note: string | null;
    source_file: string | null;
    censored_flag: boolean;
    censored_below: number | null;
    suggested_er: number | null;
  } | null;
  noiseTableEd6?: Array<{
    durationHours: number;
    durationLabelFa: string;
    oelDba: number;
    alDba: number;
  }>;
}

export interface ReviewQueueItemDto {
  sampleId: number;
  agentId: string | null;
  agentNameFa: string;
  issue: QuarantineIssue;
  reviewStatus: QuarantineReviewStatus;
  rowCount: number;
  sampleValues: string[];
}

export interface ReviewQueueResponseDto {
  items: ReviewQueueItemDto[];
  countsByIssue: Record<string, number>;
  totalGroups: number;
}

export interface Ed5ComparisonItemDto {
  agentId: string | null;
  nameFa: string;
  nameEn: string | null;
  ed5: {
    twa: number | null;
    twaUnit: string | null;
    stel: number | null;
    stelUnit: string | null;
    ceiling: number | null;
    ceilingUnit: string | null;
    note: string | null;
  };
  ed6: {
    id: number | null;
    twa: number | null;
    twaUnit: string | null;
    stel: number | null;
    stelUnit: string | null;
    ceiling: number | null;
    ceilingUnit: string | null;
    status: OelStatus | 'missing';
    note: string | null;
  };
  changed: boolean;
}

export interface ConflictsResponseDto {
  reportVsEd6: Array<{
    measurementId: number;
    agentId: string;
    agentNameFa: string;
    complexName: string;
    measurementYear: number;
    metric: string;
    value: number | null;
    valueUnit: string | null;
    limitUsedInReport: number | null;
    evaluationInReport: string | null;
    evaluationEd6: string;
    ratioEd6: number | null;
    adjustedLimitEd6: number | null;
    sourceFile: string;
  }>;
  oelVsEr: Array<{
    factorResultId: number;
    agentId: string;
    agentNameFa: string;
    jobTitle: string;
    complexName: string;
    storedEr: number | null;
    storedHr: number | null;
    storedScore: number | null;
    suggestedEr: number | null;
    evaluationEd6: string;
    ratioEd6: number | null;
  }>;
}

export interface ShiftRuleDto {
  id: number;
  sourceYear: number;
  agentClass: string;
  shiftHours: string;
  method: string;
  multiplier: number | null;
  evidenceRef: string | null;
  expertConfirmed: boolean;
}

async function parseOelJson<T>(res: Response, fallbackMsg: string): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401) {
      throw new Error('نشست شما منقضی شده است؛ لطفاً دوباره وارد شوید');
    }
    const msg = typeof data.message === 'string' ? data.message.trim() : '';
    throw new Error(msg || fallbackMsg);
  }
  return data as T;
}

export async function fetchAgentOelBundle(agentId: string): Promise<AgentOelBundleDto> {
  const res = await apiFetch(`/api/oel/official/${encodeURIComponent(agentId)}`);
  return parseOelJson<AgentOelBundleDto>(res, 'خطا در دریافت جزئیات حد رسمی ویرایش ۶');
}

export async function verifyOfficialOelEntry(
  id: number,
  decision: 'expert_verified' | 'rejected',
  note?: string
): Promise<OfficialOelDto> {
  const res = await apiFetch(`/api/oel/official/${id}/verify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, note: note || '' }),
  });
  return parseOelJson<OfficialOelDto>(res, 'خطا در ثبت تأیید یا رد حد رسمی OEL');
}

export async function fetchOelReviewQueue(params?: {
  issue?: string;
  status?: string;
  q?: string;
}): Promise<ReviewQueueResponseDto> {
  const sp = new URLSearchParams();
  if (params?.issue && params.issue !== 'all') sp.set('issue', params.issue);
  if (params?.status && params.status !== 'all') sp.set('status', params.status);
  if (params?.q?.trim()) sp.set('q', params.q.trim());
  const qs = sp.toString();
  const res = await apiFetch(`/api/oel/review-queue${qs ? `?${qs}` : ''}`);
  return parseOelJson<ReviewQueueResponseDto>(res, 'خطا در دریافت صف بررسی کارشناس');
}

export async function submitReviewQueueDecision(
  sampleId: number,
  decision: 'accepted_as_note' | 'ignored',
  note?: string
): Promise<{ updatedCount: number }> {
  const res = await apiFetch(`/api/oel/review-queue/${sampleId}/decision`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ decision, note: note || '', applyToAgentIssue: true }),
  });
  return parseOelJson<{ updatedCount: number }>(res, 'خطا در ثبت تصمیم صف بررسی');
}

export async function fetchEd5VsEd6Comparison(): Promise<{ items: Ed5ComparisonItemDto[]; total: number }> {
  const res = await apiFetch('/api/oel/ed5-comparison');
  return parseOelJson<{ items: Ed5ComparisonItemDto[]; total: number }>(
    res,
    'خطا در دریافت مقایسه ویرایش ۵ و ۶'
  );
}

export async function fetchOelConflicts(): Promise<ConflictsResponseDto> {
  const res = await apiFetch('/api/oel/conflicts');
  return parseOelJson<ConflictsResponseDto>(res, 'خطا در دریافت تعارض‌های OEL و ER');
}

export async function fetchOelShiftRules(): Promise<{ items: ShiftRuleDto[] }> {
  const res = await apiFetch('/api/oel/shift-rules');
  return parseOelJson<{ items: ShiftRuleDto[] }>(res, 'خطا در دریافت قواعد تعدیل شیفت');
}

export async function fetchOelSettings(): Promise<{ nearLimitThreshold: number }> {
  const res = await apiFetch('/api/oel/settings');
  return parseOelJson<{ nearLimitThreshold: number }>(res, 'خطا در دریافت تنظیمات OEL');
}

export async function updateOelSettings(
  nearLimitThreshold: number
): Promise<{ nearLimitThreshold: number }> {
  const res = await apiFetch('/api/oel/settings', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ nearLimitThreshold }),
  });
  return parseOelJson<{ nearLimitThreshold: number }>(
    res,
    'خطا در ذخیره آستانه نزدیک حد'
  );
}
