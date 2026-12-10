/**
 * Pure calculation engines for Physical Occupational Health Risk Assessment.
 * Grounded strictly in data/book/book_structured_v2.json Chapter 8:
 *   - Section 8.2 (بخش ۲-۸): Heat Stress HSE Checklist & Table 8-1
 *   - Section 8.3.2 (بخش ۲-۳-۸): Qualitative Noise Risk Assessment (Fig 8-1, 4x4 Tables 8-2..8-5, 7x7 Tables 8-6..8-9)
 *   - Section 8.3.3 (بخش ۳-۳-۸): Singapore WSH 2016 Noise Risk Assessment (Full shift Table 8-10, Short-term Fig 8-2, Eq 8-1, Eq 8-2, Tables 8-11..8-14)
 *   - Outside-book module (خارج از کتاب, chapterNumber = 0): Hand-Arm & Whole-Body Vibration (admin-verified DB reference limits only)
 */

import type { AlarpStatus, ReferenceValueEntry } from '../types';

export type VerificationStatus =
  | 'verified_book'
  | 'inferred_from_book'
  | 'admin_verified'
  | 'unverified'
  | 'outside_book';

export interface PhysicalBookCitation {
  chapter: number; // 8 for Chapter 8, 0 for outside-book
  outsideBook?: boolean;
  section: string;
  refLabel: string;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  bookPageNote?: string;
  note?: string;
}

export interface AlarpMappingResult {
  alarpStatus: AlarpStatus | null;
  isAppInternalMapping: true;
  mappingBadgeLabel: 'نگاشت داخلی برنامه (خارج از کتاب)';
  explanation: string;
}

export const APP_INTERNAL_ALARP_BADGE = 'نگاشت داخلی برنامه (خارج از کتاب)' as const;
export const BOOK_PAGE_UNVERIFIED_NOTE =
  'شماره صفحه چاپی: تأییدنشده (فاقد شماره صفحه در منبع)';

// =============================================================================
// 1. NOISE QUALITATIVE 4x4 (SECTION 8.3.2, FIG 8-1, TABLES 8-2 TO 8-5)
// =============================================================================

export type Noise4x4Consequence = 1 | 2 | 3 | 4;
export type Noise4x4Probability = 'A' | 'B' | 'C' | 'D';

export const NOISE_4X4_CONSEQUENCE_TABLE: ReadonlyArray<{
  value: Noise4x4Consequence;
  label: string;
  description: string;
}> = [
  {
    value: 1,
    label: 'ناچیز (۱)',
    description: 'اثرات بهداشتی ناچیز بدون تأثیر بر عملکرد کاری یا ناتوانی و ازکارافتادگی',
  },
  {
    value: 2,
    label: 'خفیف (۲)',
    description: 'اثرات بهداشتی خفیف مانند اختلالات اندک در خواب و ارتباط‌ها',
  },
  {
    value: 3,
    label: 'با اهمیت (۳)',
    description:
      'اثرات بهداشتی با اهمیت مانند تغییر موقت آستانه شنوایی، احساس موقتی صدای زنگ، اختلال قابل توجه در ارتباط‌ها',
  },
  {
    value: 4,
    label: 'شدید (۴)',
    description:
      'اثرات بهداشتی شدید مانند تغییر آستانه دائمی شنوایی، افت شنوایی ناشی از مواجهه با صدا (NIHL)، صدمه آکوستیکی، احساس دائم صدای زنگ، آسیب دائم به شنوایی و اختلال در برقراری ارتباط با دیگران',
  },
];

export const NOISE_4X4_PROBABILITY_TABLE: ReadonlyArray<{
  value: Noise4x4Probability;
  label: string;
  exposureLevel: string;
  description: string;
}> = [
  {
    value: 'A',
    label: 'خیلی کم (A)',
    exposureLevel: 'مواجهه کمتر از ۱۰٪ استاندارد',
    description: 'مواجهه با صدا ناچیز است.',
  },
  {
    value: 'B',
    label: 'کم (B)',
    exposureLevel: 'مواجهه بین ۱۰ تا بیشتر یا مساوی ۵۰٪ حد استاندارد',
    description: 'مواجهه زیر حد استاندارد و تحت کنترل بوده و احتمالاً در همین حدود باقی خواهد ماند.',
  },
  {
    value: 'C',
    label: 'متوسط (C)',
    exposureLevel: 'مواجهه بیش از ۵۰ تا ۱۰۰٪ حد استاندارد',
    description:
      'مواجهه در حال حاضر تحت کنترل و زیر حد استاندارد است؛ اما در برخی موارد استفاده از تجهیزات کنترلی مورد نیاز است.',
  },
  {
    value: 'D',
    label: 'زیاد (D)',
    exposureLevel: 'مواجهه بیش از حد استاندارد',
    description: 'مواجهه بیش از حد استاندارد است و تحت کنترل نیست.',
  },
];

export const NOISE_4X4_LEVEL_MAP: Record<string, { rank: 1 | 2 | 3; riskLevel: 'پایین' | 'متوسط' | 'بالا' }> = {
  A1: { rank: 1, riskLevel: 'پایین' },
  A2: { rank: 1, riskLevel: 'پایین' },
  B1: { rank: 1, riskLevel: 'پایین' },
  B2: { rank: 1, riskLevel: 'پایین' },
  A3: { rank: 2, riskLevel: 'متوسط' },
  B3: { rank: 2, riskLevel: 'متوسط' },
  C1: { rank: 2, riskLevel: 'متوسط' },
  C2: { rank: 2, riskLevel: 'متوسط' },
  C3: { rank: 2, riskLevel: 'متوسط' },
  A4: { rank: 3, riskLevel: 'بالا' },
  B4: { rank: 3, riskLevel: 'بالا' },
  C4: { rank: 3, riskLevel: 'بالا' },
  D1: { rank: 3, riskLevel: 'بالا' },
  D2: { rank: 3, riskLevel: 'بالا' },
  D3: { rank: 3, riskLevel: 'بالا' },
  D4: { rank: 3, riskLevel: 'بالا' },
};

export interface QualitativeNoiseResult {
  matrixType: '4x4' | '7x7';
  cellOrScore: string | number;
  riskRank: number;
  riskLevel: 'پایین' | 'متوسط' | 'بالا' | 'بسیار بالا';
  requiresAlarpControlCheck: boolean;
  controlsSufficientAlarp: boolean | null;
  bookActionText: string;
  alarpMapping: AlarpMappingResult;
  citations: PhysicalBookCitation[];
}

export function mapQualitativeNoiseAlarp(
  riskLevel: 'پایین' | 'متوسط' | 'بالا' | 'بسیار بالا',
  controlsSufficientAlarp: boolean | null
): AlarpMappingResult {
  if (riskLevel === 'پایین') {
    return {
      alarpStatus: 'پذیرفتنی',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: 'ریسک پایین (مطابق شکل ۸-۱ در مسیر مستندسازی و بهبود مداوم) ← پذیرفتنی.',
    };
  }
  if (controlsSufficientAlarp === true) {
    return {
      alarpStatus: 'محدوده ALARP',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: `ریسک ${riskLevel} با کفایت کنترل‌ها تا حد ALARP («بلی» در شکل ۸-۱) ← محدوده ALARP.`,
    };
  }
  if (controlsSufficientAlarp === false) {
    return {
      alarpStatus: 'غیرقابل تحمل',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: `ریسک ${riskLevel} با کنترل‌های ناکافی («خیر» در شکل ۸-۱) ← غیرقابل تحمل تا اجرای اصلاحات.`,
    };
  }
  return {
    alarpStatus: null,
    isAppInternalMapping: true,
    mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
    explanation: 'برای ریسک متوسط، بالا یا بسیار بالا انتخاب وضعیت کفایت کنترل‌ها تا حد ALARP (بلی/خیر) الزامی است.',
  };
}

export function calculateNoiseQualitative4x4(input: {
  consequence: Noise4x4Consequence;
  probability: Noise4x4Probability;
  controlsSufficientAlarp?: boolean | null;
}): QualitativeNoiseResult {
  const cellCode = `${input.probability}${input.consequence}`;
  const entry = NOISE_4X4_LEVEL_MAP[cellCode];
  if (!entry) {
    throw new Error(`خانه ماتریس ۴×۴ نامعتبر است: ${cellCode}`);
  }

  const requiresCheck = entry.riskLevel !== 'پایین';
  const sufficiency = requiresCheck ? (input.controlsSufficientAlarp ?? null) : null;

  let bookActionText: string;
  if (!requiresCheck) {
    bookActionText =
      'با استفاده از دستورالعمل‌های کاری و بهبود فرایندها در قالب نظام مدیریت ریسک نسبت به بهبود مداوم شرایط اقدام شود و سپس مستندسازی و بازنگری دوره‌ای انجام گیرد (شکل ۸-۱).';
  } else if (sufficiency === true) {
    bookActionText =
      'اقدامات کنترل صدا تا حد ALARP کافی تشخیص داده شد («بلی») ← مستندسازی و بازنگری دوره‌ای انجام شود (شکل ۸-۱).';
  } else if (sufficiency === false) {
    bookActionText =
      'اقدامات کنترل صدا تا حد ALARP کافی نیست («خیر») ← تدوین طرح اصلاحی جهت بهبود اقدامات کنترلی و سپس مستندسازی و بازنگری انجام شود (شکل ۸-۱).';
  } else {
    bookActionText =
      'بررسی شود آیا اقدامات کافی به منظور کاهش ریسک‌های مربوط به صدا تا حد ALARP وجود دارد؟ (گزینه «بلی» یا «خیر» را مطابق شکل ۸-۱ مشخص کنید).';
  }

  return {
    matrixType: '4x4',
    cellOrScore: cellCode,
    riskRank: entry.rank,
    riskLevel: entry.riskLevel,
    requiresAlarpControlCheck: requiresCheck,
    controlsSufficientAlarp: sufficiency,
    bookActionText,
    alarpMapping: mapQualitativeNoiseAlarp(entry.riskLevel, sufficiency),
    citations: [
      {
        chapter: 8,
        section: '8.3.2',
        refLabel: 'شکل ۸-۱ و جداول ۸-۲ تا ۸-۵ (ماتریس ۴×۴ ارزیابی کیفی ریسک صدا)',
        bookPage: 187,
        pageKind: 'range_start',
      },
    ],
  };
}

// =============================================================================
// 2. NOISE QUALITATIVE 7x7 (SECTION 8.3.2, FIG 8-1, TABLES 8-6 TO 8-9)
// =============================================================================

export type Noise7x7Score = 1 | 2 | 3 | 4 | 5 | 6 | 7;

export const NOISE_7X7_CONSEQUENCE_TABLE: ReadonlyArray<{
  value: Noise7x7Score;
  description: string;
}> = [
  { value: 1, description: 'بروز اثرات موقتی مانند خستگی و کاهش عملکرد' },
  { value: 2, description: 'کاهش یا افت شنوایی بازگشت‌پذیر' },
  { value: 3, description: 'کاهش یا افت شدید شنوایی بازگشت‌ناپذیر' },
  { value: 4, description: 'پاره شدن پرده گوش و کری در یک گوش' },
  { value: 5, description: 'پاره شدن پرده گوش و کری هر دو گوش' },
  { value: 6, description: 'بروز بیماری‌های قلبی و عروقی' },
  { value: 7, description: 'مرگ - اثرات بسیار جدی' },
];

export const NOISE_7X7_PROBABILITY_TABLE: ReadonlyArray<{
  value: Noise7x7Score;
  title: string;
  bullets: string[];
}> = [
  {
    value: 1,
    title: '۱ (بعید)',
    bullets: [
      'کنترل‌های مهندسی کاملاً مناسب است.',
      'کنترل‌های مدیریتی یا اداری در محل وجود داشته و اثربخشی آن‌ها تأیید شده است.',
      'خطر چهار بار در سال یا هر سه ماه یک بار وجود دارد و به عبارتی بسیار نادر است.',
      'مواجهه با صدایی کمتر از ۸۲ dB',
    ],
  },
  {
    value: 2,
    title: '۲ (غیرمحتمل)',
    bullets: [
      'کنترل‌های مهندسی و مدیریتی یا اداری با اثربخشی تأیید شده در محل وجود دارند.',
      'خطر هر دو هفته یا یک بار در ماه و یا به صورت نامکرر وجود دارد.',
      'وجود مواجهه با صدایی بین ۸۳ تا ۸۶ dB',
    ],
  },
  {
    value: 3,
    title: '۳',
    bullets: [
      'در شرایط غیرمعمول خطر قابل مشاهده است.',
      'کنترل‌های مهندسی با اثربخشی تأیید شده وجود دارند.',
      'خطر یک بار در هفته وجود دارد.',
      'مواجهه با صدایی بین ۸۷ تا ۹۱ dB',
    ],
  },
  {
    value: 4,
    title: '۴',
    bullets: [
      'کمتر از ۵۰٪ شانس وقوع دارد.',
      'کنترل‌های مدیریتی و اداری در محل وجود دارد و اثربخشی آن‌ها مورد تأیید است.',
      'خطر در هر نوبت در چندین مورد وجود دارد.',
      'مواجهه با صدایی بین ۹۲ تا ۹۶ dB',
    ],
  },
  {
    value: 5,
    title: '۵',
    bullets: [
      'به میزان ۵۰٪ شانس وقوع وجود دارد.',
      'کنترل‌های مهندسی یا مدیریتی با اثربخشی تأیید نشده وجود دارند.',
      'خطر در بیش از یک هشتم نوبت کاری ۸ ساعته (۱ ساعت) یا ۱۲ ساعته (۱/۵ ساعت) تا حدود یک چهارم نوبت ۸ ساعته (۲ ساعت) یا ۱۲ ساعته (۳ ساعت) به طور پیوسته وجود دارد.',
      'مواجهه با صدایی بین ۹۷ تا ۱۰۱ dB',
    ],
  },
  {
    value: 6,
    title: '۶ (بسیار محتمل)',
    bullets: [
      'وجود کنترل‌های مهندسی یا مدیریتی بدون اثربخشی مشخص',
      'وجود خطر در بیش از یک چهارم نوبت کاری: ۸ ساعته (۲-۴ ساعت) یا ۱۲ ساعته (۳-۶ ساعت) به طور پیوسته یا منقطع',
      'مواجهه با صدایی بین ۱۰۲ تا ۱۰۶ dB',
    ],
  },
  {
    value: 7,
    title: '۷ (قطعی و اجتناب‌ناپذیر)',
    bullets: [
      'مانند نبود اقدامات کنترلی',
      'وجود خطر در کل نوبت یا در بیش از سه چهارم نوبت کاری: ۸ ساعته (۴-۶ ساعت) یا ۱۲ ساعته (۶-۹ ساعت) به طور پیوسته',
      'مواجهه با صدای بیشتر یا مساوی ۱۰۷ dB',
    ],
  },
];

export const NOISE_7X7_LEVEL_BANDS: ReadonlyArray<{
  min: number;
  max: number;
  riskLevel: 'پایین' | 'متوسط' | 'بالا' | 'بسیار بالا';
}> = [
  { min: 1, max: 3, riskLevel: 'پایین' },
  { min: 4, max: 6, riskLevel: 'متوسط' },
  { min: 7, max: 15, riskLevel: 'بالا' },
  { min: 16, max: 49, riskLevel: 'بسیار بالا' },
];

export function calculateNoiseQualitative7x7(input: {
  consequence: Noise7x7Score;
  probability: Noise7x7Score;
  controlsSufficientAlarp?: boolean | null;
}): QualitativeNoiseResult {
  const score = input.consequence * input.probability;
  const band = NOISE_7X7_LEVEL_BANDS.find((b) => score >= b.min && score <= b.max);
  if (!band) {
    throw new Error(`نمره ماتریس ۷×۷ خارج از بازه است: ${score}`);
  }

  const requiresCheck = band.riskLevel !== 'پایین';
  const sufficiency = requiresCheck ? (input.controlsSufficientAlarp ?? null) : null;

  let bookActionText: string;
  if (!requiresCheck) {
    bookActionText =
      'با استفاده از دستورالعمل‌های کاری و بهبود فرایندها در قالب نظام مدیریت ریسک نسبت به بهبود مداوم شرایط اقدام شود و سپس مستندسازی و بازنگری دوره‌ای انجام گیرد (شکل ۸-۱).';
  } else if (sufficiency === true) {
    bookActionText =
      'اقدامات کنترل صدا تا حد ALARP کافی تشخیص داده شد («بلی») ← مستندسازی و بازنگری دوره‌ای انجام شود (شکل ۸-۱).';
  } else if (sufficiency === false) {
    bookActionText =
      'اقدامات کنترل صدا تا حد ALARP کافی نیست («خیر») ← تدوین طرح اصلاحی جهت بهبود اقدامات کنترلی و سپس مستندسازی و بازنگری انجام شود (شکل ۸-۱).';
  } else {
    bookActionText =
      'بررسی شود آیا اقدامات کافی به منظور کاهش ریسک‌های مربوط به صدا تا حد ALARP وجود دارد؟ (گزینه «بلی» یا «خیر» را مطابق شکل ۸-۱ مشخص کنید).';
  }

  return {
    matrixType: '7x7',
    cellOrScore: score,
    riskRank: score,
    riskLevel: band.riskLevel,
    requiresAlarpControlCheck: requiresCheck,
    controlsSufficientAlarp: sufficiency,
    bookActionText,
    alarpMapping: mapQualitativeNoiseAlarp(band.riskLevel, sufficiency),
    citations: [
      {
        chapter: 8,
        section: '8.3.2',
        refLabel: 'شکل ۸-۱ و جداول ۸-۶ تا ۸-۹ (ماتریس ۷×۷ ارزیابی کیفی ریسک صدا)',
        bookPage: 188,
        pageKind: 'range_start',
      },
    ],
  };
}

// =============================================================================
// 3. NOISE WSH SINGAPORE 2016 (SECTION 8.3.3, TABLES 8-10 TO 8-14, EQ 8-1, EQ 8-2)
// =============================================================================

export type WshLevelShort = 'بسیار کم' | 'کم' | 'متوسط' | 'بالا' | 'خیلی بالا' | 'بسیار بالا';

export function mapWshNoiseAlarp(riskLevel: string): AlarpMappingResult {
  if (riskLevel.includes('بسیار کم')) {
    return {
      alarpStatus: 'پذیرفتنی',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: 'سطح ریسک بسیار کم (WSH سنگاپور) ← پذیرفتنی.',
    };
  }
  if (riskLevel === 'کم' || riskLevel === 'سطح ریسک کم') {
    return {
      alarpStatus: 'قابل تحمل',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: 'سطح ریسک کم (WSH سنگاپور) ← قابل تحمل.',
    };
  }
  if (riskLevel.includes('متوسط')) {
    return {
      alarpStatus: 'محدوده ALARP',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: 'سطح ریسک متوسط (WSH سنگاپور) ← محدوده ALARP.',
    };
  }
  if (riskLevel.includes('بالا')) {
    return {
      alarpStatus: 'غیرقابل تحمل',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: `سطح ریسک ${riskLevel} (WSH سنگاپور) ← غیرقابل تحمل.`,
    };
  }
  return {
    alarpStatus: null,
    isAppInternalMapping: true,
    mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
    explanation: 'سطح ریسک نامشخص یا تأییدنشده است.',
  };
}

export interface WshFullShiftResult {
  equivalentLevelDba: number;
  riskNumber: 1 | 2 | 3 | 4 | 5;
  riskLevel: string;
  dbaBandLabel: string;
  bookDoseBandLabel: string;
  optionalDosePercent: number | null;
  doseEvaluation: {
    status: 'not_provided' | 'matched' | 'unverified_boundary';
    riskNumber: number | null;
    riskLevel: string | null;
    note: string;
  };
  alarpMapping: AlarpMappingResult;
  citations: PhysicalBookCitation[];
}

export const TABLE_8_10_ROWS: ReadonlyArray<{
  riskNumber: 1 | 2 | 3 | 4 | 5;
  dbaLabel: string;
  doseLabel: string;
  riskLevel: string;
}> = [
  { riskNumber: 1, dbaLabel: '< ۸۰', doseLabel: '< ۳۰', riskLevel: 'سطح ریسک بسیار کم' },
  { riskNumber: 2, dbaLabel: '۸۰ تا کمتر از ۸۵', doseLabel: '۳۰ تا ۱۰۰', riskLevel: 'سطح ریسک کم' },
  { riskNumber: 3, dbaLabel: '۸۵ تا کمتر از ۹۰', doseLabel: '۱۰۰ تا ۳۰۰', riskLevel: 'سطح ریسک متوسط' },
  { riskNumber: 4, dbaLabel: '۹۰ تا کمتر از ۱۰۰', doseLabel: '۳۰۰ تا ۳۰۰۰', riskLevel: 'سطح ریسک بالا' },
  { riskNumber: 5, dbaLabel: '≥ ۱۰۰', doseLabel: '> ۳۰۰۰', riskLevel: 'سطح ریسک خیلی بالا' },
];

export function evaluateWshFullShift(input: {
  equivalentLevelDba: number;
  dosePercent?: number | null;
}): WshFullShiftResult {
  const L = input.equivalentLevelDba;
  if (!Number.isFinite(L) || L < 0) {
    throw new Error('تراز معادل مواجهه ۸ ساعته (dBA) باید عدد نامنفی معتبر باشد.');
  }

  let rowIdx: number;
  if (L < 80) rowIdx = 0;
  else if (L < 85) rowIdx = 1;
  else if (L < 90) rowIdx = 2;
  else if (L < 100) rowIdx = 3;
  else rowIdx = 4;

  const primaryRow = TABLE_8_10_ROWS[rowIdx];

  let doseEvaluation: WshFullShiftResult['doseEvaluation'] = {
    status: 'not_provided',
    riskNumber: null,
    riskLevel: null,
    note: 'دوز دریافتی اختیاری وارد نشده است (مبنای رتبه‌بندی ستون dBA است و دوز از روی dBA محاسبه نمی‌شود).',
  };

  const dose = input.dosePercent;
  if (dose !== null && dose !== undefined) {
    if (!Number.isFinite(dose) || dose < 0) {
      throw new Error('دوز دریافتی صدا (%) باید عدد نامنفی معتبر باشد.');
    }
    if (dose === 100 || dose === 300) {
      doseEvaluation = {
        status: 'unverified_boundary',
        riskNumber: null,
        riskLevel: 'تأییدنشده',
        note: `مقدار دوز ${dose}٪ در جدول ۸-۱۰ روی مرز هم‌پوشان دو ردیف قرار دارد و «تأییدنشده» علامت‌گذاری می‌شود.`,
      };
    } else {
      let dIdx: number;
      if (dose < 30) dIdx = 0;
      else if (dose < 100) dIdx = 1;
      else if (dose < 300) dIdx = 2;
      else if (dose <= 3000) dIdx = 3;
      else dIdx = 4;

      const dRow = TABLE_8_10_ROWS[dIdx];
      doseEvaluation = {
        status: 'matched',
        riskNumber: dRow.riskNumber,
        riskLevel: dRow.riskLevel,
        note:
          dRow.riskNumber !== primaryRow.riskNumber
            ? `تطابق ستون دوز: عدد ${dRow.riskNumber} (${dRow.riskLevel}) — متفاوت با رتبه ستون dBA؛ مبنای اصلی جدول ۸-۱۰ تراز dBA است.`
            : `تطابق ستون دوز: عدد ${dRow.riskNumber} (${dRow.riskLevel}) — هم‌خوان با رتبه ستون dBA.`,
      };
    }
  }

  return {
    equivalentLevelDba: L,
    riskNumber: primaryRow.riskNumber,
    riskLevel: primaryRow.riskLevel,
    dbaBandLabel: primaryRow.dbaLabel,
    bookDoseBandLabel: primaryRow.doseLabel,
    optionalDosePercent: dose ?? null,
    doseEvaluation,
    alarpMapping: mapWshNoiseAlarp(primaryRow.riskLevel),
    citations: [
      {
        chapter: 8,
        section: '8.3.3',
        refLabel: 'جدول ۸-۱۰ (تعیین رتبه ریسک خطر ناشی از صدا برای مواجهه در کل نوبت کاری)',
        bookPage: 190,
        pageKind: 'exact',
      },
    ],
  };
}

export const TABLE_8_11_EDR: ReadonlyArray<{
  edr: 1 | 2 | 3 | 4 | 5;
  durationLabel: string;
}> = [
  { edr: 1, durationLabel: '< ۲ ساعت' },
  { edr: 2, durationLabel: '۲ - ۴ ساعت' },
  { edr: 3, durationLabel: '۴ - ۶ ساعت' },
  { edr: 4, durationLabel: '۶ - ۸ ساعت' },
  { edr: 5, durationLabel: '> ۸ ساعت' },
];

export const TABLE_8_12_ECR: ReadonlyArray<{
  ecr: 1 | 2 | 3 | 4 | 5;
  description: string;
}> = [
  {
    ecr: 1,
    description:
      'منبع صدا با عایق‌های دارای مواد جاذب مؤثر کاملاً محصور بوده و از جاذب صوتی کامل استفاده می‌شود (کاهش صدا بیش از ۲۰ dBA)',
  },
  {
    ecr: 2,
    description:
      'منبع صدا کاملاً محصور نیست؛ موانع صوتی جزئی استفاده می‌شود (کاهش صدا بین ۱۰ تا ۲۰ dBA)',
  },
  {
    ecr: 3,
    description: 'استفاده از خفه‌کننده صدا و ایزولاسیون ارتعاشی (کاهش صدا کمتر از ۱۰ dBA)',
  },
  {
    ecr: 4,
    description: 'در دیواره‌ها از جاذب صوتی استفاده می‌شود (کاهش صدا کمتر از ۵ dBA)',
  },
  {
    ecr: 5,
    description: 'هیچ کاهشی در صدا وجود ندارد.',
  },
];

export const TABLE_8_13_SR: ReadonlyArray<{
  sr: 1 | 2 | 3 | 4 | 5;
  bookNoiseLabel: string;
  inferredDbaRule: string;
}> = [
  { sr: 1, bookNoiseLabel: '< ۸۰', inferredDbaRule: '< ۸۰ dBA' },
  { sr: 2, bookNoiseLabel: '۸۰ - ۸۵', inferredDbaRule: '۸۰ تا < ۸۵ dBA (حد پایین شامل)' },
  { sr: 3, bookNoiseLabel: '۸۵ - ۹۰', inferredDbaRule: '۸۵ تا < ۹۰ dBA (حد پایین شامل)' },
  { sr: 4, bookNoiseLabel: '۹۰ - ۱۰۰', inferredDbaRule: '۹۰ تا < ۱۰۰ dBA (حد پایین شامل)' },
  { sr: 5, bookNoiseLabel: '> ۱۰۰', inferredDbaRule: '≥ ۱۰۰ dBA (مرز از جدول ۸-۱۰ استنباط شد)' },
];

export const TABLE_8_14_RR_LEVELS: ReadonlyArray<{
  rr: 1 | 2 | 3 | 4 | 5;
  riskLevel: 'بسیار کم' | 'کم' | 'متوسط' | 'بالا' | 'بسیار بالا';
}> = [
  { rr: 1, riskLevel: 'بسیار کم' },
  { rr: 2, riskLevel: 'کم' },
  { rr: 3, riskLevel: 'متوسط' },
  { rr: 4, riskLevel: 'بالا' },
  { rr: 5, riskLevel: 'بسیار بالا' },
];

export interface WshShortTermScenario {
  edr: 1 | 2 | 3 | 4 | 5;
  edrLabel: string;
  ecr: 1 | 2 | 3 | 4 | 5;
  er: number; // Eq 8-1: (ECR + EDR) / 2
  sr: 1 | 2 | 3 | 4 | 5;
  rrExact: number; // Eq 8-2: sqrt(ER * SR)
  rrOneDecimal: number;
  rrRounded: 1 | 2 | 3 | 4 | 5 | null;
  rrRoundingStatus: 'verified' | 'unverified_exact_half';
  riskLevel: string;
  alarpMapping: AlarpMappingResult;
}

export interface WshShortTermResult {
  durationHours: number;
  noiseLevelDba: number;
  ecr: 1 | 2 | 3 | 4 | 5;
  sr: 1 | 2 | 3 | 4 | 5;
  srInferredNote: 'مرز از جدول ۸-۱۰ استنباط شد';
  isDurationAtOrAbove8hWarning: boolean;
  edrBoundaryStatus: 'unambiguous' | 'unverified_boundary';
  edrBoundaryOptions: Array<{
    choice: 'lower' | 'upper';
    edr: 1 | 2 | 3 | 4 | 5;
    label: string;
  }>;
  edrBoundaryChoice: 'lower' | 'upper' | null;
  hearingProtectionNote: string | null;
  scenarios: WshShortTermScenario[];
  citations: PhysicalBookCitation[];
}

export function resolveSrFromTable8_13(noiseLevelDba: number): 1 | 2 | 3 | 4 | 5 {
  if (!Number.isFinite(noiseLevelDba) || noiseLevelDba < 0) {
    throw new Error('تراز صدا (dBA) باید عدد نامنفی معتبر باشد.');
  }
  // Bounds inferred from Table 8-10 (lower bound inclusive)
  if (noiseLevelDba < 80) return 1;
  if (noiseLevelDba < 85) return 2;
  if (noiseLevelDba < 90) return 3;
  if (noiseLevelDba < 100) return 4;
  return 5;
}

export function resolveEdrFromTable8_11(durationHours: number): {
  status: 'unambiguous' | 'unverified_boundary';
  singleEdr: 1 | 2 | 3 | 4 | 5 | null;
  boundaryOptions: Array<{ choice: 'lower' | 'upper'; edr: 1 | 2 | 3 | 4 | 5; label: string }>;
} {
  if (!Number.isFinite(durationHours) || durationHours < 0) {
    throw new Error('مدت مواجهه (ساعت) باید عدد نامنفی معتبر باشد.');
  }
  if (durationHours === 2) {
    return {
      status: 'unverified_boundary',
      singleEdr: null,
      boundaryOptions: [
        { choice: 'lower', edr: 1, label: 'EDR = ۱ (بازه < ۲ ساعت)' },
        { choice: 'upper', edr: 2, label: 'EDR = ۲ (بازه ۲ - ۴ ساعت)' },
      ],
    };
  }
  if (durationHours === 4) {
    return {
      status: 'unverified_boundary',
      singleEdr: null,
      boundaryOptions: [
        { choice: 'lower', edr: 2, label: 'EDR = ۲ (بازه ۲ - ۴ ساعت)' },
        { choice: 'upper', edr: 3, label: 'EDR = ۳ (بازه ۴ - ۶ ساعت)' },
      ],
    };
  }
  if (durationHours === 6) {
    return {
      status: 'unverified_boundary',
      singleEdr: null,
      boundaryOptions: [
        { choice: 'lower', edr: 3, label: 'EDR = ۳ (بازه ۴ - ۶ ساعت)' },
        { choice: 'upper', edr: 4, label: 'EDR = ۴ (بازه ۶ - ۸ ساعت)' },
      ],
    };
  }
  if (durationHours === 8) {
    return {
      status: 'unverified_boundary',
      singleEdr: null,
      boundaryOptions: [
        { choice: 'lower', edr: 4, label: 'EDR = ۴ (بازه ۶ - ۸ ساعت)' },
        { choice: 'upper', edr: 5, label: 'EDR = ۵ (بازه > ۸ ساعت)' },
      ],
    };
  }

  let edr: 1 | 2 | 3 | 4 | 5;
  if (durationHours < 2) edr = 1;
  else if (durationHours < 4) edr = 2;
  else if (durationHours < 6) edr = 3;
  else if (durationHours < 8) edr = 4;
  else edr = 5;

  return {
    status: 'unambiguous',
    singleEdr: edr,
    boundaryOptions: [],
  };
}

function buildWshShortTermScenario(
  edr: 1 | 2 | 3 | 4 | 5,
  ecr: 1 | 2 | 3 | 4 | 5,
  sr: 1 | 2 | 3 | 4 | 5
): WshShortTermScenario {
  const er = (ecr + edr) / 2; // Eq 8-1
  const rrExact = Math.sqrt(er * sr); // Eq 8-2
  const rrOneDecimal = Math.round(rrExact * 10) / 10;
  const frac = rrExact - Math.floor(rrExact);
  const isExactHalf = Math.abs(frac - 0.5) < 1e-9;

  if (isExactHalf) {
    return {
      edr,
      edrLabel: TABLE_8_11_EDR.find((r) => r.edr === edr)!.durationLabel,
      ecr,
      er,
      sr,
      rrExact,
      rrOneDecimal,
      rrRounded: null,
      rrRoundingStatus: 'unverified_exact_half',
      riskLevel: 'تأییدنشده (قسمت اعشاری RR دقیقاً ۰/۵ است)',
      alarpMapping: mapWshNoiseAlarp('تأییدنشده'),
    };
  }

  const rounded = Math.min(5, Math.max(1, Math.round(rrExact))) as 1 | 2 | 3 | 4 | 5;
  const level = TABLE_8_14_RR_LEVELS.find((r) => r.rr === rounded)!.riskLevel;

  return {
    edr,
    edrLabel: TABLE_8_11_EDR.find((r) => r.edr === edr)!.durationLabel,
    ecr,
    er,
    sr,
    rrExact,
    rrOneDecimal,
    rrRounded: rounded,
    rrRoundingStatus: 'verified',
    riskLevel: level,
    alarpMapping: mapWshNoiseAlarp(level),
  };
}

export function evaluateWshShortTerm(input: {
  durationHours: number;
  ecr: 1 | 2 | 3 | 4 | 5;
  noiseLevelDba: number;
  edrBoundaryChoice?: 'lower' | 'upper' | null;
  hearingProtectionNote?: string | null;
}): WshShortTermResult {
  const edrRes = resolveEdrFromTable8_11(input.durationHours);
  const sr = resolveSrFromTable8_13(input.noiseLevelDba);

  let chosenEdrs: Array<1 | 2 | 3 | 4 | 5>;
  const boundaryChoice = input.edrBoundaryChoice ?? null;

  if (edrRes.status === 'unambiguous' && edrRes.singleEdr !== null) {
    chosenEdrs = [edrRes.singleEdr];
  } else if (boundaryChoice === 'lower') {
    chosenEdrs = [edrRes.boundaryOptions[0].edr];
  } else if (boundaryChoice === 'upper') {
    chosenEdrs = [edrRes.boundaryOptions[1].edr];
  } else {
    chosenEdrs = [edrRes.boundaryOptions[0].edr, edrRes.boundaryOptions[1].edr];
  }

  const scenarios = chosenEdrs.map((edr) => buildWshShortTermScenario(edr, input.ecr, sr));

  return {
    durationHours: input.durationHours,
    noiseLevelDba: input.noiseLevelDba,
    ecr: input.ecr,
    sr,
    srInferredNote: 'مرز از جدول ۸-۱۰ استنباط شد',
    isDurationAtOrAbove8hWarning: input.durationHours >= 8,
    edrBoundaryStatus: edrRes.status,
    edrBoundaryOptions: edrRes.boundaryOptions,
    edrBoundaryChoice: edrRes.status === 'unverified_boundary' ? boundaryChoice : null,
    hearingProtectionNote: input.hearingProtectionNote?.trim() || null,
    scenarios,
    citations: [
      {
        chapter: 8,
        section: '8.3.3',
        refLabel: 'شکل ۸-۲، رابطه‌های ۸-۱ و ۸-۲، جداول ۸-۱۱ تا ۸-۱۴ (مواجهه کوتاه‌مدت WSH سنگاپور)',
        bookPage: 192,
        pageKind: 'exact',
        note: 'رابطه‌های ۸-۱ و ۸-۲ در شروع بخش ۸.۳.۳ (ص ۱۹۰)، جداول ۸-۱۱ تا ۸-۱۳ در ص ۱۹۲ و جدول ۸-۱۴ در ص ۱۹۳ آمده‌اند؛ مرزهای جدول ۸-۱۳ (SR) از جدول ۸-۱۰ استنباط شده است (حد پایین شامل).',
      },
    ],
  };
}

/**
 * Helper verifying ER & RR equations directly with arbitrary numeric ER / SR (for book example unit tests).
 */
export function evaluateWshEquationsDirect(er: number, sr: number): {
  rrExact: number;
  rrOneDecimal: number;
  rrRounded: 1 | 2 | 3 | 4 | 5 | null;
  rrRoundingStatus: 'verified' | 'unverified_exact_half';
  riskLevel: string;
} {
  const rrExact = Math.sqrt(er * sr);
  const rrOneDecimal = Math.round(rrExact * 10) / 10;
  const frac = rrExact - Math.floor(rrExact);
  if (Math.abs(frac - 0.5) < 1e-9) {
    return {
      rrExact,
      rrOneDecimal,
      rrRounded: null,
      rrRoundingStatus: 'unverified_exact_half',
      riskLevel: 'تأییدنشده',
    };
  }
  const rounded = Math.min(5, Math.max(1, Math.round(rrExact))) as 1 | 2 | 3 | 4 | 5;
  const level = TABLE_8_14_RR_LEVELS.find((r) => r.rr === rounded)!.riskLevel;
  return {
    rrExact,
    rrOneDecimal,
    rrRounded: rounded,
    rrRoundingStatus: 'verified',
    riskLevel: level,
  };
}

// =============================================================================
// 4. HEAT STRESS HSE CHECKLIST (SECTION 8.2, TABLE 8-1 & PART A/B/C CHECKLISTS)
// =============================================================================

export type HeatFactorKey =
  | 'airTemperature'
  | 'radiantTemperature'
  | 'airVelocity'
  | 'humidity'
  | 'clothing'
  | 'metabolism';

export type HeatScoreValue = -3 | -2 | -1 | 0 | 1 | 2 | 3 | 4 | 5 | 6 | 'unknown';

export const TABLE_8_1_SCORE_COLUMNS = [-3, -2, -1, 0, 1, 2, 3, 4, 5, 6] as const;

export const HEAT_MEDICAL_DISCLAIMER =
  'توضیح بخش (ب): این فهرست وارسی جایگزین آزمایش‌های پزشکی نیست و صرفاً ابزار بررسی اولیه محسوب می‌شود. اگر در تکمیل آن دچار شک و تردید شدید از یک پزشک مشورت بگیرید.';

export const HEAT_HAZARD_SCREENING_ITEMS: ReadonlyArray<{
  key: string;
  factorLabel: string;
  guideQuestions: string;
}> = [
  {
    key: 'airTemperature',
    factorLabel: '۱- دمای هوا',
    guideQuestions: 'آیا هوا گرم یا داغ است؟',
  },
  {
    key: 'radiantTemperature',
    factorLabel: '۲- دمای تابشی',
    guideQuestions:
      'آیا در محیط منبع حرارتی از قبیل نور مستقیم خورشید، آتش، شعله، کوره، اجاق، دیواره کوره، خشک‌کن، سطوح و ماشین‌آلات داغ، واکنش‌های گرمازای شیمیایی، رآکتور هسته‌ای، فلزات در حال ذوب و... وجود دارد؟',
  },
  {
    key: 'humidity',
    factorLabel: '۳- رطوبت',
    guideQuestions:
      'آیا تجهیزات تولید بخار وجود دارند؟ آیا محیط کار تحت تأثیر شرایط آب و هوایی بیرون قرار دارد؟ آیا تجهیزات لازم برای پیشگیری از نشت بخار وجود دارد؟ آیا کارگران از رطوبت هوا شکایتی دارند؟',
  },
  {
    key: 'airVelocity',
    factorLabel: '۴- جریان هوا',
    guideQuestions: 'آیا هوای گرم یا داغ به سمت کارگران دمیده می‌شود؟',
  },
  {
    key: 'metabolism',
    factorLabel: '۵- میزان متابولیسم',
    guideQuestions: 'آیا میزان بار کار متوسط تا خیلی سنگین است؟',
  },
  {
    key: 'ppe',
    factorLabel: '۶- لوازم حفاظت فردی',
    guideQuestions:
      'آیا در برابر سموم مضر، مواد شیمیایی، آزبست، شعله، گرمای بیرونی و... از لوازم حفاظت فردی استفاده می‌شود؟ آیا از وسایل حفاظت تنفسی استفاده می‌شود؟',
  },
  {
    key: 'workerOpinion',
    factorLabel: '۷- نظر کارگران در رابطه با استرس گرمایی',
    guideQuestions:
      'آیا کارگر مورد نظر فکر می‌کند که استرس حرارتی به عنوان یک مشکل وجود دارد؟ آیا کارگر مورد نظر از گرما یا داغی هوا شکایتی دارد؟',
  },
];

export interface HeatChecklistOption {
  score: HeatScoreValue;
  label: string;
}

export interface HeatChecklistFactorSpec {
  key: HeatFactorKey;
  title: string;
  guidance: string;
  allowedNumericScores: ReadonlyArray<number>;
  options: ReadonlyArray<HeatChecklistOption>;
}

export const HEAT_FACTOR_SPECS: ReadonlyArray<HeatChecklistFactorSpec> = [
  {
    key: 'airTemperature',
    title: '۱- دمای هوا',
    guidance: 'دمای هوای محیط کار را در بازه توصیف ذهنی زیر مشخص کنید.',
    allowedNumericScores: [-1, 0, 1, 2, 3, 4],
    options: [
      { score: -1, label: 'سرد' },
      { score: 0, label: 'خنثی' },
      { score: 1, label: 'کمی گرم' },
      { score: 2, label: 'گرم' },
      { score: 3, label: 'داغ' },
      { score: 4, label: 'خیلی داغ' },
      { score: 'unknown', label: 'نمی‌دانم (عدم قطعیت ارزیابی)' },
    ],
  },
  {
    key: 'radiantTemperature',
    title: '۲- دمای تابشی',
    guidance:
      'منابع گرمای تابشی (نور مستقیم خورشید، آتش، کوره، اجاق، خشک‌کن، سطوح و ماشین‌آلات داغ، واکنش‌های گرمازا و...) را در محیط بررسی کنید.',
    allowedNumericScores: [-1, 0, 1, 2, 3, 5],
    options: [
      { score: -1, label: 'اجسام سردتر از هوای اطراف کارگر هستند.' },
      {
        score: 0,
        label: 'منبع حرارتی تابشی در محیط موجود نیست / وجود دارد اما کارگر در مجاورت آن کار نمی‌کند.',
      },
      { score: 1, label: 'سطح منبع حرارتی در صورت لمس گرم است؛ اما خطر سوختگی وجود ندارد.' },
      {
        score: 2,
        label:
          'سطح منبع حرارتی تابشی در صورت تماس داغ است؛ در صورت ایستادن در مجاورت آن کارگر احساس داغ بودن می‌کند.',
      },
      {
        score: 3,
        label:
          'سطح منبع بسیار داغ است و ممکن است باعث سوختگی پوست شود؛ کارگران نمی‌توانند بیش از ۱۰ دقیقه بدون تجهیزات حفاظت فردی در مجاورت آن کار کنند.',
      },
      {
        score: 5,
        label:
          'تماس باعث سوختگی می‌شود؛ کارگران نمی‌توانند بیش از ۵ دقیقه بدون تجهیزات حفاظت فردی کار کنند و بدون حفاظت مناسب در برابر گرمای تابشی مجاز به کار نیستند.',
      },
      { score: 'unknown', label: 'نمی‌دانم (عدم قطعیت ارزیابی)' },
    ],
  },
  {
    key: 'airVelocity',
    title: '۳- سرعت جریان هوا',
    guidance: 'تنها جریان هوایی را که به سمت کارگر است و سردتر یا گرم‌تر بودن آن را نسبت به محیط کار در نظر بگیرید.',
    allowedNumericScores: [-3, -2, -1, 0, 1, 2, 3, 4, 5],
    options: [
      {
        score: -3,
        label: 'هوای سرد با سرعت زیاد (مثلاً جلوی واحد تهویه مطبوع یا دمیدن هوای فشرده به درون لباس)',
      },
      { score: -2, label: 'هوای سرد با سرعت جریان متوسط یا هوای خنک با جریان سریع' },
      { score: -1, label: 'هوای سرد با سرعت جریان کم یا هوای خنک با جریان متوسط' },
      { score: 0, label: 'جریان هوای راکد در یک محیط خنثی' },
      { score: 1, label: 'هوای گرم و سرعت جریان کم هوا' },
      { score: 2, label: 'هوای راکد در یک محیط گرم' },
      { score: 3, label: 'هوای راکد در یک محیط داغ' },
      {
        score: 4,
        label: 'هوای گرم با سرعت جریان هوای متوسط یا هوای راکد در محیط خیلی داغ یا هوای داغ با سرعت جریان متوسط',
      },
      { score: 5, label: 'هوای داغ با سرعت جریان بالای هوا' },
      { score: 'unknown', label: 'نمی‌دانم (عدم قطعیت ارزیابی)' },
    ],
  },
  {
    key: 'humidity',
    title: '۴- رطوبت',
    guidance: 'رطوبت بالا یا لباس‌های مانع تبخیر عرق از تبخیر سطحی بدن جلوگیری کرده و استرس حرارتی را افزایش می‌دهند.',
    allowedNumericScores: [0, 2, 5, 6],
    options: [
      { score: 0, label: 'بدون رطوبت (هوای خشک)' },
      { score: 2, label: 'به نظر می‌رسد میزان رطوبت بین خیلی خشک و خیلی مرطوب متغیر است.' },
      {
        score: 5,
        label: 'هوا بسیار مرطوب است (مجاورت تجهیزات خشک‌کن، خشک‌شویی و فرایندهای شیمیایی مولد بخار)',
      },
      { score: 6, label: 'تجهیزات حفاظت فردی مورد استفاده مانع تبخیر سطحی می‌شوند.' },
      { score: 'unknown', label: 'نمی‌دانم (عدم قطعیت ارزیابی)' },
    ],
  },
  {
    key: 'clothing',
    title: '۵- پوشش (لباس)',
    guidance: 'لباس و لوازم حفاظت فردی کارگر روی توان دفع حرارت بدن تأثیر مستقیم دارند.',
    allowedNumericScores: [0, 1, 2, 3, 5, 6],
    options: [
      { score: 0, label: 'هیچ گونه لباس یا لوازم حفاظت فردی پوشیده نشده است.' },
      { score: 1, label: 'لباس کار سبک' },
      { score: 2, label: 'روپوش کتانی / ژاکت' },
      { score: 3, label: 'لباس کار زمستانی / روپوش دولایه / پوشش ضدآب' },
      { score: 5, label: 'لباس ضد تبخیر سبک' },
      { score: 6, label: 'لباس کاملاً بسته با کلاه و دستکش' },
      { score: 'unknown', label: 'نمی‌دانم (عدم قطعیت ارزیابی)' },
    ],
  },
  {
    key: 'metabolism',
    title: '۶- میزان متابولیسم',
    guidance: 'گرمای تولیدشده در حین فعالیت فیزیکی (حرکات، سرعت، تلاش، وزن بار و اندام‌های درگیر) را دسته‌بندی کنید.',
    allowedNumericScores: [0, 2, 3, 4, 6],
    options: [
      { score: 0, label: 'استراحت (در قالب برنامه استراحت یا بدون وظیفه در طول زمان کار)' },
      { score: 2, label: 'کار سبک (نشسته/ایستاده کنار ماشین، کار دستی سبک، راه رفتن معمولی، بار ۴/۵ ک‌گ < ۸/دقیقه)' },
      { score: 3, label: 'کار متوسط (سوهان‌کاری، نظافت معمولی، چکش بادی، راه رفتن ۳/۵ تا ۵/۵ ک‌م/ساعت)' },
      { score: 4, label: 'کار سنگین (اره کردن، بیل زدن خاک مرطوب، باز کردن شیرهای بزرگ، حمل متناوب بار سنگین)' },
      {
        score: 6,
        label: 'کار خیلی سنگین (فعالیت خیلی شدید با حداکثر سرعت، دویدن، بیل زدن سنگین، بالا رفتن سریع از پلکان؛ غیرقابل تحمل در دوره‌های طولانی)',
      },
      { score: 'unknown', label: 'نمی‌دانم (عدم قطعیت ارزیابی)' },
    ],
  },
];

export type HeatChecklistSelections = Record<HeatFactorKey, HeatScoreValue>;

export interface HeatStressResult {
  selections: HeatChecklistSelections;
  factorsAboveOne: HeatFactorKey[];
  factorsAboveFive: HeatFactorKey[];
  unknownFactors: HeatFactorKey[];
  interpretationLabel: 'تفسیر';
  interpretationFindings: string[];
  hasHeatStressWarning: boolean;
  requiresPhysiologicalAssessment: boolean;
  requiresSpecializedAssessment: boolean;
  medicalDisclaimer: string;
  wbgtOptionalNoteCelsius: number | null;
  alarpMapping: AlarpMappingResult;
  citations: PhysicalBookCitation[];
}

export function isAllowedHeatTable8_1Score(factor: HeatFactorKey, score: HeatScoreValue): boolean {
  if (score === 'unknown') return true;
  const spec = HEAT_FACTOR_SPECS.find((f) => f.key === factor);
  if (!spec) return false;
  return spec.allowedNumericScores.includes(score);
}

export function evaluateHeatStressChecklist(input: {
  selections: HeatChecklistSelections;
  wbgtOptionalNoteCelsius?: number | null;
}): HeatStressResult {
  const keys: HeatFactorKey[] = [
    'airTemperature',
    'radiantTemperature',
    'airVelocity',
    'humidity',
    'clothing',
    'metabolism',
  ];

  const factorsAboveOne: HeatFactorKey[] = [];
  const factorsAboveFive: HeatFactorKey[] = [];
  const unknownFactors: HeatFactorKey[] = [];

  for (const k of keys) {
    const val = input.selections[k];
    if (!isAllowedHeatTable8_1Score(k, val)) {
      throw new Error(`امتیاز انتخاب‌شده برای «${k}» در جدول ۸-۱ خانه تیره (غیرقابل انتخاب) است.`);
    }
    if (val === 'unknown') {
      unknownFactors.push(k);
    } else {
      if (val > 1) factorsAboveOne.push(k);
      if (val > 5) factorsAboveFive.push(k); // individual score 6 (> 5)
    }
  }

  const requiresPhysiological = factorsAboveFive.length > 0;
  const requiresSpecialized = unknownFactors.length > 0;
  const hasThreeOrMoreAboveOne = factorsAboveOne.length >= 3;
  const hasHeatStressWarning =
    requiresPhysiological || requiresSpecialized || hasThreeOrMoreAboveOne;

  const findings: string[] = [];
  if (requiresPhysiological) {
    findings.push(
      'حداقل یک عامل دارای امتیاز بیش از ۵ (امتیاز منفرد ۶) است: ممکن است شاخص‌های استرس حرارتی معتبر نباشند و در این شرایط ارزیابی فیزیولوژیکی با کمک افراد متخصص ضرورت دارد.'
    );
  }
  if (hasThreeOrMoreAboveOne) {
    findings.push(
      `${factorsAboveOne.length} مورد از نمرات از ۱ بیشتر هستند (۳ مورد یا بیشتر): ممکن است خطر استرس حرارتی وجود داشته باشد.`
    );
  }
  if (requiresSpecialized) {
    findings.push(
      `${unknownFactors.length} عامل در وضعیت «نمی‌دانم» علامت خورده است: نشان‌دهنده عدم قطعیت ارزیابی و لزوم به کارگیری روش‌های اختصاصی‌تر برای ارزیابی است.`
    );
  }
  if (!hasHeatStressWarning) {
    findings.push('در این بررسی اولیه خطر نشان داده نشد؛ جایگزین معاینه‌ی پزشکی نیست.');
  }

  // Per user specification: NEVER return 'قابل تحمل' for Heat Stress
  const alarpStatus: AlarpStatus = hasHeatStressWarning ? 'محدوده ALARP' : 'پذیرفتنی';
  const alarpExplanation = hasHeatStressWarning
    ? 'به دلیل وجود ۳ عامل یا بیشتر با نمره > ۱، نمره منفرد ۶ (> ۵) یا وضعیت «نمی‌دانم» ← محدوده ALARP (هرگز «قابل تحمل» استفاده نمی‌شود).'
    : 'کمتر از ۳ نمره > ۱، بدون نمره > ۵ و بدون «نمی‌دانم» ← پذیرفتنی (با قید الزامات معاینه پزشکی بخش ب).';

  const wbgtNote =
    input.wbgtOptionalNoteCelsius !== null &&
    input.wbgtOptionalNoteCelsius !== undefined &&
    Number.isFinite(input.wbgtOptionalNoteCelsius)
      ? input.wbgtOptionalNoteCelsius
      : null;

  return {
    selections: { ...input.selections },
    factorsAboveOne,
    factorsAboveFive,
    unknownFactors,
    interpretationLabel: 'تفسیر',
    interpretationFindings: findings,
    hasHeatStressWarning,
    requiresPhysiologicalAssessment: requiresPhysiological,
    requiresSpecializedAssessment: requiresSpecialized,
    medicalDisclaimer: HEAT_MEDICAL_DISCLAIMER,
    wbgtOptionalNoteCelsius: wbgtNote,
    alarpMapping: {
      alarpStatus,
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: alarpExplanation,
    },
    citations: [
      {
        chapter: 8,
        section: '8.2',
        refLabel: 'چک‌لیست ارزیابی ریسک استرس حرارتی HSE (بخش‌های الف، ب، ج و جدول ۸-۱)',
        bookPage: 178,
        pageKind: 'section_start',
      },
    ],
  };
}

// =============================================================================
// 5. VIBRATION HAV & WBV (OUTSIDE BOOK: chapterNumber = 0, outsideBook = true)
// =============================================================================

export type VibrationFactorType = 'HAV' | 'WBV';

export interface VibrationEvaluationResult {
  factorType: VibrationFactorType;
  measuredA8Ms2: number | null;
  evaluationReady: boolean;
  referenceEntry: ReferenceValueEntry | null;
  statusLabel: string;
  riskLevel: string;
  actionPriority: string;
  alarpMapping: AlarpMappingResult;
  citations: PhysicalBookCitation[];
}

export function evaluateVibrationExposure(input: {
  factorType: VibrationFactorType;
  measuredA8Ms2: number | null;
  referenceEntry: ReferenceValueEntry | null | undefined;
}): VibrationEvaluationResult {
  const ref = input.referenceEntry ?? null;
  const citation: PhysicalBookCitation = {
    chapter: 0,
    outsideBook: true,
    section: 'خارج از کتاب',
    refLabel:
      ref && ref.status === 'admin_verified' && ref.source
        ? `خارج از کتاب — مرجع ثبت‌شده در پایگاه داده: ${ref.source}`
        : 'خارج از کتاب — مقدار مرجع تأییدشده توسط مدیر در پایگاه داده موجود نیست',
    bookPage: null,
  };

  if (
    !ref ||
    ref.status !== 'admin_verified' ||
    ref.actionLimit === null ||
    ref.oel === null ||
    !Number.isFinite(ref.actionLimit) ||
    !Number.isFinite(ref.oel)
  ) {
    return {
      factorType: input.factorType,
      measuredA8Ms2: input.measuredA8Ms2,
      evaluationReady: false,
      referenceEntry: ref,
      statusLabel: 'تأییدنشده (نیازمند مقدار مرجع از مدیر)',
      riskLevel: 'تأییدنشده — مقادیر AL و OEL در پایگاه داده توسط مدیر ثبت و تأیید نشده است',
      actionPriority: 'ثبت حدود مرجع معتبر توسط مدیر سامانه در جدول مقادیر مرجع',
      alarpMapping: {
        alarpStatus: null,
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation: 'تا زمانی که AL و OEL توسط مدیر سامانه در پایگاه داده ثبت و تأیید نشود، ارزیابی عددی انجام نمی‌شود.',
      },
      citations: [citation],
    };
  }

  const val = input.measuredA8Ms2;
  if (val === null || !Number.isFinite(val) || val < 0) {
    return {
      factorType: input.factorType,
      measuredA8Ms2: null,
      evaluationReady: false,
      referenceEntry: ref,
      statusLabel: 'در انتظار مقدار اندازه‌گیری A(8)',
      riskLevel: 'مقدار شتاب معادل ۸ ساعته A(8) وارد نشده است',
      actionPriority: 'ثبت نتیجه ارتعاش‌سنجی A(8)',
      alarpMapping: {
        alarpStatus: null,
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation: 'مقدار اندازه‌گیری‌شده نامعتبر یا واردنشده است.',
      },
      citations: [citation],
    };
  }

  if (val < ref.actionLimit) {
    return {
      factorType: input.factorType,
      measuredA8Ms2: val,
      evaluationReady: true,
      referenceEntry: ref,
      statusLabel: 'کمتر از حد اقدام (< AL)',
      riskLevel: 'پایین (کمتر از حد اقدام AL)',
      actionPriority: 'تداوم پایش دوره‌ای و نگهداری پیشگیرانه ابزار/تجهیز',
      alarpMapping: {
        alarpStatus: 'پذیرفتنی',
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation: `مقدار A(8) = ${val} ${ref.unit} کمتر از حد اقدام (${ref.actionLimit} ${ref.unit}) ← پذیرفتنی.`,
      },
      citations: [citation],
    };
  }

  if (val <= ref.oel) {
    return {
      factorType: input.factorType,
      measuredA8Ms2: val,
      evaluationReady: true,
      referenceEntry: ref,
      statusLabel: 'بین حد اقدام و حد مجاز (AL ≤ A(8) ≤ OEL)',
      riskLevel: 'متوسط (در محدوده بین AL و OEL)',
      actionPriority: 'اجرای برنامه کنترل ارتعاش، نگهداری تجهیزات و پایش پزشکی دوره‌ای',
      alarpMapping: {
        alarpStatus: 'محدوده ALARP',
        isAppInternalMapping: true,
        mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
        explanation: `مقدار A(8) = ${val} ${ref.unit} بین AL (${ref.actionLimit}) و OEL (${ref.oel}) ← محدوده ALARP.`,
      },
      citations: [citation],
    };
  }

  return {
    factorType: input.factorType,
    measuredA8Ms2: val,
    evaluationReady: true,
    referenceEntry: ref,
    statusLabel: 'فراتر از حد مجاز شغلی (> OEL)',
    riskLevel: 'بالا (فراتر از حد مجاز OEL)',
    actionPriority: 'مداخله فوری مهندسی و کاهش زمان مواجهه جهت افت به زیر OEL',
    alarpMapping: {
      alarpStatus: 'غیرقابل تحمل',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: `مقدار A(8) = ${val} ${ref.unit} فراتر از OEL (${ref.oel} ${ref.unit}) ← غیرقابل تحمل.`,
    },
    citations: [citation],
  };
}
