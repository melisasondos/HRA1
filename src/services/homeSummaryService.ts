import { apiFetch } from './authService';
import type {
  HomeSummaryDto,
  OelSuspectRowItem,
  OrgSummaryComplexReportDto,
  OrgSummaryComplexRowDto,
} from '../types';

export async function fetchHomeSummary(options?: {
  refresh?: boolean;
  complexId?: string | null;
}): Promise<HomeSummaryDto> {
  const params = new URLSearchParams();
  if (options?.refresh) params.set('refresh', '1');
  if (options?.complexId) params.set('complexId', options.complexId);
  const qs = params.toString() ? `?${params.toString()}` : '';
  const response = await apiFetch(`/api/home-summary${qs}`);
  if (!response.ok) {
    let message = 'خطا در دریافت وضعیت ریسک‌های بهداشت حرفه‌ای';
    try {
      const errBody = await response.json();
      if (errBody?.error) message = String(errBody.error);
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as HomeSummaryDto;
}

export async function fetchOelSuspectRows(options?: {
  complexId?: string | null;
}): Promise<{ rows: OelSuspectRowItem[]; totalCount: number }> {
  const qs = options?.complexId
    ? `?complexId=${encodeURIComponent(options.complexId)}`
    : '';
  const response = await apiFetch(`/api/home/oel-suspect-rows${qs}`);
  if (!response.ok) {
    let message = 'خطا در دریافت فهرست ردیف‌های با حد مجاز در دست بازبینی';
    try {
      const errBody = await response.json();
      if (errBody?.error) message = String(errBody.error);
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as { rows: OelSuspectRowItem[]; totalCount: number };
}

export async function fetchOrgSummaryComplex(options?: {
  complexId?: string | null;
}): Promise<OrgSummaryComplexReportDto> {
  const qs = options?.complexId
    ? `?complexId=${encodeURIComponent(options.complexId)}`
    : '';
  const response = await apiFetch(`/api/org-summary-complex${qs}`);
  if (!response.ok) {
    let message = 'خطا در دریافت خلاصه رسمی مجتمع‌ها';
    try {
      const errBody = await response.json();
      if (errBody?.error) message = String(errBody.error);
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as OrgSummaryComplexReportDto;
}

export async function updateOrgSummaryComplex(
  id: number,
  payload: {
    jobsUpdated: number;
    risksTotal: number;
    acceptable: number;
    low: number;
    medium: number;
    reason: string;
  }
): Promise<{ row: OrgSummaryComplexRowDto; batchId: string; auditId: number }> {
  const response = await apiFetch(`/api/admin/org-summary-complex/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    let message = 'خطا در ویرایش خلاصه رسمی مجتمع';
    try {
      const errBody = await response.json();
      if (errBody?.error || errBody?.message) {
        message = String(errBody.message || errBody.error);
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as {
    row: OrgSummaryComplexRowDto;
    batchId: string;
    auditId: number;
  };
}

export async function rollbackOrgSummaryComplex(payload: {
  batchId: string;
  reason?: string;
}): Promise<{
  restoredCount: number;
  rolledBackBatchId: string;
  rollbackAuditBatchId: string;
}> {
  const response = await apiFetch('/api/admin/org-summary-complex/rollback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    let message = 'خطا در بازگردانی ویرایش خلاصه رسمی';
    try {
      const errBody = await response.json();
      if (errBody?.error || errBody?.message) {
        message = String(errBody.message || errBody.error);
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as {
    restoredCount: number;
    rolledBackBatchId: string;
    rollbackAuditBatchId: string;
  };
}

export async function fetchOrgSummaryAssessmentRows(options?: {
  complexId?: string | null;
}): Promise<{ rows: import('../types').OrgSummaryAssessmentRowDto[]; totalCount: number }> {
  const qs = options?.complexId
    ? `?complexId=${encodeURIComponent(options.complexId)}`
    : '';
  const response = await apiFetch(`/api/org-summary-assessment${qs}`);
  if (!response.ok) {
    let message = 'خطا در دریافت فهرست مشاغل رسمی';
    try {
      const errBody = await response.json();
      if (errBody?.error) message = String(errBody.error);
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as {
    rows: import('../types').OrgSummaryAssessmentRowDto[];
    totalCount: number;
  };
}

export async function updateOrgSummaryAssessment(
  id: number,
  payload: {
    employeesOfficial: number;
    employeesContract: number;
    risksTotal: number;
    acceptable: number;
    low: number;
    medium: number;
    reason: string;
  }
): Promise<{
  row: import('../types').OrgSummaryAssessmentRowDto;
  batchId: string;
  auditId: number;
}> {
  const response = await apiFetch(`/api/admin/org-summary-assessment/${id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    let message = 'خطا در ویرایش ردیف شغل رسمی';
    try {
      const errBody = await response.json();
      if (errBody?.error || errBody?.message) {
        message = String(errBody.message || errBody.error);
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as {
    row: import('../types').OrgSummaryAssessmentRowDto;
    batchId: string;
    auditId: number;
  };
}

export async function rollbackOrgSummaryAssessment(payload: {
  batchId: string;
  reason?: string;
}): Promise<{
  restoredCount: number;
  rolledBackBatchId: string;
  rollbackAuditBatchId: string;
}> {
  const response = await apiFetch('/api/admin/org-summary-assessment/rollback', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    let message = 'خطا در بازگردانی ویرایش';
    try {
      const errBody = await response.json();
      if (errBody?.error || errBody?.message) {
        message = String(errBody.message || errBody.error);
      }
    } catch {
      // ignore json parse failure
    }
    throw new Error(message);
  }
  return (await response.json()) as {
    restoredCount: number;
    rolledBackBatchId: string;
    rollbackAuditBatchId: string;
  };
}

