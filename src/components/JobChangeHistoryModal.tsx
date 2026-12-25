import React, { useEffect, useMemo, useState } from 'react';
import {
  History,
  X,
  Search,
  Printer,
  Download,
  ChevronDown,
  ChevronUp,
  Loader2,
  AlertCircle,
  GitMerge,
  RotateCcw,
} from 'lucide-react';
import {
  fetchJobChangeHistory,
  type JobHistoryFilters,
  type JobHistoryItem,
  type JobHistoryResponse,
} from '../services/jobExposureService';

interface JobChangeHistoryModalProps {
  open: boolean;
  jobId: string | null;
  jobTitleFallback?: string;
  complexNameFallback?: string;
  unitNameFallback?: string;
  onClose: () => void;
}

const toFaDigits = (v: string | number) =>
  String(v).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]);

const ROLE_LABELS_FA: Record<string, string> = {
  admin: 'مدیر ارشد سیستم',
  hse_manager: 'رئیس امور HSE',
  occupational_hygienist: 'ارزیاب بهداشت حرفه‌ای',
  occupational_physician: 'پزشک معتمد طب کار',
  unit_supervisor: 'سرپرست واحد عملیاتی',
  auditor: 'ممیز و بازرس ایمنی',
  expert: 'کارشناس',
  migration: 'مهاجرت اولیه',
  system: 'سیستم',
};

export function formatJalaliDate(iso: string | Date | null | undefined): string {
  if (!iso) return '—';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(d);
  } catch {
    return d.toLocaleDateString('fa-IR');
  }
}

export function formatJalaliTime(iso: string | Date | null | undefined): string {
  if (!iso) return '';
  const d = iso instanceof Date ? iso : new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
      hour: '2-digit',
      minute: '2-digit',
    }).format(d);
  } catch {
    return '';
  }
}

function getEventBadgeClass(eventType: string): string {
  switch (eventType) {
    case 'job_created':
    case 'activity_added':
    case 'exposure_added':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'job_deleted':
    case 'activity_deleted':
    case 'exposure_deleted':
      return 'bg-rose-50 text-rose-800 border-rose-200';
    case 'job_merged':
      return 'bg-indigo-50 text-indigo-800 border-indigo-200';
    case 'risk_recalculated':
      return 'bg-amber-50 text-amber-800 border-amber-200';
    case 'risk_superseded':
      return 'bg-purple-50 text-purple-800 border-purple-200';
    case 'baseline_snapshot':
      return 'bg-slate-100 text-slate-700 border-slate-200';
    default:
      return 'bg-sky-50 text-sky-800 border-sky-200';
  }
}

function escapeCsvFormulaSafe(v: unknown): string {
  let s = String(v ?? '');
  // Neutralize Excel formula injection
  if (/^[=+\-@\t\r]/.test(s)) {
    s = `'${s}`;
  }
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export const JobChangeHistoryModal: React.FC<JobChangeHistoryModalProps> = ({
  open,
  jobId,
  jobTitleFallback,
  complexNameFallback,
  unitNameFallback,
  onClose,
}) => {
  const [data, setData] = useState<JobHistoryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedIds, setExpandedIds] = useState<Record<number, boolean>>({});
  const [reloadTick, setReloadTick] = useState(0);

  const [filters, setFilters] = useState<JobHistoryFilters>({
    eventType: '',
    entityType: '',
    actor: '',
    source: '',
    dateFrom: '',
    dateTo: '',
    search: '',
  });

  useEffect(() => {
    if (!open || !jobId) return;
    let active = true;
    setLoading(true);
    setError(null);
    fetchJobChangeHistory(jobId, filters)
      .then((res) => {
        if (!active) return;
        setData(res);
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'خطا در بارگذاری سوابق');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [open, jobId, filters, reloadTick]);

  // Reset filters when opening a different job
  useEffect(() => {
    if (open) {
      setExpandedIds({});
      setFilters({
        eventType: '',
        entityType: '',
        actor: '',
        source: '',
        dateFrom: '',
        dateTo: '',
        search: '',
      });
    }
  }, [open, jobId]);

  const groupedItems = useMemo(() => {
    const items = data?.items || [];
    const groups: Array<{
      key: string;
      versionNo: number;
      jalaliDate: string;
      items: JobHistoryItem[];
    }> = [];
    const map = new Map<string, (typeof groups)[number]>();
    for (const item of items) {
      const jalaliDate = formatJalaliDate(item.createdAt);
      const key = `${item.versionNo}::${jalaliDate}`;
      let g = map.get(key);
      if (!g) {
        g = { key, versionNo: item.versionNo, jalaliDate, items: [] };
        map.set(key, g);
        groups.push(g);
      }
      g.items.push(item);
    }
    return groups;
  }, [data?.items]);

  if (!open || !jobId) return null;

  const jobTitle = data?.job.title || jobTitleFallback || jobId;
  const complexName = data?.job.complexName || complexNameFallback || '';
  const unitName = data?.job.unitName || unitNameFallback || '';
  const currentVersion = data?.job.currentVersion ?? 1;
  const totalCount = data?.totalCount ?? 0;

  const hasActiveFilters = Boolean(
    filters.eventType ||
      filters.entityType ||
      filters.actor ||
      filters.source ||
      filters.dateFrom ||
      filters.dateTo ||
      filters.search
  );

  const toggleExpand = (id: number) => {
    setExpandedIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleExportCsv = () => {
    const items = data?.items || [];
    if (items.length === 0) return;
    const headers = [
      'شناسه سابقه',
      'نسخه شناسنامه',
      'تاریخ (شمسی)',
      'ساعت',
      'نوع رویداد',
      'نوع موجودیت',
      'فیلد',
      'مقدار قبلی',
      'مقدار جدید',
      'شرح تغییر',
      'دلیل',
      'منبع',
      'کاربر',
      'نقش',
      'شغل مبدأ (ادغام)',
      'شناسه دسته (batch_id)',
    ];
    const rows = items.map((item) => [
      item.id,
      item.versionNo,
      formatJalaliDate(item.createdAt),
      formatJalaliTime(item.createdAt),
      item.eventTypeLabelFa,
      item.entityTypeLabelFa,
      item.fieldLabelFa || item.fieldName || '',
      item.oldValue || '',
      item.newValue || '',
      item.summaryFa,
      item.reason || '',
      item.sourceLabelFa,
      item.actorUsername || '',
      ROLE_LABELS_FA[item.actorRole] || item.actorRole,
      item.originJobTitle || '',
      item.batchId || '',
    ]);
    const csv =
      '\uFEFF' +
      [headers, ...rows]
        .map((r) => r.map(escapeCsvFormulaSafe).join(','))
        .join('\r\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `job-history-${jobId}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-[1px] flex justify-end print:static print:bg-white print:block"
      onClick={onClose}
    >
      <div
        className="w-full max-w-4xl h-full bg-white shadow-2xl border-r border-slate-200 flex flex-col overflow-hidden print:max-w-none print:h-auto print:shadow-none print:border-0"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header — clean light surface matching PetroHRA */}
        <div className="px-6 py-4 border-b border-slate-200 bg-slate-50/70 flex items-start justify-between gap-4 shrink-0 print:bg-white">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2 text-slate-900">
              <History className="w-5 h-5 text-[#06556c] shrink-0" />
              <h2 className="text-base font-black truncate">
                سوابق تغییرات شناسنامهٔ شغل: {jobTitle}
              </h2>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
              {complexName && (
                <span>
                  مجتمع: <strong className="text-slate-800">{complexName}</strong>
                </span>
              )}
              {unitName && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    واحد: <strong className="text-slate-800">{unitName}</strong>
                  </span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-white border border-slate-200 text-slate-800 font-bold tabular-nums">
                نسخه فعلی: {toFaDigits(currentVersion)}
              </span>
              {data?.mergedSourceJobs && data.mergedSourceJobs.length > 0 && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-indigo-800 font-bold">
                  <GitMerge className="w-3 h-3" />
                  شامل سوابق {toFaDigits(data.mergedSourceJobs.length)} شغل ادغام‌شده
                </span>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 print:hidden">
            <button
              type="button"
              onClick={handlePrint}
              disabled={!data || totalCount === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-40"
              title="چاپ سوابق"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>چاپ</span>
            </button>
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={!data || totalCount === 0}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold transition cursor-pointer disabled:opacity-40"
              title="دریافت فایل CSV سازگار با Excel"
            >
              <Download className="w-3.5 h-3.5" />
              <span>خروجی CSV</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-200/70 transition cursor-pointer"
              aria-label="بستن"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Filters bar */}
        <div className="px-6 py-3 border-b border-slate-100 bg-white space-y-2.5 shrink-0 print:hidden">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
            <div className="relative lg:col-span-2">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={filters.search || ''}
                onChange={(e) => setFilters((f) => ({ ...f, search: e.target.value }))}
                placeholder="جستجو در شرح تغییر، مقدار قبلی/جدید یا دلیل..."
                className="w-full pr-8 pl-3 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 placeholder:text-slate-400 focus:outline-none focus:border-[#06556c]"
              />
            </div>

            <select
              value={filters.eventType || ''}
              onChange={(e) => setFilters((f) => ({ ...f, eventType: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:border-[#06556c]"
            >
              <option value="">همه انواع رویداد</option>
              {(data?.facets.eventTypes || []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>

            <select
              value={filters.entityType || ''}
              onChange={(e) => setFilters((f) => ({ ...f, entityType: e.target.value }))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 text-xs text-slate-800 bg-white focus:outline-none focus:border-[#06556c]"
            >
              <option value="">همه بخش‌ها</option>
              {(data?.facets.entityTypes || []).map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={filters.actor || ''}
                onChange={(e) => setFilters((f) => ({ ...f, actor: e.target.value }))}
                className="px-2.5 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-800 bg-white focus:outline-none focus:border-[#06556c]"
              >
                <option value="">همه کاربران/نقش‌ها</option>
                {(data?.facets.actors || []).map((a) => (
                  <option key={a} value={a}>
                    {ROLE_LABELS_FA[a] || a}
                  </option>
                ))}
              </select>

              <label className="flex items-center gap-1 text-[11px] text-slate-600">
                <span>از:</span>
                <input
                  type="date"
                  value={filters.dateFrom || ''}
                  onChange={(e) => setFilters((f) => ({ ...f, dateFrom: e.target.value }))}
                  className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-800"
                />
              </label>

              <label className="flex items-center gap-1 text-[11px] text-slate-600">
                <span>تا:</span>
                <input
                  type="date"
                  value={filters.dateTo || ''}
                  onChange={(e) => setFilters((f) => ({ ...f, dateTo: e.target.value }))}
                  className="px-2 py-1 rounded-lg border border-slate-200 text-[11px] text-slate-800"
                />
              </label>

              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={() =>
                    setFilters({
                      eventType: '',
                      entityType: '',
                      actor: '',
                      source: '',
                      dateFrom: '',
                      dateTo: '',
                      search: '',
                    })
                  }
                  className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  پاک کردن فیلترها
                </button>
              )}
            </div>

            <span className="text-xs font-bold text-slate-600 tabular-nums">
              {toFaDigits(totalCount)} سابقه
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-6 py-5 bg-slate-50/40 print:bg-white print:overflow-visible">
          {loading && !data ? (
            <div className="flex flex-col items-center justify-center py-20 gap-3 text-slate-500">
              <Loader2 className="w-6 h-6 animate-spin text-[#06556c]" />
              <span className="text-xs font-bold">در حال دریافت سوابق تغییرات...</span>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center py-16 gap-3 text-center">
              <AlertCircle className="w-8 h-8 text-rose-500" />
              <p className="text-xs font-bold text-rose-700">{error}</p>
              <button
                type="button"
                onClick={() => setReloadTick((t) => t + 1)}
                className="px-3.5 py-1.5 rounded-lg bg-white border border-slate-300 text-xs font-bold text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                تلاش مجدد
              </button>
            </div>
          ) : groupedItems.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-20 gap-2 text-slate-500">
              <History className="w-8 h-8 text-slate-300" />
              <p className="text-sm font-bold text-slate-700">هنوز سابقه‌ای ثبت نشده است</p>
              {hasActiveFilters && (
                <p className="text-xs text-slate-500">
                  با فیلترهای فعلی موردی یافت نشد. فیلترها را تغییر دهید یا پاک کنید.
                </p>
              )}
            </div>
          ) : (
            <div className="space-y-6">
              {groupedItems.map((group) => (
                <div key={group.key} className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 pb-1 border-b border-slate-200/80">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex items-center px-2.5 py-0.5 rounded-md bg-[#06556c]/10 text-[#06556c] text-xs font-black tabular-nums">
                        {group.versionNo === 0
                          ? 'سوابق پیش از راه‌اندازی'
                          : `نسخه ${toFaDigits(group.versionNo)}`}
                      </span>
                      <span className="text-xs font-bold text-slate-700 tabular-nums">
                        {group.jalaliDate}
                      </span>
                    </div>
                    <span className="text-[11px] font-medium text-slate-500 tabular-nums">
                      {toFaDigits(group.items.length)} مورد
                    </span>
                  </div>

                  <div className="space-y-2">
                    {group.items.map((item) => {
                      const isExpanded = Boolean(expandedIds[item.id]);
                      const actorDisplay = item.actorUsername
                        ? `${item.actorUsername} (${ROLE_LABELS_FA[item.actorRole] || item.actorRole})`
                        : ROLE_LABELS_FA[item.actorRole] || item.actorRole;
                      const showDiff = item.oldValue !== null || item.newValue !== null;

                      return (
                        <div
                          key={item.id}
                          className="rounded-xl border border-slate-200 bg-white px-4 py-3 space-y-2 print:break-inside-avoid"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-md border text-[11px] font-bold ${getEventBadgeClass(
                                  item.eventType
                                )}`}
                              >
                                {item.eventTypeLabelFa}
                              </span>
                              <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-[10px] font-bold text-slate-600">
                                {item.entityTypeLabelFa}
                              </span>
                              {item.isFromMergedSourceJob && item.originJobTitle && (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-200 text-[10px] font-bold text-indigo-800">
                                  <GitMerge className="w-3 h-3" />
                                  از شغل {item.originJobTitle}
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-2 text-[11px] text-slate-500 tabular-nums shrink-0">
                              <span>{actorDisplay}</span>
                              <span aria-hidden="true">·</span>
                              <span>{formatJalaliTime(item.createdAt)}</span>
                            </div>
                          </div>

                          <p className="text-xs font-bold text-slate-900 leading-relaxed">
                            {item.summaryFa}
                          </p>

                          {showDiff && item.eventType !== 'baseline_snapshot' && (
                            <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                              {item.fieldLabelFa && (
                                <span className="font-bold text-slate-500">
                                  {item.fieldLabelFa}:
                                </span>
                              )}
                              {item.oldValue !== null && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-rose-50 text-rose-800 border border-rose-200 line-through decoration-rose-400/70">
                                  {item.oldValue}
                                </span>
                              )}
                              {item.oldValue !== null && item.newValue !== null && (
                                <span className="text-slate-400 font-bold" aria-hidden="true">
                                  ←
                                </span>
                              )}
                              {item.newValue !== null && (
                                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-800 border border-emerald-200 font-bold">
                                  {item.newValue}
                                </span>
                              )}
                            </div>
                          )}

                          <div className="flex items-center justify-between pt-0.5">
                            <span className="text-[10px] font-medium text-slate-500">
                              منبع: {item.sourceLabelFa}
                            </span>
                            <button
                              type="button"
                              onClick={() => toggleExpand(item.id)}
                              className="flex items-center gap-1 text-[11px] font-bold text-[#06556c] hover:underline cursor-pointer print:hidden"
                            >
                              <span>{isExpanded ? 'بستن جزئیات' : 'جزئیات بیشتر'}</span>
                              {isExpanded ? (
                                <ChevronUp className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronDown className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>

                          {isExpanded && (
                            <div className="mt-1.5 pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px] text-slate-600 bg-slate-50/70 rounded-lg p-2.5">
                              <div>
                                <span className="font-bold text-slate-700">تاریخ و ساعت دقیق: </span>
                                <span className="tabular-nums">
                                  {formatJalaliDate(item.createdAt)} — {formatJalaliTime(item.createdAt)}
                                </span>
                              </div>
                              <div>
                                <span className="font-bold text-slate-700">شناسه دسته: </span>
                                <span className="font-mono text-[10px] text-slate-800">
                                  {item.batchId || '—'}
                                </span>
                              </div>
                              {item.entityId && (
                                <div>
                                  <span className="font-bold text-slate-700">شناسه رکورد: </span>
                                  <span className="font-mono text-[10px] text-slate-800">
                                    {item.entityId}
                                  </span>
                                </div>
                              )}
                              {item.originJobId && (
                                <div>
                                  <span className="font-bold text-slate-700">شغل مبدأ: </span>
                                  <span>
                                    {item.originJobTitle || item.originJobId} ({item.originJobId})
                                  </span>
                                </div>
                              )}
                              {item.reason && (
                                <div className="sm:col-span-2">
                                  <span className="font-bold text-slate-700">دلیل / توضیح: </span>
                                  <span>{item.reason}</span>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
