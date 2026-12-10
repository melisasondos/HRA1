/**
 * Pure calculation engines for Chemical Occupational Health Risk Assessment.
 * Grounded strictly in data/book/book_structured_v2.json:
 *   - Chapter 5 (بخش ۵-۲ تا ۵-۴): Quantitative Risk Assessment (EPA / RAIS)
 *   - Chapter 3 (بخش ۳-۲): Semi-Quantitative MDOSH Malaysia (3rd Ed. 2018) + Appendix 1 (Ch 16, p 414)
 *   - Chapter 4 (بخش ۴-۳ و ۴-۴): Control Banding - COSHH Essentials
 */

export type VerificationStatus =
  | 'verified_book'
  | 'admin_verified'
  | 'user_custom'
  | 'unverified';

export interface BookCitation {
  chapter: number;
  section: string;
  refLabel: string;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  note?: string;
}

export type ConcentrationUnit = 'ug/m3' | 'mg/m3' | 'ppm';

/**
 * Pure unit conversion between ug/m3, mg/m3, and ppm.
 * Book Ch 5 Example 5-2 explicitly uses: 1 mg = 1000 ug.
 * Conversion involving ppm requires molarMassGPerMol (> 0) and uses ideal gas molar volume Vm = R*T/P.
 */
export function convertConcentration(
  value: number,
  fromUnit: ConcentrationUnit,
  toUnit: ConcentrationUnit,
  options?: {
    molarMassGPerMol?: number | null;
    temperatureC?: number;
    pressureAtm?: number;
  }
): { value: number | null; error?: string } {
  if (!Number.isFinite(value) || value < 0) {
    return { value: null, error: 'غلظت باید عدد نامنفی معتبر باشد.' };
  }
  if (fromUnit === toUnit) {
    return { value };
  }

  let mgPerM3: number;
  if (fromUnit === 'mg/m3') {
    mgPerM3 = value;
  } else if (fromUnit === 'ug/m3') {
    mgPerM3 = value / 1000;
  } else {
    const mw = options?.molarMassGPerMol;
    if (!mw || !Number.isFinite(mw) || mw <= 0) {
      return { value: null, error: 'برای تبدیل از واحد ppm، جرم مولی (g/mol) الزامی است.' };
    }
    const tempK = 273.15 + (options?.temperatureC ?? 25);
    const pressureAtm = options?.pressureAtm ?? 1;
    if (tempK <= 0 || pressureAtm <= 0) {
      return { value: null, error: 'دما و فشار مرجع نامعتبر است.' };
    }
    const molarVolumeLPerMol = (0.082057366 * tempK) / pressureAtm;
    mgPerM3 = (value * mw) / molarVolumeLPerMol;
  }

  if (toUnit === 'mg/m3') {
    return { value: mgPerM3 };
  }
  if (toUnit === 'ug/m3') {
    return { value: mgPerM3 * 1000 };
  }

  const mw = options?.molarMassGPerMol;
  if (!mw || !Number.isFinite(mw) || mw <= 0) {
    return { value: null, error: 'برای تبدیل به واحد ppm، جرم مولی (g/mol) الزامی است.' };
  }
  const tempK = 273.15 + (options?.temperatureC ?? 25);
  const pressureAtm = options?.pressureAtm ?? 1;
  if (tempK <= 0 || pressureAtm <= 0) {
    return { value: null, error: 'دما و فشار مرجع نامعتبر است.' };
  }
  const molarVolumeLPerMol = (0.082057366 * tempK) / pressureAtm;
  return { value: (mgPerM3 * molarVolumeLPerMol) / mw };
}

// =============================================================================
// CHAPTER 5: QUANTITATIVE RISK ASSESSMENT (EPA / RAIS)
// =============================================================================

export interface ToxicityReferenceEntry {
  id: string;
  chemicalName: string;
  casNumber?: string;
  iurPerUgM3: number | null;
  rfcMgM3: number | null;
  targetOrgan: string;
  source: string;
  approvedDate: string;
  approvedBy: string;
  verificationStatus: VerificationStatus;
  isBookSeed?: boolean;
}

/**
 * Only values explicitly present in Chapter 5 text (Example 5-1 & Example 5-2)
 * are marked as verified_book. All others start empty (null) and unverified.
 */
export const DEFAULT_TOXICITY_REFERENCES: ToxicityReferenceEntry[] = [
  {
    id: 'tox-benzene',
    chemicalName: 'بنزن (Benzene)',
    casNumber: '71-43-2',
    iurPerUgM3: 7.8e-6,
    rfcMgM3: null,
    targetOrgan: 'خون / مغز استخوان (تاییدنشده از متن مثال)',
    source: 'فصل ۵، مثال ۵-۱ (نقل از EPA IRIS در کتاب)',
    approvedDate: 'مرجع کتاب',
    approvedBy: 'متن کتاب مرجع',
    verificationStatus: 'verified_book',
    isBookSeed: true,
  },
  {
    id: 'tox-ethylbenzene',
    chemicalName: 'اتیل‌بنزن (Ethylbenzene)',
    casNumber: '100-41-4',
    iurPerUgM3: 2.5e-6,
    rfcMgM3: null,
    targetOrgan: 'کبد / کلیه / شنوایی (تاییدنشده از متن مثال)',
    source: 'فصل ۵، مثال ۵-۱',
    approvedDate: 'مرجع کتاب',
    approvedBy: 'متن کتاب مرجع',
    verificationStatus: 'verified_book',
    isBookSeed: true,
  },
  {
    id: 'tox-acetonitrile',
    chemicalName: 'استونیتریل (Acetonitrile)',
    casNumber: '75-05-8',
    iurPerUgM3: null,
    rfcMgM3: 6e-2,
    targetOrgan: 'سیستمیک (مثال ۵-۲)',
    source: 'فصل ۵، مثال ۵-۲',
    approvedDate: 'مرجع کتاب',
    approvedBy: 'متن کتاب مرجع',
    verificationStatus: 'verified_book',
    isBookSeed: true,
  },
  {
    id: 'tox-toluene',
    chemicalName: 'تولوئن (Toluene)',
    casNumber: '108-88-3',
    iurPerUgM3: null,
    rfcMgM3: null,
    targetOrgan: '',
    source: 'EPA IRIS',
    approvedDate: '',
    approvedBy: '',
    verificationStatus: 'unverified',
  },
  {
    id: 'tox-xylene',
    chemicalName: 'زایلین (Xylene)',
    casNumber: '1330-20-7',
    iurPerUgM3: null,
    rfcMgM3: null,
    targetOrgan: '',
    source: 'EPA IRIS',
    approvedDate: '',
    approvedBy: '',
    verificationStatus: 'unverified',
  },
  {
    id: 'tox-vcm',
    chemicalName: 'وینیل کلراید منومر (VCM)',
    casNumber: '75-01-4',
    iurPerUgM3: null,
    rfcMgM3: null,
    targetOrgan: '',
    source: 'EPA IRIS',
    approvedDate: '',
    approvedBy: '',
    verificationStatus: 'unverified',
  },
  {
    id: 'tox-hexane',
    chemicalName: 'هگزان نرمال (n-Hexane)',
    casNumber: '110-54-3',
    iurPerUgM3: null,
    rfcMgM3: null,
    targetOrgan: '',
    source: 'EPA IRIS',
    approvedDate: '',
    approvedBy: '',
    verificationStatus: 'unverified',
  },
];

export type Ch5ExposureScenario = 'indoor' | 'outdoor' | 'construction' | 'custom';

export const CH5_SCENARIO_DEFAULTS: Record<
  Exclude<Ch5ExposureScenario, 'custom'>,
  {
    label: string;
    efDaysPerYear: number;
    ewWeeksPerYear?: number;
    dwDaysPerWeek?: number;
    edYears: number;
    etHoursPerDay: number;
    ltYears: number;
    citation: string;
  }
> = {
  indoor: {
    label: 'محیط روبسته (Indoor Worker)',
    efDaysPerYear: 250,
    edYears: 25,
    etHoursPerDay: 8,
    ltYears: 70,
    citation: 'جدول ۵-۱ و جدول ۵-۳',
  },
  outdoor: {
    label: 'محیط روباز (Outdoor Worker)',
    efDaysPerYear: 225,
    edYears: 25,
    etHoursPerDay: 8,
    ltYears: 70,
    citation: 'جدول ۵-۱ و جدول ۵-۳',
  },
  construction: {
    label: 'کارگر ساختمانی (Construction Worker)',
    efDaysPerYear: 250,
    ewWeeksPerYear: 50,
    dwDaysPerWeek: 5,
    edYears: 1,
    etHoursPerDay: 8,
    ltYears: 70,
    citation: 'رابطه ۵-۲، جدول ۵-۲، رابطه ۵-۶ و جدول ۵-۴',
  },
};

export interface Ch5SubstanceInput {
  id: string;
  chemicalName: string;
  concentration: number;
  concentrationUnit: ConcentrationUnit;
  molarMassGPerMol?: number | null;
  iurPerUgM3: number | null;
  iurSource?: string;
  iurVerification?: VerificationStatus;
  rfcMgM3: number | null;
  rfcSource?: string;
  rfcVerification?: VerificationStatus;
  targetOrgan?: string;
}

export interface Ch5ExposureParams {
  scenario: Ch5ExposureScenario;
  efDaysPerYear: number;
  ewWeeksPerYear?: number;
  dwDaysPerWeek?: number;
  edYears: number;
  etHoursPerDay: number;
  ltYears: number;
}

export interface Ch5SubstanceResult {
  id: string;
  chemicalName: string;
  cUgM3: number | null;
  cMgM3: number | null;
  conversionError?: string;
  cdiCarcinogenicUgM3: number | null;
  inhalationCancerRisk: number | null;
  iurStatus: VerificationStatus;
  cdiNonCarcinogenicMgM3: number | null;
  inhalationHq: number | null;
  rfcStatus: VerificationStatus;
  targetOrgan: string;
}

export interface Ch5TargetOrganHiGroup {
  targetOrgan: string;
  isOrganSpecified: boolean;
  substanceNames: string[];
  hi: number;
  exceedsThreshold: boolean;
}

export interface Ch5AssessmentResult {
  effectiveEfDaysPerYear: number;
  atCarcinogenicDays: number;
  atNonCarcinogenicDays: number;
  substances: Ch5SubstanceResult[];
  totalCancerRisk: number | null;
  hasAnyCancerRisk: boolean;
  cancerRiskBand: 'acceptable' | 'caution' | 'unacceptable' | 'critical_rais' | 'incomplete';
  cancerRiskBandLabel: string;
  raisColorCode: string;
  targetOrganHiGroups: Ch5TargetOrganHiGroup[];
  maxNonCancerIndex: number | null;
  nonCancerStatus: 'acceptable' | 'exceeds' | 'incomplete';
  nonCancerLabel: string;
  recommendedControls: string[];
  citations: BookCitation[];
}

export function calculateQuantitativeChemicalRisk(
  params: Ch5ExposureParams,
  substances: Ch5SubstanceInput[]
): Ch5AssessmentResult {
  const effectiveEf =
    params.scenario === 'construction' &&
    params.ewWeeksPerYear != null &&
    params.dwDaysPerWeek != null
      ? params.ewWeeksPerYear * params.dwDaysPerWeek
      : params.efDaysPerYear;

  const atCarcinogenicDays = params.ltYears * 365;
  const atNonCarcinogenicDays = params.edYears * 365;
  const etFractionOfDay = params.etHoursPerDay / 24;

  const substanceResults: Ch5SubstanceResult[] = substances.map((sub) => {
    const ugConv = convertConcentration(sub.concentration, sub.concentrationUnit, 'ug/m3', {
      molarMassGPerMol: sub.molarMassGPerMol,
    });
    const mgConv = convertConcentration(sub.concentration, sub.concentrationUnit, 'mg/m3', {
      molarMassGPerMol: sub.molarMassGPerMol,
    });

    const cUgM3 = ugConv.value;
    const cMgM3 = mgConv.value;

    let cdiCarcinogenicUgM3: number | null = null;
    if (cUgM3 !== null && atCarcinogenicDays > 0) {
      cdiCarcinogenicUgM3 =
        (cUgM3 * effectiveEf * params.edYears * etFractionOfDay) / atCarcinogenicDays;
    }

    let inhalationCancerRisk: number | null = null;
    if (cdiCarcinogenicUgM3 !== null && sub.iurPerUgM3 !== null && sub.iurPerUgM3 >= 0) {
      inhalationCancerRisk = cdiCarcinogenicUgM3 * sub.iurPerUgM3;
    }

    let cdiNonCarcinogenicMgM3: number | null = null;
    if (cMgM3 !== null && atNonCarcinogenicDays > 0) {
      cdiNonCarcinogenicMgM3 =
        (cMgM3 * effectiveEf * params.edYears * etFractionOfDay) / atNonCarcinogenicDays;
    }

    let inhalationHq: number | null = null;
    if (cdiNonCarcinogenicMgM3 !== null && sub.rfcMgM3 !== null && sub.rfcMgM3 > 0) {
      inhalationHq = cdiNonCarcinogenicMgM3 / sub.rfcMgM3;
    }

    return {
      id: sub.id,
      chemicalName: sub.chemicalName,
      cUgM3,
      cMgM3,
      conversionError: ugConv.error || mgConv.error,
      cdiCarcinogenicUgM3,
      inhalationCancerRisk,
      iurStatus: sub.iurVerification ?? (sub.iurPerUgM3 !== null ? 'user_custom' : 'unverified'),
      cdiNonCarcinogenicMgM3,
      inhalationHq,
      rfcStatus: sub.rfcVerification ?? (sub.rfcMgM3 !== null ? 'user_custom' : 'unverified'),
      targetOrgan: (sub.targetOrgan || '').trim(),
    };
  });

  const validCancerRisks = substanceResults
    .map((s) => s.inhalationCancerRisk)
    .filter((v): v is number => v !== null);
  const hasAnyCancerRisk = validCancerRisks.length > 0;
  const totalCancerRisk = hasAnyCancerRisk
    ? validCancerRisks.reduce((acc, v) => acc + v, 0)
    : null;

  let cancerRiskBand: Ch5AssessmentResult['cancerRiskBand'] = 'incomplete';
  let cancerRiskBandLabel = 'ناقص (مقدار IUR تأییدشده یا دستی وارد نشده است)';
  let raisColorCode = 'نامشخص';

  if (totalCancerRisk !== null) {
    if (totalCancerRisk < 1e-6) {
      cancerRiskBand = 'acceptable';
      cancerRiskBandLabel = 'ریسک قابل پذیرش (کمتر از ۱۰⁻⁶)';
      raisColorCode = 'بدون رنگ';
    } else if (totalCancerRisk <= 1e-4) {
      cancerRiskBand = 'caution';
      cancerRiskBandLabel = 'محدوده احتیاط (۱۰⁻⁶ تا ۱۰⁻⁴) — نیازمند تصمیم‌گیری برای کاهش ریسک';
      raisColorCode = 'زرد';
    } else if (totalCancerRisk <= 0.01) {
      cancerRiskBand = 'unacceptable';
      cancerRiskBandLabel = 'فراتر از ۱۰⁻⁴ — نیاز به اقدامات اصلاحی فوری و صرف هزینه';
      raisColorCode = 'سیاه';
    } else {
      cancerRiskBand = 'critical_rais';
      cancerRiskBandLabel = 'فراتر از ۰٫۰۱ (بسیار بحرانی) — نیاز به اقدامات اصلاحی فوری';
      raisColorCode = 'قرمز';
    }
  }

  // Group HQ into HI ONLY for chemicals sharing the same specified target organ (section 5-3-2)
  const organMap = new Map<string, Ch5TargetOrganHiGroup>();
  const unspecifiedGroups: Ch5TargetOrganHiGroup[] = [];

  for (const s of substanceResults) {
    if (s.inhalationHq === null) continue;
    if (!s.targetOrgan) {
      unspecifiedGroups.push({
        targetOrgan: `اندام هدف نامشخص (${s.chemicalName})`,
        isOrganSpecified: false,
        substanceNames: [s.chemicalName],
        hi: s.inhalationHq,
        exceedsThreshold: s.inhalationHq > 1,
      });
      continue;
    }
    const key = s.targetOrgan.toLowerCase();
    const existing = organMap.get(key);
    if (existing) {
      existing.substanceNames.push(s.chemicalName);
      existing.hi += s.inhalationHq;
      existing.exceedsThreshold = existing.hi > 1;
    } else {
      organMap.set(key, {
        targetOrgan: s.targetOrgan,
        isOrganSpecified: true,
        substanceNames: [s.chemicalName],
        hi: s.inhalationHq,
        exceedsThreshold: s.inhalationHq > 1,
      });
    }
  }

  const targetOrganHiGroups = [...organMap.values(), ...unspecifiedGroups];
  const maxNonCancerIndex =
    targetOrganHiGroups.length > 0
      ? Math.max(...targetOrganHiGroups.map((g) => g.hi))
      : null;

  let nonCancerStatus: Ch5AssessmentResult['nonCancerStatus'] = 'incomplete';
  let nonCancerLabel = 'ناقص (مقدار RfC برای محاسبه HQ/HI وارد نشده است)';
  if (maxNonCancerIndex !== null) {
    if (maxNonCancerIndex > 1) {
      nonCancerStatus = 'exceeds';
      nonCancerLabel = 'احتمال بروز اثرات غیرسرطان‌زایی وجود دارد (HQ/HI > 1)';
    } else {
      nonCancerStatus = 'acceptable';
      nonCancerLabel = 'ریسک غیرسرطان‌زایی در حد قابل قبول است (HQ/HI ≤ 1)';
    }
  }

  const recommendedControls: string[] = [];
  if (cancerRiskBand === 'unacceptable' || cancerRiskBand === 'critical_rais') {
    recommendedControls.push(
      'بر اساس بخش ۵-۲-۵ کتاب، با توجه به عبور ریسک سرطان‌زایی از آستانه ۱۰⁻⁴، اجرای اقدامات اصلاحی فوری و اختصاص هزینه برای کاهش مواجهه استنشاقی ضروری است.'
    );
  } else if (cancerRiskBand === 'caution') {
    recommendedControls.push(
      'بر اساس بخش ۵-۲-۵ کتاب، ریسک در محدوده احتیاط (۱۰⁻⁶ تا ۱۰⁻⁴) قرار دارد و باید تصمیم‌گیری لازم جهت کاهش ریسک (کاهش غلظت یا مدت/فرکانس مواجهه) انجام شود.'
    );
  } else if (cancerRiskBand === 'acceptable') {
    recommendedControls.push(
      'بر اساس بخش ۵-۲-۵ کتاب، ریسک سرطان‌زایی کمتر از ۱۰⁻⁶ (استاندارد ریسک قابل پذیرش) است؛ حفظ شرایط فعلی و پایش دوره‌ای توصیه می‌شود.'
    );
  }

  if (nonCancerStatus === 'exceeds') {
    recommendedControls.push(
      'بر اساس بخش ۵-۳-۲ کتاب، مقدار HQ یا HI برای اندام هدف بیش از ۱ است و احتمال بروز اثرات غیرسرطان‌زایی وجود دارد؛ کاهش مواجهه تا رسیدن به HQ < 1 ضروری است.'
    );
  } else if (nonCancerStatus === 'acceptable') {
    recommendedControls.push(
      'بر اساس بخش ۵-۳-۲ کتاب، نسبت خطر غیرسرطان‌زایی (HQ/HI) کمتر از ۱ و در حد قابل قبول است.'
    );
  }

  const citations: BookCitation[] = [
    {
      chapter: 5,
      section: 'بخش ۵-۲-۱',
      refLabel:
        params.scenario === 'construction'
          ? 'رابطه ۵-۲ و جدول ۵-۲ (محاسبه CDI کارگران ساختمانی)'
          : 'رابطه ۵-۱ و جدول ۵-۱ (محاسبه CDI محیط روبسته/روباز)',
      bookPage: params.scenario === 'construction' ? 117 : 116,
      pageKind: 'exact',
    },
    {
      chapter: 5,
      section: 'بخش ۵-۲-۳ و ۵-۲-۴',
      refLabel: 'رابطه ۵-۳ (Inhalation Risk = CDI × IUR) و رابطه ۵-۴ (Total Risk)',
      bookPage: 118,
      pageKind: 'exact',
    },
    {
      chapter: 5,
      section: 'بخش ۵-۲-۵ و بخش ۵-۴',
      refLabel: 'آستانه‌های ریسک سرطان‌زایی (ص ۱۱۹) و جدول ۵-۵ کدهای رنگی RAIS (ص ۱۲۶)',
      bookPage: 126,
      pageKind: 'exact',
    },
    {
      chapter: 5,
      section: 'بخش ۵-۳',
      refLabel: 'رابطه‌های ۵-۵، ۵-۶، ۵-۷ و جدول‌های ۵-۳ و ۵-۴ (ارزیابی غیرسرطان‌زایی HQ/HI)',
      bookPage: 120,
      pageKind: 'exact',
    },
  ];

  return {
    effectiveEfDaysPerYear: effectiveEf,
    atCarcinogenicDays,
    atNonCarcinogenicDays,
    substances: substanceResults,
    totalCancerRisk,
    hasAnyCancerRisk,
    cancerRiskBand,
    cancerRiskBandLabel,
    raisColorCode,
    targetOrganHiGroups,
    maxNonCancerIndex,
    nonCancerStatus,
    nonCancerLabel,
    recommendedControls,
    citations,
  };
}

// =============================================================================
// CHAPTER 16 APPENDIX 1: R-PHRASE TO H-STATEMENT CONVERSION
// =============================================================================

export interface Appendix1ConversionRow {
  rPhrase: string;
  rLabelRaw: string;
  physicalForm?: 'gas' | 'vapor' | 'dust_mist';
  hazardClassFa: string;
  hCode: string;
  hStatementFa: string;
}

/**
 * Exact rows extracted from جدول پیوست ۱ (Chapter 16, ordinal 1221).
 */
export const APPENDIX_1_R_TO_H: Appendix1ConversionRow[] = [
  { rPhrase: 'R20', rLabelRaw: 'Xn; R20', hazardClassFa: 'سمیت حاد طبقه ۴', hCode: 'H332', hStatementFa: 'در صورت استنشاق مضر است.' },
  { rPhrase: 'R21', rLabelRaw: 'Xn; R21', hazardClassFa: 'سمیت حاد طبقه ۴', hCode: 'H312', hStatementFa: 'در صورت تماس با پوست مضر است.' },
  { rPhrase: 'R22', rLabelRaw: 'Xn; R22', hazardClassFa: 'سمیت حاد طبقه ۴', hCode: 'H302', hStatementFa: 'در صورت بلع مضر است.' },
  { rPhrase: 'R23', rLabelRaw: 'T; R23 (گاز)', physicalForm: 'gas', hazardClassFa: 'سمیت حاد طبقه ۳', hCode: 'H331', hStatementFa: 'در صورت استنشاق سمی است.' },
  { rPhrase: 'R23', rLabelRaw: 'T; R23 (بخار)', physicalForm: 'vapor', hazardClassFa: 'سمیت حاد طبقه ۲', hCode: 'H330', hStatementFa: 'در صورت استنشاق کشنده است.' },
  { rPhrase: 'R23', rLabelRaw: 'T; R23 (گردوغبار و میست)', physicalForm: 'dust_mist', hazardClassFa: 'سمیت حاد طبقه ۳', hCode: 'H331', hStatementFa: 'در صورت استنشاق سمی است.' },
  { rPhrase: 'R24', rLabelRaw: 'T; R24', hazardClassFa: 'سمیت حاد طبقه ۳', hCode: 'H311', hStatementFa: 'در صورت تماس با پوست سمی است.' },
  { rPhrase: 'R25', rLabelRaw: 'T; R25', hazardClassFa: 'سمیت حاد طبقه ۳', hCode: 'H301', hStatementFa: 'در صورت بلع سمی است.' },
  { rPhrase: 'R26', rLabelRaw: 'T+; R26 (گاز)', physicalForm: 'gas', hazardClassFa: 'سمیت حاد طبقه ۲', hCode: 'H330', hStatementFa: 'در صورت استنشاق کشنده است.' },
  { rPhrase: 'R26', rLabelRaw: 'T+; R26 (بخار)', physicalForm: 'vapor', hazardClassFa: 'سمیت حاد طبقه ۱', hCode: 'H330', hStatementFa: 'در صورت استنشاق کشنده است.' },
  { rPhrase: 'R26', rLabelRaw: 'T+; R26 (گردوغبار و میست)', physicalForm: 'dust_mist', hazardClassFa: 'سمیت حاد طبقه ۲', hCode: 'H330', hStatementFa: 'در صورت استنشاق کشنده است.' },
  { rPhrase: 'R27', rLabelRaw: 'T+; R27', hazardClassFa: 'سمیت حاد طبقه ۱', hCode: 'H310', hStatementFa: 'در صورت تماس با پوست کشنده است.' },
  { rPhrase: 'R28', rLabelRaw: 'T+; R28', hazardClassFa: 'سمیت حاد طبقه ۲', hCode: 'H300', hStatementFa: 'در صورت بلع کشنده است.' },
  { rPhrase: 'R33', rLabelRaw: 'R33', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن در مواجهه مکرر طبقه ۲', hCode: 'H373', hStatementFa: 'ممکن است بر اثر مواجهه مکرر یا طولانی به اعضای بدن آسیب برساند.' },
  { rPhrase: 'R34', rLabelRaw: 'C; R34', hazardClassFa: 'تحریک یا خورنده پوست طبقه 1B', hCode: 'H314', hStatementFa: 'باعث سوختگی شدید پوست و آسیب چشم می‌شود.' },
  { rPhrase: 'R35', rLabelRaw: 'C; R35', hazardClassFa: 'تحریک یا خورنده پوست طبقه 1A', hCode: 'H314', hStatementFa: 'باعث سوختگی شدید پوست و آسیب چشم می‌شود.' },
  { rPhrase: 'R36', rLabelRaw: 'Xi; R36', hazardClassFa: 'آسیب یا تحریک جدی به چشم طبقه ۲', hCode: 'H319', hStatementFa: 'باعث تحریک شدید چشم می‌شود.' },
  { rPhrase: 'R37', rLabelRaw: 'Xi; R37', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن در یک مواجهه طبقه ۳', hCode: 'H335', hStatementFa: 'ممکن است باعث تحریک دستگاه تنفسی شود.' },
  { rPhrase: 'R38', rLabelRaw: 'Xi; R38', hazardClassFa: 'خورنده یا تحریک‌کننده پوست طبقه ۲', hCode: 'H315', hStatementFa: 'باعث تحریک پوست می‌شود.' },
  { rPhrase: 'R39/23', rLabelRaw: 'T; R39/23', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن در یک مواجهه طبقه ۱', hCode: 'H370', hStatementFa: 'منجر به آسیب اعضا می‌شود.' },
  { rPhrase: 'R39/24', rLabelRaw: 'T; R39/24', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن در یک مواجهه طبقه ۱', hCode: 'H370', hStatementFa: 'منجر به آسیب اعضا می‌شود.' },
  { rPhrase: 'R39/25', rLabelRaw: 'T; R39/25', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن در یک مواجهه طبقه ۱', hCode: 'H370', hStatementFa: 'منجر به آسیب اعضا می‌شود.' },
  { rPhrase: 'R39/26', rLabelRaw: 'T+; R39/26', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن در یک مواجهه طبقه ۱', hCode: 'H370', hStatementFa: 'منجر به آسیب اعضا می‌شود.' },
  { rPhrase: 'R39/27', rLabelRaw: 'T+; R39/27', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن در یک مواجهه طبقه ۱', hCode: 'H370', hStatementFa: 'منجر به آسیب اعضا می‌شود.' },
  { rPhrase: 'R39/28', rLabelRaw: 'T+; R39/28', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن در یک مواجهه طبقه ۱', hCode: 'H370', hStatementFa: 'منجر به آسیب اعضا می‌شود.' },
  { rPhrase: 'R41', rLabelRaw: 'Xi; R41', hazardClassFa: 'آسیب یا تحریک جدی چشم طبقه ۱', hCode: 'H318', hStatementFa: 'منجر به آسیب جدی چشم می‌شود.' },
  { rPhrase: 'R42', rLabelRaw: 'R42', hazardClassFa: 'حساس‌کننده تنفسی طبقه ۱', hCode: 'H334', hStatementFa: 'در صورت استنشاق به علائم حساسیت‌زا یا آسم یا مشکلاتی در تنفس منجر می‌شود.' },
  { rPhrase: 'R43', rLabelRaw: 'R43', hazardClassFa: 'حساس‌کننده پوستی طبقه ۱', hCode: 'H317', hStatementFa: 'ممکن است منجر به پاسخ‌های حساسیتی در پوست شود.' },
  { rPhrase: 'R48/20', rLabelRaw: 'Xn; R48/20', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن پس از مواجهه مکرر طبقه ۲', hCode: 'H373', hStatementFa: 'ممکن است از طریق مواجهه مکرر یا طولانی‌مدت به اعضا آسیب برساند.' },
  { rPhrase: 'R48/21', rLabelRaw: 'Xn; R48/21', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن پس از مواجهه مکرر طبقه ۲', hCode: 'H373', hStatementFa: 'ممکن است از طریق مواجهه مکرر یا طولانی‌مدت به اعضا آسیب برساند.' },
  { rPhrase: 'R48/22', rLabelRaw: 'Xn; R48/22', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن پس از مواجهه مکرر طبقه ۲', hCode: 'H373', hStatementFa: 'ممکن است به علت مواجهه مکرر یا طولانی‌مدت منجر به آسیب اعضا شود.' },
  { rPhrase: 'R48/23', rLabelRaw: 'T; R48/23', hazardClassFa: 'سمیت سیستمی برای برخی اعضای بدن پس از مواجهه مکرر طبقه ۱', hCode: 'H372', hStatementFa: 'منجر به آسیب اعضا می‌شود.' },
];

export function convertRPhraseToHCodes(
  rawRPhrase: string,
  physicalForm?: 'gas' | 'vapor' | 'dust_mist'
): {
  matchedRows: Appendix1ConversionRow[];
  unverifiedTokens: string[];
} {
  const cleaned = rawRPhrase.trim().toUpperCase().replace(/^(XN|XI|T\+|T|C)\s*;\s*/g, '');
  if (!cleaned) return { matchedRows: [], unverifiedTokens: [] };

  // Direct match first (e.g. R39/23, R48/20, R23)
  const direct = APPENDIX_1_R_TO_H.filter((row) => row.rPhrase === cleaned);
  if (direct.length > 0) {
    if (physicalForm) {
      const formFiltered = direct.filter((r) => !r.physicalForm || r.physicalForm === physicalForm);
      if (formFiltered.length > 0) {
        return { matchedRows: formFiltered, unverifiedTokens: [] };
      }
    }
    return { matchedRows: direct, unverifiedTokens: [] };
  }

  // Combined slash forms like R36/37/38 (Ch 3 Table 3-3 Example 2) or R20/21/22
  if (cleaned.startsWith('R') && cleaned.includes('/')) {
    const parts = cleaned.slice(1).split('/').filter(Boolean);
    // Avoid splitting special prefixes like 39/23 or 48/20 unless unknown
    const expanded = parts.map((p) => `R${p}`);
    const matchedRows: Appendix1ConversionRow[] = [];
    const unverifiedTokens: string[] = [];
    for (const token of expanded) {
      const rows = APPENDIX_1_R_TO_H.filter((r) => r.rPhrase === token);
      if (rows.length > 0) {
        if (physicalForm) {
          const ff = rows.filter((r) => !r.physicalForm || r.physicalForm === physicalForm);
          matchedRows.push(...(ff.length > 0 ? ff : rows));
        } else {
          matchedRows.push(...rows);
        }
      } else {
        unverifiedTokens.push(token);
      }
    }
    return { matchedRows, unverifiedTokens };
  }

  return { matchedRows: [], unverifiedTokens: [cleaned] };
}

// =============================================================================
// CHAPTER 3: MDOSH MALAYSIA SEMI-QUANTITATIVE (بخش ۳-۲)
// =============================================================================

export type MdoshGhsAmbiguityClass = 'higher_1_1A' | 'lower_1B_2' | 'unspecified';

export interface MdoshHCodeEntry {
  hCode: string;
  ghsCategory?: MdoshGhsAmbiguityClass;
}

export interface MdoshLc50Input {
  value: number;
  medium: 'vapor_mg_L' | 'gas_ppmV' | 'dust_mist_mg_L';
}

export interface MdoshHrInput {
  hCodes: MdoshHCodeEntry[];
  rPhrases?: Array<{ rPhrase: string; physicalForm?: 'gas' | 'vapor' | 'dust_mist' }>;
  lc50?: MdoshLc50Input | null;
}

export interface MdoshHrBreakdownItem {
  sourceLabel: string;
  hr: number | null;
  isAmbiguous: boolean;
  note?: string;
}

export interface MdoshHrResult {
  hr: number | null;
  breakdown: MdoshHrBreakdownItem[];
  unmappedEntries: string[];
}

interface HCodeTable31Rule {
  hrHigh: number;
  hrLow?: number;
  highLabel: string;
  lowLabel?: string;
  isAmbiguous: boolean;
}

/**
 * Exact Table 3-1 inhalation HR lookup (فصل ۳، جدول ۳-۱).
 * Note: Dermal-only H-codes (e.g. H310..H319) are NOT inhalation HR codes in Table 3-1.
 */
export const MDOSH_TABLE_3_1_INHALATION_RULES: Record<string, HCodeTable31Rule> = {
  H330: { hrHigh: 5, hrLow: 4, highLabel: 'سمیت حاد تنفسی طبقه ۱', lowLabel: 'سمیت حاد تنفسی طبقه ۲', isAmbiguous: true },
  H350: { hrHigh: 5, hrLow: 4, highLabel: 'سرطان‌زایی طبقه 1A', lowLabel: 'سرطان‌زایی طبقه 1B', isAmbiguous: true },
  H350I: { hrHigh: 5, hrLow: 4, highLabel: 'سرطان‌زایی استنشاقی طبقه 1A', lowLabel: 'سرطان‌زایی استنشاقی طبقه 1B', isAmbiguous: true },
  H340: { hrHigh: 5, hrLow: 4, highLabel: 'اثر جهش‌زایی طبقه 1A', lowLabel: 'اثر جهش‌زایی طبقه 1B', isAmbiguous: true },
  H360: { hrHigh: 5, hrLow: 4, highLabel: 'سمیت تولیدمثلی طبقه 1A', lowLabel: 'سمیت تولیدمثلی طبقه 1B', isAmbiguous: true },
  H360D: { hrHigh: 5, hrLow: 4, highLabel: 'سمیت تولیدمثلی طبقه 1A', lowLabel: 'سمیت تولیدمثلی طبقه 1B', isAmbiguous: true },
  H360F: { hrHigh: 5, hrLow: 4, highLabel: 'سمیت تولیدمثلی طبقه 1A', lowLabel: 'سمیت تولیدمثلی طبقه 1B', isAmbiguous: true },
  H360FD: { hrHigh: 5, hrLow: 4, highLabel: 'سمیت تولیدمثلی طبقه 1A', lowLabel: 'سمیت تولیدمثلی طبقه 1B', isAmbiguous: true },
  H360DF: { hrHigh: 5, hrLow: 4, highLabel: 'سمیت تولیدمثلی طبقه 1A', lowLabel: 'سمیت تولیدمثلی طبقه 1B', isAmbiguous: true },
  H370: { hrHigh: 5, highLabel: 'سمیت برای ارگان هدف خاص (تک‌مواجهه) طبقه ۱', isAmbiguous: false },
  H362: { hrHigh: 4, highLabel: 'اثر بر تولید شیر', isAmbiguous: false },
  H371: { hrHigh: 4, highLabel: 'سمیت برای ارگان هدف خاص (تک‌مواجهه) طبقه ۲', isAmbiguous: false },
  H372: { hrHigh: 4, highLabel: 'سمیت برای ارگان هدف خاص (مواجهه مکرر) طبقه ۱', isAmbiguous: false },
  H334: { hrHigh: 4, highLabel: 'حساس‌کننده دستگاه تنفسی طبقه ۱', isAmbiguous: false },
  H331: { hrHigh: 3, highLabel: 'سمیت حاد تنفسی طبقه ۳', isAmbiguous: false },
  H351: { hrHigh: 3, highLabel: 'سرطان‌زایی طبقه ۲', isAmbiguous: false },
  H341: { hrHigh: 3, highLabel: 'اثرات موتاژنی طبقه ۲', isAmbiguous: false },
  H361: { hrHigh: 3, highLabel: 'سمیت تولیدمثلی طبقه ۲', isAmbiguous: false },
  H361F: { hrHigh: 3, highLabel: 'سمیت تولیدمثلی طبقه ۲', isAmbiguous: false },
  H361D: { hrHigh: 3, highLabel: 'سمیت تولیدمثلی طبقه ۲', isAmbiguous: false },
  H361FD: { hrHigh: 3, highLabel: 'سمیت تولیدمثلی طبقه ۲', isAmbiguous: false },
  H373: { hrHigh: 3, highLabel: 'سمیت برای ارگان هدف خاص (مواجهه مکرر) طبقه ۲', isAmbiguous: false },
  H335: { hrHigh: 2, highLabel: 'تحریک دستگاه تنفسی (تک‌مواجهه طبقه ۳)', isAmbiguous: false },
  H332: { hrHigh: 2, highLabel: 'سمیت حاد تنفسی طبقه ۴', isAmbiguous: false },
  H336: { hrHigh: 2, highLabel: 'اثرات تخدیری (تک‌مواجهه طبقه ۳)', isAmbiguous: false },
  H333: { hrHigh: 1, highLabel: 'مواد شیمیایی طبقه‌بندی‌نشده (حداقل اثرات)', isAmbiguous: false },
};

const DERMAL_OR_ORAL_NON_INHALATION_HCODES = new Set([
  'H300', 'H301', 'H302', 'H304',
  'H310', 'H311', 'H312', 'H314', 'H315', 'H317', 'H318', 'H319',
]);

export function evaluateMdoshLc50Hr(lc50: MdoshLc50Input): number | null {
  if (!Number.isFinite(lc50.value) || lc50.value <= 0) return null;
  const v = lc50.value;
  if (lc50.medium === 'vapor_mg_L') {
    if (v <= 0.5) return 5;
    if (v <= 2.0) return 4;
    if (v <= 10) return 3;
    if (v <= 20) return 2;
    return 1;
  }
  if (lc50.medium === 'gas_ppmV') {
    if (v <= 100) return 5;
    if (v <= 500) return 4;
    if (v <= 2500) return 3;
    if (v <= 20000) return 2;
    return 1;
  }
  // dust_mist_mg_L
  if (v <= 0.05) return 5;
  if (v <= 0.5) return 4;
  if (v <= 1.0) return 3;
  if (v <= 5.0) return 2;
  return 1;
}

export function calculateMdoshInhalationHr(input: MdoshHrInput): MdoshHrResult {
  const breakdown: MdoshHrBreakdownItem[] = [];
  const unmappedEntries: string[] = [];

  const evaluateHCode = (
    rawCode: string,
    ghsCategory: MdoshGhsAmbiguityClass = 'unspecified',
    originNote?: string
  ) => {
    const code = rawCode.trim().toUpperCase();
    if (!code) return;
    const rule = MDOSH_TABLE_3_1_INHALATION_RULES[code];
    if (rule) {
      let hr = rule.hrHigh;
      let note = originNote ? `${originNote} — ${rule.highLabel}` : rule.highLabel;
      if (rule.isAmbiguous && rule.hrLow !== undefined) {
        if (ghsCategory === 'lower_1B_2') {
          hr = rule.hrLow;
          note = originNote ? `${originNote} — ${rule.lowLabel}` : (rule.lowLabel ?? rule.highLabel);
        } else if (ghsCategory === 'unspecified') {
          note = `${note} (ابهام طبقه GHS: پیش‌فرض محافظه‌کارانه طبقه بالاتر HR=${rule.hrHigh})`;
        }
      }
      breakdown.push({
        sourceLabel: code,
        hr,
        isAmbiguous: rule.isAmbiguous,
        note,
      });
      return;
    }

    if (DERMAL_OR_ORAL_NON_INHALATION_HCODES.has(code)) {
      breakdown.push({
        sourceLabel: code,
        hr: null,
        isAmbiguous: false,
        note: 'مربوط به مواجهه پوستی/گوارشی است و در جدول ۳-۱ (مواجهه تنفسی) محاسبه نمی‌شود.',
      });
      return;
    }

    unmappedEntries.push(code);
  };

  for (const entry of input.hCodes) {
    evaluateHCode(entry.hCode, entry.ghsCategory ?? 'unspecified');
  }

  for (const rItem of input.rPhrases ?? []) {
    const conv = convertRPhraseToHCodes(rItem.rPhrase, rItem.physicalForm);
    for (const row of conv.matchedRows) {
      let inferredClass: MdoshGhsAmbiguityClass = 'unspecified';
      if (row.hazardClassFa.includes('طبقه ۱')) inferredClass = 'higher_1_1A';
      else if (row.hazardClassFa.includes('طبقه ۲')) inferredClass = 'lower_1B_2';
      evaluateHCode(
        row.hCode,
        inferredClass,
        `تبدیل از ${row.rLabelRaw} (جدول پیوست ۱)`
      );
    }
    for (const u of conv.unverifiedTokens) {
      unmappedEntries.push(u);
    }
  }

  if (input.lc50) {
    const lc50Hr = evaluateMdoshLc50Hr(input.lc50);
    if (lc50Hr !== null) {
      breakdown.push({
        sourceLabel: `LC50 = ${input.lc50.value}`,
        hr: lc50Hr,
        isAmbiguous: false,
        note: 'تعیین HR بر اساس ستون LC50 جدول ۳-۱',
      });
    }
  }

  const validHrs = breakdown.map((b) => b.hr).filter((v): v is number => v !== null);
  const hr = validHrs.length > 0 ? Math.max(...validHrs) : null;

  return { hr, breakdown, unmappedEntries };
}

// MDOSH Quantitative ER (Tables 3-5, 3-6 & Eq 3-1)
export function evaluateMdoshQuantSingleEr(measuredX: number, oel: number): number | null {
  if (!Number.isFinite(measuredX) || !Number.isFinite(oel) || measuredX < 0 || oel <= 0) {
    return null;
  }
  const ratio = measuredX / oel;
  if (ratio >= 1) return 5;
  if (ratio >= 0.75) return 4;
  if (ratio >= 0.5) return 3;
  if (ratio >= 0.1) return 2;
  return 1;
}

export function evaluateMdoshQuantCumulativeEr(
  items: Array<{ name: string; twa: number; oel: number }>
): { cei: number | null; er: number | null } {
  if (items.length === 0) return { cei: null, er: null };
  let cei = 0;
  for (const item of items) {
    if (!Number.isFinite(item.twa) || !Number.isFinite(item.oel) || item.twa < 0 || item.oel <= 0) {
      return { cei: null, er: null };
    }
    cei += item.twa / item.oel;
  }
  let er = 1;
  if (cei >= 1) er = 5;
  else if (cei >= 0.75) er = 4;
  else if (cei >= 0.5) er = 3;
  else if (cei >= 0.1) er = 2;
  return { cei, er };
}

// MDOSH Qualitative ER (Tables 3-7 to 3-15)
export type QualitativeLevel3 = 'low' | 'medium' | 'high';

// Table 3-8: DR from hours per shift
export function evaluateMdoshDrFromHours(hoursPerShift: number): 1 | 2 | 3 | 4 | 5 | null {
  if (!Number.isFinite(hoursPerShift) || hoursPerShift < 0) return null;
  if (hoursPerShift >= 7) return 5;
  if (hoursPerShift >= 4) return 4;
  if (hoursPerShift >= 2) return 3;
  if (hoursPerShift >= 1) return 2;
  return 1;
}

// Table 3-9: FDR matrix [FR 1..5][DR 1..5]
const TABLE_3_9_FDR_MATRIX: number[][] = [
  [1, 2, 2, 2, 3], // FR=1
  [2, 2, 3, 3, 4], // FR=2
  [2, 3, 3, 4, 4], // FR=3
  [2, 3, 4, 4, 5], // FR=4
  [3, 4, 4, 5, 5], // FR=5
];

// Table 3-13: MR matrix [BreathingRate low/med/high][Release low/med/high]
const TABLE_3_13_MR_MATRIX: Record<QualitativeLevel3, Record<QualitativeLevel3, 1 | 2 | 3 | 4 | 5>> = {
  low: { low: 1, medium: 2, high: 3 },
  medium: { low: 2, medium: 3, high: 4 },
  high: { low: 3, medium: 4, high: 5 },
};

// Table 3-15: ER matrix [FDR 1..5][MR 1..5]
const TABLE_3_15_ER_MATRIX: number[][] = [
  [1, 1, 2, 2, 2], // FDR=1
  [2, 2, 2, 3, 4], // FDR=2
  [2, 2, 3, 3, 4], // FDR=3
  [2, 2, 3, 4, 5], // FDR=4
  [3, 4, 4, 5, 5], // FDR=5
];

export type MdoshReleaseMethod = 'boiling_point_room' | 'direct_reading' | 'manual_above_room_chart_3_2' | 'manual_observation';

export interface MdoshQualErInput {
  fr: 1 | 2 | 3 | 4 | 5;
  drMode: 'rating' | 'hours';
  drRating: 1 | 2 | 3 | 4 | 5;
  exposureHoursPerShift?: number;
  releaseMethod: MdoshReleaseMethod;
  boilingPointC?: number | null;
  directReadingX?: number | null;
  directReadingOel?: number | null;
  manualReleaseLevel?: QualitativeLevel3;
  breathingRate: QualitativeLevel3;
  correctionPlusOne: boolean;
  correctionMinusOne: boolean;
  reportedIllnessWithoutControls: boolean;
}

export interface MdoshQualErResult {
  dr: 1 | 2 | 3 | 4 | 5 | null;
  fdr: number | null;
  releaseLevel: QualitativeLevel3 | null;
  releaseIsUnverifiedChart: boolean;
  mrBeforeCorrection: number | null;
  mrCorrectionDelta: number;
  mrAfterCorrection: number | null;
  er: number | null;
  illnessOverrideApplied: boolean;
}

export function calculateMdoshQualitativeEr(input: MdoshQualErInput): MdoshQualErResult {
  const dr =
    input.drMode === 'hours'
      ? evaluateMdoshDrFromHours(input.exposureHoursPerShift ?? -1)
      : input.drRating;
  const fdr = dr ? TABLE_3_9_FDR_MATRIX[input.fr - 1][dr - 1] : null;

  let releaseLevel: QualitativeLevel3 | null = null;
  let releaseIsUnverifiedChart = false;

  if (input.releaseMethod === 'boiling_point_room') {
    const bp = input.boilingPointC;
    if (bp !== null && bp !== undefined && Number.isFinite(bp)) {
      if (bp > 150) releaseLevel = 'low';
      else if (bp >= 50) releaseLevel = 'medium';
      else releaseLevel = 'high';
    }
  } else if (input.releaseMethod === 'direct_reading') {
    const x = input.directReadingX;
    const oel = input.directReadingOel;
    if (x !== null && x !== undefined && oel !== null && oel !== undefined && Number.isFinite(x) && Number.isFinite(oel) && x >= 0 && oel > 0) {
      if (x >= oel) releaseLevel = 'high';
      else if (x >= 0.5 * oel) releaseLevel = 'medium';
      else releaseLevel = 'low';
    }
  } else if (input.releaseMethod === 'manual_above_room_chart_3_2') {
    releaseLevel = input.manualReleaseLevel ?? null;
    releaseIsUnverifiedChart = true;
  } else {
    releaseLevel = input.manualReleaseLevel ?? null;
  }

  const mrBeforeCorrection = releaseLevel
    ? TABLE_3_13_MR_MATRIX[input.breathingRate][releaseLevel]
    : null;
  const mrCorrectionDelta =
    (input.correctionPlusOne ? 1 : 0) + (input.correctionMinusOne ? -1 : 0);
  const mrAfterCorrection =
    mrBeforeCorrection !== null
      ? Math.min(5, Math.max(1, mrBeforeCorrection + mrCorrectionDelta))
      : null;

  let er =
    fdr !== null && mrAfterCorrection !== null
      ? TABLE_3_15_ER_MATRIX[fdr - 1][mrAfterCorrection - 1]
      : null;

  let illnessOverrideApplied = false;
  if (input.reportedIllnessWithoutControls) {
    er = 5;
    illnessOverrideApplied = true;
  }

  return {
    dr,
    fdr,
    releaseLevel,
    releaseIsUnverifiedChart,
    mrBeforeCorrection,
    mrCorrectionDelta,
    mrAfterCorrection,
    er,
    illnessOverrideApplied,
  };
}

// MDOSH RR & Table 3-18 Risk Level / Priority
export type MdoshRiskBand = 'کم' | 'متوسط' | 'بالا';
export type MdoshRiskLevelSelection = MdoshRiskBand | 'unset';
export type MdoshControlAdequacy = 'adequate' | 'inadequate';

export interface MdoshRrThresholdsConfig {
  configured: boolean;
  lowMax: number | null;
  mediumMax: number | null;
  approvedBy?: string;
  approvedDate?: string;
}

export const DEFAULT_MDOSH_RR_THRESHOLDS: MdoshRrThresholdsConfig = {
  configured: false,
  lowMax: null,
  mediumMax: null,
};

export interface MdoshAssessmentInput {
  hrMode: 'derived' | 'manual_unset';
  hrInput: MdoshHrInput;
  erMode: 'quantitative_single' | 'quantitative_cumulative' | 'qualitative' | 'manual_unset';
  quantSingle?: { measuredX: number; oel: number };
  quantCumulativeItems?: Array<{ name: string; twa: number; oel: number }>;
  qualInput?: MdoshQualErInput;
  controlAdequacy: MdoshControlAdequacy;
  userRiskLevelSelection: MdoshRiskLevelSelection;
  orgThresholds: MdoshRrThresholdsConfig;
}

export interface MdoshAssessmentResult {
  hr: number | null;
  hrDetail: MdoshHrResult | null;
  er: number | null;
  cei: number | null;
  qualDetail: MdoshQualErResult | null;
  rr: number | null;
  effectiveRiskLevel: MdoshRiskLevelSelection;
  riskLevelSource: 'org_threshold' | 'user_selection' | 'undefined_boundary';
  actionPriority: 1 | 2 | 3 | null;
  actionPriorityReason: string;
  recommendedControls: string[];
  citations: BookCitation[];
}

export function classifyRrByOrgThresholds(
  rr: number,
  thresholds: MdoshRrThresholdsConfig
): MdoshRiskBand | null {
  if (
    !thresholds.configured ||
    thresholds.lowMax === null ||
    thresholds.mediumMax === null ||
    thresholds.lowMax < 1 ||
    thresholds.mediumMax < thresholds.lowMax
  ) {
    return null;
  }
  if (rr <= thresholds.lowMax) return 'کم';
  if (rr <= thresholds.mediumMax) return 'متوسط';
  return 'بالا';
}

export function calculateMdoshInhalationRisk(
  input: MdoshAssessmentInput
): MdoshAssessmentResult {
  let hr: number | null = null;
  let hrDetail: MdoshHrResult | null = null;
  if (input.hrMode === 'derived') {
    hrDetail = calculateMdoshInhalationHr(input.hrInput);
    hr = hrDetail.hr;
  }

  let er: number | null = null;
  let cei: number | null = null;
  let qualDetail: MdoshQualErResult | null = null;

  if (input.erMode === 'quantitative_single' && input.quantSingle) {
    er = evaluateMdoshQuantSingleEr(input.quantSingle.measuredX, input.quantSingle.oel);
  } else if (input.erMode === 'quantitative_cumulative' && input.quantCumulativeItems) {
    const cum = evaluateMdoshQuantCumulativeEr(input.quantCumulativeItems);
    cei = cum.cei;
    er = cum.er;
  } else if (input.erMode === 'qualitative' && input.qualInput) {
    qualDetail = calculateMdoshQualitativeEr(input.qualInput);
    er = qualDetail.er;
  }

  const rr = hr !== null && er !== null ? hr * er : null;

  let effectiveRiskLevel: MdoshRiskLevelSelection = 'unset';
  let riskLevelSource: MdoshAssessmentResult['riskLevelSource'] = 'undefined_boundary';

  if (rr !== null) {
    const orgClassified = classifyRrByOrgThresholds(rr, input.orgThresholds);
    if (orgClassified !== null) {
      effectiveRiskLevel = orgClassified;
      riskLevelSource = 'org_threshold';
    } else if (input.userRiskLevelSelection !== 'unset') {
      effectiveRiskLevel = input.userRiskLevelSelection;
      riskLevelSource = 'user_selection';
    }
  }

  // Exact Table 3-18 logic
  let actionPriority: 1 | 2 | 3 | null = null;
  let actionPriorityReason = '';

  if (hr === null || er === null) {
    actionPriority = 1;
    actionPriorityReason =
      'طبق جدول ۳-۱۸، چون درجه خطر (HR) یا درجه مواجهه (ER) تعیین نشده است، اولویت اقدام ۱ تعیین می‌شود.';
  } else if (effectiveRiskLevel === 'unset') {
    actionPriority = null;
    actionPriorityReason =
      'مرز عددی کم/متوسط/بالا در کتاب تعریف نشده است؛ پس از انتخاب سطح ریسک توسط کاربر یا تعریف مرز در تنظیمات سازمان، اولویت اقدام از جدول ۳-۱۸ محاسبه می‌شود.';
  } else if (input.controlAdequacy === 'adequate') {
    actionPriority = 3;
    actionPriorityReason =
      'طبق جدول ۳-۱۸، با وجود کفایت اقدامات کنترلی موجود (کافی) برای سطوح بالا، متوسط یا کم، اولویت اقدام برابر ۳ است.';
  } else if (effectiveRiskLevel === 'بالا') {
    actionPriority = 1;
    actionPriorityReason =
      'طبق جدول ۳-۱۸، سطح ریسک بالا با اقدامات کنترلی ناکافی منجر به اولویت اقدام ۱ می‌شود.';
  } else {
    actionPriority = 2;
    actionPriorityReason =
      `طبق جدول ۳-۱۸، سطح ریسک ${effectiveRiskLevel} با اقدامات کنترلی ناکافی منجر به اولویت اقدام ۲ می‌شود.`;
  }

  const recommendedControls: string[] = [
    'بر اساس بخش ۳-۲-۵ کتاب، اتخاذ اقدامات کنترلی باید مطابق سلسله‌مراتب کنترل‌ها (فنی/مهندسی شامل محصورسازی، جداسازی و تهویه؛ سپس کنترل‌های مدیریتی/سازمانی، پایش مواجهه هوا و زیستی، پایش پزشکی و تجهیزات حفاظت فردی در فرم ۳-۴) انجام شود.',
    'بر اساس بخش ۳-۲-۵ کتاب، هرگونه تغییر در شرایط کاری یا گذشت بیش از ۵ سال از آخرین ارزیابی نیازمند انجام مجدد ارزیابی ریسک است.',
  ];
  if (qualDetail?.illnessOverrideApplied) {
    recommendedControls.unshift(
      'بر اساس بخش ۳-۲-۳-۲ (توضیح زیر جدول ۳-۱۵)، به دلیل گزارش بیماری شغلی بدون اقدام اصلاحی، ER = 5 منظور شده است و اقدام اصلاحی فوری ضروری است.'
    );
  }

  const citations: BookCitation[] = [
    {
      chapter: 3,
      section: 'بخش ۳-۲-۲-۱',
      refLabel: 'جدول ۳-۱ (تعیین HR تنفسی)',
      bookPage: 61,
      pageKind: 'section_start',
    },
    {
      chapter: 16,
      section: 'پیوست ۱',
      refLabel: 'جدول پیوست ۱ (تبدیل عبارت ریسک R-Phrase به کد خطر H برای تعیین HR)',
      bookPage: 414,
      pageKind: 'section_start',
    },
    {
      chapter: 3,
      section: input.erMode === 'qualitative' ? 'بخش ۳-۲-۳-۲' : 'بخش ۳-۲-۳-۱',
      refLabel:
        input.erMode === 'qualitative'
          ? 'جدول‌های ۳-۷ تا ۳-۱۵ (برآورد کیفی ER)'
          : input.erMode === 'quantitative_cumulative'
            ? 'رابطه ۳-۱ (CEI) و جدول ۳-۶'
            : 'جدول ۳-۵ (برآورد کمی ER بر اساس OEL)',
      bookPage: 68,
      pageKind: 'section_start',
    },
    {
      chapter: 3,
      section: 'بخش ۳-۲-۴-۱',
      refLabel: 'رابطه ۳-۲ (RR = HR × ER)، ماتریس جدول ۳-۱۷ و جدول ۳-۱۸',
      bookPage: 75,
      pageKind: 'section_start',
    },
    {
      chapter: 3,
      section: 'بخش ۳-۲-۵',
      refLabel: 'سلسله‌مراتب کنترل‌ها، بازنگری ۵ ساله و فرم ۳-۴',
      bookPage: 77,
      pageKind: 'exact',
    },
  ];

  return {
    hr,
    hrDetail,
    er,
    cei,
    qualDetail,
    rr,
    effectiveRiskLevel,
    riskLevelSource,
    actionPriority,
    actionPriorityReason,
    recommendedControls,
    citations,
  };
}

// =============================================================================
// CHAPTER 4: COSHH ESSENTIALS CONTROL BANDING (بخش ۴-۳ و ۴-۴)
// =============================================================================

export type CoshhHazardBand = 'A' | 'B' | 'C' | 'D' | 'E' | 'S';
export type CoshhScaleOfUse = 'کم' | 'متوسط' | 'زیاد';
export type CoshhPhysicalState = 'solid' | 'liquid';
export type CoshhReleaseLevel = 'پایین' | 'متوسط' | 'بالا';
export type CoshhExclusionReason = 'pesticide' | 'pharmaceutical' | 'wood_dust_fume';

export const COSHH_TABLE_4_1_BANDS: Array<{
  band: CoshhHazardBand;
  description: string;
  rPhrases: string[];
}> = [
  { band: 'A', description: 'مواد محرک برای چشم، صورت یا مواد غیرخطرناک', rPhrases: ['R36', 'R36/38', 'R38'] },
  { band: 'B', description: 'مواد زیان‌آور بر اثر یک بار مواجهه', rPhrases: ['R20/21/22', 'R40/20/21/22'] },
  {
    band: 'C',
    description: 'مواد بسیار محرک، خورنده یا سمی',
    rPhrases: ['R48/20/21/22', 'R23/24/25', 'R34', 'R35', 'R36/37', 'R37/38', 'R36/37/38', 'R37', 'R39/23/24/25', 'R41', 'R43'],
  },
  {
    band: 'D',
    description: 'مواد بسیار سمی بر اثر یک بار مواجهه',
    rPhrases: ['R48/23/24/25', 'R26/27/28', 'R39/26/27/28', 'Carc Cat 3 R40', 'R60', 'R61', 'R62', 'R63'],
  },
  {
    band: 'E',
    description: 'خطر سرطان یا صدمات ژنتیکی',
    rPhrases: ['Muta Cat 3 R40', 'R42', 'R42/43', 'R45', 'R46', 'R49'],
  },
  {
    band: 'S',
    description: 'موادی که خطر تماس پوستی یا چشمی دارند',
    rPhrases: ['R21', 'R24', 'R27', 'R34', 'R35', 'R36', 'R38', 'R41', 'R43', 'R48/21', 'R48/24'],
  },
];

// Reverse lookup ONLY for unambiguous H-codes that map back to Appendix 1 + Table 4-1
const COSHH_SAFE_H_TO_R: Record<string, { rPhrase: string; uniqueBand: CoshhHazardBand | null; possibleBands: CoshhHazardBand[] }> = {
  H335: { rPhrase: 'R37', uniqueBand: 'C', possibleBands: ['C'] },
  H334: { rPhrase: 'R42', uniqueBand: 'E', possibleBands: ['E'] },
  H312: { rPhrase: 'R21', uniqueBand: 'S', possibleBands: ['S'] },
  H311: { rPhrase: 'R24', uniqueBand: 'S', possibleBands: ['S'] },
  H310: { rPhrase: 'R27', uniqueBand: 'S', possibleBands: ['S'] },
  H319: { rPhrase: 'R36', uniqueBand: null, possibleBands: ['A', 'S'] },
  H315: { rPhrase: 'R38', uniqueBand: null, possibleBands: ['A', 'S'] },
  H314: { rPhrase: 'R34 / R35', uniqueBand: null, possibleBands: ['C', 'S'] },
  H318: { rPhrase: 'R41', uniqueBand: null, possibleBands: ['C', 'S'] },
  H317: { rPhrase: 'R43', uniqueBand: null, possibleBands: ['C', 'S'] },
};

const BAND_PRIORITY_ORDER: Record<CoshhHazardBand, number> = {
  A: 1,
  B: 2,
  C: 3,
  D: 4,
  S: 5,
  E: 6,
};

export interface CoshhBandResolution {
  resolvedBand: CoshhHazardBand | null;
  candidateBands: CoshhHazardBand[];
  requiresManualSelection: boolean;
  ambiguousTokens: string[];
  unverifiedTokens: string[];
  notes: string[];
}

export function resolveCoshhHazardBandFromPhrases(params: {
  rPhrases: string[];
  hCodes?: string[];
  manualHazardBand?: CoshhHazardBand | null;
}): CoshhBandResolution {
  const matchedBands = new Set<CoshhHazardBand>();
  const ambiguousTokens: string[] = [];
  const unverifiedTokens: string[] = [];
  const notes: string[] = [];

  for (const raw of params.rPhrases) {
    const clean = raw.trim();
    if (!clean) continue;
    const upper = clean.toUpperCase();
    const hits = COSHH_TABLE_4_1_BANDS.filter((b) =>
      b.rPhrases.some((rp) => rp.toUpperCase() === upper)
    ).map((b) => b.band);

    if (hits.length === 1) {
      matchedBands.add(hits[0]);
    } else if (hits.length > 1) {
      ambiguousTokens.push(`${clean} (${hits.join(' یا ')})`);
      notes.push(`عبارت ${clean} در جدول ۴-۱ در بیش از یک گروه (${hits.join(' و ')}) آمده است؛ لطفاً گروه خطر را دستی تأیید کنید.`);
    } else {
      unverifiedTokens.push(clean);
      notes.push(`عبارت ${clean} در جدول ۴-۱ به‌صورت یکتا تعریف نشده است (تأییدنشده — حدس زده نمی‌شود).`);
    }
  }

  for (const rawH of params.hCodes ?? []) {
    const code = rawH.trim().toUpperCase();
    if (!code) continue;
    const mapped = COSHH_SAFE_H_TO_R[code];
    if (!mapped) {
      unverifiedTokens.push(code);
      notes.push(`کد ${code}: تبدیل قطعی به جدول ۴-۱ از جدول پیوست ۱ تأییدنشده است؛ گروه خطر را از MSDS انتخاب کنید.`);
    } else if (mapped.uniqueBand) {
      matchedBands.add(mapped.uniqueBand);
      notes.push(`کد ${code} از طریق جدول پیوست ۱ معادل ${mapped.rPhrase} (گروه ${mapped.uniqueBand}) است.`);
    } else {
      ambiguousTokens.push(`${code} → ${mapped.rPhrase} (${mapped.possibleBands.join(' یا ')})`);
      notes.push(`کد ${code} معادل ${mapped.rPhrase} است که در جدول ۴-۱ در گروه‌های ${mapped.possibleBands.join(' و ')} تکرار شده؛ لطفاً گروه خطر را انتخاب کنید.`);
    }
  }

  const candidateBands = [...matchedBands].sort(
    (a, b) => BAND_PRIORITY_ORDER[b] - BAND_PRIORITY_ORDER[a]
  );

  // Per user rule 3: do NOT guess if mapping is ambiguous/unverified without manual selection
  const hasUnresolvedAmbiguity = ambiguousTokens.length > 0 || unverifiedTokens.length > 0;
  const manual = params.manualHazardBand ?? null;

  if (manual) {
    return {
      resolvedBand: manual,
      candidateBands,
      requiresManualSelection: false,
      ambiguousTokens,
      unverifiedTokens,
      notes,
    };
  }

  if (hasUnresolvedAmbiguity || candidateBands.length === 0) {
    return {
      resolvedBand: null,
      candidateBands,
      requiresManualSelection: true,
      ambiguousTokens,
      unverifiedTokens,
      notes,
    };
  }

  return {
    resolvedBand: candidateBands[0],
    candidateBands,
    requiresManualSelection: false,
    ambiguousTokens,
    unverifiedTokens,
    notes,
  };
}

// Table 4-4 Control Approach matrix for Bands A..D
type Table44Column = 'low' | 'liquid_medium' | 'solid_medium' | 'high';

const TABLE_4_4_MATRIX: Record<
  Exclude<CoshhHazardBand, 'E' | 'S'>,
  Record<CoshhScaleOfUse, Record<Table44Column, 1 | 2 | 3 | 4>>
> = {
  A: {
    کم: { low: 1, liquid_medium: 1, solid_medium: 1, high: 1 },
    متوسط: { low: 1, liquid_medium: 1, solid_medium: 1, high: 2 },
    زیاد: { low: 1, liquid_medium: 1, solid_medium: 2, high: 2 },
  },
  B: {
    کم: { low: 1, liquid_medium: 1, solid_medium: 1, high: 1 },
    متوسط: { low: 1, liquid_medium: 2, solid_medium: 2, high: 2 },
    زیاد: { low: 1, liquid_medium: 2, solid_medium: 3, high: 3 },
  },
  C: {
    کم: { low: 1, liquid_medium: 2, solid_medium: 1, high: 3 },
    متوسط: { low: 2, liquid_medium: 3, solid_medium: 3, high: 3 },
    زیاد: { low: 2, liquid_medium: 4, solid_medium: 4, high: 4 },
  },
  D: {
    کم: { low: 2, liquid_medium: 3, solid_medium: 2, high: 3 },
    متوسط: { low: 3, liquid_medium: 4, solid_medium: 4, high: 4 },
    زیاد: { low: 4, liquid_medium: 4, solid_medium: 4, high: 4 },
  },
};

export const COSHH_CONTROL_APPROACH_DESCRIPTIONS: Record<1 | 2 | 3 | 4, string> = {
  1: 'سطح ۱: تهویه عمومی (General Ventilation)',
  2: 'سطح ۲: اقدامات کنترل مهندسی، از جمله تهویه موضعی (LEV)',
  3: 'سطح ۳: محصورسازی کامل فرایند (Containment)',
  4: 'سطح ۴: اقدامات کنترلی خاص بسته به شرایط (Special)',
};

export interface CoshhAssessmentInput {
  chemicalName: string;
  exclusions: CoshhExclusionReason[];
  hazardInputMode: 'r_phrase_auto' | 'direct_band';
  rPhrases: string[];
  hCodes?: string[];
  manualHazardBand?: CoshhHazardBand | null;
  physicalState: CoshhPhysicalState;
  scaleOfUse: CoshhScaleOfUse;
  quantityNote?: string;
  // Release / Volatility / Dustiness
  solidDustiness?: CoshhReleaseLevel;
  liquidTemperatureMode: 'room_temp' | 'above_room_temp';
  boilingPointC?: number | null;
  manualVolatilityAboveRoom?: CoshhReleaseLevel | null;
}

export interface CoshhAssessmentResult {
  isExcluded: boolean;
  exclusionMessage: string | null;
  hazardResolution: CoshhBandResolution;
  hazardBand: CoshhHazardBand | null;
  releaseLevel: CoshhReleaseLevel | null;
  releaseIsUnverifiedChart: boolean;
  controlApproach: 1 | 2 | 3 | 4 | null;
  controlApproachDescription: string | null;
  worksheetRow: {
    chemicalName: string;
    rPhraseText: string;
    hazardBandText: string;
    releaseText: string;
    scaleText: string;
    controlApproachText: string;
  };
  recommendedControls: string[];
  citations: BookCitation[];
}

export function calculateCoshhControlBand(input: CoshhAssessmentInput): CoshhAssessmentResult {
  const isExcluded = input.exclusions.length > 0;
  const exclusionLabels: Record<CoshhExclusionReason, string> = {
    pesticide: 'حشره‌کش‌ها',
    pharmaceutical: 'مواد شیمیایی دارویی',
    wood_dust_fume: 'فرایندهای تولیدکننده فیوم یا غبار چوب',
  };
  const exclusionMessage = isExcluded
    ? `مطابق بخش ۴-۳ کتاب، روش COSHH برای ${input.exclusions.map((e) => exclusionLabels[e]).join('، ')} قابل کاربرد نیست.`
    : null;

  const hazardResolution: CoshhBandResolution =
    input.hazardInputMode === 'direct_band'
      ? {
          resolvedBand: input.manualHazardBand ?? null,
          candidateBands: input.manualHazardBand ? [input.manualHazardBand] : [],
          requiresManualSelection: !input.manualHazardBand,
          ambiguousTokens: [],
          unverifiedTokens: [],
          notes: input.manualHazardBand
            ? [`گروه خطر ${input.manualHazardBand} مستقیماً بر اساس MSDS انتخاب شد.`]
            : ['لطفاً گروه خطر (A تا E یا S) را بر اساس جدول ۴-۱ یا MSDS انتخاب کنید.'],
        }
      : resolveCoshhHazardBandFromPhrases({
          rPhrases: input.rPhrases,
          hCodes: input.hCodes,
          manualHazardBand: input.manualHazardBand,
        });

  const hazardBand = hazardResolution.resolvedBand;

  let releaseLevel: CoshhReleaseLevel | null = null;
  let releaseIsUnverifiedChart = false;

  if (input.physicalState === 'solid') {
    releaseLevel = input.solidDustiness ?? null;
  } else if (input.liquidTemperatureMode === 'room_temp') {
    const bp = input.boilingPointC;
    if (bp !== null && bp !== undefined && Number.isFinite(bp)) {
      if (bp > 150) releaseLevel = 'پایین';
      else if (bp >= 50) releaseLevel = 'متوسط';
      else releaseLevel = 'بالا';
    }
  } else {
    releaseLevel = input.manualVolatilityAboveRoom ?? null;
    releaseIsUnverifiedChart = true;
  }

  let controlApproach: 1 | 2 | 3 | 4 | null = null;
  if (!isExcluded && hazardBand) {
    if (hazardBand === 'E' || hazardBand === 'S') {
      controlApproach = 4;
    } else if (releaseLevel) {
      let col: Table44Column;
      if (releaseLevel === 'پایین') col = 'low';
      else if (releaseLevel === 'بالا') col = 'high';
      else col = input.physicalState === 'liquid' ? 'liquid_medium' : 'solid_medium';

      controlApproach = TABLE_4_4_MATRIX[hazardBand][input.scaleOfUse][col];
    }
  }

  const controlApproachDescription = controlApproach
    ? COSHH_CONTROL_APPROACH_DESCRIPTIONS[controlApproach]
    : null;

  const recommendedControls: string[] = [];
  if (isExcluded && exclusionMessage) {
    recommendedControls.push(exclusionMessage);
  } else if (controlApproach) {
    recommendedControls.push(COSHH_CONTROL_APPROACH_DESCRIPTIONS[controlApproach]);
    if (hazardBand === 'E' || hazardBand === 'S') {
      recommendedControls.push(
        'مطابق توضیح جدول ۴-۴ کتاب، برای گروه خطر E و S استفاده از رویکرد کنترلی شماره ۴ (اقدامات کنترلی خاص بسته به شرایط) الزامی است.'
      );
    }
    if (controlApproach === 3) {
      recommendedControls.push(
        'مطابق بخش ۴-۳ و جدول ۴-۷ کتاب، رویکرد سطح ۳ مستلزم محصورسازی کامل فرایند (مانند هود دستکش‌دار / Glove Box در موارد پودری) است.'
      );
    } else if (controlApproach === 2) {
      recommendedControls.push(
        'مطابق بخش ۴-۳ و جدول ۴-۶ کتاب، رویکرد سطح ۲ شامل کنترل‌های مهندسی (از جمله تهویه موضعی LEV) و جایگزینی/حفاظت مناسب است.'
      );
    }
  }

  const rPhraseText =
    input.rPhrases.length > 0
      ? input.rPhrases.join(', ')
      : 'فاقد عبارت ریسک (تعیین بر اساس بخش شناسایی خطر MSDS)';
  const releaseText =
    input.physicalState === 'solid'
      ? `جامد — غبارزایی ${releaseLevel ?? 'نامشخص'}`
      : input.liquidTemperatureMode === 'room_temp'
        ? `نقطه جوش ${input.boilingPointC ?? '—'} °C در دمای اتاق (فراریت ${releaseLevel ?? 'نامشخص'})`
        : `دمای بالاتر از اتاق — فراریت ${releaseLevel ?? 'نامشخص'} (شکل ۴-۳، تأییدنشده از متن)`;

  const scaleUnitHint =
    input.physicalState === 'solid'
      ? input.scaleOfUse === 'کم'
        ? 'گرم'
        : input.scaleOfUse === 'متوسط'
          ? 'کیلوگرم'
          : 'تن'
      : input.scaleOfUse === 'کم'
        ? 'میلی‌لیتر'
        : input.scaleOfUse === 'متوسط'
          ? 'لیتر'
          : 'متر مکعب';

  const citations: BookCitation[] = [
    {
      chapter: 4,
      section: 'بخش ۴-۳',
      refLabel: 'جدول ۴-۱ (تعیین گروه خطر A تا E و S)',
      bookPage: 99,
      pageKind: 'section_start',
    },
    {
      chapter: 4,
      section: 'بخش ۴-۳',
      refLabel: 'جدول ۴-۲ (مقیاس استفاده کم/متوسط/زیاد)',
      bookPage: 99,
      pageKind: 'section_start',
    },
    {
      chapter: 4,
      section: 'بخش ۴-۳',
      refLabel:
        input.liquidTemperatureMode === 'above_room_temp' && input.physicalState === 'liquid'
          ? 'جدول ۴-۳ و شکل ۴-۳ (تأییدنشده عددی در متن برای دمای غیراتاق)'
          : 'جدول ۴-۳ (درجه غبارزایی جامدات و فراریت مایعات در دمای اتاق)',
      bookPage: 99,
      pageKind: 'section_start',
    },
    {
      chapter: 4,
      section: 'بخش ۴-۳ و ۴-۴',
      refLabel: 'جدول ۴-۴ (رویکرد کنترلی ۱ تا ۴) و کاربرگ جدول ۴-۵',
      bookPage: 99,
      pageKind: 'section_start',
    },
  ];

  return {
    isExcluded,
    exclusionMessage,
    hazardResolution,
    hazardBand,
    releaseLevel,
    releaseIsUnverifiedChart,
    controlApproach,
    controlApproachDescription,
    worksheetRow: {
      chemicalName: input.chemicalName || '—',
      rPhraseText,
      hazardBandText: hazardBand ?? 'نیازمند انتخاب',
      releaseText,
      scaleText: `${input.scaleOfUse} (${scaleUnitHint})${input.quantityNote ? ` — ${input.quantityNote}` : ''}`,
      controlApproachText: controlApproachDescription ?? 'ناقص',
    },
    recommendedControls,
    citations,
  };
}
