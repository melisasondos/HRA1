/**
 * Pure calculation engines for Psychosocial Workplace Risk Assessment (PSHW).
 * Grounded strictly in data/book/book_structured.json & user-verified printed pages:
 *   - Chapter 10, Section 10.2.1 (بخش ۱-۲-۱۰, p. 220): HSE Indicator Tool (Tables 10-2, 10-3, 10-4 [p. 222], 10-5 [p. 223])
 *   - Chapter 10, Section 10.2.4 (بخش ۴-۲-۱۰, p. 234): Semi-Quantitative 5x5 Matrix (Tables 10-13..10-19; 10-16 [p. 241], 10-19 [p. 248])
 *   - Chapter 14, Table 14-20 (جدول ۱۴-۲۰, p. 349): Psychosocial Risk -> COHRA Risk Level
 */

import type { AlarpStatus } from '../types.ts';

export type PsychosocialVerificationStatus =
  | 'verified_book'
  | 'inferred_from_book'
  | 'admin_verified'
  | 'unverified'
  | 'outside_book';

export interface PsychosocialBookCitation {
  chapter: number;
  outsideBook?: boolean;
  section: string;
  refLabel: string;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  note?: string;
}

export interface PsychosocialAlarpMappingResult {
  alarpStatus: AlarpStatus | null;
  isAppInternalMapping: true;
  mappingBadgeLabel: 'نگاشت داخلی برنامه (خارج از کتاب)';
  explanation: string;
}

export const APP_INTERNAL_ALARP_BADGE = 'نگاشت داخلی برنامه (خارج از کتاب)' as const;
export const APP_INTERNAL_MAX_RS_BADGE = 'بیشینه‌ی S×L — خلاصه‌ی داخلی (خارج از کتاب)' as const;
export const HSE_COMBINE_INFERRED_BADGE = 'روش ترکیب از کتاب مشخص نیست؛ استنباط' as const;
export const HSE_PERCENTILE_INFERRED_BADGE =
  'درون‌یابی خطی PERCENTILE.INC از داده‌های نمونه (روش محاسبه از کتاب مشخص نیست؛ استنباط)' as const;
export const HSE_MIN_RESPONDENTS_INTERNAL_BADGE = 'قاعده‌ی داخلی برنامه، نه کتاب' as const;
export const UNVERIFIED_BOUNDARY_BADGE = 'تأییدنشده (ابهام مرزی کتاب)' as const;
export const BOOK_PAGE_PARTIAL_NOTE =
  'شماره‌های صفحه چاپی برای بخش‌ها و جدول‌های تاییدشده (۲۲۰، ۲۲۲، ۲۲۳، ۲۳۴، ۲۴۱، ۲۴۸ و ۳۴۹) ثبت شده‌اند و سایر موارد بدون حدس و گمان «تأییدنشده» علامت خورده‌اند.';

// =============================================================================
// BOOK CITATIONS
// =============================================================================

export const SEC_10_2_1_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۱-۲-۱۰',
  refLabel: 'ابزار ارزیابی استرس شغلی اداره ایمنی و بهداشت انگلستان (HSE)',
  bookPage: 220,
  pageKind: 'section_start',
};

export const TABLE_10_2_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۱-۲-۱۰',
  refLabel: 'جدول ۱۰-۲ (ابزار خودگزارشی استرس شغلی ۳۵ گویه‌ای HSE)',
  bookPage: null,
  pageKind: null,
};

export const TABLE_10_3_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۱-۲-۱۰',
  refLabel: 'جدول ۱۰-۳ (شرح گزینه‌های لیکرت ابزار HSE)',
  bookPage: null,
  pageKind: null,
};

export const TABLE_10_4_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۱-۲-۱۰',
  refLabel: 'جدول ۱۰-۴ (مشخصات گویه‌ها و حداقل گویه‌های لازم هر بُعد در ابزار HSE)',
  bookPage: 222,
  pageKind: 'exact',
};

export const TABLE_10_5_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۱-۲-۱۰',
  refLabel: 'جدول ۱۰-۵ (سطوح ریسک استرس شغلی بر اساس ابزار HSE انگلستان)',
  bookPage: 223,
  pageKind: 'exact',
};

export const SEC_10_2_4_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۴-۲-۱۰',
  refLabel: 'ارزیابی سطح ریسک استرس شغلی با روش کاربردی ماتریس نیمه‌کمی (۵×۵)',
  bookPage: 234,
  pageKind: 'section_start',
};

export const TABLE_10_14_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۴-۲-۱۰',
  refLabel: 'جدول ۱۰-۱۴ (پرسش‌های راهنما برای شناسایی عوامل استرس‌زای شغلی)',
  bookPage: null,
  pageKind: null,
};

export const TABLE_10_15_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۴-۲-۱۰',
  refLabel: 'جدول ۱۰-۱۵ (پرسش‌های راهنما برای شناسایی اقدامات کنترلی موجود)',
  bookPage: null,
  pageKind: null,
};

export const TABLE_10_16_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۴-۲-۱۰',
  refLabel: 'جدول ۱۰-۱۶ (شناسایی عوامل و محاسبه ریسک استرس شغلی با ماتریس نیمه‌کمی)',
  bookPage: 241,
  pageKind: 'exact',
};

export const TABLE_10_17_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۴-۲-۱۰',
  refLabel: 'جدول ۱۰-۱۷ (تعیین نمره شدت خطر S در ماتریس ۵×۵)',
  bookPage: null,
  pageKind: null,
};

export const TABLE_10_18_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۴-۲-۱۰',
  refLabel: 'جدول ۱۰-۱۸ (تعیین نمره احتمال وقوع L در ماتریس ۵×۵)',
  bookPage: null,
  pageKind: null,
};

export const TABLE_10_19_CITATION: PsychosocialBookCitation = {
  chapter: 10,
  section: 'بخش ۴-۲-۱۰',
  refLabel: 'جدول ۱۰-۱۹ (رتبه‌بندی ریسک‌ها در روش ماتریس نیمه‌کمی ریسک ۵×۵)',
  bookPage: 248,
  pageKind: 'exact',
};

export const TABLE_14_20_CITATION: PsychosocialBookCitation = {
  chapter: 14,
  section: 'روش COHRA',
  refLabel: 'جدول ۱۴-۲۰ (راهنمای تعیین سطح ریسک عوامل روانی محیط کار در روش COHRA)',
  bookPage: 349,
  pageKind: 'exact',
};

// =============================================================================
// 1. TAB 1: SEMI-QUANTITATIVE 5x5 MATRIX + COHRA (SEC 10.2.4 & TABLE 14-20)
// =============================================================================

export type MatrixFactorKey =
  | 'demands'
  | 'control'
  | 'role'
  | 'relationships'
  | 'managers_support'
  | 'peer_support'
  | 'change'
  | 'external';

export type MatrixScore1To5 = 1 | 2 | 3 | 4 | 5;
export type PsychosocialCohraLevel = 'ناچیز' | 'پایین' | 'متوسط' | 'بالا' | 'خیلی بالا';
export type MatrixRiskColor = 'سبز' | 'آبی' | 'نارنجی' | 'قرمز';

export interface MatrixGuideQuestion {
  number: number;
  text: string;
}

export interface MatrixFactorSpec {
  key: MatrixFactorKey;
  order: number;
  title: string;
  shortName: string;
  table10_13Potentials: string;
  table10_16Summary: string;
  table10_16ControlsSummary: string;
  hazardQuestions: ReadonlyArray<MatrixGuideQuestion>;
  controlQuestions: ReadonlyArray<MatrixGuideQuestion>;
}

export const MATRIX_SEVERITY_LEVELS: ReadonlyArray<{
  score: MatrixScore1To5;
  label: string;
  description: string;
}> = [
  {
    score: 1,
    label: '۱ (ناچیز)',
    description: 'ناچیز و جزئی مثل دلهره در یک مورد یا در یک مدت کوتاه که به درمان نیازی ندارد.',
  },
  {
    score: 2,
    label: '۲ (خفیف)',
    description: 'شامل نگرانی جزئی است که در یک دوره زمانی نشان داده می‌شود ولی به مرخصی یا مراجعه به پزشک نیازی ندارد.',
  },
  {
    score: 3,
    label: '۳ (متوسط)',
    description:
      'استرس قابل توجهی که پس از یک رویداد کاری آسیب‌زا یا در یک دوره زمانی قابل توجه بروز کرده، باعث مشکلات سلامتی می‌شود و به مراجعه به پزشک عمومی و/یا مشاوره نیاز دارد.',
  },
  {
    score: 4,
    label: '۴ (عمده)',
    description:
      'بیماری عمده مرتبط با استرس که به ناتوانی طولانی‌مدت منجر می‌شود و فرد نیاز به درمان یا مشاوره پزشکی دارد.',
  },
  {
    score: 5,
    label: '۵ (شدید)',
    description:
      'بیماری شدید ناشی از استرس زیاد که به ناتوانی دائمی، خودآزاری یا دیگرآزاری مکرر منجر می‌شود.',
  },
];

export const MATRIX_LIKELIHOOD_LEVELS: ReadonlyArray<{
  score: MatrixScore1To5;
  label: string;
  description: string;
}> = [
  { score: 1, label: '۱ (بعید)', description: 'فقط در شرایط بسیار استثنایی ممکن است اتفاق بیفتد.' },
  { score: 2, label: '۲ (احتمال کم)', description: 'با احتمال بسیار پایین ممکن است اتفاق بیفتد.' },
  { score: 3, label: '۳ (محتمل)', description: 'ممکن است اتفاق بیفتد.' },
  { score: 4, label: '۴ (خیلی محتمل)', description: 'احتمال قریب به یقین.' },
  { score: 5, label: '۵ (تقریباً قطعی)', description: 'همواره اتفاق می‌افتد.' },
];

export const MATRIX_5X5_FACTORS: ReadonlyArray<MatrixFactorSpec> = [
  {
    key: 'demands',
    order: 1,
    title: '(۱) عامل تقاضا',
    shortName: 'تقاضا',
    table10_13Potentials:
      'حجم بالای کار، اولویت‌های رقابتی، ضرب‌الاجل‌های غیرواقعی، نیاز به کار بسیار سریع، ساعات کاری طولانی و فشار کاری زیاد.',
    table10_16Summary:
      'حجم کار بالا یا انتظارات نابجا؛ شدت بالای کار در برخی فصل‌ها؛ نیاز کار به تمرکز و دقت زیاد؛ کار مداوم و سریع؛ تعیین ضرب‌الاجل سختگیرانه؛ اضافه‌کاری اجباری مکرر؛ موقعیت‌های تقابلی/چالشی؛ مواجهه با عوامل زیان‌آور کاهنده تمرکز',
    table10_16ControlsSummary:
      'تدوین و اجرای برنامه‌های کاری و مدل‌های حجم کاری؛ برنامه کار منظم و متعادل سالیانه؛ توسعه مهارت‌ها؛ بررسی حجم و ساعات کاری؛ منابع اضافی؛ اجرای مقررات ساعات کاری؛ کاهش زمان کاری/افزایش مهارت؛ اقدامات کنترلی عوامل زیان‌آور شغلی',
    hazardQuestions: [
      { number: 1, text: 'آیا حجم کار بسیار زیاد است؟' },
      { number: 2, text: 'آیا حجم کار ثابت بوده یا دارای فراز و نشیب مکرر است؟' },
      { number: 3, text: 'آیا کار در بیشتر مواقع به تمرکز شدید نیاز دارد؟' },
      { number: 4, text: 'آیا عمده فعالیت‌های موظفی باید خیلی سریع تکمیل یا انجام شود؟' },
      { number: 5, text: 'آیا برای انجام فعالیت‌های موظفی نیاز به اضافه‌کاری اجباری است؟' },
      { number: 6, text: 'آیا در صورت انجام نشدن دقیق یا به موقع کار عواقب جدی برای فرد، همکاران یا واحد وجود دارد؟' },
      {
        number: 7,
        text: 'آیا شواهدی مبنی بر انتظارات نابجا یا زیادی از کارکنان به جای انتظارات واقعی از نظر حجم و تقاضای کاری وجود دارد؟',
      },
      {
        number: 8,
        text: 'آیا فعالیت کاری مستلزم آن است که کارمندان به طور مکرر دارای موقعیت‌ها یا مکالمات تقابلی یا چالشی از طریق تلفن، شبکه‌های اجتماعی، ایمیل یا حضوری باشند؟',
      },
      {
        number: 9,
        text: 'آیا محیط کار و عوامل زیان‌آور مختلف موجود در آن باعث ایجاد فشار اضافی می‌شوند (مثلاً کاهش تمرکز ناشی از سروصدای زیاد و...)؟',
      },
    ],
    controlQuestions: [
      {
        number: 1,
        text: 'آیا خواسته‌ها و وضعیت تقاضا از طریق برنامه‌های کاری، مدل‌های حجم کاری یا سازوکارهای مشابه اندازه‌گیری می‌شوند؟',
      },
      { number: 2, text: 'آیا اهداف کاری به وضوح اولویت‌بندی و معرفی شده‌اند؟' },
      {
        number: 3,
        text: 'آیا برنامه‌ها و اقدامات سازمان در جهت تقویت مهارت‌های کارکنان از طریق آموزش و حمایت برای انجام وظایف مناسب است؟',
      },
      { number: 4, text: 'آیا برای مدیریت بار کاری کارکنان با کمک و مشورت آن‌ها اقداماتی صورت می‌گیرد؟' },
      {
        number: 5,
        text: 'آیا کارکنان برای مواجهه با تقاضاهای غیرمعمول نظیر رویدادهای ناخواسته و حوادث آموزش‌های مهارتی مناسبی دیده‌اند؟',
      },
      {
        number: 6,
        text: 'آیا منابع اضافی و مناسبی نظیر منابع انسانی، مالی و تسهیلاتی برای کمک در هنگام تقاضای بالای کاری، غیبت کارکنان و فعالیت جدید و برنامه‌ریزی‌نشده در دسترس قرار دارد؟',
      },
      {
        number: 7,
        text: 'آیا اقدامات و تدابیری برای شناسایی کارکنانی که اضافه‌کاری بیش از حد انجام داده یا استراحت مناسبی ندارند، انجام می‌شود؟',
      },
    ],
  },
  {
    key: 'control',
    order: 2,
    title: '(۲) عامل کنترل',
    shortName: 'کنترل',
    table10_13Potentials:
      'سطح کنترل بر الگوی کار و استراحت، ناتوانی در تصمیم‌گیری درباره سرعت کار و اولویت‌ها و میزان انعطاف‌پذیری شرایط کاری.',
    table10_16Summary:
      'اختیار فرد در مدیریت حجم کار، تعیین ساعات استراحت، سرعت انجام کار و انجام بخشی از کار در آینده/منزل',
    table10_16ControlsSummary:
      'مشارکت در طراحی مدل حجم کاری، توانمندسازی در تصمیم‌گیری و اولویت‌بندی، مشارکت در برنامه‌ریزی کار-استراحت، آموزش مدیریت زمان',
    hazardQuestions: [
      { number: 10, text: 'تا چه اندازه مدیریت حجم کار به فرد سپرده شده است؟' },
      { number: 11, text: 'آیا فرد می‌تواند حجم کاری خود را اولویت‌بندی کند؟' },
      { number: 12, text: 'آیا فرد می‌تواند زمان استراحت خود را تعیین کند؟' },
      { number: 13, text: 'آیا فرد می‌تواند کار را در ساعات معمول و با سرعت دلخواه خود انجام دهد؟' },
      { number: 14, text: 'آیا فرد می‌تواند بخشی از کار را در آینده یا در منزل انجام دهد؟' },
    ],
    controlQuestions: [
      { number: 8, text: 'آیا آموزش‌های لازم برای مدیریت زمان در محیط کار به کارکنان ارائه شده است؟' },
      { number: 9, text: 'آیا برنامه کار-استراحت در تمامی قسمت‌های محیط کار محاسبه و اجرا می‌شود؟' },
      { number: 10, text: 'آیا اقداماتی برای توانمندسازی کارکنان به منظور تصمیم‌گیری درباره اجرای وظایف وجود دارد؟' },
      { number: 11, text: 'آیا اقداماتی برای مشارکت‌پذیری کارکنان در طراحی مدل‌های حجم کاری وجود دارد؟' },
    ],
  },
  {
    key: 'role',
    order: 3,
    title: '(۳) عامل نقش',
    shortName: 'نقش',
    table10_13Potentials: 'شفاف بودن و درک نقش وظیفه، وظایف کاری خود و آشنایی با نحوه اجرای نقش.',
    table10_16Summary: 'درک صحیح نقش، تناسب وظایف با نیازها و مشخصات فردی، درک وضعیت و اهمیت کار، آگاهی از خط‌مشی و اهداف',
    table10_16ControlsSummary:
      'تدوین، ابلاغ و آموزش شرح وظایف، به‌روزرسانی منظم، تطبیق ویژگی‌های فردی/استخدام، جلسات توجیهی منظم و آگاه‌سازی خط‌مشی و اهداف',
    hazardQuestions: [
      { number: 15, text: 'آیا همه کارکنان نقش خود را درک می‌کنند (شامل شرح وظایف و مسئولیت‌ها به‌ویژه پس از تغییرات)؟' },
      { number: 16, text: 'آیا همه کارکنان از خط‌مشی، اهداف و دیدگاه‌های سازمان خود به روشنی آگاهی دارند؟' },
    ],
    controlQuestions: [
      { number: 12, text: 'آیا شرح وظایف کارکنان به آن‌ها آموزش/بازآموزی داده و در معرض دید آن‌ها نصب شده است؟' },
      { number: 13, text: 'آیا شرح وظایف به طور منظم بررسی و به‌روز می‌شود و منعکس‌کننده شرایط فعلی است؟' },
      { number: 14, text: 'آیا اقداماتی در جهت تطبیق ویژگی‌های فردی با نقش و وظایف محوله به او انجام می‌شود؟' },
      { number: 15, text: 'آیا فرایندهای استخدام بر مناسب بودن کاندیداها برای تمام جنبه‌های این پست متمرکز است؟' },
      { number: 16, text: 'آیا مدیران جلسات منظم با کارکنان برای بحث درباره پیشرفت کار برگزار می‌کنند؟' },
      { number: 17, text: 'آیا اقدامات مستمری برای آگاه‌سازی کارکنان در خصوص خط‌مشی، اهداف و دیدگاه‌های سازمان وجود دارد؟' },
    ],
  },
  {
    key: 'relationships',
    order: 4,
    title: '(۴) عامل ارتباطات',
    shortName: 'ارتباطات',
    table10_13Potentials:
      'روابط متقابل با همکاران، کارکنان و مدیران، قلدری در محیط کار، آزار و اذیت، تعارض و رفتار ناپسند.',
    table10_16Summary: 'سابقه روابط کاری تیره، تغییرات کاری منجر به تنش، قلدری و آزار و اذیت در محیط کار',
    table10_16ControlsSummary: 'سند کرامت کارکنان، آموزش رفتار حرفه‌ای، منشور اخلاقی، آیین‌نامه انضباطی پیشگیرانه و اعتدالی و آموزش',
    hazardQuestions: [
      {
        number: 17,
        text: 'آیا سابقه روابط کاری تیره و تنش‌زا همچون آزار کلامی و رفتاری، تهدید و قلدری بین کارکنان یا مدیران وجود دارد؟',
      },
      {
        number: 18,
        text: 'با توجه به فرایند و ماهیت کاری سازمان آیا احتمال ایجاد تنش بین کارکنان و دیگر ذی‌نفعان وجود دارد؟',
      },
    ],
    controlQuestions: [
      { number: 18, text: 'آیا رویه مشخص یا کد محلی برای معرفی الگوی رفتار مناسب وجود دارد؟' },
      { number: 19, text: 'آیا اقدامات مشخصی برای آگاه‌سازی کارکنان درباره الگوی رفتاری مناسب وجود دارد؟' },
      {
        number: 20,
        text: 'آیا رویدادهایی اجتماعی پیش‌بینی شده تا کارکنان فرصت کنند در یک محیط آرام و غیررسمی دور هم جمع شوند؟',
      },
      {
        number: 21,
        text: 'در صورت بروز رفتارهای ناپسند نظیر تنش رفتاری، کلامی و... با هدف پیشگیری از وقوع اتفاقات بعدی آیا رویه مشخصی برای تنبیه و ارشاد متخلفین وجود دارد؟',
      },
    ],
  },
  {
    key: 'managers_support',
    order: 5,
    title: '(۵) عامل حمایت مسئولان',
    shortName: 'حمایت مسئولان',
    table10_13Potentials: 'حمایت در مواجهه با مشکلات کاری، دسترسی، بازخورد سازنده، تمجید از کار خوب و تشویق.',
    table10_16Summary:
      'مدیران بی‌تجربه، آگاهی مدیران از سیاست‌های کلیدی، غیبت/مرخصی غیرعادی، حمایت/تشویق، ارتباط مدیران، اتهامات علیه مدیران',
    table10_16ControlsSummary:
      'سند احراز صلاحیت مشاغل مدیریتی، جلسات توجیهی سیاست‌ها، برنامه‌های برگشت به کار، کارگاه‌های روان‌شناسی صنعتی/مدیریتی، سیاست درهای باز، نظارت و بازخورد سازنده',
    hazardQuestions: [
      {
        number: 19,
        text: 'آیا اخیراً اتهامات رسمی یا غیررسمی از سوی کارکنان مبنی بر قلدری یا آزار و اذیت از سوی مدیرانشان وجود داشته است؟',
      },
      {
        number: 20,
        text: 'آیا مشکلات سازمان و محدودیت‌های زمانی سبب شده است که نقش مدیران در حمایت از کارکنان با چالش روبه‌رو شود؟',
      },
      { number: 21, text: 'آیا شواهدی وجود دارد که نشان دهد مدیران با خط‌مشی‌های کلیدی متمرکز بر کارکنان ناآشنا هستند؟' },
      { number: 22, text: 'آیا غیبت یا مرخصی در محیط کار به هر دلیلی از جمله بیماری در برخی واحدها به طور غیرعادی زیاد است؟' },
      { number: 23, text: 'آیا کارکنان محیط کار را مشوق و حامی خود می‌دانند؟' },
      { number: 24, text: 'آیا کارکنان می‌توانند در برخورد با مشکلات کاری روی کمک و حمایت مسئولان حساب باز کنند؟' },
      { number: 25, text: 'آیا کارکنان برای انجام دادن وظایف خود از حمایت روحی و روانی مسئولان برخوردار هستند؟' },
    ],
    controlQuestions: [
      {
        number: 22,
        text: 'آیا کارگاه آموزشی مستمری برای مدیران درباره «اصول تکریم و حمایت از کارکنان» برگزار می‌شود؟',
      },
      {
        number: 23,
        text: 'آیا عملکرد مدیران به‌ویژه درباره اصول تکریم و حمایت از کارکنان و نیز میزان جذب مشارکت کارکنان به طور سالانه ارزیابی و بازخورد داده می‌شود؟',
      },
      {
        number: 24,
        text: 'آیا تمهیدات و رویه‌ای برای حمایت و پشتیبانی اضافی به کارکنان در شرایط کاری که از نظر احساسی نیاز دارند وجود دارد؟',
      },
      {
        number: 25,
        text: 'آیا سیاست‌های درهای باز برای تشویق کارکنان برای نزدیک شدن به مدیران برای بحث درباره مشکلات مربوط به کار وجود دارد؟',
      },
      {
        number: 26,
        text: 'آیا مدیران با سیاست‌های کلیدی از جمله سیاست مدیریت غیبت در کار و مدیریت استرس آشنا می‌شوند؟',
      },
      { number: 27, text: 'آیا رویه‌ای برای جذب مشارکت کارکنان و دریافت نظرات آن‌ها وجود دارد؟' },
    ],
  },
  {
    key: 'peer_support',
    order: 6,
    title: '(۶) عامل حمایت همکاران',
    shortName: 'حمایت همکاران',
    table10_13Potentials: 'حمایت با کمک در برخورد با مشکلات کاری، احترام و توجه.',
    table10_16Summary: 'رفتار نامحترمانه، روحیه کار فردی به جای گروهی، کمبود جو همدلی و حمایتی، تحمیل بار کار به دیگران',
    table10_16ControlsSummary:
      'آگاه‌سازی و آموزش، آیین‌نامه کار گروهی و مشارکتی، بسته تشویقی و مشاوره فردی/گروهی، نظارت و بررسی منظم تخصیص کار',
    hazardQuestions: [
      { number: 26, text: 'آیا اخیراً حوادث یا ادعاهایی مبنی بر رفتار نامحترمانه بین همکاران رخ داده است؟' },
      {
        number: 27,
        text: 'آیا نشانه‌هایی از تمایل کارکنان به فعالیت‌های فردی مبتنی بر اهداف شخصی به جای کار گروهی و مشارکتی وجود دارد؟',
      },
      { number: 28, text: 'آیا کارکنان می‌توانند در برخورد با مشکلات کاری روی کمک و حمایت همکاران خود حساب باز کنند؟' },
    ],
    controlQuestions: [
      { number: 28, text: 'آیا رویکرد مشارکتی، تعاملی و انجام کار گروهی بین کارکنان تشویق می‌شود؟' },
      {
        number: 29,
        text: 'آیا توازن حجم کار بین همکاران به طور منظم بررسی می‌گردد و برای اولویت‌های جدید، غیبت کارکنان یا دیگر رویدادهای برنامه‌ریزی‌نشده تنظیم می‌شود؟',
      },
      { number: 30, text: 'آیا کارگاه‌های آموزشی برای بهبود تعامل و همکاری کارکنان با یکدیگر به طور مستمر برگزار می‌شود؟' },
    ],
  },
  {
    key: 'change',
    order: 7,
    title: '(۷) عامل تغییرات',
    shortName: 'تغییرات',
    table10_13Potentials: 'ارتباط، مشاوره و مدیریت تغییرات.',
    table10_16Summary: 'دیدگاه منفی/خنثی نسبت به تغییر، نبود نظام مشورت و مشاوره، اجرای تغییر در زمان و روش نامناسب',
    table10_16ControlsSummary:
      'کارگاه اهمیت تغییرات با رویکرد بهبود مستمر، برنامه مدیریت تغییرات مشارکتی، سازوکار انتقال نظرات کارکنان به مدیران',
    hazardQuestions: [
      { number: 29, text: 'آیا سازمان در جهت بهبود وضعیت روحی و روانی کارکنان خود تغییراتی/پیشنهادهایی ارائه داده است/می‌دهد؟' },
      { number: 30, text: 'آیا کارکنان می‌توانند در خصوص تغییرات کاری از نظر فنی و مدیریتی نظری ارائه دهند؟' },
      { number: 31, text: 'آیا سازمان در مورد تغییرات کاری از کارکنان یا نمایندگان آن‌ها مشورت/مشاوره اخذ می‌نماید؟' },
    ],
    controlQuestions: [
      {
        number: 31,
        text: 'آیا برای تدوین طرح و اجرای فرایند تغییر رویکرد مدونی به منظور دریافت مشاوره و مشارکت کارکنان وجود دارد؟',
      },
      { number: 32, text: 'آیا اعضای کارکنان فرصت و زمان کافی برای تعامل، اظهارنظر و مشارکت در فرایند تغییر دارند؟' },
      { number: 33, text: 'آیا تغییر در زمان مناسب به خوبی ابلاغ می‌شود؟' },
      { number: 34, text: 'آیا کارکنان در اجرای تغییرات دشوار و زیاد به اندازه کافی حمایت (فکری، آموزشی و...) می‌شوند؟' },
      { number: 35, text: 'آیا مدیران در زمینه مدیریت تغییرات آموزش دیده‌اند؟' },
    ],
  },
  {
    key: 'external',
    order: 8,
    title: '(۸) عامل عوامل خارجی',
    shortName: 'عوامل خارجی',
    table10_13Potentials: 'سلامت روان، بیماری‌های جسمی و سوگ.',
    table10_16Summary:
      'نبود اقدامات شناسایی/حل مشکلات روحی-روانی، نبود نظام ثبت سوابق سلامت روان، نگرانی مستمر از بیماری جدی خود/بستگان و مشکلات مالی/خانوادگی',
    table10_16ControlsSummary:
      'ارزیابی ریسک فردی، برنامه مدیریت استرس، برنامه پشتیبانی مشاوره‌ای و مالی، برنامه ورزشی-تفریحی برای کارکنان و خانواده‌ها',
    hazardQuestions: [
      {
        number: 32,
        text: 'آیا سازمان برای شناسایی و حل مشکلات روحی و روانی کارکنان اقداماتی از قبیل ارائه خدمات مشاوره‌ای توسط کارشناس روانشناسی در محیط کار انجام می‌دهد؟',
      },
      { number: 33, text: 'آیا سوابق قبلی مربوط به سلامت روان کارکنان در محیط کار وجود دارد؟' },
      { number: 34, text: 'آیا کارکنان از بیماری جدی مربوط به خود فرد یا وابستگان درجه یک رنج می‌برند؟' },
      { number: 35, text: 'آیا کارکنان دارای مشکلات مالی شدیدی هستند؟' },
    ],
    controlQuestions: [
      {
        number: 36,
        text: 'آیا سازمان در حمایت از کارکنان در مسائل فراشغلی نظیر مشکلات خانوادگی و شخصی، سوگ بستگان درجه یک، بیماری حاد و مشکلات مالی شدید رویکرد مشخص و مدونی دارد؟',
      },
      { number: 37, text: 'آیا برنامه مدونی برای مدیریت استرس در محیط کار وجود دارد؟' },
      {
        number: 38,
        text: 'در صورت وجود برنامه مدون مدیریت استرس در محیط کار آیا این برنامه به طور مستمر ارزیابی و به‌روزرسانی می‌شود؟',
      },
    ],
  },
];

export interface Table10_19Classification {
  scoreRangeLabel: string;
  rankNumber: 1 | 2 | 3 | 4;
  rankLabel: string;
  riskLevel: 'خیلی مطلوب' | 'مطلوب' | 'نامطلوب' | 'خیلی نامطلوب';
  colorCode: MatrixRiskColor;
  actionGuidance: string;
}

export interface MatrixFactorEvaluationInput {
  factorKey: MatrixFactorKey;
  presentHazardQuestionNumbers: number[];
  missingControlQuestionNumbers: number[];
  severity: MatrixScore1To5 | null;
  likelihood: MatrixScore1To5 | null;
  notes?: string;
}

export interface MatrixFactorEvaluationResult {
  factorKey: MatrixFactorKey;
  order: number;
  title: string;
  shortName: string;
  presentHazardCount: number;
  totalHazardQuestions: number;
  missingControlCount: number;
  totalControlQuestions: number;
  presentHazardQuestionNumbers: number[];
  missingControlQuestionNumbers: number[];
  severity: MatrixScore1To5 | null;
  likelihood: MatrixScore1To5 | null;
  riskScore: number | null;
  isComplete: boolean;
  table10_19: Table10_19Classification | null;
  cohraLevel: PsychosocialCohraLevel | null;
  alarpMapping: PsychosocialAlarpMappingResult;
  notes: string;
}

export interface Matrix5x5InternalMaxSummary {
  evaluatedCount: number;
  maxRiskScore: number | null;
  worstFactors: Array<{ factorKey: MatrixFactorKey; shortName: string; riskScore: number }>;
  maxCohraLevel: PsychosocialCohraLevel | null;
  internalAlarpMapping: PsychosocialAlarpMappingResult;
  summaryBadgeLabel: typeof APP_INTERNAL_MAX_RS_BADGE;
}

export interface Matrix5x5AssessmentResult {
  factors: MatrixFactorEvaluationResult[];
  evaluatedCount: number;
  totalFactors: number;
  internalMaxSummary: Matrix5x5InternalMaxSummary;
  citations: PsychosocialBookCitation[];
}

export function classifyTable10_19(riskScore: number): Table10_19Classification | null {
  if (!Number.isInteger(riskScore) || riskScore < 1 || riskScore > 25) return null;
  if (riskScore <= 3) {
    return {
      scoreRangeLabel: '۱-۳ (کم)',
      rankNumber: 1,
      rankLabel: '۱ (کم)',
      riskLevel: 'خیلی مطلوب',
      colorCode: 'سبز',
      actionGuidance:
        'قابل قبول؛ هیچ اقدام پیشگیرانه دیگری لازم نیست اما بهبودهای کم‌هزینه و نظارت مستمر کارا لازم است.',
    };
  }
  if (riskScore <= 9) {
    return {
      scoreRangeLabel: '۴-۹ (متوسط)',
      rankNumber: 2,
      rankLabel: '۲ (متوسط)',
      riskLevel: 'مطلوب',
      colorCode: 'آبی',
      actionGuidance:
        'اقدامات کنترلی مورد نیاز است؛ هرچند ریسک تا حدی قابل قبول است ولی باید تلاش کرد در مدت ۳ تا ۶ ماه کاهش یابد.',
    };
  }
  if (riskScore <= 15) {
    return {
      scoreRangeLabel: '۱۰-۱۵ (زیاد)',
      rankNumber: 3,
      rankLabel: '۳ (زیاد)',
      riskLevel: 'نامطلوب',
      colorCode: 'نارنجی',
      actionGuidance:
        'ریسک غیرقابل‌پذیرش و اولویت بالا برای کنترل؛ باید تلاش کرد سطح ریسک در مدت ۱ تا ۳ ماه با تخصیص منابع قابل توجه کاهش یابد.',
    };
  }
  return {
    scoreRangeLabel: 'بیشتر از ۱۵ (خیلی زیاد)',
    rankNumber: 4,
    rankLabel: '۴ (خیلی زیاد)',
    riskLevel: 'خیلی نامطلوب',
    colorCode: 'قرمز',
    actionGuidance:
      'ریسک تحمل‌ناپذیر و اقدامات فوری برای کنترل؛ تا زمانی که سطح ریسک کاهش نیافته است نباید اجازه داده شود فعالیت یا فرایند آغاز یا ادامه یابد.',
  };
}

export function convertMatrixScoreToCohraLevel(riskScore: number): PsychosocialCohraLevel | null {
  if (!Number.isInteger(riskScore) || riskScore < 1 || riskScore > 25) return null;
  if (riskScore === 1) return 'ناچیز';
  if (riskScore <= 3) return 'پایین';
  if (riskScore <= 9) return 'متوسط';
  if (riskScore <= 15) return 'بالا';
  return 'خیلی بالا';
}

export function mapPsychosocialCohraToAlarp(
  cohraLevel: PsychosocialCohraLevel | null,
  incompleteReason?: string
): PsychosocialAlarpMappingResult {
  if (!cohraLevel) {
    return {
      alarpStatus: null,
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: incompleteReason || 'تا انتخاب شدت (S) و احتمال (L) وضعیت ALARP تعیین نمی‌شود.',
    };
  }
  if (cohraLevel === 'ناچیز' || cohraLevel === 'پایین') {
    return {
      alarpStatus: 'پذیرفتنی',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: `سطح «${cohraLevel}» جدول ۱۴-۲۰ به صورت داخلی به وضعیت «پذیرفتنی» نگاشت شد.`,
    };
  }
  if (cohraLevel === 'متوسط') {
    return {
      alarpStatus: 'محدوده ALARP',
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: 'سطح «متوسط» جدول ۱۴-۲۰ به صورت داخلی به وضعیت «محدوده ALARP» نگاشت شد.',
    };
  }
  return {
    alarpStatus: 'غیرقابل تحمل',
    isAppInternalMapping: true,
    mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
    explanation: `سطح «${cohraLevel}» جدول ۱۴-۲۰ به صورت داخلی به وضعیت «غیرقابل تحمل» نگاشت شد.`,
  };
}

function isValidScore1To5(val: unknown): val is MatrixScore1To5 {
  return typeof val === 'number' && Number.isInteger(val) && val >= 1 && val <= 5;
}

export function evaluateMatrix5x5Factor(input: MatrixFactorEvaluationInput): MatrixFactorEvaluationResult {
  const spec = MATRIX_5X5_FACTORS.find((f) => f.key === input.factorKey);
  if (!spec) {
    throw new Error(`عامل نامعتبر ماتریس ۵×۵: ${String(input.factorKey)}`);
  }

  const allowedHazards = new Set(spec.hazardQuestions.map((q) => q.number));
  const allowedControls = new Set(spec.controlQuestions.map((q) => q.number));
  const presentHazards = Array.from(new Set(input.presentHazardQuestionNumbers)).filter((n) =>
    allowedHazards.has(n)
  );
  const missingControls = Array.from(new Set(input.missingControlQuestionNumbers)).filter((n) =>
    allowedControls.has(n)
  );

  const validS = isValidScore1To5(input.severity) ? input.severity : null;
  const validL = isValidScore1To5(input.likelihood) ? input.likelihood : null;
  const riskScore = validS !== null && validL !== null ? validS * validL : null;
  const table10_19 = riskScore !== null ? classifyTable10_19(riskScore) : null;
  const cohraLevel = riskScore !== null ? convertMatrixScoreToCohraLevel(riskScore) : null;

  return {
    factorKey: spec.key,
    order: spec.order,
    title: spec.title,
    shortName: spec.shortName,
    presentHazardCount: presentHazards.length,
    totalHazardQuestions: spec.hazardQuestions.length,
    missingControlCount: missingControls.length,
    totalControlQuestions: spec.controlQuestions.length,
    presentHazardQuestionNumbers: presentHazards,
    missingControlQuestionNumbers: missingControls,
    severity: validS,
    likelihood: validL,
    riskScore,
    isComplete: riskScore !== null,
    table10_19,
    cohraLevel,
    alarpMapping: mapPsychosocialCohraToAlarp(
      cohraLevel,
      'نمره S و L برای این عامل هنوز هر دو انتخاب نشده‌اند.'
    ),
    notes: (input.notes || '').trim(),
  };
}

export function evaluateMatrix5x5Assessment(
  inputs: ReadonlyArray<MatrixFactorEvaluationInput>
): Matrix5x5AssessmentResult {
  const inputByKey = new Map<MatrixFactorKey, MatrixFactorEvaluationInput>();
  for (const item of inputs) {
    inputByKey.set(item.factorKey, item);
  }

  const factors = MATRIX_5X5_FACTORS.map((spec) => {
    const found = inputByKey.get(spec.key) ?? {
      factorKey: spec.key,
      presentHazardQuestionNumbers: [],
      missingControlQuestionNumbers: [],
      severity: null,
      likelihood: null,
      notes: '',
    };
    return evaluateMatrix5x5Factor(found);
  });

  const evaluated = factors.filter((f) => f.isComplete && f.riskScore !== null);
  const maxRiskScore =
    evaluated.length > 0 ? Math.max(...evaluated.map((f) => f.riskScore as number)) : null;
  const worstFactors =
    maxRiskScore !== null
      ? evaluated
          .filter((f) => f.riskScore === maxRiskScore)
          .map((f) => ({
            factorKey: f.factorKey,
            shortName: f.shortName,
            riskScore: f.riskScore as number,
          }))
      : [];
  const maxCohraLevel = maxRiskScore !== null ? convertMatrixScoreToCohraLevel(maxRiskScore) : null;

  return {
    factors,
    evaluatedCount: evaluated.length,
    totalFactors: factors.length,
    internalMaxSummary: {
      evaluatedCount: evaluated.length,
      maxRiskScore,
      worstFactors,
      maxCohraLevel,
      internalAlarpMapping: mapPsychosocialCohraToAlarp(
        maxCohraLevel,
        'حداقل یک عامل را با انتخاب S و L تکمیل کنید.'
      ),
      summaryBadgeLabel: APP_INTERNAL_MAX_RS_BADGE,
    },
    citations: [
      SEC_10_2_4_CITATION,
      TABLE_10_14_CITATION,
      TABLE_10_15_CITATION,
      TABLE_10_16_CITATION,
      TABLE_10_17_CITATION,
      TABLE_10_18_CITATION,
      TABLE_10_19_CITATION,
      TABLE_14_20_CITATION,
    ],
  };
}

// =============================================================================
// 2. TAB 2: HSE INDICATOR TOOL - GROUP ASSESSMENT (SEC 10.2.1, TABLES 10-2..10-5)
// =============================================================================

export type HseDimensionKey =
  | 'demands'
  | 'control'
  | 'managers_support'
  | 'peer_support'
  | 'relationships'
  | 'role'
  | 'change';

export type HseLikertRawValue = 1 | 2 | 3 | 4 | 5;
export type HseItemValence = 'favorable' | 'unfavorable';
export type HseCombinationMethod = 'mean_of_dimensions' | 'mean_of_items';

export interface HseLikertOption {
  value: HseLikertRawValue;
  label: string;
  altLabels?: ReadonlyArray<string>;
  description: string;
}

export const HSE_LIKERT_OPTIONS: ReadonlyArray<HseLikertOption> = [
  {
    value: 1,
    label: 'هرگز',
    description: 'این وضعیت اصلاً در شرایط کاری یا احساس فرد وجود ندارد.',
  },
  {
    value: 2,
    label: 'به ندرت',
    description: 'شرایط یا احساس مورد نظر در ۲۵٪ اوقات وجود دارد.',
  },
  {
    value: 3,
    label: 'بعضی اوقات',
    altLabels: ['گاهی'],
    description: 'شرایط یا احساس مورد نظر در ۵۰٪ مواقع وجود دارد.',
  },
  {
    value: 4,
    label: 'اغلب',
    description: 'شرایط یا احساس مورد نظر در ۷۵٪ مواقع وجود دارد.',
  },
  {
    value: 5,
    label: 'همواره',
    description: 'شرایط یا احساس مورد نظر در عمل تقریباً همیشه وجود دارد.',
  },
];

export interface HseDimensionSpec {
  key: HseDimensionKey;
  title: string;
  valence: HseItemValence;
  itemNumbers: ReadonlyArray<number>;
  totalItems: number;
  minRequired: number;
}

export const HSE_DIMENSIONS: ReadonlyArray<HseDimensionSpec> = [
  {
    key: 'demands',
    title: 'تقاضا',
    valence: 'unfavorable',
    itemNumbers: [3, 6, 9, 12, 16, 18, 20, 22],
    totalItems: 8,
    minRequired: 6,
  },
  {
    key: 'control',
    title: 'کنترل',
    valence: 'favorable',
    itemNumbers: [2, 10, 15, 19, 25, 30],
    totalItems: 6,
    minRequired: 4,
  },
  {
    key: 'managers_support',
    title: 'حمایت سرپرست',
    valence: 'favorable',
    itemNumbers: [8, 23, 29, 33, 35],
    totalItems: 5,
    minRequired: 4,
  },
  {
    key: 'peer_support',
    title: 'حمایت همکاران',
    valence: 'favorable',
    itemNumbers: [7, 24, 27, 31],
    totalItems: 4,
    minRequired: 3,
  },
  {
    key: 'relationships',
    title: 'ارتباطات',
    valence: 'unfavorable',
    itemNumbers: [5, 14, 21, 34],
    totalItems: 4,
    minRequired: 3,
  },
  {
    key: 'role',
    title: 'نقش',
    valence: 'favorable',
    itemNumbers: [1, 4, 11, 13, 17],
    totalItems: 5,
    minRequired: 4,
  },
  {
    key: 'change',
    title: 'تغییرات',
    valence: 'favorable',
    itemNumbers: [26, 28, 32],
    totalItems: 3,
    minRequired: 2,
  },
];

export interface HseItemSpec {
  number: number;
  text: string;
  dimension: HseDimensionKey;
  valence: HseItemValence;
}

const RAW_HSE_ITEM_TEXTS: ReadonlyArray<{ number: number; text: string }> = [
  { number: 1, text: 'از توقعاتی که در محل کار از من دارند، به روشنی آگاه هستم.' },
  { number: 2, text: 'تصمیم‌گیری زمان استراحت در حین کار بر عهده خودم است.' },
  { number: 3, text: 'فرصت کافی برای انجام کارها و وظایفم ندارم.' },
  { number: 4, text: 'می‌دانم چگونه کارم را انجام دهم.' },
  { number: 5, text: 'من با تحمل الفاظ زشت و کردار نامطلوب دیگران در معرض آزارم.' },
  {
    number: 6,
    text: 'گروه‌های شغلی مختلف در محل کار از من کارهایی می‌خواهند که انجام این کارها با هم همخوانی و سنخیت ندارند.',
  },
  { number: 7, text: 'زمانی که با مشکل کاری مواجهم همکارانم کمکم می‌کنند.' },
  { number: 8, text: 'درباره کاری که انجام می‌دهم بازخورد مثبت و حمایتی دریافت می‌کنم.' },
  { number: 9, text: 'من مجبورم خیلی فشرده کار کنم.' },
  { number: 10, text: 'اختیار سرعت انجام کار بر عهده خودم است.' },
  { number: 11, text: 'از وظایف و مسئولیت‌هایم آگاهی دارم.' },
  { number: 12, text: 'به علت حجم زیاد کار برخی از وظایفم را نادیده می‌گیرم.' },
  { number: 13, text: 'از اهداف و دیدگاه‌های سازمان/شرکت خود آگاهی دارم.' },
  { number: 14, text: 'میان همکارانم برخورد و تنش وجود دارد.' },
  { number: 15, text: 'در انجام کارهایم حق انتخاب دارم.' },
  { number: 16, text: 'مدت استراحت در حین کار کافی نیست.' },
  { number: 17, text: 'من از نقش کارم در پیشبرد اهداف سازمان آگاه هستم.' },
  { number: 18, text: 'من مجبورم ساعات طولانی کار کنم.' },
  { number: 19, text: 'نحوه انجام کار بر عهده خودم است.' },
  { number: 20, text: 'من مجبورم سریع کار کنم.' },
  { number: 21, text: 'من در محیط کار با تهدید و اذیت مواجه هستم.' },
  { number: 22, text: 'زمان اختصاص‌یافته برای انجام کارهایم کافی نیست.' },
  { number: 23, text: 'من می‌توانم در برخورد با مشکلات کار روی کمک سرپرستم حساب باز کنم.' },
  { number: 24, text: 'در صورت نیاز به کمک و حمایت همکارانم به من کمک می‌کنند.' },
  { number: 25, text: 'درباره نحوه انجام کارها، ایده و نظراتی دارم.' },
  { number: 26, text: 'من می‌توانم درباره تغییرات در کارم نظر بدهم.' },
  { number: 27, text: 'در محیط کار همکارانم به من احترام می‌گذارند.' },
  { number: 28, text: 'با کارکنان درباره تغییرات کاری مشورت می‌شود.' },
  { number: 29, text: 'مواردی را که ناراحتم می‌کند می‌توانم با سرپرستم در میان بگذارم.' },
  { number: 30, text: 'انتخاب زمان نوبت‌های کاری به عهده خودم است.' },
  { number: 31, text: 'همکارانم به حرف‌های من درباره مشکلات کاری گوش می‌دهند.' },
  { number: 32, text: 'از عملی و اجرایی بودن تغییرهای ایجادشده در کارم اطمینان دارم.' },
  { number: 33, text: 'برای انجام دادن وظایفم از حمایت روحی و روانی برخوردارم.' },
  { number: 34, text: 'در محیط کارم روابط تنش‌زا وجود دارد.' },
  { number: 35, text: 'سرپرستم در محیط کار مرا تشویق می‌کند.' },
];

export const HSE_ITEMS: ReadonlyArray<HseItemSpec> = RAW_HSE_ITEM_TEXTS.map((item) => {
  const dim = HSE_DIMENSIONS.find((d) => d.itemNumbers.includes(item.number));
  if (!dim) {
    throw new Error(`گویه ${item.number} در جدول ۱۰-۴ نگاشت نشده است.`);
  }
  return {
    number: item.number,
    text: item.text,
    dimension: dim.key,
    valence: dim.valence,
  };
});

const HSE_ITEM_MAP = new Map<number, HseItemSpec>(HSE_ITEMS.map((item) => [item.number, item]));

export function scoreHseItem(
  itemNumber: number,
  rawResponse: HseLikertRawValue | number | null | undefined
): number | null {
  if (rawResponse === null || rawResponse === undefined) return null;
  if (
    typeof rawResponse !== 'number' ||
    !Number.isInteger(rawResponse) ||
    rawResponse < 1 ||
    rawResponse > 5
  ) {
    return null;
  }
  const spec = HSE_ITEM_MAP.get(itemNumber);
  if (!spec) return null;
  return spec.valence === 'unfavorable' ? 6 - rawResponse : rawResponse;
}

export type HseResponseRateStatus =
  | 'unknown_total'
  | 'invalid_total'
  | 'warning_below_50'
  | 'boundary_50'
  | 'acceptable_50_60'
  | 'desirable_60_70'
  | 'good_70_80'
  | 'very_good_above_80';

export interface HseResponseRateEvaluation {
  respondentCount: number;
  totalTargetEmployees: number | null;
  ratePercent: number | null;
  status: HseResponseRateStatus;
  label: string;
  isRepresentativeWarning: boolean;
}

export function classifyHseResponseRate(
  respondentCount: number,
  totalTargetEmployees: number | null
): HseResponseRateEvaluation {
  if (
    totalTargetEmployees === null ||
    totalTargetEmployees === undefined ||
    !Number.isFinite(totalTargetEmployees) ||
    totalTargetEmployees <= 0
  ) {
    return {
      respondentCount,
      totalTargetEmployees: null,
      ratePercent: null,
      status: 'unknown_total',
      label: 'تعداد کل کارکنان هدف وارد نشده است — نرخ پاسخ قابل محاسبه نیست.',
      isRepresentativeWarning: false,
    };
  }
  if (!Number.isInteger(totalTargetEmployees) || respondentCount > totalTargetEmployees) {
    return {
      respondentCount,
      totalTargetEmployees,
      ratePercent: null,
      status: 'invalid_total',
      label: 'تعداد کل کارکنان هدف باید عدد صحیح و بزرگ‌تر یا مساوی تعداد پاسخ‌دهندگان باشد.',
      isRepresentativeWarning: true,
    };
  }

  const ratePercent = (respondentCount / totalTargetEmployees) * 100;
  if (ratePercent < 50) {
    return {
      respondentCount,
      totalTargetEmployees,
      ratePercent,
      status: 'warning_below_50',
      label: 'کمتر از ۵۰٪ — هشدار: داده‌ها نماینده‌ی سازمان نیستند',
      isRepresentativeWarning: true,
    };
  }
  if (Math.abs(ratePercent - 50) < 1e-9) {
    return {
      respondentCount,
      totalTargetEmployees,
      ratePercent,
      status: 'boundary_50',
      label: 'دقیقاً ۵۰٪ — مرزی (متن کتاب «بیش از ۵۰٪» را قابل قبول می‌داند)',
      isRepresentativeWarning: true,
    };
  }
  if (ratePercent <= 60) {
    return {
      respondentCount,
      totalTargetEmployees,
      ratePercent,
      status: 'acceptable_50_60',
      label: 'قابل قبول (>۵۰٪ تا ۶۰٪)',
      isRepresentativeWarning: false,
    };
  }
  if (ratePercent <= 70) {
    return {
      respondentCount,
      totalTargetEmployees,
      ratePercent,
      status: 'desirable_60_70',
      label: 'مطلوب (>۶۰٪ تا ۷۰٪)',
      isRepresentativeWarning: false,
    };
  }
  if (ratePercent <= 80) {
    return {
      respondentCount,
      totalTargetEmployees,
      ratePercent,
      status: 'good_70_80',
      label: 'خوب (>۷۰٪ تا ۸۰٪)',
      isRepresentativeWarning: false,
    };
  }
  return {
    respondentCount,
    totalTargetEmployees,
    ratePercent,
    status: 'very_good_above_80',
    label: 'بسیار خوب (>۸۰٪)',
    isRepresentativeWarning: false,
  };
}

/**
 * Exact linear-interpolation percentile matching Excel PERCENTILE.INC(values, p).
 */
export function computePercentileInc(values: ReadonlyArray<number>, p: number): number | null {
  if (!Array.isArray(values) || values.length === 0 || p < 0 || p > 1) return null;
  const sorted = [...values].filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (sorted.length === 0) return null;
  if (sorted.length === 1) return sorted[0];

  const rank = p * (sorted.length - 1);
  const lo = Math.floor(rank);
  const hi = Math.ceil(rank);
  if (lo === hi) return sorted[lo];
  const frac = rank - lo;
  return sorted[lo] + frac * (sorted[hi] - sorted[lo]);
}

export type HseIndividualRiskCategory =
  | 'خیلی نامطلوب'
  | 'نامطلوب'
  | 'مطلوب'
  | 'خیلی مطلوب';

export type HseRespondentClassificationStatus =
  | 'classified'
  | 'unverified_boundary'
  | 'incomplete_dimensions'
  | 'not_issued_insufficient_sample';

export interface HseRespondentInput {
  id: string;
  label?: string;
  answers: Record<number, HseLikertRawValue | null | undefined>;
}

export interface HseDimensionScoreResult {
  key: HseDimensionKey;
  title: string;
  valence: HseItemValence;
  answeredCount: number;
  totalItems: number;
  minRequired: number;
  isValid: boolean;
  meanScore: number | null;
}

export interface HseRespondentEvaluation {
  id: string;
  label: string;
  answeredItemsCount: number;
  dimensionScores: Record<HseDimensionKey, HseDimensionScoreResult>;
  missingDimensions: HseDimensionKey[];
  totalScore: number | null;
  classificationStatus: HseRespondentClassificationStatus;
  riskLevel: HseIndividualRiskCategory | null;
  rankNumber: 1 | 2 | 3 | 4 | null;
  rankLabel: string | null;
  colorCode: MatrixRiskColor | null;
  actionUrgency: string | null;
  matchedBoundaryCutoff: 'P20' | 'P50' | 'P80' | null;
  boundaryWarning: string | null;
  alarpMapping: PsychosocialAlarpMappingResult;
}

export interface HseGroupDimensionSummary {
  key: HseDimensionKey;
  title: string;
  valence: HseItemValence;
  minRequired: number;
  validRespondentsCount: number;
  incompleteRespondentsCount: number;
  groupMean: number | null;
}

export interface HseDistributionBucket {
  bucketKey:
    | 'خیلی نامطلوب'
    | 'نامطلوب'
    | 'مطلوب'
    | 'خیلی مطلوب'
    | 'تأییدنشده (مرزی)'
    | 'ناقص (خارج از محاسبه)';
  count: number;
  percentOfAll: number;
  percentOfClassified: number | null;
}

export interface HseGroupEvaluationResult {
  totalRespondentsCount: number;
  validTotalScoreCount: number;
  incompleteRespondentsCount: number;
  minRespondentsThreshold: number;
  combinationMethod: HseCombinationMethod;
  combinationBadgeLabel: typeof HSE_COMBINE_INFERRED_BADGE;
  percentileBadgeLabel: typeof HSE_PERCENTILE_INFERRED_BADGE;
  minRespondentsBadgeLabel: typeof HSE_MIN_RESPONDENTS_INTERNAL_BADGE;
  responseRate: HseResponseRateEvaluation;
  canIssueRiskLevels: boolean;
  riskIssuanceBlockReason: string | null;
  cutoffs: {
    p20: number | null;
    p50: number | null;
    p80: number | null;
  };
  dimensionSummaries: HseGroupDimensionSummary[];
  distribution: HseDistributionBucket[];
  respondents: HseRespondentEvaluation[];
  citations: PsychosocialBookCitation[];
}

const HSE_ALARP_MAP: Record<HseIndividualRiskCategory, AlarpStatus> = {
  'خیلی مطلوب': 'پذیرفتنی',
  مطلوب: 'قابل تحمل',
  نامطلوب: 'محدوده ALARP',
  'خیلی نامطلوب': 'غیرقابل تحمل',
};

const PERCENTILE_MATCH_EPS = 1e-9;

function mapHseCategoryToAlarp(
  category: HseIndividualRiskCategory | null,
  reasonIfNull: string
): PsychosocialAlarpMappingResult {
  if (!category) {
    return {
      alarpStatus: null,
      isAppInternalMapping: true,
      mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
      explanation: reasonIfNull,
    };
  }
  const alarpStatus = HSE_ALARP_MAP[category];
  return {
    alarpStatus,
    isAppInternalMapping: true,
    mappingBadgeLabel: APP_INTERNAL_ALARP_BADGE,
    explanation: `سطح فردی «${category}» جدول ۱۰-۵ به صورت داخلی به «${alarpStatus}» نگاشت شد.`,
  };
}

export function evaluateHseGroup(input: {
  respondents: ReadonlyArray<HseRespondentInput>;
  totalTargetEmployees: number | null;
  combinationMethod?: HseCombinationMethod;
  minRespondents?: number;
}): HseGroupEvaluationResult {
  const combinationMethod: HseCombinationMethod =
    input.combinationMethod === 'mean_of_items' ? 'mean_of_items' : 'mean_of_dimensions';
  const rawMin = input.minRespondents ?? 10;
  const minRespondentsThreshold =
    Number.isInteger(rawMin) && rawMin >= 2 ? rawMin : 10;

  const responseRate = classifyHseResponseRate(
    input.respondents.length,
    input.totalTargetEmployees
  );

  // Pass 1: score items, compute dimension means, compute individual total score if ALL 7 dims meet Table 10-4 minRequired
  const intermediate = input.respondents.map((resp, idx) => {
    const dimensionScores = {} as Record<HseDimensionKey, HseDimensionScoreResult>;
    const missingDimensions: HseDimensionKey[] = [];
    let allScoredSum = 0;
    let answeredItemsCount = 0;

    for (const dim of HSE_DIMENSIONS) {
      let dimSum = 0;
      let dimAnswered = 0;
      for (const itemNo of dim.itemNumbers) {
        const raw = resp.answers?.[itemNo];
        const scored = scoreHseItem(itemNo, raw);
        if (scored !== null) {
          dimSum += scored;
          dimAnswered += 1;
          allScoredSum += scored;
          answeredItemsCount += 1;
        }
      }
      const isValid = dimAnswered >= dim.minRequired;
      if (!isValid) missingDimensions.push(dim.key);
      dimensionScores[dim.key] = {
        key: dim.key,
        title: dim.title,
        valence: dim.valence,
        answeredCount: dimAnswered,
        totalItems: dim.totalItems,
        minRequired: dim.minRequired,
        isValid,
        meanScore: isValid && dimAnswered > 0 ? dimSum / dimAnswered : null,
      };
    }

    let totalScore: number | null = null;
    if (missingDimensions.length === 0) {
      if (combinationMethod === 'mean_of_dimensions') {
        const dimMeans = HSE_DIMENSIONS.map((d) => dimensionScores[d.key].meanScore as number);
        totalScore = dimMeans.reduce((acc, v) => acc + v, 0) / HSE_DIMENSIONS.length;
      } else if (answeredItemsCount > 0) {
        totalScore = allScoredSum / answeredItemsCount;
      }
    }

    return {
      id: resp.id || `resp-${idx + 1}`,
      label: (resp.label || '').trim() || `نفر ${idx + 1}`,
      answeredItemsCount,
      dimensionScores,
      missingDimensions,
      totalScore,
    };
  });

  // Group dimension summaries across valid respondents per dimension
  const dimensionSummaries: HseGroupDimensionSummary[] = HSE_DIMENSIONS.map((dim) => {
    const validVals = intermediate
      .map((r) => r.dimensionScores[dim.key].meanScore)
      .filter((v): v is number => v !== null);
    return {
      key: dim.key,
      title: dim.title,
      valence: dim.valence,
      minRequired: dim.minRequired,
      validRespondentsCount: validVals.length,
      incompleteRespondentsCount: intermediate.length - validVals.length,
      groupMean:
        validVals.length > 0
          ? validVals.reduce((acc, v) => acc + v, 0) / validVals.length
          : null,
    };
  });

  const validTotalScores = intermediate
    .map((r) => r.totalScore)
    .filter((v): v is number => v !== null);

  const validTotalScoreCount = validTotalScores.length;
  const incompleteRespondentsCount = intermediate.length - validTotalScoreCount;
  const canIssueRiskLevels = validTotalScoreCount >= minRespondentsThreshold;

  const p20 = canIssueRiskLevels ? computePercentileInc(validTotalScores, 0.2) : null;
  const p50 = canIssueRiskLevels ? computePercentileInc(validTotalScores, 0.5) : null;
  const p80 = canIssueRiskLevels ? computePercentileInc(validTotalScores, 0.8) : null;

  const riskIssuanceBlockReason = canIssueRiskLevels
    ? null
    : validTotalScoreCount === 0
      ? 'هیچ پاسخ‌دهنده‌ای با تکمیل حداقل گویه‌های لازم جدول ۱۰-۴ در هر ۷ بُعد وجود ندارد؛ برش‌های صدکی و سطح ریسک صادر نمی‌شود.'
      : `تعداد پاسخ‌دهندگان دارای امتیاز کل معتبر (${validTotalScoreCount} نفر) کمتر از حداقل داخلی (${minRespondentsThreshold} نفر) است؛ بر اساس قاعده‌ی داخلی برنامه (نه کتاب)، سطح ریسک جدول ۱۰-۵ صادر نمی‌شود و فقط امتیاز ابعاد نمایش داده می‌شود.`;

  // Pass 2: Classify respondents when canIssueRiskLevels is true
  const respondents: HseRespondentEvaluation[] = intermediate.map((item) => {
    if (item.totalScore === null) {
      return {
        ...item,
        classificationStatus: 'incomplete_dimensions',
        riskLevel: null,
        rankNumber: null,
        rankLabel: null,
        colorCode: null,
        actionUrgency: null,
        matchedBoundaryCutoff: null,
        boundaryWarning: 'حداقل یک بُعد کمتر از حد نصاب جدول ۱۰-۴ پاسخ داشته است؛ امتیاز کل محاسبه نشد.',
        alarpMapping: mapHseCategoryToAlarp(null, 'بُعد یا ابعاد ناقص طبق جدول ۱۰-۴.'),
      };
    }

    if (!canIssueRiskLevels || p20 === null || p50 === null || p80 === null) {
      return {
        ...item,
        classificationStatus: 'not_issued_insufficient_sample',
        riskLevel: null,
        rankNumber: null,
        rankLabel: null,
        colorCode: null,
        actionUrgency: null,
        matchedBoundaryCutoff: null,
        boundaryWarning: riskIssuanceBlockReason,
        alarpMapping: mapHseCategoryToAlarp(null, 'تعداد نمونه کمتر از حد نصاب داخلی است.'),
      };
    }

    const s = item.totalScore;
    const hitP20 = Math.abs(s - p20) < PERCENTILE_MATCH_EPS;
    const hitP50 = Math.abs(s - p50) < PERCENTILE_MATCH_EPS;
    const hitP80 = Math.abs(s - p80) < PERCENTILE_MATCH_EPS;

    if (hitP20 || hitP50 || hitP80) {
      const matched: 'P20' | 'P50' | 'P80' = hitP20 ? 'P20' : hitP50 ? 'P50' : 'P80';
      const warning = `${UNVERIFIED_BOUNDARY_BADGE}: امتیاز فرد دقیقاً برابر برش ${matched} است و مرزبندی شمول در جدول ۱۰-۵ صراحت ندارد.`;
      return {
        ...item,
        classificationStatus: 'unverified_boundary',
        riskLevel: null,
        rankNumber: null,
        rankLabel: null,
        colorCode: null,
        actionUrgency: null,
        matchedBoundaryCutoff: matched,
        boundaryWarning: warning,
        alarpMapping: mapHseCategoryToAlarp(null, warning),
      };
    }

    if (s < p20) {
      const cat: HseIndividualRiskCategory = 'خیلی نامطلوب';
      return {
        ...item,
        classificationStatus: 'classified',
        riskLevel: cat,
        rankNumber: 4,
        rankLabel: '۴ (خیلی زیاد)',
        colorCode: 'قرمز',
        actionUrgency: 'نیاز به اقدام خیلی سریع',
        matchedBoundaryCutoff: null,
        boundaryWarning: null,
        alarpMapping: mapHseCategoryToAlarp(cat, ''),
      };
    }

    if (s < p50) {
      const cat: HseIndividualRiskCategory = 'نامطلوب';
      return {
        ...item,
        classificationStatus: 'classified',
        riskLevel: cat,
        rankNumber: 3,
        rankLabel: '۳ (زیاد)',
        colorCode: 'نارنجی',
        actionUrgency: 'اقدامات اصلاحی در آینده نزدیک',
        matchedBoundaryCutoff: null,
        boundaryWarning: null,
        alarpMapping: mapHseCategoryToAlarp(cat, ''),
      };
    }

    if (s < p80) {
      const cat: HseIndividualRiskCategory = 'مطلوب';
      return {
        ...item,
        classificationStatus: 'classified',
        riskLevel: cat,
        rankNumber: 2,
        rankLabel: '۲ (متوسط)',
        colorCode: 'آبی',
        actionUrgency: 'وجود فرصت‌هایی برای بهبود وضعیت کار و میزان استرس',
        matchedBoundaryCutoff: null,
        boundaryWarning: null,
        alarpMapping: mapHseCategoryToAlarp(cat, ''),
      };
    }

    const cat: HseIndividualRiskCategory = 'خیلی مطلوب';
    return {
      ...item,
      classificationStatus: 'classified',
      riskLevel: cat,
      rankNumber: 1,
      rankLabel: '۱ (کم)',
      colorCode: 'سبز',
      actionUrgency: 'نگهداری شرایط کاری طبق وضع موجود',
      matchedBoundaryCutoff: null,
      boundaryWarning: null,
      alarpMapping: mapHseCategoryToAlarp(cat, ''),
    };
  });

  const bucketKeys: ReadonlyArray<HseDistributionBucket['bucketKey']> = [
    'خیلی نامطلوب',
    'نامطلوب',
    'مطلوب',
    'خیلی مطلوب',
    'تأییدنشده (مرزی)',
    'ناقص (خارج از محاسبه)',
  ];
  const classifiedCount = respondents.filter(
    (r) => r.classificationStatus === 'classified'
  ).length;
  const totalCount = respondents.length;

  const distribution: HseDistributionBucket[] = bucketKeys.map((bucketKey) => {
    const count = respondents.filter((r) => {
      if (bucketKey === 'ناقص (خارج از محاسبه)') {
        return r.classificationStatus === 'incomplete_dimensions';
      }
      if (bucketKey === 'تأییدنشده (مرزی)') {
        return r.classificationStatus === 'unverified_boundary';
      }
      return r.classificationStatus === 'classified' && r.riskLevel === bucketKey;
    }).length;
    return {
      bucketKey,
      count,
      percentOfAll: totalCount > 0 ? (count / totalCount) * 100 : 0,
      percentOfClassified:
        classifiedCount > 0 &&
        bucketKey !== 'ناقص (خارج از محاسبه)' &&
        bucketKey !== 'تأییدنشده (مرزی)'
          ? (count / classifiedCount) * 100
          : null,
    };
  });

  return {
    totalRespondentsCount: totalCount,
    validTotalScoreCount,
    incompleteRespondentsCount,
    minRespondentsThreshold,
    combinationMethod,
    combinationBadgeLabel: HSE_COMBINE_INFERRED_BADGE,
    percentileBadgeLabel: HSE_PERCENTILE_INFERRED_BADGE,
    minRespondentsBadgeLabel: HSE_MIN_RESPONDENTS_INTERNAL_BADGE,
    responseRate,
    canIssueRiskLevels,
    riskIssuanceBlockReason,
    cutoffs: { p20, p50, p80 },
    dimensionSummaries,
    distribution,
    respondents,
    citations: [
      SEC_10_2_1_CITATION,
      TABLE_10_2_CITATION,
      TABLE_10_3_CITATION,
      TABLE_10_4_CITATION,
      TABLE_10_5_CITATION,
    ],
  };
}

// =============================================================================
// 3. HSE GROUP CSV IMPORT / TEMPLATE HELPERS
// =============================================================================

export interface HseCsvParseResult {
  respondents: HseRespondentInput[];
  errors: string[];
}

function faToEnDigits(text: string): string {
  const fa = '۰۱۲۳۴۵۶۷۸۹';
  const ar = '٠١٢٣٤٥٦٧٨٩';
  return text
    .replace(/[۰-۹]/g, (d) => String(fa.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(ar.indexOf(d)));
}

function parseHseCellValue(rawCell: string): HseLikertRawValue | null | 'INVALID' {
  const cleaned = faToEnDigits(rawCell)
    .trim()
    .replace(/^["']|["']$/g, '')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ');
  if (!cleaned || cleaned === '-' || cleaned.toUpperCase() === 'NA' || cleaned.toUpperCase() === 'NULL') {
    return null;
  }
  if (cleaned === '1' || cleaned === 'هرگز') return 1;
  if (cleaned === '2' || cleaned === 'به ندرت' || cleaned === 'به‌ندرت') return 2;
  if (cleaned === '3' || cleaned === 'بعضی اوقات' || cleaned === 'گاهی' || cleaned === 'گاهی اوقات') return 3;
  if (cleaned === '4' || cleaned === 'اغلب') return 4;
  if (cleaned === '5' || cleaned === 'همواره') return 5;
  return 'INVALID';
}

export function parseHseRespondentsCsv(csvText: string): HseCsvParseResult {
  const normalized = csvText.replace(/^\uFEFF/, '').trim();
  if (!normalized) {
    return { respondents: [], errors: ['فایل CSV خالی است.'] };
  }
  const lines = normalized
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { respondents: [], errors: ['هیچ سطری در CSV یافت نشد.'] };
  }

  const delimiter = lines[0].includes(';') && !lines[0].includes(',') ? ';' : ',';
  const splitRow = (row: string) => row.split(delimiter).map((c) => c.trim().replace(/^["']|["']$/g, ''));

  const firstCells = splitRow(lines[0]);
  const qColumnIndexes = new Map<number, number>();
  let labelColumnIndex = -1;

  firstCells.forEach((header, idx) => {
    const h = faToEnDigits(header).trim().toLowerCase();
    const isQuestionCol = /^q?\s*\d{1,2}$/.test(h);
    if (
      !isQuestionCol &&
      (h.includes('نام') ||
        h.includes('شناسه') ||
        h.includes('name') ||
        h.includes('label') ||
        h.includes('respondent') ||
        h === 'id')
    ) {
      if (labelColumnIndex === -1) labelColumnIndex = idx;
    }
    const qMatch = h.match(/^q?\s*(\d{1,2})$/);
    if (qMatch) {
      const qNo = Number(qMatch[1]);
      if (qNo >= 1 && qNo <= 35) {
        qColumnIndexes.set(qNo, idx);
      }
    }
  });

  const hasHeader = qColumnIndexes.size > 0;
  const startLineIdx = hasHeader ? 1 : 0;

  if (!hasHeader) {
    // Positional fallback: 35 cols = Q1..Q35, 36+ cols = col0 label + Q1..Q35
    if (firstCells.length >= 36) {
      labelColumnIndex = 0;
      for (let q = 1; q <= 35; q++) qColumnIndexes.set(q, q);
    } else if (firstCells.length === 35) {
      for (let q = 1; q <= 35; q++) qColumnIndexes.set(q, q - 1);
    } else {
      return {
        respondents: [],
        errors: [
          'ساختار ستون‌های CSV معتبر نیست؛ ستون‌های Q1 تا Q35 (یا دقیقاً ۳۵ / ۳۶ ستون ترتیبی) لازم است.',
        ],
      };
    }
  }

  const respondents: HseRespondentInput[] = [];
  const errors: string[] = [];

  for (let i = startLineIdx; i < lines.length; i++) {
    const cells = splitRow(lines[i]);
    const label =
      labelColumnIndex >= 0 && cells[labelColumnIndex]
        ? cells[labelColumnIndex]
        : `ردیف ${i + (hasHeader ? 0 : 1)}`;
    const answers: Record<number, HseLikertRawValue | null> = {};

    let rowHasError = false;
    for (let q = 1; q <= 35; q++) {
      const colIdx = qColumnIndexes.get(q);
      if (colIdx === undefined || colIdx >= cells.length) {
        answers[q] = null;
        continue;
      }
      const parsed = parseHseCellValue(cells[colIdx]);
      if (parsed === 'INVALID') {
        errors.push(`سطر ${i + 1} (${label})، گویه ${q}: مقدار نامعتبر «${cells[colIdx]}» (فقط ۱ تا ۵ یا برچسب لیکرت جدول ۱۰-۳ مجاز است).`);
        rowHasError = true;
        answers[q] = null;
      } else {
        answers[q] = parsed;
      }
    }

    if (!rowHasError) {
      respondents.push({
        id: `csv-${i + 1}`,
        label,
        answers,
      });
    }
  }

  return { respondents, errors };
}

export function generateHseCsvTemplate(): string {
  const headers = ['نام_یا_شناسه', ...Array.from({ length: 35 }, (_, idx) => `Q${idx + 1}`)];
  const sampleAnswers = Array.from({ length: 35 }, (_, idx) => (idx % 2 === 0 ? '4' : '3'));
  const sampleRow = ['نمونه_نفر_۱', ...sampleAnswers];
  return `${headers.join(',')}\n${sampleRow.join(',')}\n`;
}

// =============================================================================
// 4. STAGE 2 METADATA (UI PLACEHOLDERS ONLY — NO STAGE 2 CALCULATIONS YET)
// =============================================================================

export type Stage2TabId = 'osi_orq' | 'posq' | 'mbi' | 'mfi' | 'wai';

export interface Stage2MethodPlaceholder {
  id: Stage2TabId;
  tabName: string;
  chip: string;
  title: string;
  section: string;
  tablesRef: string;
  description: string;
}

export const STAGE2_PSYCHOSOCIAL_PLACEHOLDERS: ReadonlyArray<Stage2MethodPlaceholder> = [
  {
    id: 'osi_orq',
    tabName: '۳. ابزار OSI-ORQ',
    chip: 'به‌زودی · بخش ۱۰.۲.۲',
    title: 'ابزار استرس شغلی آسیپو (OSI-ORQ)',
    section: 'بخش ۲-۲-۱۰',
    tablesRef: 'جداول ۱۰-۶ تا ۱۰-۹ و رابطه‌های ۱۰-۱ و ۱۰-۲',
    description:
      'پرسشنامه ۶۰ گویه‌ای در شش بُعد (گرانباری، بی‌کفایتی، ابهام، محدوده نقش، مسئولیت و محیط فیزیکی) با تبدیل نمره Z و T و طبقه‌بندی ۴ سطحی.',
  },
  {
    id: 'posq',
    tabName: '۴. پرسشنامه POSQ',
    chip: 'به‌زودی · بخش ۱۰.۲.۳',
    title: 'پرسشنامه استرس شغلی فیلیپ ال. رایس (POSQ)',
    section: 'بخش ۳-۲-۱۰',
    tablesRef: 'جداول ۱۰-۱۰ تا ۱۰-۱۲',
    description:
      'ابزار ۵۷ گویه‌ای در سه بُعد روابط بین‌فردی، وضعیت جسمانی و علایق شغلی با طیف پنج‌گزینه‌ای.',
  },
  {
    id: 'mbi',
    tabName: '۵. فرسودگی MBI',
    chip: 'به‌زودی · بخش ۱۰.۳.۱',
    title: 'ابزار ارزیابی فرسودگی شغلی مسلش (MBI)',
    section: 'بخش ۱-۳-۱۰',
    tablesRef: 'جداول ۱۰-۲۰ تا ۱۰-۲۴',
    description:
      'پرسشنامه ۲۲ گویه‌ای در سه بُعد خستگی عاطفی (EE)، مسخ شخصیت (DP) و ناکارآمدی فردی (PA) در طیف ۷ گزینه‌ای.',
  },
  {
    id: 'mfi',
    tabName: '۶. خستگی MFI',
    chip: 'به‌زودی · بخش ۱۰.۴.۱',
    title: 'ارزیابی چندبعدی خستگی به روش اسمتس (MFI)',
    section: 'بخش ۱-۴-۱۰',
    tablesRef: 'جداول ۱۰-۲۵ تا ۱۰-۲۷',
    description:
      'ابزار ۲۰ گویه‌ای پنج‌بعدی (خستگی عمومی، خستگی جسمی، کاهش فعالیت، کاهش انگیزه و خستگی ذهنی).',
  },
  {
    id: 'wai',
    tabName: '۷. شاخص WAI',
    chip: 'به‌زودی · بخش ۱۰.۵',
    title: 'شاخص توانایی کار (Work Ability Index - WAI)',
    section: 'بخش ۵-۱۰',
    tablesRef: 'جداول ۱۰-۲۸ تا ۱۰-۳۰',
    description:
      'سنجش تعادل توانایی جسمانی و ذهنی/روانی کارکنان در هفت بُعد و طبقه‌بندی ۴ سطحی.',
  },
];
