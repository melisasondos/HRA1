import React, { useState } from 'react';
import {
  ArrowRight,
  ShieldAlert,
  FileText,
  BarChart3,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Check,
  Clock,
  XCircle,
} from 'lucide-react';
import type {
  ActionSuggestionCandidate,
  CorrectiveActionItem,
  CorrectiveActionStatusCode,
  RiskRowDetailResponse,
} from '../../types';
import { SuggestionsAndMcdmPanel } from './SuggestionsAndMcdmPanel';

type DetailTabKey = 'rules' | 'suggestions' | 'ranking' | 'workflow';

const STATUS_LABELS_FA: Record<CorrectiveActionStatusCode, string> = {
  proposed: 'پیشنهادی',
  approved: 'تأییدشده',
  in_progress: 'در حال اجرا',
  done: 'انجام‌شده',
  rejected: 'تأییدنشده',
};

function computeResidualPreview(er: number, hr: number): {
  score: number;
  alarpWarning: boolean;
  levelLabelFa: string;
} {
  const safeEr = Math.min(5, Math.max(1, Math.round(er || 1)));
  const safeHr = Math.min(5, Math.max(1, Math.round(hr || 1)));
  const score = Math.min(5, Math.max(1, Math.ceil(Math.sqrt(safeEr * safeHr))));
  const levelLabelFa =
    score >= 5
      ? 'خیلی بالا'
      : score === 4
      ? 'بالا'
      : score === 3
      ? 'متوسط'
      : score === 2
      ? 'پایین'
      : 'ناچیز';
  return { score, alarpWarning: score > 2, levelLabelFa };
}

interface RiskRowDetailViewProps {
  detail: RiskRowDetailResponse | null;
  isLoading: boolean;
  busyActionId: string | null;
  onBack: () => void;
  onCreateActionForRow: (
    detail: RiskRowDetailResponse,
    prefillSuggestion?: ActionSuggestionCandidate
  ) => void;
  onWeightsSaved?: () => void;
  onTransitionAction: (actionId: string, nextStatus: CorrectiveActionStatusCode) => Promise<void>;
  onRecordResidualRisk: (
    actionId: string,
    payload: { factorResultId?: number | null; er: number; hr: number; source: 'expert' | 'measurement'; notes?: string }
  ) => Promise<void>;
}

export const RiskRowDetailView: React.FC<RiskRowDetailViewProps> = ({
  detail,
  isLoading,
  busyActionId,
  onBack,
  onCreateActionForRow,
  onWeightsSaved,
  onTransitionAction,
  onRecordResidualRisk,
}) => {
  const [activeTab, setActiveTab] = useState<DetailTabKey>('rules');
  const [residualDrafts, setResidualDrafts] = useState<
    Record<string, { er: number; hr: number; source: 'expert' | 'measurement'; notes: string }>
  >({});

  if (isLoading && !detail) {
    return (
      <section className="bg-white rounded-3xl border border-slate-200 p-8 text-center text-slate-500 text-xs">
        در حال بارگذاری جزئیات ردیف ریسک...
      </section>
    );
  }

  if (!detail) {
    return (
      <section className="bg-white rounded-3xl border border-slate-200 p-8 text-center space-y-3">
        <p className="text-xs text-slate-600 font-bold">ردیف ریسک مورد نظر یافت نشد.</p>
        <button
          type="button"
          onClick={onBack}
          className="px-4 py-2 rounded-xl bg-slate-800 text-white text-xs font-bold cursor-pointer"
        >
          بازگشت
        </button>
      </section>
    );
  }

  const { riskRow, passportControls, ruleEvaluation, linkedActions } = detail;
  const rVal = riskRow.initialScore ?? riskRow.initialLevelRank;
  const existingPassportSummary = passportControls
    .map((p) => p.existingControls)
    .filter(Boolean)
    .join(' | ') || riskRow.existingControlsFromJob || '—';

  const tabs: Array<{ key: DetailTabKey; label: string; icon: React.ReactNode }> = [
    {
      key: 'rules',
      label: `قواعد (${ruleEvaluation.violations.length.toLocaleString('fa-IR')})`,
      icon: <ShieldAlert className="w-3.5 h-3.5" />,
    },
    {
      key: 'suggestions',
      label: 'پیشنهاد',
      icon: <FileText className="w-3.5 h-3.5" />,
    },
    {
      key: 'ranking',
      label: 'رتبه‌بندی',
      icon: <BarChart3 className="w-3.5 h-3.5" />,
    },
    {
      key: 'workflow',
      label: `تأیید و پیگیری (${linkedActions.length.toLocaleString('fa-IR')})`,
      icon: <CheckCircle2 className="w-3.5 h-3.5" />,
    },
  ];

  return (
    <section className="bg-white rounded-3xl border border-slate-200 p-5 sm:p-6 shadow-xs space-y-5">
      {/* Header & Back Button */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
            <span>{riskRow.complexName}</span>
            <span aria-hidden="true">/</span>
            <span>{riskRow.unitName}</span>
            <span aria-hidden="true">·</span>
            <span>{riskRow.categoryLabelFa}</span>
          </div>
          <h2 className="text-base font-black text-slate-900">
            {riskRow.factorName} — {riskRow.jobTitle}
          </h2>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onCreateActionForRow(detail)}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            <span>ثبت اقدام برای این ردیف</span>
          </button>
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-700 font-bold text-xs cursor-pointer whitespace-nowrap"
          >
            <ArrowRight className="w-4 h-4" />
            <span>بازگشت به فهرست</span>
          </button>
        </div>
      </div>

      {/* Summary Grid (Single-Elevation, Zero-Pill Clean Typography) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-5 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs tabular-nums">
        <div>
          <span className="text-[11px] text-slate-500 block">ER / HR / R</span>
          <strong className="text-slate-900 font-mono">
            ER={riskRow.initialEr ?? '—'} · HR={riskRow.initialHr ?? '—'} · R={rVal ?? '—'} ({riskRow.initialLevelFa || 'ارزیابی‌نشده'})
          </strong>
          {riskRow.levelBasis && (
            <span className="text-[10px] text-slate-600 block mt-0.5">
              {riskRow.levelSource === 'catalog_default' ? `پیش‌فرض کاتالوگ: ${riskRow.levelBasis}` : riskRow.levelBasis}
            </span>
          )}
        </div>
        <div>
          <span className="text-[11px] text-slate-500 block">میزان اندازه‌گیری و حد مجاز</span>
          <strong className="text-slate-900 font-mono">
            {riskRow.measuredText || (riskRow.measuredValue !== null ? `${riskRow.measuredValue} ${riskRow.unitOfMeasure || ''}` : '—')}
            {' / '}
            {riskRow.oel !== null ? `${riskRow.oel} ${riskRow.unitOfMeasure || ''}` : '—'}
          </strong>
        </div>
        <div>
          <span className="text-[11px] text-slate-500 block">مدت مواجهه</span>
          <strong className="text-slate-900">
            {riskRow.exposureDurationText || riskRow.shiftHours || '—'}
          </strong>
        </div>
        <div>
          <span className="text-[11px] text-slate-500 block">تعداد افراد در معرض</span>
          <strong className="text-slate-900">
            {riskRow.workerCount.toLocaleString('fa-IR')} نفر
          </strong>
        </div>
        <div className="col-span-2 sm:col-span-4 lg:col-span-1">
          <span className="text-[11px] text-slate-500 block">اقدام‌های موجود از شناسنامه</span>
          <strong className="text-slate-800 text-[11px] leading-snug block">
            {existingPassportSummary}
          </strong>
        </div>
      </div>

      {/* 4 Tabs Navigation */}
      <div className="flex flex-wrap items-center gap-1.5 p-1.5 rounded-2xl bg-slate-100 border border-slate-200">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-white text-indigo-900 shadow-xs border border-slate-200'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.icon}
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Rules Engine Output */}
      {activeTab === 'rules' && (
        <div className="space-y-4">
          <div className="space-y-2">
            <h3 className="text-xs font-black text-slate-900">
              خروجی موتور قواعد برای این ردیف ریسک ({ruleEvaluation.violations.length.toLocaleString('fa-IR')} مورد نقض)
            </h3>
            {ruleEvaluation.violations.length === 0 ? (
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>در حال حاضر نقض قاعده مسدودکننده‌ای برای این ردیف ثبت نشده است.</span>
              </div>
            ) : (
              <div className="space-y-2">
                {ruleEvaluation.violations.map((v, idx) => (
                  <div
                    key={`${v.ruleCode}-${idx}`}
                    className={`p-3.5 rounded-2xl border text-xs space-y-1 ${
                      v.blocking
                        ? 'bg-rose-50 border-rose-200 text-rose-950'
                        : 'bg-amber-50 border-amber-200 text-amber-950'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-black">
                      <span>
                        <span className="font-mono">[{v.ruleCode}]</span> {v.ruleTitle}
                      </span>
                      <span className="text-[11px]">
                        {v.kind === 'restriction' ? 'ممنوعیت' : 'الزام'}
                        {v.blocking ? ' · مسدودکننده تأیید' : ''}
                      </span>
                    </div>
                    <p className="text-[11px] leading-relaxed">{v.messageFa}</p>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-200">
            <h4 className="text-xs font-black text-slate-800">
              قواعد فعال منطبق بر دسته «{riskRow.categoryLabelFa}» ({ruleEvaluation.applicableRules.length.toLocaleString('fa-IR')})
            </h4>
            <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
              {ruleEvaluation.applicableRules.map((rule) => (
                <div key={rule.id} className="p-3 text-xs space-y-0.5 bg-white">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900">
                      <span className="font-mono text-indigo-700">[{rule.code}]</span> {rule.title}
                    </span>
                    <span className="text-[11px] text-slate-500">
                      {rule.kind === 'restriction' ? 'ممنوعیت' : 'الزام'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">{rule.messageFa}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: AI + Rule + Profile Suggestions + Passport Controls */}
      {activeTab === 'suggestions' && (
        <div className="space-y-5">
          <SuggestionsAndMcdmPanel
            activeSection="suggestions"
            mode="risk_row"
            factorResultId={riskRow.factorResultId}
            riskContext={{
              initialEr: riskRow.initialEr,
              initialHr: riskRow.initialHr,
              initialScore: riskRow.initialScore,
              initialLevelRank: riskRow.initialLevelRank,
            }}
            onCreateActionFromSuggestion={(cand) => onCreateActionForRow(detail, cand)}
            onWeightsSaved={onWeightsSaved}
          />

          <div className="space-y-2 pt-2 border-t border-slate-200">
            <h3 className="text-xs font-black text-slate-900">
              اقدام‌های «موجود / مورد نیاز» ثبت‌شده در شناسنامه شغل-عامل (exposure_activity_exposures)
            </h3>
            {passportControls.length === 0 ? (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-600 text-xs">
                سابقه‌ای برای این عامل در شناسنامه فعالیت‌های این شغل ثبت نشده است.
                {riskRow.existingControlsFromJob && (
                  <p className="mt-2 font-bold text-slate-800">
                    کنترل‌های موجود ثبت‌شده در سطح شغل: {riskRow.existingControlsFromJob}
                  </p>
                )}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 border border-slate-200 rounded-2xl overflow-hidden">
                {passportControls.map((pc, idx) => (
                  <div key={idx} className="p-3.5 space-y-1.5 text-xs bg-white">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-black text-slate-900">{pc.activityTitle}</span>
                      <span className="text-[11px] text-slate-500">
                        {pc.taskType}
                        {pc.durationText ? ` · مدت: ${pc.durationText}` : ''}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-[11px]">
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-slate-500 font-bold block mb-0.5">کنترل‌های موجود:</span>
                        <span className="text-slate-800">{pc.existingControls || 'ثبت نشده'}</span>
                      </div>
                      <div className="p-2 rounded-xl bg-slate-50 border border-slate-200">
                        <span className="text-slate-500 font-bold block mb-0.5">کنترل‌های مورد نیاز:</span>
                        <span className="text-slate-800">{pc.requiredControls || 'ثبت نشده'}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: MCDM Ranking & Decision Matrix */}
      {activeTab === 'ranking' && (
        <SuggestionsAndMcdmPanel
          activeSection="ranking"
          mode="risk_row"
          factorResultId={riskRow.factorResultId}
          riskContext={{
            initialEr: riskRow.initialEr,
            initialHr: riskRow.initialHr,
            initialScore: riskRow.initialScore,
            initialLevelRank: riskRow.initialLevelRank,
          }}
          onCreateActionFromSuggestion={(cand) => onCreateActionForRow(detail, cand)}
          onWeightsSaved={onWeightsSaved}
        />
      )}

      {/* TAB 4: Approval & Tracking (Phase A Workflow) */}
      {activeTab === 'workflow' && (
        <div className="space-y-3">
          {linkedActions.length === 0 ? (
            <div className="p-6 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-2">
              <p className="text-xs font-bold text-slate-700">
                هنوز اقدام اصلاحی متصلی به این ردیف ریسک ثبت نشده است.
              </p>
              <button
                type="button"
                onClick={() => onCreateActionForRow(detail)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>ثبت اولین اقدام برای این ردیف</span>
              </button>
            </div>
          ) : (
            linkedActions.map((action: CorrectiveActionItem) => {
              const statusCode: CorrectiveActionStatusCode = action.statusCode || 'proposed';
              const isBusy = busyActionId === action.id;
              const draft = residualDrafts[action.id] || {
                er: 2,
                hr: 2,
                source: 'expert' as const,
                notes: '',
              };
              const preview = computeResidualPreview(draft.er, draft.hr);
              const latestResidual = action.residualRisks?.[0];
              const blockingViolations = (action.ruleViolations || []).filter((v) => v.blocking);

              return (
                <div
                  key={action.id}
                  className="p-4 rounded-2xl border border-slate-200 bg-white space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-2.5">
                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                        <span className="font-mono font-bold text-slate-700">{action.id}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-bold text-indigo-800">{action.controlLevel}</span>
                        <span aria-hidden="true">·</span>
                        <span>مسئول: {action.responsibleRoleLabel || action.responsibleParty}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono">مهلت خودکار: {action.dueDateAuto || '—'}</span>
                      </div>
                      <h4 className="text-xs font-black text-slate-900">{action.title}</h4>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-2.5 py-1 rounded-lg border border-slate-200 bg-slate-100 text-slate-800 font-bold text-[11px]">
                        {STATUS_LABELS_FA[statusCode]}
                      </span>
                      {statusCode === 'proposed' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onTransitionAction(action.id, 'approved')}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            <Check className="w-3.5 h-3.5" />
                            <span>تأیید کارشناس</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onTransitionAction(action.id, 'rejected')}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>تأییدنشده</span>
                          </button>
                        </>
                      )}
                      {statusCode === 'approved' && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onTransitionAction(action.id, 'in_progress')}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            <Clock className="w-3.5 h-3.5" />
                            <span>شروع اجرا</span>
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => onTransitionAction(action.id, 'rejected')}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-800 border border-rose-200 font-bold text-[11px] cursor-pointer disabled:opacity-50"
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            <span>تأییدنشده</span>
                          </button>
                        </>
                      )}
                      {statusCode === 'in_progress' && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onTransitionAction(action.id, 'done')}
                          className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>ثبت نهایی</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {blockingViolations.length > 0 && statusCode !== 'rejected' && (
                    <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-900 text-[11px]">
                      <strong>نقض قواعد مسدودکننده: </strong>
                      {blockingViolations
                        .slice(0, 3)
                        .map((v) => `[${v.ruleCode}] ${v.messageFa}`)
                        .join(' | ')}
                    </div>
                  )}

                  {/* Residual Risk Entry inside Detail Workflow */}
                  <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800">
                        ثبت ریسک باقی‌مانده (COHRA: R = ⌈√(ER×HR)⌉)
                      </span>
                      {latestResidual && (
                        <span
                          className={`font-bold ${
                            latestResidual.alarpWarning ? 'text-amber-800' : 'text-emerald-700'
                          }`}
                        >
                          آخرین ثبت: R={latestResidual.score} ({latestResidual.levelLabelFa})
                        </span>
                      )}
                    </div>

                    {latestResidual?.alarpWarning && (
                      <div className="flex items-center gap-1.5 text-amber-900 font-bold">
                        <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        <span>بازبرآورد و بررسی ALARP: امتیاز ریسک باقی‌مانده بالاتر از ۲ است.</span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
                      <div>
                        <label className="block text-slate-600 font-bold mb-0.5">ER:</label>
                        <select
                          value={draft.er}
                          onChange={(e) =>
                            setResidualDrafts((prev) => ({
                              ...prev,
                              [action.id]: { ...draft, er: Number(e.target.value) },
                            }))
                          }
                          className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono font-bold"
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-600 font-bold mb-0.5">HR:</label>
                        <select
                          value={draft.hr}
                          onChange={(e) =>
                            setResidualDrafts((prev) => ({
                              ...prev,
                              [action.id]: { ...draft, hr: Number(e.target.value) },
                            }))
                          }
                          className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-mono font-bold"
                        >
                          {[1, 2, 3, 4, 5].map((n) => (
                            <option key={n} value={n}>{n}</option>
                          ))}
                        </select>
                      </div>
                      <div>
                        <label className="block text-slate-600 font-bold mb-0.5">منبع:</label>
                        <select
                          value={draft.source}
                          onChange={(e) =>
                            setResidualDrafts((prev) => ({
                              ...prev,
                              [action.id]: {
                                ...draft,
                                source: e.target.value === 'measurement' ? 'measurement' : 'expert',
                              },
                            }))
                          }
                          className="w-full p-1.5 rounded-lg border border-slate-200 bg-white font-bold"
                        >
                          <option value="expert">کارشناس</option>
                          <option value="measurement">نتیجه اندازه‌گیری</option>
                        </select>
                      </div>
                      <div className="text-center p-1.5 rounded-lg bg-white border border-slate-200 font-mono">
                        R = {preview.score} ({preview.levelLabelFa})
                      </div>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() =>
                          onRecordResidualRisk(action.id, {
                            factorResultId: riskRow.factorResultId,
                            er: draft.er,
                            hr: draft.hr,
                            source: draft.source,
                            notes: draft.notes,
                          })
                        }
                        className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-900 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        ثبت باقی‌مانده
                      </button>
                    </div>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
};
