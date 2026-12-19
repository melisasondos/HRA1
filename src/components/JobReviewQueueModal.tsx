import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  X,
  Search,
  CheckCircle2,
  AlertTriangle,
  Download,
  Loader2,
  Filter,
  ListChecks,
  Check,
  AlertCircle,
} from 'lucide-react';
import {
  bulkApproveJobReviewQueue,
  fetchJobReviewQueue,
  type JobReviewQueueItem,
  type JobReviewQueueResponse,
} from '../services/jobExposureService';

interface JobReviewQueueModalProps {
  open: boolean;
  onClose: () => void;
  onQueueChanged: (summaryText: string) => void;
}

function toFaNum(val: number | string): string {
  return String(val).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);
}

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export const JobReviewQueueModal: React.FC<JobReviewQueueModalProps> = ({
  open,
  onClose,
  onQueueChanged,
}) => {
  const [data, setData] = useState<JobReviewQueueResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedComplex, setSelectedComplex] = useState<string>('all');
  const [selectedReason, setSelectedReason] = useState<string>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadQueue = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchJobReviewQueue();
      setData(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت صف بررسی مشاغل');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      setConfirmOpen(false);
      setFeedback(null);
      loadQueue();
    }
  }, [open, loadQueue]);

  const filteredItems = useMemo(() => {
    const items = data?.items || [];
    const q = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (selectedComplex !== 'all' && (item.complexId || 'unknown') !== selectedComplex) {
        return false;
      }
      if (selectedReason !== 'all' && !item.reasonTags.includes(selectedReason)) {
        return false;
      }
      if (q) {
        const hay = `${item.complexName} ${item.unitName} ${item.profileJobTitle} ${item.candidateOfficialJobTitle || ''} ${item.reasonLabel}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data, selectedComplex, selectedReason, searchQuery]);

  const approvableFilteredItems = useMemo(
    () => filteredItems.filter((i) => Boolean(i.candidateOfficialJobId)),
    [filteredItems]
  );

  const canBulkApprove =
    selectedReason !== 'all' && approvableFilteredItems.length > 0 && !submitting;

  const handleBulkApprove = async () => {
    if (!canBulkApprove) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await bulkApproveJobReviewQueue({
        reason: selectedReason,
        complexId: selectedComplex !== 'all' ? selectedComplex : undefined,
        confirm: true,
      });
      setConfirmOpen(false);
      const msg = `${toFaNum(res.approvedCount)} مورد برای دلیل «${selectedReason}» تأیید و ادغام شد (batch: ${res.batchId}).`;
      setFeedback({ type: 'success', text: msg });
      onQueueChanged(msg);
      await loadQueue();
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'خطا در تأیید گروهی صف بررسی',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadCsv = () => {
    const header = [
      'شناسه صف',
      'مجتمع',
      'واحد',
      'عنوان شناسنامه',
      'تعداد نفرات',
      'کاندیدای(های) رسمی و تعداد نفرات',
      'دلیل صف',
      'تعداد ردیف ریسک شغل',
      'امتیاز',
    ]
      .map(csvEscape)
      .join(',');

    const lines = filteredItems.map((r: JobReviewQueueItem) =>
      [
        r.id,
        r.complexName,
        r.unitName,
        r.profileJobTitle,
        r.profileHeadcount,
        r.candidatesSummary,
        r.reasonLabel,
        r.riskRowCount,
        r.matchScore.toFixed(3),
      ]
        .map(csvEscape)
        .join(',')
    );

    const blob = new Blob(['\uFEFF' + [header, ...lines].join('\r\n')], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'job-review-queue.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-[2px] p-4" dir="rtl">
      <div className="bg-white rounded-2xl border border-slate-200 shadow-2xl w-full max-w-6xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-slate-200 bg-slate-50/70">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-xl bg-[#06556c]/10 text-[#06556c] flex items-center justify-center shrink-0">
              <ListChecks className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base font-black text-slate-900">صف بررسی تطبیق مشاغل</h2>
              <p className="text-xs font-medium text-slate-500 mt-0.5 tabular-nums">
                {data
                  ? `${toFaNum(filteredItems.length)} مورد نمایش‌داده‌شده از مجموع ${toFaNum(data.totalPending)} مورد در انتظار بررسی (مرتب‌شده بر اساس تعداد ردیف ریسک)`
                  : 'در حال بررسی وضعیت صف...'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleDownloadCsv}
              disabled={!filteredItems.length}
              className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-slate-100 border border-slate-200 text-xs font-bold text-slate-700 disabled:opacity-50 transition cursor-pointer"
            >
              <Download className="w-3.5 h-3.5 text-emerald-700" />
              <span>خروجی CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-2 rounded-xl hover:bg-slate-200/70 text-slate-500 hover:text-slate-800 transition cursor-pointer"
              aria-label="بستن"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filters + Bulk Action */}
        <div className="px-5 py-3.5 border-b border-slate-200 bg-white space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
            <div className="md:col-span-3">
              <label className="block text-[11px] font-bold text-slate-600 mb-1 flex items-center gap-1">
                <Filter className="w-3 h-3" />
                <span>فیلتر مجتمع</span>
              </label>
              <select
                value={selectedComplex}
                onChange={(e) => {
                  setSelectedComplex(e.target.value);
                  setConfirmOpen(false);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]/30 focus:bg-white"
              >
                <option value="all">
                  همه‌ی مجتمع‌ها ({toFaNum(data?.totalPending ?? 0)})
                </option>
                {(data?.complexCounts || []).map((c) => (
                  <option key={c.complexId} value={c.complexId}>
                    {c.complexName} ({toFaNum(c.count)})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-4">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">
                فیلتر دلیل صف
              </label>
              <select
                value={selectedReason}
                onChange={(e) => {
                  setSelectedReason(e.target.value);
                  setConfirmOpen(false);
                }}
                className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]/30 focus:bg-white"
              >
                <option value="all">همه‌ی دلایل</option>
                {(data?.reasonCounts || []).map((r) => (
                  <option key={r.reason} value={r.reason}>
                    {r.reason} ({toFaNum(r.count)})
                  </option>
                ))}
              </select>
            </div>

            <div className="md:col-span-2">
              <label className="block text-[11px] font-bold text-slate-600 mb-1">جستجو</label>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="شغل یا واحد..."
                  className="w-full rounded-xl border border-slate-200 bg-slate-50 pr-8 pl-2.5 py-2 text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#06556c]/30 focus:bg-white"
                />
              </div>
            </div>

            <div className="md:col-span-3 flex justify-end">
              <button
                type="button"
                disabled={!canBulkApprove}
                onClick={() => setConfirmOpen(true)}
                className="w-full flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 disabled:bg-slate-200 disabled:text-slate-400 text-white text-xs font-bold transition cursor-pointer disabled:cursor-not-allowed whitespace-nowrap"
                title={
                  selectedReason === 'all'
                    ? 'ابتدا یک دلیل مشخص را از فیلتر انتخاب کنید'
                    : 'تأیید گروهی پیشنهادهای دلیل انتخاب‌شده'
                }
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>تأیید همه‌ی پیشنهادهای یک دلیل</span>
              </button>
            </div>
          </div>

          {/* 2nd-step inline confirmation panel */}
          {confirmOpen && (
            <div className="rounded-xl border border-amber-300 bg-amber-50 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 text-xs text-amber-950">
                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-black">
                    تأیید دوباره برای ادغام گروهی {toFaNum(approvableFilteredItems.length)} مورد
                  </div>
                  <div className="font-medium leading-relaxed">
                    دلیل: <span className="font-bold">{selectedReason}</span>
                    {selectedComplex !== 'all' && (
                      <>
                        {' '}· مجتمع:{' '}
                        <span className="font-bold">
                          {data?.complexCounts.find((c) => c.complexId === selectedComplex)?.complexName}
                        </span>
                      </>
                    )}
                    . مشاغل شناسنامه حذف فیزیکی نمی‌شوند (غیرفعال با <code>merged_into_job_id</code>) و
                    همه‌ی تغییرات با <code>batch_id</code> مستقل در ممیزی ثبت و قابل بازگردانی‌اند.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setConfirmOpen(false)}
                  className="px-3 py-1.5 rounded-lg bg-white border border-slate-300 text-slate-700 text-xs font-bold hover:bg-slate-50 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleBulkApprove}
                  className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold cursor-pointer disabled:opacity-60"
                >
                  {submitting && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>تأیید نهایی و اجرا</span>
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`rounded-xl border px-3.5 py-2 flex items-center justify-between text-xs font-bold ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
              }`}
            >
              <div className="flex items-center gap-2">
                {feedback.type === 'success' ? (
                  <Check className="w-4 h-4 text-emerald-600" />
                ) : (
                  <AlertCircle className="w-4 h-4 text-rose-600" />
                )}
                <span>{feedback.text}</span>
              </div>
              <button type="button" onClick={() => setFeedback(null)} className="cursor-pointer">
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {/* Table body */}
        <div className="flex-1 overflow-auto">
          {loading ? (
            <div className="py-16 text-center space-y-2.5">
              <Loader2 className="w-7 h-7 text-[#06556c] animate-spin mx-auto" />
              <p className="text-xs font-bold text-slate-500">در حال دریافت صف بررسی مشاغل...</p>
            </div>
          ) : error ? (
            <div className="p-8 text-center text-xs font-bold text-rose-700">{error}</div>
          ) : filteredItems.length === 0 ? (
            <div className="p-12 text-center text-xs font-bold text-slate-500">
              موردی با فیلترهای انتخاب‌شده در صف انتظار وجود ندارد.
            </div>
          ) : (
            <table className="w-full text-right text-xs border-collapse">
              <thead className="sticky top-0 bg-slate-100 border-b border-slate-200 text-slate-700 font-black">
                <tr>
                  <th className="px-3 py-2.5 whitespace-nowrap">مجتمع / واحد</th>
                  <th className="px-3 py-2.5">عنوان شناسنامه</th>
                  <th className="px-2 py-2.5 text-center whitespace-nowrap">نفرات</th>
                  <th className="px-3 py-2.5">کاندیدای(های) رسمی</th>
                  <th className="px-3 py-2.5">دلیل صف</th>
                  <th className="px-2 py-2.5 text-center whitespace-nowrap">ردیف ریسک</th>
                  <th className="px-2 py-2.5 text-center whitespace-nowrap">امتیاز</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/90 align-top">
                    <td className="px-3 py-2.5 whitespace-nowrap">
                      <div className="font-bold text-slate-900">{row.complexName}</div>
                      <div className="text-[11px] text-slate-500">{row.unitName}</div>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-bold text-slate-900">{row.profileJobTitle}</div>
                      <div className="text-[10px] text-slate-400 font-mono">{row.profileJobId}</div>
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold tabular-nums text-slate-800">
                      {toFaNum(row.profileHeadcount)}
                    </td>
                    <td className="px-3 py-2.5 max-w-xs">
                      <div className="text-[11px] leading-relaxed text-slate-700 break-words">
                        {row.candidatesSummary}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-[11px] font-bold text-amber-900 whitespace-nowrap">
                      {row.reasonLabel}
                    </td>
                    <td className="px-2 py-2.5 text-center font-black tabular-nums text-[#06556c]">
                      {toFaNum(row.riskRowCount)}
                    </td>
                    <td className="px-2 py-2.5 text-center font-bold tabular-nums text-slate-600">
                      {row.matchScore.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
