import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  CheckCircle2,
  FlaskConical,
  Lock,
  Plus,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { AssessmentRecord, AuthUser } from '../types';
import { getStoredSession } from '../services/authService';
import { MethodInfoBar, MethodTabs, ModuleHeader, type MethodTabItem } from './module';
import {
  BookCitation,
  CH5_SCENARIO_DEFAULTS,
  COSHH_CONTROL_APPROACH_DESCRIPTIONS,
  COSHH_TABLE_4_1_BANDS,
  Ch5ExposureParams,
  Ch5ExposureScenario,
  Ch5SubstanceInput,
  ConcentrationUnit,
  CoshhExclusionReason,
  CoshhHazardBand,
  CoshhPhysicalState,
  CoshhReleaseLevel,
  CoshhScaleOfUse,
  DEFAULT_MDOSH_RR_THRESHOLDS,
  DEFAULT_TOXICITY_REFERENCES,
  MDOSH_TABLE_3_1_INHALATION_RULES,
  MdoshControlAdequacy,
  MdoshGhsAmbiguityClass,
  MdoshHCodeEntry,
  MdoshQualErInput,
  MdoshReleaseMethod,
  MdoshRiskLevelSelection,
  MdoshRrThresholdsConfig,
  QualitativeLevel3,
  ToxicityReferenceEntry,
  VerificationStatus,
  calculateCoshhControlBand,
  calculateMdoshInhalationRisk,
  calculateQuantitativeChemicalRisk,
} from '../services/chemicalRiskCalculators';

interface ChemicalRiskHubProps {
  onSaveRecord?: (record: Omit<AssessmentRecord, 'id' | 'createdAt'>) => void;
  onOpenAICopilot: (prefill: any) => void;
  onOpenBookSource?: (chapter: number, section: string) => void;
  currentUser?: AuthUser | null;
}

type MethodTabId = 'quantitative_ch5' | 'mdosh_ch3' | 'coshh_ch4';

const STORAGE_KEY_TOXICITY = 'petrohra_chemical_toxicity_refs_v1';
const STORAGE_KEY_RR_THRESHOLDS = 'petrohra_mdosh_rr_thresholds_v1';

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

function toFaDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

function formatSciAscii(val: number | null): string {
  if (val === null || !Number.isFinite(val)) return '—';
  if (val === 0) return '0';
  if (Math.abs(val) >= 0.01 && Math.abs(val) < 10000) {
    return Number(val.toPrecision(3)).toString();
  }
  return val.toExponential(2);
}

const FaSciValue: React.FC<{ value: number | null; unit?: string }> = ({ value, unit }) => {
  if (value === null || !Number.isFinite(value)) {
    return <span>—</span>;
  }
  if (value === 0) {
    return (
      <span dir="ltr" className="inline-flex items-baseline gap-1 font-mono">
        <span>۰</span>
        {unit && <span className="text-xs font-normal">{unit}</span>}
      </span>
    );
  }
  const absVal = Math.abs(value);
  if (absVal >= 0.001 && absVal < 10000) {
    const rounded = toFaDigits(Number(value.toPrecision(3)).toString().replace('.', '٫'));
    return (
      <span dir="ltr" className="inline-flex items-baseline gap-1 font-mono">
        <span>{rounded}</span>
        {unit && <span className="text-xs font-normal">{unit}</span>}
      </span>
    );
  }

  const expStr = value.toExponential(2); // e.g. "4.70e-5"
  const [mantissa, expPart] = expStr.split('e');
  const expNum = Number(expPart);
  const expDisplay = expNum < 0 ? `−${toFaDigits(Math.abs(expNum))}` : toFaDigits(expNum);

  return (
    <span dir="ltr" className="inline-flex items-baseline gap-1 font-mono">
      <span>
        {toFaDigits(mantissa.replace('.', '٫'))} × ۱۰
        <sup className="text-[0.7em] leading-none">{expDisplay}</sup>
      </span>
      {unit && <span className="text-xs font-normal">{unit}</span>}
    </span>
  );
};

function computeCancerScalePercent(risk: number | null): number {
  if (risk === null || !Number.isFinite(risk) || risk <= 0) return 0;
  // Map log10(risk) on [-8, -2] across 3 equal segments:
  // [-8, -6] -> 0..33.3%, [-6, -4] -> 33.3..66.6%, [-4, -2] -> 66.6..100%
  const logVal = Math.log10(risk);
  const clamped = Math.min(-2, Math.max(-8, logVal));
  return ((clamped + 8) / 6) * 100;
}

function loadToxicityRefs(): ToxicityReferenceEntry[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TOXICITY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_TOXICITY_REFERENCES;
}

function isValidRrThresholdsConfig(v: unknown): v is MdoshRrThresholdsConfig {
  if (typeof v !== 'object' || v === null) return false;
  const obj = v as Record<string, unknown>;
  return typeof obj.configured === 'boolean';
}

function loadRrThresholds(): MdoshRrThresholdsConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_RR_THRESHOLDS);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      if (isValidRrThresholdsConfig(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return DEFAULT_MDOSH_RR_THRESHOLDS;
}

const VERIFICATION_BADGE_MAP: Record<VerificationStatus, { label: string; className: string }> = {
  verified_book: {
    label: 'تأییدشده از کتاب',
    className: 'bg-slate-100 text-slate-800 border-slate-300',
  },
  admin_verified: {
    label: 'تأییدشده توسط مدیر',
    className: 'bg-amber-50 text-slate-900 border-amber-300',
  },
  user_custom: {
    label: 'مقدار دستی کاربر',
    className: 'bg-amber-50 text-slate-800 border-amber-300',
  },
  unverified: {
    label: 'تأییدنشده (EPA IRIS)',
    className: 'bg-amber-100 text-slate-950 border-amber-400',
  },
};

const METHOD_META: Record<
  MethodTabId,
  {
    name: string;
    chip: string;
    headerSubtitle: string;
    summaryLine1: string;
    summaryLine2: string;
    formula: string;
    sourceChapter: number;
    sourceSection: string;
    sourceText: string;
  }
> = {
  quantitative_ch5: {
    name: 'ارزیابی کمی EPA / RAIS',
    chip: 'کمی · فصل ۵',
    headerSubtitle: 'برآورد کمی ریسک سرطان‌زایی (IUR) و نسبت خطر غیرسرطان‌زایی (HQ/HI)',
    summaryLine1:
      'محاسبه دوز مواجهه مزمن روزانه (CDI) بر اساس سناریوی محیط کار، سپس برآورد ریسک اضافی طول عمر و تجمیع ریسک چند ماده.',
    summaryLine2:
      'نسبت خطر غیرسرطان‌زایی (HQ) و شاخص تجمعی (HI) تنها برای ترکیبات دارای اندام هدف مشترک جمع می‌شوند.',
    formula: 'CDI = (C × EF × ED × ET) / AT   |   Risk = CDI × IUR   |   HQ = DI / RfC',
    sourceChapter: 5,
    sourceSection: 'بخش‌های ۵-۲ تا ۵-۴',
    sourceText: 'منبع: کتاب، فصل ۵، بخش‌های ۵-۲ تا ۵-۴ (ص ۱۱۵ تا ۱۲۶)',
  },
  mdosh_ch3: {
    name: 'روش نیمه‌کمی MDOSH مالزی',
    chip: 'نیمه‌کمی · فصل ۳',
    headerSubtitle: 'امتیازدهی خطر تنفسی (HR) و مواجهه (ER) و تعیین اولویت اقدام اصلاحی',
    summaryLine1:
      'تعیین درجه خطر تنفسی از کدهای H، عبارت‌های R (پیوست ۱) یا LC50، و تعیین درجه مواجهه به‌صورت کمی (OEL/CEI) یا کیفی.',
    summaryLine2:
      'امتیاز ریسک (RR) عددی از ۱ تا ۲۵ است و اولویت اقدام (۱ تا ۳) پس از تعیین سطح ریسک و کفایت کنترل‌ها از جدول ۳-۱۸ محاسبه می‌شود.',
    formula: 'CEI = ∑(TWAᵢ / OELᵢ)   |   RR = HR × ER  (۱ تا ۲۵)',
    sourceChapter: 3,
    sourceSection: 'بخش ۳-۲',
    sourceText: 'منبع: کتاب، فصل ۳، بخش ۳-۲ (ص ۵۹ تا ۷۷) و پیوست ۱ (ص ۴۱۴)',
  },
  coshh_ch4: {
    name: 'دسته‌بندی کنترلی COSHH',
    chip: 'کنترلی · فصل ۴',
    headerSubtitle: 'تعیین گروه خطر (A تا E و S) و سطح کنترلی چهارگانه بر اساس COSHH Essentials',
    summaryLine1:
      'تعیین گروه خطر از عبارات ریسک جدول ۴-۱ یا اطلاعات MSDS، ترکیب با مقیاس استفاده (جدول ۴-۲) و فراریت یا غبارزایی (جدول ۴-۳).',
    summaryLine2:
      'خروجی روش یکی از چهار رویکرد کنترلی استاندارد جدول ۴-۴ (از تهویه عمومی تا محصورسازی کامل و کنترل‌های خاص) است.',
    formula: '(گروه خطر A..E,S × مقیاس مصرف × قابلیت انتشار) → دسته کنترلی ۱ تا ۴',
    sourceChapter: 4,
    sourceSection: 'بخش‌های ۴-۳ و ۴-۴',
    sourceText: 'منبع: کتاب، فصل ۴، بخش‌های ۴-۳ و ۴-۴ (ص ۹۹ و ۱۰۴)',
  },
};

const CitationList: React.FC<{ citations: BookCitation[] }> = ({ citations }) => (
  <div className="pt-3 border-t border-slate-200 space-y-2">
    <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
      <BookOpen className="w-4 h-4 text-amber-600 shrink-0" />
      <span>ارجاعات مستند به کتاب</span>
    </div>
    <ul className="space-y-1 text-xs text-slate-600">
      {citations.map((c, idx) => {
        const pageSuffix =
          c.bookPage != null
            ? c.pageKind === 'section_start'
              ? ` · شروع بخش: ص ${toFaDigits(c.bookPage)}`
              : c.pageKind === 'range_start'
                ? ` · ص ${toFaDigits(c.bookPage)} یا بعد از آن (شروع گروه جدول‌ها)`
                : ` · صفحه دقیق: ص ${toFaDigits(c.bookPage)}`
            : '';
        return (
          <li key={idx} className="leading-relaxed">
            <span className="font-bold text-slate-800">
              فصل {toFaDigits(c.chapter)}، {c.section} —
            </span>{' '}
            {c.refLabel}
            {pageSuffix && <span className="text-slate-500">{pageSuffix}</span>}
          </li>
        );
      })}
    </ul>
  </div>
);

export const ChemicalRiskHub: React.FC<ChemicalRiskHubProps> = ({
  onOpenAICopilot,
  onOpenBookSource,
  currentUser: propUser,
}) => {
  const effectiveUser = propUser ?? getStoredSession();
  const isAdmin = Boolean(effectiveUser?.isAdmin);

  const [activeMethod, setActiveMethod] = useState<MethodTabId>('quantitative_ch5');
  const [saveFeedback, setSaveFeedback] = useState<string | null>(null);

  // Admin-managed reference tables
  const [toxicityRefs, setToxicityRefs] = useState<ToxicityReferenceEntry[]>(loadToxicityRefs);
  const [orgRrThresholds, setOrgRrThresholds] = useState<MdoshRrThresholdsConfig>(loadRrThresholds);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);

  // Admin modal draft forms
  const [newToxDraft, setNewToxDraft] = useState({
    chemicalName: '',
    casNumber: '',
    iurPerUgM3: '',
    rfcMgM3: '',
    targetOrgan: '',
    source: 'EPA IRIS',
    approvedDate: new Date().toISOString().slice(0, 10),
    approvedBy: effectiveUser?.fullName || 'مدیر سامانه',
  });
  const [rrThresholdDraft, setRrThresholdDraft] =
    useState<MdoshRrThresholdsConfig>(orgRrThresholds);

  // ===========================================================================
  // TAB 1 STATE: CHAPTER 5 QUANTITATIVE (persistent in memory)
  // ===========================================================================
  const [ch5Params, setCh5Params] = useState<Ch5ExposureParams>({
    scenario: 'outdoor',
    efDaysPerYear: 225,
    ewWeeksPerYear: 50,
    dwDaysPerWeek: 5,
    edYears: 25,
    etHoursPerDay: 4,
    ltYears: 70,
  });

  const [ch5Substances, setCh5Substances] = useState<Ch5SubstanceInput[]>([
    {
      id: 'sub-1',
      chemicalName: 'بنزن (Benzene)',
      concentration: 100,
      concentrationUnit: 'ug/m3',
      molarMassGPerMol: 78.11,
      iurPerUgM3: 7.8e-6,
      iurSource: 'فصل ۵، مثال ۵-۱ (نقل از EPA IRIS در کتاب)',
      iurVerification: 'verified_book',
      rfcMgM3: null,
      rfcSource: 'EPA IRIS (در کتاب مثال غیرسرطان‌زایی نیامده)',
      rfcVerification: 'unverified',
      targetOrgan: 'خون / مغز استخوان (تاییدنشده از متن مثال)',
    },
  ]);

  // ===========================================================================
  // TAB 2 STATE: CHAPTER 3 MDOSH MALAYSIA (persistent in memory)
  // ===========================================================================
  const [ch3ChemicalName, setCh3ChemicalName] = useState('حلال AB / ترکیب شیمیایی فرایند');
  const [ch3HrMode, setCh3HrMode] = useState<'derived' | 'manual_unset'>('derived');
  const [ch3HCodes, setCh3HCodes] = useState<MdoshHCodeEntry[]>([
    { hCode: 'H373', ghsCategory: 'unspecified' },
    { hCode: 'H335', ghsCategory: 'unspecified' },
  ]);
  const [ch3HCodeDraft, setCh3HCodeDraft] = useState('H350');
  const [ch3RPhrases, setCh3RPhrases] = useState<
    Array<{ rPhrase: string; physicalForm?: 'gas' | 'vapor' | 'dust_mist' }>
  >([]);
  const [ch3RPhraseDraft, setCh3RPhraseDraft] = useState('R48/20');
  const [ch3RPhysicalFormDraft, setCh3RPhysicalFormDraft] = useState<
    'gas' | 'vapor' | 'dust_mist'
  >('vapor');
  const [ch3UseLc50, setCh3UseLc50] = useState(false);
  const [ch3Lc50Value, setCh3Lc50Value] = useState<number>(0.64);
  const [ch3Lc50Medium, setCh3Lc50Medium] = useState<
    'vapor_mg_L' | 'gas_ppmV' | 'dust_mist_mg_L'
  >('dust_mist_mg_L');

  const [ch3ErMode, setCh3ErMode] = useState<
    'quantitative_single' | 'quantitative_cumulative' | 'qualitative' | 'manual_unset'
  >('quantitative_single');
  const [ch3QuantSingle, setCh3QuantSingle] = useState({ measuredX: 60, oel: 100 });
  const [ch3QuantCumulative, setCh3QuantCumulative] = useState([
    { name: 'تولوئن', twa: 50, oel: 100 },
    { name: 'متیل اتیل کتون', twa: 120, oel: 200 },
  ]);
  const [ch3QualInput, setCh3QualInput] = useState<MdoshQualErInput>({
    fr: 4,
    drMode: 'hours',
    drRating: 3,
    exposureHoursPerShift: 3,
    releaseMethod: 'boiling_point_room',
    boilingPointC: 110,
    directReadingX: 30,
    directReadingOel: 100,
    manualReleaseLevel: 'medium',
    breathingRate: 'medium',
    correctionPlusOne: false,
    correctionMinusOne: false,
    reportedIllnessWithoutControls: false,
  });
  const [ch3ControlAdequacy, setCh3ControlAdequacy] = useState<MdoshControlAdequacy>('inadequate');
  const [ch3UserRiskSelection, setCh3UserRiskSelection] =
    useState<MdoshRiskLevelSelection>('unset');

  // ===========================================================================
  // TAB 3 STATE: CHAPTER 4 COSHH ESSENTIALS (persistent in memory)
  // ===========================================================================
  const [ch4ChemicalName, setCh4ChemicalName] = useState('براق‌کننده ساتن با نام تجاری Waterlox');
  const [ch4Exclusions, setCh4Exclusions] = useState<CoshhExclusionReason[]>([]);
  const [ch4HazardMode, setCh4HazardMode] = useState<'r_phrase_auto' | 'direct_band'>(
    'r_phrase_auto'
  );
  const [ch4SelectedRPhrases, setCh4SelectedRPhrases] = useState<string[]>(['R36/37/38']);
  const [ch4CustomPhraseInput, setCh4CustomPhraseInput] = useState('');
  const [ch4HCodes, setCh4HCodes] = useState<string[]>([]);
  const [ch4HCodeDraft, setCh4HCodeDraft] = useState('');
  const [ch4ManualBand, setCh4ManualBand] = useState<CoshhHazardBand | null>(null);
  const [ch4PhysicalState, setCh4PhysicalState] = useState<CoshhPhysicalState>('liquid');
  const [ch4ScaleOfUse, setCh4ScaleOfUse] = useState<CoshhScaleOfUse>('متوسط');
  const [ch4QuantityNote, setCh4QuantityNote] = useState('۱.۵ لیتر، شش بار در روز');
  const [ch4SolidDustiness, setCh4SolidDustiness] = useState<CoshhReleaseLevel>('متوسط');
  const [ch4LiquidTempMode, setCh4LiquidTempMode] = useState<'room_temp' | 'above_room_temp'>(
    'room_temp'
  );
  const [ch4BoilingPointC, setCh4BoilingPointC] = useState<number>(165);
  const [ch4ManualVolatilityAboveRoom, setCh4ManualVolatilityAboveRoom] =
    useState<CoshhReleaseLevel>('پایین');

  // ===========================================================================
  // DERIVED CALCULATIONS (pure functions — unchanged)
  // ===========================================================================
  const ch5Result = useMemo(
    () => calculateQuantitativeChemicalRisk(ch5Params, ch5Substances),
    [ch5Params, ch5Substances]
  );

  const ch3Result = useMemo(
    () =>
      calculateMdoshInhalationRisk({
        hrMode: ch3HrMode,
        hrInput: {
          hCodes: ch3HCodes,
          rPhrases: ch3RPhrases,
          lc50: ch3UseLc50 ? { value: ch3Lc50Value, medium: ch3Lc50Medium } : null,
        },
        erMode: ch3ErMode,
        quantSingle: ch3QuantSingle,
        quantCumulativeItems: ch3QuantCumulative,
        qualInput: ch3QualInput,
        controlAdequacy: ch3ControlAdequacy,
        userRiskLevelSelection: ch3UserRiskSelection,
        orgThresholds: orgRrThresholds,
      }),
    [
      ch3HrMode,
      ch3HCodes,
      ch3RPhrases,
      ch3UseLc50,
      ch3Lc50Value,
      ch3Lc50Medium,
      ch3ErMode,
      ch3QuantSingle,
      ch3QuantCumulative,
      ch3QualInput,
      ch3ControlAdequacy,
      ch3UserRiskSelection,
      orgRrThresholds,
    ]
  );

  const ch4Result = useMemo(
    () =>
      calculateCoshhControlBand({
        chemicalName: ch4ChemicalName,
        exclusions: ch4Exclusions,
        hazardInputMode: ch4HazardMode,
        rPhrases: ch4SelectedRPhrases,
        hCodes: ch4HCodes,
        manualHazardBand: ch4ManualBand,
        physicalState: ch4PhysicalState,
        scaleOfUse: ch4ScaleOfUse,
        quantityNote: ch4QuantityNote,
        solidDustiness: ch4SolidDustiness,
        liquidTemperatureMode: ch4LiquidTempMode,
        boilingPointC: ch4BoilingPointC,
        manualVolatilityAboveRoom: ch4ManualVolatilityAboveRoom,
      }),
    [
      ch4ChemicalName,
      ch4Exclusions,
      ch4HazardMode,
      ch4SelectedRPhrases,
      ch4HCodes,
      ch4ManualBand,
      ch4PhysicalState,
      ch4ScaleOfUse,
      ch4QuantityNote,
      ch4SolidDustiness,
      ch4LiquidTempMode,
      ch4BoilingPointC,
      ch4ManualVolatilityAboveRoom,
    ]
  );

  // ===========================================================================
  // HANDLERS: CHAPTER 5
  // ===========================================================================
  const handleScenarioChange = (scenario: Ch5ExposureScenario) => {
    if (scenario === 'custom') {
      setCh5Params((prev) => ({ ...prev, scenario: 'custom' }));
      return;
    }
    const preset = CH5_SCENARIO_DEFAULTS[scenario];
    setCh5Params({
      scenario,
      efDaysPerYear: preset.efDaysPerYear,
      ewWeeksPerYear: preset.ewWeeksPerYear,
      dwDaysPerWeek: preset.dwDaysPerWeek,
      edYears: preset.edYears,
      etHoursPerDay: preset.etHoursPerDay,
      ltYears: preset.ltYears,
    });
  };

  const handleSelectChemicalFromLibrary = (subId: string, selectedName: string) => {
    const matchedRef = toxicityRefs.find((t) => t.chemicalName === selectedName);
    setCh5Substances((prev) =>
      prev.map((item) => {
        if (item.id !== subId) return item;
        if (!matchedRef) {
          return {
            ...item,
            chemicalName: selectedName,
            iurPerUgM3: null,
            iurSource: 'EPA IRIS (تأییدنشده در جدول مرجع)',
            iurVerification: 'unverified',
            rfcMgM3: null,
            rfcSource: 'EPA IRIS (تأییدنشده در جدول مرجع)',
            rfcVerification: 'unverified',
            targetOrgan: '',
          };
        }
        return {
          ...item,
          chemicalName: matchedRef.chemicalName,
          iurPerUgM3: matchedRef.iurPerUgM3,
          iurSource: matchedRef.source,
          iurVerification:
            matchedRef.iurPerUgM3 !== null ? matchedRef.verificationStatus : 'unverified',
          rfcMgM3: matchedRef.rfcMgM3,
          rfcSource: matchedRef.source,
          rfcVerification:
            matchedRef.rfcMgM3 !== null ? matchedRef.verificationStatus : 'unverified',
          targetOrgan: matchedRef.targetOrgan,
        };
      })
    );
  };

  const handleAddCh5Substance = () => {
    const nextId = `sub-${Date.now()}`;
    setCh5Substances((prev) => [
      ...prev,
      {
        id: nextId,
        chemicalName: 'تولوئن (Toluene)',
        concentration: 50,
        concentrationUnit: 'ug/m3',
        molarMassGPerMol: 92.14,
        iurPerUgM3: null,
        iurSource: 'EPA IRIS',
        iurVerification: 'unverified',
        rfcMgM3: null,
        rfcSource: 'EPA IRIS',
        rfcVerification: 'unverified',
        targetOrgan: '',
      },
    ]);
  };

  // ===========================================================================
  // HANDLERS: ADMIN SETTINGS (TOXICITY REFS & RR BOUNDARIES)
  // ===========================================================================
  const persistToxicityRefs = (next: ToxicityReferenceEntry[]) => {
    setToxicityRefs(next);
    try {
      localStorage.setItem(STORAGE_KEY_TOXICITY, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
  };

  const handleAddToxicityRef = () => {
    if (!isAdmin || !newToxDraft.chemicalName.trim()) return;
    const iurVal = newToxDraft.iurPerUgM3.trim() === '' ? null : Number(newToxDraft.iurPerUgM3);
    const rfcVal = newToxDraft.rfcMgM3.trim() === '' ? null : Number(newToxDraft.rfcMgM3);
    if (
      (iurVal !== null && !Number.isFinite(iurVal)) ||
      (rfcVal !== null && !Number.isFinite(rfcVal))
    ) {
      return;
    }
    const entry: ToxicityReferenceEntry = {
      id: `tox-${Date.now()}`,
      chemicalName: newToxDraft.chemicalName.trim(),
      casNumber: newToxDraft.casNumber.trim() || undefined,
      iurPerUgM3: iurVal,
      rfcMgM3: rfcVal,
      targetOrgan: newToxDraft.targetOrgan.trim(),
      source: newToxDraft.source.trim() || 'EPA IRIS',
      approvedDate: newToxDraft.approvedDate || new Date().toISOString().slice(0, 10),
      approvedBy: newToxDraft.approvedBy || effectiveUser?.fullName || 'مدیر سامانه',
      verificationStatus: iurVal !== null || rfcVal !== null ? 'admin_verified' : 'unverified',
    };
    persistToxicityRefs([...toxicityRefs, entry]);
    setNewToxDraft({
      chemicalName: '',
      casNumber: '',
      iurPerUgM3: '',
      rfcMgM3: '',
      targetOrgan: '',
      source: 'EPA IRIS',
      approvedDate: new Date().toISOString().slice(0, 10),
      approvedBy: effectiveUser?.fullName || 'مدیر سامانه',
    });
  };

  const handleSaveOrgRrThresholds = () => {
    if (!isAdmin) return;
    const next: MdoshRrThresholdsConfig = {
      ...rrThresholdDraft,
      approvedBy: rrThresholdDraft.approvedBy || effectiveUser?.fullName || 'مدیر سامانه',
      approvedDate: rrThresholdDraft.approvedDate || new Date().toISOString().slice(0, 10),
    };
    setOrgRrThresholds(next);
    try {
      localStorage.setItem(STORAGE_KEY_RR_THRESHOLDS, JSON.stringify(next));
    } catch {
      // Ignore storage errors
    }
    setSaveFeedback('تنظیمات مرز ریسک سازمان با موفقیت ذخیره شد.');
    setTimeout(() => setSaveFeedback(null), 4000);
  };

  // ===========================================================================
  // VALIDATION HELPERS (UI errors under fields)
  // ===========================================================================
  const ch5EfInvalid =
    ch5Params.scenario === 'construction'
      ? !Number.isFinite(ch5Params.ewWeeksPerYear) ||
        (ch5Params.ewWeeksPerYear ?? 0) <= 0 ||
        !Number.isFinite(ch5Params.dwDaysPerWeek) ||
        (ch5Params.dwDaysPerWeek ?? 0) <= 0
      : !Number.isFinite(ch5Params.efDaysPerYear) ||
        ch5Params.efDaysPerYear <= 0 ||
        ch5Params.efDaysPerYear > 366;
  const ch5EdInvalid = !Number.isFinite(ch5Params.edYears) || ch5Params.edYears <= 0;
  const ch5EtInvalid =
    !Number.isFinite(ch5Params.etHoursPerDay) ||
    ch5Params.etHoursPerDay <= 0 ||
    ch5Params.etHoursPerDay > 24;
  const ch5LtInvalid = !Number.isFinite(ch5Params.ltYears) || ch5Params.ltYears <= 0;

  const currentMeta = METHOD_META[activeMethod];

  // Status labels (text always accompanies color)
  const ch5StatusBadge =
    ch5Result.cancerRiskBand === 'unacceptable' ||
    ch5Result.cancerRiskBand === 'critical_rais' ||
    ch5Result.nonCancerStatus === 'exceeds'
      ? {
          text: 'غیرقابل‌تحمل',
          className: 'bg-amber-100 border-amber-500 text-slate-950',
        }
      : ch5Result.cancerRiskBand === 'caution'
        ? {
            text: 'محدوده احتیاط',
            className: 'bg-amber-50 border-amber-300 text-slate-900',
          }
        : ch5Result.cancerRiskBand === 'acceptable'
          ? {
              text: 'قابل‌تحمل',
              className: 'bg-slate-100 border-slate-300 text-slate-900',
            }
          : {
              text: 'ناقص',
              className: 'bg-slate-100 border-slate-200 text-slate-700',
            };

  const ch3StatusBadge =
    ch3Result.actionPriority === 1
      ? {
          text: 'غیرقابل‌تحمل (اولویت ۱)',
          className: 'bg-amber-100 border-amber-500 text-slate-950',
        }
      : ch3Result.actionPriority === 2
        ? {
            text: 'نیازمند کنترل (اولویت ۲)',
            className: 'bg-amber-50 border-amber-300 text-slate-900',
          }
        : ch3Result.actionPriority === 3
          ? {
              text: 'قابل‌تحمل (اولویت ۳)',
              className: 'bg-slate-100 border-slate-300 text-slate-900',
            }
          : {
              text: 'مرز تعریف‌نشده',
              className: 'bg-slate-100 border-slate-200 text-slate-700',
            };

  const ch4StatusBadge =
    ch4Result.controlApproach === 3 || ch4Result.controlApproach === 4
      ? {
          text: 'غیرقابل‌تحمل (کنترل سطح بالا)',
          className: 'bg-amber-100 border-amber-500 text-slate-950',
        }
      : ch4Result.controlApproach === 2
        ? {
            text: 'محدوده احتیاط (کنترل مهندسی)',
            className: 'bg-amber-50 border-amber-300 text-slate-900',
          }
        : ch4Result.controlApproach === 1
          ? {
              text: 'قابل‌تحمل (تهویه عمومی)',
              className: 'bg-slate-100 border-slate-300 text-slate-900',
            }
          : {
              text: 'ناقص',
              className: 'bg-slate-100 border-slate-200 text-slate-700',
            };

  const cancerMarkerPercent = computeCancerScalePercent(ch5Result.totalCancerRisk);

  return (
    <div dir="rtl" className="space-y-4 pb-12 text-right font-normal text-slate-800">
      {/* 1) Light, Compact Header Card (~96px) */}
      <ModuleHeader
        title="ارزیابی ریسک مواد شیمیایی"
        subtitle={currentMeta.headerSubtitle}
        icon={<FlaskConical className="w-6 h-6" />}
        actions={
          <button
            type="button"
            onClick={() => {
              setRrThresholdDraft(orgRrThresholds);
              setIsSettingsModalOpen(true);
            }}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-white border border-slate-200 hover:bg-amber-50 text-xs font-bold text-slate-800 shadow-sm cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
          >
            <Settings className="w-4 h-4 text-amber-600" />
            <span>تنظیمات مدیر و مراجع</span>
          </button>
        }
      />

      {/* 2) Segmented Control Tab Bar */}
      <MethodTabs
        tabs={(['quantitative_ch5', 'mdosh_ch3', 'coshh_ch4'] as MethodTabId[]).map(
          (tabId): MethodTabItem<MethodTabId> => ({
            id: tabId,
            name: METHOD_META[tabId].name,
            chip: METHOD_META[tabId].chip,
          })
        )}
        activeId={activeMethod}
        onChange={setActiveMethod}
        ariaLabel="روش‌های ارزیابی ریسک مواد شیمیایی"
        idPrefix="tab"
      />

      {/* 3) Method Description Strip */}
      <MethodInfoBar
        summaryLine1={currentMeta.summaryLine1}
        summaryLine2={currentMeta.summaryLine2}
        formula={currentMeta.formula}
        sourceText={currentMeta.sourceText}
        onOpenSource={
          onOpenBookSource
            ? () => onOpenBookSource(currentMeta.sourceChapter, currentMeta.sourceSection)
            : undefined
        }
      />

      {saveFeedback && (
        <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-slate-900 text-xs font-bold flex items-center justify-between gap-2 shadow-sm">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-amber-600 shrink-0" />
            <span>{saveFeedback}</span>
          </div>
          <button
            type="button"
            onClick={() => setSaveFeedback(null)}
            className="p-1 rounded-2xl hover:bg-amber-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 1 PANEL: CHAPTER 5 QUANTITATIVE                                   */}
      {/* ===================================================================== */}
      {activeMethod === 'quantitative_ch5' && (
        <div
          role="tabpanel"
          id="panel-quantitative_ch5"
          aria-labelledby="tab-quantitative_ch5"
          className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
        >
          <div className="lg:col-span-2 space-y-4">
            {/* Group 1: Exposure Scenario & Parameters */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="text-sm font-bold text-slate-900">
                  پارامترهای مواجهه تنفسی (جدول‌های ۵-۱ تا ۵-۴)
                </h2>
                <span className="text-[11px] font-bold text-slate-700 bg-slate-100 border border-slate-200 px-3 py-1 rounded-2xl">
                  سرطان‌زایی AT = LT × ۳۶۵ | غیرسرطان‌زایی AT = ED × ۳۶۵
                </span>
              </div>

              <div className="space-y-2">
                <label className="block text-slate-700 font-bold">سناریوی مواجهه</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(
                    [
                      { id: 'indoor', label: 'روبسته (EF=۲۵۰)' },
                      { id: 'outdoor', label: 'روباز (EF=۲۲۵)' },
                      { id: 'construction', label: 'ساختمانی (EW×DW)' },
                      { id: 'custom', label: 'سفارشی' },
                    ] as const
                  ).map((sc) => (
                    <button
                      key={sc.id}
                      type="button"
                      onClick={() => handleScenarioChange(sc.id)}
                      className={`p-2 rounded-2xl border font-bold cursor-pointer transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 ${
                        ch5Params.scenario === sc.id
                          ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                          : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                      }`}
                    >
                      {sc.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
                {ch5Params.scenario === 'construction' ? (
                  <>
                    <div className="space-y-1">
                      <label className="block text-slate-700 font-bold">مواجهه هفتگی (EW)</label>
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          value={ch5Params.ewWeeksPerYear ?? 50}
                          onChange={(e) =>
                            setCh5Params((p) => ({
                              ...p,
                              ewWeeksPerYear: Number(e.target.value),
                              efDaysPerYear:
                                Number(e.target.value) * (p.dwDaysPerWeek ?? 5),
                            }))
                          }
                          className={`w-full p-2 pl-16 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                            !Number.isFinite(ch5Params.ewWeeksPerYear) ||
                            (ch5Params.ewWeeksPerYear ?? 0) <= 0 ||
                            (ch5Params.ewWeeksPerYear ?? 0) > 53
                              ? 'border-amber-500'
                              : 'border-slate-200'
                          }`}
                        />
                        <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                          هفته/سال
                        </span>
                      </div>
                      {(!Number.isFinite(ch5Params.ewWeeksPerYear) ||
                        (ch5Params.ewWeeksPerYear ?? 0) <= 0 ||
                        (ch5Params.ewWeeksPerYear ?? 0) > 53) && (
                        <p className="text-[11px] text-amber-800">
                          مقدار EW باید بین ۱ تا ۵۳ هفته در سال باشد
                        </p>
                      )}
                    </div>

                    <div className="space-y-1">
                      <label className="block text-slate-700 font-bold">مواجهه روزانه (DW)</label>
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          value={ch5Params.dwDaysPerWeek ?? 5}
                          onChange={(e) =>
                            setCh5Params((p) => ({
                              ...p,
                              dwDaysPerWeek: Number(e.target.value),
                              efDaysPerYear:
                                (p.ewWeeksPerYear ?? 50) * Number(e.target.value),
                            }))
                          }
                          className={`w-full p-2 pl-16 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                            !Number.isFinite(ch5Params.dwDaysPerWeek) ||
                            (ch5Params.dwDaysPerWeek ?? 0) <= 0 ||
                            (ch5Params.dwDaysPerWeek ?? 0) > 7
                              ? 'border-amber-500'
                              : 'border-slate-200'
                          }`}
                        />
                        <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                          روز/هفته
                        </span>
                      </div>
                      {(!Number.isFinite(ch5Params.dwDaysPerWeek) ||
                        (ch5Params.dwDaysPerWeek ?? 0) <= 0 ||
                        (ch5Params.dwDaysPerWeek ?? 0) > 7) && (
                        <p className="text-[11px] text-amber-800">
                          مقدار DW باید بین ۱ تا ۷ روز در هفته باشد
                        </p>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="space-y-1">
                    <label className="block text-slate-700 font-bold">فرکانس مواجهه (EF)</label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        value={ch5Params.efDaysPerYear}
                        onChange={(e) =>
                          setCh5Params((p) => ({
                            ...p,
                            scenario: 'custom',
                            efDaysPerYear: Number(e.target.value),
                          }))
                        }
                        className={`w-full p-2 pl-16 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                          ch5EfInvalid ? 'border-amber-500' : 'border-slate-200'
                        }`}
                      />
                      <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                        روز/سال
                      </span>
                    </div>
                    {ch5EfInvalid && (
                      <p className="text-[11px] text-amber-800">
                        مقدار EF باید بین ۱ تا ۳۶۶ روز در سال باشد
                      </p>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="block text-slate-700 font-bold">طول مواجهه (ED)</label>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      value={ch5Params.edYears}
                      onChange={(e) =>
                        setCh5Params((p) => ({ ...p, edYears: Number(e.target.value) }))
                      }
                      className={`w-full p-2 pl-12 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                        ch5EdInvalid ? 'border-amber-500' : 'border-slate-200'
                      }`}
                    />
                    <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                      سال
                    </span>
                  </div>
                  {ch5EdInvalid && (
                    <p className="text-[11px] text-amber-800">مدت مواجهه باید بزرگ‌تر از صفر باشد</p>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="block text-slate-700 font-bold">زمان مواجهه (ET)</label>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      step="0.5"
                      value={ch5Params.etHoursPerDay}
                      onChange={(e) =>
                        setCh5Params((p) => ({ ...p, etHoursPerDay: Number(e.target.value) }))
                      }
                      className={`w-full p-2 pl-16 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                        ch5EtInvalid ? 'border-amber-500' : 'border-slate-200'
                      }`}
                    />
                    <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                      ساعت/روز
                    </span>
                  </div>
                  {ch5EtInvalid && (
                    <p className="text-[11px] text-amber-800">
                      ساعت روزانه باید بین ۰ تا ۲۴ ساعت باشد
                    </p>
                  )}
                </div>

                <div className="space-y-1">
                  <label className="block text-slate-700 font-bold">متوسط عمر (LT)</label>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      value={ch5Params.ltYears}
                      onChange={(e) =>
                        setCh5Params((p) => ({ ...p, ltYears: Number(e.target.value) }))
                      }
                      className={`w-full p-2 pl-12 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                        ch5LtInvalid ? 'border-amber-500' : 'border-slate-200'
                      }`}
                    />
                    <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                      سال
                    </span>
                  </div>
                  {ch5LtInvalid && (
                    <p className="text-[11px] text-amber-800">متوسط عمر باید بزرگ‌تر از صفر باشد</p>
                  )}
                </div>
              </div>

              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 text-[11px] text-slate-600 flex flex-wrap gap-4">
                <span>EF مؤثر: {toFaDigits(ch5Result.effectiveEfDaysPerYear)} روز/سال</span>
                <span>
                  AT سرطان‌زا: {toFaDigits(ch5Result.atCarcinogenicDays)} روز
                </span>
                <span>
                  AT غیرسرطان‌زا: {toFaDigits(ch5Result.atNonCarcinogenicDays)} روز
                </span>
              </div>
            </div>

            {/* Group 2: Chemical Substances */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <div className="space-y-1">
                  <h2 className="text-sm font-bold text-slate-900">
                    فهرست مواد شیمیایی مواجهه
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    فقط ۳ مثال کتاب دارای پیش‌فرض تأییدشده هستند؛ سایر مقادیر از جدول مدیر یا به‌صورت دستی تکمیل می‌شوند.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleAddCh5Substance}
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold shadow-sm cursor-pointer transition-colors"
                >
                  <Plus className="w-4 h-4" />
                  <span>افزودن ماده</span>
                </button>
              </div>

              <div className="space-y-4">
                {ch5Substances.map((sub, idx) => {
                  const resSub = ch5Result.substances[idx];
                  const iurBadge = VERIFICATION_BADGE_MAP[sub.iurVerification ?? 'unverified'];
                  const rfcBadge = VERIFICATION_BADGE_MAP[sub.rfcVerification ?? 'unverified'];
                  const concInvalid = !Number.isFinite(sub.concentration) || sub.concentration < 0;
                  const mwMissing =
                    sub.concentrationUnit === 'ppm' &&
                    (!sub.molarMassGPerMol || sub.molarMassGPerMol <= 0);

                  return (
                    <div
                      key={sub.id}
                      className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-bold text-slate-900">
                          ترکیب شماره {toFaDigits(idx + 1)}
                        </span>
                        {ch5Substances.length > 1 && (
                          <button
                            type="button"
                            onClick={() =>
                              setCh5Substances((prev) =>
                                prev.filter((item) => item.id !== sub.id)
                              )
                            }
                            className="inline-flex items-center gap-1 text-slate-700 hover:text-slate-950 font-bold cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                            <span>حذف</span>
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                        <div className="space-y-1">
                          <label className="block text-slate-700 font-bold">ماده شیمیایی</label>
                          <select
                            value={
                              toxicityRefs.some((t) => t.chemicalName === sub.chemicalName)
                                ? sub.chemicalName
                                : '__custom__'
                            }
                            onChange={(e) => {
                              if (e.target.value === '__custom__') return;
                              handleSelectChemicalFromLibrary(sub.id, e.target.value);
                            }}
                            className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                          >
                            {toxicityRefs.map((t) => (
                              <option key={t.id} value={t.chemicalName}>
                                {t.chemicalName}
                              </option>
                            ))}
                            <option value="__custom__">سایر (نام دلخواه)</option>
                          </select>
                          <input
                            type="text"
                            value={sub.chemicalName}
                            onChange={(e) =>
                              setCh5Substances((prev) =>
                                prev.map((it) =>
                                  it.id === sub.id ? { ...it, chemicalName: e.target.value } : it
                                )
                              )
                            }
                            placeholder="نام ترکیب شیمیایی"
                            className="w-full p-2 rounded-2xl border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                        </div>

                        <div className="space-y-1">
                          <label className="block text-slate-700 font-bold">غلظت در هوا (C)</label>
                          <div
                            className={`flex items-center rounded-2xl border bg-white overflow-hidden focus-within:ring-2 focus-within:ring-amber-500 ${
                              concInvalid ? 'border-amber-500' : 'border-slate-200'
                            }`}
                          >
                            <input
                              type="number"
                              step="any"
                              value={sub.concentration}
                              onChange={(e) =>
                                setCh5Substances((prev) =>
                                  prev.map((it) =>
                                    it.id === sub.id
                                      ? { ...it, concentration: Number(e.target.value) }
                                      : it
                                  )
                                )
                              }
                              className="w-full p-2 bg-transparent font-mono font-bold focus:outline-none"
                            />
                            <select
                              value={sub.concentrationUnit}
                              onChange={(e) =>
                                setCh5Substances((prev) =>
                                  prev.map((it) =>
                                    it.id === sub.id
                                      ? {
                                          ...it,
                                          concentrationUnit: e.target.value as ConcentrationUnit,
                                        }
                                      : it
                                  )
                                )
                              }
                              className="p-2 bg-slate-100 border-r border-slate-200 font-mono text-xs font-bold text-slate-700 focus:outline-none"
                            >
                              <option value="ug/m3">µg/m³</option>
                              <option value="mg/m3">mg/m³</option>
                              <option value="ppm">ppm</option>
                            </select>
                          </div>

                          {sub.concentrationUnit === 'ppm' && (
                            <div className="relative flex items-center mt-1">
                              <input
                                type="number"
                                step="any"
                                value={sub.molarMassGPerMol ?? ''}
                                onChange={(e) =>
                                  setCh5Substances((prev) =>
                                    prev.map((it) =>
                                      it.id === sub.id
                                        ? {
                                            ...it,
                                            molarMassGPerMol:
                                              e.target.value === ''
                                                ? null
                                                : Number(e.target.value),
                                          }
                                        : it
                                    )
                                  )
                                }
                                placeholder="جرم مولی (مثلاً 78.11)"
                                className="w-full p-2 pl-14 rounded-2xl border border-amber-300 bg-white font-mono text-xs focus:outline-none focus:ring-2 focus:ring-amber-500"
                              />
                              <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                                g/mol
                              </span>
                            </div>
                          )}

                          {concInvalid && (
                            <p className="text-[11px] text-amber-800">
                              مقدار غلظت باید عددی نامنفی باشد
                            </p>
                          )}
                          {mwMissing && (
                            <p className="text-[11px] text-amber-800">
                              برای تبدیل ppm، جرم مولی بزرگ‌تر از صفر وارد کنید
                            </p>
                          )}
                          {!concInvalid && !mwMissing && (
                            <span className="text-[11px] text-slate-500 block font-mono" dir="ltr">
                              {toFaDigits(formatSciAscii(resSub?.cUgM3 ?? null))} µg/m³ |{' '}
                              {toFaDigits(formatSciAscii(resSub?.cMgM3 ?? null))} mg/m³
                            </span>
                          )}
                        </div>

                        <div className="space-y-1">
                          <label className="block text-slate-700 font-bold">
                            اندام هدف (تجمیع HI)
                          </label>
                          <input
                            type="text"
                            value={sub.targetOrgan ?? ''}
                            onChange={(e) =>
                              setCh5Substances((prev) =>
                                prev.map((it) =>
                                  it.id === sub.id ? { ...it, targetOrgan: e.target.value } : it
                                )
                              )
                            }
                            placeholder="مثلاً خون، کبد، تنفسی"
                            className="w-full p-2 rounded-2xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                          />
                          <p className="text-[11px] text-slate-500">
                            بخش ۵-۳-۲: HI فقط برای اندام هدف مشترک جمع می‌شود
                          </p>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        {/* IUR */}
                        <div className="p-3 rounded-2xl bg-white border border-slate-200 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="font-bold text-slate-700">ریسک واحد (IUR)</label>
                            <span
                              className={`px-2 py-1 rounded-2xl border text-[11px] font-bold ${iurBadge.className}`}
                            >
                              {iurBadge.label}
                            </span>
                          </div>
                          <div className="relative flex items-center">
                            <input
                              type="number"
                              step="any"
                              value={sub.iurPerUgM3 ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                setCh5Substances((prev) =>
                                  prev.map((it) =>
                                    it.id === sub.id
                                      ? {
                                          ...it,
                                          iurPerUgM3: raw === '' ? null : Number(raw),
                                          iurVerification:
                                            raw === '' ? 'unverified' : 'user_custom',
                                          iurSource:
                                            raw === ''
                                              ? 'EPA IRIS'
                                              : 'ورود دستی کاربر (تأییدنشده)',
                                        }
                                      : it
                                  )
                                );
                              }}
                              placeholder="خالی = تأییدنشده"
                              className="w-full p-2 pr-20 rounded-2xl border border-slate-200 bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                              dir="ltr"
                            />
                            <span
                              dir="ltr"
                              className="absolute right-3 text-[11px] text-slate-500 pointer-events-none"
                            >
                              (µg/m³)⁻¹
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-500 block">
                            منبع: {sub.iurSource || 'EPA IRIS (تأییدنشده)'}
                          </span>
                        </div>

                        {/* RfC */}
                        <div className="p-3 rounded-2xl bg-white border border-slate-200 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <label className="font-bold text-slate-700">غلظت مرجع (RfC)</label>
                            <span
                              className={`px-2 py-1 rounded-2xl border text-[11px] font-bold ${rfcBadge.className}`}
                            >
                              {rfcBadge.label}
                            </span>
                          </div>
                          <div className="relative flex items-center">
                            <input
                              type="number"
                              step="any"
                              value={sub.rfcMgM3 ?? ''}
                              onChange={(e) => {
                                const raw = e.target.value.trim();
                                setCh5Substances((prev) =>
                                  prev.map((it) =>
                                    it.id === sub.id
                                      ? {
                                          ...it,
                                          rfcMgM3: raw === '' ? null : Number(raw),
                                          rfcVerification:
                                            raw === '' ? 'unverified' : 'user_custom',
                                          rfcSource:
                                            raw === ''
                                              ? 'EPA IRIS'
                                              : 'ورود دستی کاربر (تأییدنشده)',
                                        }
                                      : it
                                  )
                                );
                              }}
                              placeholder="خالی = تأییدنشده"
                              className="w-full p-2 pr-16 rounded-2xl border border-slate-200 bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                              dir="ltr"
                            />
                            <span
                              dir="ltr"
                              className="absolute right-3 text-[11px] text-slate-500 pointer-events-none"
                            >
                              mg/m³
                            </span>
                          </div>
                          <span className="text-[11px] text-slate-500 block">
                            منبع: {sub.rfcSource || 'EPA IRIS (تأییدنشده)'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Sticky Results Column (Chapter 5) */}
          <aside className="lg:sticky lg:top-6 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">نتایج ارزیابی کمی</h3>
              <span
                className={`px-3 py-1 rounded-2xl border text-[11px] font-bold ${ch5StatusBadge.className}`}
              >
                {ch5StatusBadge.text}
              </span>
            </div>

            {/* Cancer Risk Value + Scale Bar */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="text-center space-y-1">
                <span className="text-slate-600 block">ریسک تجمعی سرطان‌زایی (رابطه ۵-۴)</span>
                <div className="text-2xl font-bold text-slate-950">
                  <FaSciValue value={ch5Result.totalCancerRisk} />
                </div>
                <span className="text-xs font-bold text-slate-800 block">
                  {ch5Result.cancerRiskBandLabel}
                </span>
              </div>

              {/* Scale bar with book thresholds (بخش ۵-۲-۵) */}
              <div className="space-y-1 pt-2">
                <div className="relative h-3 rounded-2xl overflow-hidden flex border border-slate-300 bg-white">
                  <div className="w-1/3 bg-slate-200" title="کمتر از ۱۰⁻⁶: قابل‌تحمل" />
                  <div className="w-1/3 bg-amber-200" title="۱۰⁻⁶ تا ۱۰⁻⁴: محدوده احتیاط" />
                  <div className="w-1/3 bg-amber-500" title="بیش از ۱۰⁻⁴: غیرقابل‌تحمل" />
                  {ch5Result.totalCancerRisk !== null && (
                    <div
                      style={{
                        right: `clamp(0px, calc(${cancerMarkerPercent}% - 6px), calc(100% - 12px))`,
                      }}
                      className="absolute top-0 bottom-0 w-3 rounded-2xl bg-slate-950 border-2 border-white shadow-sm"
                    />
                  )}
                </div>
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>قابل‌تحمل (&lt; ۱۰⁻⁶)</span>
                  <span>احتیاط (۱۰⁻⁶ تا ۱۰⁻⁴)</span>
                  <span>غیرقابل‌تحمل (&gt; ۱۰⁻⁴)</span>
                </div>
              </div>
            </div>

            {/* Non-Carcinogenic HI + Scale Bar */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-slate-800">نسبت/شاخص خطر غیرسرطان‌زایی</span>
                <span
                  className={`px-2 py-1 rounded-2xl border text-[11px] font-bold ${
                    ch5Result.nonCancerStatus === 'exceeds'
                      ? 'bg-amber-100 border-amber-500 text-slate-950'
                      : 'bg-white border-slate-200 text-slate-800'
                  }`}
                >
                  {ch5Result.nonCancerStatus === 'exceeds'
                    ? 'غیرقابل‌تحمل (HI > ۱)'
                    : ch5Result.nonCancerStatus === 'acceptable'
                      ? 'قابل‌تحمل (HI ≤ ۱)'
                      : 'نامشخص'}
                </span>
              </div>

              <div className="text-lg font-bold text-slate-950 text-center">
                <FaSciValue value={ch5Result.maxNonCancerIndex} />
              </div>

              {ch5Result.maxNonCancerIndex !== null && (
                <div className="space-y-1">
                  <div className="relative h-3 rounded-2xl overflow-hidden flex border border-slate-300 bg-white">
                    <div className="w-1/2 bg-slate-200" />
                    <div className="w-1/2 bg-amber-500" />
                    <div
                      style={{
                        right: `clamp(0px, calc(${Math.min(100, (ch5Result.maxNonCancerIndex / 2) * 100)}% - 6px), calc(100% - 12px))`,
                      }}
                      className="absolute top-0 bottom-0 w-3 rounded-2xl bg-slate-950 border-2 border-white"
                    />
                  </div>
                  <div className="flex justify-between text-[11px] text-slate-600">
                    <span>قابل‌تحمل (≤ ۱)</span>
                    <span>آستانه ۱</span>
                    <span>غیرقابل‌تحمل (&gt; ۱)</span>
                  </div>
                </div>
              )}

              {ch5Result.targetOrganHiGroups.length > 0 && (
                <ul className="space-y-1 pt-1 text-[11px]">
                  {ch5Result.targetOrganHiGroups.map((grp, i) => (
                    <li
                      key={i}
                      className="flex items-center justify-between gap-2 bg-white px-3 py-2 rounded-2xl border border-slate-200"
                    >
                      <span>
                        {grp.targetOrgan} ({grp.substanceNames.join('، ')})
                      </span>
                      <span className="font-bold">
                        {grp.substanceNames.length > 1 ? 'HI' : 'HQ'} ={' '}
                        <FaSciValue value={grp.hi} />
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Per-substance breakdown */}
            <div className="space-y-2">
              <span className="font-bold text-slate-800 block">جزئیات محاسبه به تفکیک ماده</span>
              {ch5Result.substances.map((s) => (
                <div
                  key={s.id}
                  className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 text-[11px]"
                >
                  <div className="font-bold text-slate-900">{s.chemicalName}</div>
                  <div className="flex justify-between gap-2">
                    <span>CDI سرطان‌زا</span>
                    <FaSciValue value={s.cdiCarcinogenicUgM3} unit="µg/m³" />
                  </div>
                  <div className="flex justify-between gap-2">
                    <span>ریسک سرطان‌زایی</span>
                    <FaSciValue value={s.inhalationCancerRisk} />
                  </div>
                  <div className="flex justify-between gap-2 text-slate-600">
                    <span>نسبت خطر (HQ)</span>
                    <FaSciValue value={s.inhalationHq} />
                  </div>
                </div>
              ))}
            </div>

            {/* Book Controls */}
            <div className="space-y-2">
              <span className="font-bold text-slate-800 block">اقدام پیشنهادی کتاب</span>
              {ch5Result.recommendedControls.map((ctrl, idx) => (
                <p
                  key={idx}
                  className="bg-slate-50 p-3 rounded-2xl border border-slate-200 leading-relaxed text-[11px] text-slate-700"
                >
                  {ctrl}
                </p>
              ))}
            </div>

            <CitationList citations={ch5Result.citations} />

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenAICopilot({
                    method: 'EPA IRIS Chapter 5',
                    totalCancerRisk: ch5Result.totalCancerRisk,
                    maxNonCancerIndex: ch5Result.maxNonCancerIndex,
                  })
                }
                className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border border-slate-200 hover:bg-amber-50 text-slate-800 text-xs font-bold cursor-pointer transition-colors"
              >
                <Sparkles className="w-4 h-4 text-amber-600" />
                <span>تحلیل هوشمند</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 2 PANEL: CHAPTER 3 MDOSH MALAYSIA                                 */}
      {/* ===================================================================== */}
      {activeMethod === 'mdosh_ch3' && (
        <div
          role="tabpanel"
          id="panel-mdosh_ch3"
          aria-labelledby="tab-mdosh_ch3"
          className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
        >
          <div className="lg:col-span-2 space-y-4">
            {/* Group 1: HR */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
                <h2 className="text-sm font-bold text-slate-900">
                  گام ۱ — تعیین درجه خطر تنفسی HR (جدول ۳-۱)
                </h2>
                <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ch3HrMode === 'manual_unset'}
                    onChange={(e) => setCh3HrMode(e.target.checked ? 'manual_unset' : 'derived')}
                  />
                  <span>HR تعیین نشده است (اولویت ۱ در جدول ۳-۱۸)</span>
                </label>
              </div>

              <div className="space-y-1">
                <label className="block text-slate-700 font-bold">نام ماده شیمیایی</label>
                <input
                  type="text"
                  value={ch3ChemicalName}
                  onChange={(e) => setCh3ChemicalName(e.target.value)}
                  className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                {!ch3ChemicalName.trim() && (
                  <p className="text-[11px] text-amber-800">نام ماده شیمیایی را وارد کنید</p>
                )}
              </div>

              {ch3HrMode === 'derived' && (
                <div className="space-y-4">
                  {/* H-Codes */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                    <span className="font-bold text-slate-800 block">
                      کدهای خطر تنفسی (H-Codes — جدول ۳-۱)
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <select
                        value={ch3HCodeDraft}
                        onChange={(e) => setCh3HCodeDraft(e.target.value)}
                        className="flex-1 min-w-[200px] p-2 rounded-2xl border border-slate-200 bg-white font-mono font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                      >
                        {Object.entries(MDOSH_TABLE_3_1_INHALATION_RULES).map(([code, rule]) => (
                          <option key={code} value={code}>
                            {code} — {rule.highLabel}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          if (!ch3HCodeDraft.trim()) return;
                          setCh3HCodes((prev) => [
                            ...prev,
                            {
                              hCode: ch3HCodeDraft.trim().toUpperCase(),
                              ghsCategory: 'unspecified',
                            },
                          ]);
                        }}
                        className="px-4 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer transition-colors"
                      >
                        افزودن کد H
                      </button>
                    </div>

                    {ch3HCodes.length > 0 && (
                      <div className="space-y-2">
                        {ch3HCodes.map((entry, idx) => {
                          const rule =
                            MDOSH_TABLE_3_1_INHALATION_RULES[entry.hCode.toUpperCase()];
                          return (
                            <div
                              key={`${entry.hCode}-${idx}`}
                              className="flex flex-wrap items-center justify-between gap-2 bg-white p-3 rounded-2xl border border-slate-200"
                            >
                              <span className="font-mono font-bold text-slate-800">
                                {entry.hCode} {rule ? `(${rule.highLabel})` : ''}
                              </span>
                              <div className="flex items-center gap-2">
                                {rule?.isAmbiguous && (
                                  <select
                                    value={entry.ghsCategory ?? 'unspecified'}
                                    onChange={(e) =>
                                      setCh3HCodes((prev) =>
                                        prev.map((it, i) =>
                                          i === idx
                                            ? {
                                                ...it,
                                                ghsCategory: e.target
                                                  .value as MdoshGhsAmbiguityClass,
                                              }
                                            : it
                                        )
                                      )
                                    }
                                    className="p-2 rounded-2xl border border-amber-300 bg-amber-50 text-[11px] font-bold"
                                  >
                                    <option value="unspecified">
                                      ابهام طبقه GHS (پیش‌فرض بالاتر HR=۵)
                                    </option>
                                    <option value="higher_1_1A">طبقه ۱ / 1A (HR = ۵)</option>
                                    <option value="lower_1B_2">طبقه ۲ / 1B (HR = ۴)</option>
                                  </select>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    setCh3HCodes((prev) => prev.filter((_, i) => i !== idx))
                                  }
                                  className="text-slate-700 hover:text-slate-950 font-bold cursor-pointer px-2"
                                >
                                  حذف
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* R-Phrases via Appendix 1 */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                    <span className="font-bold text-slate-800 block">
                      تبدیل عبارت ریسک از جدول پیوست ۱ (فصل ۱۶)
                    </span>
                    <div className="flex flex-wrap gap-2">
                      <input
                        type="text"
                        value={ch3RPhraseDraft}
                        onChange={(e) => setCh3RPhraseDraft(e.target.value)}
                        placeholder="مثلاً R48/20 یا R36/37/38"
                        className="flex-1 min-w-[140px] p-2 rounded-2xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                        dir="ltr"
                      />
                      <select
                        value={ch3RPhysicalFormDraft}
                        onChange={(e) =>
                          setCh3RPhysicalFormDraft(
                            e.target.value as 'gas' | 'vapor' | 'dust_mist'
                          )
                        }
                        className="p-2 rounded-2xl border border-slate-200 bg-white font-bold"
                      >
                        <option value="vapor">بخار</option>
                        <option value="gas">گاز</option>
                        <option value="dust_mist">گردوغبار و میست</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => {
                          if (!ch3RPhraseDraft.trim()) return;
                          setCh3RPhrases((prev) => [
                            ...prev,
                            {
                              rPhrase: ch3RPhraseDraft.trim().toUpperCase(),
                              physicalForm: ch3RPhysicalFormDraft,
                            },
                          ]);
                        }}
                        className="px-4 py-2 rounded-2xl bg-slate-900 hover:bg-slate-800 text-white font-bold cursor-pointer"
                      >
                        افزودن عبارت R
                      </button>
                    </div>
                    {ch3RPhrases.length > 0 && (
                      <div className="flex flex-wrap gap-2">
                        {ch3RPhrases.map((r, i) => (
                          <span
                            key={i}
                            className="inline-flex items-center gap-2 px-3 py-1 rounded-2xl bg-white border border-slate-200 font-mono text-[11px]"
                          >
                            {r.rPhrase}
                            <button
                              type="button"
                              onClick={() =>
                                setCh3RPhrases((prev) => prev.filter((_, idx) => idx !== i))
                              }
                              className="text-slate-700 font-bold cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* LC50 */}
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                    <label className="inline-flex items-center gap-2 font-bold text-slate-800 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ch3UseLc50}
                        onChange={(e) => setCh3UseLc50(e.target.checked)}
                      />
                      <span>محاسبه بر اساس LC50 (ستون LC50 جدول ۳-۱)</span>
                    </label>
                    {ch3UseLc50 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                        <div className="space-y-1">
                          <label className="block font-bold text-slate-700">مقدار LC50</label>
                          <div className="relative flex items-center">
                            <input
                              type="number"
                              step="any"
                              value={ch3Lc50Value}
                              onChange={(e) => setCh3Lc50Value(Number(e.target.value))}
                              className={`w-full p-2 pl-16 rounded-2xl border bg-white font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                                ch3Lc50Value <= 0 ? 'border-amber-500' : 'border-slate-200'
                              }`}
                            />
                            <span
                              dir="ltr"
                              className="absolute left-3 text-[11px] text-slate-500 pointer-events-none"
                            >
                              {ch3Lc50Medium === 'gas_ppmV' ? 'ppmV' : 'mg/L'}
                            </span>
                          </div>
                          {ch3Lc50Value <= 0 && (
                            <p className="text-[11px] text-amber-800">
                              مقدار LC50 باید بزرگ‌تر از صفر باشد
                            </p>
                          )}
                        </div>

                        <div className="space-y-1">
                          <label className="block font-bold text-slate-700">حالت فیزیکی LC50</label>
                          <select
                            value={ch3Lc50Medium}
                            onChange={(e) => setCh3Lc50Medium(e.target.value as any)}
                            className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-bold"
                          >
                            <option value="vapor_mg_L">بخارات (mg/L)</option>
                            <option value="gas_ppmV">گازها (ppmV)</option>
                            <option value="dust_mist_mg_L">گردوغبار و میست (mg/L)</option>
                          </select>
                        </div>
                      </div>
                    )}
                  </div>

                  {ch3Result.hrDetail && ch3Result.hrDetail.unmappedEntries.length > 0 && (
                    <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300 text-slate-900 text-[11px]">
                      موارد خارج از جدول ۳-۱ یا جدول پیوست ۱ (تأییدنشده):{' '}
                      <span className="font-mono font-bold">
                        {ch3Result.hrDetail.unmappedEntries.join(', ')}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Group 2: ER */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                گام ۲ — تعیین درجه مواجهه تنفسی ER (بخش ۳-۲-۳)
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                {(
                  [
                    { id: 'quantitative_single', label: 'کمی منفرد (جدول ۳-۵)' },
                    { id: 'quantitative_cumulative', label: 'کمی مخلوط CEI (جدول ۳-۶)' },
                    { id: 'qualitative', label: 'کیفی (جداول ۳-۷ تا ۳-۱۵)' },
                    { id: 'manual_unset', label: 'ER تعیین‌نشده' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setCh3ErMode(m.id)}
                    className={`p-2 rounded-2xl border font-bold cursor-pointer transition-colors ${
                      ch3ErMode === m.id
                        ? 'bg-amber-500 text-slate-950 border-amber-500 shadow-sm'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-amber-50'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              {ch3ErMode === 'quantitative_single' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">غلظت اندازه‌گیری‌شده (X)</label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        step="any"
                        value={ch3QuantSingle.measuredX}
                        onChange={(e) =>
                          setCh3QuantSingle((p) => ({ ...p, measuredX: Number(e.target.value) }))
                        }
                        className={`w-full p-2 pl-16 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                          ch3QuantSingle.measuredX < 0 ? 'border-amber-500' : 'border-slate-200'
                        }`}
                      />
                      <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                        TWA/STEL
                      </span>
                    </div>
                    {ch3QuantSingle.measuredX < 0 && (
                      <p className="text-[11px] text-amber-800">غلظت نمی‌تواند منفی باشد</p>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">حد مجاز مواجهه (OEL)</label>
                    <div className="relative flex items-center">
                      <input
                        type="number"
                        step="any"
                        value={ch3QuantSingle.oel}
                        onChange={(e) =>
                          setCh3QuantSingle((p) => ({ ...p, oel: Number(e.target.value) }))
                        }
                        className={`w-full p-2 pl-12 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                          ch3QuantSingle.oel <= 0 ? 'border-amber-500' : 'border-slate-200'
                        }`}
                      />
                      <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                        OEL
                      </span>
                    </div>
                    {ch3QuantSingle.oel <= 0 && (
                      <p className="text-[11px] text-amber-800">حد مجاز OEL باید بزرگ‌تر از صفر باشد</p>
                    )}
                  </div>
                </div>
              )}

              {ch3ErMode === 'quantitative_cumulative' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-700">
                      شاخص مواجهه ترکیبی (رابطه ۳-۱)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setCh3QuantCumulative((prev) => [
                          ...prev,
                          { name: `ماده ${toFaDigits(prev.length + 1)}`, twa: 10, oel: 50 },
                        ])
                      }
                      className="px-3 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer"
                    >
                      افزودن ماده به مخلوط
                    </button>
                  </div>
                  {ch3QuantCumulative.map((row, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={row.name}
                        onChange={(e) =>
                          setCh3QuantCumulative((prev) =>
                            prev.map((it, i) => (i === idx ? { ...it, name: e.target.value } : it))
                          )
                        }
                        className="col-span-5 p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                      />
                      <input
                        type="number"
                        step="any"
                        value={row.twa}
                        onChange={(e) =>
                          setCh3QuantCumulative((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, twa: Number(e.target.value) } : it
                            )
                          )
                        }
                        placeholder="TWA"
                        className="col-span-3 p-2 rounded-2xl border border-slate-200 bg-slate-50 font-mono"
                      />
                      <input
                        type="number"
                        step="any"
                        value={row.oel}
                        onChange={(e) =>
                          setCh3QuantCumulative((prev) =>
                            prev.map((it, i) =>
                              i === idx ? { ...it, oel: Number(e.target.value) } : it
                            )
                          )
                        }
                        placeholder="OEL"
                        className="col-span-3 p-2 rounded-2xl border border-slate-200 bg-slate-50 font-mono"
                      />
                      {ch3QuantCumulative.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setCh3QuantCumulative((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="col-span-1 text-slate-700 font-bold cursor-pointer"
                        >
                          ×
                        </button>
                      )}
                    </div>
                  ))}
                  <div className="p-2 rounded-2xl bg-slate-50 border border-slate-200 font-mono">
                    CEI = {ch3Result.cei !== null ? toFaDigits(ch3Result.cei.toFixed(3)) : '—'}
                  </div>
                </div>
              )}

              {ch3ErMode === 'qualitative' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">
                        فرکانس مواجهه FR (جدول ۳-۷)
                      </label>
                      <select
                        value={ch3QualInput.fr}
                        onChange={(e) =>
                          setCh3QualInput((p) => ({ ...p, fr: Number(e.target.value) as any }))
                        }
                        className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                      >
                        <option value={5}>۵ — مکرر (۱ یا بیش از ۱ بار در روز/نوبت)</option>
                        <option value={4}>۴ — محتمل (بیش از ۱ بار در هفته)</option>
                        <option value={3}>۳ — گهگاهی (بیش از ۱ بار در ماه)</option>
                        <option value={2}>۲ — جزئی (بیش از ۱ بار در سال)</option>
                        <option value={1}>۱ — نامحتمل (۱ بار در سال یا بدون مواجهه)</option>
                      </select>
                    </div>

                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">
                        مدت تماس در نوبت (جدول ۳-۸)
                      </label>
                      <div className="relative flex items-center">
                        <input
                          type="number"
                          step="0.5"
                          value={ch3QualInput.exposureHoursPerShift ?? 3}
                          onChange={(e) =>
                            setCh3QualInput((p) => ({
                              ...p,
                              drMode: 'hours',
                              exposureHoursPerShift: Number(e.target.value),
                            }))
                          }
                          className="w-full p-2 pl-14 rounded-2xl border border-slate-200 bg-slate-50 font-mono"
                        />
                        <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                          ساعت
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">روش تعیین درجه رهایش</label>
                      <select
                        value={ch3QualInput.releaseMethod}
                        onChange={(e) =>
                          setCh3QualInput((p) => ({
                            ...p,
                            releaseMethod: e.target.value as MdoshReleaseMethod,
                          }))
                        }
                        className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                      >
                        <option value="boiling_point_room">
                          نقطه جوش در دمای اتاق ۲۰°C (جدول ۳-۱۰)
                        </option>
                        <option value="direct_reading">
                          قرائت مستقیم در برابر OEL (جدول ۳-۱۱)
                        </option>
                        <option value="manual_observation">
                          مشاهدات و غبارزایی جامد (جدول ۳-۱۰)
                        </option>
                        <option value="manual_above_room_chart_3_2">
                          دمای بالاتر از اتاق — شکل ۳-۲ (تأییدنشده از متن)
                        </option>
                      </select>
                    </div>

                    {ch3QualInput.releaseMethod === 'boiling_point_room' ? (
                      <div className="space-y-1">
                        <label className="block font-bold text-slate-700">نقطه جوش</label>
                        <div className="relative flex items-center">
                          <input
                            type="number"
                            value={ch3QualInput.boilingPointC ?? 110}
                            onChange={(e) =>
                              setCh3QualInput((p) => ({
                                ...p,
                                boilingPointC: Number(e.target.value),
                              }))
                            }
                            className="w-full p-2 pl-12 rounded-2xl border border-slate-200 bg-slate-50 font-mono"
                          />
                          <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                            °C
                          </span>
                        </div>
                      </div>
                    ) : ch3QualInput.releaseMethod === 'direct_reading' ? (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="space-y-1">
                          <label className="block font-bold text-slate-700">قرائت X</label>
                          <input
                            type="number"
                            step="any"
                            value={ch3QualInput.directReadingX ?? 0}
                            onChange={(e) =>
                              setCh3QualInput((p) => ({
                                ...p,
                                directReadingX: Number(e.target.value),
                              }))
                            }
                            className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-mono"
                          />
                        </div>
                        <div className="space-y-1">
                          <label className="block font-bold text-slate-700">حد OEL</label>
                          <input
                            type="number"
                            step="any"
                            value={ch3QualInput.directReadingOel ?? 100}
                            onChange={(e) =>
                              setCh3QualInput((p) => ({
                                ...p,
                                directReadingOel: Number(e.target.value),
                              }))
                            }
                            className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-mono"
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label className="block font-bold text-slate-700">درجه رهایش انتخابی</label>
                        <select
                          value={ch3QualInput.manualReleaseLevel ?? 'medium'}
                          onChange={(e) =>
                            setCh3QualInput((p) => ({
                              ...p,
                              manualReleaseLevel: e.target.value as QualitativeLevel3,
                            }))
                          }
                          className="w-full p-2 rounded-2xl border border-amber-300 bg-amber-50 font-bold"
                        >
                          <option value="low">کم</option>
                          <option value="medium">متوسط</option>
                          <option value="high">زیاد / بالا</option>
                        </select>
                        {ch3QualInput.releaseMethod === 'manual_above_room_chart_3_2' && (
                          <p className="text-[11px] text-amber-800">
                            تأییدنشده از متن: سطح را مطابق نمودار شکل ۳-۲ انتخاب کنید
                          </p>
                        )}
                      </div>
                    )}

                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">
                        نرخ تنفس و فعالیت (جدول ۳-۱۲)
                      </label>
                      <select
                        value={ch3QualInput.breathingRate}
                        onChange={(e) =>
                          setCh3QualInput((p) => ({
                            ...p,
                            breathingRate: e.target.value as QualitativeLevel3,
                          }))
                        }
                        className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                      >
                        <option value="low">کم (کار سبک، دور از منطقه تنفسی)</option>
                        <option value="medium">متوسط (کار متوسط، نزدیک منطقه تنفسی)</option>
                        <option value="high">زیاد (کار سنگین، در منطقه تنفسی)</option>
                      </select>
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-4 text-[11px]">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ch3QualInput.correctionPlusOne}
                        onChange={(e) =>
                          setCh3QualInput((p) => ({ ...p, correctionPlusOne: e.target.checked }))
                        }
                      />
                      <span>فاکتور تصحیح +۱ (جدول ۳-۱۴)</span>
                    </label>
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ch3QualInput.correctionMinusOne}
                        onChange={(e) =>
                          setCh3QualInput((p) => ({
                            ...p,
                            correctionMinusOne: e.target.checked,
                          }))
                        }
                      />
                      <span>فاکتور تصحیح -۱ (مصرف کم، جدول ۳-۱۴)</span>
                    </label>
                    <label className="inline-flex items-center gap-2 font-bold text-slate-900 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ch3QualInput.reportedIllnessWithoutControls}
                        onChange={(e) =>
                          setCh3QualInput((p) => ({
                            ...p,
                            reportedIllnessWithoutControls: e.target.checked,
                          }))
                        }
                      />
                      <span>گزارش بیماری شغلی بدون اقدام اصلاحی (ER = ۵)</span>
                    </label>
                  </div>

                  {ch3Result.qualDetail && (
                    <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 flex flex-wrap gap-4 text-[11px]">
                      <span>DR = {toFaDigits(ch3Result.qualDetail.dr ?? '—')}</span>
                      <span>FDR = {toFaDigits(ch3Result.qualDetail.fdr ?? '—')}</span>
                      <span>
                        MR = {toFaDigits(ch3Result.qualDetail.mrBeforeCorrection ?? '—')} ←{' '}
                        {toFaDigits(ch3Result.qualDetail.mrAfterCorrection ?? '—')}
                      </span>
                      <span>ER = {toFaDigits(ch3Result.qualDetail.er ?? '—')}</span>
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Group 3: Control Adequacy & Dermal Coming Soon */}
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                گام ۳ — کفایت کنترل‌ها و سطح ریسک (جدول ۳-۱۷ و ۳-۱۸)
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">کفایت اقدامات کنترلی</label>
                  <select
                    value={ch3ControlAdequacy}
                    onChange={(e) => setCh3ControlAdequacy(e.target.value as MdoshControlAdequacy)}
                    className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                  >
                    <option value="inadequate">ناکافی (خیر)</option>
                    <option value="adequate">کافی (بله)</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">سطح ریسک (کم / متوسط / بالا)</label>
                  {orgRrThresholds.configured ? (
                    <div className="p-2 rounded-2xl bg-slate-100 border border-slate-200 text-slate-900 font-bold">
                      مرز سازمان: کم ≤ {toFaDigits(orgRrThresholds.lowMax ?? '')}، متوسط ≤{' '}
                      {toFaDigits(orgRrThresholds.mediumMax ?? '')}
                    </div>
                  ) : (
                    <select
                      value={ch3UserRiskSelection}
                      onChange={(e) =>
                        setCh3UserRiskSelection(e.target.value as MdoshRiskLevelSelection)
                      }
                      className="w-full p-2 rounded-2xl border border-amber-300 bg-amber-50 font-bold"
                    >
                      <option value="unset">تعریف‌نشده — مرز توسط سازمان تعیین شود</option>
                      <option value="کم">کم</option>
                      <option value="متوسط">متوسط</option>
                      <option value="بالا">بالا</option>
                    </select>
                  )}
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-100 border border-slate-200 flex items-center justify-between gap-3">
                <div className="space-y-1">
                  <div className="font-bold text-slate-800 flex items-center gap-2">
                    <Lock className="w-4 h-4 text-slate-500" />
                    <span>ارزیابی مواجهه پوستی MDOSH (جدول‌های ۳-۲، ۳-۱۶ و ۳-۱۹)</span>
                  </div>
                  <p className="text-[11px] text-slate-500">
                    در فاز بعدی توسعه اضافه می‌شود
                  </p>
                </div>
                <span className="px-3 py-1 rounded-2xl bg-amber-200 text-slate-950 font-bold text-[11px] shrink-0">
                  به‌زودی
                </span>
              </div>
            </div>
          </div>

          {/* Sticky Results Column (Chapter 3 MDOSH) */}
          <aside className="lg:sticky lg:top-6 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">نتیجه روش MDOSH</h3>
              <span
                className={`px-3 py-1 rounded-2xl border text-[11px] font-bold ${ch3StatusBadge.className}`}
              >
                {ch3StatusBadge.text}
              </span>
            </div>

            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-[11px] text-slate-500 block">درجه خطر (HR)</span>
                <span className="text-xl font-bold text-slate-900">
                  {ch3Result.hr !== null ? toFaDigits(ch3Result.hr) : '—'}
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <span className="text-[11px] text-slate-500 block">درجه مواجهه (ER)</span>
                <span className="text-xl font-bold text-slate-900">
                  {ch3Result.er !== null ? toFaDigits(ch3Result.er) : '—'}
                </span>
              </div>
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-300">
                <span className="text-[11px] text-slate-700 block">امتیاز RR</span>
                <span className="text-xl font-bold text-slate-950">
                  {ch3Result.rr !== null ? toFaDigits(ch3Result.rr) : '—'}
                </span>
              </div>
            </div>

            {/* Numeric Scale Bar 1..25 (جدول ۳-۱۷) */}
            <div className="space-y-1">
              <div className="relative h-3 rounded-2xl overflow-hidden border border-slate-300 bg-slate-100">
                <div
                  style={{ width: `${ch3Result.rr ? (ch3Result.rr / 25) * 100 : 0}%` }}
                  className="h-full bg-amber-400 transition-all"
                />
                {ch3Result.rr !== null && (
                  <div
                    style={{
                      right: `clamp(0px, calc(${(ch3Result.rr / 25) * 100}% - 6px), calc(100% - 12px))`,
                    }}
                    className="absolute top-0 bottom-0 w-3 rounded-2xl bg-slate-950 border-2 border-white"
                  />
                )}
              </div>
              <div className="flex justify-between text-[11px] text-slate-600">
                <span>۱ (حداقل جدول ۳-۱۷)</span>
                <span>{ch3StatusBadge.text}</span>
                <span>۲۵ (حداکثر جدول ۳-۱۷)</span>
              </div>
            </div>

            {/* 5x5 Matrix Table 3-17 */}
            <div className="space-y-2">
              <span className="font-bold text-slate-800 block">ماتریس ۵×۵ جدول ۳-۱۷</span>
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-center border-collapse text-[11px]">
                  <thead>
                    <tr>
                      <th className="p-2 border-b border-l border-slate-200 bg-slate-100">HR \ ER</th>
                      {[1, 2, 3, 4, 5].map((erCol) => (
                        <th key={erCol} className="p-2 border-b border-slate-200 bg-slate-100">
                          {toFaDigits(erCol)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {[1, 2, 3, 4, 5].map((hrRow) => (
                      <tr key={hrRow}>
                        <th className="p-2 border-l border-slate-200 bg-slate-100">
                          {toFaDigits(hrRow)}
                        </th>
                        {[1, 2, 3, 4, 5].map((erCol) => {
                          const val = hrRow * erCol;
                          const isActive = ch3Result.hr === hrRow && ch3Result.er === erCol;
                          return (
                            <td
                              key={erCol}
                              className={`p-2 border-t border-slate-200 ${
                                isActive
                                  ? 'bg-amber-500 text-slate-950 font-bold'
                                  : 'bg-white text-slate-700'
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

            {/* Table 3-18 Priority */}
            <div
              className={`p-3 rounded-2xl border space-y-1 ${ch3StatusBadge.className}`}
            >
              <span className="font-bold block">
                اولویت اقدام اصلاحی (جدول ۳-۱۸) —{' '}
                {ch3Result.actionPriority !== null
                  ? `اولویت ${toFaDigits(ch3Result.actionPriority)}`
                  : 'تعیین‌نشده'}
              </span>
              <p className="text-[11px] leading-relaxed">{ch3Result.actionPriorityReason}</p>
            </div>

            <div className="space-y-2">
              <span className="font-bold text-slate-800 block">توصیه‌های کنترلی کتاب</span>
              {ch3Result.recommendedControls.map((ctrl, idx) => (
                <p
                  key={idx}
                  className="bg-slate-50 p-3 rounded-2xl border border-slate-200 leading-relaxed text-[11px] text-slate-700"
                >
                  {ctrl}
                </p>
              ))}
            </div>

            <CitationList citations={ch3Result.citations} />

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenAICopilot({
                    method: 'MDOSH Chapter 3',
                    chemicalName: ch3ChemicalName,
                    hr: ch3Result.hr,
                    er: ch3Result.er,
                    rr: ch3Result.rr,
                  })
                }
                className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border border-slate-200 hover:bg-amber-50 text-slate-800 text-xs font-bold cursor-pointer transition-colors"
              >
                <Sparkles className="w-4 h-4 text-amber-600" />
                <span>تحلیل هوشمند</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ===================================================================== */}
      {/* TAB 3 PANEL: CHAPTER 4 COSHH ESSENTIALS                               */}
      {/* ===================================================================== */}
      {activeMethod === 'coshh_ch4' && (
        <div
          role="tabpanel"
          id="panel-coshh_ch4"
          aria-labelledby="tab-coshh_ch4"
          className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start"
        >
          <div className="lg:col-span-2 space-y-4">
            <div className="bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
              <h2 className="text-sm font-bold text-slate-900 border-b border-slate-100 pb-3">
                ورودی‌های دسته‌بندی کنترلی COSHH Essentials (جدول‌های ۴-۱ تا ۴-۴)
              </h2>

              <div className="space-y-1">
                <label className="block font-bold text-slate-700">نام ماده شیمیایی</label>
                <input
                  type="text"
                  value={ch4ChemicalName}
                  onChange={(e) => setCh4ChemicalName(e.target.value)}
                  className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold focus:outline-none focus:ring-2 focus:ring-amber-500"
                />
                {!ch4ChemicalName.trim() && (
                  <p className="text-[11px] text-amber-800">نام ماده شیمیایی را وارد کنید</p>
                )}
              </div>

              {/* Exclusions check */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2">
                <span className="font-bold text-slate-800 block">
                  استثنائات دامنه کاربرد COSHH (بخش ۴-۳)
                </span>
                <div className="flex flex-wrap gap-4 text-[11px]">
                  {(
                    [
                      { id: 'pesticide', label: 'حشره‌کش‌ها' },
                      { id: 'pharmaceutical', label: 'مواد شیمیایی دارویی' },
                      { id: 'wood_dust_fume', label: 'فیوم یا غبار چوب' },
                    ] as const
                  ).map((ex) => (
                    <label key={ex.id} className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={ch4Exclusions.includes(ex.id)}
                        onChange={(e) =>
                          setCh4Exclusions((prev) =>
                            e.target.checked
                              ? [...prev, ex.id]
                              : prev.filter((item) => item !== ex.id)
                          )
                        }
                      />
                      <span>{ex.label}</span>
                    </label>
                  ))}
                </div>
                {ch4Result.isExcluded && ch4Result.exclusionMessage && (
                  <div className="p-3 rounded-2xl bg-amber-100 border border-amber-400 text-slate-950 font-bold flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
                    <span>{ch4Result.exclusionMessage}</span>
                  </div>
                )}
              </div>

              {/* Hazard Band Input */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-800">گروه خطر (جدول ۴-۱)</span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setCh4HazardMode('r_phrase_auto')}
                      className={`px-3 py-1 rounded-2xl font-bold cursor-pointer border ${
                        ch4HazardMode === 'r_phrase_auto'
                          ? 'bg-amber-500 text-slate-950 border-amber-500'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-amber-50'
                      }`}
                    >
                      بر اساس عبارات R / کد H
                    </button>
                    <button
                      type="button"
                      onClick={() => setCh4HazardMode('direct_band')}
                      className={`px-3 py-1 rounded-2xl font-bold cursor-pointer border ${
                        ch4HazardMode === 'direct_band'
                          ? 'bg-amber-500 text-slate-950 border-amber-500'
                          : 'bg-white border-slate-200 text-slate-700 hover:bg-amber-50'
                      }`}
                    >
                      انتخاب مستقیم از MSDS
                    </button>
                  </div>
                </div>

                {ch4HazardMode === 'r_phrase_auto' && (
                  <div className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {COSHH_TABLE_4_1_BANDS.map((b) => (
                        <div
                          key={b.band}
                          className="p-3 rounded-2xl bg-white border border-slate-200 space-y-2"
                        >
                          <span className="font-bold text-slate-900 block">
                            گروه {b.band} —{' '}
                            <span className="font-normal text-slate-600">{b.description}</span>
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {b.rPhrases.map((rp) => {
                              const active = ch4SelectedRPhrases.includes(rp);
                              return (
                                <button
                                  key={rp}
                                  type="button"
                                  onClick={() =>
                                    setCh4SelectedRPhrases((prev) =>
                                      active ? prev.filter((x) => x !== rp) : [...prev, rp]
                                    )
                                  }
                                  className={`px-2 py-1 rounded-2xl font-mono text-[11px] border cursor-pointer ${
                                    active
                                      ? 'bg-amber-500 text-slate-950 border-amber-500 font-bold'
                                      : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-amber-50'
                                  }`}
                                >
                                  {rp}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={ch4CustomPhraseInput}
                          onChange={(e) => setCh4CustomPhraseInput(e.target.value)}
                          placeholder="عبارت R دیگر (مثلاً R48)"
                          className="flex-1 p-2 rounded-2xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                          dir="ltr"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!ch4CustomPhraseInput.trim()) return;
                            setCh4SelectedRPhrases((prev) => [
                              ...prev,
                              ch4CustomPhraseInput.trim(),
                            ]);
                            setCh4CustomPhraseInput('');
                          }}
                          className="px-3 py-2 rounded-2xl bg-slate-900 text-white font-bold cursor-pointer"
                        >
                          افزودن
                        </button>
                      </div>

                      <div className="flex gap-2">
                        <input
                          type="text"
                          value={ch4HCodeDraft}
                          onChange={(e) => setCh4HCodeDraft(e.target.value)}
                          placeholder="کد H (فقط پیوست ۱)"
                          className="flex-1 p-2 rounded-2xl border border-slate-200 bg-white font-mono focus:outline-none focus:ring-2 focus:ring-amber-500"
                          dir="ltr"
                        />
                        <button
                          type="button"
                          onClick={() => {
                            if (!ch4HCodeDraft.trim()) return;
                            setCh4HCodes((prev) => [...prev, ch4HCodeDraft.trim().toUpperCase()]);
                            setCh4HCodeDraft('');
                          }}
                          className="px-3 py-2 rounded-2xl bg-slate-900 text-white font-bold cursor-pointer"
                        >
                          افزودن H
                        </button>
                      </div>
                    </div>

                    {(ch4SelectedRPhrases.length > 0 || ch4HCodes.length > 0) && (
                      <div className="flex flex-wrap gap-2">
                        {ch4SelectedRPhrases.map((rp, i) => (
                          <span
                            key={`rp-${i}`}
                            className="inline-flex items-center gap-2 px-3 py-1 rounded-2xl bg-amber-100 text-slate-950 font-mono text-[11px]"
                          >
                            {rp}
                            <button
                              type="button"
                              onClick={() =>
                                setCh4SelectedRPhrases((prev) =>
                                  prev.filter((_, idx) => idx !== i)
                                )
                              }
                              className="text-slate-900 font-bold cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                        {ch4HCodes.map((hc, i) => (
                          <span
                            key={`hc-${i}`}
                            className="inline-flex items-center gap-2 px-3 py-1 rounded-2xl bg-slate-200 text-slate-900 font-mono text-[11px]"
                          >
                            {hc}
                            <button
                              type="button"
                              onClick={() =>
                                setCh4HCodes((prev) => prev.filter((_, idx) => idx !== i))
                              }
                              className="text-slate-900 font-bold cursor-pointer"
                            >
                              ×
                            </button>
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">
                    {ch4HazardMode === 'direct_band'
                      ? 'انتخاب گروه خطر از MSDS'
                      : 'انتخاب نهایی گروه خطر (در موارد مبهم یا خارج از جدول ۴-۱ اجباری است)'}
                  </label>
                  <select
                    value={ch4ManualBand ?? ''}
                    onChange={(e) =>
                      setCh4ManualBand(
                        e.target.value === '' ? null : (e.target.value as CoshhHazardBand)
                      )
                    }
                    className={`w-full p-2 rounded-2xl border bg-white font-bold ${
                      ch4Result.hazardResolution.requiresManualSelection
                        ? 'border-amber-500'
                        : 'border-slate-200'
                    }`}
                  >
                    <option value="">
                      {ch4HazardMode === 'r_phrase_auto'
                        ? 'خودکار (فقط در صورت نگاشت یکتا از جدول ۴-۱)'
                        : 'انتخاب کنید...'}
                    </option>
                    <option value="A">گروه A — محرک چشم/پوست یا غیرخطرناک</option>
                    <option value="B">گروه B — زیان‌آور بر اثر یک بار مواجهه</option>
                    <option value="C">گروه C — بسیار محرک، خورنده یا سمی</option>
                    <option value="D">گروه D — بسیار سمی بر اثر یک بار مواجهه</option>
                    <option value="E">گروه E — خطر سرطان یا صدمات ژنتیکی (سطح ۴)</option>
                    <option value="S">گروه S — خطر تماس پوستی یا چشمی (سطح ۴)</option>
                  </select>
                  {ch4Result.hazardResolution.requiresManualSelection && (
                    <p className="text-[11px] text-amber-800">
                      تعیین گروه خطر به‌صورت خودکار یکتا نیست؛ لطفاً گروه خطر را از لیست بالا انتخاب کنید
                    </p>
                  )}
                </div>

                {ch4Result.hazardResolution.notes.length > 0 && (
                  <div className="space-y-1 text-[11px]">
                    {ch4Result.hazardResolution.notes.map((n, i) => (
                      <div
                        key={i}
                        className="p-2 rounded-2xl bg-amber-50 border border-amber-200 text-slate-800"
                      >
                        {n}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Scale & Volatility / Dustiness */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">حالت فیزیکی ماده</label>
                  <select
                    value={ch4PhysicalState}
                    onChange={(e) => setCh4PhysicalState(e.target.value as CoshhPhysicalState)}
                    className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                  >
                    <option value="liquid">مایع</option>
                    <option value="solid">جامد / پودر</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">مقیاس استفاده (جدول ۴-۲)</label>
                  <select
                    value={ch4ScaleOfUse}
                    onChange={(e) => setCh4ScaleOfUse(e.target.value as CoshhScaleOfUse)}
                    className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                  >
                    <option value="کم">
                      کم ({ch4PhysicalState === 'solid' ? 'گرم' : 'میلی‌لیتر'})
                    </option>
                    <option value="متوسط">
                      متوسط ({ch4PhysicalState === 'solid' ? 'کیلوگرم' : 'لیتر'})
                    </option>
                    <option value="زیاد">
                      زیاد ({ch4PhysicalState === 'solid' ? 'تن' : 'متر مکعب'})
                    </option>
                  </select>
                </div>

                {ch4PhysicalState === 'solid' ? (
                  <div className="space-y-1">
                    <label className="block font-bold text-slate-700">
                      درجه غبارزایی جامد (جدول ۴-۳)
                    </label>
                    <select
                      value={ch4SolidDustiness}
                      onChange={(e) => setCh4SolidDustiness(e.target.value as CoshhReleaseLevel)}
                      className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                    >
                      <option value="پایین">پایین (غیرشکننده، غبار کم؛ مثل قرص‌ها)</option>
                      <option value="متوسط">متوسط (کریستالی و گرانولی، غبار زودگذر)</option>
                      <option value="بالا">بالا (ذرات ریز و سبک؛ ابر غبار ماندگار)</option>
                    </select>
                  </div>
                ) : (
                  <>
                    <div className="space-y-1">
                      <label className="block font-bold text-slate-700">
                        دمای فرایند (جدول ۴-۳ / شکل ۴-۳)
                      </label>
                      <select
                        value={ch4LiquidTempMode}
                        onChange={(e) =>
                          setCh4LiquidTempMode(e.target.value as 'room_temp' | 'above_room_temp')
                        }
                        className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50 font-bold"
                      >
                        <option value="room_temp">دمای اتاق (محاسبه خودکار از جدول ۴-۳)</option>
                        <option value="above_room_temp">
                          دمای بالاتر از اتاق (انتخاب دستی از شکل ۴-۳ — تأییدنشده از متن)
                        </option>
                      </select>
                    </div>

                    {ch4LiquidTempMode === 'room_temp' ? (
                      <div className="space-y-1">
                        <label className="block font-bold text-slate-700">
                          نقطه جوش (مخلوط: کمترین نقطه جوش)
                        </label>
                        <div className="relative flex items-center">
                          <input
                            type="number"
                            value={ch4BoilingPointC}
                            onChange={(e) => setCh4BoilingPointC(Number(e.target.value))}
                            className={`w-full p-2 pl-12 rounded-2xl border bg-slate-50 font-mono focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                              !Number.isFinite(ch4BoilingPointC)
                                ? 'border-amber-500'
                                : 'border-slate-200'
                            }`}
                          />
                          <span className="absolute left-3 text-[11px] text-slate-500 pointer-events-none">
                            °C
                          </span>
                        </div>
                        {!Number.isFinite(ch4BoilingPointC) && (
                          <p className="text-[11px] text-amber-800">
                            نقطه جوش معتبر وارد کنید
                          </p>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-1">
                        <label className="block font-bold text-slate-700">
                          سطح فراریت از شکل ۴-۳ (تأییدنشده از متن)
                        </label>
                        <select
                          value={ch4ManualVolatilityAboveRoom}
                          onChange={(e) =>
                            setCh4ManualVolatilityAboveRoom(e.target.value as CoshhReleaseLevel)
                          }
                          className="w-full p-2 rounded-2xl border border-amber-300 bg-amber-50 font-bold"
                        >
                          <option value="پایین">پایین</option>
                          <option value="متوسط">متوسط</option>
                          <option value="بالا">بالا</option>
                        </select>
                      </div>
                    )}
                  </>
                )}

                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">توضیح مقدار مصرف</label>
                  <input
                    type="text"
                    value={ch4QuantityNote}
                    onChange={(e) => setCh4QuantityNote(e.target.value)}
                    className="w-full p-2 rounded-2xl border border-slate-200 bg-slate-50"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Sticky Results Column (Chapter 4 COSHH) */}
          <aside className="lg:sticky lg:top-6 bg-white rounded-2xl border border-slate-200 p-6 shadow-sm space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 pb-3">
              <h3 className="text-sm font-bold text-slate-900">نتیجه و کاربرگ COSHH</h3>
              <span
                className={`px-3 py-1 rounded-2xl border text-[11px] font-bold ${ch4StatusBadge.className}`}
              >
                {ch4StatusBadge.text}
              </span>
            </div>

            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50 space-y-3">
              <div className="text-center space-y-1">
                <span className="text-slate-600 block">رویکرد کنترلی مورد نیاز (جدول ۴-۴)</span>
                <span className="text-2xl font-bold text-slate-950 block">
                  {ch4Result.controlApproach
                    ? `سطح ${toFaDigits(ch4Result.controlApproach)}`
                    : 'ناقص'}
                </span>
                <span className="text-[11px] font-bold text-slate-700 block">
                  {ch4Result.controlApproachDescription ??
                    'گروه خطر یا قابلیت انتشار را تکمیل کنید'}
                </span>
              </div>

              {/* 4-Level Control Approach Scale Bar */}
              <div className="space-y-1 pt-2">
                <div className="relative grid grid-cols-4 gap-1">
                  {([1, 2, 3, 4] as const).map((lvl) => {
                    const isActive = ch4Result.controlApproach === lvl;
                    return (
                      <div
                        key={lvl}
                        className={`py-1 rounded-2xl text-center text-[11px] border ${
                          isActive
                            ? 'bg-amber-500 border-amber-500 text-slate-950 font-bold'
                            : 'bg-white border-slate-200 text-slate-600'
                        }`}
                      >
                        سطح {toFaDigits(lvl)}
                      </div>
                    );
                  })}
                </div>
                <div className="flex justify-between text-[11px] text-slate-600">
                  <span>قابل‌تحمل (سطح ۱)</span>
                  <span>محدوده احتیاط (سطح ۲)</span>
                  <span>غیرقابل‌تحمل (سطح ۳ و ۴)</span>
                </div>
              </div>
            </div>

            {/* Worksheet Preview (Table 4-5 without Exposure Group column) */}
            <div className="space-y-2">
              <span className="font-bold text-slate-800 block">خلاصه کاربرگ جدول ۴-۵</span>
              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-right text-[11px]">
                  <tbody className="divide-y divide-slate-200">
                    <tr>
                      <th className="p-2 bg-slate-50 font-bold w-28">ماده شیمیایی</th>
                      <td className="p-2">{ch4Result.worksheetRow.chemicalName}</td>
                    </tr>
                    <tr>
                      <th className="p-2 bg-slate-50 font-bold">عبارت ریسک</th>
                      <td className="p-2 font-mono">{ch4Result.worksheetRow.rPhraseText}</td>
                    </tr>
                    <tr>
                      <th className="p-2 bg-slate-50 font-bold">گروه خطر</th>
                      <td className="p-2 font-bold">{ch4Result.worksheetRow.hazardBandText}</td>
                    </tr>
                    <tr>
                      <th className="p-2 bg-slate-50 font-bold">فراریت / غبارزایی</th>
                      <td className="p-2">{ch4Result.worksheetRow.releaseText}</td>
                    </tr>
                    <tr>
                      <th className="p-2 bg-slate-50 font-bold">مقدار استفاده</th>
                      <td className="p-2">{ch4Result.worksheetRow.scaleText}</td>
                    </tr>
                    <tr>
                      <th className="p-2 bg-slate-50 font-bold">دسته کنترلی</th>
                      <td className="p-2 font-bold">
                        {ch4Result.worksheetRow.controlApproachText}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>

            <div className="space-y-2">
              <span className="font-bold text-slate-800 block">توصیه‌های کنترلی کتاب</span>
              {ch4Result.recommendedControls.map((ctrl, idx) => (
                <p
                  key={idx}
                  className="bg-slate-50 p-3 rounded-2xl border border-slate-200 leading-relaxed text-[11px] text-slate-700"
                >
                  {ctrl}
                </p>
              ))}
            </div>

            <CitationList citations={ch4Result.citations} />

            <div className="pt-4 border-t border-slate-100 flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() =>
                  onOpenAICopilot({
                    method: 'COSHH Essentials Chapter 4',
                    chemicalName: ch4ChemicalName,
                    hazardBand: ch4Result.hazardBand,
                    controlApproach: ch4Result.controlApproach,
                  })
                }
                className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-white border border-slate-200 hover:bg-amber-50 text-slate-800 text-xs font-bold cursor-pointer transition-colors"
              >
                <Sparkles className="w-4 h-4 text-amber-600" />
                <span>تحلیل هوشمند</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* ===================================================================== */}
      {/* ADMIN SETTINGS MODAL: TOXICITY REFERENCES & MDOSH RR THRESHOLDS       */}
      {/* ===================================================================== */}
      {isSettingsModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto shadow-sm border border-slate-200 p-6 space-y-6 text-xs">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900">
                  تنظیمات مدیریتی — جدول «مقادیر مرجع سمیت» و مرزهای ریسک سازمان
                </h2>
                <p className="text-[11px] text-slate-500">
                  {isAdmin
                    ? 'شما با دسترسی مدیر سامانه وارد شده‌اید و می‌توانید مقادیر مرجع و مرزهای RR را تأیید و ویرایش کنید.'
                    : 'مشاهده فقط‌خواندنی — فقط مدیر سامانه امکان افزودن یا تأیید مقادیر مرجع را دارد.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSettingsModalOpen(false)}
                className="p-2 rounded-2xl bg-slate-100 hover:bg-slate-200 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Section A: MDOSH RR Thresholds */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                مرزهای عددی سطح ریسک RR = HR × ER (فصل ۳ — جدول‌های ۳-۱۷ و ۳-۱۸)
              </h3>
              <p className="text-[11px] text-slate-600">
                در متن کتاب مرز عددی کم/متوسط/بالا ذکر نشده است؛ پیش‌فرض حالت «تعریف‌نشده» فعال است.
              </p>

              <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  disabled={!isAdmin}
                  checked={rrThresholdDraft.configured}
                  onChange={(e) =>
                    setRrThresholdDraft((p) => ({
                      ...p,
                      configured: e.target.checked,
                      lowMax: e.target.checked ? p.lowMax ?? 4 : null,
                      mediumMax: e.target.checked ? p.mediumMax ?? 12 : null,
                    }))
                  }
                />
                <span>فعال‌سازی مرزهای سازمانی</span>
              </label>

              {rrThresholdDraft.configured && (
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-1">
                  <div className="space-y-1">
                    <label className="block font-bold">حداکثر سطح کم</label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      disabled={!isAdmin}
                      value={rrThresholdDraft.lowMax ?? ''}
                      onChange={(e) =>
                        setRrThresholdDraft((p) => ({ ...p, lowMax: Number(e.target.value) }))
                      }
                      className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-bold">حداکثر سطح متوسط</label>
                    <input
                      type="number"
                      min={1}
                      max={24}
                      disabled={!isAdmin}
                      value={rrThresholdDraft.mediumMax ?? ''}
                      onChange={(e) =>
                        setRrThresholdDraft((p) => ({ ...p, mediumMax: Number(e.target.value) }))
                      }
                      className="w-full p-2 rounded-2xl border border-slate-200 bg-white font-mono"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block font-bold">تأییدکننده</label>
                    <input
                      type="text"
                      disabled={!isAdmin}
                      value={rrThresholdDraft.approvedBy ?? ''}
                      onChange={(e) =>
                        setRrThresholdDraft((p) => ({ ...p, approvedBy: e.target.value }))
                      }
                      className="w-full p-2 rounded-2xl border border-slate-200 bg-white"
                    />
                  </div>
                  <div className="flex items-end">
                    <button
                      type="button"
                      disabled={!isAdmin}
                      onClick={handleSaveOrgRrThresholds}
                      className="w-full p-2 rounded-2xl bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-slate-950 font-bold cursor-pointer"
                    >
                      ذخیره مرزهای RR
                    </button>
                  </div>
                </div>
              )}

              {!rrThresholdDraft.configured && isAdmin && (
                <button
                  type="button"
                  onClick={handleSaveOrgRrThresholds}
                  className="px-4 py-2 rounded-2xl bg-slate-900 text-white font-bold cursor-pointer"
                >
                  ثبت حالت تعریف‌نشده
                </button>
              )}
            </div>

            {/* Section B: Toxicity Reference Table */}
            <div className="space-y-3">
              <h3 className="text-sm font-bold text-slate-900">
                جدول مقادیر مرجع سمیت (IUR و RfC برای فصل ۵)
              </h3>

              <div className="overflow-x-auto rounded-2xl border border-slate-200">
                <table className="w-full text-right text-[11px]">
                  <thead className="bg-slate-100 text-slate-700">
                    <tr>
                      <th className="p-3">ماده شیمیایی</th>
                      <th className="p-3">IUR ((µg/m³)⁻¹)</th>
                      <th className="p-3">RfC (mg/m³)</th>
                      <th className="p-3">اندام هدف</th>
                      <th className="p-3">منبع / وضعیت</th>
                      <th className="p-3">تاریخ و تأییدکننده</th>
                      {isAdmin && <th className="p-3">عملیات</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200">
                    {toxicityRefs.map((row) => (
                      <tr key={row.id} className="hover:bg-slate-50">
                        <td className="p-3 font-bold">{row.chemicalName}</td>
                        <td className="p-3 font-mono" dir="ltr">
                          {row.iurPerUgM3 !== null
                            ? toFaDigits(formatSciAscii(row.iurPerUgM3))
                            : 'تأییدنشده'}
                        </td>
                        <td className="p-3 font-mono" dir="ltr">
                          {row.rfcMgM3 !== null
                            ? toFaDigits(formatSciAscii(row.rfcMgM3))
                            : 'تأییدنشده'}
                        </td>
                        <td className="p-3">{row.targetOrgan || '—'}</td>
                        <td className="p-3">{row.source}</td>
                        <td className="p-3">
                          {row.approvedDate || '—'} {row.approvedBy ? `(${row.approvedBy})` : ''}
                        </td>
                        {isAdmin && (
                          <td className="p-3">
                            {!row.isBookSeed && (
                              <button
                                type="button"
                                onClick={() =>
                                  persistToxicityRefs(
                                    toxicityRefs.filter((t) => t.id !== row.id)
                                  )
                                }
                                className="text-slate-700 hover:text-slate-950 font-bold cursor-pointer"
                              >
                                حذف
                              </button>
                            )}
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {isAdmin && (
                <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 space-y-3">
                  <span className="font-bold text-slate-900 block">
                    افزودن ردیف جدید در جدول مقادیر مرجع سمیت
                  </span>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <input
                      type="text"
                      value={newToxDraft.chemicalName}
                      onChange={(e) =>
                        setNewToxDraft((p) => ({ ...p, chemicalName: e.target.value }))
                      }
                      placeholder="نام ماده (مثلاً فرمالدهید)"
                      className="p-2 rounded-2xl border border-slate-200 bg-white font-bold"
                    />
                    <input
                      type="text"
                      value={newToxDraft.iurPerUgM3}
                      onChange={(e) =>
                        setNewToxDraft((p) => ({ ...p, iurPerUgM3: e.target.value }))
                      }
                      placeholder="IUR به (µg/m³)⁻¹"
                      className="p-2 rounded-2xl border border-slate-200 bg-white font-mono"
                      dir="ltr"
                    />
                    <input
                      type="text"
                      value={newToxDraft.rfcMgM3}
                      onChange={(e) =>
                        setNewToxDraft((p) => ({ ...p, rfcMgM3: e.target.value }))
                      }
                      placeholder="RfC به mg/m³"
                      className="p-2 rounded-2xl border border-slate-200 bg-white font-mono"
                      dir="ltr"
                    />
                    <input
                      type="text"
                      value={newToxDraft.targetOrgan}
                      onChange={(e) =>
                        setNewToxDraft((p) => ({ ...p, targetOrgan: e.target.value }))
                      }
                      placeholder="اندام هدف (برای تجمیع HI)"
                      className="p-2 rounded-2xl border border-slate-200 bg-white"
                    />
                    <input
                      type="text"
                      value={newToxDraft.source}
                      onChange={(e) => setNewToxDraft((p) => ({ ...p, source: e.target.value }))}
                      placeholder="منبع (مثلاً EPA IRIS 2024)"
                      className="p-2 rounded-2xl border border-slate-200 bg-white"
                    />
                    <input
                      type="text"
                      value={newToxDraft.approvedBy}
                      onChange={(e) =>
                        setNewToxDraft((p) => ({ ...p, approvedBy: e.target.value }))
                      }
                      placeholder="نام تأییدکننده"
                      className="p-2 rounded-2xl border border-slate-200 bg-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={handleAddToxicityRef}
                    className="px-4 py-2 rounded-2xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer"
                  >
                    ثبت و تأیید در جدول سمیت
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
