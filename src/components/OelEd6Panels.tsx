import React, { useEffect, useState, useCallback } from 'react';
import {
  X,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Search,
  ShieldAlert,
  ArrowLeftRight,
  Clock,
  FileWarning,
  ExternalLink,
} from 'lucide-react';
import {
  fetchAgentOelBundle,
  fetchEd5VsEd6Comparison,
  fetchOelConflicts,
  fetchOelReviewQueue,
  fetchOelSettings,
  fetchOelShiftRules,
  submitReviewQueueDecision,
  updateOelSettings,
  verifyOfficialOelEntry,
  type AgentOelBundleDto,
  type ConflictsResponseDto,
  type Ed5ComparisonItemDto,
  type OelStatus,
  type QuarantineIssue,
  type ReviewQueueItemDto,
  type ShiftRuleDto,
} from '../services/oelEd6ApiService';
import { toFaDigits } from '../utils/persianAndExport';

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#24476B]/30 focus-visible:border-[#24476B]';

const ED6_STATUS_LABEL: Record<OelStatus | 'missing', { label: string; cls: string }> = {
  expert_verified: {
    label: 'تأییدشده کارشناس (ویرایش ۶)',
    cls: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  draft: {
    label: 'پیش‌نویس (تأییدنشده)',
    cls: 'bg-amber-50 text-amber-900 border-amber-200',
  },
  rejected: {
    label: 'ردشده',
    cls: 'bg-rose-50 text-rose-800 border-rose-200',
  },
  missing: {
    label: 'فاقد ردیف ویرایش ۶',
    cls: 'bg-slate-100 text-slate-600 border-slate-200',
  },
};

const ISSUE_LABELS: Record<QuarantineIssue, string> = {
  multi_limit: 'چندحدی',
  ppm_ge_100: 'ppm≥۱۰۰',
  non_numeric: 'غیرعددی',
  no_limit: 'بدون حد',
  unitless: 'بدون واحد',
};

const SHIFT_METHOD_LABELS: Record<string, string> = {
  half_of_8h: 'تعدیل ۱۲ ساعته شیمیایی (OEL × 8/12)',
  exchange_rate_3db: 'نرخ مبادله ۳ دسی‌بل (جدول ۳)',
  none: 'بدون تعدیل',
  as_reported: 'مطابق گزارش',
};

function formatLimitPair(
  twa: number | null,
  twaUnit: string | null,
  stel: number | null,
  stelUnit: string | null,
  ceiling: number | null,
  ceilingUnit: string | null
): string {
  const parts: string[] = [];
  if (twa !== null) parts.push(`TWA: ${twa} ${twaUnit || ''}`.trim());
  if (stel !== null) parts.push(`STEL: ${stel} ${stelUnit || ''}`.trim());
  if (ceiling !== null) parts.push(`C: ${ceiling} ${ceilingUnit || ''}`.trim());
  return parts.length ? parts.join(' · ') : '—';
}

export interface OelAgentDetailDrawerProps {
  agentId: string;
  agentNameFa: string;
  onClose: () => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}

export const OelAgentDetailDrawer: React.FC<OelAgentDetailDrawerProps> = ({
  agentId,
  agentNameFa,
  onClose,
  onToast,
}) => {
  const [bundle, setBundle] = useState<AgentOelBundleDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [verifyNote, setVerifyNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAgentOelBundle(agentId);
      setBundle(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت اطلاعات OEL');
    } finally {
      setLoading(false);
    }
  }, [agentId]);

  useEffect(() => {
    load();
  }, [load]);

  const handleVerify = async (id: number, decision: 'expert_verified' | 'rejected') => {
    setSubmitting(true);
    try {
      await verifyOfficialOelEntry(id, decision, verifyNote);
      onToast(
        decision === 'expert_verified'
          ? 'حد رسمی ویرایش ۶ با موفقیت تأیید کارشناسی شد.'
          : 'ردیف ویرایش ۶ رد شد.'
      );
      setVerifyNote('');
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'خطا در ثبت تصمیم', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const ed6 = bundle?.officialEd6?.[0] || null;
  const ed6Meta = ED6_STATUS_LABEL[ed6?.status || 'missing'];

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 bg-slate-900/60 flex items-center justify-center p-4 overflow-y-auto"
    >
      <div className="bg-white rounded-xl max-w-3xl w-full p-5 sm:p-6 border border-slate-200 space-y-5 max-h-[92vh] overflow-y-auto text-right">
        <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-200">
          <div>
            <h3 className="text-base font-semibold text-slate-900">
              حد رسمی ویرایش ۶ (۱۴۰۵) — {agentNameFa}
            </h3>
            <p className="text-[11px] font-mono text-slate-500 mt-0.5" dir="ltr">
              {agentId}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="p-1.5 rounded-md text-slate-500 hover:text-slate-800 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {loading ? (
          <div className="p-8 text-center text-xs text-slate-600">در حال بارگذاری اطلاعات ویرایش ۶...</div>
        ) : error ? (
          <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs">
            {error}
          </div>
        ) : bundle ? (
          <div className="space-y-4 text-xs">
            {/* Section 1: Official Edition 6 Limit */}
            <section className="p-4 rounded-lg border border-slate-200 bg-slate-50/70 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-semibold text-slate-900">حد رسمی ویرایش ۶ (وزارت بهداشت، ۱۴۰۵)</h4>
                <span className={`px-2 py-0.5 rounded border text-[11px] font-medium ${ed6Meta.cls}`}>
                  {ed6Meta.label}
                </span>
              </div>
              {ed6 ? (
                <>
                  <div dir="ltr" className="font-mono text-sm font-semibold text-slate-900">
                    {formatLimitPair(
                      ed6.twa8hValue,
                      ed6.twa8hUnit,
                      ed6.stelValue,
                      ed6.stelUnit,
                      ed6.ceilingValue,
                      ed6.ceilingUnit
                    )}
                  </div>
                  <div className="flex flex-wrap gap-3 text-[11px] text-slate-600">
                    {ed6.cas && <span>CAS: <strong className="font-mono">{ed6.cas}</strong></span>}
                    {ed6.mw !== null && <span>MW: <strong className="font-mono">{ed6.mw}</strong></span>}
                    {ed6.skin && <span className="text-amber-800 font-medium">نشان پوست (Skin)</span>}
                    {ed6.notations && <span>نشان‌ها: {ed6.notations}</span>}
                  </div>
                  {ed6.sourceNote && (
                    <p className="text-[11px] text-slate-600 leading-relaxed">{ed6.sourceNote}</p>
                  )}
                  <div className="pt-2 border-t border-slate-200 flex flex-col sm:flex-row gap-2">
                    <input
                      type="text"
                      value={verifyNote}
                      onChange={(e) => setVerifyNote(e.target.value)}
                      placeholder="یادداشت کارشناس بهداشت حرفه‌ای (اختیاری)..."
                      className={`flex-1 h-8 px-2.5 bg-white border border-slate-300 rounded-lg text-[11px] ${FOCUS_RING}`}
                    />
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleVerify(ed6.id, 'expert_verified')}
                      className="h-8 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>تأیید نهایی</span>
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleVerify(ed6.id, 'rejected')}
                      className="h-8 px-3 rounded-lg bg-rose-700 hover:bg-rose-800 text-white text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>رد</span>
                    </button>
                  </div>
                </>
              ) : (
                <p className="text-slate-600 text-[11px]">
                  هنوز ردیف حد رسمی ویرایش ۶ برای این عامل ثبت نشده است (نیازمند ورود اکسل ویرایش ۶ یا ثبت دستی).
                </p>
              )}
              {bundle.mapping && (
                <p className="text-[11px] text-slate-600 bg-white border border-slate-200 rounded px-2.5 py-1.5">
                  نوع نگاشت: <strong>{bundle.mapping.mappingType}</strong> — {bundle.mapping.note || '—'}
                </p>
              )}
            </section>

            {/* Section 2: Latest Measurement + Source */}
            <section className="p-4 rounded-lg border border-slate-200 space-y-2">
              <h4 className="font-semibold text-slate-900">آخرین مقدار اندازه‌گیری رسمی (اولویت ۱۴۰۳ ← ۱۴۰۱ ← ۱۳۹۶)</h4>
              {bundle.latestMeasurement?.found && bundle.latestMeasurement.measurement ? (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px]">
                  <div>
                    <span className="text-slate-500 block">مقدار / شاخص</span>
                    <span className="font-medium text-slate-900" dir="ltr">
                      {bundle.latestMeasurement.measurement.censoredFlag
                        ? `ND (< ${bundle.latestMeasurement.measurement.censoredBelow ?? '?'})`
                        : `${bundle.latestMeasurement.measurement.value ?? '—'} ${bundle.latestMeasurement.measurement.valueUnit || ''}`}{' '}
                      ({bundle.latestMeasurement.measurement.metric})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">سال و سطح</span>
                    <span className="font-medium text-slate-900">
                      {toFaDigits(bundle.latestMeasurement.measurement.measurementYear)} ({bundle.latestMeasurement.matchLevel || '—'})
                    </span>
                  </div>
                  <div>
                    <span className="text-slate-500 block">فایل منبع</span>
                    <span className="font-mono text-slate-700 break-all" dir="ltr">
                      {bundle.latestMeasurement.measurement.sourceFile || '—'}
                    </span>
                  </div>
                </div>
              ) : (
                <p className="text-slate-600 text-[11px]">بدون اندازه‌گیری رسمی در گزارش‌های ۱۴۰۳، ۱۴۰۱ و ۱۳۹۶.</p>
              )}
            </section>

            {/* Section 3: Evaluation Result */}
            {bundle.evaluation && (
              <section className="p-4 rounded-lg border border-[#24476B]/20 bg-[#24476B]/[0.03] space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold text-[#24476B]">نتیجه ارزیابی مواجهه (مبنای ویرایش ۶)</h4>
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-white border border-slate-200 text-slate-800">
                    {bundle.evaluation.status}
                  </span>
                </div>
                <p className="text-[11px] text-slate-700">{bundle.evaluation.statusDetailFa}</p>
                <div className="flex flex-wrap gap-4 text-[11px] text-slate-600 pt-1">
                  <span>ویرایش OEL: <strong>{toFaDigits(bundle.evaluation.oel_edition)}</strong></span>
                  <span>سال مواجهه: <strong>{bundle.evaluation.exposure_year ? toFaDigits(bundle.evaluation.exposure_year) : '—'}</strong></span>
                  <span>ساعت شیفت: <strong>{bundle.evaluation.shift_hours !== null ? toFaDigits(bundle.evaluation.shift_hours) : 'نامشخص'}</strong></span>
                  <span>حد تعدیل‌شده: <strong className="font-mono">{bundle.evaluation.adjusted_limit ?? '—'}</strong></span>
                  <span>سال قاعده شیفت: <strong>{bundle.evaluation.shift_rule_year ? toFaDigits(bundle.evaluation.shift_rule_year) : '—'}</strong></span>
                  {bundle.evaluation.suggested_er !== null && (
                    <span className="text-amber-800">
                      ER پیشنهادی (بدون تغییر خودکار R/ER): <strong>{toFaDigits(bundle.evaluation.suggested_er)}</strong>
                    </span>
                  )}
                </div>
              </section>
            )}

            {/* Section 4: Unverified Profile Limits (Quarantined) */}
            <section className="p-4 rounded-lg border border-amber-200 bg-amber-50/60 space-y-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                <h4 className="font-semibold text-amber-950">حد ثبت‌شده در شناسنامه (تأییدنشده — خارج از ارزیابی)</h4>
              </div>
              {bundle.profileLimitsUnverified.length ? (
                <div className="flex flex-wrap gap-2">
                  {bundle.profileLimitsUnverified.map((pl, idx) => (
                    <span
                      key={idx}
                      className="text-[11px] px-2.5 py-1 rounded border border-amber-300 bg-white text-amber-950"
                    >
                      <span dir="ltr" className="font-mono font-medium">
                        {pl.value}
                        {pl.unit ? ` ${pl.unit}` : ''}
                      </span>{' '}
                      <span className="text-slate-500">({toFaDigits(pl.count)} ردیف · تأییدنشده)</span>
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-amber-900">مقدار حدی در شناسنامه‌ها برای این عامل ثبت نشده است.</p>
              )}
            </section>

            {/* Section 5: Ed.5 comparison note */}
            {bundle.comparisonEd5.length > 0 && (
              <section className="p-3 rounded-lg border border-slate-200 bg-white text-[11px] space-y-1">
                <h4 className="font-semibold text-slate-800">مقایسه با ویرایش پنجم (۱۴۰۰ — فقط مقایسه)</h4>
                {bundle.comparisonEd5.map((c) => (
                  <p key={c.id} className="text-slate-600">
                    <span dir="ltr" className="font-mono font-medium text-slate-900">
                      {formatLimitPair(c.twa8hValue, c.twa8hUnit, c.stelValue, c.stelUnit, c.ceilingValue, c.ceilingUnit)}
                    </span>
                    {c.sourceNote ? ` — ${c.sourceNote}` : ''}
                  </p>
                ))}
              </section>
            )}

            {/* Section 6: Noise Table 3 (if phys_noise) */}
            {bundle.noiseTableEd6 && (
              <section className="p-3 rounded-lg border border-slate-200 bg-white text-[11px] space-y-2">
                <h4 className="font-semibold text-slate-800">جدول ۳ ویرایش ششم — حدود صدا بر مبنای مدت (نرخ مبادله ۳ دسی‌بل)</h4>
                <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                  {bundle.noiseTableEd6.map((row) => (
                    <div key={row.durationHours} className="p-2 rounded bg-slate-50 border border-slate-200 text-center">
                      <div className="text-slate-600">{row.durationLabelFa}</div>
                      <div className="font-mono font-semibold text-slate-900" dir="ltr">
                        {row.oelDba} / {row.alDba} dBA
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
};

// =========================================================================
// REVIEW QUEUE PANEL (صف بررسی کارشناس)
// =========================================================================

export const OelReviewQueuePanel: React.FC<{
  onOpenAgent: (agentId: string, nameFa: string) => void;
  onToast: (msg: string, type?: 'success' | 'error') => void;
}> = ({ onOpenAgent, onToast }) => {
  const [items, setItems] = useState<ReviewQueueItemDto[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [issueFilter, setIssueFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('needs_review');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchOelReviewQueue({
        issue: issueFilter,
        status: statusFilter,
        q: query,
      });
      setItems(res.items);
      setCounts(res.countsByIssue);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در دریافت صف بررسی');
    } finally {
      setLoading(false);
    }
  }, [issueFilter, statusFilter, query]);

  useEffect(() => {
    load();
  }, [load]);

  const handleDecision = async (sampleId: number, decision: 'accepted_as_note' | 'ignored') => {
    try {
      const out = await submitReviewQueueDecision(sampleId, decision);
      onToast(
        decision === 'accepted_as_note'
          ? `به‌عنوان یادداشت ثبت شد (${toFaDigits(out.updatedCount)} ردیف).`
          : `مورد نادیده گرفته شد (${toFaDigits(out.updatedCount)} ردیف).`
      );
      await load();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'خطا در ثبت تصمیم', 'error');
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          {(['all', 'multi_limit', 'ppm_ge_100', 'non_numeric', 'no_limit', 'unitless'] as const).map(
            (key) => {
              const active = issueFilter === key;
              const label = key === 'all' ? 'همه مشکلات' : ISSUE_LABELS[key];
              const count = key === 'all' ? undefined : counts[key] || 0;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setIssueFilter(key)}
                  className={`h-8 px-3 rounded-lg border text-xs font-medium cursor-pointer transition-colors ${FOCUS_RING} ${
                    active
                      ? 'bg-[#24476B] text-white border-[#24476B]'
                      : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
                  }`}
                >
                  <span>{label}</span>
                  {count !== undefined && (
                    <span className={`mr-1.5 tabular-nums ${active ? 'text-white/80' : 'text-slate-500'}`}>
                      ({toFaDigits(count)})
                    </span>
                  )}
                </button>
              );
            }
          )}
        </div>
        <div className="flex items-center gap-2">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`h-9 px-2.5 bg-white border border-slate-300 rounded-lg text-xs ${FOCUS_RING}`}
          >
            <option value="needs_review">نیازمند بررسی</option>
            <option value="resolved">حل‌شده (حد ویرایش ۶ اعمال شد)</option>
            <option value="accepted_as_note">پذیرفته‌شده به‌عنوان یادداشت</option>
            <option value="ignored">نادیده‌گرفته‌شده</option>
            <option value="all">همه وضعیت‌ها</option>
          </select>
          <div className="relative w-56">
            <Search className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="جستجوی عامل یا مقدار..."
              className={`w-full h-9 pl-3 pr-9 bg-white border border-slate-300 rounded-lg text-xs ${FOCUS_RING}`}
            />
          </div>
        </div>
      </div>

      {loading ? (
        <div className="bg-white rounded-[10px] p-10 border border-slate-200 text-center text-xs text-slate-600">
          در حال بارگذاری صف بررسی کارشناس...
        </div>
      ) : error ? (
        <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-xs">{error}</div>
      ) : items.length === 0 ? (
        <div className="bg-white rounded-[10px] p-10 border border-slate-200 text-center text-xs text-slate-600">
          آیتمی با فیلتر انتخابی در صف بررسی وجود ندارد.
        </div>
      ) : (
        <div className="bg-white rounded-[10px] border border-slate-200 overflow-x-auto">
          <table className="w-full text-xs text-right">
            <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
              <tr>
                <th className="py-2.5 px-3 font-medium">عامل</th>
                <th className="py-2.5 px-3 font-medium">نوع مشکل</th>
                <th className="py-2.5 px-3 font-medium">تعداد ردیف</th>
                <th className="py-2.5 px-3 font-medium">نمونه مقادیر شناسنامه (تأییدنشده)</th>
                <th className="py-2.5 px-3 font-medium">عملیات کارشناس</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={`${item.sampleId}-${item.issue}-${item.reviewStatus}`} className="hover:bg-slate-50/70">
                  <td className="py-2.5 px-3 font-medium text-slate-900">{item.agentNameFa}</td>
                  <td className="py-2.5 px-3">
                    <span className="px-2 py-0.5 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                      {ISSUE_LABELS[item.issue]}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 tabular-nums text-slate-700">{toFaDigits(item.rowCount)}</td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-600 max-w-xs truncate" dir="ltr">
                    {item.sampleValues.join(' | ')}
                  </td>
                  <td className="py-2.5 px-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {item.reviewStatus === 'resolved' ? (
                        <span className="px-2 py-0.5 rounded bg-emerald-50 border border-emerald-200 text-emerald-800 text-[11px]">
                          حل‌شده (ثبت‌شده در شناسنامه، مبنا نیست)
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecision(item.sampleId, 'accepted_as_note')}
                            className="h-7 px-2.5 rounded border border-slate-300 bg-white hover:bg-slate-50 text-[11px] text-slate-800 cursor-pointer"
                          >
                            پذیرش به‌عنوان یادداشت
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(item.sampleId, 'ignored')}
                            className="h-7 px-2.5 rounded border border-slate-300 bg-white hover:bg-rose-50 text-[11px] text-slate-700 hover:text-rose-800 cursor-pointer"
                          >
                            نادیده
                          </button>
                        </>
                      )}
                      {item.agentId && (
                        <button
                          type="button"
                          onClick={() => onOpenAgent(item.agentId!, item.agentNameFa)}
                          className="h-7 px-2.5 rounded bg-[#24476B] hover:bg-[#1B365D] text-white text-[11px] inline-flex items-center gap-1 cursor-pointer"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>ارجاع به OEL رسمی</span>
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};

// =========================================================================
// EDITION 5 VS 6 COMPARISON PANEL (مقایسه ویرایش ۵ و ۶)
// =========================================================================

export const OelEd5ComparisonPanel: React.FC = () => {
  const [items, setItems] = useState<Ed5ComparisonItemDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchEd5VsEd6Comparison()
      .then((res) => setItems(res.items))
      .catch((err) => setError(err instanceof Error ? err.message : 'خطا در دریافت مقایسه'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="bg-white rounded-[10px] p-10 border border-slate-200 text-center text-xs text-slate-600">
        در حال بارگذاری جدول مقایسه ویرایش ۵ و ۶...
      </div>
    );
  }
  if (error) {
    return <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-xs">{error}</div>;
  }

  return (
    <div className="space-y-3">
      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center gap-2 text-xs text-slate-700">
        <ArrowLeftRight className="w-4 h-4 text-[#24476B] shrink-0" />
        <span>
          ویرایش پنجم (۱۴۰۰) صرفاً برای مقایسه نگه‌داری می‌شود و در هیچ ارزیابی سامانه استفاده نمی‌شود. مبنای ارزیابی فقط{' '}
          <strong>ویرایش ششم (۱۴۰۵) تأییدشده</strong> است.
        </span>
      </div>
      <div className="bg-white rounded-[10px] border border-slate-200 overflow-x-auto">
        <table className="w-full text-xs text-right">
          <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
            <tr>
              <th className="py-2.5 px-3 font-medium">عامل</th>
              <th className="py-2.5 px-3 font-medium">ویرایش پنجم (۱۴۰۰ — فقط مقایسه)</th>
              <th className="py-2.5 px-3 font-medium">ویرایش ششم (۱۴۰۵)</th>
              <th className="py-2.5 px-3 font-medium">وضعیت تأیید ویرایش ۶</th>
              <th className="py-2.5 px-3 font-medium">توضیح</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.map((row, i) => {
              const st = ED6_STATUS_LABEL[row.ed6.status];
              return (
                <tr key={`${row.agentId || i}`} className={row.changed ? 'bg-amber-50/30' : ''}>
                  <td className="py-2.5 px-3 font-medium text-slate-900">
                    {row.nameFa}
                    {row.changed && (
                      <span className="mr-2 text-[10px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-900">
                        تغییریافته
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono text-slate-700" dir="ltr">
                    {formatLimitPair(
                      row.ed5.twa,
                      row.ed5.twaUnit,
                      row.ed5.stel,
                      row.ed5.stelUnit,
                      row.ed5.ceiling,
                      row.ed5.ceilingUnit
                    )}
                  </td>
                  <td className="py-2.5 px-3 font-mono font-semibold text-slate-900" dir="ltr">
                    {formatLimitPair(
                      row.ed6.twa,
                      row.ed6.twaUnit,
                      row.ed6.stel,
                      row.ed6.stelUnit,
                      row.ed6.ceiling,
                      row.ed6.ceilingUnit
                    )}
                  </td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded border text-[11px] ${st.cls}`}>
                      {st.label}
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-[11px] text-slate-600">{row.ed5.note || row.ed6.note || '—'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
};

// =========================================================================
// CONFLICTS, SHIFT RULES & THRESHOLD SETTINGS PANEL (تعارض‌ها و بازارزیابی)
// =========================================================================

export const OelConflictsPanel: React.FC<{
  onToast: (msg: string, type?: 'success' | 'error') => void;
}> = ({ onToast }) => {
  const [conflicts, setConflicts] = useState<ConflictsResponseDto | null>(null);
  const [shiftRules, setShiftRules] = useState<ShiftRuleDto[]>([]);
  const [thresholdInput, setThresholdInput] = useState('0.5');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([fetchOelConflicts(), fetchOelShiftRules(), fetchOelSettings()])
      .then(([c, s, st]) => {
        setConflicts(c);
        setShiftRules(s.items);
        setThresholdInput(String(st.nearLimitThreshold));
      })
      .catch((err) => setError(err instanceof Error ? err.message : 'خطا در دریافت تعارض‌ها'))
      .finally(() => setLoading(false));
  }, []);

  const handleSaveThreshold = async () => {
    const val = Number(thresholdInput);
    if (!Number.isFinite(val) || val <= 0 || val >= 1) {
      onToast('آستانه نزدیک حد باید عددی بین ۰ و ۱ باشد (مثلاً ۰.۵).', 'error');
      return;
    }
    setSaving(true);
    try {
      const saved = await updateOelSettings(val);
      setThresholdInput(String(saved.nearLimitThreshold));
      onToast('آستانه «نزدیک حد» ذخیره شد.');
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات', 'error');
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-[10px] p-10 border border-slate-200 text-center text-xs text-slate-600">
        در حال بارگذاری تعارض‌ها و قواعد تعدیل شیفت...
      </div>
    );
  }
  if (error) {
    return <div className="p-4 rounded-lg bg-rose-50 border border-rose-200 text-rose-900 text-xs">{error}</div>;
  }

  return (
    <div className="space-y-5 text-xs">
      {/* Threshold + Shift Rules */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <section className="bg-white rounded-[10px] p-4 border border-slate-200 space-y-3">
          <div className="flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#24476B]" />
            <h4 className="font-semibold text-slate-900">قواعد تعدیل شیفت مصوب کارشناس (بر مبنای سال گزارش)</h4>
          </div>
          <div className="space-y-2">
            {shiftRules.map((r) => (
              <div key={r.id} className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div className="font-medium text-slate-900">
                  سال {toFaDigits(r.sourceYear)} · {r.agentClass} · شیفت {r.shiftHours === 'any' ? 'همه' : toFaDigits(r.shiftHours)} ساعته —{' '}
                  <span className="text-[#24476B]">{SHIFT_METHOD_LABELS[r.method] || r.method}</span>
                </div>
                {r.evidenceRef && <p className="text-[11px] text-slate-600 mt-0.5">{r.evidenceRef}</p>}
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white rounded-[10px] p-4 border border-slate-200 space-y-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 text-[#24476B]" />
            <h4 className="font-semibold text-slate-900">تنظیم آستانه «نزدیک حد»</h4>
          </div>
          <p className="text-[11px] text-slate-600 leading-relaxed">
            نسبت مواجهه به حد تعدیل‌شده تا این آستانه «زیر حد»، بین این آستانه تا ۱ «نزدیک حد»، و بالاتر از ۱ «بالاتر از حد» نمایش داده می‌شود. مقدار پیش‌فرض: ۰.۵
          </p>
          <div className="flex items-center gap-2">
            <input
              type="number"
              step="0.05"
              min="0.05"
              max="0.95"
              dir="ltr"
              value={thresholdInput}
              onChange={(e) => setThresholdInput(e.target.value)}
              className={`w-28 h-9 px-3 border border-slate-300 rounded-lg font-mono ${FOCUS_RING}`}
            />
            <button
              type="button"
              disabled={saving}
              onClick={handleSaveThreshold}
              className="h-9 px-4 rounded-lg bg-[#24476B] hover:bg-[#1B365D] text-white font-medium cursor-pointer disabled:opacity-50"
            >
              ذخیره آستانه
            </button>
          </div>
        </section>
      </div>

      {/* Report vs Ed.6 re-evaluation */}
      <section className="bg-white rounded-[10px] p-4 border border-slate-200 space-y-3">
        <div className="flex items-center gap-2">
          <FileWarning className="w-4 h-4 text-amber-700" />
          <h4 className="font-semibold text-slate-900">
            مقایسه ارزیابی گزارش‌های قبلی با ویرایش ۶ ({toFaDigits(conflicts?.reportVsEd6.length || 0)} مورد)
          </h4>
        </div>
        {conflicts?.reportVsEd6.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 px-3">عامل</th>
                  <th className="py-2 px-3">مجتمع / سال</th>
                  <th className="py-2 px-3">evaluation_in_report</th>
                  <th className="py-2 px-3">evaluation_ed6</th>
                  <th className="py-2 px-3">فایل منبع</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {conflicts.reportVsEd6.map((row) => (
                  <tr key={row.measurementId}>
                    <td className="py-2 px-3 font-medium">{row.agentNameFa}</td>
                    <td className="py-2 px-3">{row.complexName} ({toFaDigits(row.measurementYear)})</td>
                    <td className="py-2 px-3 text-slate-700">{row.evaluationInReport || '—'}</td>
                    <td className="py-2 px-3 font-medium text-[#24476B]">{row.evaluationEd6}</td>
                    <td className="py-2 px-3 font-mono text-[11px]" dir="ltr">{row.sourceFile}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[11px] text-slate-600">
            تعارضی بین ارزیابی گزارش‌های واردشده و ویرایش ۶ یافت نشد (پس از ورود فایل‌های اندازه‌گیری ۱۴۰۳/۱۴۰۱/۱۳۹۶ و تأیید کارشناس نمایش داده می‌شود).
          </p>
        )}
      </section>

      {/* OEL vs stored COHRA ER */}
      <section className="bg-white rounded-[10px] p-4 border border-slate-200 space-y-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-rose-700" />
          <h4 className="font-semibold text-slate-900">
            تعارض وضعیت OEL ویرایش ۶ با ER ذخیره‌شده COHRA ({toFaDigits(conflicts?.oelVsEr.length || 0)} مورد — بدون تغییر خودکار R/ER)
          </h4>
        </div>
        {conflicts?.oelVsEr.length ? (
          <div className="overflow-x-auto">
            <table className="w-full text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-slate-600">
                <tr>
                  <th className="py-2 px-3">شغل / مجتمع</th>
                  <th className="py-2 px-3">عامل</th>
                  <th className="py-2 px-3">ER ذخیره‌شده</th>
                  <th className="py-2 px-3">ER پیشنهادی (ویرایش ۶)</th>
                  <th className="py-2 px-3">وضعیت OEL</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {conflicts.oelVsEr.map((row) => (
                  <tr key={row.factorResultId}>
                    <td className="py-2 px-3">{row.jobTitle} — {row.complexName}</td>
                    <td className="py-2 px-3 font-medium">{row.agentNameFa}</td>
                    <td className="py-2 px-3 tabular-nums">{row.storedEr ?? '—'}</td>
                    <td className="py-2 px-3 tabular-nums font-semibold text-rose-800">{row.suggestedEr ?? '—'}</td>
                    <td className="py-2 px-3">{row.evaluationEd6}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-[11px] text-slate-600">
            در حال حاضر تعارضی ثبت نشده است؛ مقادیر R و ER ذخیره‌شده هرگز به‌صورت خودکار تغییر داده نمی‌شوند.
          </p>
        )}
      </section>
    </div>
  );
};
