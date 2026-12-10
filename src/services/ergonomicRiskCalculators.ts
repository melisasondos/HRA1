import type {
  AlarpStatus,
  NioshCmRow,
  NioshCouplingType,
  NioshFmDurationCategory,
  NioshFmRow,
  NioshReferenceTableRecord,
  NioshVRegion,
} from '../types.ts';

export type ErgoVerificationStatus =
  | 'verified_book'
  | 'inferred_from_book'
  | 'admin_verified'
  | 'unverified'
  | 'outside_book';

export interface ErgonomicBookCitation {
  chapter: number; // 9 or 14 for book methods, 0 for outside-book (NIOSH)
  outsideBook?: boolean;
  section: string;
  refLabel: string;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  bookPageNote?: string;
}

export interface ErgoAlarpMappingResult {
  alarpStatus: AlarpStatus | null;
  isAppInternalMapping: true;
  mappingBadgeLabel: 'نگاشت داخلی برنامه (خارج از کتاب)';
  explanation: string;
}

export const APP_INTERNAL_ALARP_BADGE = 'نگاشت داخلی برنامه (خارج از کتاب)' as const;
export const BOOK_PAGE_PARTIAL_NOTE =
  'شماره‌های صفحه دقیق (ص ۲۰۷ برای رابطه ۹-۱ و ص ۳۴۷ برای جدول ۱۴-۱۶) بر اساس داده‌های تأییدشده درج شده‌اند؛ سایر ارجاع‌ها تا استخراج فایل book_structured_v2.json فاقد صفحه دقیق‌اند.';

export const TABLE_14_16_CITATION: ErgonomicBookCitation = {
  chapter: 14,
  section: 'بخش ۳-۴-۱۴',
  refLabel:
    'جدول ۱۴-۱۶ (راهنمای تعیین سطح ریسک ابتلا به اختلالات اسکلتی-عضلانی در فعالیت‌های عمومی در روش COHRA)',
  bookPage: 347,
  pageKind: 'exact',
};

export const TABLE_9_1_CITATION: ErgonomicBookCitation = {
  chapter: 9,
  section: 'بخش ۲-۲-۹',
  refLabel: 'جدول ۹-۱ (معرفی پرکاربردترین روش‌های ارزیابی ریسک عوامل ارگونومی)',
  bookPage: null,
  pageKind: null,
  bookPageNote: 'شماره صفحه چاپی: تأییدنشده (فایل book_structured_v2.json روی دیسک موجود نیست)',
};

export const EQ_9_1_CITATION: ErgonomicBookCitation = {
  chapter: 9,
  section: 'بخش ۱-۳-۹ و ۲-۳-۹',
  refLabel: 'رابطه ۹-۱ (محاسبه ظرفیت کار فیزیولوژیک PWC)',
  bookPage: 207,
  pageKind: 'exact',
};

export const EQ_9_2_CITATION: ErgonomicBookCitation = {
  chapter: 9,
  section: 'بخش ۳-۳-۹ تا ۷-۳-۹',
  refLabel: 'رابطه ۹-۲ (حداکثر ضربان قلب MHR = 220 − سن)',
  bookPage: null,
  pageKind: null,
  bookPageNote: 'شماره صفحه چاپی: تأییدنشده',
};

export const EQ_9_3_CITATION: ErgonomicBookCitation = {
  chapter: 9,
  section: 'بخش ۳-۳-۹ تا ۷-۳-۹',
  refLabel: 'رابطه ۹-۳ (حداکثر ضربان قلب مجاز در نوبت هشت‌ساعته MWHR = MHR / 3 + RHR)',
  bookPage: null,
  pageKind: null,
  bookPageNote: 'شماره صفحه چاپی: تأییدنشده',
};

export const TABLE_9_4_CITATION: ErgonomicBookCitation = {
  chapter: 9,
  section: 'بخش ۳-۳-۹ تا ۷-۳-۹',
  refLabel: 'جدول ۹-۴ (ارزیابی شدت فعالیت بر حسب VO2، ضربان قلب و انرژی مصرفی)',
  bookPage: null,
  pageKind: null,
  bookPageNote: 'شماره صفحه چاپی: تأییدنشده',
};

// =============================================================================
// 1. GENERAL ERGONOMIC METHODS -> COHRA LEVEL (CHAPTER 14, TABLE 14-16, P. 347)
// =============================================================================

export type GeneralErgoMethod = 'reba' | 'rula' | 'qec' | 'rosa';
export type BookCohraRiskLevel = 'ناچیز' | 'پایین' | 'متوسط' | 'بالا' | 'خیلی بالا';

export interface GeneralErgoCohraResult {
  method: GeneralErgoMethod;
  rawScore: number | null;
  isValid: boolean;
  isUnverified: boolean;
  verificationStatus: ErgoVerificationStatus;
  cohraLevel: BookCohraRiskLevel | null;
  riskLevelLabel: string;
  matchedRuleLabel: string;
  actionPriority: string;
  alarpMapping: ErgoAlarpMappingResult;
  citations: ErgonomicBookCitation[];
}

function mapCohraLevelToInternalAlarp(
  level: BookCohraRiskLevel | null,
  unverifiedReason?: string
): ErgoAlarpMappingResult {
  if (!level) {
    return {
      alarpStatus: null,
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation:
        unverifiedReason ||
        'تا تعیین سطح معتبر ریسک در جدول ۱۴-۱۶، تراز ALARP قابل تعیین نیست.',
    };
  }
  switch (level) {
    case 'ناچیز':
      return {
        alarpStatus: 'پذیرفتنی',
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation: 'نگاشت داخلی برنامه: سطح COHRA «ناچیز» به «پذیرفتنی» نگاشت شده است.',
      };
    case 'پایین':
      return {
        alarpStatus: 'قابل تحمل',
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation: 'نگاشت داخلی برنامه: سطح COHRA «پایین» به «قابل تحمل» نگاشت شده است.',
      };
    case 'متوسط':
      return {
        alarpStatus: 'محدوده ALARP',
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation: 'نگاشت داخلی برنامه: سطح COHRA «متوسط» به «محدوده ALARP» نگاشت شده است.',
      };
    case 'بالا':
      return {
        alarpStatus: 'محدوده ALARP',
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation:
          'نگاشت داخلی برنامه: سطح COHRA «بالا» به «محدوده ALARP» نگاشت شده است (نیازمند کنترل مهندسی/اجرایی).',
      };
    case 'خیلی بالا':
      return {
        alarpStatus: 'غیرقابل تحمل',
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation: 'نگاشت داخلی برنامه: سطح COHRA «خیلی بالا» به «غیرقابل تحمل» نگاشت شده است.',
      };
  }
}

function priorityForCohraLevel(level: BookCohraRiskLevel | null): string {
  if (!level) return 'تأییدنشده — نیازمند بررسی امتیاز ورودی';
  switch (level) {
    case 'ناچیز':
      return 'حفظ شرایط موجود و پایش دوره‌ای';
    case 'پایین':
      return 'پایش دوره‌ای و بررسی فرصت‌های بهبود';
    case 'متوسط':
      return 'برنامه‌ریزی اقدامات اصلاحی در کوتاه‌مدت';
    case 'بالا':
      return 'اقدام اصلاحی مهندسی/اجرایی در اولویت بالا';
    case 'خیلی بالا':
      return 'اقدام فوری مهندسی و مداخله اصلاحی';
  }
}

export function convertGeneralErgoScoreToCohra(
  method: GeneralErgoMethod,
  rawScore: number | null
): GeneralErgoCohraResult {
  const citations = [TABLE_14_16_CITATION, TABLE_9_1_CITATION];

  if (rawScore === null || !Number.isFinite(rawScore)) {
    return {
      method,
      rawScore,
      isValid: false,
      isUnverified: true,
      verificationStatus: 'unverified',
      cohraLevel: null,
      riskLevelLabel: 'ورودی نامعتبر — امتیاز نهایی روش را وارد کنید',
      matchedRuleLabel: 'نامعتبر',
      actionPriority: 'تأییدنشده — نیازمند ثبت امتیاز معتبر',
      alarpMapping: mapCohraLevelToInternalAlarp(null),
      citations,
    };
  }

  let level: BookCohraRiskLevel | null = null;
  let matchedRuleLabel = '';

  if (method === 'reba') {
    if (!Number.isInteger(rawScore) || rawScore < 1 || rawScore > 15) {
      return {
        method,
        rawScore,
        isValid: false,
        isUnverified: true,
        verificationStatus: 'unverified',
        cohraLevel: null,
        riskLevelLabel: 'خارج از بازه‌ی جدول ۱۴-۱۶ — امتیاز REBA باید عدد صحیح بین ۱ تا ۱۵ باشد',
        matchedRuleLabel: 'خارج از بازه (۱ تا ۱۵)',
        actionPriority: 'امتیاز صحیح REBA (۱ تا ۱۵) را از فرم رسمی وارد کنید',
        alarpMapping: mapCohraLevelToInternalAlarp(null),
        citations,
      };
    }
    if (rawScore === 1) {
      level = 'ناچیز';
      matchedRuleLabel = 'امتیاز نهایی ۱';
    } else if (rawScore <= 3) {
      level = 'پایین';
      matchedRuleLabel = 'امتیاز نهایی ۲–۳';
    } else if (rawScore <= 7) {
      level = 'متوسط';
      matchedRuleLabel = 'امتیاز نهایی ۴–۷';
    } else if (rawScore <= 10) {
      level = 'بالا';
      matchedRuleLabel = 'امتیاز نهایی ۸–۱۰';
    } else {
      level = 'خیلی بالا';
      matchedRuleLabel = 'امتیاز نهایی ۱۱–۱۵';
    }
  } else if (method === 'rula') {
    if (!Number.isInteger(rawScore) || rawScore < 1) {
      return {
        method,
        rawScore,
        isValid: false,
        isUnverified: true,
        verificationStatus: 'unverified',
        cohraLevel: null,
        riskLevelLabel: 'خارج از بازه‌ی جدول ۱۴-۱۶ — امتیاز RULA باید عدد صحیح ۱ یا بیشتر باشد',
        matchedRuleLabel: 'خارج از بازه (۱ یا بیشتر)',
        actionPriority: 'امتیاز صحیح RULA را از فرم رسمی وارد کنید',
        alarpMapping: mapCohraLevelToInternalAlarp(null),
        citations,
      };
    }
    if (rawScore === 1) {
      level = 'ناچیز';
      matchedRuleLabel = 'امتیاز نهایی ۱';
    } else if (rawScore === 2) {
      level = 'پایین';
      matchedRuleLabel = 'امتیاز نهایی ۲';
    } else if (rawScore <= 4) {
      level = 'متوسط';
      matchedRuleLabel = 'امتیاز نهایی ۳ یا ۴';
    } else if (rawScore <= 6) {
      level = 'بالا';
      matchedRuleLabel = 'امتیاز نهایی ۵ یا ۶';
    } else {
      level = 'خیلی بالا';
      matchedRuleLabel = 'امتیاز نهایی ۷ یا بیشتر';
    }
  } else if (method === 'qec') {
    if (rawScore < 0 || rawScore > 100) {
      return {
        method,
        rawScore,
        isValid: false,
        isUnverified: true,
        verificationStatus: 'unverified',
        cohraLevel: null,
        riskLevelLabel: 'خارج از بازه‌ی مجاز QEC — درصد باید بین ۰ تا ۱۰۰ باشد',
        matchedRuleLabel: 'خارج از بازه ۰٪ تا ۱۰۰٪',
        actionPriority: 'درصد معتبر QEC (۰ تا ۱۰۰) را وارد کنید',
        alarpMapping: mapCohraLevelToInternalAlarp(null),
        citations,
      };
    }
    if (
      (rawScore > 20 && rawScore < 21) ||
      (rawScore > 40 && rawScore < 41) ||
      (rawScore > 50 && rawScore < 51)
    ) {
      return {
        method,
        rawScore,
        isValid: true,
        isUnverified: true,
        verificationStatus: 'unverified',
        cohraLevel: null,
        riskLevelLabel: 'خارج از بازه‌ی صریح جدول / تأییدنشده',
        matchedRuleLabel: `مقدار ${rawScore}٪ بین مرزهای گسسته‌ی جدول ۱۴-۱۶ (۲۰٪/۲۱٪، ۴۰٪/۴۱٪ یا ۵۰٪/۵۱٪) قرار دارد`,
        actionPriority: 'تأییدنشده — تصمیم‌گیری بر عهده‌ی کارشناس یا بازنگری جدول مرجع',
        alarpMapping: mapCohraLevelToInternalAlarp(
          null,
          'به دلیل قرار گرفتن مقدار در شکاف بین بازه‌های صریح QEC در جدول ۱۴-۱۶، تراز ALARP تأییدنشده است.'
        ),
        citations,
      };
    }
    if (rawScore <= 20) {
      level = 'ناچیز';
      matchedRuleLabel = 'تا ۲۰٪';
    } else if (rawScore <= 40) {
      level = 'پایین';
      matchedRuleLabel = '۲۱٪ تا ۴۰٪';
    } else if (rawScore <= 50) {
      level = 'متوسط';
      matchedRuleLabel = '۴۱٪ تا ۵۰٪';
    } else if (rawScore <= 70) {
      level = 'بالا';
      matchedRuleLabel = '۵۱٪ تا ۷۰٪';
    } else {
      level = 'خیلی بالا';
      matchedRuleLabel = 'بیش از ۷۰٪';
    }
  } else {
    // ROSA: Chapter 14, Table 14-16 (book_structured_v2.json, page 347):
    // 1 -> ناچیز | 2-3 -> پایین | 4 -> متوسط | 5-7 -> بالا | 8-10 (یا بیشتر تا 10) -> خیلی بالا
    if (!Number.isInteger(rawScore) || rawScore < 1 || rawScore > 10) {
      return {
        method,
        rawScore,
        isValid: false,
        isUnverified: true,
        verificationStatus: 'unverified',
        cohraLevel: null,
        riskLevelLabel: 'ورودی خارج از بازه ۱ تا ۱۰ روش ROSA پذیرفته نمی‌شود',
        matchedRuleLabel: 'خارج از بازه مجاز ROSA (۱ تا ۱۰)',
        actionPriority: 'امتیاز صحیح ROSA بین ۱ تا ۱۰ را از فرم رسمی وارد کنید',
        alarpMapping: mapCohraLevelToInternalAlarp(null),
        citations,
      };
    }
    if (rawScore === 1) {
      level = 'ناچیز';
      matchedRuleLabel = 'امتیاز نهایی ۱';
    } else if (rawScore <= 3) {
      level = 'پایین';
      matchedRuleLabel = 'امتیاز نهایی ۲ تا ۳';
    } else if (rawScore === 4) {
      level = 'متوسط';
      matchedRuleLabel = 'امتیاز نهایی ۴';
    } else if (rawScore <= 7) {
      level = 'بالا';
      matchedRuleLabel = 'امتیاز نهایی ۵ تا ۷';
    } else {
      level = 'خیلی بالا';
      matchedRuleLabel = 'امتیاز نهایی ۸ یا بیشتر (تا ۱۰)';
    }
  }

  return {
    method,
    rawScore,
    isValid: true,
    isUnverified: false,
    verificationStatus: 'verified_book',
    cohraLevel: level,
    riskLevelLabel: level,
    matchedRuleLabel,
    actionPriority: priorityForCohraLevel(level),
    alarpMapping: mapCohraLevelToInternalAlarp(level),
    citations,
  };
}

// =============================================================================
// 2. NIOSH RNLE (OUTSIDE BOOK: chapterNumber = 0, outsideBook = true)
// =============================================================================

export const NIOSH_SUBFORMULA_UNVERIFIED_BADGE = 'تأییدنشده — منبع: NIOSH' as const;

export function parseNioshFmCsv(csvText: string): NioshFmRow[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) {
    throw new Error('فایل CSV جدول FM باید شامل سطر سرستون و حداقل یک سطر داده باشد.');
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const freqIdx = headers.indexOf('freq_lifts_per_min');
  const durIdx = headers.indexOf('duration_category');
  const vIdx = headers.indexOf('v_region');
  const fmIdx = headers.indexOf('fm_value');

  if (freqIdx === -1 || durIdx === -1 || vIdx === -1 || fmIdx === -1) {
    throw new Error(
      'سرستون‌های جدول FM باید شامل freq_lifts_per_min, duration_category, v_region, fm_value باشند.'
    );
  }

  const rows: NioshFmRow[] = [];
  const seenKeys = new Set<string>();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const freq = Number(cols[freqIdx]);
    const dur = cols[durIdx] as NioshFmDurationCategory;
    const vReg = cols[vIdx] as NioshVRegion;
    const fm = Number(cols[fmIdx]);

    if (!Number.isFinite(freq) || freq < 0) {
      throw new Error(`سطر ${i + 1}: مقدار freq_lifts_per_min نامعتبر است.`);
    }
    if (dur !== 'short' && dur !== 'moderate' && dur !== 'long') {
      throw new Error(
        `سطر ${i + 1}: duration_category باید یکی از short | moderate | long باشد.`
      );
    }
    if (vReg !== 'v_lt_75' && vReg !== 'v_ge_75') {
      throw new Error(`سطر ${i + 1}: v_region باید یکی از v_lt_75 | v_ge_75 باشد.`);
    }
    if (!Number.isFinite(fm) || fm < 0 || fm > 1) {
      throw new Error(`سطر ${i + 1}: مقدار fm_value باید بین ۰ تا ۱ باشد.`);
    }

    const key = `${freq}::${dur}::${vReg}`;
    if (seenKeys.has(key)) {
      throw new Error(`سطر ${i + 1}: کلید تکراری (${freq}, ${dur}, ${vReg}) در جدول FM وجود دارد.`);
    }
    seenKeys.add(key);

    rows.push({
      freqLiftsPerMin: freq,
      durationCategory: dur,
      vRegion: vReg,
      fmValue: fm,
    });
  }

  return rows;
}

export function parseNioshCmCsv(csvText: string): NioshCmRow[] {
  const lines = csvText
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !l.startsWith('#'));

  if (lines.length < 2) {
    throw new Error('فایل CSV جدول CM باید شامل سطر سرستون و حداقل یک سطر داده باشد.');
  }

  const headers = lines[0].split(',').map((h) => h.trim().toLowerCase());
  const cIdx = headers.indexOf('coupling_type');
  const vIdx = headers.indexOf('v_region');
  const cmIdx = headers.indexOf('cm_value');

  if (cIdx === -1 || vIdx === -1 || cmIdx === -1) {
    throw new Error('سرستون‌های جدول CM باید شامل coupling_type, v_region, cm_value باشند.');
  }

  const rows: NioshCmRow[] = [];
  const seenKeys = new Set<string>();

  for (let i = 1; i < lines.length; i += 1) {
    const cols = lines[i].split(',').map((c) => c.trim());
    const coupling = cols[cIdx] as NioshCouplingType;
    const vReg = cols[vIdx] as NioshVRegion;
    const cm = Number(cols[cmIdx]);

    if (coupling !== 'good' && coupling !== 'fair' && coupling !== 'poor') {
      throw new Error(`سطر ${i + 1}: coupling_type باید یکی از good | fair | poor باشد.`);
    }
    if (vReg !== 'v_lt_75' && vReg !== 'v_ge_75') {
      throw new Error(`سطر ${i + 1}: v_region باید یکی از v_lt_75 | v_ge_75 باشد.`);
    }
    if (!Number.isFinite(cm) || cm <= 0 || cm > 1) {
      throw new Error(`سطر ${i + 1}: مقدار cm_value باید بین ۰ تا ۱ باشد.`);
    }

    const key = `${coupling}::${vReg}`;
    if (seenKeys.has(key)) {
      throw new Error(`سطر ${i + 1}: کلید تکراری (${coupling}, ${vReg}) در جدول CM وجود دارد.`);
    }
    seenKeys.add(key);

    rows.push({
      couplingType: coupling,
      vRegion: vReg,
      cmValue: cm,
    });
  }

  return rows;
}

export interface NioshInput {
  loadWeightKg: number;
  hDistCm: number;
  vDistCm: number;
  dTravelCm: number;
  angleDeg: number;
  freqLiftsPerMin: number;
  durationCategory: NioshFmDurationCategory;
  coupling: NioshCouplingType;
}

export interface NioshMultiplierItem {
  code: 'LC' | 'HM' | 'VM' | 'DM' | 'AM' | 'FM' | 'CM';
  label: string;
  value: number | null;
  badge: string;
}

export interface NioshEvaluationResult {
  outsideBook: true;
  chapterNumber: 0;
  vRegion: NioshVRegion;
  multipliers: NioshMultiplierItem[];
  fmVerified: boolean;
  cmVerified: boolean;
  evaluationReady: boolean;
  blockingReason: string | null;
  rwlKg: number | null;
  liftingIndex: number | null;
  riskLevel: string;
  actionPriority: string;
  alarpMapping: ErgoAlarpMappingResult;
  citations: ErgonomicBookCitation[];
}

export function evaluateNioshRnle(
  input: NioshInput,
  fmTable: NioshReferenceTableRecord | null | undefined,
  cmTable: NioshReferenceTableRecord | null | undefined
): NioshEvaluationResult {
  const { loadWeightKg, hDistCm, vDistCm, dTravelCm, angleDeg, freqLiftsPerMin, durationCategory, coupling } =
    input;

  const vRegion: NioshVRegion = vDistCm < 75 ? 'v_lt_75' : 'v_ge_75';

  const lc = 23;
  const hm = hDistCm > 0 ? Math.min(1, 25 / hDistCm) : 0;
  const vm = Math.max(0, 1 - 0.003 * Math.abs(vDistCm - 75));
  const dm = dTravelCm > 0 ? (dTravelCm <= 25 ? 1 : Math.min(1, 0.82 + 4.5 / dTravelCm)) : 0;
  const am = Math.max(0, 1 - 0.0032 * Math.max(0, angleDeg));

  const fmRows =
    fmTable && fmTable.status === 'admin_verified' ? (fmTable.rows as NioshFmRow[]) : [];
  const cmRows =
    cmTable && cmTable.status === 'admin_verified' ? (cmTable.rows as NioshCmRow[]) : [];

  const matchedFm = fmRows.find(
    (r) =>
      Math.abs(r.freqLiftsPerMin - freqLiftsPerMin) < 1e-6 &&
      r.durationCategory === durationCategory &&
      r.vRegion === vRegion
  );
  const matchedCm = cmRows.find(
    (r) => r.couplingType === coupling && r.vRegion === vRegion
  );

  const fmHasTable = Boolean(fmTable && fmTable.status === 'admin_verified' && fmRows.length > 0);
  const cmHasTable = Boolean(cmTable && cmTable.status === 'admin_verified' && cmRows.length > 0);
  const fmValue = matchedFm ? matchedFm.fmValue : null;
  const cmValue = matchedCm ? matchedCm.cmValue : null;

  const multipliers: NioshMultiplierItem[] = [
    { code: 'LC', label: 'ثابت بار (kg)', value: lc, badge: NIOSH_SUBFORMULA_UNVERIFIED_BADGE },
    {
      code: 'HM',
      label: 'ضریب افقی (HM)',
      value: Math.round(hm * 1000) / 1000,
      badge: NIOSH_SUBFORMULA_UNVERIFIED_BADGE,
    },
    {
      code: 'VM',
      label: 'ضریب عمودی (VM)',
      value: Math.round(vm * 1000) / 1000,
      badge: NIOSH_SUBFORMULA_UNVERIFIED_BADGE,
    },
    {
      code: 'DM',
      label: 'ضریب مسافت (DM)',
      value: Math.round(dm * 1000) / 1000,
      badge: NIOSH_SUBFORMULA_UNVERIFIED_BADGE,
    },
    {
      code: 'AM',
      label: 'ضریب نامتقارنی (AM)',
      value: Math.round(am * 1000) / 1000,
      badge: NIOSH_SUBFORMULA_UNVERIFIED_BADGE,
    },
    {
      code: 'FM',
      label: 'ضریب بسامد (FM)',
      value: fmValue,
      badge: fmValue !== null ? `جدول مدیر (${fmTable?.source || 'ثبت‌شده'})` : 'FM تأییدنشده',
    },
    {
      code: 'CM',
      label: 'ضریب دستگیره (CM)',
      value: cmValue,
      badge: cmValue !== null ? `جدول مدیر (${cmTable?.source || 'ثبت‌شده'})` : 'CM تأییدنشده',
    },
  ];

  const citations: ErgonomicBookCitation[] = [
    {
      chapter: 0,
      outsideBook: true,
      section: 'خارج از کتاب',
      refLabel:
        fmHasTable && cmHasTable
          ? `معادله بازنگری‌شده‌ی NIOSH (RNLE) — منبع FM: ${fmTable?.source} | منبع CM: ${cmTable?.source}`
          : 'معادله بازنگری‌شده‌ی NIOSH (RNLE) — فصل ۹ کتاب صرفاً برنامه‌ی ۷ گامی مدیریت ارگونومی NIOSH را دارد',
      bookPage: null,
      pageKind: null,
    },
    {
      chapter: 14,
      section: 'بخش ۳-۴-۱۴ (جدول ۱۴-۱۷)',
      refLabel:
        'برای فعالیت‌های بلند کردن، پایین آوردن، هل دادن و کشیدن بار در COHRA از WISHA و جداول اسنوک استفاده می‌شود (جدول‌ها از کتابچه‌ی OEL کشوری)',
      bookPage: null,
      pageKind: null,
    },
  ];

  let blockingReason: string | null = null;
  if (!fmHasTable || !cmHasTable) {
    const missingNames = [!fmHasTable ? 'FM' : null, !cmHasTable ? 'CM' : null]
      .filter(Boolean)
      .join(' و ');
    blockingReason = `${missingNames} تأییدنشده — تا بارگذاری فایل CSV جدول‌های مرجع در مودال مدیریتی، مقادیر RWL و LI محاسبه و نمایش داده نمی‌شوند.`;
  } else if (fmValue === null || cmValue === null) {
    const missingMatch = [
      fmValue === null
        ? `ردیف منطبق با بسامد ${freqLiftsPerMin}، مدت «${durationCategory}» و ناحیه‌ی ارتفاعی ${vRegion === 'v_lt_75' ? 'V < 75 cm' : 'V ≥ 75 cm'} در جدول FM یافت نشد`
        : null,
      cmValue === null
        ? `ردیف منطبق با دستگیره «${coupling}» و ناحیه‌ی ارتفاعی ${vRegion === 'v_lt_75' ? 'V < 75 cm' : 'V ≥ 75 cm'} در جدول CM یافت نشد`
        : null,
    ]
      .filter(Boolean)
      .join('؛ ');
    blockingReason = `${missingMatch}.`;
  }

  if (blockingReason !== null || fmValue === null || cmValue === null) {
    return {
      outsideBook: true,
      chapterNumber: 0,
      vRegion,
      multipliers,
      fmVerified: fmHasTable && fmValue !== null,
      cmVerified: cmHasTable && cmValue !== null,
      evaluationReady: false,
      blockingReason,
      rwlKg: null,
      liftingIndex: null,
      riskLevel: 'FM و CM تأییدنشده',
      actionPriority: 'بارگذاری و تأیید جدول‌های مرجع FM و CM توسط مدیر سامانه',
      alarpMapping: mapCohraLevelToInternalAlarp(
        null,
        'تراز ALARP و تفسیر LI خارج از کتاب و نیازمند بارگذاری جدول‌های مرجع است.'
      ),
      citations,
    };
  }

  const rawRwl = lc * hm * vm * dm * am * fmValue * cmValue;
  const rwlKg = Math.round(rawRwl * 100) / 100;
  const liftingIndex = rwlKg > 0 ? Math.round((loadWeightKg / rwlKg) * 100) / 100 : null;

  return {
    outsideBook: true,
    chapterNumber: 0,
    vRegion,
    multipliers,
    fmVerified: true,
    cmVerified: true,
    evaluationReady: true,
    blockingReason: null,
    rwlKg,
    liftingIndex,
    riskLevel: 'تأییدنشده (تفسیر و حدود تصمیم‌گیری شاخص LI در متن کتاب وجود ندارد)',
    actionPriority: 'تأییدنشده — تفسیر عددی LI بر عهده‌ی متخصص بر اساس مرجع رسمی NIOSH است',
    alarpMapping: mapCohraLevelToInternalAlarp(
      null,
      'آستانه‌های تصمیم‌گیری LI در کتاب نیامده‌اند؛ نگاشت ALARP انجام نمی‌شود (تأییدنشده).'
    ),
    citations,
  };
}

// =============================================================================
// 3. PHYSIOLOGICAL EVALUATION (CHAPTER 9, SECTION 9.3, EQ 9-1..9-3, TABLE 9-4)
// =============================================================================

export interface PhysiologicalInput {
  ageYears: number | null;
  rhrBpm: number | null;
  whrBpm: number | null;
  vo2maxLPerMin: number | null;
  workDurationMinutes: number | null;
  workEnergyKcalPerMin: number | null;
  workVo2LPerMin: number | null;
}

export interface Table94MetricAssessment {
  metricLabel: string;
  valueDisplay: string;
  rank: 1 | 2 | 3 | 4 | 5 | null;
  intensityLabel: string;
  isBoundaryAmbiguity: boolean;
}

export interface PhysiologicalEvaluationResult {
  meeKcalPerMin: number | null;
  pwcKcalPerMin: number | null;
  pwcLogNote: string;
  pwcJudgment: string | null;
  pwcAmbiguous: boolean;
  vo2Percent: number | null;
  vo2Judgment: string | null;
  mhrBpm: number | null;
  mwhrBpm: number | null;
  hrJudgment: string | null;
  hrAmbiguous: boolean;
  table94Assessments: Table94MetricAssessment[];
  summaryScoreText: string;
  summaryRiskLevel: string;
  actionPriority: string;
  alarpMapping: ErgoAlarpMappingResult;
  citations: ErgonomicBookCitation[];
}

const TABLE_94_RANK_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'سبک (رتبه ۱)',
  2: 'متوسط (رتبه ۲)',
  3: 'سنگین (رتبه ۳)',
  4: 'بسیار سنگین (رتبه ۴)',
  5: 'بی‌نهایت سنگین (رتبه ۵)',
};

export function classifyTable94HeartRate(hr: number): Table94MetricAssessment {
  const valueDisplay = `${hr} bpm`;
  if (hr < 90) {
    return { metricLabel: 'ضربان قلب', valueDisplay, rank: 1, intensityLabel: TABLE_94_RANK_LABELS[1], isBoundaryAmbiguity: false };
  }
  if (hr === 110 || hr === 130 || hr === 150 || hr > 170) {
    return {
      metricLabel: 'ضربان قلب',
      valueDisplay,
      rank: null,
      intensityLabel: 'تأییدنشده (ابهام مرزی کتاب)',
      isBoundaryAmbiguity: true,
    };
  }
  if (hr >= 90 && hr < 110) {
    return { metricLabel: 'ضربان قلب', valueDisplay, rank: 2, intensityLabel: TABLE_94_RANK_LABELS[2], isBoundaryAmbiguity: false };
  }
  if (hr > 110 && hr < 130) {
    return { metricLabel: 'ضربان قلب', valueDisplay, rank: 3, intensityLabel: TABLE_94_RANK_LABELS[3], isBoundaryAmbiguity: false };
  }
  if (hr > 130 && hr < 150) {
    return { metricLabel: 'ضربان قلب', valueDisplay, rank: 4, intensityLabel: TABLE_94_RANK_LABELS[4], isBoundaryAmbiguity: false };
  }
  return { metricLabel: 'ضربان قلب', valueDisplay, rank: 5, intensityLabel: TABLE_94_RANK_LABELS[5], isBoundaryAmbiguity: false };
}

export function classifyTable94Vo2(vo2: number): Table94MetricAssessment {
  const valueDisplay = `${vo2} L.min⁻¹`;
  if (vo2 < 0.25 || vo2 === 0.5 || vo2 === 1.0 || vo2 === 1.5 || vo2 === 2.0) {
    return {
      metricLabel: 'اکسیژن مصرفی (VO2)',
      valueDisplay,
      rank: null,
      intensityLabel: 'تأییدنشده (ابهام مرزی کتاب)',
      isBoundaryAmbiguity: true,
    };
  }
  if (vo2 < 0.5) {
    return { metricLabel: 'اکسیژن مصرفی (VO2)', valueDisplay, rank: 1, intensityLabel: TABLE_94_RANK_LABELS[1], isBoundaryAmbiguity: false };
  }
  if (vo2 < 1.0) {
    return { metricLabel: 'اکسیژن مصرفی (VO2)', valueDisplay, rank: 2, intensityLabel: TABLE_94_RANK_LABELS[2], isBoundaryAmbiguity: false };
  }
  if (vo2 < 1.5) {
    return { metricLabel: 'اکسیژن مصرفی (VO2)', valueDisplay, rank: 3, intensityLabel: TABLE_94_RANK_LABELS[3], isBoundaryAmbiguity: false };
  }
  if (vo2 < 2.0) {
    return { metricLabel: 'اکسیژن مصرفی (VO2)', valueDisplay, rank: 4, intensityLabel: TABLE_94_RANK_LABELS[4], isBoundaryAmbiguity: false };
  }
  return { metricLabel: 'اکسیژن مصرفی (VO2)', valueDisplay, rank: 5, intensityLabel: TABLE_94_RANK_LABELS[5], isBoundaryAmbiguity: false };
}

export function classifyTable94Energy(energy: number): Table94MetricAssessment {
  const valueDisplay = `${energy} Kcal.min⁻¹`;
  if (energy < 2.5) {
    return { metricLabel: 'انرژی مصرفی', valueDisplay, rank: 1, intensityLabel: TABLE_94_RANK_LABELS[1], isBoundaryAmbiguity: false };
  }
  if (energy <= 5.0) {
    return { metricLabel: 'انرژی مصرفی', valueDisplay, rank: 2, intensityLabel: TABLE_94_RANK_LABELS[2], isBoundaryAmbiguity: false };
  }
  if (energy > 5.0 && energy < 5.01) {
    return {
      metricLabel: 'انرژی مصرفی',
      valueDisplay,
      rank: null,
      intensityLabel: 'تأییدنشده (ابهام مرزی کتاب)',
      isBoundaryAmbiguity: true,
    };
  }
  if (energy <= 7.5) {
    return { metricLabel: 'انرژی مصرفی', valueDisplay, rank: 3, intensityLabel: TABLE_94_RANK_LABELS[3], isBoundaryAmbiguity: false };
  }
  if (energy > 7.5 && energy < 7.51) {
    return {
      metricLabel: 'انرژی مصرفی',
      valueDisplay,
      rank: null,
      intensityLabel: 'تأییدنشده (ابهام مرزی کتاب)',
      isBoundaryAmbiguity: true,
    };
  }
  if (energy <= 10.0) {
    return { metricLabel: 'انرژی مصرفی', valueDisplay, rank: 4, intensityLabel: TABLE_94_RANK_LABELS[4], isBoundaryAmbiguity: false };
  }
  return { metricLabel: 'انرژی مصرفی', valueDisplay, rank: 5, intensityLabel: TABLE_94_RANK_LABELS[5], isBoundaryAmbiguity: false };
}

export function evaluatePhysiologicalLoad(
  input: PhysiologicalInput
): PhysiologicalEvaluationResult {
  const pwcLogNote = 'مبنای لگاریتم از متن کتاب مشخص نیست؛ استنباط شد (سازگار با ۳۳٪ برای ۴۸۰ دقیقه)';

  let meeKcalPerMin: number | null = null;
  let pwcKcalPerMin: number | null = null;
  if (
    input.vo2maxLPerMin !== null &&
    Number.isFinite(input.vo2maxLPerMin) &&
    input.vo2maxLPerMin > 0
  ) {
    meeKcalPerMin = Math.round(input.vo2maxLPerMin * 5 * 1000) / 1000;
    if (
      input.workDurationMinutes !== null &&
      Number.isFinite(input.workDurationMinutes) &&
      input.workDurationMinutes > 0
    ) {
      const rawPwc =
        ((Math.log10(5700) - Math.log10(input.workDurationMinutes)) / 3.1) * meeKcalPerMin;
      pwcKcalPerMin = Math.round(rawPwc * 1000) / 1000;
    }
  }

  let pwcJudgment: string | null = null;
  let pwcAmbiguous = false;
  if (
    pwcKcalPerMin !== null &&
    input.workEnergyKcalPerMin !== null &&
    Number.isFinite(input.workEnergyKcalPerMin) &&
    input.workEnergyKcalPerMin >= 0
  ) {
    if (Math.abs(input.workEnergyKcalPerMin - pwcKcalPerMin) < 1e-6) {
      pwcJudgment = 'تأییدنشده (ابهام مرزی کتاب)';
      pwcAmbiguous = true;
    } else if (input.workEnergyKcalPerMin < pwcKcalPerMin) {
      pwcJudgment = 'مطلوب (انرژی مصرفی کمتر از PWC)';
    } else {
      pwcJudgment = 'نامطلوب و مستعد خستگی فیزیولوژیک (انرژی مصرفی بیش از PWC)';
    }
  }

  let vo2Percent: number | null = null;
  let vo2Judgment: string | null = null;
  if (
    input.vo2maxLPerMin !== null &&
    Number.isFinite(input.vo2maxLPerMin) &&
    input.vo2maxLPerMin > 0 &&
    input.workVo2LPerMin !== null &&
    Number.isFinite(input.workVo2LPerMin) &&
    input.workVo2LPerMin >= 0
  ) {
    vo2Percent = Math.round((input.workVo2LPerMin / input.vo2maxLPerMin) * 1000) / 10;
    if (vo2Percent < 30) {
      vo2Judgment = 'فشار فیزیولوژیک کم (< ۳۰٪ VO2max)';
    } else if (vo2Percent <= 50) {
      vo2Judgment = 'فشار فیزیولوژیک متوسط (۳۰ تا ۵۰٪ VO2max)';
    } else {
      vo2Judgment = 'فشار فیزیولوژیک زیاد (> ۵۰٪ VO2max)';
    }
  }

  let mhrBpm: number | null = null;
  let mwhrBpm: number | null = null;
  if (input.ageYears !== null && Number.isFinite(input.ageYears) && input.ageYears > 0) {
    mhrBpm = Math.round((220 - input.ageYears) * 100) / 100;
    if (input.rhrBpm !== null && Number.isFinite(input.rhrBpm) && input.rhrBpm > 0) {
      mwhrBpm = Math.round((mhrBpm / 3 + input.rhrBpm) * 100) / 100;
    }
  }

  let hrJudgment: string | null = null;
  let hrAmbiguous = false;
  if (
    mwhrBpm !== null &&
    input.whrBpm !== null &&
    Number.isFinite(input.whrBpm) &&
    input.whrBpm > 0
  ) {
    if (Math.abs(input.whrBpm - mwhrBpm) < 1e-6) {
      hrJudgment = 'تأییدنشده (ابهام مرزی کتاب)';
      hrAmbiguous = true;
    } else if (input.whrBpm < mwhrBpm) {
      hrJudgment = 'مطلوب (WHR < MWHR)';
    } else {
      hrJudgment = 'نامطلوب (WHR > MWHR)';
    }
  }

  const table94Assessments: Table94MetricAssessment[] = [];
  if (input.whrBpm !== null && Number.isFinite(input.whrBpm) && input.whrBpm > 0) {
    table94Assessments.push(classifyTable94HeartRate(input.whrBpm));
  }
  if (
    input.workVo2LPerMin !== null &&
    Number.isFinite(input.workVo2LPerMin) &&
    input.workVo2LPerMin >= 0
  ) {
    table94Assessments.push(classifyTable94Vo2(input.workVo2LPerMin));
  }
  if (
    input.workEnergyKcalPerMin !== null &&
    Number.isFinite(input.workEnergyKcalPerMin) &&
    input.workEnergyKcalPerMin >= 0
  ) {
    table94Assessments.push(classifyTable94Energy(input.workEnergyKcalPerMin));
  }

  const scoreParts: string[] = [];
  if (pwcKcalPerMin !== null) scoreParts.push(`PWC: ${pwcKcalPerMin} Kcal/min`);
  if (mwhrBpm !== null) scoreParts.push(`MWHR: ${mwhrBpm} bpm`);
  if (vo2Percent !== null) scoreParts.push(`%VO2max: ${vo2Percent}%`);

  const hasUnfavorable =
    (pwcJudgment !== null && pwcJudgment.startsWith('نامطلوب')) ||
    (hrJudgment !== null && hrJudgment.startsWith('نامطلوب')) ||
    (vo2Percent !== null && vo2Percent > 50);
  const hasBoundaryAmbiguity =
    pwcAmbiguous || hrAmbiguous || table94Assessments.some((item) => item.isBoundaryAmbiguity);

  let summaryRiskLevel = 'تأییدنشده — ورودی کافی ثبت نشده است';
  let alarpStatus: AlarpStatus | null = null;
  let actionPriority = 'تکمیل اندازه‌گیری‌های فیزیولوژیک';

  if (hasUnfavorable) {
    summaryRiskLevel = 'نامطلوب (فشار فیزیولوژیک بیش از حد مجاز)';
    alarpStatus = 'غیرقابل تحمل';
    actionPriority = 'طراحی چرخه کار-استراحت (Work-rest Cycle) و کاهش بار فیزیولوژیک';
  } else if (hasBoundaryAmbiguity) {
    summaryRiskLevel = 'تأییدنشده (ابهام مرزی کتاب)';
    alarpStatus = null;
    actionPriority = 'بررسی تخصصی مقدار مرزی و اندازه‌گیری مجدد';
  } else if (
    (pwcJudgment !== null && pwcJudgment.startsWith('مطلوب')) ||
    (hrJudgment !== null && hrJudgment.startsWith('مطلوب')) ||
    vo2Percent !== null
  ) {
    if (vo2Percent !== null && vo2Percent >= 30 && vo2Percent <= 50) {
      summaryRiskLevel = 'فشار فیزیولوژیک متوسط';
      alarpStatus = 'محدوده ALARP';
      actionPriority = 'پایش دوره‌ای و بهینه‌سازی چرخه کار-استراحت';
    } else {
      summaryRiskLevel = 'مطلوب';
      alarpStatus = 'قابل تحمل';
      actionPriority = 'حفظ شرایط موجود و پایش دوره‌ای';
    }
  }

  return {
    meeKcalPerMin,
    pwcKcalPerMin,
    pwcLogNote,
    pwcJudgment,
    pwcAmbiguous,
    vo2Percent,
    vo2Judgment,
    mhrBpm,
    mwhrBpm,
    hrJudgment,
    hrAmbiguous,
    table94Assessments,
    summaryScoreText: scoreParts.length > 0 ? scoreParts.join(' | ') : 'بدون خروجی عددی',
    summaryRiskLevel,
    actionPriority,
    alarpMapping: {
      alarpStatus,
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: alarpStatus
        ? `نگاشت داخلی برنامه بر اساس وضعیت «${summaryRiskLevel}» انجام شده است.`
        : 'به دلیل ابهام مرزی یا نبود داده کافی، تراز ALARP قابل تعیین نیست.',
    },
    citations: [EQ_9_1_CITATION, EQ_9_2_CITATION, EQ_9_3_CITATION, TABLE_9_4_CITATION],
  };
}
