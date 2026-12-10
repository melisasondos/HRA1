import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Database,
  HeartPulse,
  Lock,
  RotateCcw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AlarpStatus,
  AssessmentRecord,
  AuthUser,
  NioshCouplingType,
  NioshFmDurationCategory,
  NioshReferenceTableRecord,
  NioshReferenceTableType,
} from '../types';
import { getStoredSession } from '../services/authService';
import {
  deleteNioshReferenceTableApi,
  fetchNioshReferenceTables,
  saveNioshReferenceTableApi,
} from '../services/nioshReferenceService';
import {
  BOOK_PAGE_PARTIAL_NOTE,
  EQ_9_1_CITATION,
  NIOSH_SUBFORMULA_UNVERIFIED_BADGE,
  TABLE_14_16_CITATION,
  convertGeneralErgoScoreToCohra,
  evaluateNioshRnle,
  evaluatePhysiologicalLoad,
  type BookCohraRiskLevel,
  type GeneralErgoMethod,
} from '../services/ergonomicRiskCalculators';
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

interface ErgonomicsHubProps {
  onSaveRecord?: (record: Omit<AssessmentRecord, 'id' | 'createdAt'>) => void;
  onOpenAICopilot: (prefill: any) => void;
  onOpenBookSource?: (chapter: number, section: string) => void;
  currentUser?: AuthUser | null;
}

type ErgoTabId = GeneralErgoMethod | 'niosh' | 'physiological';

const toFaDigits = (input: string | number): string => {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)] ?? d);
};

const parseNullableNumber = (raw: string): number | null => {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : null;
};

const COHRA_TONES: Record<BookCohraRiskLevel, { badgeTone: ModuleBadgeTone; boxClass: string }> = {
  ناچیز: { badgeTone: 'neutral', boxClass: 'bg-slate-50 border-slate-200 text-slate-900' },
  پایین: { badgeTone: 'neutral', boxClass: 'bg-slate-100 border-slate-300 text-slate-900' },
  متوسط: { badgeTone: 'amber', boxClass: 'bg-amber-50 border-amber-300 text-slate-900' },
  بالا: { badgeTone: 'amber', boxClass: 'bg-amber-50 border-amber-400 text-slate-950' },
  'خیلی بالا': { badgeTone: 'amberStrong', boxClass: 'bg-amber-100 border-amber-500 text-slate-950' },
};

const ALARP_TONES: Record<AlarpStatus, ModuleBadgeTone> = {
  پذیرفتنی: 'neutral',
  'قابل تحمل': 'neutral',
  'محدوده ALARP': 'amber',
  'غیرقابل تحمل': 'amberStrong',
};

const ERGO_TABS: ReadonlyArray<MethodTabItem<ErgoTabId>> = [
  { id: 'reba', name: '۱. روش REBA', chip: 'فصل ۱۴ · جدول ۱۴-۱۶', panelId: 'panel-ergo-reba' },
  { id: 'rula', name: '۲. روش RULA', chip: 'فصل ۱۴ · جدول ۱۴-۱۶', panelId: 'panel-ergo-rula' },
  { id: 'qec', name: '۳. روش QEC', chip: 'فصل ۱۴ · جدول ۱۴-۱۶', panelId: 'panel-ergo-qec' },
  { id: 'rosa', name: '۴. روش ROSA', chip: 'فصل ۱۴ · جدول ۱۴-۱۶', panelId: 'panel-ergo-rosa' },
  { id: 'niosh', name: '۵. معادله نایوش (NIOSH)', chip: 'خارج از کتاب · فصل ۰', panelId: 'panel-ergo-niosh' },
  { id: 'physiological', name: '۶. ارزیابی فیزیولوژیک', chip: 'فصل ۹ · بخش ۳-۹', panelId: 'panel-ergo-physiological' },
];

const GENERAL_METHOD_TABLE_14_16_SPECS: Record<
  GeneralErgoMethod,
  {
    title: string;
    scoreUnitLabel: string;
    placeholder: string;
    min: number;
    max?: number;
    step: string;
    helperText: string;
    rows: ReadonlyArray<{ range: string; level: BookCohraRiskLevel }>;
  }
> = {
  reba: {
    title: 'تبدیل امتیاز نهایی REBA به سطح ریسک COHRA',
    scoreUnitLabel: 'امتیاز نهایی REBA (عدد صحیح ۱ تا ۱۵)',
    placeholder: 'مثلاً 6',
    min: 1,
    max: 15,
    step: '1',
    helperText: 'امتیاز نهایی را از فرم رسمی همین روش بگیرید. فصل ۹ کتاب این روش را صرفاً در جدول ۹-۱ معرفی کرده و تبدیل به سطح COHRA طبق جدول ۱۴-۱۶ (ص ۳۴۷) انجام می‌شود.',
    rows: [
      { range: '۱', level: 'ناچیز' },
      { range: '۲ تا ۳', level: 'پایین' },
      { range: '۴ تا ۷', level: 'متوسط' },
      { range: '۸ تا ۱۰', level: 'بالا' },
      { range: '۱۱ تا ۱۵', level: 'خیلی بالا' },
    ],
  },
  rula: {
    title: 'تبدیل امتیاز نهایی RULA به سطح ریسک COHRA',
    scoreUnitLabel: 'امتیاز نهایی RULA (عدد صحیح ۱ یا بیشتر)',
    placeholder: 'مثلاً 4',
    min: 1,
    step: '1',
    helperText: 'امتیاز نهایی را از فرم رسمی همین روش بگیرید. فصل ۹ کتاب محاسبه جزئی RULA را ندارد و سطح ریسک مستقیماً از روی امتیاز نهایی در جدول ۱۴-۱۶ (ص ۳۴۷) استخراج می‌شود.',
    rows: [
      { range: '۱', level: 'ناچیز' },
      { range: '۲', level: 'پایین' },
      { range: '۳ یا ۴', level: 'متوسط' },
      { range: '۵ یا ۶', level: 'بالا' },
      { range: '۷ یا بیشتر', level: 'خیلی بالا' },
    ],
  },
  qec: {
    title: 'تبدیل درصد مواجهه QEC به سطح ریسک COHRA',
    scoreUnitLabel: 'امتیاز نهایی QEC (درصد ۰ تا ۱۰۰)',
    placeholder: 'مثلاً 45',
    min: 0,
    max: 100,
    step: '0.1',
    helperText: 'امتیاز نهایی را از فرم رسمی همین روش بگیرید. بازه‌های صریح کتاب در جدول ۱۴-۱۶ (ص ۳۴۷) بین ۲۰ تا ۲۱، ۴۰ تا ۴۱ و ۵۰ تا ۵۱ شکاف دارند و مقادیر میانی «خارج از بازه‌ی صریح جدول / تأییدنشده» علامت می‌خورند.',
    rows: [
      { range: 'تا ۲۰٪ (۰ تا ۲۰)', level: 'ناچیز' },
      { range: '۲۱٪ تا ۴۰٪', level: 'پایین' },
      { range: '۴۱٪ تا ۵۰٪', level: 'متوسط' },
      { range: '۵۱٪ تا ۷۰٪', level: 'بالا' },
      { range: 'بیش از ۷۰٪ (تا ۱۰۰٪)', level: 'خیلی بالا' },
    ],
  },
  rosa: {
    title: 'تبدیل امتیاز نهایی ROSA به سطح ریسک COHRA',
    scoreUnitLabel: 'امتیاز نهایی ROSA (عدد صحیح ۱ تا ۱۰)',
    placeholder: 'مثلاً 4',
    min: 1,
    max: 10,
    step: '1',
    helperText: 'امتیاز نهایی را از فرم رسمی همین روش بگیرید (بازه ۱ تا ۱۰). تطبیق مستقیم با ستون ROSA در جدول ۱۴-۱۶ (صفحه ۳۴۷ کتاب مرجع) انجام می‌شود.',
    rows: [
      { range: '۱', level: 'ناچیز' },
      { range: '۲ تا ۳', level: 'پایین' },
      { range: '۴', level: 'متوسط' },
      { range: '۵ تا ۷', level: 'بالا' },
      { range: '۸ یا بیشتر (تا ۱۰)', level: 'خیلی بالا' },
    ],
  },
};

const isGeneralTab = (tab: ErgoTabId): tab is GeneralErgoMethod =>
  tab === 'reba' || tab === 'rula' || tab === 'qec' || tab === 'rosa';

export const ErgonomicsHub: React.FC<ErgonomicsHubProps> = ({
  onOpenAICopilot,
  onOpenBookSource,
  currentUser,
}) => {
  const resolvedUser = currentUser ?? getStoredSession();
  const isAdmin = Boolean(resolvedUser?.isAdmin);

  const [activeTab, setActiveTab] = useState<ErgoTabId>('reba');

  // Independent states for Tabs 1–4 (never lost on tab switch)
  const [rebaScoreInput, setRebaScoreInput] = useState('6');
  const [rulaScoreInput, setRulaScoreInput] = useState('4');
  const [qecScoreInput, setQecScoreInput] = useState('45');
  const [rosaScoreInput, setRosaScoreInput] = useState('4');

  // Independent state for Tab 5: NIOSH (Outside Book, Ch 0)
  const [nioshLoadKg, setNioshLoadKg] = useState('25');
  const [nioshHCm, setNioshHCm] = useState('45');
  const [nioshVCm, setNioshVCm] = useState('30');
  const [nioshDCm, setNioshDCm] = useState('110');
  const [nioshAngleDeg, setNioshAngleDeg] = useState('60');
  const [nioshFreq, setNioshFreq] = useState('6');
  const [nioshDuration, setNioshDuration] = useState<NioshFmDurationCategory>('moderate');
  const [nioshCoupling, setNioshCoupling] = useState<NioshCouplingType>('fair');

  // Postgres-backed Admin NIOSH FM / CM Reference Tables
  const [nioshTables, setNioshTables] = useState<NioshReferenceTableRecord[]>([]);
  const [nioshTablesLoading, setNioshTablesLoading] = useState(false);
  const [nioshTablesError, setNioshTablesError] = useState<string | null>(null);
  const [isNioshModalOpen, setIsNioshModalOpen] = useState(false);
  const [modalTableType, setModalTableType] = useState<NioshReferenceTableType>('FM');
  const [modalCsvText, setModalCsvText] = useState('');
  const [modalSource, setModalSource] = useState('');
  const [modalApprovedDate, setModalApprovedDate] = useState(() => new Date().toLocaleDateString('fa-IR'));
  const [modalApprovedBy, setModalApprovedBy] = useState(() => resolvedUser?.fullName || '');
  const [modalNotes, setModalNotes] = useState('');
  const [modalSaving, setModalSaving] = useState(false);
  const [modalFeedback, setModalFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Independent state for Tab 6: Physiological Evaluation (Ch 9, Sec 9.3)
  const [physAge, setPhysAge] = useState('32');
  const [physRhr, setPhysRhr] = useState('72');
  const [physWhr, setPhysWhr] = useState('120');
  const [physVo2max, setPhysVo2max] = useState('3.0');
  const [physDurationMin, setPhysDurationMin] = useState('480');
  const [physWorkEnergy, setPhysWorkEnergy] = useState('5.8');
  const [physWorkVo2, setPhysWorkVo2] = useState('1.1');

  const loadNioshTables = async () => {
    setNioshTablesLoading(true);
    setNioshTablesError(null);
    try {
      const items = await fetchNioshReferenceTables();
      setNioshTables(items);
    } catch (err: unknown) {
      setNioshTablesError(err instanceof Error ? err.message : 'خطا در بارگذاری جدول‌های مرجع نایوش');
    } finally {
      setNioshTablesLoading(false);
    }
  };

  useEffect(() => {
    void loadNioshTables();
  }, []);

  const fmTable = useMemo(() => nioshTables.find((t) => t.tableType === 'FM') ?? null, [nioshTables]);
  const cmTable = useMemo(() => nioshTables.find((t) => t.tableType === 'CM') ?? null, [nioshTables]);

  // Pre-fill modal inputs when opening or switching FM/CM
  const openNioshReferenceModal = (targetType: NioshReferenceTableType = 'FM') => {
    setModalTableType(targetType);
    const existing = targetType === 'FM' ? fmTable : cmTable;
    setModalCsvText(existing?.csvText || '');
    setModalSource(existing?.source || '');
    setModalApprovedDate(existing?.approvedDate || new Date().toLocaleDateString('fa-IR'));
    setModalApprovedBy(existing?.approvedBy || resolvedUser?.fullName || '');
    setModalNotes(existing?.notes || '');
    setModalFeedback(null);
    setIsNioshModalOpen(true);
  };

  const handleSelectModalTableType = (nextType: NioshReferenceTableType) => {
    setModalTableType(nextType);
    const existing = nextType === 'FM' ? fmTable : cmTable;
    setModalCsvText(existing?.csvText || '');
    setModalSource(existing?.source || '');
    setModalApprovedDate(existing?.approvedDate || new Date().toLocaleDateString('fa-IR'));
    setModalApprovedBy(existing?.approvedBy || resolvedUser?.fullName || '');
    setModalNotes(existing?.notes || '');
    setModalFeedback(null);
  };

  const handleCsvFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      setModalCsvText(text);
      setModalFeedback(null);
    } catch {
      setModalFeedback({ type: 'error', message: 'خواندن فایل CSV با خطا مواجه شد.' });
    } finally {
      e.target.value = '';
    }
  };

  const handleSaveNioshReferenceTable = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    setModalSaving(true);
    setModalFeedback(null);
    try {
      const saved = await saveNioshReferenceTableApi(modalTableType, {
        csvText: modalCsvText,
        source: modalSource,
        approvedDate: modalApprovedDate,
        approvedBy: modalApprovedBy,
        notes: modalNotes,
      });
      setNioshTables((prev) => [...prev.filter((t) => t.tableType !== saved.tableType), saved]);
      setModalFeedback({
        type: 'success',
        message: `جدول ${saved.tableType} با ${toFaDigits(saved.rows.length)} ردیف با موفقیت در PostgreSQL ذخیره و تأیید شد.`,
      });
    } catch (err: unknown) {
      setModalFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در ذخیره جدول مرجع نایوش',
      });
    } finally {
      setModalSaving(false);
    }
  };

  const handleDeleteNioshReferenceTable = async (targetType: NioshReferenceTableType) => {
    if (!isAdmin) return;
    setModalSaving(true);
    setModalFeedback(null);
    try {
      await deleteNioshReferenceTableApi(targetType);
      setNioshTables((prev) => prev.filter((t) => t.tableType !== targetType));
      if (modalTableType === targetType) {
        setModalCsvText('');
        setModalSource('');
        setModalNotes('');
      }
      setModalFeedback({
        type: 'success',
        message: `جدول ${targetType} از پایگاه داده حذف شد.`,
      });
    } catch (err: unknown) {
      setModalFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'خطا در حذف جدول مرجع نایوش',
      });
    } finally {
      setModalSaving(false);
    }
  };

  // Pure Calculations
  const rebaResult = useMemo(
    () => convertGeneralErgoScoreToCohra('reba', parseNullableNumber(rebaScoreInput)),
    [rebaScoreInput]
  );
  const rulaResult = useMemo(
    () => convertGeneralErgoScoreToCohra('rula', parseNullableNumber(rulaScoreInput)),
    [rulaScoreInput]
  );
  const qecResult = useMemo(
    () => convertGeneralErgoScoreToCohra('qec', parseNullableNumber(qecScoreInput)),
    [qecScoreInput]
  );
  const rosaResult = useMemo(
    () => convertGeneralErgoScoreToCohra('rosa', parseNullableNumber(rosaScoreInput)),
    [rosaScoreInput]
  );

  const activeGeneralResult = useMemo(() => {
    if (activeTab === 'reba') return rebaResult;
    if (activeTab === 'rula') return rulaResult;
    if (activeTab === 'qec') return qecResult;
    if (activeTab === 'rosa') return rosaResult;
    return null;
  }, [activeTab, rebaResult, rulaResult, qecResult, rosaResult]);

  const nioshResult = useMemo(
    () =>
      evaluateNioshRnle(
        {
          loadWeightKg: parseNullableNumber(nioshLoadKg) ?? 0,
          hDistCm: parseNullableNumber(nioshHCm) ?? 0,
          vDistCm: parseNullableNumber(nioshVCm) ?? 0,
          dTravelCm: parseNullableNumber(nioshDCm) ?? 0,
          angleDeg: parseNullableNumber(nioshAngleDeg) ?? 0,
          freqLiftsPerMin: parseNullableNumber(nioshFreq) ?? 0,
          durationCategory: nioshDuration,
          coupling: nioshCoupling,
        },
        fmTable,
        cmTable
      ),
    [
      nioshLoadKg,
      nioshHCm,
      nioshVCm,
      nioshDCm,
      nioshAngleDeg,
      nioshFreq,
      nioshDuration,
      nioshCoupling,
      fmTable,
      cmTable,
    ]
  );

  const physResult = useMemo(
    () =>
      evaluatePhysiologicalLoad({
        ageYears: parseNullableNumber(physAge),
        rhrBpm: parseNullableNumber(physRhr),
        whrBpm: parseNullableNumber(physWhr),
        vo2maxLPerMin: parseNullableNumber(physVo2max),
        workDurationMinutes: parseNullableNumber(physDurationMin),
        workEnergyKcalPerMin: parseNullableNumber(physWorkEnergy),
        workVo2LPerMin: parseNullableNumber(physWorkVo2),
      }),
    [physAge, physRhr, physWhr, physVo2max, physDurationMin, physWorkEnergy, physWorkVo2]
  );

  const handleResetActiveTab = () => {
    if (activeTab === 'reba') setRebaScoreInput('');
    else if (activeTab === 'rula') setRulaScoreInput('');
    else if (activeTab === 'qec') setQecScoreInput('');
    else if (activeTab === 'rosa') setRosaScoreInput('');
    else if (activeTab === 'niosh') {
      setNioshLoadKg('25');
      setNioshHCm('45');
      setNioshVCm('30');
      setNioshDCm('110');
      setNioshAngleDeg('60');
      setNioshFreq('6');
      setNioshDuration('moderate');
      setNioshCoupling('fair');
    } else {
      setPhysAge('');
      setPhysRhr('');
      setPhysWhr('');
      setPhysVo2max('');
      setPhysDurationMin('');
      setPhysWorkEnergy('');
      setPhysWorkVo2('');
    }
  };

  // Dynamic Header & Info Bar metadata
  const headerSubtitle = useMemo(() => {
    if (isGeneralTab(activeTab)) {
      return `تبدیل امتیاز نهایی ${activeTab.toUpperCase()} به سطح ریسک COHRA مطابق جدول ۱۴-۱۶ (فصل ۹ و ۱۴ کتاب مرجع)`;
    }
    if (activeTab === 'niosh') {
      return 'معادله بازنگری‌شده‌ی بلند کردن بار نایوش (خارج از کتاب · فصل ۰) با جدول‌های مرجع FM/CM مدیر';
    }
    return 'ارزیابی فیزیولوژیک بار کار: روابط ۹-۱ تا ۹-۳، ظرفیت PWC و طبقه‌بندی شدت فعالیت جدول ۹-۴ (فصل ۹ و ۱۴ کتاب مرجع)';
  }, [activeTab]);

  const infoMeta = useMemo(() => {
    if (isGeneralTab(activeTab)) {
      const upper = activeTab.toUpperCase();
      return {
        summaryLine1: `فصل ۹ کتاب مرجع روش‌های عمومی ارگونومی (جدول ۹-۱) را معرفی می‌کند؛ تبدیل امتیاز نهایی ${upper} به سطح ریسک COHRA بر پایه جدول ۱۴-۱۶ انجام می‌شود.`,
        summaryLine2: 'امتیاز نهایی باید مستقیماً از فرم رسمی همان روش وارد شود؛ محاسبه‌ی جزئی REBA/RULA/QEC/ROSA در کتاب نیامده است.',
        formula: `${upper} Score → Table 14-16 → COHRA Level`,
        sourceChapter: 14,
        sourceSection: 'بخش ۳-۴-۱۴',
        sourceText: 'منبع: کتاب، فصل ۱۴، بخش ۳-۴-۱۴ (جدول ۱۴-۱۶، صفحه دقیق: ص ۳۴۷) و فصل ۹، جدول ۹-۱',
        sourceNote: 'جدول ۱۴-۱۶ دارای صفحه دقیق ۳۴۷؛ صفحه جدول ۹-۱: تأییدنشده',
      };
    }
    if (activeTab === 'niosh') {
      return {
        summaryLine1: 'معادله بازنگری‌شده‌ی NIOSH خارج از کتاب مرجع است (فصل ۹ صرفاً برنامه ۷ گامی مدیریت ارگونومی NIOSH را معرفی می‌کند).',
        summaryLine2: 'تا بارگذاری و تأیید فایل‌های CSV جدول‌های FM و CM در مودال مدیریتی، مقادیر RWL و LI نمایش داده نمی‌شوند.',
        formula: 'RWL = LC × HM × VM × DM × AM × FM × CM   |   LI = L / RWL',
        sourceChapter: 0,
        sourceSection: 'خارج از کتاب',
        sourceText: 'منبع: خارج از کتاب مرجع (فصل ۰) — جدول‌های FM و CM از پایگاه داده PostgreSQL',
        sourceNote: 'یادآوری کتاب (فصل ۱۴): برای باربری در COHRA از WISHA و اسنوک (OEL کشوری) استفاده می‌شود.',
      };
    }
    return {
      summaryLine1: 'ارزیابی ظرفیت کار فیزیولوژیک (PWC)، حداکثر ضربان قلب (MHR / MWHR) و درصد توان هوازی مصرفی (%VO2max) در بخش ۹.۳.',
      summaryLine2: 'مبنای لگاریتم رابطه ۹-۱ از متن کتاب مشخص نیست؛ استنباط شد (لگاریتم پایه ۱۰، سازگار با ۳۳٪ برای ۴۸۰ دقیقه).',
      formula: 'PWC = ((log10(5700) − log10(t)) / 3.1) × (VO2max × 5)   |   MWHR = (220−Age)/3 + RHR',
      sourceChapter: 9,
      sourceSection: 'بخش ۳-۹',
      sourceText: 'منبع: کتاب، فصل ۹، بخش ۳-۹ (رابطه ۹-۱ ص ۲۰۷، روابط ۹-۲ و ۹-۳ و جدول ۹-۴)',
      sourceNote: BOOK_PAGE_PARTIAL_NOTE,
    };
  }, [activeTab]);

  // Status badge helper for ResultCard
  const activeResultBadge = useMemo((): { label: string; tone: ModuleBadgeTone } => {
    if (isGeneralTab(activeTab) && activeGeneralResult) {
      if (activeGeneralResult.cohraLevel) {
        return {
          label: activeGeneralResult.cohraLevel,
          tone: COHRA_TONES[activeGeneralResult.cohraLevel].badgeTone,
        };
      }
      return { label: 'تأییدنشده', tone: 'amber' };
    }
    if (activeTab === 'niosh') {
      if (!nioshResult.evaluationReady) {
        return { label: 'FM/CM تأییدنشده', tone: 'amber' };
      }
      return { label: 'تفسیر LI تأییدنشده', tone: 'neutral' };
    }
    if (physResult.alarpMapping.alarpStatus) {
      return {
        label: physResult.summaryRiskLevel,
        tone: ALARP_TONES[physResult.alarpMapping.alarpStatus],
      };
    }
    return { label: 'تأییدنشده', tone: 'amber' };
  }, [activeTab, activeGeneralResult, nioshResult, physResult]);

  return (
    <div dir="rtl" className="space-y-4 pb-12 text-right font-normal text-slate-800">
      {/* 1) Compact Header Card */}
      <ModuleHeader
        title="ارزیابی ریسک عوامل ارگونومی محیط کار"
        subtitle={headerSubtitle}
        icon={activeTab === 'physiological' ? <HeartPulse className="w-6 h-6" /> : <Activity className="w-6 h-6" />}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={activeTab === 'niosh' ? 'amber' : 'neutral'}>
              {activeTab === 'niosh'
                ? 'خارج از کتاب · فصل ۰'
                : activeTab === 'physiological'
                  ? 'فصل ۹ کتاب مرجع · بخش ۹.۳'
                  : 'فصل ۱۴ کتاب مرجع · جدول ۱۴-۱۶'}
            </Badge>
            <Badge tone="neutral">فصل ۹ و ۱۴ کتاب مرجع</Badge>
          </div>
        }
      />

      {/* 2) 6-Tab Segmented Navigation */}
      <MethodTabs
        tabs={ERGO_TABS}
        activeId={activeTab}
        onChange={setActiveTab}
        ariaLabel="روش‌های ارزیابی عوامل ارگونومی"
        idPrefix="tab-ergo"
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
      {/* TABS 1–4: REBA / RULA / QEC / ROSA -> TABLE 14-16 COHRA CONVERSION  */}
      {/* =================================================================== */}
      {isGeneralTab(activeTab) && activeGeneralResult && (
        <div
          role="tabpanel"
          id={`panel-ergo-${activeTab}`}
          aria-labelledby={`tab-ergo-${activeTab}`}
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          <div className="lg:col-span-7 space-y-4">
            <FieldGroup
              title={GENERAL_METHOD_TABLE_14_16_SPECS[activeTab].title}
              subtitle="امتیاز نهایی را از فرم رسمی همین روش بگیرید"
              headerExtra={
                <button
                  type="button"
                  onClick={handleResetActiveTab}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>پاک‌کردن</span>
                </button>
              }
            >
              <div className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-xs text-slate-800 leading-relaxed">
                {GENERAL_METHOD_TABLE_14_16_SPECS[activeTab].helperText}
              </div>

              <div className="space-y-1.5">
                <label className="block font-bold text-slate-800">
                  {GENERAL_METHOD_TABLE_14_16_SPECS[activeTab].scoreUnitLabel}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    dir="ltr"
                    min={GENERAL_METHOD_TABLE_14_16_SPECS[activeTab].min}
                    max={GENERAL_METHOD_TABLE_14_16_SPECS[activeTab].max}
                    step={GENERAL_METHOD_TABLE_14_16_SPECS[activeTab].step}
                    placeholder={GENERAL_METHOD_TABLE_14_16_SPECS[activeTab].placeholder}
                    value={
                      activeTab === 'reba'
                        ? rebaScoreInput
                        : activeTab === 'rula'
                          ? rulaScoreInput
                          : activeTab === 'qec'
                            ? qecScoreInput
                            : rosaScoreInput
                    }
                    onChange={(e) => {
                      const val = e.target.value;
                      if (activeTab === 'reba') setRebaScoreInput(val);
                      else if (activeTab === 'rula') setRulaScoreInput(val);
                      else if (activeTab === 'qec') setQecScoreInput(val);
                      else setRosaScoreInput(val);
                    }}
                    className="w-full p-3 rounded-xl border border-slate-300 bg-slate-50 font-mono text-sm font-bold text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500"
                  />
                  {activeTab === 'qec' && <span className="font-bold text-slate-600">٪</span>}
                </div>
              </div>

              {/* Exact Book Table 14-16 Reference Matrix for Active Method */}
              <div className="pt-2 space-y-2">
                <div className="font-bold text-slate-800">
                  مرجع تبدیل در جدول ۱۴-۱۶ کتاب (صفحه ۳۴۷):
                </div>
                <div className="overflow-hidden rounded-2xl border border-slate-200">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2.5 px-3">بازه امتیاز {activeTab.toUpperCase()}</th>
                        <th className="py-2.5 px-3">سطح ریسک COHRA</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {GENERAL_METHOD_TABLE_14_16_SPECS[activeTab].rows.map((row) => {
                        const isMatched = activeGeneralResult.cohraLevel === row.level;
                        return (
                          <tr key={row.range} className={isMatched ? 'bg-amber-50 font-bold' : 'bg-white'}>
                            <td className="py-2 px-3 text-slate-800">{row.range}</td>
                            <td className="py-2 px-3">
                              <Badge tone={COHRA_TONES[row.level].badgeTone}>{row.level}</Badge>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </FieldGroup>
          </div>

          <div className="lg:col-span-5">
            <ResultCard
              title={`نتیجه تبدیل ${activeTab.toUpperCase()} به COHRA`}
              statusBadge={activeResultBadge}
              citations={activeGeneralResult.citations}
              citationsUnverifiedNote={BOOK_PAGE_PARTIAL_NOTE}
              onAiCopilot={() =>
                onOpenAICopilot({
                  method: activeTab,
                  finalScore: activeGeneralResult.rawScore,
                  cohraLevel: activeGeneralResult.cohraLevel,
                })
              }
            >
              {activeGeneralResult.cohraLevel ? (
                <div
                  className={`p-4 rounded-2xl border text-center space-y-1.5 ${
                    COHRA_TONES[activeGeneralResult.cohraLevel].boxClass
                  }`}
                >
                  <div className="text-[11px] font-bold text-slate-600">سطح ریسک COHRA (جدول ۱۴-۱۶)</div>
                  <div className="text-2xl font-black text-slate-950">{activeGeneralResult.cohraLevel}</div>
                  <div className="text-xs font-bold text-slate-700">
                    بازه منطبق: {activeGeneralResult.matchedRuleLabel}
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-2xl border border-amber-300 bg-amber-50 text-slate-900 space-y-1.5">
                  <div className="flex items-center gap-2 font-bold">
                    <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>{activeGeneralResult.riskLevelLabel}</span>
                  </div>
                  <p className="text-[11px] text-slate-700 leading-relaxed">
                    {activeGeneralResult.matchedRuleLabel}
                  </p>
                </div>
              )}

              <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-700">اولویت اقدام:</span>
                  <span className="font-bold text-slate-900">{activeGeneralResult.actionPriority}</span>
                </div>
                <div className="pt-2 border-t border-slate-200 space-y-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge tone="amber">{activeGeneralResult.alarpMapping.mappingBadgeLabel}</Badge>
                    <span className="font-bold text-slate-900">
                      {activeGeneralResult.alarpMapping.alarpStatus ?? 'تأییدنشده'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    {activeGeneralResult.alarpMapping.explanation}
                  </p>
                </div>
              </div>
            </ResultCard>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 5: NIOSH RNLE (OUTSIDE BOOK: chapterNumber=0, Admin CSV FM/CM)  */}
      {/* =================================================================== */}
      {activeTab === 'niosh' && (
        <div
          role="tabpanel"
          id="panel-ergo-niosh"
          aria-labelledby="tab-ergo-niosh"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          <div className="lg:col-span-7 space-y-4">
            <FieldGroup
              title="پارامترهای معادله بازنگری‌شده‌ی بلند کردن بار نایوش (RNLE)"
              subtitle="خارج از کتاب (فصل ۰) — ضرایب LC، HM، VM، DM و AM با منبع استاندارد NIOSH"
              headerExtra={
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => openNioshReferenceModal('FM')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer"
                  >
                    <Database className="w-3.5 h-3.5" />
                    <span>جدول‌های مرجع نایوش (FM / CM)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleResetActiveTab}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 font-bold cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>بازنشانی</span>
                  </button>
                </div>
              }
            >
              {/* Reference Table Verification Status Bar */}
              <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={fmTable?.status === 'admin_verified' ? 'neutral' : 'amber'}>
                    {fmTable?.status === 'admin_verified'
                      ? `جدول FM: ثبت‌شده (${toFaDigits(fmTable.rows.length)} ردیف)`
                      : 'جدول FM: بارگذاری‌نشده'}
                  </Badge>
                  <Badge tone={cmTable?.status === 'admin_verified' ? 'neutral' : 'amber'}>
                    {cmTable?.status === 'admin_verified'
                      ? `جدول CM: ثبت‌شده (${toFaDigits(cmTable.rows.length)} ردیف)`
                      : 'جدول CM: بارگذاری‌نشده'}
                  </Badge>
                </div>
                {nioshTablesLoading && <span className="text-[11px] text-slate-500">در حال خواندن از PostgreSQL...</span>}
                {nioshTablesError && <span className="text-[11px] text-amber-700 font-bold">{nioshTablesError}</span>}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">وزن واقعی بار (L — kg)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    step="0.1"
                    value={nioshLoadKg}
                    onChange={(e) => setNioshLoadKg(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">فاصله افقی از قوزک پا (H — cm)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={1}
                    step="1"
                    value={nioshHCm}
                    onChange={(e) => setNioshHCm(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">ارتفاع عمودی مبدا بار (V — cm)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    step="1"
                    value={nioshVCm}
                    onChange={(e) => setNioshVCm(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">مسافت جابجایی عمودی (D — cm)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={1}
                    step="1"
                    value={nioshDCm}
                    onChange={(e) => setNioshDCm(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">زاویه پیچش تنه (A — درجه)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={135}
                    step="1"
                    value={nioshAngleDeg}
                    onChange={(e) => setNioshAngleDeg(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">بسامد بلند کردن (F — مرتبه/دقیقه)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    step="0.2"
                    value={nioshFreq}
                    onChange={(e) => setNioshFreq(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">مدت زمان کار (Duration برای جدول FM)</label>
                  <select
                    value={nioshDuration}
                    onChange={(e) => setNioshDuration(e.target.value as NioshFmDurationCategory)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
                  >
                    <option value="short">کوتاه (≤ ۱ ساعت — short)</option>
                    <option value="moderate">متوسط (۱ تا ۲ ساعت — moderate)</option>
                    <option value="long">طولانی (۲ تا ۸ ساعت — long)</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">کیفیت دستگیره (Coupling برای جدول CM)</label>
                  <select
                    value={nioshCoupling}
                    onChange={(e) => setNioshCoupling(e.target.value as NioshCouplingType)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-800"
                  >
                    <option value="good">خوب (good)</option>
                    <option value="fair">متوسط (fair)</option>
                    <option value="poor">ضعیف (poor)</option>
                  </select>
                </div>
              </div>

              {/* Multipliers Table */}
              <div className="pt-2 space-y-2">
                <div className="font-bold text-slate-800">ضرایب هفت‌گانه معادله:</div>
                <div className="overflow-hidden rounded-2xl border border-slate-200">
                  <table className="w-full text-right border-collapse text-xs">
                    <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                      <tr>
                        <th className="py-2 px-3">ضریب</th>
                        <th className="py-2 px-3">مقدار</th>
                        <th className="py-2 px-3">وضعیت / منبع</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {nioshResult.multipliers.map((m) => (
                        <tr key={m.code} className="bg-white">
                          <td className="py-2 px-3 font-bold text-slate-800">
                            {m.label}
                          </td>
                          <td dir="ltr" className="py-2 px-3 font-mono font-bold text-slate-900">
                            {m.value !== null ? m.value : '—'}
                          </td>
                          <td className="py-2 px-3">
                            <Badge tone={m.value !== null && (m.code === 'FM' || m.code === 'CM') ? 'neutral' : 'amber'}>
                              {m.badge}
                            </Badge>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              {/* WISHA / Snook OEL Note from Ch 14 Table 14-17 */}
              <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 text-[11px] text-slate-700 leading-relaxed space-y-1">
                <div className="font-bold text-slate-900">
                  یادآوری روش COHRA در کتاب مرجع (فصل ۱۴، جدول ۱۴-۱۷):
                </div>
                <p>
                  برای فعالیت‌های بلند کردن، پایین آوردن، هل دادن و کشیدن بار در کاربرگ COHRA از روش‌های WISHA و جداول اسنوک استفاده می‌شود —{' '}
                  <strong>جدول‌ها از کتابچه‌ی OEL کشوری</strong>.
                </p>
              </div>
            </FieldGroup>
          </div>

          <div className="lg:col-span-5">
            <ResultCard
              title="نتیجه محاسبه نایوش (خارج از کتاب)"
              statusBadge={activeResultBadge}
              citations={nioshResult.citations}
            >
              {!nioshResult.evaluationReady ? (
                <div className="p-4 rounded-2xl border border-amber-400 bg-amber-50 text-slate-950 space-y-2.5">
                  <div className="flex items-center gap-2 font-bold">
                    <ShieldAlert className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>محاسبه RWL و LI مسدود است</span>
                  </div>
                  <p className="text-xs leading-relaxed text-slate-800">{nioshResult.blockingReason}</p>
                  <button
                    type="button"
                    onClick={() => openNioshReferenceModal(!fmTable ? 'FM' : 'CM')}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold text-xs cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    <span>{isAdmin ? 'بارگذاری CSV در مودال مدیریتی' : 'مشاهده وضعیت جدول‌های FM / CM'}</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-center space-y-1">
                      <span className="text-[11px] text-slate-600 font-bold block">حد وزن توصیه‌شده (RWL)</span>
                      <span dir="ltr" className="text-2xl font-black font-mono text-slate-950 block">
                        {nioshResult.rwlKg} kg
                      </span>
                    </div>
                    <div className="p-4 rounded-2xl bg-amber-50 border border-amber-300 text-center space-y-1">
                      <span className="text-[11px] text-slate-700 font-bold block">شاخص عددی LI</span>
                      <span dir="ltr" className="text-2xl font-black font-mono text-slate-950 block">
                        {nioshResult.liftingIndex}
                      </span>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-700">تفسیر ریسک:</span>
                      <Badge tone="amber">تأییدنشده</Badge>
                    </div>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{nioshResult.riskLevel}</p>
                  </div>
                </div>
              )}
            </ResultCard>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 6: PHYSIOLOGICAL EVALUATION (CHAPTER 9, SECTION 9.3)            */}
      {/* =================================================================== */}
      {activeTab === 'physiological' && (
        <div
          role="tabpanel"
          id="panel-ergo-physiological"
          aria-labelledby="tab-ergo-physiological"
          className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start"
        >
          <div className="lg:col-span-7 space-y-4">
            <FieldGroup
              title="پارامترهای ارزیابی فیزیولوژیک بار کار (فصل ۹، بخش ۹.۳)"
              subtitle="محاسبه ظرفیت کار فیزیولوژیک (PWC)، حداکثر ضربان قلب مجاز (MWHR) و جدول ۹-۴"
              headerExtra={
                <button
                  type="button"
                  onClick={handleResetActiveTab}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 font-bold cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>پاک‌کردن</span>
                </button>
              }
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">سن فرد (سال — رابطه ۹-۲)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={15}
                    max={80}
                    step="1"
                    value={physAge}
                    onChange={(e) => setPhysAge(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">ضربان قلب در استراحت (RHR — bpm)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={30}
                    max={150}
                    step="1"
                    value={physRhr}
                    onChange={(e) => setPhysRhr(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">ضربان قلب حین کار (WHR — bpm)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={30}
                    max={220}
                    step="0.5"
                    value={physWhr}
                    onChange={(e) => setPhysWhr(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">حداکثر اکسیژن مصرفی (VO2max — L/min)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0.5}
                    max={7}
                    step="0.1"
                    value={physVo2max}
                    onChange={(e) => setPhysVo2max(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">مدت زمان کار (t — دقیقه، رابطه ۹-۱)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={1}
                    max={1440}
                    step="1"
                    value={physDurationMin}
                    onChange={(e) => setPhysDurationMin(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">انرژی مصرفی حین کار (Kcal/min)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={30}
                    step="0.01"
                    value={physWorkEnergy}
                    onChange={(e) => setPhysWorkEnergy(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
                <div className="space-y-1 sm:col-span-2">
                  <label className="block font-bold text-slate-700">اکسیژن مصرفی حین کار (VO2 — L/min)</label>
                  <input
                    type="number"
                    dir="ltr"
                    min={0}
                    max={7}
                    step="0.05"
                    value={physWorkVo2}
                    onChange={(e) => setPhysWorkVo2(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-mono font-bold"
                  />
                </div>
              </div>

              <div className="p-3.5 rounded-2xl border border-amber-200 bg-amber-50 text-[11px] text-slate-800 leading-relaxed">
                <strong>توضیح علمی رابطه ۹-۱ (ص ۲۰۷):</strong> {physResult.pwcLogNote}
              </div>

              {/* Table 9-4 Assessment Breakdown */}
              {physResult.table94Assessments.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="font-bold text-slate-800">طبقه‌بندی شدت فعالیت طبق جدول ۹-۴:</div>
                  <div className="overflow-hidden rounded-2xl border border-slate-200">
                    <table className="w-full text-right border-collapse text-xs">
                      <thead className="bg-slate-50 text-slate-600 font-bold border-b border-slate-200">
                        <tr>
                          <th className="py-2 px-3">شاخص</th>
                          <th className="py-2 px-3">مقدار ورودی</th>
                          <th className="py-2 px-3">طبقه‌بندی جدول ۹-۴</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {physResult.table94Assessments.map((row) => (
                          <tr key={row.metricLabel} className="bg-white">
                            <td className="py-2 px-3 font-bold text-slate-800">{row.metricLabel}</td>
                            <td dir="ltr" className="py-2 px-3 font-mono font-bold text-slate-900">
                              {row.valueDisplay}
                            </td>
                            <td className="py-2 px-3">
                              <Badge tone={row.isBoundaryAmbiguity ? 'amber' : row.rank && row.rank >= 4 ? 'amberStrong' : 'neutral'}>
                                {row.intensityLabel}
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </FieldGroup>
          </div>

          <div className="lg:col-span-5">
            <ResultCard
              title="نتایج ارزیابی فیزیولوژیک (فصل ۹)"
              statusBadge={activeResultBadge}
              citations={physResult.citations}
              citationsUnverifiedNote={BOOK_PAGE_PARTIAL_NOTE}
              onAiCopilot={() =>
                onOpenAICopilot({
                  method: 'physiological',
                  pwcKcalPerMin: physResult.pwcKcalPerMin,
                  mwhrBpm: physResult.mwhrBpm,
                  vo2Percent: physResult.vo2Percent,
                  summaryRiskLevel: physResult.summaryRiskLevel,
                })
              }
            >
              <div className="grid grid-cols-2 gap-3">
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 block">ظرفیت کار PWC (رابطه ۹-۱)</span>
                  <span dir="ltr" className="text-xl font-black font-mono text-slate-950 block">
                    {physResult.pwcKcalPerMin !== null ? `${physResult.pwcKcalPerMin} Kcal/min` : '—'}
                  </span>
                  {physResult.meeKcalPerMin !== null && (
                    <span className="text-[11px] text-slate-500 block">
                      MEE = {toFaDigits(physResult.meeKcalPerMin)} Kcal/min
                    </span>
                  )}
                </div>

                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-1">
                  <span className="text-[11px] font-bold text-slate-600 block">ضربان مجاز MWHR (رابطه ۹-۳)</span>
                  <span dir="ltr" className="text-xl font-black font-mono text-slate-950 block">
                    {physResult.mwhrBpm !== null ? `${physResult.mwhrBpm} bpm` : '—'}
                  </span>
                  {physResult.mhrBpm !== null && (
                    <span className="text-[11px] text-slate-500 block">MHR = {toFaDigits(physResult.mhrBpm)} bpm</span>
                  )}
                </div>
              </div>

              <div className="p-3.5 rounded-2xl border border-slate-200 bg-white space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-slate-700">درصد VO2max:</span>
                  <span dir="ltr" className="font-mono font-bold text-slate-900">
                    {physResult.vo2Percent !== null ? `${physResult.vo2Percent}%` : '—'}
                  </span>
                </div>
                {physResult.vo2Judgment && (
                  <p className="text-[11px] text-slate-600">{physResult.vo2Judgment}</p>
                )}
                {physResult.pwcJudgment && (
                  <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold text-slate-700">قضاوت PWC:</span>
                    <Badge tone={physResult.pwcAmbiguous ? 'amber' : 'neutral'}>{physResult.pwcJudgment}</Badge>
                  </div>
                )}
                {physResult.hrJudgment && (
                  <div className="pt-1.5 border-t border-slate-100 flex flex-wrap items-center justify-between gap-1">
                    <span className="font-bold text-slate-700">قضاوت ضربان قلب:</span>
                    <Badge tone={physResult.hrAmbiguous ? 'amber' : 'neutral'}>{physResult.hrJudgment}</Badge>
                  </div>
                )}
              </div>

              <div className="p-3.5 rounded-2xl border border-slate-200 bg-slate-50 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge tone="amber">{physResult.alarpMapping.mappingBadgeLabel}</Badge>
                  <span className="font-bold text-slate-900">
                    {physResult.alarpMapping.alarpStatus ?? 'تأییدنشده'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 leading-relaxed">{physResult.alarpMapping.explanation}</p>
              </div>
            </ResultCard>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* ADMIN-ONLY MODAL: NIOSH FM & CM CSV REFERENCE TABLES                */}
      {/* =================================================================== */}
      {isNioshModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="جدول‌های مرجع نایوش"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs text-right text-xs"
        >
          <div className="bg-white rounded-3xl max-w-2xl w-full p-6 shadow-2xl border border-slate-200 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div className="flex items-center gap-2">
                <Database className="w-5 h-5 text-amber-600" />
                <h2 className="text-sm font-black text-slate-900">
                  جدول‌های مرجع نایوش (FM و CM) — ذخیره دائمی در PostgreSQL
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setIsNioshModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100 cursor-pointer"
                aria-label="بستن"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Table Selector */}
            <div className="grid grid-cols-2 gap-2">
              {(['FM', 'CM'] as NioshReferenceTableType[]).map((t) => {
                const rec = t === 'FM' ? fmTable : cmTable;
                const active = modalTableType === t;
                return (
                  <button
                    key={t}
                    type="button"
                    onClick={() => handleSelectModalTableType(t)}
                    className={`p-3 rounded-2xl border text-right transition-colors cursor-pointer ${
                      active
                        ? 'bg-amber-50 border-amber-400 text-slate-950 font-bold'
                        : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-white'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span>جدول {t}</span>
                      <Badge tone={rec ? 'neutral' : 'amber'}>
                        {rec ? `${toFaDigits(rec.rows.length)} ردیف` : 'خالی'}
                      </Badge>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-1 truncate">
                      {rec ? `منبع: ${rec.source}` : 'بارگذاری‌نشده'}
                    </div>
                  </button>
                );
              })}
            </div>

            {!isAdmin && (
              <div className="p-3.5 rounded-2xl border border-amber-300 bg-amber-50 flex items-center gap-2 text-slate-900 font-bold">
                <Lock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>فقط مدیر سامانه مجاز به بارگذاری یا حذف جدول‌های مرجع FM و CM است.</span>
              </div>
            )}

            <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200 space-y-1 text-[11px] text-slate-700">
              <div className="font-bold text-slate-900">سرستون‌های الزامی فایل CSV جدول {modalTableType}:</div>
              <code dir="ltr" className="block font-mono bg-white p-2 rounded-xl border border-slate-200 text-slate-800">
                {modalTableType === 'FM'
                  ? 'freq_lifts_per_min,duration_category,v_region,fm_value'
                  : 'coupling_type,v_region,cm_value'}
              </code>
              <div className="text-slate-500">
                {modalTableType === 'FM'
                  ? 'مقادیر مجاز duration_category: short | moderate | long و v_region: v_lt_75 | v_ge_75'
                  : 'مقادیر مجاز coupling_type: good | fair | poor و v_region: v_lt_75 | v_ge_75'}
              </div>
            </div>

            {modalFeedback && (
              <div
                className={`p-3 rounded-2xl border font-bold ${
                  modalFeedback.type === 'success'
                    ? 'bg-slate-100 border-slate-300 text-slate-900'
                    : 'bg-amber-50 border-amber-400 text-slate-950'
                }`}
              >
                {modalFeedback.message}
              </div>
            )}

            <form onSubmit={handleSaveNioshReferenceTable} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">منبع استاندارد (source) *</label>
                  <input
                    type="text"
                    required
                    disabled={!isAdmin}
                    placeholder="مثلاً کتابچه‌ی مرجع NIOSH 1994"
                    value={modalSource}
                    onChange={(e) => setModalSource(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold disabled:opacity-60"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">تاریخ تأیید (approvedDate)</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={modalApprovedDate}
                    onChange={(e) => setModalApprovedDate(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold disabled:opacity-60"
                  />
                </div>
                <div className="space-y-1">
                  <label className="block font-bold text-slate-700">تأییدکننده (approvedBy)</label>
                  <input
                    type="text"
                    disabled={!isAdmin}
                    value={modalApprovedBy}
                    onChange={(e) => setModalApprovedBy(e.target.value)}
                    className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 font-bold disabled:opacity-60"
                  />
                </div>
              </div>

              {isAdmin && (
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl border border-slate-200 bg-white hover:bg-amber-50 font-bold cursor-pointer">
                    <Upload className="w-4 h-4 text-amber-600" />
                    <span>انتخاب فایل CSV</span>
                    <input type="file" accept=".csv,text/csv" onChange={handleCsvFileUpload} className="hidden" />
                  </label>
                  <span className="text-[11px] text-slate-500">یا متن CSV را مستقیماً در کادر زیر وارد کنید.</span>
                </div>
              )}

              <div className="space-y-1">
                <label className="block font-bold text-slate-700">محتوای CSV جدول {modalTableType}</label>
                <textarea
                  dir="ltr"
                  rows={6}
                  disabled={!isAdmin}
                  value={modalCsvText}
                  onChange={(e) => setModalCsvText(e.target.value)}
                  placeholder={
                    modalTableType === 'FM'
                      ? 'freq_lifts_per_min,duration_category,v_region,fm_value'
                      : 'coupling_type,v_region,cm_value'
                  }
                  className="w-full p-3 rounded-xl border border-slate-200 bg-slate-50 font-mono text-[11px] disabled:opacity-60"
                />
              </div>

              <div className="space-y-1">
                <label className="block font-bold text-slate-700">توضیحات (اختیاری)</label>
                <input
                  type="text"
                  disabled={!isAdmin}
                  value={modalNotes}
                  onChange={(e) => setModalNotes(e.target.value)}
                  className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 disabled:opacity-60"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100">
                {isAdmin && (modalTableType === 'FM' ? fmTable : cmTable) ? (
                  <button
                    type="button"
                    disabled={modalSaving}
                    onClick={() => void handleDeleteNioshReferenceTable(modalTableType)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 text-rose-700 font-bold cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>حذف جدول {modalTableType}</span>
                  </button>
                ) : (
                  <span />
                )}

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setIsNioshModalOpen(false)}
                    className="px-4 py-2 rounded-xl border border-slate-200 hover:bg-slate-50 font-bold cursor-pointer"
                  >
                    بستن
                  </button>
                  {isAdmin && (
                    <button
                      type="submit"
                      disabled={modalSaving}
                      className="px-5 py-2 rounded-xl bg-amber-500 hover:bg-amber-600 text-slate-950 font-bold cursor-pointer disabled:opacity-50"
                    >
                      {modalSaving ? 'در حال ذخیره...' : `ثبت جدول ${modalTableType} در پایگاه داده`}
                    </button>
                  )}
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
