/**
 * @deprecated Legacy 16-Block Manual Corpus (Sidelined from Main RAG Path)
 *
 * The active Phase-2 RAG pipeline retrieves strictly from PostgreSQL `book_chunks`
 * via `src/services/bookIngestor.ts` and `src/services/bookRagService.ts`.
 * This file is retained solely as an archived reference.
 */
import { apiFetch } from './authService';

export interface BookChapterChunk {
  id: string;
  chapterNumber: number;
  chapterTitle: string;
  sectionTitle: string;
  category: 'chemical' | 'physical' | 'ergonomic' | 'psychosocial' | 'biological' | 'comprehensive';
  governingStandards: string[];
  quantitativeFormula?: string;
  formulaVariables?: Record<string, string>;
  thresholdCriteria: string;
  proceduralSteps: string[];
  recommendedControls: {
    engineering: string[];
    administrative: string[];
    ppe: string[];
  };
  petrochemicalApplication: string;
  keywords: string[];
  fullText: string;
}

export interface RagRetrievalResult {
  chunk: BookChapterChunk;
  score: number;
  matchReasons: string[];
}

export interface RagResponse {
  query: string;
  answer: string;
  retrievedChunks: Array<{
    chapterNumber: number;
    chapterTitle: string;
    sectionTitle: string;
    category: string;
    standards: string[];
    formula?: string;
    relevanceScore: number;
    matchReasons: string[];
  }>;
  modelUsed: 'gemini-3.8-flash' | 'local-expert-rag-synthesizer';
  isGrounded: boolean;
  latencyMs: number;
  timestamp: string;
}

// =========================================================================
// 16-CHAPTER DETAILED CORPUS (Dr. Mehdi Jahangiri Reference Book)
// =========================================================================

export const JAHANGIRI_BOOK_CHUNKS: BookChapterChunk[] = [
  // CHAPTER 1: Singapore MOM Semi-Quantitative
  {
    id: 'ch1_mom_overview',
    chapterNumber: 1,
    chapterTitle: 'روش نیمه‌کمی ارزیابی ریسک بهداشتی مواد شیمیایی (MOM Singapore)',
    sectionTitle: 'فرمول ماتریس ریسک و تعیین رتبه مواجهه (ER) و رتبه خطرزایی (HR)',
    category: 'chemical',
    governingStandards: ['Ministry of Manpower Singapore (MOM)', 'حدود مواجهه شغلی OEL وزارت بهداشت ایران', 'ACGIH TLVs'],
    quantitativeFormula: 'RR = sqrt(HR * ER)  |  تراز ریسک بین ۱ تا ۵',
    formulaVariables: {
      'HR': 'رتبه آسیب‌زایی ذاتی ماده شیمیایی (Hazard Rating: ۱ تا ۵) بر مبنای جملات خطر H-Phrases / R-Phrases یا LD50/LC50',
      'ER': 'رتبه مواجهه (Exposure Rating: ۱ تا ۵) بر مبنای نسبت غلظت اندازه‌گیری‌شده (E) به حد مجاز شغلی (OEL)',
      'RR': 'امتیاز تراز ریسک (Risk Rating)؛ مقادیر بالاتر از ۳ نیازمند اقدام فوری می‌باشند.'
    },
    thresholdCriteria: 'E/OEL < 0.1 => ER=1 | 0.1-0.5 => ER=2 | 0.5-1.0 => ER=3 | 1.0-2.0 => ER=4 | E/OEL > 2.0 => ER=5',
    proceduralSteps: [
      'شناسایی ماده شیمیایی و استخراج برگه‌های ایمنی مواد (SDS)',
      'تعیین رتبه خطر (HR) از ۱ تا ۵ با استفاده از کدهای خطر یا حد OEL ماده',
      'سنجش غلظت محیطی در هوای تنفسی (E) بر حسب ppm یا mg/m3 برای شیفت ۸ ساعته',
      'محاسبه نسبت E/OEL و اختصاص رتبه مواجهه (ER) از ۱ تا ۵',
      'محاسبه امتیاز نهایی با فرمول جذر حاصل‌ضرب: RR = sqrt(HR * ER) و تعیین اقدامات اصلاحی'
    ],
    recommendedControls: {
      engineering: ['نصب هود موضعی مکنده (LEV) با سرعت جذب در دهانه ۰.۵ m/s', 'سیستم‌های کوپلینگ خشک (Dry Disconnect) در بارگیری تانکرها', 'ونت بازیافت بخارات (VCU)'],
      administrative: ['کاهش زمان نوبت کاری در زون‌های فرآیندی', 'دستورالعمل پرج خطوط پیش از باز کردن فنج‌ها'],
      ppe: ['ماسک نیم‌صورت با کارتریج نوار قهوه‌ای (A2) برای بخارات آلی', 'دستکش نیتریل ضد نفوذ طبق استاندارد EN 374']
    },
    petrochemicalApplication: 'ارزیابی اپراتورهای سایت در مواجهه با حلال‌ها، بنزن، تولوئن، زایلن، استون و حلال‌های رسوب‌زدایی در واحدهای الفین و آروماتیک.',
    keywords: ['سنگاپور', 'mom', 'نیمه کمی', 'hr', 'er', 'rr', 'جذر', 'oel', 'حلال', 'بنزن', 'شیمیایی'],
    fullText: 'روش ارزیابی نیمه کمی وزارت نیروی انسانی سنگاپور (MOM) بر اساس تلفیق رتبه خطرزایی ذاتی ماده شیمیایی (HR) و رتبه مواجهه شاغلین (ER) استوار است. امتیاز ریسک با فرمول RR=sqrt(HR*ER) تعیین می‌شود. اگر غلظت اندازه‌گیری شده از حد مجاز OEL فراتر رود (ER>=4)، یا HR ماده برابر ۴ یا ۵ باشد، ریسک بالا تلقی شده و اعمال کنترل‌های مهندسی الزامی است.'
  },

  // CHAPTER 2: COSHH Essentials (UK HSE)
  {
    id: 'ch2_coshh_control_banding',
    chapterNumber: 2,
    chapterTitle: 'غربالگری خطرات بهداشتی مواد شیمیایی به روش COSHH Essentials',
    sectionTitle: 'ماتریس طبقه‌بندی کنترل باندینگ (Control Banding Matrix)',
    category: 'chemical',
    governingStandards: ['HSE UK Guidance HSG193', 'دستورالعمل کنترل باندینگ سازمان بین‌المللی کار (ILO)'],
    quantitativeFormula: 'Control Approach (1-4) = Matrix(Hazard Group A-E, Dustiness/Volatility, Scale of Use)',
    formulaVariables: {
      'Hazard Group': 'باند خطر A (کمترین) تا E (بالاترین خطرزایی شامل سرطان‌زایی و حساسیت تنفسی)',
      'Volatility': 'فراریت بر اساس دمای جوش مایعات و دمای کاری',
      'Scale of Use': 'میزان مصرف بر حسب گرم/میلی‌لیتر (کم)، کیلوگرم/لیتر (متوسط)، یا تن/مترمکعب (زیاد)'
    },
    thresholdCriteria: 'رویکرد ۱: تهویه عمومی | رویکرد ۲: تهویه موضعی (LEV) | رویکرد ۳: محصورسازی (Containment) | رویکرد ۴: اقدامات تخصصی (Special Advice)',
    proceduralSteps: [
      'تخصیص باند خطر (A تا E) بر مبنای کدهای R یا H در برگه SDS',
      'تعیین درجه غبارزایی برای جامدات (کم، متوسط، زیاد) یا فراریت برای مایعات',
      'تعیین مقیاس مصرف ماده شیمیایی در هر نوبت کاری',
      'تقاطع این سه پارامتر در ماتریس COSHH Essentials جهت تعیین رویکرد کنترلی (Control Approach)',
      'انتخاب کاربرگ کنترل استاندارد (Control Guidance Sheet) متناظر'
    ],
    recommendedControls: {
      engineering: ['محصورسازی کامل هوزینگ‌ها و پمپ‌های تزریق کاتالیست (Approach 3)', 'هاپرهای بسته با وکیوم انتقال مواد جامد (Approach 2)'],
      administrative: ['منطقه‌بندی بهداشتی (Zoning) محوطه تخلیه و بارگیری کاتالیست‌ها', 'پایش دوره‌ای نشتی اتصالات با دتکتور پرتابل'],
      ppe: ['ماسک تمام‌صورت فیلتردار نفوذناپذیر', 'لباس کار یکسره حفاظتی تایوک کلاس ۳']
    },
    petrochemicalApplication: 'تعیین نوع کنترل مهندسی برای پودرهای کاتالیست فلزی، مهارکننده‌های پلیمریزاسیون، و افزودنی‌های آب خنک‌کننده در پالایشگاه.',
    keywords: ['coshh', 'کنترل باندینگ', 'hse بریتانیا', 'باند خطر', 'فراریت', 'مقیاس مصرف', 'رویکرد کنترلی', 'کاتالیست'],
    fullText: 'روش COSHH Essentials انگلستان با طبقه‌بندی مواد در ۵ باند خطر (A تا E)، میزان فراریت بر مبنای دمای جوش، و مقدار مصرف، یکی از چهار رویکرد کنترلی شامل تهویه عمومی، تهویه موضعی، محصورسازی و مشاوره‌های فوق‌تخصصی را تجویز می‌کند.'
  },

  // CHAPTER 3: DREAM Dermal Assessment
  {
    id: 'ch3_dream_dermal',
    chapterNumber: 3,
    chapterTitle: 'ارزیابی ریسک مواجهه پوستی با مواد شیمیایی (مدل DREAM)',
    sectionTitle: 'مدل ارزیابی مواجهه پوستی (Dermal Exposure Assessment Method)',
    category: 'chemical',
    governingStandards: ['CEN/TR 15278', 'مدل ارزیابی پوست TNO و دانشگاه واخنینگن هلند'],
    quantitativeFormula: 'Total Dermal Risk = (Deposition + Transfer + Contact) * Permeation Coefficient',
    formulaVariables: {
      'Deposition': 'رسوب ذرات و بخارات هوابرد بر روی سطوح پوستی',
      'Transfer': 'انتقال فیزیکی آلاینده از سطوح آلوده به دست یا ساعد',
      'Contact': 'تماس غوطه‌وری یا پاشش مستقیم با مایع آلاینده',
      'Permeation': 'ضریب نفوذپذیری پوستی ماده (Log Kow و وزن مولکولی)'
    },
    thresholdCriteria: 'DREAM Score < 10: مواجهه بسیار کم | 10-30: مواجهه کم | 30-100: مواجهه متوسط | > 100: مواجهه شدید با ریسک سیستمیک',
    proceduralSteps: [
      'تفکیک فعالیت به وظایف جزئی و شناسایی سطوح تماس دست، بازو و تنه',
      'محاسبه پتانسیل مواجهه بیرونی (رسوب، انتقال و تماس غوطه‌وری)',
      'بررسی پوشش البسه کار و ضریب عبوردهی دستکش‌های محافظ',
      'محاسبه نمره واقعی مواجهه پوستی اندام‌های مختلف',
      'تعیین اقدامات مداخله‌ای جهت قطع مسیر تماس پوستی'
    ],
    recommendedControls: {
      engineering: ['استفاده از سیستم‌های آب‌بندی مکانیکی دابل (Double Mechanical Seal)', 'دوش و چشم‌شوی‌های اضطراری پدالی در مجاورت پمپ‌ها'],
      administrative: ['ممنوعیت شستشوی دست با حلال‌ها و بنزین صنعتی', 'دستورالعمل تعویض البسه آلوده به هیدروکربن'],
      ppe: ['دستکش‌های چندلایه بوتیل/نقره‌ای نفوذناپذیر طبق استاندارد EN 374', 'شیلد صورت پلی‌کربنات مقاوم در برابر پاشش سوزاننده‌ها']
    },
    petrochemicalApplication: 'بررسی جذب پوستی آمین‌ها، فنل، کاستیک سودا، اسید سولفوریک و هیدرازین در اپراتورهای تصفیه‌خانه آب و احیای رزین پالایشگاه.',
    keywords: ['پوست', 'dream', 'مواجهه پوستی', 'نفوذ پوستی', 'دستکش', 'پاشش', 'جذب پوستی', 'کاستیک', 'اسید'],
    fullText: 'مدل DREAM ارزیابی مواجهه پوستی را در سه لایه رسوب اتمسفری، انتقال از سطوح و تماس مستقیم با آلاینده برآورد کرده و با توجه به ضریب نفوذ شیمیایی ماده به پوست، شاخص ریسک پوستی را استخراج می‌نماید.'
  },

  // CHAPTER 4: Control Banding Nanotool
  {
    id: 'ch4_cb_nanotool',
    chapterNumber: 4,
    chapterTitle: 'ارزیابی ریسک نانومواد در محیط کار (CB Nanotool)',
    sectionTitle: 'ماتریس نانو و فاکتورهای شدت و احتمال مواجهه با نانوذرات',
    category: 'chemical',
    governingStandards: ['NIOSH Nanotechnology Guidance', 'CB Nanotool 2.0 (Zalk et al.)'],
    quantitativeFormula: 'Risk Level (RL 1-4) = Severity Score (0-100) x Probability Score (0-100)',
    formulaVariables: {
      'Severity Score': 'امتیاز شدت خطر بر مبنای حلالیت، سمیت سلولی، ساختار فیبری و مساحت سطحی نانوذره',
      'Probability Score': 'امتیاز احتمال مواجهه بر مبنای مقدار، شکل نانوماده (پودر/سوسپانسیون) و زمان تماس'
    },
    thresholdCriteria: 'RL 1: تهویه عمومی | RL 2: هود بخارات | RL 3: مهار کامل و ایزوله | RL 4: محفظه دستکش‌دار کامل (Glovebox)',
    proceduralSteps: [
      'شناسایی ویژگی‌های فیزیکوشیمیایی نانوذره (اندازه، مساحت سطحی، شکل فیبری)',
      'محاسبه فاکتور شدت (Severity Score) بر مبنای سمیت زمینه و نانواثرات',
      'محاسبه فاکتور احتمال (Probability Score) بر مبنای فرم و زمان کاربری',
      'تعیین سطح ریسک نانو (RL 1 تا RL 4)',
      'پیاده‌سازی مهار فیزیکی و فیلتراسیون با بازده بالا'
    ],
    recommendedControls: {
      engineering: ['محفظه ایزوله دستکش‌دار (Glovebox)', 'فیلتراسیون هوای رفت و برگشت با فیلتر هپا کلاس H14 (راندمان ۹۹.۹۹۵٪)'],
      administrative: ['منطقه دسترسی محدود به پرسنل دارای مجوز نانو', 'آموزش ویژه پروتکل‌های پاکسازی نانوذرات'],
      ppe: ['رسپیراتور تصفیه‌کننده هوای فشار مثبت (PAPR) با کارتریج HEPA', 'دستکش دولایه نیتریل بدون پودر']
    },
    petrochemicalApplication: 'سنتز نانوکاتالیست‌های زئولیتی در فرآیندهای ایزومریزاسیون و هیدروکراکینگ پالایشگاه بندر امام.',
    keywords: ['نانو', 'نانومواد', 'cb nanotool', 'گلاوباکس', 'فیلتر هپا', 'نانوکاتالیست', 'نانوذره'],
    fullText: 'روش ارزیابی نانومواد CB Nanotool 2.0 برای کنترل ریسک نانوذرات با ارزیابی خصوصیات سطح نانومتری و رفتارهای هوابرد نانوذرات، سطوح ریسک ۱ تا ۴ را جهت تجویز محفظه‌های ایزوله استخراج می‌کند.'
  },

  // CHAPTER 5: EPA IRIS Quantitative Cancer Risk
  {
    id: 'ch5_epa_cancer_risk',
    chapterNumber: 5,
    chapterTitle: 'ارزیابی کمی ریسک سرطان و نسبت خطر EPA (EPA IRIS)',
    sectionTitle: 'محاسبه ریسک فزون‌یافته مادام‌العمر سرطان (ELCR) و شاخص خطر غیرسرطانی (HQ)',
    category: 'chemical',
    governingStandards: ['US EPA Integrated Risk Information System (IRIS)', 'IARC Group 1 Carcinogens'],
    quantitativeFormula: 'ELCR = CDI * CSF  |  HQ = CDI / RfD',
    formulaVariables: {
      'CDI': 'دوز دریافتی روزانه در طول عمر (Chronic Daily Intake) به mg/kg/day',
      'CSF': 'فاکتور شیب سرطان‌زایی (Cancer Slope Factor) به (mg/kg/day)^-1',
      'ELCR': 'ریسک مازاد مادام‌العمر سرطان (Excess Lifetime Cancer Risk)',
      'RfD': 'دوز مرجع روزانه برای اثرات غیرسرطانی (Reference Dose)',
      'HQ': 'نسبت خطر (Hazard Quotient)؛ اگر HQ > 1 باشد ریسک غیرسرطانی غیرقابل قبول است.'
    },
    thresholdCriteria: 'ELCR < 1E-6: ریسک ناچیز و ایمن | 1E-6 تا 1E-4: محدوده قابل تحمل و نیازمند ALARP | ELCR > 1E-4: ریسک غیرقابل قبول بحرانی',
    proceduralSteps: [
      'اندازه‌گیری غلظت مزمن آلاینده در هوای تنفسی ایستگاه کاری (C)',
      'محاسبه دوز دریافتی روزانه (CDI) با فرمول: CDI = (C * IR * EF * ED) / (BW * AT)',
      'استخراج فاکتور شیب سرطان (CSF) یا غلظت مرجع (RfC) از پایگاه EPA IRIS',
      'محاسبه ELCR برای اثرات سرطان و HQ برای اثرات غیرسرطانی سیستمیک',
      'بررسی قرارگیری ریسک در محدوده قابل قبول De Minimis (کمتر از یک در میلیون)'
    ],
    recommendedControls: {
      engineering: ['سیستم‌های نمونه‌گیری حلقه بسته (Closed-Loop Needle Samplers)', 'سامانه‌های بازیافت بخار (Vapor Recovery Unit - VRU)', 'کاندنسرهای سرمازا'],
      administrative: ['معاینات ادواری انکولوژی و بیومانیتورینگ ادراری اسید ترانس‌موکونیک برای بنزن', 'کاهش طول دوره اشتغال در واحدهای بنزنی'],
      ppe: ['ماسک تمام‌صورت تنفسی با هوارسان فشار مثبت دائمی', 'لباس نفوذناپذیر مواد آروماتیک']
    },
    petrochemicalApplication: 'ارزیابی کمی ریسک سرطان‌زایی بنزن، ۱و۳-بوتادی‌ان، وینیل کلراید و اتیلن اکساید در پالایشگاه بندر امام.',
    keywords: ['سرطان', 'elcr', 'epa', 'iris', 'بنزن', 'csf', 'hq', 'دوز روزانه', 'مواد سرطان‌زا', 'شیمیایی'],
    fullText: 'روش EPA IRIS دقیق‌ترین متدولوژی کمی برای تعیین ریسک بروز سرطان شغلی است. با محاسبه دوز دریافتی روزانه (CDI) و ضرب در فاکتور شیب سرطان (CSF)، ریسک فزون‌یافته محاسبه می‌شود. تراز ریسک بالاتر از 1E-4 غیرقابل تحمل است.'
  },

  // CHAPTER 6: ACGIH Chemical Mixtures
  {
    id: 'ch6_acgih_mixtures',
    chapterNumber: 6,
    chapterTitle: 'ارزیابی ریسک مخلوط‌های شیمیایی و اثرات تجمعی (ACGIH Mixture)',
    sectionTitle: 'شاخص مواجهه تجمعی آلاینده‌های شیمیایی بر روی اندام هدف مشابه',
    category: 'chemical',
    governingStandards: ['ACGIH Threshold Limit Values (TLVs)', 'استاندارد OSHA 1910.1000(d)(2)'],
    quantitativeFormula: 'Em = (C1 / OEL1) + (C2 / OEL2) + ... + (Cn / OELn)  |  حد ایمن: Em <= 1.0',
    formulaVariables: {
      'Ci': 'غلظت اندازه‌گیری شده جز شیمیایی i در هوای محیط',
      'OELi': 'حد مواجهه شغلی مجاز همان جز شیمیایی i بر اساس TWA',
      'Em': 'شاخص مواجهه مخلوط (Equivalent Mixture Index)؛ در صورت Em > 1 مواجهه بیش از حد مجاز است.'
    },
    thresholdCriteria: 'Em <= 1.0: مواجهه مخلوط مجاز و در محدوده ایمن | Em > 1.0: تخطی از حد مجاز مواجهه و لزوم مداخله فوری',
    proceduralSteps: [
      'شناسایی تمامی اجزای موجود در مخلوط هوابرد و اندام هدف آسیب‌رسان (کبد، کلیه، سیستم اعصاب، ریه)',
      'سنجش همزمان غلظت تک‌تک اجزا با کروماتوگرافی گازی (GC/MS)',
      'بررسی مکانیسم سمیت؛ در صورت اثر افزایشی (Additive) یا هم‌افزا (Synergistic)',
      'محاسبه نسبت Ci/OELi برای هر جز و جمع زدن آن‌ها جهت استخراج Em',
      'در صورت Em > 1.0، ارتقای تهویه و طراحی اقدامات کنترلی مشترک'
    ],
    recommendedControls: {
      engineering: ['بازطراحی سیستم‌های تهویه عمومی و موضعی بر مبنای جمع جبری بار آلایندگی کل', 'شستشوی مداربسته خطوط انتقال هیدروکربن'],
      administrative: ['مدیریت ترکیب نوبت‌های کاری شستشو و تخلیه مخازن', 'پایش پیوسته گازهای آلی فرار (VOCs) با سنسورهای PID'],
      ppe: ['ماسک‌های ترکیبی چندمنظوره A2B2E2K2P3']
    },
    petrochemicalApplication: 'مواجهه همزمان پرسنل با ترکیبی از تولوئن، زایلن، بنزن و هگزان در واحد آروماتیک یا کارگاه‌های رنگ و سندبلاست.',
    keywords: ['مخلوط', 'تجمعی', 'acgih', 'em', 'افزایشی', 'هم‌افزا', 'اندام هدف', 'تولوئن', 'زایلن', 'هیدروکربن'],
    fullText: 'طبق استاندارد ACGIH، هنگامی که دو یا چند ماده شیمیایی با اثرات بیولوژیکی مشابه بر یک ارگان هدف وجود دارند، اثرات آن‌ها افزایشی در نظر گرفته شده و فرمول Em = sum(Ci/OELi) ملاک ارزیابی است. حتی اگر هر ماده به تنهایی زیر حد مجاز باشد، در صورت Em>1 مواجهه غیرمجاز است.'
  },

  // CHAPTER 7: Particle Size-Selective Sampling
  {
    id: 'ch7_dust_sampling',
    chapterNumber: 7,
    chapterTitle: 'ارزیابی ریسک ذرات استنشاقی، توراسیک و رسپیرابل (ISO 7708)',
    sectionTitle: 'نمونه‌برداری انتخابی اندازه ذرات و ارزیابی نفوذ به بخش آلوئولی ریه',
    category: 'chemical',
    governingStandards: ['ISO 7708:1995', 'ACGIH Particle Size-Selective Sampling Criteria', 'NIOSH 7500/0600'],
    quantitativeFormula: 'C_particle = (W2 - W1) / (FlowRate * Time)  |  مقایسه کسر رسپیرابل (d50 = 4 um) با OEL',
    formulaVariables: {
      'W1, W2': 'وزن اولیه و نهایی فیلتر توزین‌شده با ترازوی میکرو آنالیتیکال (میکروگرم)',
      'FlowRate': 'دبی جریان پمپ نمونه‌برداری کالیبره‌شده با سیکلون نایلونی دور (Dorr-Oliver: 1.7 L/min)',
      'Time': 'مدت زمان نمونه‌برداری در شیفت کاری (دقیقه)'
    },
    thresholdCriteria: 'سیلیس آزاد رسپیرابل OEL = 0.05 mg/m3 | ذرات استنشاقی کل OEL = 10 mg/m3 | ذرات رسپیرابل عمومی OEL = 3 mg/m3',
    proceduralSteps: [
      'انتخاب نمونه‌بردار مناسب (سیکلون آلومینیومی/نایلونی برای کسر رسپیرابل، هد IOM برای کسر استنشاقی)',
      'کالیبراسیون پمپ فردی نمونه‌برداری با فلومتر حباب صابونی اول و آخر شیفت',
      'نمونه‌برداری در ناحیه تنفسی کارگر در طول شیفت کامل کاری',
      'آنالیز دیفراکشن اشعه ایکس (XRD) برای اندازه‌گیری درصد سیلیس آزاد (کوارتز/کریستوبالیت)',
      'محاسبه غلظت و مقایسه با استاندارد ملی بهداشت حرفه‌ای'
    ],
    recommendedControls: {
      engineering: ['بگ‌فیلترهای غبارگیر پالس‌جت (Jet-Pulse Baghouse)', 'مرطوب‌سازی مستمر سطوح سندبلاست (Hydro-Blasting)', 'محفظه سرپوشیده هاپرهای تخلیه کاتالیست'],
      administrative: ['نظافت صنعتی با مکنده‌های ضد انفجار (Vacuuming) و ممنوعیت جارو کردن خشک', 'اسپیرومتری سالانه پرسنل'],
      ppe: ['ماسک نیم‌صورت سیلیکونی با فیلترهای ذره‌ای راندمان بالا کلاس P3 یا FFP3']
    },
    petrochemicalApplication: 'پایش گرد و غبار سیلیس در سندبلاست مخازن، غبار کاتالیست‌ها در واحد تبدیل کاتالیستی و ذرات کربن بلک در واحد پلیمر.',
    keywords: ['ذرات', 'رسپیرابل', 'سیلیس', 'سیکلون', 'سندبلاست', 'iso 7708', 'گردوغبار', 'توراسیک', 'فیلتر'],
    fullText: 'فصل ۷ کتاب دکتر جهانگیری به استانداردهای تفکیک ذرات معلق هوابرد به سه کسر استنشاقی (Inhalable)، سینه‌ای (Thoracic) و ریوی (Respirable) طبق ISO 7708 می‌پردازد. کسر رسپیرابل با قطر آئرودینامیکی زیر ۴ میکرون عمیق‌ترین نفوذ را به ریه دارد.'
  },

  // CHAPTER 8: Singapore WSH Noise & ISO 1999
  {
    id: 'ch8_noise_assessment',
    chapterNumber: 8,
    chapterTitle: 'ارزیابی ریسک صدا به روش WSH سنگاپور و استاندارد ISO 1999',
    sectionTitle: 'محاسبه دوز معادل صدا، تراز مواجهه روزانه (Lex,8h) و افت شنوایی دائم (NIPTS)',
    category: 'physical',
    governingStandards: ['ISO 1999:2013 Acoustics', 'Singapore Workplace Safety & Health (WSH) Noise Guidelines', 'استاندارد صدای وزارت بهداشت (۸۵ dBA)'],
    quantitativeFormula: 'Lex,8h = 10 * log10( (1/8) * sum( Ti * 10^(Lpi / 10) ) )  |  OEL = 85 dBA (ER=3 dB)',
    formulaVariables: {
      'Lex,8h': 'تراز مواجهه روزانه معادل نرمال‌شده به ۸ ساعت کار (dBA)',
      'Ti': 'مدت زمان حضور در ایستگاه کاری با تراز صدای معادل Lpi (ساعت)',
      'Lpi': 'تراز فشار صوت معادل اندازه‌گیری شده در ایستگاه i با شبکه وزنی A',
      'NIPTS': 'میزان افت دائم شنوایی ناشی از صدا (Noise-Induced Permanent Threshold Shift) طبق فرمول ISO 1999'
    },
    thresholdCriteria: 'Lex,8h < 82 dBA: ایمن | 82-85 dBA: تراز اقدام (Action Level - لزوم پایش) | > 85 dBA: غیرمجاز (الزام کنترل مهندسی و حفاظت شنوایی)',
    proceduralSteps: [
      'تهیه نقشه هم‌تراز صوتی (Noise Mapping) در محیط باز و فضاهای بسته واحد',
      'دزیمتری فردی کارگران با دزیمترهای متصل به یقه پیراهن در تمام طول شیفت',
      'محاسبه تراز معادل روزانه با فرمول تراز نرمال‌شده ۸ ساعته',
      'محاسبه شاخص کاهش صدای گوشی‌ها با روش NRR یا SNR طبق استانداردهای محافظتی',
      'اجرای برنامه حفاظت شنوایی (HCP) شامل ادیومتری دوره‌ای و کنترل مهندسی'
    ],
    recommendedControls: {
      engineering: ['نصب سایلنسرهای اکوستیک روی اگزوز ولوهای تخلیه بخار و گاز', 'کاور و انکلوژر اکوستیک دوجداره برای کمپرسورها با NRC > 0.85', 'عایق‌بندی جاذب لوله‌های پرفشار'],
      administrative: ['احداث اتاقک کنترل آکوستیک با هوای مطبوع در سایت', 'محدود کردن زمان مجاز حضور در زون‌های بالای ۹۰ دسی‌بل'],
      ppe: ['استفاده همزمان از ایرپلاگ سیلیکونی باکیفیت و ایرماف (Dual Protection) برای ترازهای بالای ۱۰۰ دسی‌بل']
    },
    petrochemicalApplication: 'پایش صدای توربین‌های گازی، کمپرسورهای سنتز، پمپ‌های فشار قوی آب‌نیرو و ولوهای افت فشار در پالایشگاه بندر امام.',
    keywords: ['صدا', 'lex8h', 'wsh', 'iso 1999', 'دسی‌بل', 'سایلنسر', 'شنوایی', 'دزیمتری', 'انکلوژر', 'فشار صوت'],
    fullText: 'روش ارزیابی صدای WSH سنگاپور و ISO 1999 تراز مواجهه روزانه فردی (Lex,8h) را محاسبه کرده و پتانسیل بروز افت دائم شنوایی (NIPTS) را شبیه‌سازی می‌کند. تراز ۸۲ دسی‌بل حد اقدام و ۸۵ دسی‌بل حد مجاز شغلی OEL است.'
  },

  // CHAPTER 9: NIOSH Lifting Equation
  {
    id: 'ch9_niosh_rnle',
    chapterNumber: 9,
    chapterTitle: 'معادله بلند کردن بار نایوش (Revised NIOSH Lifting Equation - RNLE)',
    sectionTitle: 'محاسبه حد مجاز وزن بار (RWL) و شاخص لیفتینگ بار (Lifting Index - LI)',
    category: 'ergonomic',
    governingStandards: ['NIOSH Revised Lifting Equation (RNLE Manual 1994/2021)', 'استاندارد ارگونومی ISO 11228-1'],
    quantitativeFormula: 'RWL = 23 * HM * VM * DM * AM * FM * CM  |  Lifting Index (LI) = Actual Load / RWL',
    formulaVariables: {
      'LC = 23 kg': 'ثابت وزن بار ایده آل (Load Constant)',
      'HM = 25 / H': 'ضریب فاصله افقی بار از بدن (Horizontal Multiplier)',
      'VM = 1 - (0.003 * |V - 75|)': 'ضریب ارتفاع عمودی شروع برداشتن بار (Vertical Multiplier)',
      'DM = 0.82 + (4.5 / D)': 'ضریب مسافت جابجایی بار (Distance Multiplier)',
      'AM = 1 - (0.0032 * A)': 'ضریب زاویه پیچش تنه به درجه (Asymmetry Multiplier)',
      'FM': 'ضریب فرکانس و تکرار بلند کردن در دقیقه (Frequency Multiplier)',
      'CM': 'ضریب کیفیت دستگیره و گرفتن بار (Coupling Multiplier: 1.0, 0.95, 0.90)'
    },
    thresholdCriteria: 'LI <= 1.0: وظیفه ایمن بدون آسیب کمری | 1.0 < LI <= 3.0: ریسک متوسط، نیازمند اصلاح ارگونومیک | LI > 3.0: ریسک حاد آسیب مهره‌ای و دیسک کمر',
    proceduralSteps: [
      'اندازه‌گیری متغیرهای هندسی شامل فاصله افقی (H)، مبدا عمودی (V) و مسافت طی‌شده (D)',
      'تعیین زاویه پیچش تنه (A) و فرکانس تکرار بلند کردن در هر دقیقه',
      'محاسبه ضرایب شش‌گانه ضرب‌شونده در ثابت ۲۳ کیلوگرم جهت استخراج RWL',
      'تقسیم وزن واقعی بار بر RWL برای محاسبه شاخص لیفتینگ (LI)',
      'تحلیل ضعیف‌ترین ضریب (کمترین مقدار) و مداخله ارگونومیک برای افزایش آن'
    ],
    recommendedControls: {
      engineering: ['میزهای بالابر هیدرولیک فنری خودتنظیم (Scissor Lift Tables)', 'بالانسرهای پنوماتیک و تیفورهای ریلی جهت حمل قطعات سنگین ولوها', 'پالتایزر خودکار'],
      administrative: ['کاهش وزن بسته‌بندی کیسه‌ها از ۵۰ کیلوگرم به حداکثر ۲۰ کیلوگرم', 'الزام حمل دونفره برای وزن‌های بالای ۲۵ کیلوگرم'],
      ppe: ['کفش ایمنی با زیره جاذب شوک و آج ضد لغزش']
    },
    petrochemicalApplication: 'جابجایی ولوهای سنگین، کیسه‌های مواد شیمیایی، بسته‌های کاتالیست و الکتروموتورها در انبارها و کارگاه‌های تعمیرات مکانیکی.',
    keywords: ['نایوش', 'niosh', 'rwl', 'li', 'لیفتینگ', 'بلند کردن بار', 'دیسک کمر', 'ارگونومی', 'حمل دستی', 'وزن بار'],
    fullText: 'معادله نایوش (RNLE) استاندارد طلایی ارزیابی بلند کردن دستی بار است. با احتساب ۶ ضریب هندسی، بیومکانیکی و فیزیولوژیکی در وزن مرجع ۲۳ کیلوگرم، حد مجاز وزن (RWL) محاسبه می‌شود. شاخص لیفتینگ LI=Load/RWL در صورت عبور از ۱.۰ نشان‌دهنده خطر آسیب دیسک بین‌مهره‌ای L5/S1 است.'
  },

  // CHAPTER 10: RULA and REBA Postural Assessment
  {
    id: 'ch10_rula_reba',
    chapterNumber: 10,
    chapterTitle: 'ارزیابی وضعیت‌های بدنی نامطلوب به روش‌های RULA و REBA',
    sectionTitle: 'ارزیابی سریع اندام فوقانی (RULA) و ارزیابی سریع کل بدن (REBA)',
    category: 'ergonomic',
    governingStandards: ['Hignett & McAtamney (REBA 2000)', 'McAtamney & Corlett (RULA 1993)', 'ISO 11226 Working Postures'],
    quantitativeFormula: 'REBA Score (1-15) & Action Levels (0-4)  |  RULA Score (1-7) & Action Levels (1-4)',
    formulaVariables: {
      'REBA Group A': 'تنه، گردن و پاها + امتیاز بار و نیروی خارجی اعمال‌شده',
      'REBA Group B': 'بازو، ساعد و مچ دست + امتیاز کیفیت دستگیره و چنگش',
      'Activity Score': 'امتیاز اضافه بابت پوسچر ایستا، حرکات تکراری یا تغییرات سریع تعادل'
    },
    thresholdCriteria: 'REBA: 1 (ناچیز) | 2-3 (پایین) | 4-7 (متوسط، اقدام لازم) | 8-10 (بالا، اقدام سریع) | 11-15 (بسیار بالا، اقدام فوری) || RULA: 1-2 (مطلوب) | 3-4 (بررسی) | 5-6 (اقدام به‌زودی) | 7 (اقدام فوری)',
    proceduralSteps: [
      'فیلم‌برداری از اپراتور در حین چرخه کاری و شناسایی بدترین وضعیت‌های ایستا یا تکراری',
      'امتیازدهی زوایای چرخش گردن، خمش تنه و انحرافات مفصلی اندام‌ها',
      'تلفیق امتیازات در جدول‌های A و B متدولوژی REBA/RULA',
      'افزودن امتیاز بار و فعالیت به امتیاز ترکیبی جهت استخراج Grand Score',
      'تطبیق نمره با سطوح اقدام (Action Level) و اجرای مداخلات مهندسی در ایستگاه کار'
    ],
    recommendedControls: {
      engineering: ['تنظیم ارتفاع پلتفرم دسترسی در پایپ‌رک‌ها به تراز استاندارد قفسه سینه', 'استفاده از آچارهای دسته‌بلند رچت‌دار با بازوی اکستنشن جهت حذف خمش تنه', 'صندلی‌های ارگونومیک اتاق کنترل ۲۴ ساعته'],
      administrative: ['برنامه حرکات کششی دینامیک حین نوبت‌کاری', 'چرخش شغلی مابین کار در ارتفاع پایپ‌رک و کارهای نشسته در کنترل‌روم'],
      ppe: ['پد و زانوبندهای ژله‌ای ارگونومیک جهت کار در حالت زانوزدن داخل پیت‌ها']
    },
    petrochemicalApplication: 'ارزیابی تعمیرکاران شیرآلات و توربین‌ها در فضاهای محدود، لوله‌کش‌های پایپ‌رک‌ها و اپراتورهای بردهای کنترلی DCS.',
    keywords: ['reba', 'rula', 'پوسچر', 'ارگونومی', 'وضعیت بدنی', 'گردن درد', 'کمردرد', 'ایستا', 'مفصل'],
    fullText: 'روش‌های ارزیابی REBA و RULA وضعیت‌های بدنی را به صورت بیومکانیکی امتیازدهی می‌کنند. نمرات بالاتر از ۸ در REBA نیازمند اقدام فوری جهت بازطراحی ایستگاه کار و ابزارآلات کارگاهی می‌باشند.'
  },

  // CHAPTER 11: Quick Exposure Check (QEC)
  {
    id: 'ch11_qec_check',
    chapterNumber: 11,
    chapterTitle: 'روش ارزیابی سریع مواجهه شغلی (Quick Exposure Check - QEC)',
    sectionTitle: 'سنجش سریع ترکیبی مواجهه فیزیکی و استرس ارگونومیک اندام‌ها',
    category: 'ergonomic',
    governingStandards: ['HSE UK Research Report 211 (Li & Buckle)', 'استاندارد QEC ارزیابی سریع'],
    quantitativeFormula: 'Exposure Score (%) = (Total Score / Max Possible Score) * 100',
    thresholdCriteria: 'کمتر از ۴۰٪: مواجهه پایین | ۴۰-۴۹٪: مواجهه متوسط | ۵۰-۶۹٪: مواجهه بالا | ۷۰٪ به بالا: مواجهه بسیار بالا',
    proceduralSteps: [
      'تکمیل بخش اول ارزیابی توسط ناظر (زوایای تنه، شانه، دست و گردن)',
      'تکمیل بخش دوم توسط کارگر (وزن بار، زمان در معرض، لرزش و استرس کار)',
      'استخراج نمرات چهار ناحیه بدن از ماتریس‌های تلفیقی QEC',
      'محاسبه درصد مواجهه کل و تعیین اولویت مداخله'
    ],
    recommendedControls: {
      engineering: ['ابزارهای ارتعاش‌گیر ارگونومیک با روکش نرم الاستومری', 'اصلاح ارتفاع میز کارگاه‌های تعمیرات ابزار دقیق'],
      administrative: ['توزیع زمان استراحت‌های خرد (Micro-breaks) به مدت ۵ دقیقه در هر ساعت', 'آموزش اصول ارگونومی کاربردی'],
      ppe: ['دستکش‌های ارگونومیک سبک ضد سایش با قابلیت چنگش مناسب']
    },
    petrochemicalApplication: 'پایش سریع غربالگری ارگونومی در کلیه کارگاه‌های تراشکاری، ابزار دقیق، جوشکاری و بازرسی فنی پالایشگاه.',
    keywords: ['qec', 'ارزیابی سریع', 'اندام فوقانی', 'ارگونومی', 'استرس ارگونومیک', 'درصد مواجهه'],
    fullText: 'روش QEC با ترکیب مشاهدات ارزیاب و احساس ادراک‌شده توسط خود کارگر، امتیازهای چهار ناحیه پشت، شانه/بازو، مچ/دست و گردن را استخراج کرده و درصد مواجهه ارگونومیک را مشخص می‌سازد.'
  },

  // CHAPTER 12: Manual Handling Assessment Charts (MAC)
  {
    id: 'ch12_mac_tool',
    chapterNumber: 12,
    chapterTitle: 'روش ارزیابی جابجایی دستی بار (MAC Tool - HSE UK)',
    sectionTitle: 'نمودارهای ارزیابی حمل دستی، لیفتینگ، حمل دونفره و کشیدن و هل دادن بار',
    category: 'ergonomic',
    governingStandards: ['HSE UK INDG383 (Manual Handling Assessment Charts)', 'مقررات MHOR 1992'],
    quantitativeFormula: 'Colour Band Rating: Green (0-4), Amber (5-8), Red (9-12), Purple (Critical > 12)',
    thresholdCriteria: 'سبز: ریسک پایین | زرد: ریسک متوسط، اقدام در برنامه | قرمز: ریسک بالا، مداخله فوری | بنفش: ریسک بحرانی، توقف فوری عملیات',
    proceduralSteps: [
      'شناسایی ماهیت وظیفه (بلند کردن انفرادی، حمل انفرادی، یا حمل تیمی دونفره)',
      'ارزیابی گام‌به‌گام نمودارها (وزن/فرکانس، فاصله دست تا کمر، ارتفاع، پیچش، شرایط محیطی)',
      'تخصیص رنگ و امتیاز عددی به هر شاخص',
      'جمع‌بندی امتیاز نهایی و تعیین باند رنگی خطر'
    ],
    recommendedControls: {
      engineering: ['استقرار ارابه‌ها و ترولی‌های چرخدار با چرخ‌های پلی‌اورتان روان و بلبرینگ‌دار', 'نصب رمپ‌های استاندارد به جای پله در مسیر انتقال بار'],
      administrative: ['دستورالعمل ممنوعیت حمل بار سنگین بر روی سطوح ناهموار یا لغزنده', 'کاهش مسافت جابجایی دستی'],
      ppe: ['کفش ایمنی با پشتیبانی قوزک پا و دستکش مقاوم به پارگی با گریپ بالا']
    },
    petrochemicalApplication: 'ارزیابی جابجایی کپسول‌های گاز، گالن‌های روانکار و تجهیزات تعمیراتی در انبارها و سایت فرآیندی پالایشگاه.',
    keywords: ['mac', 'mac tool', 'حمل دستی', 'کشش و هل دادن', 'حمل دونفره', 'ارگونومی', 'نمودار رنگی'],
    fullText: 'ابزار MAC با سیستم طبقه‌بندی چراغ راهنما (سبز، زرد، قرمز و بنفش) عوامل خطرساز جابجایی دستی شامل وزن بار، فواصل افقی و عمودی، وضعیت کف و موانع محیطی را ارزیابی می‌کند.'
  },

  // CHAPTER 13: HSE Management Standards for Stress
  {
    id: 'ch13_hse_stress',
    chapterNumber: 13,
    chapterTitle: 'ارزیابی ریسک عوامل روانی-اجتماعی و استرس شغلی (مدل HSE-MS)',
    sectionTitle: 'استانداردهای مدیریتی استرس شغلی در ۷ حیطه کلیدی سازمان',
    category: 'psychosocial',
    governingStandards: ['UK HSE Management Standards for Work-Related Stress', 'استاندارد سلامت روانی محیط کار ISO 45003:2021'],
    quantitativeFormula: 'Stress Index across 7 Dimensions: Demands, Control, Managers Support, Peer Support, Relationships, Role, Change',
    thresholdCriteria: 'نمره استاندارد کشوری (نمره کمتر از میانگین بنچمارک نشان‌دهنده ریسک بالای تنش سازمانی است)',
    proceduralSteps: [
      'توزیع پرسشنامه استاندارد ۳۵ سوالی HSE-MS بین شاغلین نوبت‌کار و روزکار',
      'تحلیل داده‌ها در ۷ حیطه تقاضا، کنترل، حمایت مسئولین، حمایت همکاران، ارتباطات، نقش و تغییرات',
      'تشکیل گروه‌های کانونی (Focus Groups) برای حیطه‌های دارای نمره بحرانی',
      'تدوین برنامه اقدام اصلاحی سازمانی برای تعدیل بار روانی و تعارضات'
    ],
    recommendedControls: {
      engineering: ['طراحی ارگونومیک اتاق‌های کنترل بر مبنای استانداردهای HMI و EEMUA 191 جهت کاهش سیلاب آلارم‌ها'],
      administrative: ['اصلاح ساختار شیفت‌های نوبت‌کاری ۱۲ ساعته با الگوی ۲ روز - ۲ شب - ۴ استراحت', 'برگزاری جلسات حل تعارض و شفاف‌سازی ماتریس اختیارات RACI'],
      ppe: ['گوش‌گیرهای صوتی کاهنده خستگی ذهنی در سایت']
    },
    petrochemicalApplication: 'پایش استرس شغلی، بار کاری شناختی و تنش‌های نوبت‌کاری در اپراتورهای اتاق کنترل مرکزی (CCR) و آتش‌نشانان پالایشگاه بندر امام.',
    keywords: ['استرس', 'hse-ms', 'روانی اجتماعی', 'تقاضا', 'کنترل', 'حمایت', 'روابط', 'نقش', 'تغییرات', 'اتاق کنترل'],
    fullText: 'استانداردهای مدیریت استرس HSE-MS انگلستان هفت حیطه تقاضای شغلی، کنترل فردی، حمایت مدیران، حمایت همکاران، روابط بین‌فردی، شفافیت نقش و مدیریت تغییرات را برای پیشگیری از فرسودگی و حوادث خطای انسانی ارزیابی می‌کند.'
  },

  // CHAPTER 14: Maslach Burnout Inventory (MBI)
  {
    id: 'ch14_maslach_burnout',
    chapterNumber: 14,
    chapterTitle: 'ارزیابی ریسک فرسودگی شغلی با مدل مسلش (Maslach Burnout Inventory)',
    sectionTitle: 'سنجش خستگی هیجانی، مسخ شخصیت و کفایت فردی در پرسنل نوبت‌کار',
    category: 'psychosocial',
    governingStandards: ['Maslach Burnout Inventory (MBI-GS)', 'پروتکل‌های بهداشت روان سازمان بهداشت جهانی (WHO ICD-11 QD85)'],
    quantitativeFormula: 'Burnout Profile = f(Emotional Exhaustion > 27, Depersonalization > 13, Personal Accomplishment < 31)',
    thresholdCriteria: 'خستگی هیجانی بالا (EE>=27) + مسخ شخصیت بالا (DP>=13) + کفایت فردی پایین (PA<=31) = فرسودگی شغلی حاد',
    proceduralSteps: [
      'اجرای پرسشنامه ۲۲ سوالی استاندارد MBI برای کارکنان اقماری و نوبت‌کاری',
      'نمره‌گذاری سه مولفه خستگی هیجانی، مسخ شخصیت و احساس موفقیت فردی',
      'دسته‌بندی پرسنل به پروفایل‌های سالم، در معرض خطر و فرسوده حاد',
      'مداخلات درمانی و روانشناختی با معرفی به واحد طب کار و روانشناسی سازمانی'
    ],
    recommendedControls: {
      engineering: ['بهسازی محیط استراحتگاه پرسنل نوبت‌کار شامل عایق‌بندی کامل نور و صدا برای خواب روز'],
      administrative: ['اعطای مرخصی‌های ریکاوری پس از عملیات تعمیرات اساسی (Overhaul)', 'سامانه مشاوره روانشناختی سازمانی (EAP) محرمانه'],
      ppe: ['تجهیزات ارتقای کیفیت استراحت']
    },
    petrochemicalApplication: 'پایش فرسودگی پرسنل اقماری، نوبت‌کاران ۱۲ ساعته بهره‌برداری و پرسنل حراست و آتش‌نشانی پالایشگاه بندر امام.',
    keywords: ['فرسودگی', 'مسلش', 'mbi', 'خستگی هیجانی', 'مسخ شخصیت', 'اقماری', 'نوبت کاری', 'بهداشت روان'],
    fullText: 'پرسشنامه فرسودگی شغلی مسلش (MBI) با تفکیک سه خرده‌مقیاس خستگی هیجانی، مسخ شخصیت و کفایت شخصی، پرسنل دچار تحلیل‌رفتگی انرژی را شناسایی کرده و راهکارهای مدیریتی و سازمانی برای بازیابی توان روانی را تجویز می‌کند.'
  },

  // CHAPTER 15: Quantitative Microbial Risk Assessment (QMRA) & Legionella
  {
    id: 'ch15_biological_legionella',
    chapterNumber: 15,
    chapterTitle: 'ارزیابی ریسک عوامل بیولوژیکی در محیط‌های صنعتی (مدل لژیونلا و QMRA)',
    sectionTitle: 'پایش باکتری لژیونلا پنوموفیلا و عوامل میکروبی برج‌های خنک‌کننده صنعتی',
    category: 'biological',
    governingStandards: ['UK HSE Approved Code of Practice L8 (ACoP L8)', 'استاندارد ارزیابی بیولوژیکی ISO 11731'],
    quantitativeFormula: 'Legionella CFU/L Action Bands: < 100 (Safe), 100-1000 (Corrective Review), > 1000 (Shock Treatment)',
    thresholdCriteria: 'شمارش باکتری هتروتروفیک TVC < 10,000 CFU/ml | لژیونلا < 100 CFU/L (عدم تشخیص)',
    proceduralSteps: [
      'نمونه‌برداری ادواری میکروبیولوژی از حوضچه‌های برج خنک‌کننده (Cooling Towers)',
      'کشت استاندارد لژیونلا و تست PCR سریع در آزمایشگاه مرجع',
      'ثبت دمای آب و غلظت کلر یا اکسیدان آزاد (Free Residual Biocide)',
      'تطبیق شمارش کلنی با باند‌های مداخله استاندارد ACoP L8',
      'در صورت تجاوز از ۱۰۰۰ واحد کلنی، اجرای فوری شوک بایوساید و ایزولاسیون محوطه'
    ],
    recommendedControls: {
      engineering: ['قطره‌گیرهای سلولی با راندمان بالا (Drift Eliminators با خروج آب کمتر از ۰.۰۰۱٪ دبی گردش)', 'سیستم تزریق اتوماتیک متناسب بایوساید با سنسور ردوکس پتانسیل (ORP)'],
      administrative: ['برنامه شستشو و لجن‌زدایی ادواری ۶ ماهه حوضچه‌های برج خنک‌کننده', 'آموزش پرسنل نسبت به علائم پنومونی و تب پونتیاک'],
      ppe: ['ماسک تنفسی ذرات کلاس FFP3 حین شستشوی حوضچه با واترجت پرفشار']
    },
    petrochemicalApplication: 'پایش برج‌های خنک‌کننده واحد آب و برق و بخار (آب‌نیرو)، حوضچه‌های تصفیه پساب صنعتی و کولرهای تبخیری پالایشگاه بندر امام.',
    keywords: ['لژیونلا', 'کولینگ تاور', 'برج خنک کننده', 'بیولوژیک', 'میکروبی', 'بایوساید', 'acop l8', 'آب و پساب'],
    fullText: 'فصل ۱۵ استاندارد جامع ارزیابی ریسک لژیونلا و مخاطرات بیولوژیکی در آب‌های صنعتی است. بر اساس راهنمای ACoP L8 انگلستان، شمارش لژیونلا بالای ۱۰۰۰ CFU/L شرایط اضطراری تلقی شده و نیازمند گندزدایی شوک و کنترل پرتاب قطرات آئروسل می‌باشد.'
  },

  // CHAPTER 16: Comprehensive Petrochemical HRA & ALARP Demonstration
  {
    id: 'ch16_comprehensive_alarp',
    chapterNumber: 16,
    chapterTitle: 'ارزیابی جامع ریسک بهداشت حرفه‌ای (Comprehensive HRA) و پیاده‌سازی اصل ALARP',
    sectionTitle: 'چارچوب جامع HRA، تحلیل پاپیونی (Bow-Tie) و آزمون عدم تناسب ناخالص (Gross Disproportion)',
    category: 'comprehensive',
    governingStandards: ['IOGP Report 426 (International Association of Oil & Gas Producers)', 'ماده ۸۵ و ۹۲ قانون کار جمهوری اسلامی ایران', 'UK HSE Guidance on ALARP'],
    quantitativeFormula: 'Gross Disproportion Ratio (GDR) = Cost of Control / (Delta_Risk * DALY_Saved * VSL)  |  ملاک ALARP',
    formulaVariables: {
      'Cost of Control': 'هزینه سرمایه‌ای (CAPEX) و عملیاتی (OPEX) اجرای اقدام کنترلی به ریال/دلار',
      'Delta_Risk': 'میزان کاهش تراز احتمال و شدت ریسک بیماری پس از مداخله',
      'DALY_Saved': 'تعداد سال‌های تعدیل‌شده با ناتوانی نجات‌یافته از مرگ یا ازکارافتادگی پرسنل (Disability-Adjusted Life Years)',
      'VSL': 'ارزش آماری حیات انسان (Value of Statistical Life)',
      'GDR': 'نسبت عدم تناسب ناخالص؛ اگر هزینه به شکل فاحش و نامتناسب با میزان ریسک کاهش‌یافته باشد (GDR > 10)، اقدام دیگر الزامی نیست.'
    },
    thresholdCriteria: 'منطقه قرمز: ریسک غیرقابل قبول (توقف کار) | منطقه زرد (ALARP): ریسک قابل تحمل در صورت توجیه‌پذیری هزینه | منطقه سبز: ریسک به طور گسترده قابل قبول',
    proceduralSteps: [
      'شناسایی جامع تمامی خطرات سلامت شغلی در چرخه عمر واحد (نصب، بهره‌برداری، تعمیرات و توقف)',
      'تعیین موانع پیشگیرانه و تخفیف‌دهنده در قالب نمودار پاپیونی (Bow-Tie Analysis)',
      'ارزیابی شکاف (Gap Analysis) میان اقدامات فعلی و بهترین فناوری‌های در دسترس (BAT)',
      'محاسبه نسبت عدم تناسب ناخالص (GDR) جهت اثبات رساندن ریسک به پایین‌ترین حد عملاً ممکن (ALARP)',
      'ثبت نتایج در شناسنامه شغل و تهیه کارنامه بهداشتی دوره‌ای COHRA'
    ],
    recommendedControls: {
      engineering: ['استقرار خطوط دفاعی چندلایه (Defense in Depth) با اولویت کنترل در منبع، مسیر و گیرنده', 'اتوماسیون کامل فرآیندهای پرخطر'],
      administrative: ['سامانه یکپارچه مانیتورینگ سلامت شغلی و ردیابی اقدامات اصلاحی (CAP)', 'کمیته‌های مشترک حفاظت فنی و بهداشت کار'],
      ppe: ['ارتقای کیفی تجهیزات حفاظت فردی به بالاترین استانداردهای روز دنیا (CE / ANSI)']
    },
    petrochemicalApplication: 'تدوین سند جامع HRA مجتمع پتروشیمی بندر امام، اثبات الارپ برای پروژه‌های نوسازی الفین، آروماتیک و کلرآلکالی.',
    keywords: ['alarp', 'جامع', 'الارپ', 'iogp', 'bow tie', 'پاپیونی', 'gdr', 'عدم تناسب ناخالص', 'daly', 'سرمایه گذاری ایمنی'],
    fullText: 'فصل ۱۶ اوج تلفیق روش‌های ارزیابی ریسک در قالب اصل ALARP (تا حد امکان پایین‌تر از نظر فنی و اقتصادی معقول) است. با آزمون عدم تناسب ناخالص (GDR)، کارفرما ثابت می‌کند که هزینه‌های اجرای اقدامات ایمنی فراتر از حد معقول نسبت به منفعت کاهش ریسک نیست.'
  }
];

// =========================================================================
// HYBRID SEMANTIC + KEYWORD RETRIEVER
// =========================================================================

export function retrieveRelevantBookChunks(
  query: string,
  topK: number = 3,
  categoryFilter?: string
): RagRetrievalResult[] {
  const normalizedQuery = query.toLowerCase().trim();
  const queryTokens = normalizedQuery
    .replace(/[؟?.,!;:()\[\]{}\-_\/\\،؛]/g, ' ')
    .split(/\s+/)
    .filter(t => t.length > 1);

  // Stop words filter (Persian HSE common fillers)
  const stopWords = new Set(['در', 'به', 'با', 'از', 'برای', 'که', 'و', 'یک', 'این', 'آن', 'است', 'شد', 'می', 'کند', 'شود', 'چگونه', 'چیست', 'کدام', 'را']);
  const searchTokens = queryTokens.filter(t => !stopWords.has(t));

  const scoredResults: RagRetrievalResult[] = [];

  for (const chunk of JAHANGIRI_BOOK_CHUNKS) {
    if (categoryFilter && categoryFilter !== 'all' && chunk.category !== categoryFilter) {
      continue;
    }

    let score = 0;
    const matchReasons: string[] = [];

    // 1. Direct Chapter Number Mention (e.g. "فصل ۹", "فصل 8", "chapter 1")
    const chapterMatch = normalizedQuery.match(/(?:فصل|chapter)\s*(\d+)/i);
    if (chapterMatch && parseInt(chapterMatch[1], 10) === chunk.chapterNumber) {
      score += 120;
      matchReasons.push(`اشاره صریح کاربر به فصل ${chunk.chapterNumber}`);
    }

    // 2. Exact Formula / Acronym Match (e.g., "RNLE", "NIOSH", "MOM", "COSHH", "DREAM", "ALARP", "REBA", "RULA", "QEC", "MAC", "ELCR")
    const acronyms = ['rnle', 'niosh', 'mom', 'coshh', 'dream', 'alarp', 'reba', 'rula', 'qec', 'mac', 'elcr', 'iris', 'acgih', 'gdr', 'mbi', 'qmra', 'iso 1999', 'iso 7708', 'wsh'];
    for (const acr of acronyms) {
      if (normalizedQuery.includes(acr)) {
        if (chunk.keywords.some(k => k.toLowerCase() === acr) || chunk.sectionTitle.toLowerCase().includes(acr) || chunk.chapterTitle.toLowerCase().includes(acr)) {
          score += 65;
          matchReasons.push(`تطابق متدولوژی اختصاری «${acr.toUpperCase()}»`);
        }
      }
    }

    // 3. Keyword Matching against Keywords Array
    for (const keyword of chunk.keywords) {
      if (normalizedQuery.includes(keyword.toLowerCase())) {
        score += 25;
        matchReasons.push(`کلیدواژه تخصصی: «${keyword}»`);
      }
    }

    // 4. Token Frequency in FullText & Title
    let tokenHits = 0;
    const chunkCorpus = `${chunk.chapterTitle} ${chunk.sectionTitle} ${chunk.fullText} ${chunk.thresholdCriteria} ${chunk.petrochemicalApplication} ${chunk.quantitativeFormula || ''}`.toLowerCase();
    
    for (const token of searchTokens) {
      if (chunkCorpus.includes(token)) {
        tokenHits++;
        score += 8;
      }
    }

    if (tokenHits > 0) {
      matchReasons.push(`${tokenHits} تطابق واژگانی در متن فصل`);
    }

    // 5. Category specific bonus
    if (normalizedQuery.includes('شیمی') && chunk.category === 'chemical') score += 15;
    if (normalizedQuery.includes('صدا') && chunk.keywords.includes('صدا')) score += 30;
    if (normalizedQuery.includes('ارگونومی') && chunk.category === 'ergonomic') score += 15;
    if (normalizedQuery.includes('استرس') && chunk.category === 'psychosocial') score += 20;
    if (normalizedQuery.includes('لژیونلا') && chunk.category === 'biological') score += 35;
    if ((normalizedQuery.includes('بار') || normalizedQuery.includes('بلند کردن')) && chunk.chapterNumber === 9) score += 30;

    if (score > 10) {
      scoredResults.push({
        chunk,
        score,
        matchReasons: Array.from(new Set(matchReasons))
      });
    }
  }

  // Sort descending by relevance score
  scoredResults.sort((a, b) => b.score - a.score);

  // Return Top K (or at least top 1 if any match)
  return scoredResults.slice(0, topK);
}

// =========================================================================
// GROUNDED PROMPT FORMULATION
// =========================================================================

export function buildGroundedRagPrompt(query: string, retrievedResults: RagRetrievalResult[]): { systemInstruction: string; userPrompt: string } {
  const contextSections = retrievedResults.map((res, idx) => {
    const c = res.chunk;
    return `### [مستند بازیابی‌شده ${idx + 1}]
- **فصل:** فصل ${c.chapterNumber}: ${c.chapterTitle}
- **بخش:** ${c.sectionTitle}
- **استاندارد مرجع:** ${c.governingStandards.join('، ')}
- **فرمول محاسباتی:** ${c.quantitativeFormula || 'ارزیابی کیفی/ماتریسی'}
- **معیار پذیرش / حد آستانه OEL:** ${c.thresholdCriteria}
- **کاربرد پتروشیمی و پالایشگاه:** ${c.petrochemicalApplication}
- **اقدامات کنترلی مهندسی:** ${c.recommendedControls.engineering.join(' | ')}
- **اقدامات کنترلی مدیریتی:** ${c.recommendedControls.administrative.join(' | ')}
- **تجهیزات حفاظت فردی (PPE):** ${c.recommendedControls.ppe.join(' | ')}
- **خلاصه متن کتاب مرجع:** ${c.fullText}`;
  }).join('\n\n--------------------\n\n');

  const systemInstruction = `شما سیستم پاسخگوی تخصصی بهداشت حرفه‌ای (RAG Assistant) مبتنی بر کتاب مرجع ۱۶ جلدی «روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای» تالیف دکتر مهدی جهانگیری برای پالایشگاه بندر امام خمینی (BIPC) هستید.

قوانین پاسخگویی:
۱. حتماً پاسخ خود را مستند به فصل یا فصول بازیابی‌شده از کتاب دکتر جهانگیری ارائه دهید (مثلاً: «طبق فصل ۹ کتاب دکتر جهانگیری...»).
۲. فرمول‌های ریاضی و متغیرها را با نگارش شفاف و تفکیک‌شده درج نمایید.
۳. حدود مجاز مواجهه شغلی (OEL)، حد اقدام (Action Level) و معیارهای پذیرش خطر را مشخص نمایید.
۴. اقدامات کنترلی را بر اساس سلسله‌مراتب کنترل خطرات (کنترل‌های مهندسی، مدیریتی، PPE) تفکیک کنید.
۵. لحن شما باید مهندسی، علمی، دقیق و منطبق بر استاندارد پالایشگاهی و کتاب مرجع باشد.`;

  const userPrompt = `پرسش کارشناس بهداشت حرفه‌ای / ارزیاب ریسک:
«${query}»

مستندات بازیابی‌شده از فصول کتاب دکتر جهانگیری جهت ارجاع و استناد:
${contextSections}

لطفاً پاسخی جامع، منسجم و همراه با فرمول‌ها، معیارهای حد مجاز و توصیه‌های کنترلی طبق مستندات فوق تدوین نمایید.`;

  return { systemInstruction, userPrompt };
}

// =========================================================================
// ON-PREMISE EXPERT RAG SYNTHESIZER (100% OFFLINE CAPABLE)
// =========================================================================

export function synthesizeLocalExpertRagAnswer(query: string, retrievedResults: RagRetrievalResult[]): string {
  if (retrievedResults.length === 0) {
    return `### 🔍 نتیجه جستجو در کتاب دکتر مهدی جهانگیری

متاسفانه با عبارت وارد شده تطابق مستقیمی در ۱۶ فصل کتاب «روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای» پیدا نشد.

**پیشنهاد:**
لطفاً یکی از کلیدواژه‌های اصلی فصول کتاب مانند:
- **شیمیایی:** متد سنگاپور (MOM)، کنترل باندینگ (COSHH)، ارزیابی پوستی (DREAM)، نانومواد (CB Nanotool)، ریسک سرطان (EPA IRIS)، مخلوط‌های شیمیایی (ACGIH)، غبار و سیلیس (ISO 7708)
- **فیزیکی:** ارزیابی صدا و دزیمتری (WSH Singapore / ISO 1999)
- **ارگونومی:** بلند کردن بار نایوش (RNLE)، پوسچر (REBA/RULA)، چک‌لیست سریع (QEC)، حمل دستی (MAC)
- **روانی-اجتماعی:** استرس شغلی (HSE-MS)، فرسودگی شغلی مسلش (MBI)
- **بیولوژیک:** پایش لژیونلا و برج‌های خنک‌کننده (ACoP L8 / QMRA)
- **جامع و ALARP:** ماتریس پتروشیمی، روش پاپیونی و نسبت عدم تناسب (IOGP 426)
را جستجو نمایید.`;
  }

  const primary = retrievedResults[0].chunk;
  const secondary = retrievedResults.length > 1 ? retrievedResults[1].chunk : null;

  let answer = `### 📘 پاسخ فنی و مستند به کتاب مرجع دکتر مهدی جهانگیری
**استناد اصلی:** فصل ${primary.chapterNumber}: *${primary.chapterTitle}*  
**بخش موضوعی:** ${primary.sectionTitle}  
**استانداردهای بالادستی:** ${primary.governingStandards.join(' | ')}  

---

#### ۱. مبانی روش و چارچوب علمی
${primary.fullText}

در محیط‌های پالایشگاهی نظیر **پالایشگاه بندر امام خمینی (BIPC)**، این روش به طور خاص برای ${primary.petrochemicalApplication} به کار می‌رود.
`;

  if (primary.quantitativeFormula) {
    answer += `
---

#### ۲. فرمول ریاضی و نحوه محاسبه شاخص
\`\`\`text
${primary.quantitativeFormula}
\`\`\`
`;
    if (primary.formulaVariables) {
      answer += `**تشریح متغیرها و پارامترهای فرمول:**\n`;
      for (const [vKey, vDesc] of Object.entries(primary.formulaVariables)) {
        answer += `* **${vKey}:** ${vDesc}\n`;
      }
    }
  }

  answer += `
---

#### ۳. حد مجاز مواجهه و معیارهای تصمیم‌گیری (Threshold Criteria)
📌 **ضوابط انطباق با استاندارد و سطوح اقدام:**  
${primary.thresholdCriteria}

---

#### ۴. مراحل گام‌به‌گام ارزیابی در فلوچارت
`;
  primary.proceduralSteps.forEach((step, idx) => {
    answer += `${idx + 1}. ${step}\n`;
  });

  answer += `
---

#### ۵. برنامه اقدامات کنترلی پیشنهادی (Hierarchy of Controls)
* 🛠️ **کنترل‌های مهندسی و فنی (Engineering):**
${primary.recommendedControls.engineering.map(c => `  - ${c}`).join('\n')}

* 📋 **کنترل‌های مدیریتی و اجرایی (Administrative):**
${primary.recommendedControls.administrative.map(c => `  - ${c}`).join('\n')}

* 🦺 **تجهیزات حفاظت فردی (PPE):**
${primary.recommendedControls.ppe.map(c => `  - ${c}`).join('\n')}
`;

  if (secondary) {
    answer += `
---

#### 💡 ارتباط تکمیلی با سایر فصول کتاب
این مسئله با **فصل ${secondary.chapterNumber} (${secondary.chapterTitle})** نیز ارتباط مستقیم دارد که جهت تکمیل ارزیابی، مد نظر قرار دادن *${secondary.sectionTitle}* توصیه می‌گردد.
`;
  }

  answer += `
\n*منبع: کتاب روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای (دکتر مهدی جهانگیری و همکاران) - سامانه جامع HSE پالایشگاه بندر امام خمینی*`;

  return answer;
}

// =========================================================================
// MAIN RAG QUERY EXECUTOR (Gemini Flash with On-Premise Fallback)
// =========================================================================

export async function executeJahangiriBookRag(
  query: string,
  options: {
    topK?: number;
    categoryFilter?: string;
    mode?: 'auto' | 'gemini' | 'offline';
  } = {}
): Promise<RagResponse> {
  const startTime = Date.now();
  const topK = options.topK || 3;
  const categoryFilter = options.categoryFilter || 'all';
  const mode = options.mode || 'auto';

  // Step 1: Retrieval
  const retrievedResults = retrieveRelevantBookChunks(query, topK, categoryFilter);

  // Prepare metadata for response
  const mappedChunks = retrievedResults.map(r => ({
    chapterNumber: r.chunk.chapterNumber,
    chapterTitle: r.chunk.chapterTitle,
    sectionTitle: r.chunk.sectionTitle,
    category: r.chunk.category,
    standards: r.chunk.governingStandards,
    formula: r.chunk.quantitativeFormula,
    relevanceScore: Math.round(r.score),
    matchReasons: r.matchReasons
  }));

  // Step 2: Generation via Server API Endpoint (/api/rag/ask) or Local Synthesis Fallback
  if (typeof fetch === 'function' && mode !== 'offline') {
    try {
      const res = await apiFetch('/api/rag/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query,
          topK,
          categoryFilter,
          mode
        })
      });

      if (res.ok) {
        const data = await res.json();
        return data;
      }
    } catch (_err) {
      // In-browser offline fallback when network is unavailable
    }
  }

  // 100% Deterministic Local / On-premise synthesis fallback
  const localAnswer = synthesizeLocalExpertRagAnswer(query, retrievedResults);
  const latencyMs = Date.now() - startTime;

  return {
    query,
    answer: localAnswer,
    retrievedChunks: mappedChunks,
    modelUsed: 'local-expert-rag-synthesizer',
    isGrounded: true,
    latencyMs,
    timestamp: new Date().toISOString()
  };
}
