import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BarChart3,
  BookOpen,
  CheckCircle2,
  ClipboardList,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldAlert,
  Sliders,
  Sparkles,
} from 'lucide-react';
import type {
  ActionSuggestionCandidate,
  McdmCriterionKey,
  McdmMethod,
  McdmWeightsConfig,
  SuggestionsGenerationResponse,
} from '../../types';
import {
  DEFAULT_MCDM_WEIGHTS,
  MCDM_CRITERIA_META,
  normalizeMcdmWeights,
  rankActions,
} from '../../services/mcdmEngine';
import { getStoredSession } from '../../services/authService';
import {
  fetchAgentGroupSuggestionsApi,
  fetchMcdmWeightsApi,
  fetchRiskRowSuggestionsApi,
  regenerateRiskRowSuggestionsApi,
  updateMcdmWeightsApi,
  type AgentGroupsQueryFilters,
} from '../../services/storageService';

const ALLOWED_WEIGHT_EDITOR_ROLES = new Set([
  'admin',
  'hse_manager',
  'occupational_hygienist',
]);

const SCOPE_LABELS_FA: Record<'job' | 'unit' | 'complex', string> = {
  job: 'شغل',
  unit: 'واحد',
  complex: 'مجتمع',
};

const SOURCE_BADGE_CLASSES: Record<'library' | 'rule' | 'profile' | 'book', string> = {
  library: 'bg-cyan-50 text-cyan-900 border-cyan-200',
  rule: 'bg-amber-50 text-amber-900 border-amber-200',
  profile: 'bg-emerald-50 text-emerald-900 border-emerald-200',
  book: 'bg-indigo-50 text-indigo-900 border-indigo-200',
};

function formatSuggestionSourceText(s: ActionSuggestionCandidate): string {
  if (s.sourceType === 'library') {
    if (s.referenceStatus === 'verified' && s.chapterNumber) {
      return s.chunkId
        ? `کتابخانه‌ی اقدامات — فصل ${s.chapterNumber.toLocaleString('fa-IR')} (#${s.chunkId})`
        : `کتابخانه‌ی اقدامات — فصل ${s.chapterNumber.toLocaleString('fa-IR')}`;
    }
    return 'کتابخانه‌ی اقدامات';
  }
  if (s.sourceType === 'rule') return 'قاعده';
  if (s.sourceType === 'profile') return 'شناسنامه‌ی شغل';
  if (s.referenceStatus === 'verified' && s.chunkId && s.chapterNumber) {
    return `کتاب مرجع — فصل ${s.chapterNumber.toLocaleString('fa-IR')}، قطعه #${s.chunkId}`;
  }
  return 'مرجع یافت نشد';
}

export interface SuggestionsAndMcdmPanelProps {
  activeSection: 'suggestions' | 'ranking';
  mode: 'risk_row' | 'agent_group';
  factorResultId?: number;
  agentGroupParams?: {
    factorName: string;
    category: string;
    filters?: AgentGroupsQueryFilters;
  };
  riskContext: {
    initialEr?: number | null;
    initialHr?: number | null;
    initialScore?: number | null;
    initialLevelRank?: number | null;
  };
  onCreateActionFromSuggestion: (candidate: ActionSuggestionCandidate) => void;
  onWeightsSaved?: () => void;
}

export const SuggestionsAndMcdmPanel: React.FC<SuggestionsAndMcdmPanelProps> = ({
  activeSection,
  mode,
  factorResultId,
  agentGroupParams,
  riskContext,
  onCreateActionFromSuggestion,
  onWeightsSaved,
}) => {
  const [data, setData] = useState<SuggestionsGenerationResponse | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [isRegenerating, setIsRegenerating] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [method, setMethod] = useState<McdmMethod>('wsm');
  const [weightsConfig, setWeightsConfig] = useState<McdmWeightsConfig | null>(null);
  const [draftWeights, setDraftWeights] = useState<Record<McdmCriterionKey, number>>(
    DEFAULT_MCDM_WEIGHTS
  );
  const [isSavingWeights, setIsSavingWeights] = useState(false);
  const [weightsFeedback, setWeightsFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [showSliders, setShowSliders] = useState(false);

  const session = getStoredSession();
  const canEditWeights = Boolean(session && ALLOWED_WEIGHT_EDITOR_ROLES.has(session.roleKey));

  const targetIdentity =
    mode === 'risk_row'
      ? `risk:${factorResultId ?? ''}`
      : `agent:${agentGroupParams?.category ?? ''}:${agentGroupParams?.factorName ?? ''}:${JSON.stringify(
          agentGroupParams?.filters || {}
        )}`;

  const loadSuggestions = async (regenerate = false) => {
    if (regenerate) setIsRegenerating(true);
    else setIsLoading(true);
    setErrorMsg(null);
    try {
      let resp: SuggestionsGenerationResponse;
      if (mode === 'risk_row' && factorResultId) {
        resp = regenerate
          ? await regenerateRiskRowSuggestionsApi(factorResultId)
          : await fetchRiskRowSuggestionsApi(factorResultId);
      } else if (mode === 'agent_group' && agentGroupParams) {
        resp = await fetchAgentGroupSuggestionsApi({
          factorName: agentGroupParams.factorName,
          category: agentGroupParams.category,
          filters: agentGroupParams.filters,
          regenerate,
        });
      } else {
        return;
      }
      setData(resp);
    } catch (e: unknown) {
      setErrorMsg(
        e instanceof Error ? e.message : 'خطا در دریافت پیشنهادهای اقدام اصلاحی'
      );
    } finally {
      setIsLoading(false);
      setIsRegenerating(false);
    }
  };

  useEffect(() => {
    loadSuggestions(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetIdentity]);

  useEffect(() => {
    let cancelled = false;
    fetchMcdmWeightsApi()
      .then((cfg) => {
        if (!cancelled) {
          setWeightsConfig(cfg);
          setDraftWeights(cfg.weights);
        }
      })
      .catch((err) => {
        console.error('Failed to load MCDM weights:', err);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const normalizedDraftWeights = useMemo(
    () => normalizeMcdmWeights(draftWeights),
    [draftWeights]
  );

  const liveRanking = useMemo(() => {
    const items = data?.items || [];
    return rankActions(items, normalizedDraftWeights, method, riskContext);
  }, [data?.items, normalizedDraftWeights, method, riskContext]);

  const handleSliderChange = (key: McdmCriterionKey, rawPct: number) => {
    setWeightsFeedback(null);
    const clamped = Math.max(0, Math.min(100, rawPct)) / 100;
    const nextRaw = { ...draftWeights, [key]: clamped };
    setDraftWeights(normalizeMcdmWeights(nextRaw));
  };

  const handleSaveWeights = async () => {
    setIsSavingWeights(true);
    setWeightsFeedback(null);
    try {
      const updated = await updateMcdmWeightsApi(normalizedDraftWeights);
      setWeightsConfig(updated);
      setDraftWeights(updated.weights);
      setWeightsFeedback({
        type: 'success',
        message: 'وزن معیارها ذخیره شد و در لاگ ممیزی ثبت گردید.',
      });
      onWeightsSaved?.();
    } catch (e: unknown) {
      setWeightsFeedback({
        type: 'error',
        message: e instanceof Error ? e.message : 'خطا در ذخیره وزن معیارها',
      });
    } finally {
      setIsSavingWeights(false);
    }
  };

  const handleResetDefaultWeights = () => {
    setDraftWeights({ ...DEFAULT_MCDM_WEIGHTS });
    setWeightsFeedback(null);
  };

  if (isLoading && !data) {
    return (
      <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-600">
        در حال بازیابی مستندات کتاب مرجع و آماده‌سازی پیشنهادها...
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {errorMsg && (
        <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-xs font-bold flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB: SUGGESTIONS */}
      {activeSection === 'suggestions' && (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-indigo-600 shrink-0" />
              <h3 className="text-xs font-black text-slate-900">
                اقدام‌های اصلاحی پیشنهادی (
                {(data?.items.length || 0).toLocaleString('fa-IR')} مورد — وضعیت اولیه: پیشنهادی)
              </h3>
            </div>

            <button
              type="button"
              onClick={() => loadSuggestions(true)}
              disabled={isRegenerating || isLoading}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 text-indigo-900 font-bold text-xs cursor-pointer disabled:opacity-50 whitespace-nowrap"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${isRegenerating ? 'animate-spin' : ''}`}
              />
              <span>{isRegenerating ? 'در حال تولید...' : 'تولید مجدد'}</span>
            </button>
          </div>

          {!data || data.items.length === 0 ? (
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-600">
              پیشنهادی برای این ردیف ثبت نشده است. دکمه «تولید مجدد» را بزنید.
            </div>
          ) : (
            <div className="space-y-2.5">
              {data.items.map((item) => {
                const sourceText = formatSuggestionSourceText(item);
                const sourceBadgeCls = SOURCE_BADGE_CLASSES[item.sourceType];

                return (
                  <div
                    key={String(item.id)}
                    className={`p-4 rounded-2xl border space-y-2.5 text-xs ${
                      item.forbiddenByRules
                        ? 'bg-rose-50/40 border-rose-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 border border-slate-200 text-slate-800 font-bold">
                            {item.controlLevelLabelFa}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-lg border font-bold inline-flex items-center gap-1 ${sourceBadgeCls}`}
                          >
                            {item.sourceType === 'book' ? (
                              <BookOpen className="w-3 h-3 shrink-0" />
                            ) : item.sourceType === 'rule' ? (
                              <ShieldAlert className="w-3 h-3 shrink-0" />
                            ) : (
                              <ClipboardList className="w-3 h-3 shrink-0" />
                            )}
                            <span>منشأ: {sourceText}</span>
                          </span>
                          <span className="px-2 py-0.5 rounded-lg bg-slate-50 border border-slate-200 text-slate-600 font-medium">
                            دامنه: {SCOPE_LABELS_FA[item.suggestedScopeType]}
                          </span>
                        </div>
                        <h4 className="font-black text-slate-900 text-xs leading-snug">
                          {item.title}
                        </h4>
                      </div>

                      <button
                        type="button"
                        onClick={() => onCreateActionFromSuggestion(item)}
                        className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] cursor-pointer whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>ایجاد اقدام</span>
                      </button>
                    </div>

                    <p className="text-[11px] text-slate-700 leading-relaxed">
                      {item.description}
                    </p>

                    {item.rationale && (
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        <strong className="text-slate-700">توجیه: </strong>
                        {item.rationale}
                      </p>
                    )}

                    {item.ruleWarnings.length > 0 && (
                      <div
                        className={`p-2.5 rounded-xl border text-[11px] space-y-0.5 ${
                          item.forbiddenByRules
                            ? 'bg-rose-50 border-rose-200 text-rose-900 font-bold'
                            : 'bg-amber-50 border-amber-200 text-amber-900'
                        }`}
                      >
                        {item.ruleWarnings.map((w, wIdx) => (
                          <div key={wIdx} className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{w}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* Local Book Reference Retrieval (Top 3 chunks or exact 'مرجع یافت نشد') */}
          {data && (
            <div className="pt-3 border-t border-slate-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5">
                  <BookOpen className="w-4 h-4 text-indigo-700 shrink-0" />
                  <h4 className="text-xs font-black text-slate-900">
                    مرجع مرتبط (کتاب دکتر جهانگیری — جست‌وجوی محلی)
                  </h4>
                </div>
                {data.retrievedChunksPreview.length > 0 && (
                  <span className="text-[11px] font-bold text-slate-500 tabular-nums">
                    {Math.min(3, data.retrievedChunksPreview.length).toLocaleString('fa-IR')} بند برتر
                  </span>
                )}
              </div>

              {data.retrievedChunksPreview.length === 0 ? (
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-700 text-xs font-bold">
                  مرجع یافت نشد
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2">
                  {data.retrievedChunksPreview.slice(0, 3).map((chunk) => (
                    <div
                      key={chunk.id}
                      className="p-3 rounded-2xl bg-indigo-50/40 border border-indigo-200/80 space-y-1 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-black text-indigo-950">
                          فصل {chunk.chapterNumber.toLocaleString('fa-IR')}: {chunk.chapterTitle}
                        </span>
                        <span className="font-mono text-indigo-700">
                          بند #{chunk.id}
                        </span>
                      </div>
                      {(chunk.sectionTitle || chunk.sectionPath) && (
                        <div className="text-[11px] font-bold text-slate-700">
                          بخش: {chunk.sectionTitle || chunk.sectionPath}
                        </div>
                      )}
                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {chunk.contentPreview}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB: MCDM RANKING */}
      {activeSection === 'ranking' && (
        <div className="space-y-4">
          {/* Controls Header */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50 p-3 rounded-2xl border border-slate-200">
            <div className="flex flex-wrap items-center gap-2">
              <BarChart3 className="w-4 h-4 text-indigo-600 shrink-0" />
              <span className="text-xs font-black text-slate-900">روش رتبه‌بندی:</span>
              <div className="inline-flex rounded-xl bg-white border border-slate-200 p-0.5 text-[11px]">
                <button
                  type="button"
                  onClick={() => setMethod('wsm')}
                  className={`px-3 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                    method === 'wsm'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  WSM (مجموع وزنی)
                </button>
                <button
                  type="button"
                  onClick={() => setMethod('topsis')}
                  className={`px-3 py-1 rounded-lg font-bold cursor-pointer transition-colors ${
                    method === 'topsis'
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  TOPSIS (فاصله از ایده‌آل)
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowSliders((s) => !s)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-800 font-bold text-[11px] cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5 text-indigo-600" />
              <span>{showSliders ? 'بستن تنظیم وزن معیارها' : 'تنظیم وزن معیارها'}</span>
            </button>
          </div>

          {/* Weight Sliders Drawer */}
          {showSliders && (
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-black text-slate-900">
                  وزن ۶ معیار تصمیم‌گیری (نرمال‌سازی خودکار به ۱۰۰٪)
                </span>
                {weightsConfig?.updatedByRole && (
                  <span className="text-[11px] text-slate-500">
                    آخرین ذخیره توسط نقش: <strong className="font-mono">{weightsConfig.updatedByRole}</strong>
                  </span>
                )}
              </div>

              {!canEditWeights && (
                <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-[11px]">
                  فقط نقش‌های کارشناس بهداشت حرفه‌ای، مدیر HSE یا مدیر سیستم مجاز به ذخیره وزن‌ها هستند؛ تغییر اسلایدرها اکنون به‌صورت پیش‌نمایش موقت اعمال می‌شود.
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {MCDM_CRITERIA_META.map((meta) => {
                  const weightVal = normalizedDraftWeights[meta.key] ?? 0;
                  const pct = Math.round(weightVal * 100);
                  return (
                    <div
                      key={meta.key}
                      className="p-3 rounded-xl bg-white border border-slate-200 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-slate-800">{meta.labelFa}</span>
                        <span className="font-mono font-black text-indigo-700 tabular-nums">
                          {pct}٪
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={80}
                        step={1}
                        value={pct}
                        onChange={(e) => handleSliderChange(meta.key, Number(e.target.value))}
                        className="w-full accent-indigo-600 cursor-pointer"
                        aria-label={meta.labelFa}
                      />
                      <span className="text-[10px] text-slate-500 block">
                        {meta.direction === 'cost' ? 'معیار هزینه (کمتر بهتر)' : 'معیار سود (بیشتر بهتر)'}
                      </span>
                    </div>
                  );
                })}
              </div>

              {weightsFeedback && (
                <div
                  className={`p-2.5 rounded-xl border text-[11px] font-bold flex items-center gap-1.5 ${
                    weightsFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                  <span>{weightsFeedback.message}</span>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={handleResetDefaultWeights}
                  className="flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>بازنشانی پیش‌فرض</span>
                </button>
                {canEditWeights && (
                  <button
                    type="button"
                    onClick={handleSaveWeights}
                    disabled={isSavingWeights}
                    className="flex items-center gap-1 px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-black text-[11px] cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{isSavingWeights ? 'در حال ذخیره...' : 'ذخیره وزن‌ها'}</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Ranked Actions Cards */}
          {liveRanking.rankedItems.length === 0 ? (
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center text-xs text-slate-600">
              پیشنهادی برای رتبه‌بندی موجود نیست.
            </div>
          ) : (
            <div className="space-y-3">
              {liveRanking.rankedItems.map((entry) => {
                const { candidate } = entry;
                const sourceText = formatSuggestionSourceText(candidate);

                return (
                  <div
                    key={String(candidate.id)}
                    className={`p-4 rounded-2xl border space-y-3 text-xs ${
                      entry.rank === 1 && !candidate.forbiddenByRules
                        ? 'bg-indigo-50/30 border-indigo-200'
                        : candidate.forbiddenByRules
                        ? 'bg-rose-50/30 border-rose-200'
                        : 'bg-white border-slate-200'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="flex items-start gap-2.5 min-w-0 flex-1">
                        <span className="w-7 h-7 rounded-xl bg-indigo-600 text-white font-mono font-black text-xs flex items-center justify-center shrink-0 tabular-nums">
                          {entry.rank.toLocaleString('fa-IR')}
                        </span>
                        <div className="space-y-1 min-w-0">
                          <h4 className="font-black text-slate-900 leading-snug">
                            {candidate.title}
                          </h4>
                          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-600">
                            <span className="font-bold text-slate-800">
                              {candidate.controlLevelLabelFa}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>منشأ: {sourceText}</span>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono font-black text-indigo-800 tabular-nums">
                              امتیاز {method.toUpperCase()}: {entry.score.toFixed(3)}
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0 tabular-nums">
                        <div className="px-2.5 py-1 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-mono">
                          <span>R={entry.initialScore}</span>
                          <span className="mx-1 text-slate-400">←</span>
                          <strong
                            className={
                              entry.alarpWarning ? 'text-amber-700' : 'text-emerald-700'
                            }
                          >
                            R′={entry.predictedResidualScore} ({entry.predictedResidualLevelFa})
                          </strong>
                        </div>
                        <button
                          type="button"
                          onClick={() => onCreateActionFromSuggestion(candidate)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-[11px] cursor-pointer whitespace-nowrap"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>ایجاد اقدام</span>
                        </button>
                      </div>
                    </div>

                    {entry.alarpWarning && entry.complementaryActionHint && (
                      <div className="p-2.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-[11px] font-bold flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>{entry.complementaryActionHint}</span>
                      </div>
                    )}

                    {/* Simple Criterion Contribution Bars */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 pt-1">
                      {entry.criterionContributions.map((c) => {
                        const pctBar = Math.round(c.normalizedValue * 100);
                        return (
                          <div
                            key={c.key}
                            className="p-2 rounded-xl bg-slate-50 border border-slate-200 space-y-1 text-[10px] tabular-nums"
                          >
                            <div className="flex items-center justify-between gap-1">
                              <span className="text-slate-700 font-bold truncate" title={c.labelFa}>
                                {c.labelFa}
                              </span>
                              <span className="font-mono font-bold text-slate-900">
                                {c.weightedContribution.toFixed(2)}
                              </span>
                            </div>
                            <div className="h-1.5 rounded-full bg-slate-200 overflow-hidden">
                              <div
                                className="h-full bg-indigo-600 rounded-full"
                                style={{ width: `${pctBar}%` }}
                              />
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
