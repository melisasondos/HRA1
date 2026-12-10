import type { NioshReferenceTableRecord, NioshReferenceTableType } from '../types';
import { apiFetch } from './authService';

export async function fetchNioshReferenceTables(): Promise<NioshReferenceTableRecord[]> {
  const res = await apiFetch('/api/niosh-reference-tables');
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || data.message || 'خطا در دریافت جدول‌های مرجع نایوش از سرور');
  }
  return Array.isArray(data.items) ? data.items : [];
}

export async function saveNioshReferenceTableApi(
  tableType: NioshReferenceTableType,
  payload: {
    csvText: string;
    source: string;
    approvedDate: string;
    approvedBy: string;
    notes?: string;
  }
): Promise<NioshReferenceTableRecord> {
  const res = await apiFetch(`/api/niosh-reference-tables/${encodeURIComponent(tableType)}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || data.message || 'خطا در ذخیره جدول مرجع نایوش در پایگاه داده');
  }
  return data.item as NioshReferenceTableRecord;
}

export async function deleteNioshReferenceTableApi(
  tableType: NioshReferenceTableType
): Promise<void> {
  const res = await apiFetch(`/api/niosh-reference-tables/${encodeURIComponent(tableType)}`, {
    method: 'DELETE',
  });
  const data = await res.json();
  if (!res.ok || !data.success) {
    throw new Error(data.error || data.message || 'خطا در حذف جدول مرجع نایوش');
  }
}
