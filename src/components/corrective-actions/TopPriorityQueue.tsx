import React from 'react';
import { Flame, ArrowLeft, Users } from 'lucide-react';
import type { RiskRowListItem, TopPriorityMethod } from '../../types';

interface TopPriorityQueueProps {
  items: RiskRowListItem[];
  sortCriteriaLabel: string;
  method: TopPriorityMethod;
  isLoading: boolean;
  onMethodChange: (nextMethod: TopPriorityMethod) => void;
  onSelectRiskRow: (factorResultId: number) => void;
}

export const TopPriorityQueue: React.FC<TopPriorityQueueProps> = ({
  items,
  sortCriteriaLabel,
  method,
  isLoading,
  onMethodChange,
  onSelectRiskRow,
}) => {
  return (
    <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Flame className="w-4 h-4 text-rose-600 shrink-0" />
          <h2 className="text-sm font-black text-slate-900">
            ۱۰ اولویت اول ریسک‌های بهداشت حرفه‌ای (فاقد اقدام تأییدشده یا در حال اجرا)
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl bg-slate-100 border border-slate-200 p-0.5 text-[11px]">
            <button
              type="button"
              onClick={() => onMethodChange('simple')}
              className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                method === 'simple'
                  ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              روش ساده
            </button>
            <button
              type="button"
              onClick={() => onMethodChange('mcdm')}
              className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                method === 'mcdm'
                  ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              رتبه‌بندی چندمعیاره
            </button>
          </div>

          <span className="text-[11px] font-bold text-slate-500 tabular-nums">
            {items.length.toLocaleString('fa-IR')} مورد برتر
          </span>
        </div>
      </div>

      {isLoading && items.length === 0 ? (
        <div className="p-6 text-center text-slate-500 text-xs">در حال محاسبه اولویت‌ها...</div>
      ) : items.length === 0 ? (
        <div className="p-6 text-center text-slate-500 text-xs">
          ردیف ریسکی در صف اولویت وجود ندارد.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
          {items.map((row, idx) => {
            const rVal = row.initialScore ?? row.initialLevelRank;
            const ratio =
              row.exposureToOelRatio !== null && row.exposureToOelRatio !== undefined
                ? row.exposureToOelRatio
                : row.oel && row.oel > 0 && row.measuredValue !== null
                ? Number((row.measuredValue / row.oel).toFixed(2))
                : null;
            const isVeryHigh = (row.initialLevelRank ?? 0) >= 5;
            const isHigh = row.initialLevelRank === 4;
            const isUnassessed = row.initialLevelRank === null || row.initialLevelRank === undefined;

            return (
              <div
                key={row.factorResultId}
                className="flex flex-col md:flex-row md:items-center justify-between gap-2 px-3.5 py-2.5 hover:bg-slate-50 transition-colors"
              >
                <div className="flex items-start gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-slate-100 border border-slate-200 text-slate-700 font-mono font-black text-[11px] flex items-center justify-center shrink-0 tabular-nums">
                    {(idx + 1).toLocaleString('fa-IR')}
                  </span>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-black text-slate-900">{row.factorName}</span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="text-slate-600 font-bold">{row.categoryLabelFa}</span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="text-slate-700 font-semibold">{row.jobTitle}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                      <span>{row.complexName}</span>
                      <span aria-hidden="true">/</span>
                      <span>{row.unitName}</span>
                      {row.levelBasis && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-600">{row.levelBasis}</span>
                        </>
                      )}
                      {row.hasAction && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-amber-700 font-bold">
                            دارای اقدام پیشنهادی ({row.actionsCount.toLocaleString('fa-IR')})
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 shrink-0 text-[11px] tabular-nums">
                  {method === 'mcdm' && row.mcdmScore !== null && row.mcdmScore !== undefined && (
                    <span className="px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono font-bold">
                      MCDM: {Number(row.mcdmScore).toFixed(3)}
                    </span>
                  )}
                  <span
                    className={`px-2.5 py-1 rounded-lg border font-black ${
                      isUnassessed
                        ? 'bg-slate-100 text-slate-700 border-slate-300'
                        : isVeryHigh
                        ? 'bg-red-50 text-red-900 border-red-300'
                        : isHigh
                        ? 'bg-orange-50 text-orange-900 border-orange-300'
                        : row.initialLevelRank === 3
                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                        : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    }`}
                  >
                    {isUnassessed
                      ? `R = — (${row.initialLevelFa || 'ارزیابی‌نشده'})`
                      : `R = ${rVal} (${row.initialLevelFa})`}
                  </span>
                  <span className="flex items-center gap-1 text-slate-700 font-bold">
                    <Users className="w-3.5 h-3.5 text-slate-400" />
                    <span>{row.workerCount.toLocaleString('fa-IR')} نفر</span>
                  </span>
                  <span className="text-slate-600 font-mono">
                    {ratio !== null ? `نسبت حد مجاز: ${ratio}` : 'نسبت حد مجاز: —'}
                  </span>
                  <button
                    type="button"
                    onClick={() => onSelectRiskRow(row.factorResultId)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-800 border border-indigo-200 font-bold cursor-pointer whitespace-nowrap"
                  >
                    <span>جزئیات</span>
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-slate-500 font-medium pt-1">
        {sortCriteriaLabel}
      </p>
    </section>
  );
};

