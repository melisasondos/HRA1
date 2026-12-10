import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Download,
  Lock,
  Plus,
  RotateCcw,
  Settings,
  ShieldAlert,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import type { AlarpStatus, AssessmentRecord, AuthUser, ReferenceValueEntry } from '../types';
import { getStoredSession } from '../services/authService';
import {
  fetchReferenceValues,
  upsertReferenceValueApi,
} from '../services/referenceValuesService';
import {
  APP_INTERNAL_ALARP_BADGE,
  APP_INTERNAL_MAX_RS_BADGE,
  BOOK_PAGE_PARTIAL_NOTE,
  HSE_COMBINE_INFERRED_BADGE,
  HSE_DIMENSIONS,
  HSE_ITEMS,
  HSE_LIKERT_OPTIONS,
  HSE_MIN_RESPONDENTS_INTERNAL_BADGE,
  HSE_PERCENTILE_INFERRED_BADGE,
  MATRIX_5X5_FACTORS,
  MATRIX_LIKELIHOOD_LEVELS,
  MATRIX_SEVERITY_LEVELS,
  SEC_10_2_1_CITATION,
  SEC_10_2_4_CITATION,
  STAGE2_PSYCHOSOCIAL_PLACEHOLDERS,
  TABLE_10_14_CITATION,
  TABLE_10_15_CITATION,
  TABLE_10_16_CITATION,
  TABLE_10_17_CITATION,
  TABLE_10_18_CITATION,
  TABLE_10_19_CITATION,
  TABLE_10_2_CITATION,
  TABLE_10_3_CITATION,
  TABLE_10_4_CITATION,
  TABLE_10_5_CITATION,
  TABLE_14_20_CITATION,
  UNVERIFIED_BOUNDARY_BADGE,
  evaluateHseGroup,
  evaluateMatrix5x5Assessment,
  generateHseCsvTemplate,
  parseHseRespondentsCsv,
  type HseCombinationMethod,
  type HseLikertRawValue,
  type HseRespondentInput,
  type MatrixFactorEvaluationInput,
  type MatrixFactorKey,
  type MatrixRiskColor,
  type MatrixScore1To5,
  type PsychosocialCohraLevel,
  type Stage2TabId,
} from '../services/psychosocialRiskCalculators';
import {
  Badge,
  FieldGroup,
  MethodInfoBar,
  MethodTabs,
  ModuleHeader,
  ResultCard,
  type MethodTabItem,
  type ModuleBadgeTone,
} from './module';

interface PsychosocialHubProps {
  onSaveRecord?: (record: Omit<AssessmentRecord, 'id' | 'createdAt'>) => void;
  onOpenAICopilot: (prefill: any) => void;
  onOpenBookSource?: (chapter: number, section: string) => void;
  currentUser?: AuthUser | null;
}

type PsychosocialTabId = 'matrix_5x5' | 'hse_group' | Stage2TabId;

const HSE_SETTINGS_FACTOR_TYPE = 'psychosocial_hse_settings';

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

const COHRA_TONES: Record<PsychosocialCohraLevel, ModuleBadgeTone> = {
  ناچیز: 'neutral',
  پایین: 'neutral',
  متوسط: 'amber',
  بالا: 'amberStrong',
  'خیلی بالا': 'amberStrong',
};

const BOOK_COLOR_BADGE_CLASSES: Record<MatrixRiskColor, string> = {
  سبز: 'bg-emerald-50 border-emerald-300 text-emerald-900',
  آبی: 'bg-sky-50 border-sky-300 text-sky-900',
  نارنجی: 'bg-orange-50 border-orange-300 text-orange-950',
  قرمز: 'bg-rose-50 border-rose-300 text-rose-950',
};

const PSYCHOSOCIAL_TABS: ReadonlyArray<MethodTabItem<PsychosocialTabId>> = [
  {
    id: 'matrix_5x5',
    name: '۱. ماتریس نیمه‌کمی ۵×۵ و COHRA',
    chip: 'فصل ۱۰ · بخش ۱۰.۲.۴ · ص ۲۳۴',
    panelId: 'panel-psy-matrix_5x5',
  },
  {
    id: 'hse_group',
    name: '۲. ابزار HSE (گروهی)',
    chip: 'فصل ۱۰ · بخش ۱۰.۲.۱ · ص ۲۲۰',
    panelId: 'panel-psy-hse_group',
  },
  ...STAGE2_PSYCHOSOCIAL_PLACEHOLDERS.map((p) => ({
    id: p.id as PsychosocialTabId,
    name: p.tabName,
    chip: p.chip,
    panelId: `panel-psy-${p.id}`,
  })),
];

function createInitialMatrixInputs(): Record<MatrixFactorKey, MatrixFactorEvaluationInput> {
  const initial = {} as Record<MatrixFactorKey, MatrixFactorEvaluationInput>;
  for (const factor of MATRIX_5X5_FACTORS) {
    initial[factor.key] = {
      factorKey: factor.key,
      presentHazardQuestionNumbers: [],
      missingControlQuestionNumbers: [],
      severity: null,
      likelihood: null,
      notes: '',
    };
  }
  return initial;
}

function createEmptyRespondent(index: number): HseRespondentInput {
  return {
    id: `resp-${Date.now().toString(36)}-${index}`,
    label: `پاسخ‌دهنده ${toFaDigits(index)}`,
    answers: {},
  };
}

export const PsychosocialHub: React.FC<PsychosocialHubProps> = ({
  onOpenAICopilot,
  onOpenBookSource,
  currentUser,
}) => {
  const resolvedUser = currentUser ?? getStoredSession();
  const isAdmin = Boolean(resolvedUser?.isAdmin);

  const [activeTab, setActiveTab] = useState<PsychosocialTabId>('matrix_5x5');

  // ===========================================================================
  // TAB 1 STATE: 5x5 SEMI-QUANTITATIVE MATRIX (8 FACTORS)
  // ===========================================================================
  const [activeMatrixFactorKey, setActiveMatrixFactorKey] = useState<MatrixFactorKey>('demands');
  const [matrixInputs, setMatrixInputs] = useState<Record<MatrixFactorKey, MatrixFactorEvaluationInput>>(
    () => createInitialMatrixInputs()
  );

  // ===========================================================================
  // TAB 2 STATE: HSE GROUP TOOL (SEC 10.2.1)
  // ===========================================================================
  const [totalTargetEmployeesInput, setTotalTargetEmployeesInput] = useState<string>('25');
  const [respondents, setRespondents] = useState<HseRespondentInput[]>(() => [
    createEmptyRespondent(1),
  ]);
  const [activeRespondentIndex, setActiveRespondentIndex] = useState<number>(0);
  const [csvImportText, setCsvImportText] = useState<string>('');
  const [csvImportMode, setCsvImportMode] = useState<'replace' | 'append'>('replace');
  const [csvFeedback, setCsvFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(
    null
  );
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  // Admin-configurable HSE settings (backed by /api/reference-values category='other')
  const [hseCombinationMethod, setHseCombinationMethod] =
    useState<HseCombinationMethod>('mean_of_dimensions');
  const [hseMinRespondents, setHseMinRespondents] = useState<number>(10);
  const [hseSettingsRefEntry, setHseSettingsRefEntry] = useState<ReferenceValueEntry | null>(null);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState<boolean>(false);
  const [draftCombination, setDraftCombination] =
    useState<HseCombinationMethod>('mean_of_dimensions');
  const [draftMinRespondents, setDraftMinRespondents] = useState<string>('10');
  const [draftApprovedDate, setDraftApprovedDate] = useState<string>(() =>
    new Date().toLocaleDateString('fa-IR')
  );
  const [adminSaving, setAdminSaving] = useState<boolean>(false);
  const [adminFeedback, setAdminFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    let active = true;
    fetchReferenceValues('other')
      .then((entries) => {
        if (!active) return;
        const found = entries.find((e) => e.factorType === HSE_SETTINGS_FACTOR_TYPE);
        if (!found) return;
        setHseSettingsRefEntry(found);
        try {
          const parsed = found.notes ? JSON.parse(found.notes) : null;
          if (parsed && typeof parsed === 'object') {
            if (
              parsed.combinationMode === 'mean_of_items' ||
              parsed.combinationMode === 'mean_of_dimensions'
            ) {
              setHseCombinationMethod(parsed.combinationMode);
            }
            if (
              typeof parsed.minRespondents === 'number' &&
              Number.isInteger(parsed.minRespondents) &&
              parsed.minRespondents >= 2
            ) {
              setHseMinRespondents(parsed.minRespondents);
            }
          } else if (found.actionLimit && found.actionLimit >= 2) {
            setHseMinRespondents(Math.round(found.actionLimit));
          }
        } catch {
          if (found.actionLimit && found.actionLimit >= 2) {
            setHseMinRespondents(Math.round(found.actionLimit));
          }
        }
      })
      .catch(() => {
        // Keep safe default settings if backend reference table has no custom entry or user is signed out
      });
    return () => {
      active = false;
    };
  }, []);

  // ===========================================================================
  // DERIVED EVALUATIONS
  // ===========================================================================
  const matrixAssessment = useMemo(() => {
    return evaluateMatrix5x5Assessment(
      MATRIX_5X5_FACTORS.map((f) => matrixInputs[f.key])
    );
  }, [matrixInputs]);

  const activeFactorSpec = useMemo(
    () => MATRIX_5X5_FACTORS.find((f) => f.key === activeMatrixFactorKey) ?? MATRIX_5X5_FACTORS[0],
    [activeMatrixFactorKey]
  );

  const activeFactorInput = matrixInputs[activeFactorSpec.key];
  const activeFactorResult = useMemo(
    () =>
      matrixAssessment.factors.find((f) => f.factorKey === activeFactorSpec.key) ??
      matrixAssessment.factors[0],
    [matrixAssessment, activeFactorSpec.key]
  );

  const totalTargetEmployees = useMemo(() => {
    const num = Number(totalTargetEmployeesInput.trim());
    return Number.isFinite(num) && num > 0 ? Math.floor(num) : null;
  }, [totalTargetEmployeesInput]);

  const hseResult = useMemo(() => {
    return evaluateHseGroup({
      respondents,
      totalTargetEmployees,
      combinationMethod: hseCombinationMethod,
      minRespondents: hseMinRespondents,
    });
  }, [respondents, totalTargetEmployees, hseCombinationMethod, hseMinRespondents]);

  const safeActiveRespIdx = Math.min(activeRespondentIndex, Math.max(0, respondents.length - 1));
  const activeRespondentInput = respondents[safeActiveRespIdx];
  const activeRespondentEval = hseResult.respondents[safeActiveRespIdx];

  const activeStage2Placeholder = useMemo(
    () => STAGE2_PSYCHOSOCIAL_PLACEHOLDERS.find((p) => p.id === activeTab) ?? null,
    [activeTab]
  );

  // ===========================================================================
  // TAB 1 HANDLERS
  // ===========================================================================
  const toggleMatrixHazardQuestion = (factorKey: MatrixFactorKey, qNo: number) => {
    setMatrixInputs((prev) => {
      const current = prev[factorKey];
      const exists = current.presentHazardQuestionNumbers.includes(qNo);
      return {
        ...prev,
        [factorKey]: {
          ...current,
          presentHazardQuestionNumbers: exists
            ? current.presentHazardQuestionNumbers.filter((n) => n !== qNo)
            : [...current.presentHazardQuestionNumbers, qNo],
        },
      };
    });
  };

  const toggleMatrixControlQuestion = (factorKey: MatrixFactorKey, qNo: number) => {
    setMatrixInputs((prev) => {
      const current = prev[factorKey];
      const exists = current.missingControlQuestionNumbers.includes(qNo);
      return {
        ...prev,
        [factorKey]: {
          ...current,
          missingControlQuestionNumbers: exists
            ? current.missingControlQuestionNumbers.filter((n) => n !== qNo)
            : [...current.missingControlQuestionNumbers, qNo],
        },
      };
    });
  };

  const setFactorSeverity = (factorKey: MatrixFactorKey, severity: MatrixScore1To5 | null) => {
    setMatrixInputs((prev) => ({
      ...prev,
      [factorKey]: { ...prev[factorKey], severity },
    }));
  };

  const setFactorLikelihood = (factorKey: MatrixFactorKey, likelihood: MatrixScore1To5 | null) => {
    setMatrixInputs((prev) => ({
      ...prev,
      [factorKey]: { ...prev[factorKey], likelihood },
    }));
  };

  const setFactorNotes = (factorKey: MatrixFactorKey, notes: string) => {
    setMatrixInputs((prev) => ({
      ...prev,
      [factorKey]: { ...prev[factorKey], notes },
    }));
  };

  const resetMatrixInputs = () => {
    setMatrixInputs(createInitialMatrixInputs());
  };

  // ===========================================================================
  // TAB 2 HANDLERS
  // ===========================================================================
  const handleAddRespondent = () => {
    setRespondents((prev) => {
      const next = [...prev, createEmptyRespondent(prev.length + 1)];
      setActiveRespondentIndex(next.length - 1);
      return next;
    });
  };

  const handleRemoveRespondent = (idx: number) => {
    if (respondents.length <= 1) {
      setRespondents([createEmptyRespondent(1)]);
      setActiveRespondentIndex(0);
      return;
    }
    setRespondents((prev) => prev.filter((_, i) => i !== idx));
    setActiveRespondentIndex((prevIdx) => Math.max(0, Math.min(prevIdx, respondents.length - 2)));
  };

  const updateRespondentLabel = (idx: number, label: string) => {
    setRespondents((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, label } : r))
    );
  };

  const updateRespondentAnswer = (
    idx: number,
    itemNumber: number,
    value: HseLikertRawValue | null
  ) => {
    setRespondents((prev) =>
      prev.map((r, i) => {
        if (i !== idx) return r;
        const nextAnswers = { ...r.answers };
        if (value === null) {
          delete nextAnswers[itemNumber];
        } else {
          nextAnswers[itemNumber] = value;
        }
        return { ...r, answers: nextAnswers };
      })
    );
  };

  const handleDownloadCsvTemplate = () => {
    const csv = generateHseCsvTemplate();
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', 'hse_psychosocial_template.csv');
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleImportCsvString = (rawCsv: string) => {
    const parsed = parseHseRespondentsCsv(rawCsv);
    if (parsed.errors.length > 0 && parsed.respondents.length === 0) {
      setCsvFeedback({ type: 'error', message: parsed.errors[0] });
      return;
    }
    if (parsed.respondents.length === 0) {
      setCsvFeedback({ type: 'error', message: 'هیچ پاسخ‌دهنده‌ای در فایل یافت نشد.' });
      return;
    }
    setRespondents((prev) => {
      const next =
        csvImportMode === 'replace' ? parsed.respondents : [...prev, ...parsed.respondents];
      setActiveRespondentIndex(0);
      return next;
    });
    const warningSuffix =
      parsed.errors.length > 0 ? ` (${toFaDigits(parsed.errors.length)} خطای سطر رد شد: ${parsed.errors[0]})` : '';
    setCsvFeedback({
      type: parsed.errors.length > 0 ? 'error' : 'success',
      message: `${toFaDigits(parsed.respondents.length)} پاسخ‌دهنده از CSV بارگذاری شد.${warningSuffix}`,
    });
  };

  const handleCsvFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      setCsvImportText(text);
      handleImportCsvString(text);
    };
    reader.readAsText(file, 'utf-8');
    e.target.value = '';
  };

  const handleOpenAdminModal = () => {
    setDraftCombination(hseCombinationMethod);
    setDraftMinRespondents(String(hseMinRespondents));
    setDraftApprovedDate(new Date().toLocaleDateString('fa-IR'));
    setAdminFeedback(null);
    setIsAdminModalOpen(true);
  };

  const handleSaveAdminSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const minNum = Number(draftMinRespondents.trim());
    if (!Number.isInteger(minNum) || minNum < 2) {
      setAdminFeedback({
        type: 'error',
        message: 'حداقل تعداد پاسخ‌دهنده باید عدد صحیح بزرگ‌تر یا مساوی ۲ باشد.',
      });
      return;
    }
    setAdminSaving(true);
    setAdminFeedback(null);
    try {
      const saved = await upsertReferenceValueApi({
        id: hseSettingsRefEntry?.id,
        category: 'other',
        factorType: HSE_SETTINGS_FACTOR_TYPE,
        title: 'تنظیمات مدیر ابزار HSE روانی-اجتماعی (قاعده‌ی داخلی)',
        actionLimit: minNum,
        oel: minNum,
        unit: 'نفر / تنظیم داخلی',
        source: 'تنظیمات مدیریتی سامانه (خارج از کتاب)',
        approvedDate: draftApprovedDate.trim() || new Date().toLocaleDateString('fa-IR'),
        approvedBy: resolvedUser?.fullName || 'مدیر سیستم',
        status: 'admin_verified',
        notes: JSON.stringify({
          combinationMode: draftCombination,
          minRespondents: minNum,
        }),
      });
      setHseSettingsRefEntry(saved);
      setHseCombinationMethod(draftCombination);
      setHseMinRespondents(minNum);
      setAdminFeedback({
        type: 'success',
        message: 'تنظیمات مدیر با موفقیت در پایگاه داده ذخیره شد.',
      });
    } catch (err: unknown) {
      setAdminFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در ذخیره تنظیمات مدیر',
      });
    } finally {
      setAdminSaving(false);
    }
  };

  // ===========================================================================
  // HEADER & INFO BAR CONFIG PER ACTIVE TAB
  // ===========================================================================
  const headerSubtitle = useMemo(() => {
    if (activeTab === 'matrix_5x5') {
      return 'ماتریس نیمه‌کمی ۵×۵ هشت‌عاملی (فصل ۱۰، بخش ۱۰.۲.۴، ص ۲۳۴) و تبدیل به سطح ریسک COHRA (جدول ۱۴-۲۰، ص ۳۴۹)';
    }
    if (activeTab === 'hse_group') {
      return 'پرسشنامه ۳۵ گویه‌ای استرس شغلی اداره ایمنی و بهداشت انگلستان HSE — تحلیل گروهی (فصل ۱۰، بخش ۱۰.۲.۱، ص ۲۲۰)';
    }
    return activeStage2Placeholder
      ? `${activeStage2Placeholder.title} — ${activeStage2Placeholder.section} (در برنامه مرحله‌ی ۲ پیاده‌سازی می‌شود)`
      : 'ارزیابی عوامل روانی-اجتماعی محیط کار بر اساس فصل دهم کتاب مرجع';
  }, [activeTab, activeStage2Placeholder]);

  const activeInfoBar = useMemo(() => {
    if (activeTab === 'matrix_5x5') {
      return {
        summaryLine1:
          'هر هشت عامل (تقاضا، کنترل، نقش، ارتباطات، حمایت مسئولان، حمایت همکاران، تغییرات و عوامل خارجی) به‌صورت جداگانه طبق جدول ۱۰-۱۶ بررسی می‌شوند.',
        summaryLine2:
          'تعداد علامت‌های ضربدر (×) در جدول‌های ۱۰-۱۴ و ۱۰-۱۵ صرفاً راهنمای ارزیاب است؛ نمره‌های شدت (S) و احتمال (L) مستقیماً توسط ارزیاب انتخاب می‌شوند.',
        formula: 'RS = S × L (1..25)  |  Table 10-19 (p.248) & Table 14-20 COHRA (p.349)',
        sourceText: 'منبع: کتاب مرجع، فصل ۱۰، بخش ۱۰.۲.۴ (ص ۲۳۴) و جدول ۱۴-۲۰ (ص ۳۴۹)',
        sourceNote: 'جداول ۱۰-۱۴ تا ۱۰-۱۹ (ص ۲۴۱ و ۲۴۸ تأییدشده)',
        section: '۱۰.۲.۴',
      };
    }
    if (activeTab === 'hse_group') {
      return {
        summaryLine1:
          '۳۵ گویه در ۷ بُعد (جدول ۱۰-۲ و ۱۰-۴). گویه‌های تقاضا و ارتباطات وارونه‌سازی می‌شوند (همواره=۱ تا هرگز=۵)؛ نمره پایین‌تر بیانگر استرس بیشتر است.',
        summaryLine2:
          'محاسبه برش‌های صدکی (PERCENTILE.INC) و صدور سطح ریسک جدول ۱۰-۵ فقط برای گروه‌های با حداقل پاسخ‌دهنده‌ی معتبر مجاز است (بدون نمره واحد).',
        formula: 'Cutoffs = PERCENTILE.INC(Scores, {0.20, 0.50, 0.80})  |  Min items per dim: Table 10-4',
        sourceText: 'منبع: کتاب مرجع، فصل ۱۰، بخش ۱۰.۲.۱ (ص ۲۲۰، ۲۲۲ و ۲۲۳)',
        sourceNote: HSE_COMBINE_INFERRED_BADGE,
        section: '۱۰.۲.۱',
      };
    }
    return {
      summaryLine1: activeStage2Placeholder?.description || '',
      summaryLine2: `مرجع در کتاب: فصل ۱۰، ${activeStage2Placeholder?.section || ''} — ${activeStage2Placeholder?.tablesRef || ''}. این تب در مرحله‌ی ۲ پیاده‌سازی می‌شود.`,
      formula: undefined,
      sourceText: `منبع: کتاب مرجع، فصل ۱۰، ${activeStage2Placeholder?.section || ''}`,
      sourceNote: 'وضعیت: به‌زودی (مرحله‌ی ۲)',
      section: activeStage2Placeholder?.section || '۱۰',
    };
  }, [activeTab, activeStage2Placeholder]);

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right">
      {/* Header */}
      <ModuleHeader
        title="ارزیابی ریسک عوامل روانی-اجتماعی محیط کار (PSHW)"
        subtitle={headerSubtitle}
        icon={<BrainCircuit className="w-6 h-6" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {activeTab === 'hse_group' && (
              <button
                type="button"
                onClick={handleOpenAdminModal}
                disabled={!isAdmin}
                title={
                  isAdmin
                    ? 'تغییر روش ترکیب امتیاز کل و حداقل پاسخ‌دهنده (تنظیمات مدیر)'
                    : 'تنظیمات ترکیب امتیاز و حداقل پاسخ‌دهنده فقط توسط مدیر سیستم قابل تغییر است'
                }
                className={`inline-flex items-center gap-2 px-3 py-2 rounded-2xl border text-xs font-bold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                  isAdmin
                    ? 'bg-white border-amber-300 text-amber-900 hover:bg-amber-50 cursor-pointer'
                    : 'bg-slate-100 border-slate-200 text-slate-500 cursor-not-allowed'
                }`}
              >
                {isAdmin ? <Settings className="w-4 h-4 text-amber-600" /> : <Lock className="w-4 h-4" />}
                <span>تنظیمات مدیر (HSE)</span>
              </button>
            )}
            {activeTab === 'matrix_5x5' && (
              <button
                type="button"
                onClick={resetMatrixInputs}
                className="inline-flex items-center gap-2 px-3 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-amber-50 text-slate-700 text-xs font-bold cursor-pointer transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
                <span>پاک‌کردن ماتریس</span>
              </button>
            )}
          </div>
        }
      />

      {/* Method Tabs */}
      <MethodTabs
        tabs={PSYCHOSOCIAL_TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        ariaLabel="روش‌های ارزیابی ریسک روانی-اجتماعی فصل ۱۰"
        idPrefix="tab-psy"
      />

      {/* Info Bar */}
      <MethodInfoBar
        summaryLine1={activeInfoBar.summaryLine1}
        summaryLine2={activeInfoBar.summaryLine2}
        formula={activeInfoBar.formula}
        sourceText={activeInfoBar.sourceText}
        sourceNote={activeInfoBar.sourceNote}
        onOpenSource={
          onOpenBookSource ? () => onOpenBookSource(10, activeInfoBar.section) : undefined
        }
      />

      {/* ===================================================================== */}
      {/* TAB 1: SEMI-QUANTITATIVE 5x5 MATRIX + TABLE 14-20 COHRA               */}
      {/* ===================================================================== */}
      {activeTab === 'matrix_5x5' && (
        <div
          id="panel-psy-matrix_5x5"
          role="tabpanel"
          aria-labelledby="tab-psy-matrix_5x5"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          <div className="lg:col-span-8 space-y-6">
            {/* 8-Factor Selector Ribbon (Table 10-16) */}
            <FieldGroup
              title="انتخاب عامل از عوامل هشت‌گانه (جدول ۱۰-۱۶، ص ۲۴۱)"
              subtitle="هر یک از ۸ عامل به‌صورت مستقل ارزیابی می‌شوند؛ وضعیت هیچ عاملی با جابه‌جایی پاک نمی‌شود."
              headerExtra={
                <Badge tone={matrixAssessment.evaluatedCount > 0 ? 'amber' : 'neutral'}>
                  {toFaDigits(matrixAssessment.evaluatedCount)} از {toFaDigits(matrixAssessment.totalFactors)} عامل تکمیل‌شده
                </Badge>
              }
            >
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {MATRIX_5X5_FACTORS.map((f) => {
                  const res = matrixAssessment.factors.find((x) => x.factorKey === f.key);
                  const isFocused = activeMatrixFactorKey === f.key;
                  const isDone = Boolean(res?.isComplete);
                  return (
                    <button
                      key={f.key}
                      type="button"
                      onClick={() => setActiveMatrixFactorKey(f.key)}
                      className={`p-3 rounded-2xl border text-right transition-colors cursor-pointer space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        isFocused
                          ? 'bg-amber-500 border-amber-500 text-slate-950 shadow-sm'
                          : isDone
                            ? 'bg-amber-50/70 border-amber-300 text-slate-900 hover:bg-amber-100/70'
                            : 'bg-white border-slate-200 text-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 text-[11px] font-bold">
                        <span>{toFaDigits(f.order)}. {f.shortName}</span>
                        <span
                          className={`px-1.5 py-0.5 rounded-xl text-[10px] font-mono ${
                            isFocused
                              ? 'bg-white/70 text-slate-950'
                              : isDone
                                ? 'bg-amber-200/80 text-slate-950'
                                : 'bg-slate-100 text-slate-500'
                          }`}
                        >
                          {isDone && res?.riskScore ? `RS=${toFaDigits(res.riskScore)}` : 'انتخاب'}
                        </span>
                      </div>
                      <div className={`text-[10px] truncate ${isFocused ? 'text-slate-900' : 'text-slate-500'}`}>
                        {isDone && res?.cohraLevel
                          ? `COHRA: ${res.cohraLevel}`
                          : `${toFaDigits(f.hazardQuestions.length)} پرسش خطر / ${toFaDigits(f.controlQuestions.length)} کنترل`}
                      </div>
                    </button>
                  );
                })}
              </div>
            </FieldGroup>

            {/* Focused Factor Worksheet */}
            <FieldGroup
              title={`${activeFactorSpec.title} — کاربرگ جدول ۱۰-۱۶`}
              subtitle={activeFactorSpec.table10_13Potentials}
              headerExtra={
                <Badge tone="neutral">
                  ضربدرهای راهنما: {toFaDigits(activeFactorResult.presentHazardCount)} خطر /{' '}
                  {toFaDigits(activeFactorResult.missingControlCount)} کنترل انجام‌نشده
                </Badge>
              }
            >
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1">
                <p>
                  <span className="font-bold text-slate-900">شرح عامل در جدول ۱۰-۱۶: </span>
                  {activeFactorSpec.table10_16Summary}
                </p>
                <p>
                  <span className="font-bold text-slate-900">اقدامات کنترلی مرجع: </span>
                  {activeFactorSpec.table10_16ControlsSummary}
                </p>
              </div>

              {/* Advisory checklists: Table 10-14 (hazards) & Table 10-15 (missing controls) */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Table 10-14 */}
                <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-white">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <h4 className="font-bold text-slate-900 text-xs">
                      وضعیت وجود عامل خطر (×) — جدول ۱۰-۱۴
                    </h4>
                    <Badge tone="neutral">
                      {toFaDigits(activeFactorResult.presentHazardCount)} / {toFaDigits(activeFactorSpec.hazardQuestions.length)}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    در صورت وجود هر مورد، تیک (×) بزنید. تعداد ضربدرها صرفاً راهنماست و S و L را تعیین نمی‌کند.
                  </p>
                  <div className="space-y-2 max-h-72 overflow-y-auto pl-1">
                    {activeFactorSpec.hazardQuestions.map((q) => {
                      const checked = activeFactorInput.presentHazardQuestionNumbers.includes(q.number);
                      return (
                        <label
                          key={q.number}
                          className={`flex items-start gap-2.5 p-2 rounded-xl border text-[11px] cursor-pointer transition-colors ${
                            checked
                              ? 'bg-amber-50 border-amber-300 text-slate-950'
                              : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMatrixHazardQuestion(activeFactorSpec.key, q.number)}
                            className="mt-0.5 accent-amber-600 cursor-pointer"
                          />
                          <span className="leading-relaxed">
                            <span className="font-bold text-slate-900">[{toFaDigits(q.number)}] </span>
                            {q.text}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>

                {/* Table 10-15 */}
                <div className="rounded-2xl border border-slate-200 p-4 space-y-3 bg-white">
                  <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-2">
                    <h4 className="font-bold text-slate-900 text-xs">
                      کنترل‌های انجام‌نشده (×) — جدول ۱۰-۱۵
                    </h4>
                    <Badge tone="neutral">
                      {toFaDigits(activeFactorResult.missingControlCount)} / {toFaDigits(activeFactorSpec.controlQuestions.length)}
                    </Badge>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    برای اقدامات کنترلیِ اجرا‌نشده یا ناقص علامت (×) بزنید (صرفاً راهنمای تعیین S و L).
                  </p>
                  <div className="space-y-2 max-h-72 overflow-y-auto pl-1">
                    {activeFactorSpec.controlQuestions.map((q) => {
                      const checked = activeFactorInput.missingControlQuestionNumbers.includes(q.number);
                      return (
                        <label
                          key={q.number}
                          className={`flex items-start gap-2.5 p-2 rounded-xl border text-[11px] cursor-pointer transition-colors ${
                            checked
                              ? 'bg-amber-50 border-amber-300 text-slate-950'
                              : 'bg-slate-50/70 border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleMatrixControlQuestion(activeFactorSpec.key, q.number)}
                            className="mt-0.5 accent-amber-600 cursor-pointer"
                          />
                          <span className="leading-relaxed">
                            <span className="font-bold text-slate-900">[{toFaDigits(q.number)}] </span>
                            {q.text}
                          </span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Assessor S (Table 10-17) & L (Table 10-18) selection */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
                {/* S Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-xs">
                      انتخاب نمره شدت خطر (S) — جدول ۱۰-۱۷
                    </span>
                    {activeFactorInput.severity !== null && (
                      <button
                        type="button"
                        onClick={() => setFactorSeverity(activeFactorSpec.key, null)}
                        className="text-[11px] text-slate-500 hover:text-slate-900 underline cursor-pointer"
                      >
                        لغو انتخاب
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {MATRIX_SEVERITY_LEVELS.map((lvl) => {
                      const selected = activeFactorInput.severity === lvl.score;
                      return (
                        <button
                          key={lvl.score}
                          type="button"
                          onClick={() => setFactorSeverity(activeFactorSpec.key, lvl.score)}
                          className={`w-full text-right p-3 rounded-2xl border transition-colors cursor-pointer space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                            selected
                              ? 'bg-amber-500 border-amber-500 text-slate-950 shadow-sm'
                              : 'bg-white border-slate-200 text-slate-800 hover:bg-amber-50'
                          }`}
                        >
                          <div className="font-bold text-xs">{lvl.label}</div>
                          <p className={`text-[11px] leading-relaxed ${selected ? 'text-slate-900' : 'text-slate-600'}`}>
                            {lvl.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* L Selector */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-900 text-xs">
                      انتخاب نمره احتمال وقوع (L) — جدول ۱۰-۱۸
                    </span>
                    {activeFactorInput.likelihood !== null && (
                      <button
                        type="button"
                        onClick={() => setFactorLikelihood(activeFactorSpec.key, null)}
                        className="text-[11px] text-slate-500 hover:text-slate-900 underline cursor-pointer"
                      >
                        لغو انتخاب
                      </button>
                    )}
                  </div>
                  <div className="space-y-2">
                    {MATRIX_LIKELIHOOD_LEVELS.map((lvl) => {
                      const selected = activeFactorInput.likelihood === lvl.score;
                      return (
                        <button
                          key={lvl.score}
                          type="button"
                          onClick={() => setFactorLikelihood(activeFactorSpec.key, lvl.score)}
                          className={`w-full text-right p-3 rounded-2xl border transition-colors cursor-pointer space-y-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                            selected
                              ? 'bg-amber-500 border-amber-500 text-slate-950 shadow-sm'
                              : 'bg-white border-slate-200 text-slate-800 hover:bg-amber-50'
                          }`}
                        >
                          <div className="font-bold text-xs">{lvl.label}</div>
                          <p className={`text-[11px] leading-relaxed ${selected ? 'text-slate-900' : 'text-slate-600'}`}>
                            {lvl.description}
                          </p>
                        </button>
                      );
                    })}
                  </div>

                  {/* Visual 5x5 Matrix (Fig 10-1) */}
                  <div className="pt-2">
                    <div className="text-[11px] font-bold text-slate-800 mb-1.5">
                      ماتریس ۵×۵ محاسبه نمره ریسک (شکل ۱۰-۱)
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-center border-collapse text-[11px] font-mono">
                        <thead>
                          <tr className="bg-slate-100 text-slate-700">
                            <th className="p-1.5 border border-slate-200">L \ S</th>
                            {[1, 2, 3, 4, 5].map((s) => (
                              <th key={s} className="p-1.5 border border-slate-200">
                                {toFaDigits(s)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {[5, 4, 3, 2, 1].map((l) => (
                            <tr key={l}>
                              <th className="p-1.5 border border-slate-200 bg-slate-100 text-slate-700">
                                {toFaDigits(l)}
                              </th>
                              {[1, 2, 3, 4, 5].map((s) => {
                                const val = l * s;
                                const activeCell =
                                  activeFactorInput.severity === s &&
                                  activeFactorInput.likelihood === l;
                                const cellBg =
                                  val <= 3
                                    ? 'bg-emerald-50 text-emerald-900'
                                    : val <= 9
                                      ? 'bg-sky-50 text-sky-900'
                                      : val <= 15
                                        ? 'bg-orange-50 text-orange-950'
                                        : 'bg-rose-50 text-rose-950';
                                return (
                                  <td
                                    key={s}
                                    className={`p-1.5 border border-slate-200 ${cellBg} ${
                                      activeCell ? 'ring-2 ring-slate-950 font-black scale-105' : ''
                                    }`}
                                  >
                                    {toFaDigits(val)}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </div>

              <div className="space-y-1 pt-2">
                <label className="block text-[11px] font-bold text-slate-700">
                  توضیحات ارزیاب برای {activeFactorSpec.title} (اختیاری)
                </label>
                <input
                  type="text"
                  value={activeFactorInput.notes || ''}
                  onChange={(e) => setFactorNotes(activeFactorSpec.key, e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                  placeholder="مشاهدات میدانی، شواهد یا مصاحبه‌ی مرتبط با این عامل..."
                />
              </div>
            </FieldGroup>

            {/* Full 8-Factor Results Table (Separate Results per Factor) */}
            <FieldGroup
              title="جدول نتایج مجزای عوامل هشت‌گانه (جداول ۱۰-۱۶، ۱۰-۱۹ و ۱۴-۲۰)"
              subtitle="طبق ساختار جدول ۱۰-۱۶ کتاب، نتیجه‌ی هر عامل به صورت مستقل گزارش می‌شود."
            >
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                      <th className="p-2.5 font-bold">عامل خطر</th>
                      <th className="p-2.5 font-bold">× خطر موجود</th>
                      <th className="p-2.5 font-bold">× کنترل انجام‌نشده</th>
                      <th className="p-2.5 font-bold">S</th>
                      <th className="p-2.5 font-bold">L</th>
                      <th className="p-2.5 font-bold">RS=S×L</th>
                      <th className="p-2.5 font-bold">رتبه جدول ۱۰-۱۹</th>
                      <th className="p-2.5 font-bold">سطح COHRA (۱۴-۲۰)</th>
                      <th className="p-2.5 font-bold">نگاشت داخلی ALARP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {matrixAssessment.factors.map((f) => (
                      <tr
                        key={f.factorKey}
                        onClick={() => setActiveMatrixFactorKey(f.factorKey)}
                        className={`cursor-pointer transition-colors ${
                          activeMatrixFactorKey === f.factorKey ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="p-2.5 font-bold text-slate-900 whitespace-nowrap">{f.title}</td>
                        <td className="p-2.5 font-mono">
                          {toFaDigits(f.presentHazardCount)} / {toFaDigits(f.totalHazardQuestions)}
                        </td>
                        <td className="p-2.5 font-mono">
                          {toFaDigits(f.missingControlCount)} / {toFaDigits(f.totalControlQuestions)}
                        </td>
                        <td className="p-2.5 font-mono">{f.severity !== null ? toFaDigits(f.severity) : '—'}</td>
                        <td className="p-2.5 font-mono">{f.likelihood !== null ? toFaDigits(f.likelihood) : '—'}</td>
                        <td className="p-2.5 font-mono font-bold">
                          {f.riskScore !== null ? toFaDigits(f.riskScore) : '—'}
                        </td>
                        <td className="p-2.5">
                          {f.table10_19 ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-xl border text-[10px] font-bold ${
                                BOOK_COLOR_BADGE_CLASSES[f.table10_19.colorCode]
                              }`}
                            >
                              {f.table10_19.rankLabel} · {f.table10_19.riskLevel} ({f.table10_19.colorCode})
                            </span>
                          ) : (
                            <span className="text-slate-400">تکمیل‌نشده</span>
                          )}
                        </td>
                        <td className="p-2.5">
                          {f.cohraLevel ? (
                            <Badge tone={COHRA_TONES[f.cohraLevel]}>{f.cohraLevel}</Badge>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                        <td className="p-2.5">
                          {f.alarpMapping.alarpStatus ? (
                            <Badge tone={ALARP_TONES[f.alarpMapping.alarpStatus].tone}>
                              {f.alarpMapping.alarpStatus}
                            </Badge>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </FieldGroup>
          </div>

          {/* Right ResultCard for Tab 1 */}
          <div className="lg:col-span-4">
            <ResultCard
              title={`نتیجه عامل فعال: ${activeFactorResult.shortName}`}
              statusBadge={
                activeFactorResult.cohraLevel
                  ? {
                      label: `COHRA: ${activeFactorResult.cohraLevel}`,
                      tone: COHRA_TONES[activeFactorResult.cohraLevel],
                    }
                  : { label: 'در انتظار انتخاب S و L', tone: 'neutral' }
              }
              citations={matrixAssessment.citations}
              citationsUnverifiedNote={BOOK_PAGE_PARTIAL_NOTE}
              onAiCopilot={() =>
                onOpenAICopilot({
                  category: 'psychosocial',
                  method: 'ماتریس نیمه‌کمی ۵×۵ فصل ۱۰',
                  factor: activeFactorResult.title,
                  riskScore: activeFactorResult.riskScore,
                  cohraLevel: activeFactorResult.cohraLevel,
                  evaluatedCount: matrixAssessment.evaluatedCount,
                })
              }
              toFaDigits={toFaDigits}
            >
              {/* Focused Factor Detail */}
              {activeFactorResult.isComplete && activeFactorResult.table10_19 ? (
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between">
                    <div>
                      <div className="text-[11px] text-slate-500">نمره ریسک عامل (RS = S × L)</div>
                      <div className="text-xl font-black font-mono text-slate-950">
                        {toFaDigits(activeFactorResult.severity ?? 0)} ×{' '}
                        {toFaDigits(activeFactorResult.likelihood ?? 0)} ={' '}
                        {toFaDigits(activeFactorResult.riskScore ?? 0)}
                      </div>
                    </div>
                    <Badge tone={COHRA_TONES[activeFactorResult.cohraLevel!]}>
                      سطح COHRA: {activeFactorResult.cohraLevel}
                    </Badge>
                  </div>

                  <div
                    className={`p-3 rounded-2xl border space-y-1 ${
                      BOOK_COLOR_BADGE_CLASSES[activeFactorResult.table10_19.colorCode]
                    }`}
                  >
                    <div className="font-bold">
                      رتبه {activeFactorResult.table10_19.rankLabel} — {activeFactorResult.table10_19.riskLevel} (کد{' '}
                      {activeFactorResult.table10_19.colorCode})
                    </div>
                    <p className="text-[11px] leading-relaxed">
                      {activeFactorResult.table10_19.actionGuidance}
                    </p>
                  </div>

                  {activeFactorResult.alarpMapping.alarpStatus && (
                    <div
                      className={`p-3 rounded-2xl border space-y-1 ${
                        ALARP_TONES[activeFactorResult.alarpMapping.alarpStatus].boxClass
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold">
                          ALARP عامل: {activeFactorResult.alarpMapping.alarpStatus}
                        </span>
                        <Badge tone="neutral">{APP_INTERNAL_ALARP_BADGE}</Badge>
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 text-slate-600 leading-relaxed">
                  برای «{activeFactorResult.title}» نمره شدت (S) و احتمال وقوع (L) هر دو انتخاب نشده‌اند. تعداد
                  علامت‌های ضربدر ({toFaDigits(activeFactorResult.presentHazardCount)} خطر،{' '}
                  {toFaDigits(activeFactorResult.missingControlCount)} کنترل انجام‌نشده) صرفاً راهنماست.
                </div>
              )}

              {/* Internal Max Summary Box (strictly labeled outside book) */}
              <div className="p-3.5 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="font-bold text-slate-900">خلاصه‌ی چندعاملی</span>
                  <Badge tone="amber">{APP_INTERNAL_MAX_RS_BADGE}</Badge>
                </div>
                {matrixAssessment.internalMaxSummary.maxRiskScore !== null ? (
                  <div className="space-y-1 text-[11px] text-slate-700">
                    <div>
                      بیشینه‌ی داخلی S×L در بین {toFaDigits(matrixAssessment.evaluatedCount)} عامل تکمیل‌شده:{' '}
                      <span className="font-black font-mono text-slate-950">
                        {toFaDigits(matrixAssessment.internalMaxSummary.maxRiskScore)}
                      </span>{' '}
                      (سطح متناظر COHRA: {matrixAssessment.internalMaxSummary.maxCohraLevel})
                    </div>
                    <div className="text-slate-600">
                      عامل(های) دارای بیشترین نمره:{' '}
                      {matrixAssessment.internalMaxSummary.worstFactors
                        .map((w) => w.shortName)
                        .join('، ')}
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-500">هنوز هیچ عاملی نمره‌گذاری نشده است.</p>
                )}
              </div>
            </ResultCard>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2: HSE GROUP INDICATOR TOOL (SEC 10.2.1, TABLES 10-2..10-5)       */}
      {/* ===================================================================== */}
      {activeTab === 'hse_group' && (
        <div
          id="panel-psy-hse_group"
          role="tabpanel"
          aria-labelledby="tab-psy-hse_group"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          <div className="lg:col-span-8 space-y-6">
            {/* Active Rules & Response Rate Card */}
            <FieldGroup
              title="پارامترهای نمونه، نرخ پاسخ و قواعد فعال ابزار HSE"
              subtitle="طبق بخش ۱۰.۲.۱ کتاب (ص ۲۲۰): نرخ مشارکت بیش از ۵۰٪ قابل قبول، >۶۰٪ مطلوب، >۷۰٪ خوب و >۸۰٪ بسیار خوب است."
              headerExtra={<Badge tone="neutral">{HSE_MIN_RESPONDENTS_INTERNAL_BADGE}</Badge>}
            >
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 items-end">
                <div className="space-y-1.5">
                  <label className="block text-[11px] font-bold text-slate-700">
                    تعداد کل کارکنان هدف (واحد / شغل مورد بررسی)
                  </label>
                  <input
                    type="number"
                    min={1}
                    step={1}
                    value={totalTargetEmployeesInput}
                    onChange={(e) => setTotalTargetEmployeesInput(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                    placeholder="مثلاً 25"
                  />
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-[10px] text-slate-500">روش ترکیب امتیاز کل</div>
                  <div className="font-bold text-slate-900 text-xs">
                    {hseCombinationMethod === 'mean_of_dimensions'
                      ? 'میانگین ۷ بُعد (پیش‌فرض)'
                      : 'میانگین همه‌ی گویه‌ها (تنظیم مدیر)'}
                  </div>
                  <div className="text-[10px] text-amber-800">{HSE_COMBINE_INFERRED_BADGE}</div>
                </div>

                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <div className="text-[10px] text-slate-500">حداقل پاسخ‌دهنده‌ی معتبر (برای سطح ریسک)</div>
                  <div className="font-bold text-slate-900 font-mono text-xs">
                    حداقل {toFaDigits(hseMinRespondents)} نفر
                  </div>
                  <div className="text-[10px] text-slate-600">{HSE_MIN_RESPONDENTS_INTERNAL_BADGE}</div>
                </div>
              </div>

              {/* Response Rate Warning/Status Banner */}
              <div
                className={`p-3.5 rounded-2xl border flex flex-wrap items-center justify-between gap-3 ${
                  hseResult.responseRate.isRepresentativeWarning
                    ? 'bg-rose-50 border-rose-300 text-rose-950'
                    : 'bg-emerald-50 border-emerald-200 text-emerald-950'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  {hseResult.responseRate.isRepresentativeWarning ? (
                    <ShieldAlert className="w-5 h-5 text-rose-700 shrink-0" />
                  ) : (
                    <Users className="w-5 h-5 text-emerald-700 shrink-0" />
                  )}
                  <div className="space-y-0.5">
                    <div className="font-bold text-xs">
                      نرخ پاسخ:{' '}
                      {hseResult.responseRate.ratePercent !== null
                        ? `${toFaDigits(hseResult.responseRate.ratePercent.toFixed(1))}٪ (${toFaDigits(hseResult.totalRespondentsCount)} از ${toFaDigits(hseResult.responseRate.totalTargetEmployees ?? 0)} نفر)`
                        : 'نامشخص'}
                    </div>
                    <p className="text-[11px]">{hseResult.responseRate.label}</p>
                  </div>
                </div>
              </div>
            </FieldGroup>

            {/* CSV Bulk Import */}
            <FieldGroup
              title="ورود گروهی داده‌ها از فایل CSV (مناسب گروه‌های بزرگ)"
              subtitle="ستون‌های Q1 تا Q35 با مقادیر عددی ۱ تا ۵ (۱=هرگز تا ۵=همواره) یا برچسب لیکرت جدول ۱۰-۳ پشتیبانی می‌شوند."
              headerExtra={
                <button
                  type="button"
                  onClick={handleDownloadCsvTemplate}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:bg-amber-50 text-slate-800 text-[11px] font-bold cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-amber-600" />
                  <span>دانلود الگوی CSV</span>
                </button>
              }
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="csvImportMode"
                      checked={csvImportMode === 'replace'}
                      onChange={() => setCsvImportMode('replace')}
                      className="accent-amber-600"
                    />
                    <span>جایگزینی فهرست فعلی</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-700 cursor-pointer">
                    <input
                      type="radio"
                      name="csvImportMode"
                      checked={csvImportMode === 'append'}
                      onChange={() => setCsvImportMode('append')}
                      className="accent-amber-600"
                    />
                    <span>افزودن به فهرست فعلی</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    onChange={handleCsvFileUpload}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-bold cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>بارگذاری فایل CSV</span>
                  </button>
                </div>
              </div>

              <div className="space-y-2">
                <textarea
                  rows={3}
                  dir="ltr"
                  value={csvImportText}
                  onChange={(e) => setCsvImportText(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono text-[11px] focus:outline-none focus:ring-2 focus:ring-amber-500"
                  placeholder="نام_یا_شناسه,Q1,Q2,...,Q35"
                />
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] text-slate-500">
                    مقادیر خالی یا خط تیره (-) به عنوان پاسخ‌داده‌نشده ثبت می‌شوند تا کنترل حداقل گویه‌های جدول ۱۰-۴ دقیق عمل کند.
                  </span>
                  <button
                    type="button"
                    disabled={!csvImportText.trim()}
                    onClick={() => handleImportCsvString(csvImportText)}
                    className="px-3 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:bg-slate-300 text-white text-[11px] font-bold cursor-pointer"
                  >
                    پردازش متن CSV
                  </button>
                </div>
              </div>

              {csvFeedback && (
                <div
                  className={`p-2.5 rounded-xl border text-[11px] font-bold ${
                    csvFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {csvFeedback.message}
                </div>
              )}
            </FieldGroup>

            {/* Manual Respondent Selector & 35-Item Editor */}
            <FieldGroup
              title="ثبت و ویرایش دستی پاسخ‌دهندگان (۳۵ گویه جدول ۱۰-۲)"
              subtitle="طیف لیکرت جدول ۱۰-۳: ۱=هرگز، ۲=به ندرت، ۳=بعضی اوقات، ۴=اغلب، ۵=همواره. گویه‌های تقاضا و ارتباطات خودکار وارونه می‌شوند."
              headerExtra={
                <button
                  type="button"
                  onClick={handleAddRespondent}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 text-[11px] font-bold cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>افزودن پاسخ‌دهنده</span>
                </button>
              }
            >
              {/* Respondent switcher */}
              <div className="flex flex-wrap gap-2">
                {respondents.map((r, idx) => {
                  const isSel = idx === safeActiveRespIdx;
                  const ev = hseResult.respondents[idx];
                  return (
                    <div
                      key={r.id}
                      className={`inline-flex items-center gap-1.5 rounded-2xl border px-3 py-1.5 text-[11px] font-bold transition-colors ${
                        isSel
                          ? 'bg-amber-500 border-amber-500 text-slate-950'
                          : 'bg-white border-slate-200 text-slate-800'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setActiveRespondentIndex(idx)}
                        className="cursor-pointer"
                      >
                        {r.label || `نفر ${toFaDigits(idx + 1)}`} ({toFaDigits(ev?.answeredItemsCount ?? 0)}/۳۵)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleRemoveRespondent(idx)}
                        className="p-0.5 rounded-lg hover:bg-black/10 cursor-pointer"
                        title="حذف پاسخ‌دهنده"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>

              {activeRespondentInput && (
                <div className="space-y-4 pt-2 border-t border-slate-100">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 flex-1 min-w-[200px]">
                      <label className="text-[11px] font-bold text-slate-700 whitespace-nowrap">
                        شناسه / نام پاسخ‌دهنده:
                      </label>
                      <input
                        type="text"
                        value={activeRespondentInput.label || ''}
                        onChange={(e) =>
                          updateRespondentLabel(safeActiveRespIdx, e.target.value)
                        }
                        className="flex-1 p-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                    </div>
                    {activeRespondentEval && (
                      <Badge tone={activeRespondentEval.totalScore !== null ? 'amber' : 'neutral'}>
                        {activeRespondentEval.totalScore !== null
                          ? `امتیاز کل فرد: ${toFaDigits(activeRespondentEval.totalScore.toFixed(2))}`
                          : 'امتیاز کل: ناقص (حداقل جدول ۱۰-۴ رعایت نشده)'}
                      </Badge>
                    )}
                  </div>

                  {/* 35 Verbatim Items */}
                  <div className="space-y-2 max-h-[520px] overflow-y-auto pl-1">
                    {HSE_ITEMS.map((item) => {
                      const val = activeRespondentInput.answers[item.number] ?? null;
                      const dimInfo = HSE_DIMENSIONS.find((d) => d.key === item.dimension)!;
                      return (
                        <div
                          key={item.number}
                          className="p-3 rounded-2xl border border-slate-200 bg-slate-50/50 space-y-2"
                        >
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <p className="text-xs font-bold text-slate-900 leading-relaxed">
                              <span className="text-amber-700 font-mono">{toFaDigits(item.number)}. </span>
                              {item.text}
                            </p>
                            <span
                              className={`px-2 py-0.5 rounded-xl text-[10px] font-bold shrink-0 ${
                                item.valence === 'unfavorable'
                                  ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                  : 'bg-slate-100 text-slate-700 border border-slate-200'
                              }`}
                            >
                              {dimInfo.title} ({item.valence === 'unfavorable' ? 'وارونه: همواره=۱' : 'مستقیم: همواره=۵'})
                            </span>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {HSE_LIKERT_OPTIONS.map((opt) => {
                              const isChecked = val === opt.value;
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  title={opt.description}
                                  onClick={() =>
                                    updateRespondentAnswer(
                                      safeActiveRespIdx,
                                      item.number,
                                      isChecked ? null : opt.value
                                    )
                                  }
                                  className={`px-2.5 py-1 rounded-xl border text-[11px] font-bold transition-colors cursor-pointer ${
                                    isChecked
                                      ? 'bg-amber-500 border-amber-500 text-slate-950'
                                      : 'bg-white border-slate-200 text-slate-700 hover:bg-amber-50'
                                  }`}
                                >
                                  {opt.label} ({toFaDigits(opt.value)})
                                </button>
                              );
                            })}
                            {val !== null && (
                              <button
                                type="button"
                                onClick={() =>
                                  updateRespondentAnswer(safeActiveRespIdx, item.number, null)
                                }
                                className="px-2 py-1 rounded-xl text-[10px] text-slate-500 hover:text-slate-900 underline cursor-pointer"
                              >
                                پاک‌کردن
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </FieldGroup>

            {/* Group Dimension Means & Per-Respondent Results */}
            <FieldGroup
              title="نتایج ابعاد هفت‌گانه و توزیع گروهی (جدول ۱۰-۴ و جدول ۱۰-۵)"
              subtitle="برای گروه هیچ سطح ریسک واحد (میانه یا بدترین حالت) ساخته نمی‌شود؛ فقط میانگین هر بُعد و توزیع فراوانی گزارش می‌شوند."
            >
              {/* 7 Dimension Summaries */}
              <div className="overflow-x-auto">
                <table className="w-full text-right border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                      <th className="p-2.5 font-bold">بُعد (جدول ۱۰-۴، ص ۲۲۲)</th>
                      <th className="p-2.5 font-bold">جهت نمره‌دهی</th>
                      <th className="p-2.5 font-bold">حداقل پاسخ لازم</th>
                      <th className="p-2.5 font-bold">افراد معتبر / ناقص</th>
                      <th className="p-2.5 font-bold">میانگین گروهی بُعد (۱ تا ۵)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {hseResult.dimensionSummaries.map((d) => (
                      <tr key={d.key}>
                        <td className="p-2.5 font-bold text-slate-900">{d.title}</td>
                        <td className="p-2.5">
                          {d.valence === 'unfavorable' ? 'وارونه (همواره=۱ تا هرگز=۵)' : 'مستقیم (همواره=۵ تا هرگز=۱)'}
                        </td>
                        <td className="p-2.5 font-mono">{toFaDigits(d.minRequired)}</td>
                        <td className="p-2.5 font-mono">
                          {toFaDigits(d.validRespondentsCount)} معتبر / {toFaDigits(d.incompleteRespondentsCount)} ناقص
                        </td>
                        <td className="p-2.5 font-mono font-bold text-slate-950">
                          {d.groupMean !== null ? toFaDigits(d.groupMean.toFixed(2)) : 'ناقص'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {/* Risk Issuance Gate Notice OR Distribution Table */}
              {!hseResult.canIssueRiskLevels ? (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-amber-950 space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-xs">
                      عدم صدور سطح ریسک جدول ۱۰-۵ و برش‌های صدکی
                    </span>
                    <Badge tone="amberStrong">{HSE_MIN_RESPONDENTS_INTERNAL_BADGE}</Badge>
                  </div>
                  <p className="text-[11px] leading-relaxed">{hseResult.riskIssuanceBlockReason}</p>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-bold text-slate-900">
                        مقادیر برش صدکی نمونه (جدول ۱۰-۵، ص ۲۲۳)
                      </span>
                      <Badge tone="amber">{HSE_PERCENTILE_INFERRED_BADGE}</Badge>
                    </div>
                    <div className="grid grid-cols-3 gap-2 text-center font-mono">
                      <div className="p-2 rounded-xl bg-white border border-slate-200">
                        <div className="text-[10px] text-slate-500">P20 (صدک ۲۰)</div>
                        <div className="font-black text-slate-950">
                          {toFaDigits(hseResult.cutoffs.p20!.toFixed(3))}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white border border-slate-200">
                        <div className="text-[10px] text-slate-500">P50 (صدک ۵۰)</div>
                        <div className="font-black text-slate-950">
                          {toFaDigits(hseResult.cutoffs.p50!.toFixed(3))}
                        </div>
                      </div>
                      <div className="p-2 rounded-xl bg-white border border-slate-200">
                        <div className="text-[10px] text-slate-500">P80 (صدک ۸۰)</div>
                        <div className="font-black text-slate-950">
                          {toFaDigits(hseResult.cutoffs.p80!.toFixed(3))}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Distribution Table */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-right border-collapse text-[11px]">
                      <thead>
                        <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                          <th className="p-2.5 font-bold">دسته جدول ۱۰-۵ / وضعیت مرزی</th>
                          <th className="p-2.5 font-bold">تعداد</th>
                          <th className="p-2.5 font-bold">درصد از کل پاسخ‌دهندگان</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {hseResult.distribution.map((b) => (
                          <tr key={b.bucketKey}>
                            <td className="p-2.5 font-bold text-slate-900">{b.bucketKey}</td>
                            <td className="p-2.5 font-mono">{toFaDigits(b.count)} نفر</td>
                            <td className="p-2.5 font-mono">{toFaDigits(b.percentOfAll.toFixed(1))}٪</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {/* Individual Respondent Table */}
              <div className="overflow-x-auto pt-2">
                <table className="w-full text-right border-collapse text-[11px]">
                  <thead>
                    <tr className="bg-slate-100 text-slate-800 border-b border-slate-200">
                      <th className="p-2 font-bold">پاسخ‌دهنده</th>
                      <th className="p-2 font-bold">پاسخ</th>
                      <th className="p-2 font-bold">امتیاز کل</th>
                      <th className="p-2 font-bold">سطح ریسک (جدول ۱۰-۵)</th>
                      <th className="p-2 font-bold">نگاشت داخلی ALARP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {hseResult.respondents.map((r, idx) => (
                      <tr
                        key={r.id}
                        onClick={() => setActiveRespondentIndex(idx)}
                        className={`cursor-pointer ${
                          idx === safeActiveRespIdx ? 'bg-amber-50/70' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="p-2 font-bold text-slate-900">{r.label}</td>
                        <td className="p-2 font-mono">{toFaDigits(r.answeredItemsCount)} / ۳۵</td>
                        <td className="p-2 font-mono font-bold">
                          {r.totalScore !== null ? toFaDigits(r.totalScore.toFixed(2)) : 'ناقص'}
                        </td>
                        <td className="p-2">
                          {r.classificationStatus === 'classified' && r.riskLevel && r.colorCode ? (
                            <span
                              className={`inline-flex items-center px-2 py-0.5 rounded-xl border text-[10px] font-bold ${
                                BOOK_COLOR_BADGE_CLASSES[r.colorCode]
                              }`}
                            >
                              {r.riskLevel} (رتبه {r.rankLabel})
                            </span>
                          ) : r.classificationStatus === 'unverified_boundary' ? (
                            <Badge tone="amberStrong">
                              {UNVERIFIED_BOUNDARY_BADGE} ({r.matchedBoundaryCutoff})
                            </Badge>
                          ) : r.classificationStatus === 'not_issued_insufficient_sample' ? (
                            <span className="text-slate-500">صادر نشد (نمونه &lt; {toFaDigits(hseMinRespondents)})</span>
                          ) : (
                            <span className="text-rose-700">ناقص (حداقل جدول ۱۰-۴)</span>
                          )}
                        </td>
                        <td className="p-2">
                          {r.alarpMapping.alarpStatus ? (
                            <Badge tone={ALARP_TONES[r.alarpMapping.alarpStatus].tone}>
                              {r.alarpMapping.alarpStatus}
                            </Badge>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </FieldGroup>
          </div>

          {/* Right ResultCard for Tab 2 */}
          <div className="lg:col-span-4">
            <ResultCard
              title="خلاصه تحلیل گروهی HSE"
              statusBadge={
                hseResult.canIssueRiskLevels
                  ? { label: `نمونه معتبر: ${toFaDigits(hseResult.validTotalScoreCount)} نفر`, tone: 'amber' }
                  : { label: `صادر نشد (< ${toFaDigits(hseMinRespondents)} نفر)`, tone: 'neutral' }
              }
              citations={hseResult.citations}
              citationsUnverifiedNote={BOOK_PAGE_PARTIAL_NOTE}
              onAiCopilot={() =>
                onOpenAICopilot({
                  category: 'psychosocial',
                  method: 'ابزار HSE گروهی (فصل ۱۰، بخش ۱۰.۲.۱)',
                  respondentsCount: hseResult.totalRespondentsCount,
                  responseRatePercent: hseResult.responseRate.ratePercent,
                  dimensionMeans: hseResult.dimensionSummaries.map((d) => ({
                    dimension: d.title,
                    mean: d.groupMean,
                  })),
                })
              }
              toFaDigits={toFaDigits}
            >
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-600">تعداد پاسخ‌دهندگان / هدف</span>
                  <span className="font-bold font-mono text-slate-950">
                    {toFaDigits(hseResult.totalRespondentsCount)} /{' '}
                    {totalTargetEmployees ? toFaDigits(totalTargetEmployees) : '—'}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[11px] text-slate-600">دارای امتیاز کل معتبر (جدول ۱۰-۴)</span>
                  <span className="font-bold font-mono text-slate-950">
                    {toFaDigits(hseResult.validTotalScoreCount)} نفر
                  </span>
                </div>
                <div className="pt-1 border-t border-slate-200 text-[11px] text-slate-600">
                  {hseResult.responseRate.label}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-bold text-slate-900">میانگین گروهی ۷ بُعد:</div>
                {hseResult.dimensionSummaries.map((d) => (
                  <div
                    key={d.key}
                    className="flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-50 border border-slate-200 text-[11px]"
                  >
                    <span className="font-bold text-slate-800">{d.title}</span>
                    <span className="font-mono font-bold text-slate-950">
                      {d.groupMean !== null ? toFaDigits(d.groupMean.toFixed(2)) : 'ناقص'}
                    </span>
                  </div>
                ))}
              </div>

              <div className="p-3 rounded-2xl bg-amber-50/70 border border-amber-200 space-y-1 text-[11px] text-slate-700 leading-relaxed">
                <div className="font-bold text-slate-950">توجه: نبود سطح ریسک واحد در کتاب</div>
                <p>
                  برای گروه هیچ سطح ریسک واحد (میانه یا بدترین حالت) ساخته نمی‌شود؛ توزیع دسته‌ها و میانگین ابعاد
                  ثبت می‌شوند. نگاشت فردی با برچسب «نگاشت داخلی (خارج از کتاب)» است.
                </p>
              </div>
            </ResultCard>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* STAGE 2 PLACEHOLDER TABS (OSI-ORQ, POSQ, MBI, MFI, WAI)               */}
      {/* ===================================================================== */}
      {activeStage2Placeholder && (
        <div
          id={`panel-psy-${activeStage2Placeholder.id}`}
          role="tabpanel"
          aria-labelledby={`tab-psy-${activeStage2Placeholder.id}`}
        >
          <FieldGroup
            title={activeStage2Placeholder.title}
            subtitle={`فصل ۱۰، ${activeStage2Placeholder.section} — ${activeStage2Placeholder.tablesRef}`}
            headerExtra={<Badge tone="amber">به‌زودی · مرحله‌ی ۲</Badge>}
          >
            <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2 text-xs text-slate-700 leading-relaxed">
              <p>{activeStage2Placeholder.description}</p>
              <p className="text-[11px] text-slate-500">
                در مرحله‌ی ۱ فقط تب‌های «ماتریس نیمه‌کمی ۵×۵ و تبدیل به COHRA» و «ابزار HSE (گروهی)» فعال
                هستند. این ابزار در مرحله‌ی ۲ بر اساس داده‌های فصل دهم کتاب مرجع پیاده‌سازی و فعال می‌شود.
              </p>
            </div>
          </FieldGroup>
        </div>
      )}

      {/* ===================================================================== */}
      {/* ADMIN SETTINGS MODAL FOR HSE (COMBINATION METHOD & MIN RESPONDENTS)   */}
      {/* ===================================================================== */}
      {isAdminModalOpen && isAdmin && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-3xl shadow-2xl w-full max-w-lg p-6 space-y-4 text-right">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="space-y-0.5">
                <h3 className="text-sm font-black text-slate-900">
                  تنظیمات مدیر — ابزار HSE روانی-اجتماعی
                </h3>
                <p className="text-[11px] text-slate-500">
                  این تنظیمات قواعد استنباطی/داخلی برنامه هستند و در پایگاه داده ذخیره می‌شوند.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsAdminModalOpen(false)}
                className="p-1.5 rounded-xl hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAdminSettings} className="space-y-4 text-xs">
              <div className="space-y-2">
                <label className="block font-bold text-slate-800">
                  روش ترکیب ۷ بُعد برای امتیاز کل فرد ({HSE_COMBINE_INFERRED_BADGE})
                </label>
                <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <input
                    type="radio"
                    name="draftCombination"
                    checked={draftCombination === 'mean_of_dimensions'}
                    onChange={() => setDraftCombination('mean_of_dimensions')}
                    className="mt-0.5 accent-amber-600"
                  />
                  <div>
                    <div className="font-bold text-slate-900">میانگین ۷ بُعد (پیش‌فرض)</div>
                    <p className="text-[11px] text-slate-600">
                      ابتدا میانگین هر ۷ بُعد محاسبه شده و سپس میانگین حسابی ۷ بُعد به عنوان امتیاز کل فرد گرفته می‌شود.
                    </p>
                  </div>
                </label>
                <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-slate-200 bg-slate-50 cursor-pointer">
                  <input
                    type="radio"
                    name="draftCombination"
                    checked={draftCombination === 'mean_of_items'}
                    onChange={() => setDraftCombination('mean_of_items')}
                    className="mt-0.5 accent-amber-600"
                  />
                  <div>
                    <div className="font-bold text-slate-900">میانگین همه‌ی گویه‌های پاسخ‌داده‌شده</div>
                    <p className="text-[11px] text-slate-600">
                      میانگین کل گویه‌های پاسخ‌داده‌شده فرد (در صورت رعایت حداقل جدول ۱۰-۴ در هر ۷ بُعد).
                    </p>
                  </div>
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="block font-bold text-slate-800">
                    حداقل پاسخ‌دهنده برای صدور سطح ریسک ({HSE_MIN_RESPONDENTS_INTERNAL_BADGE})
                  </label>
                  <input
                    type="number"
                    min={2}
                    step={1}
                    value={draftMinRespondents}
                    onChange={(e) => setDraftMinRespondents(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold text-xs"
                  />
                </div>

                <div className="space-y-1">
                  <label className="block font-bold text-slate-800">تاریخ تأیید</label>
                  <input
                    type="text"
                    value={draftApprovedDate}
                    onChange={(e) => setDraftApprovedDate(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-xs"
                  />
                </div>
              </div>

              {adminFeedback && (
                <div
                  className={`p-3 rounded-2xl border text-[11px] font-bold ${
                    adminFeedback.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  {adminFeedback.message}
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setIsAdminModalOpen(false)}
                  className="px-4 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-bold cursor-pointer"
                >
                  بستن
                </button>
                <button
                  type="submit"
                  disabled={adminSaving}
                  className="px-5 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                >
                  {adminSaving ? 'در حال ذخیره...' : 'ذخیره تنظیمات مدیر'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
