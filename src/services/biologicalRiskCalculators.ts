import type { AlarpStatus } from '../types';
import type { ModuleCitationItem } from '../components/module';

export type BioRiskTabId = 'exposure' | 'scenario' | 'csa_banding';

export type BioScore1To4 = 1 | 2 | 3 | 4;
export type BioScore1To5 = 1 | 2 | 3 | 4 | 5;
export type BioWheelLevel0To4 = 0 | 1 | 2 | 3 | 4;

export type BioCohraLevel = 'ناچیز' | 'پایین' | 'متوسط' | 'بالا' | 'خیلی بالا';

export type ScenarioMatrixRiskLevel = 'ناچیز' | 'پایین' | 'متوسط' | 'بالا' | 'بسیار بالا';

// ============================================================================
// BOOK CITATIONS (STRICTLY FROM data/book/book_structured_v2.json)
// ============================================================================

export const CH7_INTRO_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۱ (مقدمه فصل هفتم)',
  refLabel: 'ارزیابی ریسک عوامل زیان‌آور زیستی محیط کار',
  bookPage: 149,
  pageKind: 'exact',
};

export const SEC_7_2_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۲',
  refLabel: 'روش ارزیابی ریسک عوامل زیان‌آور زیستی بر اساس رویکرد مواجهه‌محور (NIOSH 0800)',
  bookPage: 151,
  pageKind: 'exact',
};

export const SEC_7_2_2_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۲-۲',
  refLabel: 'تعیین درجه خطر عوامل زیستی (HR)',
  bookPage: 153,
  pageKind: 'exact',
};

export const TABLE_7_1_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۲-۲ · جدول ۷-۱',
  refLabel: 'درجه‌بندی ریسک مواجهه با عوامل زیستی (سطوح ۱ تا ۴)',
  bookPage: 153,
  pageKind: 'section_start',
};

export const TABLE_7_2_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۲-۲ · جدول ۷-۲',
  refLabel: 'درجه ریسک عوامل بیماری‌زا و بیماری‌های عفونی قابل انتقال از راه هوا',
  bookPage: 153,
  pageKind: 'section_start',
};

export const SEC_7_2_3_4_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش‌های ۷-۲-۳ و ۷-۲-۴',
  refLabel: 'تعیین درجه مواجهه (رابطه ۷-۱) و برآورد رتبه ریسک زیستی (رابطه ۷-۲) و مثال لژیونلا',
  bookPage: 155,
  pageKind: 'exact',
};

export const SEC_7_3_1_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۳-۱',
  refLabel: 'مراحل ارزیابی ریسک عوامل زیستی مبتنی بر رویکرد سناریومحور',
  bookPage: 157,
  pageKind: 'exact',
};

export const TABLE_7_3_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۳-۱ · جدول ۷-۳',
  refLabel: 'احتمال مواجهه با عوامل زیستی (۱ تا ۵)',
  bookPage: 157,
  pageKind: 'section_start',
};

export const TABLE_7_4_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۳-۱ · جدول ۷-۴',
  refLabel: 'شدت پیامد مواجهه با عامل زیستی (۱ تا ۵)',
  bookPage: 157,
  pageKind: 'section_start',
};

export const TABLE_7_5_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۳-۱ · جدول ۷-۵',
  refLabel: 'مثال ارزیابی ریسک عوامل زیستی با رویکرد سناریومحور (همگن‌سازی دستی ویروس در آزمایشگاه)',
  bookPage: 157,
  pageKind: 'section_start',
};

export const SEC_7_3_2_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۳-۲',
  refLabel: 'ارزیابی ریسک عوامل زیستی مبتنی بر رویکرد دسته‌بندی کنترلی (مکان‌های عمومی، CSA)',
  bookPage: 162,
  pageKind: 'exact',
};

export const TABLE_CSA_2_3_7_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۳-۲ · جدول بدون عنوان',
  refLabel: 'جدول سطوح ۱ تا ۴ گروه ریسک (R)، نرخ تولید بیوآئروسل (G) و سطح اقدامات کنترلی (C)',
  bookPage: 162,
  pageKind: 'section_start',
};

export const SEC_7_4_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۴',
  refLabel: 'ارزیابی ریسک کووید-۱۹ در محیط کاری و ماتریس ریسک بدون عنوان (مرجع شکل ۷-۴)',
  bookPage: 164,
  pageKind: 'exact',
};

export const TABLE_7_6_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۴ · جدول ۷-۶',
  refLabel: 'سطوح تصمیم‌گیری بر اساس ماتریس ریسک برای ارزیابی سطح ریسک مواجهه با کووید-۱۹',
  bookPage: 164,
  pageKind: 'section_start',
};

export const TABLE_7_7_CITATION: ModuleCitationItem = {
  chapter: 7,
  section: 'بخش ۷-۴-۱ · جدول ۷-۷',
  refLabel: 'مثال ارزیابی ریسک کووید-۱۹ در یک تصفیه‌خانه آب',
  bookPage: 165,
  pageKind: 'exact',
};

export const TABLE_14_19_CITATION: ModuleCitationItem = {
  chapter: 14,
  section: 'بخش ۱۴-۴-۴ · جدول ۱۴-۱۹',
  refLabel: 'راهنمای تعیین سطح ریسک عوامل زیان‌آور زیستی محیط کار در روش COHRA',
  bookPage: 348,
  pageKind: 'exact',
};

export const INTERNAL_ALARP_CITATION: ModuleCitationItem = {
  chapter: 0,
  outsideBook: true,
  section: 'نگاشت داخلی سامانه',
  refLabel: 'نگاشت داخلی سطوح COHRA به وضعیت ALARP (خارج از کتاب)',
};

// ============================================================================
// EXPLICIT UNVERIFIED / INFERRED LABELS
// ============================================================================

export const BR_ROUNDING_UNVERIFIED_LABEL =
  'تأییدنشده؛ گردکردن رو به بالا از مثال حل‌شده کتاب (۲.۴۵ ≈ ۳، ص ۱۵۵) استنباط شد';

export const BR_CLAMP_UNVERIFIED_LABEL =
  'تأییدنشده؛ محدودسازی مقدار محاسبه‌شده به بازه ۱ تا ۵ کتاب';

export const RL_OUTSIDE_BOOK_LABEL =
  'تأییدنشده/خارج از کتاب؛ کتاب صرفاً به OEL-BA 9503 مرکز سلامت کار ارجاع داده و جدول عددی RL را ارائه نکرده است';

export const SCENARIO_LEXICAL_COHRA_LABEL =
  'تأییدنشده؛ تطبیق واژگانی سطح ماتریس سناریومحور (ص ۱۶۴) با جدول ۱۴-۱۹ (ص ۳۴۸)';

export const CSA_WHEEL_UNVERIFIED_LABEL =
  'تأییدنشده؛ جدول تبدیل ترکیبی (R, G, C) از شکل چرخی ۷-۳ (الف) در منبع ساخت‌یافته کتاب موجود نیست';

export const CSA_LEVEL_ZERO_COHRA_UNVERIFIED_LABEL =
  'تأییدنشده؛ سطح ۰ در متن بخش ۷-۳-۲ (ص ۱۶۲) ذکر شده اما در ستون دسته‌بندی کنترلی جدول ۱۴-۱۹ (ص ۳۴۸) علامت «—» دارد';

export const INTERNAL_ALARP_BADGE_LABEL = 'نگاشت داخلی (خارج از کتاب)';

// ============================================================================
// VERBATIM BOOK TABLES — CHAPTER 7 & TABLE 14-19
// ============================================================================

export interface Table71RiskGroup {
  grade: BioScore1To4;
  description: string;
}

export const TABLE_7_1_RISK_GROUPS: ReadonlyArray<Table71RiskGroup> = [
  {
    grade: 1,
    description: 'میکروارگانیسم‌هایی که بعید است باعث بیماری در انسان یا حیوان شوند.',
  },
  {
    grade: 2,
    description:
      'میکروارگانیسم‌هایی که می‌توانند در انسان یا حیوان بیماری ایجاد کنند اما نوع بیماری جدی نیست و درمان مؤثری برای آن‌ها وجود دارد (مانند ویروس هپاتیت B و C، باکتری سالمونلا و E. coli).',
  },
  {
    grade: 3,
    description:
      'میکروارگانیسم‌هایی که معمولاً در انسان یا حیوان بیماری جدی ایجاد می‌کنند اما به صورت مستقیم از فردی به فرد دیگر انتقال نمی‌یابند یا کنترل و درمان برای آن‌ها وجود دارد (مانند عامل بیماری سل و ویروس HIV).',
  },
  {
    grade: 4,
    description:
      'میکروارگانیسم‌هایی که معمولاً در انسان یا حیوان بیماری جدی ایجاد می‌کنند و به آسانی به صورت مستقیم یا غیرمستقیم از فردی به فرد دیگر انتقال می‌یابند و درمان مؤثری ندارند (مانند ویروس ابولا).',
  },
];

export interface Table72AgentEntry {
  key: string;
  name: string;
  transmissionRoute: string;
  hazardRating: BioScore1To4;
}

/**
 * Verbatim 29 airborne infectious agents/diseases from Table 7-2 (p. 153-154).
 * Trailing empty placeholder cell (`— | — | —`) in the book layout is excluded.
 */
export const TABLE_7_2_AGENTS: ReadonlyArray<Table72AgentEntry> = [
  {
    key: 'anthrax',
    name: 'سیاه‌زخم (باسیلوس آنتراسیس)',
    transmissionRoute: 'استنشاق اسپورها',
    hazardRating: 3,
  },
  {
    key: 'arenavirus',
    name: 'آرنا ویروس',
    transmissionRoute: 'استنشاق ذرات کوچک هوابرد',
    hazardRating: 4,
  },
  {
    key: 'aspergillus_fumigatus',
    name: 'آسپرژیلوس فومیگاتوس',
    transmissionRoute: 'استنشاق اسپورهای هوابرد',
    hazardRating: 2,
  },
  {
    key: 'blastomyces_dermatitidis',
    name: 'بلاستومایسیس درماتیتیدیس',
    transmissionRoute: 'استنشاق گردوغبار حاوی اسپور',
    hazardRating: 2,
  },
  {
    key: 'varicella',
    name: 'آبله‌مرغان',
    transmissionRoute: 'آئروسل‌های مایع یا ترشحات تنفسی',
    hazardRating: 2,
  },
  {
    key: 'coccidioidomycosis',
    name: 'کوکسیدیوئیدومایکوزیس',
    transmissionRoute: 'استنشاق ذرات تنفسی',
    hazardRating: 3,
  },
  {
    key: 'brucellosis',
    name: 'تب مالت',
    transmissionRoute: 'استنشاق باکتری‌های هوابرد',
    hazardRating: 3,
  },
  {
    key: 'adenovirus',
    name: 'آدنوویروس',
    transmissionRoute: 'آئروسل‌های مایع دستگاه تنفسی',
    hazardRating: 2,
  },
  {
    key: 'enterovirus',
    name: 'انتروویروس',
    transmissionRoute: 'انتشار به وسیله آئروسل‌های مایع',
    hazardRating: 2,
  },
  {
    key: 'cryptococcosis',
    name: 'کریپتوکوکوزیس',
    transmissionRoute: 'استنشاق',
    hazardRating: 2,
  },
  {
    key: 'human_parvovirus',
    name: 'پاروویروس‌های انسانی',
    transmissionRoute: 'تماس با ترشحات عفونی دستگاه تنفس',
    hazardRating: 2,
  },
  {
    key: 'rotavirus',
    name: 'روتاویروس',
    transmissionRoute: 'احتمالاً انتشار به وسیله تنفس',
    hazardRating: 2,
  },
  {
    key: 'norwalk_virus',
    name: 'ویروس نورواک (Norwalk)',
    transmissionRoute: 'انتقال از راه تنفس',
    hazardRating: 3,
  },
  {
    key: 'hantavirus',
    name: 'هانتا ویروس',
    transmissionRoute: 'احتمالاً تماس با ترشحات جوندگان',
    hazardRating: 3,
  },
  {
    key: 'histoplasmosis',
    name: 'هیستوپلاسموز',
    transmissionRoute: 'استنشاق کونیدیای هوابرد',
    hazardRating: 3,
  },
  {
    key: 'influenza',
    name: 'آنفلوانزا',
    transmissionRoute: 'انتقال از راه هوا',
    hazardRating: 2,
  },
  {
    key: 'lassa_virus',
    name: 'لاسا ویروس',
    transmissionRoute: 'تماس با ترشحات جوندگان',
    hazardRating: 4,
  },
  {
    key: 'legionella',
    name: 'لژیونلا',
    transmissionRoute: 'سامانه تهویه',
    hazardRating: 2,
  },
  {
    key: 'lcmv',
    name: 'کوریومننژیت لنفوسیتی',
    transmissionRoute: 'مواجهه تنفسی یا دهانی با مواد/غبار آلوده',
    hazardRating: 2,
  },
  {
    key: 'measles',
    name: 'سرخک',
    transmissionRoute: 'انتقال هوابرد آئروسل‌های مایع',
    hazardRating: 2,
  },
  {
    key: 'melioidosis',
    name: 'ملیوئیدوزیس',
    transmissionRoute: 'استنشاق گردوغبار',
    hazardRating: 3,
  },
  {
    key: 'meningitis',
    name: 'مننژیت',
    transmissionRoute: 'آئروسل‌های مایع تنفسی (حلق و بینی)',
    hazardRating: 2,
  },
  {
    key: 'pneumonia',
    name: 'پنومونی',
    transmissionRoute: 'انتقال به وسیله آئروسل‌های مایع',
    hazardRating: 2,
  },
  {
    key: 'psittacosis',
    name: 'پسیتاکوزیس',
    transmissionRoute: 'استنشاق غبار حاوی پر و بال پرندگان',
    hazardRating: 2,
  },
  {
    key: 'q_fever',
    name: 'تب کیو (Q Fever)',
    transmissionRoute: 'گردوغبار بیماری‌زا در هوا',
    hazardRating: 3,
  },
  {
    key: 'common_cold',
    name: 'سرماخوردگی (رینیت)',
    transmissionRoute: 'استنشاق آئروسل‌های مایع',
    hazardRating: 2,
  },
  {
    key: 'smallpox',
    name: 'آبله',
    transmissionRoute: 'استنشاق آئروسل‌های مایع',
    hazardRating: 4,
  },
  {
    key: 'tuberculosis',
    name: 'سل',
    transmissionRoute: 'استنشاق آئروسل‌های مایع',
    hazardRating: 3,
  },
  {
    key: 'covid_19',
    name: 'کووید-۱۹',
    transmissionRoute: 'آئروسل‌های مایع تنفسی (حلق و بینی)',
    hazardRating: 3,
  },
];

export interface Table73LikelihoodLevel {
  level: BioScore1To5;
  bookLabel: string;
  matrixRowLabel: 'نادر' | 'غیرمحتمل' | 'محتمل' | 'احتمال زیاد' | 'قطعی';
  definition: string;
}

export const TABLE_7_3_LIKELIHOOD: ReadonlyArray<Table73LikelihoodLevel> = [
  {
    level: 1,
    bookLabel: '۱ (خیلی پایین - ناچیز)',
    matrixRowLabel: 'نادر',
    definition: 'در شرایط نادر مواجهه اتفاق می‌افتد.',
  },
  {
    level: 2,
    bookLabel: '۲ (پایین - غیرمحتمل)',
    matrixRowLabel: 'غیرمحتمل',
    definition: 'غیرمحتمل است در آینده نزدیک رخ دهد.',
  },
  {
    level: 3,
    bookLabel: '۳ (متوسط - محتمل)',
    matrixRowLabel: 'محتمل',
    definition: 'احتمال مواجهه در آینده نزدیک یا احتمال مواجهه موردی وجود دارد.',
  },
  {
    level: 4,
    bookLabel: '۴ (زیاد - احتمال زیاد)',
    matrixRowLabel: 'احتمال زیاد',
    definition: 'احتمالاً مواجهه در آینده نزدیک رخ می‌دهد یا مواجهه به صورت مکرر وجود دارد.',
  },
  {
    level: 5,
    bookLabel: '۵ (خیلی زیاد - قطعی)',
    matrixRowLabel: 'قطعی',
    definition: 'مواجهه در آینده نزدیک قطعی است یا مواجهه به صورت مداوم وجود دارد.',
  },
];

export interface Table74SeverityLevel {
  level: BioScore1To5;
  bookLabel: string;
  matrixColLabel: 'ناچیز' | 'کوچک' | 'متوسط' | 'شدید' | 'بسیار شدید';
  definition: string;
}

export const TABLE_7_4_SEVERITY: ReadonlyArray<Table74SeverityLevel> = [
  {
    level: 1,
    bookLabel: '۱ (خیلی پایین - ناچیز)',
    matrixColLabel: 'ناچیز',
    definition: 'به درمان نیازی ندارد.',
  },
  {
    level: 2,
    bookLabel: '۲ (پایین - کوچک)',
    matrixColLabel: 'کوچک',
    definition: 'به کمک‌های اولیه معمول و رایج نیاز دارد.',
  },
  {
    level: 3,
    bookLabel: '۳ (متوسط - متوسط)',
    matrixColLabel: 'متوسط',
    definition: 'نیازمند اقدامات پزشکی است یا به مرخصی و از دست رفتن زمان کاری منجر می‌شود.',
  },
  {
    level: 4,
    bookLabel: '۴ (زیاد - شدید)',
    matrixColLabel: 'شدید',
    definition: 'جراحت شدید و نیازمند اقدامات جدی پزشکی یا بستری شدن است.',
  },
  {
    level: 5,
    bookLabel: '۵ (خیلی زیاد - بسیار شدید)',
    matrixColLabel: 'بسیار شدید',
    definition: 'مرگ، معلولیت دائمی یا چندین جراحت یا صدمه جدی.',
  },
];

/**
 * Untitled matrix in Section 7-4 (book page 164):
 * Header: `احتمال مواجهه \ شدت پیامد`
 * Rows: Likelihood 1..5 (`نادر` .. `قطعی`)
 * Cols: Severity 1..5 (`ناچیز` .. `بسیار شدید`)
 */
export const SCENARIO_RISK_MATRIX: Record<
  BioScore1To5,
  Record<BioScore1To5, ScenarioMatrixRiskLevel>
> = {
  5: { 1: 'متوسط', 2: 'بالا', 3: 'بالا', 4: 'بسیار بالا', 5: 'بسیار بالا' },
  4: { 1: 'پایین', 2: 'متوسط', 3: 'بالا', 4: 'بسیار بالا', 5: 'بسیار بالا' },
  3: { 1: 'پایین', 2: 'پایین', 3: 'متوسط', 4: 'بالا', 5: 'بالا' },
  2: { 1: 'ناچیز', 2: 'ناچیز', 3: 'پایین', 4: 'متوسط', 5: 'بالا' },
  1: { 1: 'ناچیز', 2: 'ناچیز', 3: 'پایین', 4: 'پایین', 5: 'متوسط' },
};

export interface Table76DecisionEntry {
  riskLevel: ScenarioMatrixRiskLevel;
  riskDescription: string;
  requiredActions: string;
}

export const TABLE_7_6_DECISIONS: Record<ScenarioMatrixRiskLevel, Table76DecisionEntry> = {
  ناچیز: {
    riskLevel: 'ناچیز',
    riskDescription: 'اگر خطر بالفعل شود پیامد ناچیز و قابل چشم‌پوشی خواهد بود.',
    requiredActions: 'ریسک قابل قبول است و به اقدامات اضافه نیازی نیست.',
  },
  پایین: {
    riskLevel: 'پایین',
    riskDescription: 'اگر خطر بالفعل شود، شدت پیامد آن کم بوده و قابل کنترل است.',
    requiredActions:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند. ریسک قابل قبول است.',
  },
  متوسط: {
    riskLevel: 'متوسط',
    riskDescription: 'اگر خطر بالفعل شود، احتمالاً نیاز به کمک‌های اولیه خواهد بود.',
    requiredActions: 'پیشنهاد می‌گردد که تمهیدات و اقدامات کنترلی تکمیلی در نظر گرفته شود.',
  },
  بالا: {
    riskLevel: 'بالا',
    riskDescription: 'اگر خطر بالفعل شود، احتمالاً به مراقبت‌های پزشکی و بیمارستانی نیاز خواهد بود.',
    requiredActions:
      'قبل از انجام فعالیت اقدامات کنترلی باید کاملاً بررسی شود و تمهیدات و اقدامات کنترلی مناسب جایگزین گردد.',
  },
  'بسیار بالا': {
    riskLevel: 'بسیار بالا',
    riskDescription: 'اگر خطر بالفعل شود به مرگ یا جراحات بسیار جدی یا معلولیت منجر خواهد شد.',
    requiredActions: 'فعالیت بلافاصله تعطیل شود و اقدامات و تمهیدات کنترلی مناسب اجرا شود.',
  },
};

export interface CsaTable237Level {
  level: BioScore1To4;
  riskGroupR: string;
  bioaerosolRateG: string;
  controlLevelC: string;
}

/**
 * Verbatim untitled table in Section 7-3-2 (book page 162).
 * Only defines individual factor levels 1..4; does NOT define multi-factor wheel lookup.
 */
export const TABLE_CSA_2_3_7: ReadonlyArray<CsaTable237Level> = [
  {
    level: 1,
    riskGroupR: 'بدون بیماری یا اثر نامطلوب بهداشتی',
    bioaerosolRateG: 'انتشار کم بیوآئروسل / مکش هوا با فیلتر هپا (HEPA)',
    controlLevelC: 'تهویه ضعیف؛ ۱ بار یا کمتر تعویض هوا در ساعت (ACH ≤ 1)',
  },
  {
    level: 2,
    riskGroupR: 'اندکی جدی / خطرناک؛ پیشگیری و درمان موجود است.',
    bioaerosolRateG: 'انتشار متوسط بیوآئروسل / خیس کردن سطوح سپس جارو کردن',
    controlLevelC: '۱ تا ۴ بار تعویض هوا در ساعت، بدون وزش باد',
  },
  {
    level: 3,
    riskGroupR: 'جدی / کشنده؛ پیشگیری و درمان ممکن است.',
    bioaerosolRateG: 'انتشار بالای بیوآئروسل / مرطوب کردن سطوح سپس جارو کردن',
    controlLevelC: '۴ تا ۶ بار تعویض هوا در ساعت، وزش باد ملایم',
  },
  {
    level: 4,
    riskGroupR: 'جدی / کشنده؛ پیشگیری و درمان موجود نیست.',
    bioaerosolRateG: 'انتشار بسیار بالای بیوآئروسل / جارو کردن خشک سطوح',
    controlLevelC: 'بیش از ۶ بار تعویض هوا در ساعت، وزش باد ملایم',
  },
];

export interface Table1419BioRow {
  cohraLevel: BioCohraLevel;
  exposureScore: BioScore1To5;
  scenarioLabel: 'خیلی پایین' | 'پایین' | 'متوسط' | 'بالا' | 'خیلی بالا';
  controlBandingLevel: BioScore1To4 | null;
}

/**
 * Verbatim Table 14-19 (book page 348): Biological risk mapping for COHRA.
 */
export const TABLE_14_19_BIOLOGICAL: ReadonlyArray<Table1419BioRow> = [
  {
    cohraLevel: 'ناچیز',
    exposureScore: 1,
    scenarioLabel: 'خیلی پایین',
    controlBandingLevel: null, // '—' in Table 14-19
  },
  {
    cohraLevel: 'پایین',
    exposureScore: 2,
    scenarioLabel: 'پایین',
    controlBandingLevel: 1,
  },
  {
    cohraLevel: 'متوسط',
    exposureScore: 3,
    scenarioLabel: 'متوسط',
    controlBandingLevel: 2,
  },
  {
    cohraLevel: 'بالا',
    exposureScore: 4,
    scenarioLabel: 'بالا',
    controlBandingLevel: 3,
  },
  {
    cohraLevel: 'خیلی بالا',
    exposureScore: 5,
    scenarioLabel: 'خیلی بالا',
    controlBandingLevel: 4,
  },
];

// ============================================================================
// BOOK WORKED EXAMPLES (USED IN TESTS, NEVER DEFAULT UI STATE)
// ============================================================================

export const TABLE_7_5_LAB_EXAMPLE = {
  activity: 'همگن‌سازی دستی سلول‌های آلوده به ویروس با هموژنایزر شیشه‌ای.',
  hazard: 'شکستن هموژنایزر به دلیل اعمال نیروی زیاد، بریدگی پوست کارگر و آلودگی به ویروس',
  bookRiskLevel: 'متوسط تا زیاد' as const,
  controlRequired: 'بله' as const,
};

export interface Table77WaterPlantRow {
  area: string;
  task: string;
  likelihoodLevel: BioScore1To5;
  severityLevel: BioScore1To5;
  expectedMatrixRisk: ScenarioMatrixRiskLevel;
  expectedActionText: string;
}

export const TABLE_7_7_WATER_PLANT_CASES: ReadonlyArray<Table77WaterPlantRow> = [
  {
    area: 'اداری',
    task: 'کارهای دفتری',
    likelihoodLevel: 1, // ناچیز
    severityLevel: 3, // متوسط
    expectedMatrixRisk: 'پایین',
    expectedActionText:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند؛ ریسک قابل قبول است.',
  },
  {
    area: 'پیش‌تصفیه',
    task: 'عملیاتی',
    likelihoodLevel: 2, // غیرمحتمل
    severityLevel: 3,
    expectedMatrixRisk: 'پایین',
    expectedActionText:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند؛ ریسک قابل قبول است.',
  },
  {
    area: 'اولین ایستگاه',
    task: 'عملیاتی',
    likelihoodLevel: 2,
    severityLevel: 3,
    expectedMatrixRisk: 'پایین',
    expectedActionText:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند؛ ریسک قابل قبول است.',
  },
  {
    area: 'دومین ایستگاه',
    task: 'عملیاتی',
    likelihoodLevel: 2,
    severityLevel: 3,
    expectedMatrixRisk: 'پایین',
    expectedActionText:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند؛ ریسک قابل قبول است.',
  },
  {
    area: 'فیلتراسیون',
    task: 'عملیاتی',
    likelihoodLevel: 2,
    severityLevel: 3,
    expectedMatrixRisk: 'پایین',
    expectedActionText:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند؛ ریسک قابل قبول است.',
  },
  {
    area: 'لجن‌گیری',
    task: 'عملیاتی',
    likelihoodLevel: 2,
    severityLevel: 3,
    expectedMatrixRisk: 'پایین',
    expectedActionText:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند؛ ریسک قابل قبول است.',
  },
  {
    area: 'تصفیه زیستی',
    task: 'عملیاتی',
    likelihoodLevel: 2,
    severityLevel: 3,
    expectedMatrixRisk: 'پایین',
    expectedActionText:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند؛ ریسک قابل قبول است.',
  },
  {
    area: 'فرایند نهایی',
    task: 'عملیاتی',
    likelihoodLevel: 2,
    severityLevel: 3,
    expectedMatrixRisk: 'پایین',
    expectedActionText:
      'اقدامات کنترلی موجود اگر به درستی رعایت شود و نظارت کافی وجود داشته باشد کفایت می‌کند؛ ریسک قابل قبول است.',
  },
  {
    area: 'آزمایشگاه',
    task: 'نمونه‌گیری و آنالیز نمونه',
    likelihoodLevel: 3, // محتمل
    severityLevel: 3, // متوسط
    expectedMatrixRisk: 'متوسط',
    expectedActionText: 'پیشنهاد می‌گردد تمهیدات و اقدامات کنترلی تکمیلی در نظر گرفته شود.',
  },
  {
    area: 'ایستگاه بارگیری و سایر مناطق حضور کارگران (اتاق استراحت و مشابه)',
    task: 'عملیاتی / استراحت',
    likelihoodLevel: 3, // محتمل
    severityLevel: 3, // متوسط
    expectedMatrixRisk: 'متوسط',
    expectedActionText: 'پیشنهاد می‌گردد تمهیدات و اقدامات کنترلی تکمیلی در نظر گرفته شود.',
  },
];

// ============================================================================
// INTERNAL ALARP MAPPING (EXPLICITLY OUTSIDE BOOK)
// ============================================================================

export function mapBioCohraToInternalAlarp(cohraLevel: BioCohraLevel | null): AlarpStatus | null {
  if (!cohraLevel) return null;
  if (cohraLevel === 'ناچیز' || cohraLevel === 'پایین') return 'پذیرفتنی';
  if (cohraLevel === 'متوسط') return 'محدوده ALARP';
  return 'غیرقابل تحمل';
}

// ============================================================================
// TAB 1: EXPOSURE-BASED APPROACH (SEC 7.2, FORMULAS 7-1 & 7-2, PP. 151-155)
// ============================================================================

export interface ExposureApproachInput {
  agentName: string;
  hr: BioScore1To4 | null;
  measuredCfuM3: number | null;
  recommendedLimitCfuM3: number | null;
}

export interface ExposureApproachResult {
  status: 'evaluated' | 'incomplete';
  missingReasons: string[];
  agentName: string;
  hr: BioScore1To4 | null;
  measuredCfuM3: number | null;
  recommendedLimitCfuM3: number | null;
  er: number | null;
  brRaw: number | null;
  brClamped: number | null;
  wasClamped: boolean;
  clampDirection: 'below_1' | 'above_5' | null;
  brRoundedUp: BioScore1To5 | null;
  cohraLevel: BioCohraLevel | null;
  suggestedAlarp: AlarpStatus | null;
  unverifiedNotes: string[];
}

export function evaluateExposureApproach(input: ExposureApproachInput): ExposureApproachResult {
  const missingReasons: string[] = [];

  if (!input.agentName.trim()) {
    missingReasons.push('نام عامل زیستی مشخص نشده است.');
  }
  if (input.hr === null || ![1, 2, 3, 4].includes(input.hr)) {
    missingReasons.push('درجه خطر عامل زیستی (HR بین ۱ تا ۴) مشخص نشده است.');
  }
  if (
    input.measuredCfuM3 === null ||
    !Number.isFinite(input.measuredCfuM3) ||
    input.measuredCfuM3 < 0
  ) {
    missingReasons.push('غلظت اندازه‌گیری‌شده (CFU/m³) باید عدد نامنفی معتبر باشد.');
  }
  if (
    input.recommendedLimitCfuM3 === null ||
    !Number.isFinite(input.recommendedLimitCfuM3) ||
    input.recommendedLimitCfuM3 <= 0
  ) {
    missingReasons.push(
      'حد مجاز توصیه‌شده (RL بر حسب CFU/m³) وارد نشده یا نامعتبر است؛ کتاب جدول عددی RL را ارائه نکرده است.'
    );
  }

  if (missingReasons.length > 0) {
    return {
      status: 'incomplete',
      missingReasons,
      agentName: input.agentName.trim(),
      hr: input.hr,
      measuredCfuM3: input.measuredCfuM3,
      recommendedLimitCfuM3: input.recommendedLimitCfuM3,
      er: null,
      brRaw: null,
      brClamped: null,
      wasClamped: false,
      clampDirection: null,
      brRoundedUp: null,
      cohraLevel: null,
      suggestedAlarp: null,
      unverifiedNotes: [RL_OUTSIDE_BOOK_LABEL],
    };
  }

  const hr = input.hr as BioScore1To4;
  const measured = input.measuredCfuM3 as number;
  const rl = input.recommendedLimitCfuM3 as number;

  // Formula 7-1: ER = (CFU / m³) / RL
  const er = measured / rl;
  // Formula 7-2: BR = (HR × ER)^0.5
  const brRaw = Math.sqrt(hr * er);

  const clampDirection: 'below_1' | 'above_5' | null =
    brRaw < 1 ? 'below_1' : brRaw > 5 ? 'above_5' : null;
  const wasClamped = clampDirection !== null;
  const brClamped = Math.min(5, Math.max(1, brRaw));
  const brRoundedUp = Math.ceil(brClamped) as BioScore1To5;

  const cohraRow =
    TABLE_14_19_BIOLOGICAL.find((row) => row.exposureScore === brRoundedUp) ?? null;
  const cohraLevel = cohraRow?.cohraLevel ?? null;
  const suggestedAlarp = mapBioCohraToInternalAlarp(cohraLevel);

  const unverifiedNotes: string[] = [BR_ROUNDING_UNVERIFIED_LABEL];
  if (wasClamped) {
    unverifiedNotes.push(BR_CLAMP_UNVERIFIED_LABEL);
  }

  return {
    status: 'evaluated',
    missingReasons: [],
    agentName: input.agentName.trim(),
    hr,
    measuredCfuM3: measured,
    recommendedLimitCfuM3: rl,
    er,
    brRaw,
    brClamped,
    wasClamped,
    clampDirection,
    brRoundedUp,
    cohraLevel,
    suggestedAlarp,
    unverifiedNotes,
  };
}

// ============================================================================
// TAB 2: SCENARIO-BASED APPROACH (SEC 7.3.1 & 7.4, TABLES 7-3, 7-4, 7-6)
// ============================================================================

export interface ScenarioApproachInput {
  likelihood: BioScore1To5 | null;
  severity: BioScore1To5 | null;
}

export interface ScenarioApproachResult {
  status: 'evaluated' | 'incomplete';
  missingReasons: string[];
  likelihood: Table73LikelihoodLevel | null;
  severity: Table74SeverityLevel | null;
  matrixRiskLevel: ScenarioMatrixRiskLevel | null;
  decision: Table76DecisionEntry | null;
  cohraLevel: BioCohraLevel | null;
  cohraLexicalAdaptationUsed: boolean;
  lexicalAdaptationNote: string | null;
  suggestedAlarp: AlarpStatus | null;
}

export function evaluateScenarioApproach(input: ScenarioApproachInput): ScenarioApproachResult {
  const missingReasons: string[] = [];
  const likelihoodEntry =
    input.likelihood !== null
      ? (TABLE_7_3_LIKELIHOOD.find((l) => l.level === input.likelihood) ?? null)
      : null;
  const severityEntry =
    input.severity !== null
      ? (TABLE_7_4_SEVERITY.find((s) => s.level === input.severity) ?? null)
      : null;

  if (!likelihoodEntry) {
    missingReasons.push('سطح احتمال مواجهه (جدول ۷-۳) انتخاب نشده است.');
  }
  if (!severityEntry) {
    missingReasons.push('سطح شدت پیامد (جدول ۷-۴) انتخاب نشده است.');
  }

  if (!likelihoodEntry || !severityEntry) {
    return {
      status: 'incomplete',
      missingReasons,
      likelihood: likelihoodEntry,
      severity: severityEntry,
      matrixRiskLevel: null,
      decision: null,
      cohraLevel: null,
      cohraLexicalAdaptationUsed: false,
      lexicalAdaptationNote: null,
      suggestedAlarp: null,
    };
  }

  const matrixRiskLevel = SCENARIO_RISK_MATRIX[likelihoodEntry.level][severityEntry.level];
  const decision = TABLE_7_6_DECISIONS[matrixRiskLevel];

  let cohraLevel: BioCohraLevel;
  let cohraLexicalAdaptationUsed = false;
  let lexicalAdaptationNote: string | null = null;

  if (matrixRiskLevel === 'ناچیز') {
    cohraLevel = 'ناچیز';
    cohraLexicalAdaptationUsed = true;
    lexicalAdaptationNote =
      'تأییدنشده؛ سطح «ناچیز» ماتریس (ص ۱۶۴) با «خیلی پایین» ستون سناریومحور جدول ۱۴-۱۹ (ص ۳۴۸) معادل‌سازی شد.';
  } else if (matrixRiskLevel === 'بسیار بالا') {
    cohraLevel = 'خیلی بالا';
    cohraLexicalAdaptationUsed = true;
    lexicalAdaptationNote =
      'تأییدنشده؛ سطح «بسیار بالا» ماتریس (ص ۱۶۴) با «خیلی بالا» ستون سناریومحور جدول ۱۴-۱۹ (ص ۳۴۸) معادل‌سازی شد.';
  } else {
    cohraLevel = matrixRiskLevel;
  }

  return {
    status: 'evaluated',
    missingReasons: [],
    likelihood: likelihoodEntry,
    severity: severityEntry,
    matrixRiskLevel,
    decision,
    cohraLevel,
    cohraLexicalAdaptationUsed,
    lexicalAdaptationNote,
    suggestedAlarp: mapBioCohraToInternalAlarp(cohraLevel),
  };
}

// ============================================================================
// TAB 3: CSA CONTROL BANDING (SEC 7.3.2, P. 162, TABLE 14-19 P. 348)
// ============================================================================

export interface CsaControlBandingInput {
  riskGroupR: BioScore1To4 | null;
  bioaerosolRateG: BioScore1To4 | null;
  controlLevelC: BioScore1To4 | null;
  /**
   * Optional explicit reading from Figure 7-3(a) wheel diagram.
   * When null / 'unverified', NEVER guesses a combined (R, G, C) output.
   */
  manualWheelLevel: BioWheelLevel0To4 | null;
}

export interface CsaControlBandingResult {
  status: 'unverified_combination' | 'unverified_cohra_level_0' | 'mapped_from_wheel';
  riskGroupEntry: CsaTable237Level | null;
  bioaerosolEntry: CsaTable237Level | null;
  controlEntry: CsaTable237Level | null;
  wheelLevel: BioWheelLevel0To4 | null;
  wheelStatusLabel: string;
  cohraLevel: BioCohraLevel | null;
  cohraDisplayLabel: string;
  suggestedAlarp: AlarpStatus | null;
  unverifiedReason: string | null;
}

export function evaluateCsaControlBanding(
  input: CsaControlBandingInput
): CsaControlBandingResult {
  const riskGroupEntry =
    input.riskGroupR !== null
      ? (TABLE_CSA_2_3_7.find((r) => r.level === input.riskGroupR) ?? null)
      : null;
  const bioaerosolEntry =
    input.bioaerosolRateG !== null
      ? (TABLE_CSA_2_3_7.find((g) => g.level === input.bioaerosolRateG) ?? null)
      : null;
  const controlEntry =
    input.controlLevelC !== null
      ? (TABLE_CSA_2_3_7.find((c) => c.level === input.controlLevelC) ?? null)
      : null;

  if (input.manualWheelLevel === null) {
    return {
      status: 'unverified_combination',
      riskGroupEntry,
      bioaerosolEntry,
      controlEntry,
      wheelLevel: null,
      wheelStatusLabel: 'تأییدنشده',
      cohraLevel: null,
      cohraDisplayLabel: 'تأییدنشده',
      suggestedAlarp: null,
      unverifiedReason: CSA_WHEEL_UNVERIFIED_LABEL,
    };
  }

  if (input.manualWheelLevel === 0) {
    return {
      status: 'unverified_cohra_level_0',
      riskGroupEntry,
      bioaerosolEntry,
      controlEntry,
      wheelLevel: 0,
      wheelStatusLabel: 'سطح ۰ (قرائت دستی از چرخ ۷-۳ الف)',
      cohraLevel: null,
      cohraDisplayLabel: 'تأییدنشده',
      suggestedAlarp: null,
      unverifiedReason: CSA_LEVEL_ZERO_COHRA_UNVERIFIED_LABEL,
    };
  }

  const row =
    TABLE_14_19_BIOLOGICAL.find((r) => r.controlBandingLevel === input.manualWheelLevel) ?? null;
  const cohraLevel = row?.cohraLevel ?? null;

  return {
    status: 'mapped_from_wheel',
    riskGroupEntry,
    bioaerosolEntry,
    controlEntry,
    wheelLevel: input.manualWheelLevel,
    wheelStatusLabel: `سطح ${input.manualWheelLevel} (قرائت دستی از شکل ۷-۳ الف)`,
    cohraLevel,
    cohraDisplayLabel: cohraLevel ?? 'تأییدنشده',
    suggestedAlarp: mapBioCohraToInternalAlarp(cohraLevel),
    unverifiedReason: null,
  };
}
