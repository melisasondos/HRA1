import React, { useEffect, useMemo, useState } from 'react';
import { History, RotateCcw, Save, Search, X } from 'lucide-react';
import type {
  OrgSummaryAssessmentRowDto,
  OrgSummaryAuditEntryDto,
  OrgSummaryComplexRowDto,
} from '../../types';
import {
  fetchOrgSummaryAssessmentRows,
  rollbackOrgSummaryAssessment,
  updateOrgSummaryAssessment,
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
  const [complexFilter, setComplexFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [assessmentRows, setAssessmentRows] = useState<OrgSummaryAssessmentRowDto[]>([]);
  const [loadingRows, setLoadingRows] = useState(false);
  const [selectedId, setSelectedId] = useState<number>(0);

  const [employeesOfficial, setEmployeesOfficial] = useState('');
  const [employeesContract, setEmployeesContract] = useState('');
  const [risksTotal, setRisksTotal] = useState('');
  const [acceptable, setAcceptable] = useState('');
  const [low, setLow] = useState('');
  const [medium, setMedium] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [rollingBackBatch, setRollingBackBatch] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingRows(true);
    setErrorMsg(null);
    fetchOrgSummaryAssessmentRows({ complexId: complexFilter || null })
      .then((res) => {
        if (cancelled) return;
        setAssessmentRows(res.rows || []);
        if (res.rows.length > 0 && !res.rows.some((r) => r.id === selectedId)) {
          setSelectedId(res.rows[0].id);
        }
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'خطا در دریافت ردیف‌های رسمی مشاغل');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingRows(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, complexFilter]);

  const filteredRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return assessmentRows;
    return assessmentRows.filter(
      (r) =>
        r.job.toLowerCase().includes(q) ||
        (r.unit || '').toLowerCase().includes(q) ||
        r.complex.toLowerCase().includes(q)
    );
  }, [assessmentRows, search]);

  const selectedRow = useMemo(
    () =>
      filteredRows.find((r) => r.id === selectedId) ||
      assessmentRows.find((r) => r.id === selectedId) ||
      filteredRows[0] ||
      null,
    [filteredRows, assessmentRows, selectedId]
  );

  useEffect(() => {
    if (!isOpen || !selectedRow) return;
    if (selectedRow.id !== selectedId) setSelectedId(selectedRow.id);
    setEmployeesOfficial(String(selectedRow.employeesOfficial));
    setEmployeesContract(String(selectedRow.employeesContract));
    setRisksTotal(String(selectedRow.risksTotal));
    setAcceptable(String(selectedRow.acceptable));
    setLow(String(selectedRow.low));
    setMedium(String(selectedRow.medium));
    setReason('');
    setSuccessMsg(null);
  }, [isOpen, selectedRow?.id]);

  if (!isOpen) return null;

  const numEmpOff = Number(employeesOfficial);
  const numEmpCon = Number(employeesContract);
  const numTotal = Number(risksTotal);
  const numAcc = Number(acceptable);
  const numLow = Number(low);
  const numMed = Number(medium);
  const sumParts =
    (Number.isFinite(numAcc) ? numAcc : 0) +
    (Number.isFinite(numLow) ? numLow : 0) +
    (Number.isFinite(numMed) ? numMed : 0);
  const sumMismatch = Number.isFinite(numTotal) && sumParts !== numTotal;
  const pctDenom = sumParts > 0 ? sumParts : numTotal;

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
      const res = await updateOrgSummaryAssessment(selectedRow.id, {
        employeesOfficial: Math.round(numEmpOff),
        employeesContract: Math.round(numEmpCon),
        risksTotal: Math.round(numTotal),
        acceptable: Math.round(numAcc),
        low: Math.round(numLow),
        medium: Math.round(numMed),
        reason: reason.trim(),
      });
      setAssessmentRows((prev) => prev.map((r) => (r.id === res.row.id ? res.row : r)));
      setSuccessMsg(
        `تغییرات «${res.row.complex} / ${res.row.unit || '—'} / ${res.row.job}» ذخیره و در audit_log ثبت شد.`
      );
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
      await rollbackOrgSummaryAssessment({ batchId });
      const refreshed = await fetchOrgSummaryAssessmentRows({ complexId: complexFilter || null });
      setAssessmentRows(refreshed.rows || []);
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
      <div className="bg-white rounded-2xl border border-[#E3E8EE] shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden text-right">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#E3E8EE]">
          <div>
            <h2 id="org-summary-edit-title" className="text-base font-black text-slate-900">
              ویرایش مبنای رسمی سازمان (ردیف‌های org_summary_assessment)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              هر تغییر در audit_log با batch_id مجزا ثبت شده و قابل بازگردانی است؛ جمع هر مجتمع به‌صورت خودکار به‌روزرسانی می‌شود.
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

          {/* Filter & Job Selection */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                فیلتر مجتمع
              </label>
              <select
                value={complexFilter}
                onChange={(e) => setComplexFilter(e.target.value)}
                className="w-full rounded-xl border border-[#E3E8EE] bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
              >
                <option value="">همه مجتمع‌ها ({formatFaNumber(complexes.length)})</option>
                {complexes.map((c) => (
                  <option key={c.matchedComplexId || c.id} value={c.matchedComplexId || ''}>
                    {c.complex} — {formatFaNumber(c.jobsUpdated)} شغل / {formatFaNumber(c.risksTotal)} ریسک
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                جستجو در واحد یا شغل
              </label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="نام واحد یا عنوان شغل..."
                  className="w-full rounded-xl border border-[#E3E8EE] bg-white pr-8 pl-3 py-2 text-xs text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
                />
              </div>
            </div>
          </div>

          <form onSubmit={handleSave} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5">
                انتخاب ردیف شغل ({loadingRows ? 'در حال بارگذاری...' : `${formatFaNumber(filteredRows.length)} ردیف`})
              </label>
              <select
                value={selectedRow?.id || ''}
                onChange={(e) => setSelectedId(Number(e.target.value))}
                disabled={loadingRows || filteredRows.length === 0}
                className="w-full rounded-xl border border-[#E3E8EE] bg-white px-3 py-2 text-xs font-bold text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
              >
                {filteredRows.map((r) => (
                  <option key={r.id} value={r.id}>
                    #{toFaDigits(r.id)} — {r.complex} / {r.unit || '—'} / {r.job} (کل: {formatFaNumber(r.risksTotal)}
                    {r.levelSumDiff !== 0 ? ` | جمع سطوح: ${formatFaNumber(r.levelSum)}` : ''})
                  </option>
                ))}
              </select>
            </div>

            {selectedRow && (
              <>
                <div className="grid grid-cols-2 sm:grid-cols-6 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      نفرات رسمی
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={employeesOfficial}
                      onChange={(e) => setEmployeesOfficial(e.target.value)}
                      className="w-full rounded-xl border border-[#E3E8EE] px-2.5 py-2 text-xs font-bold tabular-nums text-slate-900 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 mb-1">
                      نفرات پیمانکاری
                    </label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={employeesContract}
                      onChange={(e) => setEmployeesContract(e.target.value)}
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
                      قابل قبول ({toFaDigits(calcPct(numAcc, pctDenom))}٪)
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
                      کم‌اهمیت ({toFaDigits(calcPct(numLow, pctDenom))}٪)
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
                      متوسط ({toFaDigits(calcPct(numMed, pctDenom))}٪)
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
                    جمع سطوح فعلی ({formatFaNumber(sumParts)}) با کل ریسک‌ها ({formatFaNumber(numTotal)}) برابر نیست. برای ذخیره باید برابر باشند.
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
                    placeholder="مثال: اصلاح عدد مطابق شیت رسمی مجتمع..."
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
              </>
            )}
          </form>

          {/* Recent edits & rollback */}
          <div className="border-t border-[#E3E8EE] pt-4 space-y-2.5">
            <div className="flex items-center gap-1.5 text-xs font-black text-slate-800">
              <History className="w-4 h-4 text-slate-500" />
              <span>تاریخچه ویرایش‌های اخیر (org_summary_assessment)</span>
            </div>

            {recentEdits.length === 0 ? (
              <div className="text-xs text-slate-400 bg-slate-50 rounded-xl px-3 py-3 text-center">
                هنوز ویرایشی روی جدول org_summary_assessment ثبت نشده است.
              </div>
            ) : (
              <div className="space-y-2 max-h-56 overflow-y-auto">
                {recentEdits.map((edit) => (
                  <div
                    key={edit.id}
                    className="rounded-xl border border-[#E3E8EE] bg-slate-50/70 px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="space-y-0.5 min-w-0">
                      <div className="font-bold text-slate-800">
                        ردیف #{toFaDigits(edit.entityId)}{' '}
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
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
