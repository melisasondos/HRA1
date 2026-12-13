import React from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { formatFaNumber, toFaDigits } from '../../utils/persianAndExport';

export interface TooltipPayloadItem {
  name?: string;
  value?: number | string;
  color?: string;
}

export function CustomRtlChartTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipPayloadItem[];
  label?: string;
}) {
  if (!active || !payload || payload.length === 0) return null;
  return (
    <div
      dir="rtl"
      className="rounded-xl border border-slate-200 dark:border-slate-700 bg-white/95 dark:bg-slate-900/95 px-3 py-2.5 shadow-lg text-right text-xs backdrop-blur-xs"
    >
      {label && (
        <div className="font-black text-slate-900 dark:text-slate-100 pb-1.5 mb-1.5 border-b border-slate-100 dark:border-slate-800">
          {toFaDigits(label)}
        </div>
      )}
      <div className="space-y-1">
        {payload.map((entry, idx) => (
          <div key={idx} className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300 font-medium">
              <span
                className="w-2.5 h-2.5 rounded-sm shrink-0"
                style={{ backgroundColor: entry.color || '#0f766e' }}
              />
              <span>{entry.name}</span>
            </div>
            <span className="font-black font-mono tabular-nums text-slate-900 dark:text-white">
              {typeof entry.value === 'number'
                ? formatFaNumber(entry.value, entry.value % 1 === 0 ? 0 : 2)
                : toFaDigits(entry.value)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function getRiskRankCellStyle(rank: number | null): string {
  if (rank === null) {
    return 'bg-slate-100 dark:bg-slate-800/70 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-700';
  }
  if (rank >= 4.5) {
    return 'bg-red-100 dark:bg-red-950/60 text-red-900 dark:text-red-200 border border-red-200 dark:border-red-800/60';
  }
  if (rank >= 3.5) {
    return 'bg-orange-100 dark:bg-orange-950/60 text-orange-900 dark:text-orange-200 border border-orange-200 dark:border-orange-800/60';
  }
  if (rank >= 2.5) {
    return 'bg-amber-100 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200 border border-amber-200 dark:border-amber-800/60';
  }
  if (rank >= 1.5) {
    return 'bg-emerald-100 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/60';
  }
  return 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-300 border border-emerald-200/70 dark:border-emerald-900/50';
}

export function getAssessmentStatusFa(status: string | null): string {
  if (status === 'approved') return 'تصویب‌شده';
  if (status === 'reviewed') return 'تایید فنی';
  if (status === 'draft') return 'پیش‌نویس';
  return 'ارزیابی نشده';
}

export const RISK_LEVEL_COLORS = {
  veryHigh: '#ef4444',
  high: '#f97316',
  moderate: '#fbbf24',
  low: '#34d399',
  negligible: '#a7f3d0',
  unassessed: '#94a3b8',
} as const;

export const ACTION_STATUS_COLORS = {
  open: '#64748b',
  inProgress: '#3b82f6',
  done: '#10b981',
  overdue: '#ef4444',
} as const;

export function CollapsibleDataTable({
  headers,
  rows,
  isOpen,
  onToggle,
  caption,
}: {
  headers: ReadonlyArray<string>;
  rows: ReadonlyArray<ReadonlyArray<string | number>>;
  isOpen: boolean;
  onToggle: () => void;
  caption: string;
}) {
  return (
    <div className="border-t border-slate-200 dark:border-slate-800 pt-3">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={isOpen}
        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer transition"
      >
        {isOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        <span>{isOpen ? 'بستن جدول داده' : `نمایش جدول داده (${formatFaNumber(rows.length)} ردیف)`}</span>
      </button>

      {isOpen && (
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-700 max-h-96 overflow-y-auto">
          <table className="w-full text-xs text-right border-collapse tabular-nums">
            <caption className="sr-only">{caption}</caption>
            <thead className="sticky top-0 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-b border-slate-200 dark:border-slate-700">
              <tr>
                {headers.map((h, i) => (
                  <th key={i} className="py-2 px-3 font-bold whitespace-nowrap">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 bg-white dark:bg-slate-900">
              {rows.length === 0 ? (
                <tr>
                  <td
                    colSpan={Math.max(1, headers.length)}
                    className="py-6 px-3 text-center text-slate-500 dark:text-slate-400"
                  >
                    داده‌ای برای نمایش در این فیلتر وجود ندارد.
                  </td>
                </tr>
              ) : (
                rows.map((row, rIdx) => {
                  const isTotal =
                    String(row[0] || '').includes('جمع کل') ||
                    String(row[0] || '').includes('مجموع کل');
                  return (
                    <tr
                      key={rIdx}
                      className={
                        isTotal
                          ? 'bg-slate-100/90 dark:bg-slate-800/80 font-black'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }
                    >
                      {row.map((cell, cIdx) => (
                        <td
                          key={cIdx}
                          className={`py-2 px-3 whitespace-nowrap ${
                            typeof cell === 'number' ? 'font-mono font-bold' : ''
                          }`}
                        >
                          {typeof cell === 'number'
                            ? formatFaNumber(cell, cell % 1 === 0 ? 0 : 2)
                            : toFaDigits(cell)}
                        </td>
                      ))}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
