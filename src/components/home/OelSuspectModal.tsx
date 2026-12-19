import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Search, X } from 'lucide-react';
import type { OelSuspectRowItem, OelSuspectRuleKey } from '../../types';
import { fetchOelSuspectRows } from '../../services/homeSummaryService';
import { formatFaNumber, toFaDigits } from '../../utils/persianAndExport';

interface OelSuspectModalProps {
  isOpen: boolean;
  onClose: () => void;
  complexFilterId?: string | null;
}

const LEVEL_LABELS: Record<number, string> = {
  1: 'ناچیز',
  2: 'پایین',
  3: 'متوسط',
  4: 'بالا',
  5: 'خیلی بالا',
};

export const OelSuspectModal: React.FC<OelSuspectModalProps> = ({
  isOpen,
  onClose,
  complexFilterId,
}) => {
  const [rows, setRows] = useState<OelSuspectRowItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [ruleFilter, setRuleFilter] = useState<OelSuspectRuleKey | 'all'>('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoading(true);
    setErrorMsg(null);
    fetchOelSuspectRows({ complexId: complexFilterId || null })
      .then((res) => {
        if (!cancelled) setRows(res.rows || []);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'خطا در دریافت داده‌ها');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, complexFilterId]);

  const ruleOptions = useMemo(() => {
    const map = new Map<OelSuspectRuleKey, { label: string; count: number }>();
    for (const r of rows) {
      const existing = map.get(r.ruleKey);
      if (existing) existing.count += 1;
      else map.set(r.ruleKey, { label: r.ruleLabelFa, count: 1 });
    }
    return Array.from(map.entries()).map(([key, val]) => ({ key, ...val }));
  }, [rows]);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (ruleFilter !== 'all' && r.ruleKey !== ruleFilter) return false;
      if (!q) return true;
      return (
        r.factorName.toLowerCase().includes(q) ||
        r.jobTitle.toLowerCase().includes(q) ||
        r.unitName.toLowerCase().includes(q) ||
        r.complexName.toLowerCase().includes(q)
      );
    });
  }, [rows, ruleFilter, search]);

  if (!isOpen) return null;

  return (
    <div
      dir="rtl"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 backdrop-blur-[1px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="oel-suspect-modal-title"
    >
      <div className="bg-white rounded-2xl border border-[#E3E8EE] shadow-2xl w-full max-w-5xl max-h-[88vh] flex flex-col overflow-hidden text-right">
        <div className="flex items-start justify-between gap-3 px-5 py-4 border-b border-[#E3E8EE]">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-slate-900">
              <AlertTriangle className="w-5 h-5 text-[#E9A23B] shrink-0" />
              <h2 id="oel-suspect-modal-title" className="text-base font-black">
                ردیف‌های با حد مجاز (OEL) در دست بازبینی
              </h2>
            </div>
            <p className="text-xs text-slate-500">
              این ردیف‌ها فقط علامت‌گذاری شده‌اند؛ هیچ مقداری در پایگاه داده تغییر نکرده و سطح ریسک آن‌ها بازمحاسبه نشده است.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl hover:bg-slate-100 text-slate-500 cursor-pointer shrink-0"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-3 border-b border-[#E3E8EE] bg-slate-50/70 flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="جستجو در عامل، شغل، واحد یا مجتمع..."
              className="w-full rounded-xl border border-[#E3E8EE] bg-white pr-8 pl-3 py-1.5 text-xs text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
            />
          </div>

          <select
            value={ruleFilter}
            onChange={(e) => setRuleFilter(e.target.value as OelSuspectRuleKey | 'all')}
            className="rounded-xl border border-[#E3E8EE] bg-white px-3 py-1.5 text-xs font-bold text-slate-800 focus:outline-hidden focus:ring-2 focus:ring-[#24476B]"
          >
            <option value="all">همه موارد ({formatFaNumber(rows.length)})</option>
            {ruleOptions.map((opt) => (
              <option key={opt.key} value={opt.key}>
                {opt.label} ({formatFaNumber(opt.count)})
              </option>
            ))}
          </select>
        </div>

        <div className="flex-1 overflow-auto p-5">
          {loading ? (
            <div className="py-12 text-center text-xs font-bold text-slate-500">
              در حال بارگذاری ردیف‌های در دست بازبینی...
            </div>
          ) : errorMsg ? (
            <div className="py-10 text-center text-xs font-bold text-[#D1495B]">
              {errorMsg}
            </div>
          ) : visibleRows.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-400">
              ردیفی مطابق فیلتر انتخاب‌شده یافت نشد.
            </div>
          ) : (
            <table className="w-full text-xs border-collapse">
              <thead>
                <tr className="border-b border-[#E3E8EE] text-slate-500 text-right">
                  <th className="py-2 px-2 font-bold">مجتمع / واحد</th>
                  <th className="py-2 px-2 font-bold">شغل</th>
                  <th className="py-2 px-2 font-bold">عامل</th>
                  <th className="py-2 px-2 font-bold">مقدار اندازه‌گیری</th>
                  <th className="py-2 px-2 font-bold">حد مجاز فعلی</th>
                  <th className="py-2 px-2 font-bold">سطح فعلی</th>
                  <th className="py-2 px-2 font-bold">علت بازبینی</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E8EE]">
                {visibleRows.map((row) => (
                  <tr key={row.factorResultId} className="hover:bg-slate-50/70">
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <div className="font-bold text-slate-800">{row.complexName}</div>
                      <div className="text-[11px] text-slate-500">{row.unitName}</div>
                    </td>
                    <td className="py-2.5 px-2 font-medium text-slate-700">
                      {row.jobTitle}
                    </td>
                    <td className="py-2.5 px-2 font-bold text-slate-900">
                      {row.factorName}
                    </td>
                    <td className="py-2.5 px-2 tabular-nums whitespace-nowrap text-slate-700">
                      {row.measuredValue !== null
                        ? `${toFaDigits(row.measuredValue)} ${row.unitOfMeasure || ''}`
                        : row.measuredText || '—'}
                    </td>
                    <td className="py-2.5 px-2 tabular-nums whitespace-nowrap font-bold text-[#9C5C00]">
                      {row.oel !== null
                        ? `${toFaDigits(row.oel)} ${row.unitOfMeasure || ''}`
                        : '—'}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap text-slate-600">
                      {row.initialLevelRank
                        ? LEVEL_LABELS[row.initialLevelRank] || `سطح ${toFaDigits(row.initialLevelRank)}`
                        : 'ارزیابی‌نشده'}
                    </td>
                    <td className="py-2.5 px-2 text-[11px] text-slate-600 max-w-xs leading-relaxed">
                      {row.reasonFa}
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
