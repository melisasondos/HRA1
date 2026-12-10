import type { ReferenceValueCategory, ReferenceValueEntry, ReferenceValueStatus } from '../types';
import { apiFetch } from './authService';

export async function fetchReferenceValues(category?: ReferenceValueCategory): Promise<ReferenceValueEntry[]> {
  const query = category ? `?category=${encodeURIComponent(category)}` : '';
  const res = await apiFetch(`/api/reference-values${query}`);
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || data.message || 'خطا در دریافت جدول مقادیر مرجع از سرور');
  }
  return Array.isArray(data.items) ? data.items : [];
}

export async function upsertReferenceValueApi(payload: {
  id?: string;
  category: ReferenceValueCategory;
  factorType: string;
  title: string;
  actionLimit: number | null;
  oel: number | null;
  unit: string;
  source: string;
  approvedDate?: string;
  approvedBy?: string;
  status?: ReferenceValueStatus;
  notes?: string;
}): Promise<ReferenceValueEntry> {
  const endpoint = payload.id
    ? `/api/reference-values/${encodeURIComponent(payload.id)}`
    : '/api/reference-values';
  const method = payload.id ? 'PUT' : 'POST';

  const res = await apiFetch(endpoint, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || data.message || 'خطا در ذخیره مقدار مرجع در پایگاه داده');
  }
  return data.item as ReferenceValueEntry;
}

export async function deleteReferenceValueApi(id: string): Promise<void> {
  const res = await apiFetch(`/api/reference-values/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || data.message || 'خطا در حذف مقدار مرجع');
  }
}
