import React, { useState, useEffect } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  Layers,
  Search,
  Plus,
  ArrowLeft,
  Users,
  CheckCircle2,
  FilterX,
  FileText,
} from 'lucide-react';
import type {
  AgentGroupRowsResponse,
  AgentGroupsResponse,
  AgentRiskGroupSummary,
  CorrectiveActionScopeType,
  FiveHazardCategory,
} from '../../types';
import {
  fetchAgentGroupRowsApi,
  type AgentGroupsQueryFilters,
} from '../../services/storageService';

export interface JointActionTriggerPayload {
  factorName: string;
  category: FiveHazardCategory;
  totalMatchingRows: number;
  manuallySelectedFactorIds: number[];
  suggestedScope: {
    scopeType: CorrectiveActionScopeType;
    scopeId: string | null;
    scopeLabel: string | null;
  };
  activeFilters: AgentGroupsQueryFilters;
}

interface AgentGroupedRiskListProps {
  filters: AgentGroupsQueryFilters;
  unitNameLabel?: string;
  complexOptions: Array<{ id: string; name: string }>;
  groupsData: AgentGroupsResponse | null;
  isLoadingGroups: boolean;
  onFiltersChange: (next: AgentGroupsQueryFilters) => void;
  onClearMapFilter: () => void;
  onSelectRiskRow: (factorResultId: number) => void;
  onTriggerJointAction: (payload: JointActionTriggerPayload) => void;
  onOpenJointSuggestions?: (payload: JointActionTriggerPayload) => void;
  refreshKey: number;
}

export const AgentGroupedRiskList: React.FC<AgentGroupedRiskListProps> = ({
  filters,
  unitNameLabel,
  complexOptions,
  groupsData,
  isLoadingGroups,
  onFiltersChange,
  onClearMapFilter,
  onSelectRiskRow,
  onTriggerJointAction,
  onOpenJointSuggestions,
  refreshKey,
}) => {
  const [expandedKeys, setExpandedKeys] = useState<Record<string, boolean>>({});
  const [groupRowsMap, setGroupRowsMap] = useState<Record<string, AgentGroupRowsResponse>>({});
  const [groupPages, setGroupPages] = useState<Record<string, number>>({});
  const [loadingGroupKeys, setLoadingGroupKeys] = useState<Record<string, boolean>>({});
  const [selectedIdsByGroup, setSelectedIdsByGroup] = useState<Record<string, number[]>>({});

  const makeGroupKey = (g: AgentRiskGroupSummary) => `${g.category}::${g.factorName}`;

  const loadRowsForGroup = async (
    group: AgentRiskGroupSummary,
    pageNum = 1
  ): Promise<AgentGroupRowsResponse | null> => {
    const key = makeGroupKey(group);
    setLoadingGroupKeys((prev) => ({ ...prev, [key]: true }));
    try {
      const res = await fetchAgentGroupRowsApi({
        ...filters,
        factorName: group.factorName,
        category: group.category,
        page: pageNum,
        pageSize: 10,
      });
      setGroupRowsMap((prev) => ({ ...prev, [key]: res }));
      setGroupPages((prev) => ({ ...prev, [key]: pageNum }));
      return res;
    } catch (e) {
      console.error('Failed to load agent group rows:', e);
      return null;
    } finally {
      setLoadingGroupKeys((prev) => ({ ...prev, [key]: false }));
    }
  };

  // Clear cached expanded rows whenever top-level filters or actions refresh
  useEffect(() => {
    setGroupRowsMap({});
    const openKeys = Object.entries(expandedKeys)
      .filter(([, isOpen]) => isOpen)
      .map(([k]) => k);
    if (openKeys.length > 0 && groupsData?.groups) {
      for (const g of groupsData.groups) {
        const key = makeGroupKey(g);
        if (expandedKeys[key]) {
          loadRowsForGroup(g, 1);
        }
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    filters.search,
    filters.riskLevel,
    filters.category,
    filters.complexId,
    filters.unitId,
    filters.withoutActionOnly,
    refreshKey,
  ]);

  const toggleGroup = (group: AgentRiskGroupSummary) => {
    const key = makeGroupKey(group);
    const nextOpen = !expandedKeys[key];
    setExpandedKeys((prev) => ({ ...prev, [key]: nextOpen }));
    if (nextOpen && !groupRowsMap[key]) {
      loadRowsForGroup(group, groupPages[key] || 1);
    }
  };

  const toggleRowSelection = (groupKey: string, factorResultId: number) => {
    setSelectedIdsByGroup((prev) => {
      const curr = prev[groupKey] || [];
      const exists = curr.includes(factorResultId);
      return {
        ...prev,
        [groupKey]: exists
          ? curr.filter((id) => id !== factorResultId)
          : [...curr, factorResultId],
      };
    });
  };

  const buildJointPayload = async (
    group: AgentRiskGroupSummary
  ): Promise<JointActionTriggerPayload> => {
    const key = makeGroupKey(group);
    let rowsResp: AgentGroupRowsResponse | null | undefined = groupRowsMap[key];
    if (!rowsResp) {
      rowsResp = await loadRowsForGroup(group, 1);
    }
    const manuallySelectedFactorIds = selectedIdsByGroup[key] || [];
    return {
      factorName: group.factorName,
      category: group.category,
      totalMatchingRows: rowsResp?.totalRows ?? group.totalCount,
      manuallySelectedFactorIds,
      suggestedScope: rowsResp?.suggestedScope ?? {
        scopeType: filters.unitId ? 'unit' : 'complex',
        scopeId: filters.unitId || filters.complexId || null,
        scopeLabel: null,
      },
      activeFilters: filters,
    };
  };

  const handleOpenJointAction = async (group: AgentRiskGroupSummary) => {
    const payload = await buildJointPayload(group);
    onTriggerJointAction(payload);
  };

  const handleOpenJointAiPanel = async (group: AgentRiskGroupSummary) => {
    if (!onOpenJointSuggestions) return;
    const payload = await buildJointPayload(group);
    onOpenJointSuggestions(payload);
  };

  return (
    <section className="bg-white rounded-3xl border border-slate-200 p-5 shadow-xs space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <div className="flex items-center gap-2">
            <Layers className="w-4 h-4 text-indigo-600 shrink-0" />
            <h2 className="text-sm font-black text-slate-900">
              گروه‌بندی ردیف‌های ریسک بر اساس عامل زیان‌آور
            </h2>
          </div>
          {groupsData && (
            <p className="text-[11px] text-slate-500 tabular-nums">
              {groupsData.totalGroups.toLocaleString('fa-IR')} عامل در{' '}
              {groupsData.totalMatchingRows.toLocaleString('fa-IR')} ردیف ریسک منطبق با فیلتر
            </p>
          )}
        </div>

        {(filters.unitId || filters.complexId || (filters.category && filters.category !== 'all') || filters.riskLevel !== 'all' || filters.withoutActionOnly || filters.search) && (
          <button
            type="button"
            onClick={onClearMapFilter}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
          >
            <FilterX className="w-3.5 h-3.5" />
            <span>پاک کردن همه فیلترها</span>
          </button>
        )}
      </div>

      {/* Server-side Filter Bar */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-xs">
        <div className="relative lg:col-span-2">
          <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
          <input
            type="text"
            value={filters.search || ''}
            onChange={(e) =>
              onFiltersChange({ ...filters, search: e.target.value, page: 1 })
            }
            placeholder="جست‌وجوی متنی (نام عامل، شغل، واحد، مجتمع)..."
            className="w-full pr-9 pl-3 py-2 rounded-xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
          />
        </div>

        <div>
          <select
            value={filters.riskLevel || 'all'}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                riskLevel: e.target.value as 'all' | 'high' | 'moderate',
                page: 1,
              })
            }
            className="w-full p-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 text-xs"
            aria-label="فیلتر سطح ریسک"
          >
            <option value="all">سطح ریسک: همه سطوح</option>
            <option value="high">بالا و خیلی بالا (سطح ۴ و ۵)</option>
            <option value="moderate">متوسط (سطح ۳)</option>
          </select>
        </div>

        <div>
          <select
            value={filters.category || 'all'}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                category: e.target.value as 'all' | FiveHazardCategory,
                page: 1,
              })
            }
            className="w-full p-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 text-xs"
            aria-label="فیلتر دسته‌ی عامل"
          >
            <option value="all">دسته‌ی عامل: همه دسته‌ها</option>
            <option value="physical">فیزیکی</option>
            <option value="chemical">شیمیایی</option>
            <option value="ergonomic">ارگونومیک</option>
            <option value="biological">زیستی</option>
            <option value="psychosocial">روانی</option>
          </select>
        </div>

        <div>
          <select
            value={filters.complexId || ''}
            onChange={(e) =>
              onFiltersChange({
                ...filters,
                complexId: e.target.value || undefined,
                unitId: undefined,
                page: 1,
              })
            }
            className="w-full p-2 rounded-xl border border-slate-200 bg-white font-bold text-slate-800 text-xs"
            aria-label="فیلتر مجتمع"
          >
            <option value="">همه مجتمع‌ها</option>
            {complexOptions.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        <div className="sm:col-span-2 lg:col-span-5 flex flex-wrap items-center justify-between gap-2 pt-1">
          <label className="flex items-center gap-2 cursor-pointer font-bold text-slate-700 text-xs">
            <input
              type="checkbox"
              checked={Boolean(filters.withoutActionOnly)}
              onChange={(e) =>
                onFiltersChange({
                  ...filters,
                  withoutActionOnly: e.target.checked,
                  page: 1,
                })
              }
              className="rounded border-slate-300"
            />
            <span>فقط ردیف‌های «بدون اقدام»</span>
          </label>

          {unitNameLabel && (
            <span className="text-[11px] font-bold text-indigo-800 bg-indigo-50 border border-indigo-200 px-2.5 py-1 rounded-lg">
              واحد انتخابی از نقشه: {unitNameLabel}
            </span>
          )}
        </div>
      </div>

      {/* Groups List */}
      {isLoadingGroups && !groupsData ? (
        <div className="p-8 text-center text-slate-500 text-xs">
          در حال دریافت گروه‌بندی عوامل...
        </div>
      ) : !groupsData || groupsData.groups.length === 0 ? (
        <div className="p-8 text-center text-slate-500 text-xs border border-slate-200 rounded-2xl">
          هیچ عامل زیان‌آوری مطابق فیلترهای فعلی یافت نشد.
        </div>
      ) : (
        <div className="space-y-2.5">
          {groupsData.groups.map((group) => {
            const key = makeGroupKey(group);
            const isOpen = Boolean(expandedKeys[key]);
            const rowsState = groupRowsMap[key];
            const isRowsLoading = Boolean(loadingGroupKeys[key]);
            const manuallySelected = selectedIdsByGroup[key] || [];

            return (
              <div
                key={key}
                className="border border-slate-200 rounded-2xl overflow-hidden bg-white"
              >
                {/* Group Header */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-4 py-3 bg-slate-50/70 hover:bg-slate-100/60 transition-colors">
                  <button
                    type="button"
                    onClick={() => toggleGroup(group)}
                    className="flex items-center gap-2.5 text-right cursor-pointer min-w-0 flex-1"
                  >
                    {isOpen ? (
                      <ChevronDown className="w-4 h-4 text-slate-600 shrink-0" />
                    ) : (
                      <ChevronLeft className="w-4 h-4 text-slate-600 shrink-0" />
                    )}
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-xs text-slate-900">
                          {group.factorName}
                        </span>
                        <span className="text-slate-400" aria-hidden="true">·</span>
                        <span className="text-[11px] font-bold text-slate-600">
                          دسته: {group.categoryLabelFa}
                        </span>
                      </div>
                    </div>
                  </button>

                  <div className="flex flex-wrap items-center gap-2 text-[11px] tabular-nums shrink-0">
                    <span className="px-2.5 py-1 rounded-lg bg-white border border-slate-200 text-slate-700 font-bold">
                      کل ردیف‌ها: {group.totalCount.toLocaleString('fa-IR')}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-lg border font-black ${
                        group.highCount > 0
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      بالا/خیلی بالا: {group.highCount.toLocaleString('fa-IR')}
                    </span>
                    <span
                      className={`px-2.5 py-1 rounded-lg border font-bold flex items-center gap-1 ${
                        group.hasAction
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-slate-100 text-slate-600 border-slate-200'
                      }`}
                    >
                      {group.hasAction && <CheckCircle2 className="w-3 h-3 text-emerald-600" />}
                      <span>
                        {group.hasAction
                          ? `اقدام ثبت‌شده (${group.actionsCount.toLocaleString('fa-IR')})`
                          : 'بدون اقدام'}
                      </span>
                    </span>
                  </div>
                </div>

                {/* Expanded Rows for this Agent */}
                {isOpen && (
                  <div className="border-t border-slate-200 p-3.5 space-y-3 bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-[11px] text-slate-600 font-medium tabular-nums">
                        {manuallySelected.length > 0
                          ? `${manuallySelected.length.toLocaleString('fa-IR')} ردیف به‌صورت دستی انتخاب شده است`
                          : 'برای ایجاد اقدام گروهی یا بررسی جزئیات، ردیف مورد نظر را انتخاب کنید.'}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        {onOpenJointSuggestions && (
                          <button
                            type="button"
                            onClick={() => handleOpenJointAiPanel(group)}
                            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 font-black text-[11px] cursor-pointer whitespace-nowrap"
                          >
                            <FileText className="w-3.5 h-3.5 text-indigo-600" />
                            <span>پیشنهاد اقدام</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => handleOpenJointAction(group)}
                          className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>یک اقدام مشترک برای همه‌ی ردیف‌های این عامل</span>
                        </button>
                      </div>
                    </div>

                    {isRowsLoading && !rowsState ? (
                      <div className="p-4 text-center text-slate-500 text-xs">
                        در حال بارگذاری ردیف‌های عامل...
                      </div>
                    ) : !rowsState || rowsState.rows.length === 0 ? (
                      <div className="p-4 text-center text-slate-500 text-xs">
                        ردیفی یافت نشد.
                      </div>
                    ) : (
                      <>
                        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl overflow-hidden">
                          {rowsState.rows.map((row) => {
                            const isChecked = manuallySelected.includes(row.factorResultId);
                            const rVal = row.initialScore ?? row.initialLevelRank;
                            const isVeryHigh = (row.initialLevelRank ?? 0) >= 5;
                            const isHigh = row.initialLevelRank === 4;
                            const isUnassessed =
                              row.initialLevelRank === null || row.initialLevelRank === undefined;

                            return (
                              <div
                                key={row.factorResultId}
                                className="flex flex-col md:flex-row md:items-center justify-between gap-2 px-3 py-2 hover:bg-slate-50 transition-colors text-xs"
                              >
                                <label className="flex items-start gap-2.5 cursor-pointer min-w-0 flex-1">
                                  <input
                                    type="checkbox"
                                    checked={isChecked}
                                    onChange={() =>
                                      toggleRowSelection(key, row.factorResultId)
                                    }
                                    className="mt-1 rounded border-slate-300"
                                  />
                                  <div className="min-w-0 space-y-0.5">
                                    <div className="font-bold text-slate-900 truncate">
                                      {row.jobTitle}
                                    </div>
                                    <div className="text-[11px] text-slate-500 flex flex-wrap items-center gap-1.5">
                                      <span>{row.complexName}</span>
                                      <span aria-hidden="true">/</span>
                                      <span>{row.unitName}</span>
                                      {row.levelBasis ? (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="text-slate-600">{row.levelBasis}</span>
                                        </>
                                      ) : row.measuredText ? (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span className="font-mono text-slate-600">
                                            مواجهه: {row.measuredText}
                                            {row.oel ? ` (OEL: ${row.oel})` : ''}
                                          </span>
                                        </>
                                      ) : null}
                                    </div>
                                  </div>
                                </label>

                                <div className="flex flex-wrap items-center gap-2.5 shrink-0 text-[11px] tabular-nums">
                                  <span
                                    className={`px-2 py-0.5 rounded-lg border font-black ${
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

                                  <span
                                    className={`text-[10px] font-bold px-2 py-0.5 rounded-md border ${
                                      row.hasAction
                                        ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                        : 'bg-slate-50 text-slate-500 border-slate-200'
                                    }`}
                                  >
                                    {row.hasAction
                                      ? `اقدام (${row.actionsCount.toLocaleString('fa-IR')})`
                                      : 'بدون اقدام'}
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

                        {/* Server Pagination inside Group */}
                        {rowsState.totalPages > 1 && (
                          <div className="flex items-center justify-between pt-1 text-[11px] text-slate-600 tabular-nums">
                            <span>
                              صفحه {rowsState.page.toLocaleString('fa-IR')} از{' '}
                              {rowsState.totalPages.toLocaleString('fa-IR')} (
                              {rowsState.totalRows.toLocaleString('fa-IR')} ردیف)
                            </span>
                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                disabled={rowsState.page <= 1 || isRowsLoading}
                                onClick={() => loadRowsForGroup(group, rowsState.page - 1)}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 font-bold cursor-pointer"
                              >
                                قبلی
                              </button>
                              <button
                                type="button"
                                disabled={rowsState.page >= rowsState.totalPages || isRowsLoading}
                                onClick={() => loadRowsForGroup(group, rowsState.page + 1)}
                                className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 font-bold cursor-pointer"
                              >
                                بعدی
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })}

          {/* Server Pagination for Agent Groups */}
          {groupsData.totalPages > 1 && (
            <div className="flex items-center justify-between pt-2 text-xs text-slate-600 tabular-nums">
              <span>
                صفحه {groupsData.page.toLocaleString('fa-IR')} از{' '}
                {groupsData.totalPages.toLocaleString('fa-IR')} (
                {groupsData.totalGroups.toLocaleString('fa-IR')} عامل)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={groupsData.page <= 1 || isLoadingGroups}
                  onClick={() =>
                    onFiltersChange({ ...filters, page: groupsData.page - 1 })
                  }
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 font-bold cursor-pointer"
                >
                  قبلی
                </button>
                <button
                  type="button"
                  disabled={groupsData.page >= groupsData.totalPages || isLoadingGroups}
                  onClick={() =>
                    onFiltersChange({ ...filters, page: groupsData.page + 1 })
                  }
                  className="px-3 py-1.5 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 disabled:opacity-40 font-bold cursor-pointer"
                >
                  بعدی
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
