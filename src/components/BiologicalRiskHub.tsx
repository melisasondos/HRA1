import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Biohazard,
  BookOpen,
  Database,
  Lock,
  RotateCcw,
  Settings,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { AlarpStatus, AssessmentRecord, AuthUser, ReferenceValueEntry } from '../types';
import { getStoredSession } from '../services/authService';
import {
  deleteReferenceValueApi,
  fetchReferenceValues,
  upsertReferenceValueApi,
} from '../services/referenceValuesService';
import {
  BR_CLAMP_UNVERIFIED_LABEL,
  BR_ROUNDING_UNVERIFIED_LABEL,
  CH7_INTRO_CITATION,
  CSA_LEVEL_ZERO_COHRA_UNVERIFIED_LABEL,
  CSA_WHEEL_UNVERIFIED_LABEL,
  INTERNAL_ALARP_BADGE_LABEL,
  INTERNAL_ALARP_CITATION,
  RL_OUTSIDE_BOOK_LABEL,
  SCENARIO_RISK_MATRIX,
  SEC_7_2_2_CITATION,
  SEC_7_2_3_4_CITATION,
  SEC_7_2_CITATION,
  SEC_7_3_1_CITATION,
  SEC_7_3_2_CITATION,
  SEC_7_4_CITATION,
  TABLE_14_19_BIOLOGICAL,
  TABLE_14_19_CITATION,
  TABLE_7_1_CITATION,
  TABLE_7_1_RISK_GROUPS,
  TABLE_7_2_AGENTS,
  TABLE_7_2_CITATION,
  TABLE_7_3_CITATION,
  TABLE_7_3_LIKELIHOOD,
  TABLE_7_4_CITATION,
  TABLE_7_4_SEVERITY,
  TABLE_7_6_CITATION,
  TABLE_7_6_DECISIONS,
  TABLE_CSA_2_3_7,
  TABLE_CSA_2_3_7_CITATION,
  evaluateCsaControlBanding,
  evaluateExposureApproach,
  evaluateScenarioApproach,
  type BioCohraLevel,
  type BioRiskTabId,
  type BioScore1To4,
  type BioScore1To5,
  type BioWheelLevel0To4,
} from '../services/biologicalRiskCalculators';
import {
  Badge,
  FieldGroup,
  MethodInfoBar,
  MethodTabs,
  ModuleHeader,
  ResultCard,
  type MethodTabItem,
  type ModuleBadgeTone,
  type ModuleCitationItem,
} from './module';

interface BiologicalRiskHubProps {
  onSaveRecord?: (record: AssessmentRecord) => void;
  onOpenBookSource?: (chapter: number, section: string) => void;
  currentUser?: AuthUser | null;
}

const BIO_RL_FACTOR_PREFIX = 'bio_rl::';

const toFaDigits = (input: string | number): string => {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
};

const ALARP_TONES: Record<AlarpStatus, { tone: ModuleBadgeTone; boxClass: string }> = {
  پذیرفتنی: { tone: 'neutral', boxClass: 'bg-slate-100 border-slate-300 text-slate-900' },
  'قابل تحمل': { tone: 'neutral', boxClass: 'bg-slate-100 border-slate-300 text-slate-900' },
  'محدوده ALARP': { tone: 'amber', boxClass: 'bg-amber-50 border-amber-300 text-slate-900' },
  'غیرقابل تحمل': { tone: 'amberStrong', boxClass: 'bg-amber-100 border-amber-500 text-slate-950' },
};

const COHRA_TONES: Record<BioCohraLevel, ModuleBadgeTone> = {
  ناچیز: 'neutral',
  پایین: 'neutral',
  متوسط: 'amber',
  بالا: 'amberStrong',
  'خیلی بالا': 'amberStrong',
};

const BIOLOGICAL_TABS: ReadonlyArray<MethodTabItem<BioRiskTabId>> = [
  {
    id: 'exposure',
    name: '۱. رویکرد مواجهه‌محور',
    chip: 'فصل ۷ · بخش ۷.۲ · ص ۱۵۱–۱۵۵',
    panelId: 'panel-bio-exposure',
  },
  {
    id: 'scenario',
    name: '۲. رویکرد سناریومحور',
    chip: 'فصل ۷ · بخش ۷.۳.۱ و ۷.۴ · ص ۱۵۷–۱۶۵',
    panelId: 'panel-bio-scenario',
  },
  {
    id: 'csa_banding',
    name: '۳. دسته‌بندی کنترلی CSA',
    chip: 'فصل ۷ · بخش ۷.۳.۲ · ص ۱۶۲',
    panelId: 'panel-bio-csa_banding',
  },
];

function parseBioRlNotes(entry: ReferenceValueEntry): { rlCfuM3: number | null; note: string } {
  const fallbackNum =
    entry.oel !== null && Number.isFinite(entry.oel) && entry.oel > 0 ? entry.oel : null;
  if (!entry.notes) return { rlCfuM3: fallbackNum, note: '' };
  try {
    const parsed = JSON.parse(entry.notes);
    if (parsed && typeof parsed === 'object') {
      const rl =
        typeof parsed.rlCfuM3 === 'number' && Number.isFinite(parsed.rlCfuM3) && parsed.rlCfuM3 > 0
          ? parsed.rlCfuM3
          : fallbackNum;
      const note = typeof parsed.note === 'string' ? parsed.note : '';
      return { rlCfuM3: rl, note };
    }
  } catch {
    return { rlCfuM3: fallbackNum, note: entry.notes };
  }
  return { rlCfuM3: fallbackNum, note: '' };
}

export const BiologicalRiskHub: React.FC<BiologicalRiskHubProps> = ({
  onOpenBookSource,
  currentUser,
}) => {
  const resolvedUser = currentUser ?? getStoredSession();
  const isAdmin = Boolean(resolvedUser?.isAdmin);

  const [activeTab, setActiveTab] = useState<BioRiskTabId>('exposure');

  // ===========================================================================
  // TAB 1 STATE: EXPOSURE-BASED APPROACH (SEC 7.2, PP. 151-155)
  // ===========================================================================
  const [selectedAgentKey, setSelectedAgentKey] = useState<string>('legionella');
  const [customAgentName, setCustomAgentName] = useState<string>('');
  const [selectedHr, setSelectedHr] = useState<BioScore1To4 | null>(2);
  const [measuredCfuM3Input, setMeasuredCfuM3Input] = useState<string>('');
  const [rlCfuM3Input, setRlCfuM3Input] = useState<string>(''); // Always empty by default

  // Admin-managed RL reference table (category='other', factorType='bio_rl::<agentKey>')
  const [rlReferences, setRlReferences] = useState<ReferenceValueEntry[]>([]);
  const [rlLoadError, setRlLoadError] = useState<string | null>(null);
  const [isRlModalOpen, setIsRlModalOpen] = useState<boolean>(false);
  const [draftAgentKey, setDraftAgentKey] = useState<string>('legionella');
  const [draftRlValue, setDraftRlValue] = useState<string>('');
  const [draftRlSource, setDraftRlSource] = useState<string>('');
  const [draftRlApprovedDate, setDraftRlApprovedDate] = useState<string>(() =>
    new Date().toLocaleDateString('fa-IR')
  );
  const [draftRlNote, setDraftRlNote] = useState<string>('');
  const [rlSaving, setRlSaving] = useState<boolean>(false);
  const [rlFeedback, setRlFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );

  // ===========================================================================
  // TAB 2 STATE: SCENARIO-BASED APPROACH (SEC 7.3.1 & 7.4, PP. 157-165)
  // ===========================================================================
  const [scenarioSubject, setScenarioSubject] = useState<string>('');
  const [scenarioLikelihood, setScenarioLikelihood] = useState<BioScore1To5 | null>(null);
  const [scenarioSeverity, setScenarioSeverity] = useState<BioScore1To5 | null>(null);

  // ===========================================================================
  // TAB 3 STATE: CSA CONTROL BANDING (SEC 7.3.2, P. 162)
  // ===========================================================================
  const [csaRiskGroupR, setCsaRiskGroupR] = useState<BioScore1To4 | null>(null);
  const [csaBioaerosolG, setCsaBioaerosolG] = useState<BioScore1To4 | null>(null);
  const [csaControlC, setCsaControlC] = useState<BioScore1To4 | null>(null);
  const [csaManualWheelLevel, setCsaManualWheelLevel] = useState<BioWheelLevel0To4 | null>(null);

  const loadBioRlReferences = useCallback(async () => {
    try {
      const entries = await fetchReferenceValues('other');
      setRlReferences(entries.filter((e) => e.factorType.startsWith(BIO_RL_FACTOR_PREFIX)));
      setRlLoadError(null);
    } catch (err: unknown) {
      setRlLoadError(err instanceof Error ? err.message : 'خطا در دریافت جدول مقادیر مرجع RL');
    }
  }, []);

  useEffect(() => {
    void loadBioRlReferences();
  }, [loadBioRlReferences]);

  // ===========================================================================
  // DERIVED VALUES & PURE EVALUATIONS
  // ===========================================================================
  const selectedTable72Agent = useMemo(
    () =>
      selectedAgentKey === 'custom'
        ? null
        : (TABLE_7_2_AGENTS.find((a) => a.key === selectedAgentKey) ?? null),
    [selectedAgentKey]
  );

  const effectiveAgentName =
    selectedAgentKey === 'custom'
      ? customAgentName.trim()
      : (selectedTable72Agent?.name ?? '');

  const isHrOverridden =
    selectedTable72Agent !== null &&
    selectedHr !== null &&
    selectedHr !== selectedTable72Agent.hazardRating;

  const activeAgentRefEntry = useMemo(() => {
    if (selectedAgentKey === 'custom') return null;
    const targetFactor = `${BIO_RL_FACTOR_PREFIX}${selectedAgentKey}`;
    return rlReferences.find((r) => r.factorType === targetFactor) ?? null;
  }, [rlReferences, selectedAgentKey]);

  const activeAgentParsedRl = useMemo(
    () => (activeAgentRefEntry ? parseBioRlNotes(activeAgentRefEntry) : null),
    [activeAgentRefEntry]
  );

  const measuredCfuM3Num = useMemo(() => {
    const t = measuredCfuM3Input.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : NaN;
  }, [measuredCfuM3Input]);

  const rlCfuM3Num = useMemo(() => {
    const t = rlCfuM3Input.trim();
    if (!t) return null;
    const n = Number(t);
    return Number.isFinite(n) ? n : NaN;
  }, [rlCfuM3Input]);

  const exposureResult = useMemo(
    () =>
      evaluateExposureApproach({
        agentName: effectiveAgentName,
        hr: selectedHr,
        measuredCfuM3: measuredCfuM3Num,
        recommendedLimitCfuM3: rlCfuM3Num,
      }),
    [effectiveAgentName, selectedHr, measuredCfuM3Num, rlCfuM3Num]
  );

  const scenarioResult = useMemo(
    () =>
      evaluateScenarioApproach({
        likelihood: scenarioLikelihood,
        severity: scenarioSeverity,
      }),
    [scenarioLikelihood, scenarioSeverity]
  );

  const csaResult = useMemo(
    () =>
      evaluateCsaControlBanding({
        riskGroupR: csaRiskGroupR,
        bioaerosolRateG: csaBioaerosolG,
        controlLevelC: csaControlC,
        manualWheelLevel: csaManualWheelLevel,
      }),
    [csaRiskGroupR, csaBioaerosolG, csaControlC, csaManualWheelLevel]
  );

  // ===========================================================================
  // HANDLERS
  // ===========================================================================
  const handleSelectAgent = (key: string) => {
    setSelectedAgentKey(key);
    if (key === 'custom') {
      setSelectedHr(null);
    } else {
      const found = TABLE_7_2_AGENTS.find((a) => a.key === key);
      setSelectedHr(found ? found.hazardRating : null);
    }
  };

  const handleApplyRefRlToInput = () => {
    if (!activeAgentParsedRl || activeAgentParsedRl.rlCfuM3 === null) return;
    setRlCfuM3Input(String(activeAgentParsedRl.rlCfuM3));
  };

  const handleOpenRlModal = (agentKey?: string) => {
    const key =
      agentKey && agentKey !== 'custom'
        ? agentKey
        : selectedAgentKey !== 'custom'
          ? selectedAgentKey
          : TABLE_7_2_AGENTS[0].key;
    setDraftAgentKey(key);
    const existing = rlReferences.find((r) => r.factorType === `${BIO_RL_FACTOR_PREFIX}${key}`);
    if (existing) {
      const parsed = parseBioRlNotes(existing);
      setDraftRlValue(parsed.rlCfuM3 !== null ? String(parsed.rlCfuM3) : '');
      setDraftRlSource(existing.status === 'admin_verified' ? existing.source : '');
      setDraftRlApprovedDate(existing.approvedDate || new Date().toLocaleDateString('fa-IR'));
      setDraftRlNote(parsed.note);
    } else {
      setDraftRlValue('');
      setDraftRlSource('OEL-BA 9503 مرکز سلامت کار');
      setDraftRlApprovedDate(new Date().toLocaleDateString('fa-IR'));
      setDraftRlNote('');
    }
    setRlFeedback(null);
    setIsRlModalOpen(true);
  };

  const handleSelectModalAgent = (key: string) => {
    setDraftAgentKey(key);
    const existing = rlReferences.find((r) => r.factorType === `${BIO_RL_FACTOR_PREFIX}${key}`);
    if (existing) {
      const parsed = parseBioRlNotes(existing);
      setDraftRlValue(parsed.rlCfuM3 !== null ? String(parsed.rlCfuM3) : '');
      setDraftRlSource(existing.status === 'admin_verified' ? existing.source : '');
      setDraftRlApprovedDate(existing.approvedDate || new Date().toLocaleDateString('fa-IR'));
      setDraftRlNote(parsed.note);
    } else {
      setDraftRlValue('');
      setDraftRlSource('OEL-BA 9503 مرکز سلامت کار');
      setDraftRlApprovedDate(new Date().toLocaleDateString('fa-IR'));
      setDraftRlNote('');
    }
    setRlFeedback(null);
  };

  const handleSaveAdminRl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const rlNum = Number(draftRlValue.trim());
    if (!draftRlValue.trim() || !Number.isFinite(rlNum) || rlNum <= 0) {
      setRlFeedback({
        type: 'error',
        message: 'حد توصیه‌شده (RL) باید عدد مثبت معتبر بر حسب CFU/m³ باشد.',
      });
      return;
    }
    if (!draftRlSource.trim()) {
      setRlFeedback({
        type: 'error',
        message: 'ذکر منبع معتبر (مانند OEL-BA 9503 یا مرجع استاندارد) الزامی است.',
      });
      return;
    }

    const agentMeta = TABLE_7_2_AGENTS.find((a) => a.key === draftAgentKey);
    const factorType = `${BIO_RL_FACTOR_PREFIX}${draftAgentKey}`;
    const existing = rlReferences.find((r) => r.factorType === factorType);

    setRlSaving(true);
    setRlFeedback(null);
    try {
      await upsertReferenceValueApi({
        id: existing?.id,
        category: 'other',
        factorType,
        title: `حد توصیه‌شده RL (${agentMeta?.name ?? draftAgentKey})`,
        actionLimit: rlNum,
        oel: rlNum,
        unit: 'CFU/m³',
        source: draftRlSource.trim(),
        approvedDate: draftRlApprovedDate.trim() || new Date().toLocaleDateString('fa-IR'),
        approvedBy: resolvedUser?.fullName || 'مدیر سیستم',
        status: 'admin_verified',
        notes: JSON.stringify({
          rlCfuM3: rlNum,
          agentKey: draftAgentKey,
          agentName: agentMeta?.name ?? draftAgentKey,
          note: draftRlNote.trim(),
        }),
      });
      await loadBioRlReferences();
      setRlFeedback({
        type: 'success',
        message: `مقدار RL برای «${agentMeta?.name ?? draftAgentKey}» در پایگاه داده ذخیره و تأیید شد.`,
      });
    } catch (err: unknown) {
      setRlFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در ذخیره مقدار مرجع RL',
      });
    } finally {
      setRlSaving(false);
    }
  };

  const handleDeleteAdminRl = async (entry: ReferenceValueEntry) => {
    if (!isAdmin) return;
    setRlSaving(true);
    setRlFeedback(null);
    try {
      await deleteReferenceValueApi(entry.id);
      await loadBioRlReferences();
      setRlFeedback({
        type: 'success',
        message: `مقدار RL ثبت‌شده برای «${entry.title}» حذف شد.`,
      });
    } catch (err: unknown) {
      setRlFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در حذف مقدار مرجع RL',
      });
    } finally {
      setRlSaving(false);
    }
  };

  const handleResetActiveTab = () => {
    if (activeTab === 'exposure') {
      setSelectedAgentKey('legionella');
      setCustomAgentName('');
      setSelectedHr(2);
      setMeasuredCfuM3Input('');
      setRlCfuM3Input('');
    } else if (activeTab === 'scenario') {
      setScenarioSubject('');
      setScenarioLikelihood(null);
      setScenarioSeverity(null);
    } else {
      setCsaRiskGroupR(null);
      setCsaBioaerosolG(null);
      setCsaControlC(null);
      setCsaManualWheelLevel(null);
    }
  };

  // ===========================================================================
  // TAB-SPECIFIC CITATIONS & INFO BAR METADATA
  // ===========================================================================
  const activeCitations: ReadonlyArray<ModuleCitationItem> = useMemo(() => {
    if (activeTab === 'exposure') {
      return [
        CH7_INTRO_CITATION,
        SEC_7_2_CITATION,
        SEC_7_2_2_CITATION,
        TABLE_7_1_CITATION,
        TABLE_7_2_CITATION,
        SEC_7_2_3_4_CITATION,
        TABLE_14_19_CITATION,
        INTERNAL_ALARP_CITATION,
      ];
    }
    if (activeTab === 'scenario') {
      return [
        CH7_INTRO_CITATION,
        SEC_7_3_1_CITATION,
        TABLE_7_3_CITATION,
        TABLE_7_4_CITATION,
        SEC_7_4_CITATION,
        TABLE_7_6_CITATION,
        TABLE_14_19_CITATION,
        INTERNAL_ALARP_CITATION,
      ];
    }
    return [
      CH7_INTRO_CITATION,
      SEC_7_3_2_CITATION,
      TABLE_CSA_2_3_7_CITATION,
      TABLE_14_19_CITATION,
      INTERNAL_ALARP_CITATION,
    ];
  }, [activeTab]);

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right text-xs">
      {/* MODULE HEADER */}
      <ModuleHeader
        title="ارزیابی ریسک عوامل زیان‌آور زیستی محیط کار"
        subtitle="مبتنی بر فصل هفتم کتاب (بخش‌های ۷.۱ تا ۷.۴، ص ۱۴۹ تا ۱۶۶) و جدول ۱۴-۱۹ روش COHRA (ص ۳۴۸)"
        icon={<Biohazard className="w-6 h-6" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {onOpenBookSource && (
              <button
                type="button"
                onClick={() => onOpenBookSource(7, '۲-۷')}
                className="flex items-center gap-2 px-3 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-amber-50 text-slate-800 text-xs font-bold cursor-pointer transition-colors"
              >
                <BookOpen className="w-4 h-4 text-amber-600" />
                <span>متن فصل ۷</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => handleOpenRlModal()}
              className="flex items-center gap-2 px-3 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-bold cursor-pointer transition-colors"
            >
              {isAdmin ? (
                <Settings className="w-4 h-4 text-amber-600" />
              ) : (
                <Database className="w-4 h-4 text-slate-500" />
              )}
              <span>{isAdmin ? 'مدیریت حدود توصیه‌شده RL (ادمین)' : 'جدول حدود RL ثبت‌شده'}</span>
            </button>
            <button
              type="button"
              onClick={handleResetActiveTab}
              className="flex items-center gap-1.5 px-3 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>پاک‌سازی فرم تب جاری</span>
            </button>
          </div>
        }
      />

      {/* METHOD TABS (role="tablist") */}
      <MethodTabs
        tabs={BIOLOGICAL_TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        ariaLabel="روش‌های ارزیابی ریسک عوامل زیان‌آور زیستی (فصل هفتم)"
        idPrefix="bio-tab"
      />

      {/* ===================================================================== */}
      {/* TAB 1 PANEL: EXPOSURE-BASED APPROACH                                  */}
      {/* ===================================================================== */}
      {activeTab === 'exposure' && (
        <div
          role="tabpanel"
          id="panel-bio-exposure"
          aria-labelledby="bio-tab-exposure"
          className="space-y-6"
        >
          <MethodInfoBar
            summaryLine1="اولویت نخست در جدول ۱۴-۱۹ (ص ۳۴۸): در صورت وجود نتایج اندازه‌گیری بیوآئروسل (NIOSH 0800، CFU/m³) و حد مجاز توصیه‌شده (RL)، درجه مواجهه و رتبه ریسک زیستی محاسبه می‌شود."
            summaryLine2="کتاب برای حد توصیه‌شده RL به راهنمای OEL-BA 9503 مرکز سلامت کار ارجاع داده و جدول عددی RL چاپ نکرده است؛ لذا RL به‌صورت پیش‌فرض خالی است و حد ثابتی فرض نمی‌شود."
            formula="ER = (CFU/m³) / RL  |  BR = (HR × ER)^0.5  [1..5]"
            sourceText="فصل ۷ · بخش ۷.۲ (جدول‌های ۷-۱ و ۷-۲، رابطه‌های ۷-۱ و ۷-۲) · ص ۱۵۱ تا ۱۵۵"
            sourceNote="مثال لژیونلا در ص ۱۵۵: HR=2, 3000 CFU/m³, RL=1000 → ER=3, BR=2.45 ≈ 3"
            onOpenSource={onOpenBookSource ? () => onOpenBookSource(7, '۲-۷') : undefined}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-6">
              {/* AGENT & HR SELECTION */}
              <FieldGroup
                title="۱. انتخاب عامل زیستی و تعیین درجه خطر (HR)"
                subtitle="فهرست عوامل و مقادیر HR دقیقاً از جدول ۷-۲ (ص ۱۵۳) و تعاریف گروه‌ها از جدول ۷-۱ بارگذاری شده است."
                headerExtra={
                  isHrOverridden && selectedTable72Agent ? (
                    <button
                      type="button"
                      onClick={() => setSelectedHr(selectedTable72Agent.hazardRating)}
                      className="text-[11px] font-bold text-amber-700 hover:text-amber-900 underline cursor-pointer"
                    >
                      بازگردانی به HR جدول ۷-۲ ({toFaDigits(selectedTable72Agent.hazardRating)})
                    </button>
                  ) : null
                }
              >
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-700">
                      بیماری / عامل بیماری‌زا (جدول ۷-۲)
                    </label>
                    <select
                      value={selectedAgentKey}
                      onChange={(e) => handleSelectAgent(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-2xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    >
                      {TABLE_7_2_AGENTS.map((agent) => (
                        <option key={agent.key} value={agent.key}>
                          {agent.name} (HR = {toFaDigits(agent.hazardRating)})
                        </option>
                      ))}
                      <option value="custom">سایر عوامل زیستی (ورود دستی — خارج از جدول ۷-۲)</option>
                    </select>
                  </div>

                  {selectedAgentKey === 'custom' ? (
                    <div className="space-y-1.5">
                      <label className="block font-bold text-slate-700">نام عامل زیستی (دستی)</label>
                      <input
                        type="text"
                        value={customAgentName}
                        onChange={(e) => setCustomAgentName(e.target.value)}
                        placeholder="مثلاً باکتری یا قارچ مورد پایش (مطابق PSDS)..."
                        className="w-full px-3 py-2.5 rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                  ) : (
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                      <div className="text-[11px] font-bold text-slate-500">راه انتقال در جدول ۷-۲</div>
                      <div className="text-xs font-bold text-slate-900">
                        {selectedTable72Agent?.transmissionRoute}
                      </div>
                    </div>
                  )}
                </div>

                {/* HR RADIO CARDS FROM TABLE 7-1 */}
                <div className="space-y-2 pt-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="font-bold text-slate-700">
                      درجه خطر (HR · ۱ تا ۴ بر اساس جدول ۷-۱ و پیوست PSDS)
                    </label>
                    {selectedAgentKey === 'custom' ? (
                      <Badge tone="amber">خارج از جدول ۷-۲ (ورود دستی مطابق PSDS یا جدول ۶-۱)</Badge>
                    ) : isHrOverridden ? (
                      <Badge tone="amber">بازنویسی دستی HR (مقدار جدول ۷-۲ تغییر داده شد)</Badge>
                    ) : (
                      <Badge tone="neutral">مطابق جدول ۷-۲</Badge>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {TABLE_7_1_RISK_GROUPS.map((group) => {
                      const active = selectedHr === group.grade;
                      return (
                        <button
                          key={group.grade}
                          type="button"
                          onClick={() => setSelectedHr(group.grade)}
                          className={`text-right p-3 rounded-2xl border transition-colors cursor-pointer ${
                            active
                              ? 'bg-amber-50 border-amber-400 text-slate-950'
                              : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2 mb-1">
                            <span className="font-bold text-xs">
                              گروه ریسک {toFaDigits(group.grade)} (HR = {toFaDigits(group.grade)})
                            </span>
                            {selectedTable72Agent?.hazardRating === group.grade && (
                              <span className="text-[10px] font-bold text-amber-700">
                                مقدار جدول ۷-۲
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] leading-relaxed text-slate-600">
                            {group.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </FieldGroup>

              {/* CONCENTRATION & RL INPUTS */}
              <FieldGroup
                title="۲. داده‌های نمونه‌برداری هوا و حد توصیه‌شده (RL)"
                subtitle="واحد سنجش مطابق روش NIOSH 0800 در کتاب (ص ۱۵۱ و ۱۵۵) صرفاً CFU/m³ است."
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="block font-bold text-slate-700">
                      تراکم اندازه‌گیری‌شده بیوآئروسل (CFU/m³)
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={measuredCfuM3Input}
                        onChange={(e) => setMeasuredCfuM3Input(e.target.value)}
                        placeholder="مثلاً 3000"
                        className="w-full px-3 py-2.5 pl-16 rounded-2xl border border-slate-200 bg-slate-50 font-mono tabular-nums text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        dir="ltr"
                      />
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-500">
                        CFU/m³
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label className="block font-bold text-slate-700">
                        حد مجاز توصیه‌شده RL (CFU/m³)
                      </label>
                      {activeAgentParsedRl?.rlCfuM3 != null && (
                        <button
                          type="button"
                          onClick={handleApplyRefRlToInput}
                          className="text-[11px] font-bold text-amber-700 hover:text-amber-900 underline cursor-pointer"
                        >
                          بارگذاری از جدول مرجع ({toFaDigits(activeAgentParsedRl.rlCfuM3)})
                        </button>
                      )}
                    </div>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        step="any"
                        value={rlCfuM3Input}
                        onChange={(e) => setRlCfuM3Input(e.target.value)}
                        placeholder="خالی (ورود دستی یا از جدول RL)"
                        className="w-full px-3 py-2.5 pl-16 rounded-2xl border border-slate-200 bg-slate-50 font-mono tabular-nums text-xs font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        dir="ltr"
                      />
                      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[11px] font-mono text-slate-500">
                        CFU/m³
                      </span>
                    </div>
                  </div>
                </div>

                {/* REFERENCE VALUE STATUS CARD FOR SELECTED AGENT */}
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold text-slate-800">
                      وضعیت حد توصیه‌شده (RL) در پایگاه داده مقادیر مرجع:
                    </span>
                    {activeAgentRefEntry && activeAgentRefEntry.status === 'admin_verified' ? (
                      <Badge tone="neutral">تأیید‌شده توسط مدیر</Badge>
                    ) : (
                      <Badge tone="amber">تأییدنشده / خارج از کتاب</Badge>
                    )}
                  </div>

                  {activeAgentRefEntry && activeAgentParsedRl?.rlCfuM3 != null ? (
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-[11px] text-slate-700 pt-1">
                      <div>
                        <span className="text-slate-500">مقدار RL: </span>
                        <span className="font-mono tabular-nums font-bold text-slate-900">
                          {toFaDigits(activeAgentParsedRl.rlCfuM3)} CFU/m³
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-500">منبع: </span>
                        <span className="font-bold text-slate-900">{activeAgentRefEntry.source}</span>
                      </div>
                      <div>
                        <span className="text-slate-500">تصویب: </span>
                        <span className="font-bold text-slate-900">
                          {activeAgentRefEntry.approvedBy || '—'} ({activeAgentRefEntry.approvedDate || '—'})
                        </span>
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-slate-600 leading-relaxed">
                      {RL_OUTSIDE_BOOK_LABEL}. {isAdmin ? 'از دکمه مدیریت حدود RL می‌توانید مقدار استاندارد را ثبت کنید.' : 'فقط مدیر سیستم مجاز به ثبت یا ویرایش جدول RL است.'}
                    </p>
                  )}

                  {rlLoadError && (
                    <p className="text-[11px] text-rose-700 font-bold">{rlLoadError}</p>
                  )}
                </div>
              </FieldGroup>
            </div>

            {/* RESULT CARD */}
            <div className="lg:col-span-5">
              <ResultCard
                title="نتیجه رویکرد مواجهه‌محور (فصل ۷)"
                statusBadge={
                  exposureResult.status === 'evaluated' && exposureResult.cohraLevel
                    ? {
                        label: `COHRA: ${exposureResult.cohraLevel}`,
                        tone: COHRA_TONES[exposureResult.cohraLevel],
                      }
                    : { label: 'در انتظار تکمیل ورودی‌ها', tone: 'neutral' }
                }
                citations={activeCitations}
                citationsUnverifiedNote="در فصل ۷ برای گردکردن عدد BR (۲.۴۵ ≈ ۳ در مثال ص ۱۵۵) قانون متنی نوشته نشده و برای روش مواجهه‌محور جدول اقدامات جداگانه و مقادیر عددی RL نیز در کتاب وجود ندارد."
                toFaDigits={toFaDigits}
              >
                {exposureResult.status === 'incomplete' ? (
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-800">ورودی‌های لازم برای محاسبه:</div>
                    <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-600">
                      {exposureResult.missingReasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {/* METRIC GRID */}
                    <div className="grid grid-cols-3 gap-2.5">
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-bold text-slate-500">ER (رابطه ۷-۱)</div>
                        <div className="text-lg font-mono tabular-nums font-bold text-slate-900 mt-1" dir="ltr">
                          {toFaDigits(exposureResult.er!.toFixed(2))}
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-bold text-slate-500">BR خام (۷-۲)</div>
                        <div className="text-lg font-mono tabular-nums font-bold text-slate-900 mt-1" dir="ltr">
                          {toFaDigits(exposureResult.brRaw!.toFixed(2))}
                        </div>
                      </div>

                      <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300">
                        <div className="text-[10px] font-bold text-amber-900">BR گرد رو به بالا</div>
                        <div className="text-lg font-mono tabular-nums font-bold text-slate-950 mt-1" dir="ltr">
                          {toFaDigits(exposureResult.brRoundedUp!)}
                        </div>
                      </div>
                    </div>

                    {/* UNVERIFIED NOTICES FOR BR ROUNDING & CLAMPING */}
                    <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1.5 text-[11px] text-amber-950">
                      <div className="font-bold">یادداشت‌های شفافیت علمی:</div>
                      <div>• {BR_ROUNDING_UNVERIFIED_LABEL}</div>
                      {exposureResult.wasClamped && (
                        <div className="font-bold">
                          • {BR_CLAMP_UNVERIFIED_LABEL} (مقدار خام {toFaDigits(exposureResult.brRaw!.toFixed(2))} به{' '}
                          {toFaDigits(exposureResult.brClamped!.toFixed(2))} محدود شد).
                        </div>
                      )}
                    </div>

                    {/* COHRA TABLE 14-19 MAPPING */}
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] text-slate-500">سطح ریسک در روش COHRA (جدول ۱۴-۱۹، ص ۳۴۸)</div>
                        <div className="text-sm font-bold text-slate-950 mt-0.5">
                          {exposureResult.cohraLevel} (نمره مواجهه‌محور: {toFaDigits(exposureResult.brRoundedUp!)})
                        </div>
                      </div>
                      {exposureResult.cohraLevel && (
                        <Badge tone={COHRA_TONES[exposureResult.cohraLevel]}>
                          {exposureResult.cohraLevel}
                        </Badge>
                      )}
                    </div>

                    {/* READ-ONLY ALARP STATUS */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">وضعیت ALARP</span>
                        <Badge tone="amber">{INTERNAL_ALARP_BADGE_LABEL}</Badge>
                      </div>
                      <div
                        className={`p-3 rounded-2xl border text-center font-bold ${
                          exposureResult.suggestedAlarp
                            ? ALARP_TONES[exposureResult.suggestedAlarp].boxClass
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {exposureResult.suggestedAlarp ?? 'تأییدنشده'}
                      </div>
                    </div>
                  </div>
                )}
              </ResultCard>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2 PANEL: SCENARIO-BASED APPROACH                                  */}
      {/* ===================================================================== */}
      {activeTab === 'scenario' && (
        <div
          role="tabpanel"
          id="panel-bio-scenario"
          aria-labelledby="bio-tab-scenario"
          className="space-y-6"
        >
          <MethodInfoBar
            summaryLine1="هنگامی که داده اندازه‌گیری یا حد مجاز معتبر موجود نباشد، بر اساس جدول ۱۴-۱۹ (ص ۳۴۸) از رویکرد سناریومحور استفاده می‌شود: تعیین احتمال (جدول ۷-۳)، شدت پیامد (جدول ۷-۴)، استخراج از ماتریس صفحه ۱۶۴ و تصمیم‌گیری از جدول ۷-۶."
            summaryLine2="مقادیر ماتریس ۵×۵ و متن تصمیم‌گیری‌ها بدون هیچ توصیه خارج از کتاب مستقیماً از صفحات ۱۵۷ تا ۱۶۵ بازیابی می‌شوند."
            formula="Risk Matrix (5×5) = Likelihood (۷-۳) × Severity (۷-۴) → Table ۷-۶"
            sourceText="فصل ۷ · بخش ۷.۳.۱ و ۷.۴ (جدول‌های ۷-۳، ۷-۴، ۷-۶ و ماتریس ص ۱۶۴) · ص ۱۵۷–۱۶۵"
            onOpenSource={onOpenBookSource ? () => onOpenBookSource(7, '۱-۳-۷') : undefined}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-6">
              <FieldGroup
                title="۱. توصیف سناریو و انتخاب سطوح احتمال و شدت"
                subtitle="تعاریف دقیق از جدول ۷-۳ (احتمال مواجهه) و جدول ۷-۴ (شدت پیامد) در صفحه ۱۵۷ استخراج شده‌اند."
              >
                <div className="space-y-1.5">
                  <label className="block font-bold text-slate-700">
                    شرح کوتاه سناریو / عامل زیستی مورد بررسی (اختیاری)
                  </label>
                  <input
                    type="text"
                    value={scenarioSubject}
                    onChange={(e) => setScenarioSubject(e.target.value)}
                    placeholder="مثلاً مواجهه با آئروسل تنفسی کووید-۱۹ یا نمونه‌برداری آزمایشگاهی..."
                    className="w-full px-3 py-2.5 rounded-2xl border border-slate-200 bg-slate-50 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                </div>

                {/* TABLE 7-3 LIKELIHOOD */}
                <div className="space-y-2 pt-2">
                  <label className="block font-bold text-slate-800">
                    الف) احتمال مواجهه با عامل زیستی (جدول ۷-۳)
                  </label>
                  <div className="space-y-2">
                    {TABLE_7_3_LIKELIHOOD.map((item) => {
                      const active = scenarioLikelihood === item.level;
                      return (
                        <button
                          key={item.level}
                          type="button"
                          onClick={() => setScenarioLikelihood(item.level)}
                          className={`w-full text-right p-3 rounded-2xl border transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                            active
                              ? 'bg-amber-50 border-amber-400 text-slate-950'
                              : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="space-y-0.5">
                            <div className="font-bold text-xs">{item.bookLabel}</div>
                            <div className="text-[11px] text-slate-600">{item.definition}</div>
                          </div>
                          <span className="shrink-0 px-2 py-0.5 rounded-xl bg-slate-100 text-[10px] font-bold text-slate-700">
                            ردیف ماتریس: {item.matrixRowLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* TABLE 7-4 SEVERITY */}
                <div className="space-y-2 pt-2">
                  <label className="block font-bold text-slate-800">
                    ب) شدت پیامد مواجهه با عامل زیستی (جدول ۷-۴)
                  </label>
                  <div className="space-y-2">
                    {TABLE_7_4_SEVERITY.map((item) => {
                      const active = scenarioSeverity === item.level;
                      return (
                        <button
                          key={item.level}
                          type="button"
                          onClick={() => setScenarioSeverity(item.level)}
                          className={`w-full text-right p-3 rounded-2xl border transition-colors cursor-pointer flex items-start justify-between gap-3 ${
                            active
                              ? 'bg-amber-50 border-amber-400 text-slate-950'
                              : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                          }`}
                        >
                          <div className="space-y-0.5">
                            <div className="font-bold text-xs">{item.bookLabel}</div>
                            <div className="text-[11px] text-slate-600">{item.definition}</div>
                          </div>
                          <span className="shrink-0 px-2 py-0.5 rounded-xl bg-slate-100 text-[10px] font-bold text-slate-700">
                            ستون ماتریس: {item.matrixColLabel}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </FieldGroup>

              {/* INTERACTIVE 5x5 BOOK MATRIX */}
              <FieldGroup
                title="۲. ماتریس ریسک بدون عنوان (احتمال مواجهه \ شدت پیامد · ص ۱۶۴)"
                subtitle="کلیک روی هر خانه از ماتریس، سطر احتمال و ستون شدت متناظر را انتخاب می‌کند."
              >
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[11px] text-center">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800">
                        <th className="border border-slate-200 p-2 text-right font-bold">
                          احتمال مواجهه \ شدت پیامد
                        </th>
                        {TABLE_7_4_SEVERITY.map((s) => (
                          <th key={s.level} className="border border-slate-200 p-2 font-bold">
                            {s.matrixColLabel} ({toFaDigits(s.level)})
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {[...TABLE_7_3_LIKELIHOOD].reverse().map((l) => (
                        <tr key={l.level}>
                          <th className="border border-slate-200 bg-slate-50 p-2 text-right font-bold text-slate-800">
                            {l.matrixRowLabel} ({toFaDigits(l.level)})
                          </th>
                          {TABLE_7_4_SEVERITY.map((s) => {
                            const cellLevel = SCENARIO_RISK_MATRIX[l.level][s.level];
                            const isSelected =
                              scenarioLikelihood === l.level && scenarioSeverity === s.level;
                            return (
                              <td key={s.level} className="border border-slate-200 p-0.5">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setScenarioLikelihood(l.level);
                                    setScenarioSeverity(s.level);
                                  }}
                                  className={`w-full py-2 px-1 rounded-lg font-bold cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'bg-amber-500 text-slate-950 ring-2 ring-slate-900'
                                      : cellLevel === 'بسیار بالا'
                                        ? 'bg-rose-50 text-rose-900 hover:bg-rose-100'
                                        : cellLevel === 'بالا'
                                          ? 'bg-orange-50 text-orange-900 hover:bg-orange-100'
                                          : cellLevel === 'متوسط'
                                            ? 'bg-amber-50 text-amber-900 hover:bg-amber-100'
                                            : 'bg-slate-50 text-slate-700 hover:bg-slate-100'
                                  }`}
                                >
                                  {cellLevel}
                                </button>
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </FieldGroup>
            </div>

            {/* SCENARIO RESULT CARD */}
            <div className="lg:col-span-5">
              <ResultCard
                title="نتیجه رویکرد سناریومحور و جدول ۷-۶"
                statusBadge={
                  scenarioResult.status === 'evaluated' && scenarioResult.cohraLevel
                    ? {
                        label: `COHRA: ${scenarioResult.cohraLevel}`,
                        tone: COHRA_TONES[scenarioResult.cohraLevel],
                      }
                    : { label: 'در انتظار انتخاب احتمال و شدت', tone: 'neutral' }
                }
                citations={activeCitations}
                toFaDigits={toFaDigits}
              >
                {scenarioResult.status === 'incomplete' ? (
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="font-bold text-slate-800">مراحل لازم:</div>
                    <ul className="list-disc list-inside space-y-1 text-[11px] text-slate-600">
                      {scenarioResult.missingReasons.map((reason, idx) => (
                        <li key={idx}>{reason}</li>
                      ))}
                    </ul>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-2 gap-2.5">
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                        <div className="text-[10px] font-bold text-slate-500">سطح ریسک ماتریس (ص ۱۶۴)</div>
                        <div className="text-base font-bold text-slate-950 mt-1">
                          {scenarioResult.matrixRiskLevel}
                        </div>
                      </div>
                      <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300">
                        <div className="text-[10px] font-bold text-amber-900">سطح COHRA (جدول ۱۴-۱۹)</div>
                        <div className="text-base font-bold text-slate-950 mt-1">
                          {scenarioResult.cohraLevel}
                        </div>
                      </div>
                    </div>

                    {scenarioResult.cohraLexicalAdaptationUsed && scenarioResult.lexicalAdaptationNote && (
                      <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 text-[11px] text-amber-950 leading-relaxed">
                        {scenarioResult.lexicalAdaptationNote}
                      </div>
                    )}

                    {/* VERBATIM TABLE 7-6 */}
                    {scenarioResult.decision && (
                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                        <div>
                          <div className="text-[11px] font-bold text-slate-500">
                            شرح ریسک (جدول ۷-۶، ص ۱۶۴):
                          </div>
                          <p className="text-xs text-slate-900 leading-relaxed mt-0.5">
                            {scenarioResult.decision.riskDescription}
                          </p>
                        </div>
                        <div className="pt-2 border-t border-slate-200">
                          <div className="text-[11px] font-bold text-slate-500">
                            اقدامات لازم (جدول ۷-۶، ص ۱۶۴):
                          </div>
                          <p className="text-xs font-bold text-slate-950 leading-relaxed mt-0.5">
                            {scenarioResult.decision.requiredActions}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* READ-ONLY ALARP STATUS */}
                    <div className="pt-2 border-t border-slate-100 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-slate-800">وضعیت ALARP</span>
                        <Badge tone="amber">{INTERNAL_ALARP_BADGE_LABEL}</Badge>
                      </div>
                      <div
                        className={`p-3 rounded-2xl border text-center font-bold ${
                          scenarioResult.suggestedAlarp
                            ? ALARP_TONES[scenarioResult.suggestedAlarp].boxClass
                            : 'bg-slate-50 border-slate-200 text-slate-700'
                        }`}
                      >
                        {scenarioResult.suggestedAlarp ?? 'تأییدنشده'}
                      </div>
                    </div>
                  </div>
                )}
              </ResultCard>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3 PANEL: CSA CONTROL BANDING                                      */}
      {/* ===================================================================== */}
      {activeTab === 'csa_banding' && (
        <div
          role="tabpanel"
          id="panel-bio-csa_banding"
          aria-labelledby="bio-tab-csa_banding"
          className="space-y-6"
        >
          <MethodInfoBar
            summaryLine1="روش دسته‌بندی کنترلی چرخی مؤسسه استاندارد کانادا (CSA) برای بیوآئروسل‌ها در مکان‌های عمومی (بخش ۷.۳.۲، ص ۱۶۲): تعریف سطوح ۱ تا ۴ برای سه عامل گروه ریسک (R)، نرخ تولید بیوآئروسل (G) و سطح اقدامات کنترلی (C)."
            summaryLine2="تذکر شفاف: در منبع ساخت‌یافته کتاب، جدول ترکیب سه‌عاملی نمودار چرخی شکل ۷-۳ (الف) وجود ندارد؛ بنابراین ترکیب خودکار (R, G, C) حدس زده نمی‌شود و تا زمان قرائت دستی از چرخ، وضعیت «تأییدنشده» ثبت می‌گردد."
            sourceText="فصل ۷ · بخش ۷.۳.۲ (جدول بدون عنوان ص ۱۶۲ و شکل ۷-۳) و جدول ۱۴-۱۹ (ص ۳۴۸)"
            onOpenSource={onOpenBookSource ? () => onOpenBookSource(7, '۲-۳-۷') : undefined}
          />

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-7 space-y-6">
              {/* FACTOR R, G, C SELECTORS */}
              <FieldGroup
                title="۱. تعیین سطوح عوامل جدول بخش ۷.۳.۲ (R, G, C)"
                subtitle="هر عامل دارای ۴ سطح توصیف‌شده در جدول بدون عنوان صفحه ۱۶۲ است."
              >
                {/* R */}
                <div className="space-y-2">
                  <label className="block font-bold text-slate-800">
                    الف) گروه ریسک عامل زیستی (R · سطوح ۱ تا ۴)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {TABLE_CSA_2_3_7.map((row) => (
                      <button
                        key={`r-${row.level}`}
                        type="button"
                        onClick={() => setCsaRiskGroupR(row.level)}
                        className={`text-right p-3 rounded-2xl border transition-colors cursor-pointer ${
                          csaRiskGroupR === row.level
                            ? 'bg-amber-50 border-amber-400 text-slate-950'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="font-bold text-xs mb-0.5">سطح {toFaDigits(row.level)}</div>
                        <div className="text-[11px] text-slate-600">{row.riskGroupR}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* G */}
                <div className="space-y-2 pt-2">
                  <label className="block font-bold text-slate-800">
                    ب) نرخ تولید بیوآئروسل (G · سطوح ۱ تا ۴)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {TABLE_CSA_2_3_7.map((row) => (
                      <button
                        key={`g-${row.level}`}
                        type="button"
                        onClick={() => setCsaBioaerosolG(row.level)}
                        className={`text-right p-3 rounded-2xl border transition-colors cursor-pointer ${
                          csaBioaerosolG === row.level
                            ? 'bg-amber-50 border-amber-400 text-slate-950'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="font-bold text-xs mb-0.5">سطح {toFaDigits(row.level)}</div>
                        <div className="text-[11px] text-slate-600">{row.bioaerosolRateG}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* C */}
                <div className="space-y-2 pt-2">
                  <label className="block font-bold text-slate-800">
                    ج) سطح اقدامات کنترلی (C · سطوح ۱ تا ۴)
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {TABLE_CSA_2_3_7.map((row) => (
                      <button
                        key={`c-${row.level}`}
                        type="button"
                        onClick={() => setCsaControlC(row.level)}
                        className={`text-right p-3 rounded-2xl border transition-colors cursor-pointer ${
                          csaControlC === row.level
                            ? 'bg-amber-50 border-amber-400 text-slate-950'
                            : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
                        }`}
                      >
                        <div className="font-bold text-xs mb-0.5">سطح {toFaDigits(row.level)}</div>
                        <div className="text-[11px] text-slate-600">{row.controlLevelC}</div>
                      </button>
                    ))}
                  </div>
                </div>
              </FieldGroup>

              {/* EXPLICIT WHEEL READING (NO GUESSING) */}
              <FieldGroup
                title="۲. قرائت مستقیم سطح نهایی از نمودار چرخی شکل ۷-۳ (الف)"
                subtitle="در نبود جدول ترکیبی (R, G, C) در منبع ساخت‌یافته کتاب، خروجی تنها با قرائت صریح کارشناس از چرخ کتاب تعیین می‌شود."
              >
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => setCsaManualWheelLevel(null)}
                    className={`px-3 py-2 rounded-2xl border text-xs font-bold cursor-pointer transition-colors ${
                      csaManualWheelLevel === null
                        ? 'bg-amber-500 border-amber-500 text-slate-950'
                        : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    نامشخص / بدون قرائت چرخی (تأییدنشده)
                  </button>
                  {([0, 1, 2, 3, 4] as const).map((lvl) => (
                    <button
                      key={lvl}
                      type="button"
                      onClick={() => setCsaManualWheelLevel(lvl)}
                      className={`px-4 py-2 rounded-2xl border text-xs font-bold cursor-pointer transition-colors ${
                        csaManualWheelLevel === lvl
                          ? 'bg-amber-500 border-amber-500 text-slate-950'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      سطح {toFaDigits(lvl)}
                    </button>
                  ))}
                </div>
              </FieldGroup>
            </div>

            {/* CSA RESULT CARD */}
            <div className="lg:col-span-5">
              <ResultCard
                title="نتیجه دسته‌بندی کنترلی CSA"
                statusBadge={
                  csaResult.cohraLevel
                    ? {
                        label: `COHRA: ${csaResult.cohraLevel}`,
                        tone: COHRA_TONES[csaResult.cohraLevel],
                      }
                    : { label: 'تأییدنشده', tone: 'amber' }
                }
                citations={activeCitations}
                toFaDigits={toFaDigits}
              >
                <div className="space-y-4">
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500">گروه ریسک R</div>
                      <div className="text-sm font-mono font-bold text-slate-900 mt-0.5">
                        {csaRiskGroupR !== null ? toFaDigits(csaRiskGroupR) : '—'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500">تولید G</div>
                      <div className="text-sm font-mono font-bold text-slate-900 mt-0.5">
                        {csaBioaerosolG !== null ? toFaDigits(csaBioaerosolG) : '—'}
                      </div>
                    </div>
                    <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200">
                      <div className="text-[10px] text-slate-500">کنترل C</div>
                      <div className="text-sm font-mono font-bold text-slate-900 mt-0.5">
                        {csaControlC !== null ? toFaDigits(csaControlC) : '—'}
                      </div>
                    </div>
                  </div>

                  {csaResult.unverifiedReason ? (
                    <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-300 space-y-1.5">
                      <div className="flex items-center gap-2 font-bold text-amber-950">
                        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                        <span>وضعیت: {csaResult.cohraDisplayLabel}</span>
                      </div>
                      <p className="text-[11px] text-amber-900 leading-relaxed">
                        {csaResult.unverifiedReason}
                      </p>
                    </div>
                  ) : (
                    <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                      <div>
                        <div className="text-[11px] text-slate-500">سطح COHRA (جدول ۱۴-۱۹، ص ۳۴۸)</div>
                        <div className="text-sm font-bold text-slate-950 mt-0.5">
                          {csaResult.cohraDisplayLabel} (سطح کنترلی CSA = {toFaDigits(csaResult.wheelLevel!)})
                        </div>
                      </div>
                      {csaResult.cohraLevel && (
                        <Badge tone={COHRA_TONES[csaResult.cohraLevel]}>
                          {csaResult.cohraLevel}
                        </Badge>
                      )}
                    </div>
                  )}

                  {/* READ-ONLY ALARP STATUS */}
                  <div className="pt-2 border-t border-slate-100 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-800">وضعیت ALARP</span>
                      <Badge tone="amber">{INTERNAL_ALARP_BADGE_LABEL}</Badge>
                    </div>
                    <div
                      className={`p-3 rounded-2xl border text-center font-bold ${
                        csaResult.suggestedAlarp
                          ? ALARP_TONES[csaResult.suggestedAlarp].boxClass
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      {csaResult.suggestedAlarp ?? 'تأییدنشده'}
                    </div>
                  </div>
                </div>
              </ResultCard>
            </div>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* REFERENCE VALUES (RL) MODAL — ADMIN EDIT / NON-ADMIN READ-ONLY        */}
      {/* ===================================================================== */}
      {isRlModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="جدول مقادیر مرجع RL عوامل زیستی"
        >
          <div className="bg-white rounded-2xl border border-slate-200 shadow-xl w-full max-w-3xl max-h-[88vh] overflow-y-auto p-6 space-y-5 text-xs">
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-3">
              <div>
                <h2 className="text-sm font-bold text-slate-900">
                  جدول حدود توصیه‌شده (RL) عوامل زیان‌آور زیستی — بر حسب CFU/m³
                </h2>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  کتاب راهنما مقادیر عددی RL را ارائه نکرده و به OEL-BA 9503 ارجاع داده است؛ تغییر این جدول فقط برای مدیر سیستم مجاز است.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsRlModalOpen(false)}
                className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-600 cursor-pointer"
                aria-label="بستن پنجره"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!isAdmin && (
              <div className="p-3 rounded-2xl bg-slate-100 border border-slate-200 flex items-center gap-2 text-slate-700 font-bold">
                <Lock className="w-4 h-4 text-slate-500 shrink-0" />
                <span>حالت فقط‌خواندنی: فقط مدیر سیستم امکان ثبت یا ویرایش مقادیر RL در پایگاه داده را دارد.</span>
              </div>
            )}

            {rlFeedback && (
              <div
                className={`p-3 rounded-2xl border font-bold ${
                  rlFeedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-300 text-emerald-900'
                    : 'bg-rose-50 border-rose-300 text-rose-900'
                }`}
              >
                {rlFeedback.message}
              </div>
            )}

            {isAdmin && (
              <form
                onSubmit={handleSaveAdminRl}
                className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3"
              >
                <div className="font-bold text-slate-900">ثبت یا به‌روزرسانی RL عامل زیستی (ادمین)</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">عامل زیستی</label>
                    <select
                      value={draftAgentKey}
                      onChange={(e) => handleSelectModalAgent(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold"
                    >
                      {TABLE_7_2_AGENTS.map((a) => (
                        <option key={a.key} value={a.key}>
                          {a.name}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">مقدار RL (CFU/m³) *</label>
                    <input
                      type="number"
                      min={1}
                      step="any"
                      value={draftRlValue}
                      onChange={(e) => setDraftRlValue(e.target.value)}
                      placeholder="مثلاً 1000"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white font-mono tabular-nums text-xs font-bold"
                      dir="ltr"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">منبع / استاندارد مرجع *</label>
                    <input
                      type="text"
                      value={draftRlSource}
                      onChange={(e) => setDraftRlSource(e.target.value)}
                      placeholder="مثلاً OEL-BA 9503 مرکز سلامت کار"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>

                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">تاریخ تصویب</label>
                    <input
                      type="text"
                      value={draftRlApprovedDate}
                      onChange={(e) => setDraftRlApprovedDate(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">توضیحات (اختیاری)</label>
                  <input
                    type="text"
                    value={draftRlNote}
                    onChange={(e) => setDraftRlNote(e.target.value)}
                    placeholder="توضیح مستندات داخلی یا شرایط نمونه‌برداری..."
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={rlSaving}
                    className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs cursor-pointer disabled:opacity-50"
                  >
                    {rlSaving ? 'در حال ذخیره...' : 'ثبت و تأیید RL در پایگاه داده'}
                  </button>
                </div>
              </form>
            )}

            {/* STORED RL ENTRIES TABLE */}
            <div className="space-y-2">
              <div className="font-bold text-slate-800">فهرست حدود RL ذخیره‌شده ({toFaDigits(rlReferences.length)})</div>
              {rlReferences.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-600 text-center">
                  هنوز هیچ مقدار RL تأییدشده‌ای برای عوامل زیستی در پایگاه داده ثبت نشده است.
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-[11px]">
                    <thead>
                      <tr className="bg-slate-100 text-slate-800 text-right">
                        <th className="border border-slate-200 p-2 font-bold">عامل</th>
                        <th className="border border-slate-200 p-2 font-bold">RL (CFU/m³)</th>
                        <th className="border border-slate-200 p-2 font-bold">منبع</th>
                        <th className="border border-slate-200 p-2 font-bold">تصویب‌کننده و تاریخ</th>
                        <th className="border border-slate-200 p-2 font-bold">وضعیت</th>
                        {isAdmin && <th className="border border-slate-200 p-2 font-bold">عملیات</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {rlReferences.map((entry) => {
                        const parsed = parseBioRlNotes(entry);
                        const agentKey = entry.factorType.replace(BIO_RL_FACTOR_PREFIX, '');
                        const agentMeta = TABLE_7_2_AGENTS.find((a) => a.key === agentKey);
                        return (
                          <tr key={entry.id} className="hover:bg-slate-50">
                            <td className="border border-slate-200 p-2 font-bold text-slate-900">
                              {agentMeta?.name ?? entry.title}
                            </td>
                            <td className="border border-slate-200 p-2 font-mono tabular-nums font-bold text-slate-900" dir="ltr">
                              {parsed.rlCfuM3 !== null ? toFaDigits(parsed.rlCfuM3) : '—'}
                            </td>
                            <td className="border border-slate-200 p-2 text-slate-700">{entry.source}</td>
                            <td className="border border-slate-200 p-2 text-slate-700">
                              {entry.approvedBy || '—'} · {entry.approvedDate || '—'}
                            </td>
                            <td className="border border-slate-200 p-2">
                              <Badge tone={entry.status === 'admin_verified' ? 'neutral' : 'amber'}>
                                {entry.status === 'admin_verified' ? 'تأییدشده' : 'تأییدنشده'}
                              </Badge>
                            </td>
                            {isAdmin && (
                              <td className="border border-slate-200 p-2">
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => handleSelectModalAgent(agentKey)}
                                    className="px-2 py-1 rounded-lg border border-slate-200 hover:bg-amber-50 text-slate-800 font-bold cursor-pointer"
                                  >
                                    ویرایش
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleDeleteAdminRl(entry)}
                                    disabled={rlSaving}
                                    className="p-1 rounded-lg border border-rose-200 hover:bg-rose-50 text-rose-700 cursor-pointer"
                                    title="حذف"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
