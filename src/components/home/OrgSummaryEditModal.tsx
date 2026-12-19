import React, { useEffect, useState } from 'react';
import { History, RotateCcw, Save, X } from 'lucide-react';
import type { OrgSummaryAuditEntryDto, OrgSummaryComplexRowDto } from '../../types';
import {
  rollbackOrgSummaryComplex,
  updateOrgSummaryComplex,
} from '../../services/homeSummaryService';
import { formatFaNumber, toFaDigits } from '../../utils/persianAndExport';

interface OrgSummaryEditModalProps {
  isOpen: boolean;
  onClose: () => void;
  complexes: OrgSummaryComplexRowDto[];
  recentEdits: OrgSummaryAuditEntryDto[];
  onSaved: () => Promise<void> | void;
}

function formatDateTimeFa(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return toFaDigits(iso);
  try {
    return new Intl.DateTimeFormat('fa-IR', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return toFaDigits(iso.slice(0, 16));
  }
}

function calcPct(part: number, total: number): number {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) return 0;
  return Math.round((part / total) * 1000) / 10;
}

export const OrgSummaryEditModal: React.FC<OrgSummaryEditModalProps> = ({
  isOpen,
  onClose,
  complexes,
  recentEdits,
  onSaved,
}) => {
  const [selectedId, setSelectedId] = useState<number>(() => complexes[0]?.id || 0);
  const [jobsUpdated, setJobsUpdated] = useState('');
  const [risksTotal, setRisksTotal] = useState('');
  const [acceptable, setAcceptable] = useState('');
  const [low, setLow] = useState('');
  const [medium, setMedium] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [rollingBackBatch, setRollingBackBatch] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const selectedRow = complexes.find((c) => c.id === selectedId) || complexes[0] || null;

  useEffect(() => {
    if (!isOpen) return;
    const row = complexes.find((c) => c.id === selectedId) || complexes[0];
    if (!row) return;
    setSelectedId(row.id);
    setJobsUpdated(String(row.jobsUpdated));
    setRisksTotal(String(row.risksTotal));
    setAcceptable(String(row.acceptable));
    setLow(String(row.low));
    setMedium(String(row.medium));
    setReason('');
    setErrorMsg(null);
    setSuccessMsg(null);
  }, [isOpen, selectedId, complexes]);

  if (!isOpen) return null;

  const numJobs = Number(jobsUpdated);
  const numTotal = Number(risksTotal);
  const numAcc = Number(acceptable);
  const numLow = Number(low);
  const numMed = Number(medium);
  const sumParts =
    (Number.isFinite(numAcc) ? numAcc : 0) +
    (Number.isFinite(numLow) ? numLow : 0) +
    (Number.isFinite(numMed) ? numMed : 0);
  const sumMismatch = Number.isFinite(numTotal) && sumParts !== numTotal;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRow) return;
    setErrorMsg(null);
    setSuccessMsg(null);

    if (sumMismatch) {
      setErrorMsg(
        `جمع سطوح (${formatFaNumber(sumParts)}) باید دقیقاً برابر کل ریسک‌ها (${formatFaNumber(numTotal)}) باشد.`
      );
      return;
    }
    if (!reason.trim()) {
      setErrorMsg('ثبت دلیل ویرایش الزامی است.');
      return;
    }

    setSaving(true);
    try {
      const res = await updateOrgSummaryComplex(selectedRow.id, {
        jobsUpdated: Math.round(numJobs),
        risksTotal: Math.round(numTotal),
        acceptable: Math.round(numAcc),
        low: Math.round(numLow),
        medium: Math.round(numMed),
        reason: reason.trim(),
      });
      setSuccessMsg(`تغییرات «${res.row.complex}» ذخیره شد و در audit_log ثبت گردید.`);
      setReason('');
      await onSaved();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در ذخیره تغییرات');
    } finally {
      setSaving(false);
    }
  };

  const handleRollback = async (batchId: string) => {
    setErrorMsg(null);
    setSuccessMsg(null);
    setRollingBackBatch(batchId);
    try {
      await rollbackOrgSummaryComplex({ batchId });
      setSuccessMsg('ویرایش با موفقیت بازگردانی شد.');
      await onSaved();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'خطا در بازگردانی ویرایش');
    } finally {
      setRollingBackBatch(null);
    }
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="org-summary-edit-title"
    >
      <div className="bg-white rounded-2xl border border-[#E3E8EE] shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden text-right">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E3E8EE]">
          <div>
            <h2 id="org-summary-edit-title" className="text-base font-black text-slate-900">
              ویرایش اعداد خلاصه‌ی رسمی سازمان
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              فقط مخصوص مدیر ارشد سیستم؛ هر تغییر در تاریخچه‌ی بازبینی ثبت شده و قابل بازگردانی است.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {errorMsg && (
            <div className="rounded-xl border border-[#D1495B]/40 bg-[#D1495B]/10 px-3.5 py-2.5 text-xs font-bold text-[#D1495B]">
              {errorMsg}
            </div>
          )}
          {successMsg && (
            <div className="rounded-xl border border-[#2E9E62]/40 bg-[#2E9E62]/10 px-3.5 py-2.5 text-xs font-bold text-[#217A4A]">
              {successMsg}
            </div>
          )}

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                انتخاب مجتمع
              </label>
              <select
                value={selectedId}
                onChange={(e) => setSelectedId(Number(e.target.value))}
                className="w-full rounded-xl border border-[#E3E8EE] bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
              >
                {complexes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.complex} — کل ریسک‌ها: {formatFaNumber(c.risksTotal)}
                  </option>
                ))}
              </select>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  مشاغل رسمی
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={jobsUpdated}
                  onChange={(e) => setJobsUpdated(e.target.value)}
                  className="w-full rounded-xl border border-[#E3E8EE] px-2.5 py-2 text-xs font-bold tabular-nums text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-600 mb-1">
                  کل ریسک‌ها
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={risksTotal}
                  onChange={(e) => setRisksTotal(e.target.value)}
                  className="w-full rounded-xl border border-[#E3E8EE] px-2.5 py-2 text-xs font-black tabular-nums text-[#24476B] focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#217A4A] mb-1">
                  قابل قبول ({toFaDigits(calcPct(numAcc, numTotal))}٪)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={acceptable}
                  onChange={(e) => setAcceptable(e.target.value)}
                  className="w-full rounded-xl border border-[#2E9E62]/40 px-2.5 py-2 text-xs font-bold tabular-nums text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#2E9E62]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#9C7B00] mb-1">
                  کم‌اهمیت ({toFaDigits(calcPct(numLow, numTotal))}٪)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={low}
                  onChange={(e) => setLow(e.target.value)}
                  className="w-full rounded-xl border border-[#E6B800]/60 px-2.5 py-2 text-xs font-bold tabular-nums text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#E6B800]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-[#C25A14] mb-1">
                  اهمیت متوسط ({toFaDigits(calcPct(numMed, numTotal))}٪)
                </label>
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={medium}
                  onChange={(e) => setMedium(e.target.value)}
                  className="w-full rounded-xl border border-[#F07C2E]/50 px-2.5 py-2 text-xs font-bold tabular-nums text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#F07C2E]"
                />
              </div>
            </div>

            {sumMismatch && (
              <div className="text-[11px] font-bold text-[#D1495B] tabular-nums">
                جمع سطوح فعلی ({formatFaNumber(sumParts)}) با کل ریسک‌ها ({formatFaNumber(numTotal)}) برابر نیست.
              </div>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                دلیل ویرایش (الزامی)
              </label>
              <input
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="مثال: اصلاح بر اساس گزارش نهایی تأییدشده‌ی بهداشت حرفه‌ای..."
                className="w-full rounded-xl border border-[#E3E8EE] px-3 py-2 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
              />
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 rounded-xl border border-[#E3E8EE] text-xs font-bold text-slate-600 hover:bg-slate-50 cursor-pointer"
              >
                انصراف
              </button>
              <button
                type="submit"
                disabled={saving || sumMismatch}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#24476B] hover:bg-[#1b3652] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{saving ? 'در حال ذخیره...' : 'ذخیره و ثبت در تاریخچه'}</span>
              </button>
            </div>
          </form>

          {/* Recent edits & rollback */}
          <div className="border-t border-[#E3E8EE] pt-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-black text-slate-800">
              <History className="w-4 h-4 text-slate-500" />
              <span>تاریخچه ویرایش‌های اخیر</span>
            </div>

            {recentEdits.length === 0 ? (
              <div className="text-xs text-slate-400 bg-slate-50 rounded-xl px-3 py-3 text-center">
                هنوز ویرایشی روی جدول خلاصه‌ی رسمی ثبت نشده است.
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {recentEdits.map((edit) => {
                  const cmpName =
                    complexes.find((c) => String(c.id) === edit.entityId)?.complex ||
                    `مجتمع #${toFaDigits(edit.entityId)}`;
                  return (
                    <div
                      key={edit.id}
                      className="rounded-xl border border-[#E3E8EE] bg-slate-50/70 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="font-bold text-slate-800">
                          {cmpName}{' '}
                          <span className="text-[11px] font-normal text-slate-500">
                            • {edit.actorRole} • {formatDateTimeFa(edit.createdAt)}
                          </span>
                        </div>
                        {edit.reason && (
                          <div className="text-[11px] text-slate-600 truncate">
                            دلیل: {edit.reason}
                          </div>
                        )}
                      </div>

                      {edit.isRolledBack ? (
                        <span className="text-[11px] font-bold text-slate-400">
                          بازگردانی‌شده
                        </span>
                      ) : edit.batchId ? (
                        <button
                          type="button"
                          onClick={() => handleRollback(edit.batchId!)}
                          disabled={rollingBackBatch === edit.batchId}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D1495B]/40 bg-white hover:bg-[#D1495B]/5 text-[11px] font-bold text-[#D1495B] cursor-pointer disabled:opacity-50"
                        >
                          <RotateCcw className="w-3 h-3" />
                          <span>
                            {rollingBackBatch === edit.batchId
                              ? 'در حال بازگردانی...'
                              : 'بازگردانی'}
                          </span>
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
