import type { FiveHazardCategory } from '../types';
import { apiFetch } from './authService';

export type AgentOelStatus = 'verified' | 'provisional' | 'conflict' | 'none';
export type AgentCatalogSource = 'data' | 'book' | 'legacy' | 'manual';

export interface AgentCatalogAliasDto {
  id: number;
  aliasRaw: string;
  aliasNorm: string;
  source: string;
  confidence: number;
}

export interface AgentCatalogItemDto {
  id: string;
  category: FiveHazardCategory;
  subcategory: string | null;
  nameFa: string;
  nameEn: string | null;
  casNo: string | null;
  standardUnit: string | null;
  oelTwa: number | null;
  oelStel: number | null;
  oelC: number | null;
  oelSourceRef: string | null;
  oelStatus: AgentOelStatus;
  isActive: boolean;
  inUse: boolean;
  source: AgentCatalogSource;
  legacyHarmfulAgentId: string | null;
  controlAgentKey: string | null;
  needsExpertReview: boolean;
  reviewNote: string | null;
  aliases: AgentCatalogAliasDto[];
  usageRiskCount: number;
  usageExposureCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentCatalogListResponse {
  items: AgentCatalogItemDto[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  countsByCategory: Record<string, number>;
  countsBySource: Record<string, number>;
  countsByOelStatus: Record<string, number>;
}

export interface AgentCatalogQueryParams {
  q?: string;
  category?: string;
  inUseOnly?: boolean;
  oelStatus?: string;
  source?: string;
  needsReviewOnly?: boolean;
  includeInactive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface AgentCatalogPayload {
  category: FiveHazardCategory;
  subcategory?: string | null;
  nameFa: string;
  nameEn?: string | null;
  casNo?: string | null;
  standardUnit?: string | null;
  oelTwa?: number | null;
  oelStel?: number | null;
  oelC?: number | null;
  oelSourceRef?: string | null;
  oelStatus?: AgentOelStatus;
  needsExpertReview?: boolean;
  reviewNote?: string | null;
  aliases?: string[];
}

export const SESSION_EXPIRED_FA_MESSAGE = 'نشست شما منقضی شده است؛ لطفاً دوباره وارد شوید';
export const FORBIDDEN_ACCESS_FA_MESSAGE = 'دسترسی لازم برای این بخش را ندارید';

const RAW_CODE_REGEX = /^[A-Z][A-Z0-9_]+$/;

export class AgentCatalogApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status: number, code?: string) {
    super(message);
    this.name = 'AgentCatalogApiError';
    this.status = status;
    this.code = code;
  }
}

function buildAgentCatalogApiError(
  res: Response,
  data: Record<string, unknown>,
  fallbackMessage: string
): AgentCatalogApiError {
  const code = typeof data.error === 'string' ? data.error.trim() : undefined;
  if (res.status === 401 || code === 'UNAUTHORIZED' || code === 'SESSION_EXPIRED') {
    return new AgentCatalogApiError(SESSION_EXPIRED_FA_MESSAGE, 401, code || 'UNAUTHORIZED');
  }
  if (res.status === 403 || code === 'FORBIDDEN_MODULE_ACCESS') {
    const serverMsg = typeof data.message === 'string' ? data.message.trim() : '';
    return new AgentCatalogApiError(
      serverMsg || FORBIDDEN_ACCESS_FA_MESSAGE,
      403,
      code || 'FORBIDDEN_MODULE_ACCESS'
    );
  }
  const serverMsg = typeof data.message === 'string' ? data.message.trim() : '';
  const readableErr =
    typeof data.error === 'string' && !RAW_CODE_REGEX.test(data.error.trim())
      ? data.error.trim()
      : '';
  return new AgentCatalogApiError(serverMsg || readableErr || fallbackMessage, res.status, code);
}

export async function fetchAgentCatalog(params: AgentCatalogQueryParams = {}): Promise<AgentCatalogListResponse> {
  const qs = new URLSearchParams();
  if (params.q?.trim()) qs.set('q', params.q.trim());
  if (params.category && params.category !== 'all') qs.set('category', params.category);
  if (params.inUseOnly !== undefined) qs.set('inUseOnly', params.inUseOnly ? 'true' : 'false');
  if (params.oelStatus && params.oelStatus !== 'all') qs.set('oelStatus', params.oelStatus);
  if (params.source && params.source !== 'all') qs.set('source', params.source);
  if (params.needsReviewOnly) qs.set('needsReviewOnly', 'true');
  if (params.includeInactive) qs.set('includeInactive', 'true');
  if (params.page) qs.set('page', String(params.page));
  if (params.pageSize) qs.set('pageSize', String(params.pageSize));

  const res = await apiFetch(`/api/agent-catalog?${qs.toString()}`);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw buildAgentCatalogApiError(res, err as Record<string, unknown>, 'خطا در دریافت کاتالوگ واحد عوامل');
  }
  return res.json();
}

export async function checkDuplicateAgentCatalog(params: {
  nameFa: string;
  nameEn?: string;
  casNo?: string;
  excludeId?: string;
}): Promise<{ id: string; nameFa: string; category: string; matchedBy: string } | null> {
  const qs = new URLSearchParams();
  if (params.nameFa.trim()) qs.set('nameFa', params.nameFa.trim());
  if (params.nameEn?.trim()) qs.set('nameEn', params.nameEn.trim());
  if (params.casNo?.trim()) qs.set('casNo', params.casNo.trim());
  if (params.excludeId?.trim()) qs.set('excludeId', params.excludeId.trim());
  const res = await apiFetch(`/api/agent-catalog/check-duplicate?${qs.toString()}`);
  if (!res.ok) return null;
  const data = await res.json();
  return data.duplicate || null;
}

export async function createAgentCatalogEntry(payload: AgentCatalogPayload): Promise<AgentCatalogItemDto> {
  const res = await apiFetch('/api/agent-catalog', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw buildAgentCatalogApiError(res, data as Record<string, unknown>, 'خطا در ثبت عامل جدید');
  }
  return data.item;
}

export async function updateAgentCatalogEntry(
  id: string,
  payload: Partial<AgentCatalogPayload>
): Promise<AgentCatalogItemDto> {
  const res = await apiFetch(`/api/agent-catalog/${encodeURIComponent(id)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw buildAgentCatalogApiError(res, data as Record<string, unknown>, 'خطا در ویرایش عامل');
  }
  return data.item;
}

export async function deactivateAgentCatalogEntry(id: string, reason?: string): Promise<AgentCatalogItemDto> {
  const res = await apiFetch(`/api/agent-catalog/${encodeURIComponent(id)}/deactivate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw buildAgentCatalogApiError(res, data as Record<string, unknown>, 'خطا در غیرفعال‌سازی عامل');
  }
  return data.item;
}

export async function reactivateAgentCatalogEntry(id: string, reason?: string): Promise<AgentCatalogItemDto> {
  const res = await apiFetch(`/api/agent-catalog/${encodeURIComponent(id)}/reactivate`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reason }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw buildAgentCatalogApiError(res, data as Record<string, unknown>, 'خطا در فعال‌سازی مجدد عامل');
  }
  return data.item;
}
