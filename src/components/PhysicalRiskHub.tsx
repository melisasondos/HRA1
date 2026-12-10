import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Edit3,
  Lock,
  RotateCcw,
  ShieldAlert,
  ThermometerSun,
  Volume2,
} from 'lucide-react';
import type { AlarpStatus, AssessmentRecord, AuthUser, ReferenceValueEntry } from '../types';
import { getStoredSession } from '../services/authService';
import {
  deleteReferenceValueApi,
  fetchReferenceValues,
  upsertReferenceValueApi,
} from '../services/referenceValuesService';
import {
  APP_INTERNAL_ALARP_BADGE,
  HEAT_FACTOR_SPECS,
  HEAT_HAZARD_SCREENING_ITEMS,
  HEAT_MEDICAL_DISCLAIMER,
  NOISE_4X4_CONSEQUENCE_TABLE,
  NOISE_4X4_LEVEL_MAP,
  NOISE_4X4_PROBABILITY_TABLE,
  NOISE_7X7_CONSEQUENCE_TABLE,
  NOISE_7X7_PROBABILITY_TABLE,
  TABLE_8_10_ROWS,
  TABLE_8_12_ECR,
  TABLE_8_1_SCORE_COLUMNS,
  calculateNoiseQualitative4x4,
  calculateNoiseQualitative7x7,
  evaluateHeatStressChecklist,
  evaluateVibrationExposure,
  evaluateWshFullShift,
  evaluateWshShortTerm,
  isAllowedHeatTable8_1Score,
  type HeatChecklistSelections,
  type HeatScoreValue,
  type Noise4x4Consequence,
  type Noise4x4Probability,
  type Noise7x7Score,
  type VibrationFactorType,
} from '../services/physicalRiskCalculators';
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

interface PhysicalRiskHubProps {
  onSaveRecord?: (record: Omit<AssessmentRecord, 'id' | 'createdAt'>) => void;
  onOpenAICopilot: (prefill: any) => void;
  onOpenBookSource?: (chapter: number, section: string) => void;
  currentUser?: AuthUser | null;
}

type PhysicalFactorTab = 'noise' | 'heat' | 'vibration';
type NoiseSubMethod = 'wsh_full' | 'wsh_short' | 'qual_4x4' | 'qual_7x7';

const toFaDigits = (input: string | number): string => {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
};

const ALARP_STATUS_TONES: Record<
  AlarpStatus,
  { tone: ModuleBadgeTone; boxClass: string }
> = {
  پذیرفتنی: {
    tone: 'neutral',
    boxClass: 'bg-slate-100 border-slate-300 text-slate-900',
  },
  'قابل تحمل': {
    tone: 'neutral',
    boxClass: 'bg-slate-100 border-slate-300 text-slate-900',
  },
  'محدوده ALARP': {
    tone: 'amber',
    boxClass: 'bg-amber-50 border-amber-300 text-slate-900',
  },
  'غیرقابل تحمل': {
    tone: 'amberStrong',
    boxClass: 'bg-amber-100 border-amber-500 text-slate-950',
  },
};

const PHYSICAL_TABS: ReadonlyArray<MethodTabItem<PhysicalFactorTab>> = [
  {
    id: 'noise',
    name: '۱. ارزیابی ریسک صدا',
    chip: 'فصل ۸ · بخش ۸.۳',
    panelId: 'panel-physical-noise',
  },
  {
    id: 'heat',
    name: '۲. تنش حرارتی (چک‌لیست HSE)',
    chip: 'فصل ۸ · بخش ۸.۲',
    panelId: 'panel-physical-heat',
  },
  {
    id: 'vibration',
    name: '۳. ارتعاش دست-بازو و تمام بدن',
    chip: 'خارج از کتاب',
    panelId: 'panel-physical-vibration',
  },
];

const NOISE_SUB_METHODS: ReadonlyArray<{
  id: NoiseSubMethod;
  title: string;
  tag: string;
}> = [
  { id: 'wsh_full', title: 'WSH سنگاپور — کل شیفت', tag: 'بخش ۸.۳.۳ · جدول ۸-۱۰' },
  {
    id: 'wsh_short',
    title: 'WSH سنگاپور — کوتاه‌مدت (< ۸ ساعت)',
    tag: 'بخش ۸.۳.۳ · جداول ۸-۱۱ تا ۸-۱۴',
  },
  { id: 'qual_4x4', title: 'روش کیفی — ماتریس ۴×۴', tag: 'بخش ۸.۳.۲ · جداول ۸-۲ تا ۸-۵' },
  { id: 'qual_7x7', title: 'روش کیفی — ماتریس ۷×۷', tag: 'بخش ۸.۳.۲ · جداول ۸-۶ تا ۸-۹' },
];

export const PhysicalRiskHub: React.FC<PhysicalRiskHubProps> = ({
  onOpenAICopilot,
  onOpenBookSource,
  currentUser,
}) => {
  const resolvedUser = currentUser ?? getStoredSession();
  const isAdmin = Boolean(resolvedUser?.isAdmin);

  const [activeFactor, setActiveFactor] = useState<PhysicalFactorTab>('noise');

  // =========================================================================
  // TAB 1 STATE: NOISE (CHAPTER 8, SECTION 8.3)
  // =========================================================================
  const [noiseSubMethod, setNoiseSubMethod] = useState<NoiseSubMethod>('wsh_full');
  const [wshFullDbaInput, setWshFullDbaInput] = useState<string>('88');
  const [wshFullDoseInput, setWshFullDoseInput] = useState<string>('');

  const [wshShortHoursInput, setWshShortHoursInput] = useState<string>('3');
  const [wshShortEdrBoundaryChoice, setWshShortEdrBoundaryChoice] = useState<
    'both' | 'lower' | 'upper'
  >('both');
  const [wshShortEcr, setWshShortEcr] = useState<1 | 2 | 3 | 4 | 5>(3);
  const [wshShortDbaInput, setWshShortDbaInput] = useState<string>('92');
  const [wshShortHearingNote, setWshShortHearingNote] = useState<string>('');

  const [qual4Cons, setQual4Cons] = useState<Noise4x4Consequence>(3);
  const [qual4Prob, setQual4Prob] = useState<Noise4x4Probability>('C');
  const [qual4AlarpOk, setQual4AlarpOk] = useState<'unset' | 'yes' | 'no'>('unset');

  const [qual7Cons, setQual7Cons] = useState<Noise7x7Score>(3);
  const [qual7Prob, setQual7Prob] = useState<Noise7x7Score>(4);
  const [qual7AlarpOk, setQual7AlarpOk] = useState<'unset' | 'yes' | 'no'>('unset');

  // =========================================================================
  // TAB 2 STATE: HEAT STRESS HSE CHECKLIST (CHAPTER 8, SECTION 8.2)
  // =========================================================================
  const [heatSelections, setHeatSelections] = useState<HeatChecklistSelections>({
    airTemperature: 2,
    radiantTemperature: 1,
    airVelocity: 2,
    humidity: 0,
    clothing: 1,
    metabolism: 3,
  });
  const [heatWbgtOptionalNote, setHeatWbgtOptionalNote] = useState<string>('');
  const [heatShowPartAB, setHeatShowPartAB] = useState<boolean>(false);
  const [heatPartA, setHeatPartA] = useState({
    ageSex: '',
    acclimatized: 'نامشخص',
    jobExperienced: 'نامشخص',
    heatExperienced: 'نامشخص',
    trained: 'نامشخص',
    refresher: 'نامشخص',
    workLocationDesc: '',
    workerCountInJob: '',
    continuousMinutes: '',
    shiftTotalMinutes: '',
    frequency: 'روزانه',
    outdoorWeather: '',
    envMeasurementNote: '',
  });
  const [heatPartB, setHeatPartB] = useState({
    medicalExamAvailable: 'نامشخص',
    heatConsideredInExam: 'نامشخص',
    lastScreeningDate: '',
    nextScreeningDate: '',
    additionalNotes: '',
  });
  const [heatScreeningNotes, setHeatScreeningNotes] = useState<Record<string, boolean>>({});

  // =========================================================================
  // TAB 3 STATE: VIBRATION HAV & WBV (OUTSIDE BOOK, CHAPTER 0)
  // =========================================================================
  const [vibFactorType, setVibFactorType] = useState<VibrationFactorType>('HAV');
  const [vibMeasuredInput, setVibMeasuredInput] = useState<string>('2.1');
  const [vibDurationInput, setVibDurationInput] = useState<string>('4');
  const [vibToolName, setVibToolName] = useState<string>('سنگ فرز / ابزار ارتعاشی دستی');
  const [vibRefs, setVibRefs] = useState<ReferenceValueEntry[]>([]);
  const [vibRefsLoading, setVibRefsLoading] = useState<boolean>(false);
  const [vibRefsError, setVibRefsError] = useState<string | null>(null);

  const [editingRefId, setEditingRefId] = useState<string | null>(null);
  const [refFormAl, setRefFormAl] = useState<string>('');
  const [refFormOel, setRefFormOel] = useState<string>('');
  const [refFormUnit, setRefFormUnit] = useState<string>('m/s²');
  const [refFormSource, setRefFormSource] = useState<string>('');
  const [refFormNotes, setRefFormNotes] = useState<string>('');
  const [refSaving, setRefSaving] = useState<boolean>(false);
  const [refActionMessage, setRefActionMessage] = useState<string | null>(null);

  const loadVibrationReferences = async () => {
    setVibRefsLoading(true);
    setVibRefsError(null);
    try {
      const items = await fetchReferenceValues('vibration');
      setVibRefs(items);
    } catch (err: unknown) {
      const msg =
        err instanceof Error ? err.message : 'خطا در دریافت جدول مقادیر مرجع از پایگاه داده';
      setVibRefsError(msg);
    } finally {
      setVibRefsLoading(false);
    }
  };

  useEffect(() => {
    void loadVibrationReferences();
  }, []);

  // =========================================================================
  // DERIVED CALCULATIONS (PURE ENGINE)
  // =========================================================================
  const wshFullResult = useMemo(() => {
    const dba = Number(wshFullDbaInput);
    if (wshFullDbaInput.trim() === '' || !Number.isFinite(dba) || dba < 0) {
      return {
        error: 'تراز معادل مواجهه ۸ ساعته (dBA) باید عدد نامنفی معتبر باشد.',
        data: null,
      };
    }
    let dose: number | null = null;
    if (wshFullDoseInput.trim() !== '') {
      const parsedDose = Number(wshFullDoseInput);
      if (!Number.isFinite(parsedDose) || parsedDose < 0) {
        return {
          error: 'دوز دریافتی اختیاری (%) باید عدد نامنفی معتبر باشد.',
          data: null,
        };
      }
      dose = parsedDose;
    }
    return {
      error: null,
      data: evaluateWshFullShift({ equivalentLevelDba: dba, dosePercent: dose }),
    };
  }, [wshFullDbaInput, wshFullDoseInput]);

  const wshShortResult = useMemo(() => {
    const hrs = Number(wshShortHoursInput);
    const dba = Number(wshShortDbaInput);
    if (wshShortHoursInput.trim() === '' || !Number.isFinite(hrs) || hrs < 0) {
      return { error: 'مدت زمان مواجهه (ساعت) باید عدد نامنفی معتبر باشد.', data: null };
    }
    if (wshShortDbaInput.trim() === '' || !Number.isFinite(dba) || dba < 0) {
      return { error: 'تراز صدا (dBA) باید عدد نامنفی معتبر باشد.', data: null };
    }
    return {
      error: null,
      data: evaluateWshShortTerm({
        durationHours: hrs,
        ecr: wshShortEcr,
        noiseLevelDba: dba,
        edrBoundaryChoice:
          wshShortEdrBoundaryChoice === 'both' ? null : wshShortEdrBoundaryChoice,
        hearingProtectionNote: wshShortHearingNote,
      }),
    };
  }, [
    wshShortHoursInput,
    wshShortEcr,
    wshShortDbaInput,
    wshShortEdrBoundaryChoice,
    wshShortHearingNote,
  ]);

  const qual4Result = useMemo(() => {
    const suff = qual4AlarpOk === 'unset' ? null : qual4AlarpOk === 'yes';
    return calculateNoiseQualitative4x4({
      consequence: qual4Cons,
      probability: qual4Prob,
      controlsSufficientAlarp: suff,
    });
  }, [qual4Cons, qual4Prob, qual4AlarpOk]);

  const qual7Result = useMemo(() => {
    const suff = qual7AlarpOk === 'unset' ? null : qual7AlarpOk === 'yes';
    return calculateNoiseQualitative7x7({
      consequence: qual7Cons,
      probability: qual7Prob,
      controlsSufficientAlarp: suff,
    });
  }, [qual7Cons, qual7Prob, qual7AlarpOk]);

  const heatResult = useMemo(() => {
    let wbgtNote: number | null = null;
    if (heatWbgtOptionalNote.trim() !== '') {
      const parsed = Number(heatWbgtOptionalNote);
      if (!Number.isFinite(parsed)) {
        return { error: 'مقدار یادداشت اختیاری WBGT باید عدد معتبر باشد.', data: null };
      }
      wbgtNote = parsed;
    }
    return {
      error: null,
      data: evaluateHeatStressChecklist({
        selections: heatSelections,
        wbgtOptionalNoteCelsius: wbgtNote,
      }),
    };
  }, [heatSelections, heatWbgtOptionalNote]);

  const activeVibRef = useMemo(
    () => vibRefs.find((r) => r.factorType === vibFactorType) ?? null,
    [vibRefs, vibFactorType]
  );

  const vibResult = useMemo(() => {
    const parsedVal = vibMeasuredInput.trim() === '' ? null : Number(vibMeasuredInput);
    if (parsedVal !== null && (!Number.isFinite(parsedVal) || parsedVal < 0)) {
      return {
        error: 'شتاب معادل ۸ ساعته A(8) باید عدد نامنفی معتبر باشد.',
        data: null,
      };
    }
    return {
      error: null,
      data: evaluateVibrationExposure({
        factorType: vibFactorType,
        measuredA8Ms2: parsedVal,
        referenceEntry: activeVibRef,
      }),
    };
  }, [vibFactorType, vibMeasuredInput, activeVibRef]);

  // =========================================================================
  // ADMIN REFERENCE VALUE HANDLERS (POSTGRES API ONLY)
  // =========================================================================
  const startEditVibRef = (entry: ReferenceValueEntry) => {
    setEditingRefId(entry.id);
    setRefFormAl(entry.actionLimit !== null ? String(entry.actionLimit) : '');
    setRefFormOel(entry.oel !== null ? String(entry.oel) : '');
    setRefFormUnit(entry.unit || 'm/s²');
    setRefFormSource(entry.status === 'admin_verified' ? entry.source : '');
    setRefFormNotes(entry.notes || '');
    setRefActionMessage(null);
  };

  const handleSaveVibRef = async (entry: ReferenceValueEntry) => {
    setRefSaving(true);
    setRefActionMessage(null);
    try {
      const alNum = refFormAl.trim() === '' ? null : Number(refFormAl);
      const oelNum = refFormOel.trim() === '' ? null : Number(refFormOel);
      if (alNum === null || !Number.isFinite(alNum) || alNum < 0) {
        throw new Error('حد اقدام (AL) باید عدد نامنفی معتبر وارد شود.');
      }
      if (oelNum === null || !Number.isFinite(oelNum) || oelNum < 0) {
        throw new Error('حد مجاز مواجهه شغلی (OEL) باید عدد نامنفی معتبر وارد شود.');
      }
      if (oelNum < alNum) {
        throw new Error('حد مجاز (OEL) نمی‌تواند از حد اقدام (AL) کوچک‌تر باشد.');
      }
      if (!refFormSource.trim()) {
        throw new Error('ذکر منبع معتبر (نام استاندارد و سال) الزامی است.');
      }
      await upsertReferenceValueApi({
        id: entry.id,
        category: 'vibration',
        factorType: entry.factorType,
        title: entry.title,
        actionLimit: alNum,
        oel: oelNum,
        unit: refFormUnit.trim() || 'm/s²',
        source: refFormSource.trim(),
        status: 'admin_verified',
        notes: refFormNotes.trim(),
      });
      await loadVibrationReferences();
      setEditingRefId(null);
      setRefActionMessage(`مقادیر مرجع ${entry.factorType} در پایگاه داده PostgreSQL ثبت و تأیید شد.`);
    } catch (err: unknown) {
      setRefActionMessage(err instanceof Error ? err.message : 'خطا در ثبت مقدار مرجع');
    } finally {
      setRefSaving(false);
    }
  };

  const handleResetVibRef = async (entry: ReferenceValueEntry) => {
    setRefSaving(true);
    setRefActionMessage(null);
    try {
      await deleteReferenceValueApi(entry.id);
      await loadVibrationReferences();
      setEditingRefId(null);
      setRefActionMessage(`مقدار مرجع ${entry.factorType} به وضعیت «تأییدنشده» بازگردانی شد.`);
    } catch (err: unknown) {
      setRefActionMessage(err instanceof Error ? err.message : 'خطا در بازگردانی مقدار مرجع');
    } finally {
      setRefSaving(false);
    }
  };

  // =========================================================================
  // DYNAMIC HEADER, INFO BAR & STATUS METADATA
  // =========================================================================
  const headerSubtitle =
    activeFactor === 'noise'
      ? 'ارزیابی صدای صنعتی با دو روش کتاب مرجع: روش کیفی (۴×۴ و ۷×۷) و روش WSH سنگاپور ۲۰۱۶'
      : activeFactor === 'heat'
        ? 'چک‌لیست مشاهده‌ای استرس حرارتی HSE با ۶ عامل محیطی-فردی و ماتریس جدول ۸-۱'
        : 'ارزیابی شتاب معادل ۸ ساعته A(8) ارتعاش دست-بازو و تمام بدن با جدول مرجع پایگاه داده';

  const infoMeta = useMemo(() => {
    if (activeFactor === 'noise') {
      if (noiseSubMethod === 'wsh_full') {
        return {
          summaryLine1:
            'تعیین عدد ریسک و سطح ریسک صدا در مواجهه کل نوبت کاری (۸ ساعته) بر مبنای تراز معادل dBA در جدول ۸-۱۰.',
          summaryLine2:
            'دوز دریافتی صدا (٪) فقط به‌عنوان ورودی اختیاری ثبت می‌شود و از روی dBA با نرخ تبادل محاسبه نمی‌گردد.',
          formula: 'RiskNumber(1..5) = Table 8-10(LAeq,8h dBA)',
          sourceChapter: 8,
          sourceSection: 'بخش ۸.۳.۳',
          sourceText: 'منبع: کتاب، فصل ۸، بخش ۸.۳.۳ (جدول ۸-۱۰) — ص ۱۹۰ (صفحه دقیق)',
          sourceNote: undefined,
        };
      }
      if (noiseSubMethod === 'wsh_short') {
        return {
          summaryLine1:
            'ارزیابی مواجهه کوتاه‌مدت (کمتر از ۸ ساعت) بر اساس مدت مواجهه (EDR جدول ۸-۱۱)، کنترل مهندسی (ECR جدول ۸-۱۲) و تراز صدا (SR جدول ۸-۱۳).',
          summaryLine2:
            'رتبه ریسک از رابطه‌های ۸-۱ و ۸-۲ به دست می‌آید و با جدول ۸-۱۴ تطبیق داده می‌شود؛ حفاظت شنوایی فردی صرفاً توصیفی است.',
          formula: 'ER = (ECR + EDR) / 2   |   RR = √(ER × SR)',
          sourceChapter: 8,
          sourceSection: 'بخش ۸.۳.۳',
          sourceText: 'منبع: کتاب، فصل ۸، بخش ۸.۳.۳ (شکل ۸-۲، رابطه‌های ۸-۱ و ۸-۲، جداول ۸-۱۱ تا ۸-۱۴) — ص ۱۹۲–۱۹۳ (دقیق) / ص ۱۹۰ (شروع بخش)',
          sourceNote: undefined,
        };
      }
      if (noiseSubMethod === 'qual_4x4') {
        return {
          summaryLine1:
            'ارزیابی کیفی ریسک صدا با ماتریس ۴×۴ بر پایه جدول پیامد (۸-۲) و جدول احتمال وقوع (۸-۳).',
          summaryLine2:
            'برای ریسک متوسط و بالاتر مطابق فلوچارت شکل ۸-۱، ارزیابی کفایت کنترل‌ها تا حد ALARP انجام می‌شود.',
          formula: 'Matrix 4×4 (A..D × 1..4) → Table 8-4 / Table 8-5 + Fig 8-1',
          sourceChapter: 8,
          sourceSection: 'بخش ۸.۳.۲',
          sourceText: 'منبع: کتاب، فصل ۸، بخش ۸.۳.۲ (جداول ۸-۲ تا ۸-۵ و شکل ۸-۱) — ص ۱۸۷ یا بعد از آن (شروع گروه جدول‌ها)',
          sourceNote: undefined,
        };
      }
      return {
        summaryLine1:
          'ارزیابی کیفی ریسک صدا با ماتریس ۷×۷ بر پایه جدول پیامد (۸-۶) و جدول احتمال وقوع (۸-۷).',
        summaryLine2:
          'نمره ریسک حاصل‌ضرب پیامد و احتمال (۱ تا ۴۹) است و طبق جداول ۸-۸، ۸-۹ و شکل ۸-۱ سطح‌بندی می‌شود.',
        formula: 'Score = Consequence(1..7) × Probability(1..7) → Table 8-8 / Table 8-9',
        sourceChapter: 8,
        sourceSection: 'بخش ۸.۳.۲',
        sourceText: 'منبع: کتاب، فصل ۸، بخش ۸.۳.۲ (جداول ۸-۶ تا ۸-۹ و شکل ۸-۱) — ص ۱۸۸ یا بعد از آن (شروع گروه جدول‌ها)',
        sourceNote: undefined,
      };
    }

    if (activeFactor === 'heat') {
      return {
        summaryLine1:
          'بررسی اولیه و مشاهده‌ای ریسک استرس حرارتی HSE شامل عوامل ۶ گانه (دمای هوا، دمای تابشی، سرعت جریان هوا، رطوبت، پوشاک و متابولیسم).',
        summaryLine2:
          'وجود ۳ عامل یا بیشتر با امتیاز > ۱ نشانه احتمال خطر و هر امتیاز منفرد > ۵ (امتیاز ۶) نیازمند ارزیابی فیزیولوژیکی متخصص است.',
        formula: 'Table 8-1 (6 Factors) → Count(Score > 1) ≥ 3  |  Any(Score = 6)',
        sourceChapter: 8,
        sourceSection: 'بخش ۸.۲',
        sourceText: 'منبع: کتاب، فصل ۸، بخش ۸.۲ (جدول ۸-۱ و فهرست وارسی HSE) — ص ۱۷۸ (شروع بخش)',
        sourceNote: undefined,
      };
    }

    return {
      summaryLine1:
        'مقایسه شتاب معادل ۸ ساعته A(8) برای ارتعاش دست-بازو (HAV) و تمام بدن (WBV) با حد اقدام (AL) و حد مجاز (OEL) ثبت‌شده در پایگاه داده.',
      summaryLine2:
        'این مبحث خارج از کتاب مرجع است و ارزیابی عددی تنها پس از ثبت حدود معتبر توسط مدیر سامانه فعال می‌شود.',
      formula: 'Compare A(8) vs [AL, OEL] from PostgreSQL reference_values',
      sourceChapter: 0,
      sourceSection: 'خارج از کتاب',
      sourceText: 'منبع: خارج از کتاب مرجع (جدول مقادیر مرجع مدیر در PostgreSQL)',
      sourceNote: 'شماره فصل ثبتی: ۰ (خارج از کتاب)',
    };
  }, [activeFactor, noiseSubMethod]);

  const noiseResultStatusBadge = useMemo((): { label: string; tone: ModuleBadgeTone } => {
    if (noiseSubMethod === 'wsh_full' && wshFullResult.data) {
      const al = wshFullResult.data.alarpMapping.alarpStatus;
      return {
        label: wshFullResult.data.riskLevel,
        tone: al ? ALARP_STATUS_TONES[al].tone : 'neutral',
      };
    }
    if (noiseSubMethod === 'wsh_short' && wshShortResult.data) {
      if (wshShortResult.data.scenarios.length > 1) {
        return { label: 'دو سناریوی مرزی', tone: 'amber' };
      }
      const sc = wshShortResult.data.scenarios[0];
      const al = sc?.alarpMapping.alarpStatus;
      return {
        label: sc?.riskLevel ?? 'تأییدنشده',
        tone: al ? ALARP_STATUS_TONES[al].tone : 'amber',
      };
    }
    const q = noiseSubMethod === 'qual_4x4' ? qual4Result : qual7Result;
    const al = q.alarpMapping.alarpStatus;
    return {
      label: q.riskLevel,
      tone: al ? ALARP_STATUS_TONES[al].tone : 'amber',
    };
  }, [noiseSubMethod, wshFullResult, wshShortResult, qual4Result, qual7Result]);

  const heatResultStatusBadge = useMemo((): { label: string; tone: ModuleBadgeTone } => {
    if (!heatResult.data) return { label: 'نامعتبر', tone: 'amber' };
    if (heatResult.data.requiresPhysiologicalAssessment) {
      return { label: 'نیازمند ارزیابی متخصص', tone: 'amberStrong' };
    }
    if (heatResult.data.hasHeatStressWarning) {
      return { label: 'احتمال خطر / عدم قطعیت', tone: 'amber' };
    }
    return { label: 'خطر اولیه نشان داده نشد', tone: 'neutral' };
  }, [heatResult]);

  const vibResultStatusBadge = useMemo((): { label: string; tone: ModuleBadgeTone } => {
    if (!vibResult.data) return { label: 'نامعتبر', tone: 'amber' };
    const al = vibResult.data.alarpMapping.alarpStatus;
    return {
      label: vibResult.data.statusLabel,
      tone: al ? ALARP_STATUS_TONES[al].tone : 'amber',
    };
  }, [vibResult]);

  const activeNoiseCitations = useMemo(() => {
    if (noiseSubMethod === 'wsh_full') return wshFullResult.data?.citations ?? [];
    if (noiseSubMethod === 'wsh_short') return wshShortResult.data?.citations ?? [];
    if (noiseSubMethod === 'qual_4x4') return qual4Result.citations;
    return qual7Result.citations;
  }, [noiseSubMethod, wshFullResult, wshShortResult, qual4Result, qual7Result]);

  return (
    <div dir="rtl" className="space-y-4 pb-12 text-right font-normal text-slate-800">
      {/* 1) Compact Header Card (~96px) */}
      <ModuleHeader
        title="ارزیابی ریسک عوامل فیزیکی محیط کار"
        subtitle={headerSubtitle}
        icon={
          activeFactor === 'noise' ? (
            <Volume2 className="w-6 h-6" />
          ) : activeFactor === 'heat' ? (
            <ThermometerSun className="w-6 h-6" />
          ) : (
            <Activity className="w-6 h-6" />
          )
        }
        actions={
          <Badge tone={activeFactor === 'vibration' ? 'amber' : 'neutral'}>
            {activeFactor === 'vibration' ? 'خارج از کتاب · فصل ۰' : 'کتاب مرجع · فصل ۸'}
          </Badge>
        }
      />

      {/* 2) Segmented Tab Bar */}
      <MethodTabs
        tabs={PHYSICAL_TABS}
        activeId={activeFactor}
        onChange={setActiveFactor}
        ariaLabel="روش‌های ارزیابی عوامل فیزیکی"
        idPrefix="tab-physical"
      />

      {/* 3) Method Description Strip */}
      <MethodInfoBar
        summaryLine1={infoMeta.summaryLine1}
        summaryLine2={infoMeta.summaryLine2}
        formula={infoMeta.formula}
        sourceText={infoMeta.sourceText}
        sourceNote={infoMeta.sourceNote}
        onOpenSource={
          onOpenBookSource && infoMeta.sourceChapter > 0
            ? () => onOpenBookSource(infoMeta.sourceChapter, infoMeta.sourceSection)
            : undefined
        }
      />

      {/* =================================================================== */}
      {/* TABPANEL 1: NOISE (CHAPTER 8, SECTION 8.3)                          */}
      {/* =================================================================== */}
      {activeFactor === 'noise' && (
        <div
          role="tabpanel"
          id="panel-physical-noise"
          aria-labelledby="tab-physical-noise"
          className="space-y-4"
        >
          <FieldGroup
            title="انتخاب زیرروش ارزیابی ریسک صدا"
            subtitle="چهار روش مستند کتاب مرجع در فصل ۸، بخش ۸.۳"
          >
            <div
              role="tablist"
              aria-label="زیرروش‌های ارزیابی صدا"
              className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2"
            >
              {NOISE_SUB_METHODS.map((m) => {
                const isSelected = noiseSubMethod === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    role="tab"
                    id={`tab-noise-${m.id}`}
                    aria-selected={isSelected}
                    onClick={() => setNoiseSubMethod(m.id)}
                    className={`p-3 rounded-2xl border text-right transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                      isSelected
                        ? 'bg-amber-500 border-amber-500 text-slate-950 font-bold shadow-sm'
                        : 'bg-white border-slate-200 text-slate-800 hover:bg-amber-50 font-bold'
                    }`}
                  >
                    <div className="text-xs">{m.title}</div>
                    <div
                      className={`text-[11px] font-normal mt-1 ${
                        isSelected ? 'text-slate-900' : 'text-slate-500'
                      }`}
                    >
                      {m.tag}
                    </div>
                  </button>
                );
              })}
            </div>
          </FieldGroup>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            {/* LEFT 2 COLS */}
            <div className="lg:col-span-2 space-y-4">
              {noiseSubMethod === 'wsh_full' && (
                <FieldGroup
                  title="مواجهه کل نوبت کاری (۸ ساعته) — جدول ۸-۱۰"
                  subtitle="مبنای رتبه‌بندی تراز معادل dBA است و دوز٪ صرفاً ورودی اختیاری می‌باشد."
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">
                        تراز معادل مواجهه ۸ ساعته
                      </label>
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          value={wshFullDbaInput}
                          onChange={(e) => setWshFullDbaInput(e.target.value)}
                          dir="ltr"
                          className="w-full p-2 pl-14 rounded-2xl border border-slate-200 bg-slate-50 font-mono font-bold text-left focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                          dBA
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">
                        دوز دریافتی صدا (اختیاری)
                      </label>
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          step="0.1"
                          min={0}
                          placeholder="اختیاری"
                          value={wshFullDoseInput}
                          onChange={(e) => setWshFullDoseInput(e.target.value)}
                          dir="ltr"
                          className="w-full p-2 pl-10 rounded-2xl border border-slate-200 bg-slate-50 font-mono text-left focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                          %
                        </span>
                      </div>
                    </div>
                  </div>

                  {wshFullResult.error && (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-400 text-slate-950 font-bold">
                      {wshFullResult.error}
                    </div>
                  )}

                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate-700 block">
                      جدول ۸-۱۰ — تعیین رتبه ریسک خطر ناشی از صدا برای مواجهه در کل نوبت کاری
                    </span>
                    <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                      <table className="w-full text-[11px]">
                        <thead className="bg-slate-50 text-slate-700 border-b border-slate-200">
                          <tr>
                            <th className="p-2.5 text-right font-bold">عدد ریسک</th>
                            <th className="p-2.5 text-right font-bold">تراز معادل ۸ ساعته (dBA)</th>
                            <th className="p-2.5 text-right font-bold">دوز دریافتی صدا (٪)</th>
                            <th className="p-2.5 text-right font-bold">سطح ریسک</th>
                          </tr>
                        </thead>
                        <tbody>
                          {TABLE_8_10_ROWS.map((row) => {
                            const active = wshFullResult.data?.riskNumber === row.riskNumber;
                            return (
                              <tr
                                key={row.riskNumber}
                                className={`border-b last:border-b-0 ${
                                  active
                                    ? 'bg-amber-100 font-bold text-slate-950'
                                    : 'text-slate-700'
                                }`}
                              >
                                <td className="p-2.5 font-mono">{toFaDigits(row.riskNumber)}</td>
                                <td className="p-2.5">{row.dbaLabel}</td>
                                <td className="p-2.5">{row.doseLabel}</td>
                                <td className="p-2.5">{row.riskLevel}</td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </FieldGroup>
              )}

              {noiseSubMethod === 'wsh_short' && (
                <FieldGroup
                  title="مواجهه کوتاه‌مدت (< ۸ ساعت) — شکل ۸-۲"
                  subtitle="رابطه‌های ۸-۱ و ۸-۲ و جداول ۸-۱۱ تا ۸-۱۴؛ حفاظت شنوایی فردی صرفاً توصیفی است."
                >
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">
                        مدت مواجهه با صدا (جدول ۸-۱۱)
                      </label>
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          step="0.25"
                          min={0}
                          value={wshShortHoursInput}
                          onChange={(e) => setWshShortHoursInput(e.target.value)}
                          dir="ltr"
                          className="w-full p-2 pl-14 rounded-2xl border border-slate-200 bg-slate-50 font-mono font-bold text-left focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                          ساعت
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">
                        میزان صدا در شبکه A (جدول ۸-۱۳)
                      </label>
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          step="0.5"
                          min={0}
                          value={wshShortDbaInput}
                          onChange={(e) => setWshShortDbaInput(e.target.value)}
                          dir="ltr"
                          className="w-full p-2 pl-14 rounded-2xl border border-slate-200 bg-slate-50 font-mono font-bold text-left focus:outline-none focus:ring-2 focus:ring-amber-500"
                        />
                        <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                          dBA
                        </span>
                      </div>
                      <p className="text-[11px] font-normal text-slate-600">
                        مرز از جدول ۸-۱۰ استنباط شد (&lt;۸۰، ۸۰ تا &lt;۸۵، ۸۵ تا &lt;۹۰، ۹۰ تا &lt;۱۰۰، ≥۱۰۰)
                      </p>
                    </div>
                  </div>

                  {wshShortResult.data?.isDurationAtOrAbove8hWarning && (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-slate-900 text-[11px]">
                      توجه: بخش ۸.۳.۳ روش کوتاه‌مدت را برای مواجهه «کمتر از ۸ ساعت» تعریف می‌کند؛ برای
                      مواجهه کل نوبت کاری از روش «کل شیفت (جدول ۸-۱۰)» استفاده کنید.
                    </div>
                  )}

                  {wshShortResult.data?.edrBoundaryStatus === 'unverified_boundary' && (
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-400 space-y-2">
                      <div className="font-bold text-slate-950 flex items-center gap-2">
                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                        <span>
                          تأییدنشده — مدت مواجهه ({toFaDigits(wshShortResult.data.durationHours)} ساعت)
                          دقیقاً روی مرز هم‌پوشان دو بازه در جدول ۸-۱۱ قرار دارد
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => setWshShortEdrBoundaryChoice('both')}
                          className={`px-3 py-1.5 rounded-2xl border text-[11px] font-bold cursor-pointer ${
                            wshShortEdrBoundaryChoice === 'both'
                              ? 'bg-amber-500 text-slate-950 border-amber-500'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                          }`}
                        >
                          محاسبه و نمایش هر دو نتیجه مجاور
                        </button>
                        {wshShortResult.data.edrBoundaryOptions.map((opt) => (
                          <button
                            key={opt.choice}
                            type="button"
                            onClick={() => setWshShortEdrBoundaryChoice(opt.choice)}
                            className={`px-3 py-1.5 rounded-2xl border text-[11px] font-bold cursor-pointer ${
                              wshShortEdrBoundaryChoice === opt.choice
                                ? 'bg-amber-500 text-slate-950 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="space-y-2">
                    <label className="block font-bold text-slate-700">
                      درجه مربوط به کنترل‌های مهندسی صدا (ECR — جدول ۸-۱۲)
                    </label>
                    <div className="space-y-2">
                      {TABLE_8_12_ECR.map((item) => {
                        const selected = wshShortEcr === item.ecr;
                        return (
                          <button
                            key={item.ecr}
                            type="button"
                            onClick={() => setWshShortEcr(item.ecr)}
                            className={`w-full text-right p-3 rounded-2xl border transition-colors flex items-start gap-3 cursor-pointer ${
                              selected
                                ? 'bg-amber-50 border-amber-500 text-slate-950 font-bold'
                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-amber-50 font-normal'
                            }`}
                          >
                            <span
                              className={`font-mono font-bold px-2 py-0.5 rounded-2xl border shrink-0 ${
                                selected
                                  ? 'bg-amber-500 border-amber-500 text-slate-950'
                                  : 'bg-white border-slate-200 text-slate-900'
                              }`}
                            >
                              {toFaDigits(item.ecr)}
                            </span>
                            <span className="leading-relaxed">{item.description}</span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">
                      یادداشت حفاظت شنوایی فردی (اختیاری و صرفاً توصیفی)
                    </label>
                    <input
                      type="text"
                      placeholder="مثال: گوشی توگوشی (Earplug) — بدون اثر عددی در فرمول ECR/RR"
                      value={wshShortHearingNote}
                      onChange={(e) => setWshShortHearingNote(e.target.value)}
                      className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>

                  {wshShortResult.error && (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-400 text-slate-950 font-bold">
                      {wshShortResult.error}
                    </div>
                  )}
                </FieldGroup>
              )}

              {noiseSubMethod === 'qual_4x4' && (
                <FieldGroup
                  title="روش کیفی ارزیابی ریسک صدا — ماتریس ۴×۴"
                  subtitle="جداول ۸-۲ تا ۸-۵ و فلوچارت شکل ۸-۱"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="block font-bold text-slate-700">
                        ۱. ارزش‌گذاری پیامد (جدول ۸-۲)
                      </label>
                      <div className="space-y-2">
                        {NOISE_4X4_CONSEQUENCE_TABLE.map((c) => {
                          const selected = qual4Cons === c.value;
                          return (
                            <button
                              key={c.value}
                              type="button"
                              onClick={() => setQual4Cons(c.value)}
                              className={`w-full text-right p-3 rounded-2xl border transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-amber-50 border-amber-500 text-slate-950 font-bold'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-amber-50'
                              }`}
                            >
                              <div>{c.label}</div>
                              <div className="text-[11px] text-slate-500 font-normal mt-1 leading-relaxed">
                                {c.description}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block font-bold text-slate-700">
                        ۲. ارزش‌گذاری احتمال وقوع (جدول ۸-۳)
                      </label>
                      <div className="space-y-2">
                        {NOISE_4X4_PROBABILITY_TABLE.map((p) => {
                          const selected = qual4Prob === p.value;
                          return (
                            <button
                              key={p.value}
                              type="button"
                              onClick={() => setQual4Prob(p.value)}
                              className={`w-full text-right p-3 rounded-2xl border transition-colors cursor-pointer ${
                                selected
                                  ? 'bg-amber-50 border-amber-500 text-slate-950 font-bold'
                                  : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-amber-50'
                              }`}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span>{p.label}</span>
                                <span className="text-[11px] text-slate-600 font-normal">
                                  {p.exposureLevel}
                                </span>
                              </div>
                              <div className="text-[11px] text-slate-500 font-normal mt-1 leading-relaxed">
                                {p.description}
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate-700 block">
                      ماتریس ۴×۴ (جداول ۸-۴ و ۸-۵ — برای انتخاب سریع روی خانه ماتریس کلیک کنید)
                    </span>
                    <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                      <table className="w-full text-center text-[11px]">
                        <thead className="bg-slate-50 border-b border-slate-200">
                          <tr>
                            <th className="p-2 text-right font-bold">احتمال \ پیامد</th>
                            {NOISE_4X4_CONSEQUENCE_TABLE.map((c) => (
                              <th key={c.value} className="p-2 font-bold">
                                {c.label}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {(['D', 'C', 'B', 'A'] as Noise4x4Probability[]).map((prob) => (
                            <tr key={prob} className="border-b last:border-b-0">
                              <td className="p-2 text-right font-bold bg-slate-50">
                                {NOISE_4X4_PROBABILITY_TABLE.find((p) => p.value === prob)?.label}
                              </td>
                              {([1, 2, 3, 4] as Noise4x4Consequence[]).map((cons) => {
                                const code = `${prob}${cons}`;
                                const cell = NOISE_4X4_LEVEL_MAP[code];
                                const selected = qual4Prob === prob && qual4Cons === cons;
                                const cellTone =
                                  cell.riskLevel === 'پایین'
                                    ? 'bg-white text-slate-800'
                                    : cell.riskLevel === 'متوسط'
                                      ? 'bg-amber-50 text-slate-900'
                                      : 'bg-amber-100 text-slate-950';
                                return (
                                  <td key={code} className="p-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setQual4Prob(prob);
                                        setQual4Cons(cons);
                                      }}
                                      className={`w-full py-2 px-1 rounded-2xl border font-mono cursor-pointer transition-colors ${
                                        selected
                                          ? 'bg-amber-500 text-slate-950 border-slate-900 font-bold'
                                          : `${cellTone} border-slate-200 hover:border-amber-400`
                                      }`}
                                    >
                                      <div>{code}</div>
                                      <div className="text-[11px] font-sans">{cell.riskLevel}</div>
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {qual4Result.requiresAlarpControlCheck && (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="font-bold text-slate-900">
                        کفایت کنترل‌ها تا حد ALARP (مرحله ۳ شکل ۸-۱)
                      </div>
                      <p className="text-[11px] text-slate-600">
                        آیا اقدامات کافی به منظور کاهش ریسک‌های مربوط به صدا تا حد ALARP وجود دارد؟
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {[
                          { key: 'yes' as const, label: 'بلی (مستندسازی و بازنگری)' },
                          { key: 'no' as const, label: 'خیر (تدوین طرح اصلاحی)' },
                        ].map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setQual4AlarpOk(opt.key)}
                            className={`px-4 py-2 rounded-2xl border text-xs font-bold cursor-pointer ${
                              qual4AlarpOk === opt.key
                                ? 'bg-amber-500 text-slate-950 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </FieldGroup>
              )}

              {noiseSubMethod === 'qual_7x7' && (
                <FieldGroup
                  title="روش کیفی ارزیابی ریسک صدا — ماتریس ۷×۷"
                  subtitle="جداول ۸-۶ تا ۸-۹ و فلوچارت شکل ۸-۱"
                >
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-2">
                      <label className="block font-bold text-slate-700">
                        ۱. ارزش‌گذاری پیامد (جدول ۸-۶)
                      </label>
                      <select
                        value={qual7Cons}
                        onChange={(e) => setQual7Cons(Number(e.target.value) as Noise7x7Score)}
                        className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        {NOISE_7X7_CONSEQUENCE_TABLE.map((c) => (
                          <option key={c.value} value={c.value}>
                            امتیاز {toFaDigits(c.value)} — {c.description}
                          </option>
                        ))}
                      </select>
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 leading-relaxed">
                        {
                          NOISE_7X7_CONSEQUENCE_TABLE.find((c) => c.value === qual7Cons)
                            ?.description
                        }
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="block font-bold text-slate-700">
                        ۲. ارزش‌گذاری احتمال وقوع (جدول ۸-۷)
                      </label>
                      <select
                        value={qual7Prob}
                        onChange={(e) => setQual7Prob(Number(e.target.value) as Noise7x7Score)}
                        className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        {NOISE_7X7_PROBABILITY_TABLE.map((p) => (
                          <option key={p.value} value={p.value}>
                            احتمال {p.title}
                          </option>
                        ))}
                      </select>
                      <ul className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 space-y-1 list-disc pr-5">
                        {NOISE_7X7_PROBABILITY_TABLE.find((p) => p.value === qual7Prob)?.bullets.map(
                          (b, idx) => (
                            <li key={idx}>{b}</li>
                          )
                        )}
                      </ul>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <span className="text-[11px] font-bold text-slate-700 block">
                      ماتریس ۷×۷ (جداول ۸-۸ و ۸-۹: ۱-۳ پایین، ۴-۶ متوسط، ۷-۱۵ بالا، ۱۶-۴۹ بسیار بالا)
                    </span>
                    <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                      <table className="w-full text-center text-[11px]">
                        <thead className="bg-slate-50 border-b border-slate-200">
                          <tr>
                            <th className="p-2 font-bold">احتمال \ پیامد</th>
                            {([1, 2, 3, 4, 5, 6, 7] as Noise7x7Score[]).map((c) => (
                              <th key={c} className="p-2 font-mono font-bold">
                                {toFaDigits(c)}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {([7, 6, 5, 4, 3, 2, 1] as Noise7x7Score[]).map((p) => (
                            <tr key={p} className="border-b last:border-b-0">
                              <td className="p-2 font-bold bg-slate-50 font-mono">
                                {toFaDigits(p)}
                              </td>
                              {([1, 2, 3, 4, 5, 6, 7] as Noise7x7Score[]).map((c) => {
                                const prod = p * c;
                                const selected = qual7Prob === p && qual7Cons === c;
                                const tone =
                                  prod <= 3
                                    ? 'bg-white text-slate-800'
                                    : prod <= 6
                                      ? 'bg-slate-100 text-slate-900'
                                      : prod <= 15
                                        ? 'bg-amber-50 text-slate-900'
                                        : 'bg-amber-100 text-slate-950';
                                return (
                                  <td key={c} className="p-1">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setQual7Prob(p);
                                        setQual7Cons(c);
                                      }}
                                      className={`w-full py-1.5 rounded-2xl border font-mono cursor-pointer ${
                                        selected
                                          ? 'bg-amber-500 text-slate-950 border-slate-900 font-bold'
                                          : `${tone} border-slate-200 hover:border-amber-400`
                                      }`}
                                    >
                                      {toFaDigits(prod)}
                                    </button>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {qual7Result.requiresAlarpControlCheck && (
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                      <div className="font-bold text-slate-900">
                        کفایت کنترل‌ها تا حد ALARP (مرحله ۳ شکل ۸-۱)
                      </div>
                      <p className="text-[11px] text-slate-600">
                        آیا اقدامات کافی به منظور کاهش ریسک‌های مربوط به صدا تا حد ALARP وجود دارد؟
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {[
                          { key: 'yes' as const, label: 'بلی (مستندسازی و بازنگری)' },
                          { key: 'no' as const, label: 'خیر (تدوین طرح اصلاحی)' },
                        ].map((opt) => (
                          <button
                            key={opt.key}
                            type="button"
                            onClick={() => setQual7AlarpOk(opt.key)}
                            className={`px-4 py-2 rounded-2xl border text-xs font-bold cursor-pointer ${
                              qual7AlarpOk === opt.key
                                ? 'bg-amber-500 text-slate-950 border-amber-500'
                                : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </FieldGroup>
              )}
            </div>

            {/* RIGHT STICKY RESULT CARD (NOISE) */}
            <ResultCard
              title="نتیجه ارزیابی ریسک صدا"
              statusBadge={noiseResultStatusBadge}
              citations={activeNoiseCitations}
              onAiCopilot={() =>
                onOpenAICopilot({
                  hazardCategory: 'physical',
                  chapterNumber: 8,
                  noiseSubMethod,
                })
              }
              aiCopilotLabel="مشاور هوشمند"
              toFaDigits={toFaDigits}
            >
              {noiseSubMethod === 'wsh_full' && wshFullResult.data && (
                <div className="space-y-3">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-1">
                    <span className="text-[11px] text-slate-600 block">عدد ریسک (جدول ۸-۱۰)</span>
                    <span className="text-3xl font-bold font-mono text-slate-950 block tabular-nums">
                      {toFaDigits(wshFullResult.data.riskNumber)}
                    </span>
                    <span className="text-xs font-bold text-slate-800 block">
                      {wshFullResult.data.riskLevel}
                    </span>
                    <span className="text-[11px] text-slate-500 block">
                      بازه dBA: {wshFullResult.data.dbaBandLabel}
                    </span>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 leading-relaxed">
                    {wshFullResult.data.doseEvaluation.note}
                  </div>

                  {wshFullResult.data.alarpMapping.alarpStatus && (
                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-500 block">
                        {APP_INTERNAL_ALARP_BADGE}
                      </span>
                      <div
                        className={`p-3 rounded-2xl border text-center font-bold ${
                          ALARP_STATUS_TONES[wshFullResult.data.alarpMapping.alarpStatus].boxClass
                        }`}
                      >
                        وضعیت ALARP: {wshFullResult.data.alarpMapping.alarpStatus}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {noiseSubMethod === 'wsh_short' && wshShortResult.data && (
                <div className="space-y-3">
                  <div className="text-[11px] text-slate-700 bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-1">
                    <div>
                      شدت پیامد (SR جدول ۸-۱۳):{' '}
                      <span className="font-mono font-bold">
                        {toFaDigits(wshShortResult.data.sr)}
                      </span>{' '}
                      <span className="text-slate-500">({wshShortResult.data.srInferredNote})</span>
                    </div>
                    <div>
                      کنترل مهندسی (ECR جدول ۸-۱۲):{' '}
                      <span className="font-mono font-bold">
                        {toFaDigits(wshShortResult.data.ecr)}
                      </span>
                    </div>
                  </div>

                  {wshShortResult.data.scenarios.map((sc, idx) => (
                    <div
                      key={`${sc.edr}-${idx}`}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3"
                    >
                      <div className="flex items-center justify-between border-b border-slate-200 pb-2">
                        <span className="font-bold text-slate-900">
                          {wshShortResult.data!.scenarios.length > 1
                            ? `حالت ${toFaDigits(idx + 1)} (${sc.edrLabel})`
                            : `مدت مواجهه: ${sc.edrLabel}`}
                        </span>
                        <span className="font-mono text-[11px] text-slate-600 tabular-nums">
                          EDR={toFaDigits(sc.edr)} | ER={toFaDigits(sc.er)}
                        </span>
                      </div>

                      <div className="text-center space-y-1">
                        <div className="text-[11px] text-slate-500">
                          RR = √(ER × SR) (رابطه ۸-۲)
                        </div>
                        <div className="text-2xl font-bold font-mono text-slate-950 tabular-nums">
                          {sc.rrRounded !== null
                            ? `${toFaDigits(sc.rrOneDecimal)} ≅ ${toFaDigits(sc.rrRounded)}`
                            : `${toFaDigits(sc.rrExact.toFixed(2))} (تأییدنشده)`}
                        </div>
                        <div className="text-xs font-bold text-slate-800">{sc.riskLevel}</div>
                      </div>

                      {sc.alarpMapping.alarpStatus && (
                        <div className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-500 block">
                            {APP_INTERNAL_ALARP_BADGE}
                          </span>
                          <div
                            className={`p-2 rounded-2xl border text-center font-bold ${
                              ALARP_STATUS_TONES[sc.alarpMapping.alarpStatus].boxClass
                            }`}
                          >
                            {sc.alarpMapping.alarpStatus}
                          </div>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {(noiseSubMethod === 'qual_4x4' || noiseSubMethod === 'qual_7x7') && (
                <div className="space-y-3">
                  {(() => {
                    const q = noiseSubMethod === 'qual_4x4' ? qual4Result : qual7Result;
                    return (
                      <>
                        <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-1">
                          <span className="text-[11px] text-slate-600 block">
                            {noiseSubMethod === 'qual_4x4'
                              ? 'کد ریسک (جداول ۸-۴ و ۸-۵)'
                              : 'نمره ریسک (جداول ۸-۸ و ۸-۹)'}
                          </span>
                          <span className="text-3xl font-bold font-mono text-slate-950 block tabular-nums">
                            {toFaDigits(q.cellOrScore)}
                          </span>
                          <span className="text-xs font-bold text-slate-800 block">
                            سطح ریسک: {q.riskLevel}
                          </span>
                        </div>

                        <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 leading-relaxed">
                          {q.bookActionText}
                        </div>

                        <div className="space-y-1">
                          <span className="text-[11px] font-bold text-slate-500 block">
                            {APP_INTERNAL_ALARP_BADGE}
                          </span>
                          {q.alarpMapping.alarpStatus ? (
                            <div
                              className={`p-3 rounded-2xl border text-center font-bold ${
                                ALARP_STATUS_TONES[q.alarpMapping.alarpStatus].boxClass
                              }`}
                            >
                              وضعیت ALARP: {q.alarpMapping.alarpStatus}
                            </div>
                          ) : (
                            <div className="p-3 rounded-2xl border border-amber-400 bg-amber-50 text-slate-950 text-center font-bold">
                              وضعیت «کفایت کنترل‌ها تا حد ALARP» را انتخاب کنید
                            </div>
                          )}
                        </div>
                      </>
                    );
                  })()}
                </div>
              )}
            </ResultCard>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TABPANEL 2: HEAT STRESS HSE CHECKLIST (CHAPTER 8, SECTION 8.2)      */}
      {/* =================================================================== */}
      {activeFactor === 'heat' && (
        <div
          role="tabpanel"
          id="panel-physical-heat"
          aria-labelledby="tab-physical-heat"
          className="space-y-4"
        >
          <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-slate-950 text-xs flex items-start gap-3 shadow-sm">
            <ShieldAlert className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <div className="font-bold">هشدار الزامی بخش (ب) چک‌لیست HSE (فصل ۸، بخش ۸.۲)</div>
              <p className="font-normal text-slate-800">{HEAT_MEDICAL_DISCLAIMER}</p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 space-y-4">
              <FieldGroup
                title="ارزیابی مشاهده‌ای و کیفی عوامل شش‌گانه استرس حرارتی + جدول ۸-۱"
                subtitle="خانه‌های تیره در جدول ۸-۱ غیرقابل انتخاب هستند."
                headerExtra={
                  <button
                    type="button"
                    onClick={() => setHeatShowPartAB((v) => !v)}
                    className="px-3 py-2 rounded-2xl border border-slate-200 bg-white hover:bg-amber-50 text-slate-800 font-bold text-[11px] cursor-pointer transition-colors"
                  >
                    {heatShowPartAB
                      ? 'بستن بخش‌های تکمیلی'
                      : 'اطلاعات تکمیلی بخش‌های (الف)، (ب) و (ج)'}
                  </button>
                }
              >
                {heatShowPartAB && (
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-4 text-[11px]">
                    <div className="font-bold text-slate-900">(الف) مشخصات فردی کارگر و اطلاعات شغلی</div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">سن و جنسیت کارگر</label>
                        <input
                          type="text"
                          value={heatPartA.ageSex}
                          onChange={(e) => setHeatPartA({ ...heatPartA, ageSex: e.target.value })}
                          placeholder="مثال: ۳۴ سال / مرد"
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">تطابق با محیط گرم</label>
                        <select
                          value={heatPartA.acclimatized}
                          onChange={(e) =>
                            setHeatPartA({ ...heatPartA, acclimatized: e.target.value })
                          }
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                        >
                          <option value="نامشخص">نامشخص</option>
                          <option value="بلی">بلی</option>
                          <option value="خیر">خیر</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">آموزش کار در محیط گرم</label>
                        <select
                          value={heatPartA.trained}
                          onChange={(e) => setHeatPartA({ ...heatPartA, trained: e.target.value })}
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                        >
                          <option value="نامشخص">نامشخص</option>
                          <option value="بلی">بلی</option>
                          <option value="خیر">خیر</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">
                          مدت کار بدون استراحت (دقیقه)
                        </label>
                        <input
                          type="text"
                          value={heatPartA.continuousMinutes}
                          onChange={(e) =>
                            setHeatPartA({ ...heatPartA, continuousMinutes: e.target.value })
                          }
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">تناوب انجام کار</label>
                        <select
                          value={heatPartA.frequency}
                          onChange={(e) =>
                            setHeatPartA({ ...heatPartA, frequency: e.target.value })
                          }
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                        >
                          <option value="روزانه">روزانه</option>
                          <option value="به ندرت">به ندرت</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">شرایط آب و هوای بیرون</label>
                        <input
                          type="text"
                          value={heatPartA.outdoorWeather}
                          onChange={(e) =>
                            setHeatPartA({ ...heatPartA, outdoorWeather: e.target.value })
                          }
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                        />
                      </div>
                    </div>

                    <div className="font-bold text-slate-900 pt-2 border-t border-slate-200">
                      (ب) عوامل ریسک فردی و غربالگری پزشکی
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">
                          دسترسی به نتایج معاینات پزشکی
                        </label>
                        <select
                          value={heatPartB.medicalExamAvailable}
                          onChange={(e) =>
                            setHeatPartB({ ...heatPartB, medicalExamAvailable: e.target.value })
                          }
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                        >
                          <option value="نامشخص">نامشخص</option>
                          <option value="بلی">بلی</option>
                          <option value="خیر">خیر</option>
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">آخرین غربالگری پزشکی</label>
                        <input
                          type="text"
                          value={heatPartB.lastScreeningDate}
                          onChange={(e) =>
                            setHeatPartB({ ...heatPartB, lastScreeningDate: e.target.value })
                          }
                          placeholder="۱۴۰۵/۰۳/۱۰"
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-mono"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="block text-slate-700 font-bold">غربالگری بعدی</label>
                        <input
                          type="text"
                          value={heatPartB.nextScreeningDate}
                          onChange={(e) =>
                            setHeatPartB({ ...heatPartB, nextScreeningDate: e.target.value })
                          }
                          placeholder="۱۴۰۶/۰۳/۱۰"
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-mono"
                        />
                      </div>
                    </div>

                    <div className="font-bold text-slate-900 pt-2 border-t border-slate-200">
                      (ج) سؤالات راهنمای شناسایی خطر استرس حرارتی
                    </div>
                    <div className="space-y-2">
                      {HEAT_HAZARD_SCREENING_ITEMS.map((item) => (
                        <label
                          key={item.key}
                          className="flex items-start gap-2 p-2.5 rounded-2xl bg-white border border-slate-200 cursor-pointer"
                        >
                          <input
                            type="checkbox"
                            checked={Boolean(heatScreeningNotes[item.key])}
                            onChange={(e) =>
                              setHeatScreeningNotes((prev) => ({
                                ...prev,
                                [item.key]: e.target.checked,
                              }))
                            }
                            className="mt-1"
                          />
                          <div>
                            <span className="font-bold text-slate-800">{item.factorLabel}: </span>
                            <span className="text-slate-600">{item.guideQuestions}</span>
                          </div>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                <div className="space-y-3">
                  {HEAT_FACTOR_SPECS.map((factor) => {
                    const selectedScore = heatSelections[factor.key];
                    return (
                      <div
                        key={factor.key}
                        className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2"
                      >
                        <div className="flex items-center justify-between flex-wrap gap-2">
                          <span className="font-bold text-slate-900">{factor.title}</span>
                          <Badge tone={selectedScore === 6 ? 'amberStrong' : 'neutral'}>
                            {selectedScore === 'unknown'
                              ? 'نمی‌دانم (—)'
                              : `امتیاز: ${toFaDigits(selectedScore)}`}
                          </Badge>
                        </div>
                        <p className="text-[11px] font-normal text-slate-600">{factor.guidance}</p>

                        <select
                          value={String(selectedScore)}
                          onChange={(e) => {
                            const raw = e.target.value;
                            const val: HeatScoreValue =
                              raw === 'unknown' ? 'unknown' : (Number(raw) as HeatScoreValue);
                            setHeatSelections((prev) => ({ ...prev, [factor.key]: val }));
                          }}
                          className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                        >
                          {factor.options.map((opt) => (
                            <option key={String(opt.score)} value={String(opt.score)}>
                              {opt.score === 'unknown'
                                ? `— | ${opt.label}`
                                : `امتیاز ${toFaDigits(opt.score)} | ${opt.label}`}
                            </option>
                          ))}
                        </select>
                      </div>
                    );
                  })}
                </div>

                {/* Table 8-1 Interactive 6x10 Matrix */}
                <div className="space-y-2">
                  <span className="text-[11px] font-bold text-slate-700 block">
                    جدول ۸-۱ — ماتریس ارزیابی کیفی ریسک استرس حرارتی (خانه‌های تیره غیرقابل انتخاب هستند)
                  </span>
                  <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                    <table className="w-full text-center text-[11px]">
                      <thead className="bg-slate-50 border-b border-slate-200">
                        <tr>
                          <th className="p-2 text-right font-bold">عوامل خطر \ امتیازات</th>
                          {TABLE_8_1_SCORE_COLUMNS.map((col) => (
                            <th key={col} className="p-2 font-mono font-bold">
                              {toFaDigits(col)}
                            </th>
                          ))}
                          <th className="p-2 font-bold">نمی‌دانم</th>
                        </tr>
                      </thead>
                      <tbody>
                        {HEAT_FACTOR_SPECS.map((factor) => (
                          <tr key={factor.key} className="border-b last:border-b-0">
                            <td className="p-2 text-right font-bold bg-slate-50 whitespace-nowrap">
                              {factor.title}
                            </td>
                            {TABLE_8_1_SCORE_COLUMNS.map((col) => {
                              const allowed = isAllowedHeatTable8_1Score(factor.key, col);
                              const isSelected = heatSelections[factor.key] === col;
                              if (!allowed) {
                                return (
                                  <td
                                    key={col}
                                    className="p-1 bg-slate-800 border border-slate-700"
                                    title="غیرقابل انتخاب در جدول ۸-۱"
                                  >
                                    <span className="sr-only">غیرقابل انتخاب</span>
                                  </td>
                                );
                              }
                              return (
                                <td key={col} className="p-1">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setHeatSelections((prev) => ({ ...prev, [factor.key]: col }))
                                    }
                                    className={`w-full py-1.5 rounded-2xl border font-mono cursor-pointer transition-colors ${
                                      isSelected
                                        ? 'bg-amber-500 text-slate-950 border-slate-900 font-bold'
                                        : 'bg-white text-slate-800 border-slate-200 hover:bg-amber-50'
                                    }`}
                                  >
                                    {toFaDigits(col)}
                                  </button>
                                </td>
                              );
                            })}
                            <td className="p-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setHeatSelections((prev) => ({
                                    ...prev,
                                    [factor.key]: 'unknown',
                                  }))
                                }
                                className={`w-full py-1.5 px-2 rounded-2xl border cursor-pointer ${
                                  heatSelections[factor.key] === 'unknown'
                                    ? 'bg-amber-500 text-slate-950 border-slate-900 font-bold'
                                    : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                                }`}
                              >
                                —
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                {/* Optional WBGT Note Field */}
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">
                    دمای WBGT اندازه‌گیری‌شده (اختیاری — صرفاً یادداشت بدون آستانه قضاوت)
                  </label>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      step="0.1"
                      placeholder="اختیاری (مثال: ۳۱.۵)"
                      value={heatWbgtOptionalNote}
                      onChange={(e) => setHeatWbgtOptionalNote(e.target.value)}
                      dir="ltr"
                      className="w-full p-2 pl-12 rounded-2xl border border-slate-200 bg-slate-50 font-mono text-left focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                    <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                      °C
                    </span>
                  </div>
                </div>
              </FieldGroup>
            </div>

            {/* RIGHT STICKY RESULT CARD (HEAT STRESS) */}
            <ResultCard
              title={heatResult.data ? heatResult.data.interpretationLabel : 'تفسیر'}
              statusBadge={heatResultStatusBadge}
              citations={heatResult.data?.citations ?? []}
              onAiCopilot={() =>
                onOpenAICopilot({
                  hazardCategory: 'physical',
                  chapterNumber: 8,
                  factor: 'heat_stress_hse',
                  selections: heatSelections,
                })
              }
              aiCopilotLabel="مشاور هوشمند"
              toFaDigits={toFaDigits}
            >
              {heatResult.error ? (
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-400 text-slate-950 font-bold">
                  {heatResult.error}
                </div>
              ) : (
                heatResult.data && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-3 gap-2 text-center">
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                        <span className="text-[11px] text-slate-500 block">عوامل &gt; ۱</span>
                        <span className="text-lg font-bold font-mono text-slate-950 tabular-nums">
                          {toFaDigits(heatResult.data.factorsAboveOne.length)}
                        </span>
                      </div>
                      <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300">
                        <span className="text-[11px] text-slate-700 block">امتیاز ۶ (&gt;۵)</span>
                        <span className="text-lg font-bold font-mono text-slate-950 tabular-nums">
                          {toFaDigits(heatResult.data.factorsAboveFive.length)}
                        </span>
                      </div>
                      <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                        <span className="text-[11px] text-slate-500 block">نمی‌دانم</span>
                        <span className="text-lg font-bold font-mono text-slate-950 tabular-nums">
                          {toFaDigits(heatResult.data.unknownFactors.length)}
                        </span>
                      </div>
                    </div>

                    <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
                      <div className="font-bold text-slate-900">
                        {heatResult.data.interpretationLabel} (طبق متن بخش ۸.۲ کتاب)
                      </div>
                      <ul className="space-y-1.5 text-[11px] text-slate-800 leading-relaxed list-disc pr-4">
                        {heatResult.data.interpretationFindings.map((line, i) => (
                          <li key={i}>{line}</li>
                        ))}
                      </ul>
                    </div>

                    {heatResult.data.alarpMapping.alarpStatus && (
                      <div className="space-y-1">
                        <span className="text-[11px] font-bold text-slate-500 block">
                          {APP_INTERNAL_ALARP_BADGE}
                        </span>
                        <div
                          className={`p-3 rounded-2xl border text-center font-bold ${
                            ALARP_STATUS_TONES[heatResult.data.alarpMapping.alarpStatus].boxClass
                          }`}
                        >
                          وضعیت ALARP: {heatResult.data.alarpMapping.alarpStatus}
                        </div>
                      </div>
                    )}
                  </div>
                )
              )}
            </ResultCard>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TABPANEL 3: VIBRATION (OUTSIDE BOOK, chapterNumber = 0)             */}
      {/* =================================================================== */}
      {activeFactor === 'vibration' && (
        <div
          role="tabpanel"
          id="panel-physical-vibration"
          aria-labelledby="tab-physical-vibration"
          className="space-y-4"
        >
          <div className="p-4 rounded-2xl bg-slate-100 border border-slate-200 text-slate-900 text-xs flex items-start gap-3 shadow-sm">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-1 leading-relaxed">
              <div className="font-bold">ماژول خارج از کتاب مرجع (شماره فصل: ۰)</div>
              <p className="font-normal text-slate-700">
                مبحث ارتعاش دست-بازو (HAV) و تمام بدن (WBV) در کتاب مرجع دکتر جهانگیری (فصل ۸) پوشش
                داده نشده است. هیچ حد آستانه پیش‌فرضی در کد یا حافظه مرورگر وجود ندارد و ارزیابی صرفاً
                بر پایه جدول «مقادیر مرجع» تأییدشده توسط مدیر سامانه در پایگاه داده PostgreSQL انجام
                می‌شود.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
            <div className="lg:col-span-2 space-y-4">
              <FieldGroup title="سنجش مواجهه با ارتعاش شغلی A(8)">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">نوع مواجهه ارتعاش</label>
                    <div className="grid grid-cols-2 gap-2">
                      {[
                        { id: 'HAV' as const, label: 'دست-بازو (HAV)' },
                        { id: 'WBV' as const, label: 'تمام بدن (WBV)' },
                      ].map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setVibFactorType(opt.id)}
                          className={`p-2 rounded-2xl border text-xs font-bold cursor-pointer transition-colors ${
                            vibFactorType === opt.id
                              ? 'bg-amber-500 text-slate-950 border-amber-500'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">شتاب معادل ۸ ساعته A(8)</label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        step="0.01"
                        min={0}
                        value={vibMeasuredInput}
                        onChange={(e) => setVibMeasuredInput(e.target.value)}
                        dir="ltr"
                        className="w-full p-2 pl-14 rounded-2xl border border-slate-200 bg-slate-50 font-mono font-bold text-left focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <span
                        dir="ltr"
                        className="absolute left-3 text-[11px] text-slate-500 pointer-events-none"
                      >
                        {activeVibRef?.unit || 'm/s²'}
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">مدت مواجهه روزانه</label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        step="0.25"
                        min={0}
                        value={vibDurationInput}
                        onChange={(e) => setVibDurationInput(e.target.value)}
                        dir="ltr"
                        className="w-full p-2 pl-14 rounded-2xl border border-slate-200 bg-slate-50 font-mono text-left focus:outline-none focus:ring-2 focus:ring-amber-500"
                      />
                      <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                        ساعت
                      </span>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">
                      ابزار یا ماشین مولد ارتعاش
                    </label>
                    <input
                      type="text"
                      value={vibToolName}
                      onChange={(e) => setVibToolName(e.target.value)}
                      className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500"
                    />
                  </div>
                </div>
              </FieldGroup>

              <FieldGroup
                title="جدول مقادیر مرجع ارتعاش (پایگاه داده PostgreSQL)"
                subtitle={
                  isAdmin
                    ? 'به عنوان مدیر سامانه می‌توانید حدود AL و OEL را همراه با منبع معتبر ثبت یا ویرایش کنید.'
                    : 'مشاهده مقادیر مرجع (ویرایش صرفاً برای مدیر سامانه مجاز است).'
                }
                headerExtra={
                  !isAdmin ? (
                    <Badge tone="neutral" icon={<Lock className="w-3.5 h-3.5" />}>
                      فقط‌خواندنی
                    </Badge>
                  ) : undefined
                }
              >
                {vibRefsError && (
                  <div className="p-3 rounded-2xl bg-amber-50 border border-amber-400 text-slate-950 font-bold">
                    {vibRefsError}
                  </div>
                )}

                {refActionMessage && (
                  <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-slate-950 font-bold">
                    {refActionMessage}
                  </div>
                )}

                <div className="overflow-x-auto border border-slate-200 rounded-2xl">
                  <table className="w-full text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-700">
                      <tr>
                        <th className="p-2.5 text-right font-bold">نوع</th>
                        <th className="p-2.5 text-right font-bold">حد اقدام (AL)</th>
                        <th className="p-2.5 text-right font-bold">حد مجاز (OEL)</th>
                        <th className="p-2.5 text-right font-bold">واحد</th>
                        <th className="p-2.5 text-right font-bold">منبع / وضعیت</th>
                        <th className="p-2.5 text-right font-bold">تاریخ / تأییدکننده</th>
                        {isAdmin && <th className="p-2.5 text-center font-bold">عملیات</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {vibRefsLoading ? (
                        <tr>
                          <td colSpan={isAdmin ? 7 : 6} className="p-4 text-center text-slate-500">
                            در حال بارگذاری از پایگاه داده...
                          </td>
                        </tr>
                      ) : (
                        vibRefs.map((rv) => (
                          <tr
                            key={rv.id}
                            className={`border-b last:border-b-0 ${
                              rv.factorType === vibFactorType ? 'bg-amber-50' : ''
                            }`}
                          >
                            <td className="p-2.5 font-bold text-slate-900">{rv.factorType}</td>
                            <td className="p-2.5 font-mono tabular-nums">
                              {rv.actionLimit !== null ? toFaDigits(rv.actionLimit) : 'تأییدنشده'}
                            </td>
                            <td className="p-2.5 font-mono tabular-nums">
                              {rv.oel !== null ? toFaDigits(rv.oel) : 'تأییدنشده'}
                            </td>
                            <td className="p-2.5 font-mono">{rv.unit}</td>
                            <td className="p-2.5">
                              <div className="font-bold text-slate-900">
                                {rv.status === 'admin_verified' ? 'تأییدشده توسط مدیر' : 'تأییدنشده'}
                              </div>
                              <div className="text-[11px] font-normal text-slate-500">
                                {rv.source}
                              </div>
                            </td>
                            <td className="p-2.5 text-[11px] text-slate-600">
                              <div>{rv.approvedDate || '—'}</div>
                              <div>{rv.approvedBy || '—'}</div>
                            </td>
                            {isAdmin && (
                              <td className="p-2.5 text-center">
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => startEditVibRef(rv)}
                                    className="px-2.5 py-1 rounded-2xl bg-white border border-slate-200 hover:bg-amber-50 text-slate-800 font-bold cursor-pointer inline-flex items-center gap-1"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>ویرایش</span>
                                  </button>
                                  {rv.status === 'admin_verified' && (
                                    <button
                                      type="button"
                                      disabled={refSaving}
                                      onClick={() => void handleResetVibRef(rv)}
                                      className="p-1.5 rounded-2xl bg-white border border-slate-200 hover:bg-amber-50 text-slate-800 cursor-pointer"
                                      title="بازگردانی به تأییدنشده"
                                    >
                                      <RotateCcw className="w-3 h-3" />
                                    </button>
                                  )}
                                </div>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>

                {isAdmin && editingRefId && (
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                    {(() => {
                      const target = vibRefs.find((r) => r.id === editingRefId);
                      if (!target) return null;
                      return (
                        <>
                          <div className="font-bold text-slate-900">
                            ویرایش مقدار مرجع {target.title}
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                            <div className="space-y-1">
                              <label className="block text-slate-700 font-bold">حد اقدام (AL)</label>
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                value={refFormAl}
                                onChange={(e) => setRefFormAl(e.target.value)}
                                dir="ltr"
                                className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-mono text-left"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-slate-700 font-bold">
                                حد مجاز (OEL)
                              </label>
                              <input
                                type="number"
                                step="0.01"
                                min={0}
                                value={refFormOel}
                                onChange={(e) => setRefFormOel(e.target.value)}
                                dir="ltr"
                                className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-mono text-left"
                              />
                            </div>
                            <div className="space-y-1">
                              <label className="block text-slate-700 font-bold">واحد</label>
                              <input
                                type="text"
                                value={refFormUnit}
                                onChange={(e) => setRefFormUnit(e.target.value)}
                                dir="ltr"
                                className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-mono text-left"
                              />
                            </div>
                          </div>
                          <div className="space-y-1">
                            <label className="block text-slate-700 font-bold">
                              منبع علمی / استاندارد مرجع (الزامی)
                            </label>
                            <input
                              type="text"
                              placeholder="مثال: حدود تماس شغلی وزارت بهداشت / ISO 5349"
                              value={refFormSource}
                              onChange={(e) => setRefFormSource(e.target.value)}
                              className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="block text-slate-700 font-bold">توضیحات</label>
                            <input
                              type="text"
                              value={refFormNotes}
                              onChange={(e) => setRefFormNotes(e.target.value)}
                              className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                            />
                          </div>
                          <div className="flex justify-end gap-2">
                            <button
                              type="button"
                              onClick={() => setEditingRefId(null)}
                              className="px-4 py-2 rounded-2xl border border-slate-200 bg-white text-slate-700 font-bold cursor-pointer hover:bg-slate-100"
                            >
                              انصراف
                            </button>
                            <button
                              type="button"
                              disabled={refSaving}
                              onClick={() => void handleSaveVibRef(target)}
                              className="px-4 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer"
                            >
                              {refSaving ? 'در حال ذخیره...' : 'ذخیره در پایگاه داده'}
                            </button>
                          </div>
                        </>
                      );
                    })()}
                  </div>
                )}
              </FieldGroup>
            </div>

            {/* RIGHT STICKY RESULT CARD (VIBRATION) */}
            <ResultCard
              title={`نتیجه ارزیابی ارتعاش (${vibFactorType})`}
              statusBadge={vibResultStatusBadge}
              citations={vibResult.data?.citations ?? []}
              onAiCopilot={() =>
                onOpenAICopilot({
                  hazardCategory: 'physical',
                  chapterNumber: 0,
                  outsideBook: true,
                  factorType: vibFactorType,
                  measuredA8Ms2: vibMeasuredInput,
                })
              }
              aiCopilotLabel="مشاور هوشمند"
              toFaDigits={toFaDigits}
            >
              {vibResult.error ? (
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-400 text-slate-950 font-bold">
                  {vibResult.error}
                </div>
              ) : (
                vibResult.data && (
                  <div className="space-y-3">
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-1">
                      <span className="text-[11px] text-slate-600 block">
                        مقدار شتاب معادل ۸ ساعته A(8)
                      </span>
                      <span className="text-2xl font-bold font-mono text-slate-950 block tabular-nums">
                        {vibResult.data.measuredA8Ms2 !== null
                          ? `${toFaDigits(vibResult.data.measuredA8Ms2)} ${activeVibRef?.unit || 'm/s²'}`
                          : '—'}
                      </span>
                      <span className="text-xs font-bold text-slate-800 block">
                        {vibResult.data.statusLabel}
                      </span>
                    </div>

                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-700 leading-relaxed space-y-1">
                      <div>
                        <span className="font-bold text-slate-900">وضعیت:</span>{' '}
                        {vibResult.data.riskLevel}
                      </div>
                      <div>
                        <span className="font-bold text-slate-900">اقدام توصیه‌شده:</span>{' '}
                        {vibResult.data.actionPriority}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[11px] font-bold text-slate-500 block">
                        {APP_INTERNAL_ALARP_BADGE}
                      </span>
                      {vibResult.data.alarpMapping.alarpStatus ? (
                        <div
                          className={`p-3 rounded-2xl border text-center font-bold ${
                            ALARP_STATUS_TONES[vibResult.data.alarpMapping.alarpStatus].boxClass
                          }`}
                        >
                          وضعیت ALARP: {vibResult.data.alarpMapping.alarpStatus}
                        </div>
                      ) : (
                        <div className="p-3 rounded-2xl border border-amber-300 bg-amber-50 text-slate-900 text-center font-bold">
                          {vibResult.data.alarpMapping.explanation}
                        </div>
                      )}
                    </div>
                  </div>
                )
              )}
            </ResultCard>
          </div>
        </div>
      )}
    </div>
  );
};
