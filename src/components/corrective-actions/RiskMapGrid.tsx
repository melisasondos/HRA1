import React, { useState } from 'react';
import { ChevronDown, ChevronLeft, MapPin, FilterX } from 'lucide-react';
import type {
  FiveHazardCategory,
  RiskMapCellCount,
  RiskMapResponse,
} from '../../types';

const CATEGORY_COLUMNS: ReadonlyArray<{ key: FiveHazardCategory; labelFa: string }> = [
  { key: 'physical', labelFa: 'فیزیکی' },
  { key: 'chemical', labelFa: 'شیمیایی' },
  { key: 'ergonomic', labelFa: 'ارگونومیک' },
  { key: 'biological', labelFa: 'زیستی' },
  { key: 'psychosocial', labelFa: 'روانی' },
];

export interface ActiveRiskMapFilter {
  complexId?: string;
  complexName?: string;
  unitId?: string;
  unitName?: string;
  category?: FiveHazardCategory | 'all';
  riskLevel?: 'all' | 'high' | 'moderate';
}

interface RiskMapGridProps {
  riskMap: RiskMapResponse | null;
  isLoading: boolean;
  activeFilter: ActiveRiskMapFilter | null;
  onSelectFilter: (filter: ActiveRiskMapFilter) => void;
  onClearFilter: () => void;
}

function getSeverityCellStyle(cell: RiskMapCellCount, hasAssessments: boolean): string {
  if (!hasAssessments || cell.total === 0) {
    return 'bg-slate-100/80 text-slate-400 border-slate-200';
  }
  if (cell.high === 0) {
    return 'bg-slate-100 text-slate-700 border-slate-200 hover:bg-slate-200/80';
  }
  if (cell.high <= 2) {
    return 'bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100';
  }
  if (cell.high <= 5) {
    return 'bg-orange-100 text-orange-950 border-orange-300 hover:bg-orange-200/80';
  }
  return 'bg-rose-100 text-rose-950 border-rose-300 hover:bg-rose-200/80';
}

function getTotalHighStyle(totalHigh: number, hasAssessments: boolean): string {
  if (!hasAssessments) {
    return 'bg-slate-100/80 text-slate-400 border-slate-200';
  }
  if (totalHigh === 0) return 'bg-slate-100 text-slate-700 border-slate-200';
  if (totalHigh <= 2) return 'bg-amber-50 text-amber-900 border-amber-200';
  if (totalHigh <= 5) return 'bg-orange-100 text-orange-950 border-orange-300';
  return 'bg-rose-100 text-rose-950 border-rose-300';
}

function formatNumFa(val: number): string {
  return val.toLocaleString('fa-IR');
}

export const RiskMapGrid: React.FC<RiskMapGridProps> = ({
  riskMap,
  isLoading,
  activeFilter,
  onSelectFilter,
  onClearFilter,
}) => {
  const [expandedComplexIds, setExpandedComplexIds] = useState<Record<string, boolean>>({});

  const toggleComplex = (complexId: string) => {
    setExpandedComplexIds((prev) => ({ ...prev, [complexId]: !prev[complexId] }));
  };

  const activeCategoryLabel =
    activeFilter?.category && activeFilter.category !== 'all'
      ? CATEGORY_COLUMNS.find((c) => c.key === activeFilter.category)?.labelFa
      : null;

  return (
    <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-indigo-600 shrink-0" />
            <h2 className="text-sm font-black text-slate-900">
              نقشه‌ی ریسک (واحد × دسته‌ی عامل زیان‌آور)
            </h2>
          </div>
          {riskMap?.summary && (
            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600 tabular-nums">
              <span>{formatNumFa(riskMap.summary.totalComplexes)} مجتمع</span>
              <span aria-hidden="true">·</span>
              <span>
                {formatNumFa(riskMap.summary.assessedUnitsCount)} از{' '}
                {formatNumFa(riskMap.summary.totalUnits)} واحد ارزیابی‌شده
              </span>
              <span aria-hidden="true">·</span>
              <span>
                {formatNumFa(riskMap.summary.assessedJobs)} از{' '}
                {formatNumFa(riskMap.summary.totalJobs)} شغل دارای ارزیابی
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-bold text-rose-700">
                {formatNumFa(riskMap.summary.totalHighRows)} بالا/خیلی بالا از{' '}
                {formatNumFa(riskMap.summary.totalRiskRows)} ردیف
              </span>
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[10px]">
          <span className="px-2 py-1 rounded-lg border bg-slate-100 text-slate-700 border-slate-200">
            ۰: خاکستری (بدون سطح ۴/۵)
          </span>
          <span className="px-2 py-1 rounded-lg border bg-amber-50 text-amber-900 border-amber-200">
            ۱–۲: زرد
          </span>
          <span className="px-2 py-1 rounded-lg border bg-orange-100 text-orange-950 border-orange-300">
            ۳–۵: نارنجی
          </span>
          <span className="px-2 py-1 rounded-lg border bg-rose-100 text-rose-950 border-rose-300">
            ۶+: قرمز
          </span>
          <span className="px-2 py-1 rounded-lg border bg-slate-100/80 text-slate-500 border-slate-200">
            — : ارزیابی نشده
          </span>
        </div>
      </div>

      {activeFilter && (activeFilter.unitId || activeFilter.complexId || (activeFilter.category && activeFilter.category !== 'all')) && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-bold">
            <span>فیلتر فعال از نقشه ریسک:</span>
            {activeFilter.complexName && <span>مجتمع {activeFilter.complexName}</span>}
            {activeFilter.unitName && (
              <>
                <span aria-hidden="true">·</span>
                <span>واحد {activeFilter.unitName}</span>
              </>
            )}
            {activeCategoryLabel && (
              <>
                <span aria-hidden="true">·</span>
                <span>دسته {activeCategoryLabel}</span>
              </>
            )}
          </div>
          <button
            type="button"
            onClick={onClearFilter}
            className="flex items-center gap-1 px-3 py-1 rounded-xl bg-white border border-indigo-300 text-indigo-800 hover:bg-indigo-100 font-bold text-[11px] cursor-pointer whitespace-nowrap shrink-0"
          >
            <FilterX className="w-3.5 h-3.5" />
            <span>پاک کردن فیلتر</span>
          </button>
        </div>
      )}

      {isLoading && !riskMap ? (
        <div className="p-8 text-center text-slate-500 text-xs">در حال بارگذاری نقشه ریسک...</div>
      ) : !riskMap || riskMap.complexes.length === 0 ? (
        <div className="p-8 text-center text-slate-500 text-xs">داده‌ای برای نقشه ریسک یافت نشد.</div>
      ) : (
        <div className="overflow-x-auto pb-1">
          <div className="min-w-[840px] space-y-1.5">
            {/* Header Row (CSS Grid) */}
            <div className="grid grid-cols-[minmax(220px,1.7fr)_repeat(5,minmax(95px,1fr))_minmax(100px,0.95fr)] gap-1.5 px-3 py-2 bg-slate-50 rounded-xl border border-slate-200 text-[11px] font-black text-slate-700 text-center">
              <div className="text-right">مجتمع / واحد عملیاتی</div>
              {CATEGORY_COLUMNS.map((cat) => (
                <div key={cat.key}>{cat.labelFa}</div>
              ))}
              <div>بالا / خیلی بالا</div>
            </div>

            {/* Complex Rows & Collapsible Unit Rows */}
            {riskMap.complexes.map((complex) => {
              const isExpanded = Boolean(expandedComplexIds[complex.complexId]);
              return (
                <div
                  key={complex.complexId}
                  className="border border-slate-200 rounded-2xl overflow-hidden bg-white"
                >
                  {/* Complex Summary Row */}
                  <div className="grid grid-cols-[minmax(220px,1.7fr)_repeat(5,minmax(95px,1fr))_minmax(100px,0.95fr)] gap-1.5 items-center px-3 py-2.5 bg-slate-50/70 hover:bg-slate-100/70 transition-colors">
                    <button
                      type="button"
                      onClick={() => toggleComplex(complex.complexId)}
                      className="flex items-center gap-2 text-right cursor-pointer min-w-0"
                    >
                      {isExpanded ? (
                        <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" />
                      ) : (
                        <ChevronLeft className="w-4 h-4 text-slate-600 shrink-0" />
                      )}
                      <div className="min-w-0">
                        <div className="font-black text-xs text-slate-900 truncate">
                          {complex.complexName}
                        </div>
                        <div className="text-[10px] text-slate-500 tabular-nums">
                          {complex.hasAssessments
                            ? `${formatNumFa(complex.assessedUnitsCount)} از ${formatNumFa(complex.totalUnits)} واحد ارزیابی‌شده`
                            : `ارزیابی نشده (${formatNumFa(complex.totalUnits)} واحد)`}
                        </div>
                      </div>
                    </button>

                    {CATEGORY_COLUMNS.map((cat) => {
                      const cell = complex.categories[cat.key];
                      const style = getSeverityCellStyle(cell, complex.hasAssessments);
                      const isCellActive =
                        activeFilter?.complexId === complex.complexId &&
                        !activeFilter?.unitId &&
                        activeFilter?.category === cat.key;

                      if (!complex.hasAssessments || cell.total === 0) {
                        return (
                          <div
                            key={cat.key}
                            className={`text-center py-1.5 px-2 rounded-xl border text-[11px] font-bold tabular-nums ${style}`}
                            title={
                              !complex.hasAssessments
                                ? 'این مجتمع هنوز ارزیابی نشده است'
                                : 'ردیف ارزیابی‌شده در این دسته وجود ندارد'
                            }
                          >
                            —
                          </div>
                        );
                      }

                      return (
                        <button
                          key={cat.key}
                          type="button"
                          onClick={() =>
                            onSelectFilter({
                              complexId: complex.complexId,
                              complexName: complex.complexName,
                              category: cat.key,
                              riskLevel: 'all',
                            })
                          }
                          className={`text-center py-1.5 px-2 rounded-xl border text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${style} ${
                            isCellActive ? 'ring-2 ring-indigo-600' : ''
                          }`}
                          title="کلیک برای فیلتر فهرست پایین بر اساس مجتمع و دسته"
                        >
                          {formatNumFa(cell.high)} از {formatNumFa(cell.total)}
                        </button>
                      );
                    })}

                    <button
                      type="button"
                      disabled={!complex.hasAssessments}
                      onClick={() =>
                        complex.hasAssessments &&
                        onSelectFilter({
                          complexId: complex.complexId,
                          complexName: complex.complexName,
                          category: 'all',
                          riskLevel: complex.totalHigh > 0 ? 'high' : 'all',
                        })
                      }
                      className={`text-center py-1.5 px-2 rounded-xl border text-[11px] font-black tabular-nums ${getTotalHighStyle(
                        complex.totalHigh,
                        complex.hasAssessments
                      )} ${complex.hasAssessments ? 'cursor-pointer' : 'cursor-default'}`}
                    >
                      {complex.hasAssessments ? formatNumFa(complex.totalHigh) : '—'}
                    </button>
                  </div>

                  {/* Expanded Units inside Complex */}
                  {isExpanded && (
                    <div className="divide-y divide-slate-100 border-t border-slate-200 bg-white">
                      {complex.units.map((unit) => (
                        <div
                          key={unit.unitId}
                          className="grid grid-cols-[minmax(220px,1.7fr)_repeat(5,minmax(95px,1fr))_minmax(100px,0.95fr)] gap-1.5 items-center px-3 py-2 hover:bg-slate-50/70 transition-colors"
                        >
                          <div className="pr-5 min-w-0">
                            <div className="font-bold text-[11px] text-slate-800 truncate">
                              {unit.unitName}
                            </div>
                            <div className="text-[10px] text-slate-500 tabular-nums">
                              {unit.hasAssessments ? (
                                <span>
                                  {formatNumFa(unit.assessedJobs)} از {formatNumFa(unit.totalJobs)} شغل
                                </span>
                              ) : (
                                <span className="text-slate-400 font-bold">
                                  ارزیابی نشده ({formatNumFa(unit.totalJobs)} شغل)
                                </span>
                              )}
                            </div>
                          </div>

                          {CATEGORY_COLUMNS.map((cat) => {
                            const cell = unit.categories[cat.key];
                            const style = getSeverityCellStyle(cell, unit.hasAssessments);
                            const isCellActive =
                              activeFilter?.unitId === unit.unitId &&
                              activeFilter?.category === cat.key;

                            if (!unit.hasAssessments || cell.total === 0) {
                              return (
                                <div
                                  key={cat.key}
                                  className={`text-center py-1 px-2 rounded-lg border text-[11px] font-medium tabular-nums ${style}`}
                                  title={
                                    !unit.hasAssessments
                                      ? 'ارزیابی نشده'
                                      : 'ردیف ارزیابی‌شده در این دسته ثبت نشده است'
                                  }
                                >
                                  —
                                </div>
                              );
                            }

                            return (
                              <button
                                key={cat.key}
                                type="button"
                                onClick={() =>
                                  onSelectFilter({
                                    complexId: complex.complexId,
                                    complexName: complex.complexName,
                                    unitId: unit.unitId,
                                    unitName: unit.unitName,
                                    category: cat.key,
                                    riskLevel: 'all',
                                  })
                                }
                                className={`text-center py-1 px-2 rounded-lg border text-[11px] font-bold tabular-nums transition-colors cursor-pointer ${style} ${
                                  isCellActive ? 'ring-2 ring-indigo-600' : ''
                                }`}
                                title={`فیلتر فهرست برای واحد ${unit.unitName} در دسته ${cat.labelFa}`}
                              >
                                {formatNumFa(cell.high)} از {formatNumFa(cell.total)}
                              </button>
                            );
                          })}

                          <button
                            type="button"
                            disabled={!unit.hasAssessments}
                            onClick={() =>
                              unit.hasAssessments &&
                              onSelectFilter({
                                complexId: complex.complexId,
                                complexName: complex.complexName,
                                unitId: unit.unitId,
                                unitName: unit.unitName,
                                category: 'all',
                                riskLevel: unit.totalHigh > 0 ? 'high' : 'all',
                              })
                            }
                            className={`text-center py-1 px-2 rounded-lg border text-[11px] font-black tabular-nums ${getTotalHighStyle(
                              unit.totalHigh,
                              unit.hasAssessments
                            )} ${unit.hasAssessments ? 'cursor-pointer' : 'cursor-default'}`}
                          >
                            {unit.hasAssessments ? formatNumFa(unit.totalHigh) : '—'}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
};
