import React, { useState } from 'react';
import { 
  BookOpen, 
  Search, 
  ArrowLeft, 
  Layers, 
  FlaskConical, 
  Volume2, 
  Activity, 
  BrainCircuit, 
  ShieldCheck, 
  ChevronDown, 
  ChevronUp, 
  ExternalLink,
  Wrench
} from 'lucide-react';
import { ActiveTab } from './Navbar';

interface EncyclopediaViewProps {
  onNavigateToCalculator: (tab: ActiveTab, subMethod?: string) => void;
}

export const EncyclopediaView: React.FC<EncyclopediaViewProps> = ({ onNavigateToCalculator }) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [expandedChapter, setExpandedChapter] = useState<number | null>(1);

  const chapters = [
    {
      num: 1,
      title: 'ارزیابی ریسک به روش نیمه کمی وزارت نیروی انسانی سنگاپور (MOM Singapore)',
      category: 'chemical',
      summary: 'محاسبه رتبه خطر (HR) و رتبه مواجهه (ER) بر اساس فاکتورهای فیزیکی، نرخ تبخیر، فشار بخار و حد مواجهه شغلی OEL.',
      targetTab: 'chemical',
      subMethod: 'singapore',
      content: `روش نیمه کمی وزارت نیروی انسانی سنگاپور (Ministry of Manpower - MOM) یکی از معتبرترین ابزارهای غربالگری ریسک بهداشتی مواد شیمیایی در صنایع فرآیندی است. 
در این روش، شاخص ریسک (Risk Level) از رابطه حاصلضرب رتبه خطر (Hazard Rating - HR) در رتبه مواجهه (Exposure Rating - ER) تقسیم بر فاکتور مقیاس محاسبه می‌شود:
Risk = sqrt(HR * ER) یا Risk Ranking Matrix.
رتبه خطر HR از ۱ تا ۵ بر اساس برگه داده‌های ایمنی مواد (SDS) و مقادیر LD50، LC50 و حد مجاز مواجهه شغلی (PEL/TLV) تعیین می‌گردد. رتبه مواجهه ER بر مبنای میزان مصرف، فشار بخار مایع یا اندازه ذرات جامد و نوع سیستم‌های کنترلی موجود تعیین می‌گردد.`
    },
    {
      num: 2,
      title: 'ارزیابی ریسک به روش خطرات بهداشتی مواد شیمیایی (COSHH Essentials)',
      category: 'chemical',
      summary: 'تعیین باند کنترل (Control Banding 1 to 4) بر پایه جملات ریسک، فراریت یا غبارزایی و مقدار مصرف روزانه ماده.',
      targetTab: 'chemical',
      subMethod: 'coshh',
      content: `مدل کنترلی COSHH Essentials توسط اداره بهداشت و ایمنی بریتانیا (HSE UK) توسعه یافته است. این روش به ویژه برای ارزیابی سریع و عملی بدون نیاز به نمونه‌برداری‌های پرهزینه به کار می‌رود.
چهار رویکرد کنترلی (Control Approaches):
۱. تهویه عمومی (General Ventilation)
۲. کنترل مهندسی و تهویه موضعی (Local Exhaust Ventilation - LEV)
۳. فرآیند بسته و ایزولاسیون (Containment)
۴. تخصص ویژه (Specialist Advice) برای مواد فوق‌العاده سمی و سرطان‌زا.`
    },
    {
      num: 3,
      title: 'روش ارزیابی ریسک بهداشتی مواد شیمیایی استرالیا (Safe Work Australia)',
      category: 'chemical',
      summary: 'ارزیابی ریسک کیفی و کمی مواد شیمیایی خطرناک در محیط کار طبق آیین‌نامه مدل WHS استرالیا.',
      targetTab: 'chemical',
      subMethod: 'australia',
      content: `رویکرد استاندارد Safe Work Australia بر پایه شناسایی خطرات فیزیکوشیمیایی، سمیت حاد و مزمن و مسیرهای تماس (استنشاق، جذب پوستی و بلع) استوار است. این استاندارد پنج گام اصلی ارزیابی را معرفی می‌کند و بر اصل جایگزینی و طراحی سیستم‌های ایمن تأکید دارد.`
    },
    {
      num: 4,
      title: 'روش ارزیابی ریسک بهداشتی مواد شیمیایی بر پایه منطق فازی (Fuzzy Chemical Risk)',
      category: 'chemical',
      summary: 'استفاده از متغیرهای کلامی و توابع عضویت فازی مثلثی و ذوزنقه‌ای برای مدیریت عدم قطعیت در مواجهه شغلی.',
      targetTab: 'chemical',
      subMethod: 'fuzzy',
      content: `به دلیل ابهام و عدم قطعیت در تخمین دقیق مدت مواجهه و غلظت آلاینده‌ها، تئوری مجموعه‌های فازی (Fuzzy Set Theory) ابزاری قدرتمند برای مدلسازی ریسک است. با استفاده از موتور استنتاج ممدانی (Mamdani Inference) و قواعد If-Then، خروجی ریسک به صورت ترازهای فازی دقیق تولید می‌شود.`
    },
    {
      num: 5,
      title: 'روش ارزیابی کمی ریسک سرطان و نسبت خطر EPA (EPA IRIS)',
      category: 'chemical',
      summary: 'محاسبه شیب شاخص سرطان (Cancer Slope Factor) و ضریب خطر غیرسرطانی (Hazard Quotient - HQ) برای هیدروکربن‌های آروماتیک.',
      targetTab: 'chemical',
      subMethod: 'epa_iris',
      content: `سازمان حفاظت محیط زیست ایالات متحده (US EPA) دو متدولوژی مجزا برای مواد سرطان‌زا و غیرسرطان‌زا ارائه داده است:
۱. اثرات سرطان‌زایی: محاسبه دوز روزانه مزمن (CDI) و ریسک اضافی سرطان (Excess Lifetime Cancer Risk = CDI * CSF). ریسک کمتر از 10^-6 قابل قبول، بین 10^-6 تا 10^-4 محدوده ALARP و بالاتر از 10^-4 غیرقابل تحمل است.
۲. اثرات غیرسرطان‌زایی: محاسبه شاخص نسبت خطر HQ = CDI / RfD. مقادیر HQ > 1 بیانگر خطر مسمومیت ارگان هدف می‌باشد.`
    },
    {
      num: 6,
      title: 'ارزیابی ریسک تنش حرارتی در محیط‌های صنعتی (WBGT & TWL)',
      category: 'physical',
      summary: 'شاخص دمای تر و گویسان (WBGT) طبق استاندارد ISO 7243 و نرخ کار خنک‌کننده حرارتی (TWL).',
      targetTab: 'physical',
      subMethod: 'wbgt',
      content: `تنش حرارتی در صنایع نفت و پتروشیمی جنوب کشور (به ویژه منطقه ویژه ماهشهر) یک چالش بحرانی است. معادله WBGT در شرایط تابش آفتاب به صورت WBGT = 0.7 NWB + 0.2 GT + 0.1 DB و در شرایط مسقف به صورت WBGT = 0.7 NWB + 0.3 GT محاسبه می‌شود. حدود مجاز بر مبنای نرخ متابولیسم کاری (سبک، متوسط، سنگین) استخراج می‌گردد.`
    },
    {
      num: 7,
      title: 'ارزیابی ریسک مواجهه با ارتعاش (دست-بازو و تمام بدن)',
      category: 'physical',
      summary: 'محاسبه شتاب معادل روزانه A(8) طبق استاندارد ISO 5349 (دست-بازو) و ISO 2631 (تمام بدن).',
      targetTab: 'physical',
      subMethod: 'vibration',
      content: `مواجهه با ارتعاش ناشی از ابزارهای پنوماتیک باعث سندرم ارتعاش دست-بازو (HAVS یا پدیده رینود انگشت سفید) می‌شود. مقدار اقدام روزانه (Action Value) برابر ۲.۵ متر بر مجذور ثانیه و حد مواجهه مجاز (Limit Value) برابر ۵.۰ متر بر مجذور ثانیه برای ارتعاش ۸ ساعته دست-بازو تعیین شده است.`
    },
    {
      num: 8,
      title: 'ارزیابی ریسک صدا به روش WSH سنگاپور و استاندارد ISO 1999',
      category: 'physical',
      summary: 'ارزیابی تراز معادل مواجهه با صوت (Lex,8h)، دوز صدا و پیش‌بینی افت شنوایی ناشی از نویز (NIPTS).',
      targetTab: 'physical',
      subMethod: 'noise',
      content: `روش WSH سنگاپور صدا را بر پایه تراز مواجهه، ساعات تماس و اثربخشی موانع مهندسی طبقه‌بندی می‌کند. فرمول ایزو ۱۹۹۹ میزان افت شنوایی پیش‌بینی‌شده در فرکانس ۴۰۰۰ هرتز را بر اساس سن، جنسیت و سال‌های مواجهه با صدای فراتر از ۸۵ dBA محاسبه می‌نماید.`
    },
    {
      num: 9,
      title: 'معادله بلند کردن بار نایوش (NIOSH Lifting Equation - RNLE)',
      category: 'ergonomic',
      summary: 'محاسبه حد مجاز وزن بار (RWL) و شاخص بلند کردن بار (Lifting Index - LI) با ۶ ضریب اصلاحی.',
      targetTab: 'ergonomics',
      subMethod: 'niosh',
      content: `فرمول نایوش بار توصیه شده را از ضرب ثابت بار (LC = 23 kg) در شش ضریب هندسی و زمانی به دست می‌آورد:
RWL = LC * HM * VM * DM * AM * FM * CM.
شاخص LI = Actual Load / RWL. اگر LI > 1.0 باشد، خطر آسیب ستون فقرات L5/S1 افزایش یافته و نیاز به بازطراحی ایستگاه کار دارد.`
    },
    {
      num: 10,
      title: 'روش ارزیابی ارگونومی REBA (ارزیابی سریع کل بدن)',
      category: 'ergonomic',
      summary: 'آنالیز وضعیت‌های بدنی پویا، ناپایدار و بارگذاری غیرمتقارن در فعالیت‌های سنگین و تعمیراتی.',
      targetTab: 'ergonomics',
      subMethod: 'reba',
      content: `روش REBA بدن را به دو گروه A (تنه، گردن و پاها) و B (بازوها، ساعد و مچ دست) تقسیم می‌کند. امتیاز نهایی بین ۱ تا ۱۵ تعیین‌کننده سطح اقدام (Action Level 0 to 4) و ضرورت ایجاد تغییرات مهندسی فوری است.`
    },
    {
      num: 11,
      title: 'روش ارزیابی ارگونومی RULA (ارزیابی سریع اندام فوقانی)',
      category: 'ergonomic',
      summary: 'تمرکز بر بار استاتیک مچ، ساعد، بازو و گردن در کارهای تکراری و اداری/آزمایشگاهی.',
      targetTab: 'ergonomics',
      subMethod: 'rula',
      content: `روش RULA امتیازهای وضعیت بالاتنه را همراه با نیروی عضلانی و بار اعمالی ترکیب کرده و امتیاز ۱ تا ۷ را ارائه می‌دهد. امتیاز ۷ بیانگر نیاز مبرم به اصلاحات مهندسی فوری در چیدمان و تجهیزات است.`
    },
    {
      num: 12,
      title: 'روش ارزیابی سریع مواجهه شغلی QEC (Quick Exposure Check)',
      category: 'ergonomic',
      summary: 'ارزیابی تلفیقی مشاهده ارزیاب و احساس ادراک‌شده توسط کارگر در ۴ ناحیه اصلی بدن.',
      targetTab: 'ergonomics',
      subMethod: 'qec',
      content: `متدولوژی QEC توسط دانشگاه سوری انگلستان تدوین گردیده و علاوه بر بررسی وضعیت فیزیکی کمر، شانه، دست و گردن، مدت زمان کار، ارتعاش، تقاضای بینایی و استرس شغلی کارگر را به عنوان ضرایب اثرگذار لحاظ می‌کند.`
    },
    {
      num: 13,
      title: 'ارزیابی ریسک مواجهه با عوامل بیولوژیکی در محیط کار',
      category: 'biological',
      summary: 'پایش و ارزیابی ریسک باکتری‌ها، قارچ‌ها، اندوتوکسین‌ها و لژیونلا در آب‌های صنعتی و پساب.',
      targetTab: 'biological',
      subMethod: 'bio',
      content: `عوامل بیولوژیکی در ۴ گروه خطر طبقه‌بندی می‌شوند (از گروه ۱ بی‌آسیب تا گروه ۴ خطر مرگبار). در پتروشیمی، تمرکز اصلی بر بیوفیلم برج‌های خنک‌کننده (باکتری Legionella pneumophila) و لجن‌های فعال تصفیه‌خانه پساب صنعتی است.`
    },
    {
      num: 14,
      title: 'ارزیابی ریسک استرس شغلی و عوامل روانی-اجتماعی (HSE-MS)',
      category: 'psychosocial',
      summary: 'مدیریت استرس شغلی با استانداردهای مدیریت سلامت و ایمنی انگلستان و پرسشنامه ۳۵ سوالی HSE.',
      targetTab: 'psychosocial',
      subMethod: 'hse_stress',
      content: `استانداردهای مدیریتی HSE هفت بعد اساسی را می‌سنجند: تقاضاها، کنترل، حمایت مسئولان، حمایت همکاران، روابط بین‌فردی، نقش شغلی و تغییرات سازمانی. این روش به ویژه در کاهش خستگی شیفت‌های طولانی و آلارم‌های مکرر پتروشیمی کاربرد دارد.`
    },
    {
      num: 15,
      title: 'ارزیابی جامع ریسک بهداشت شغلی (COHRA - Comprehensive OH Risk Assessment)',
      category: 'comprehensive',
      summary: 'روش تلفیقی ۵ دسته خطر بهداشت حرفه‌ای بر پایه شدت عواقب، احتمال و استقرار ماتریس ALARP.',
      targetTab: 'job-exposure-management',
      subMethod: 'cohra',
      content: `روش COHRA به عنوان متدولوژی رسمی پتروشیمی بندر امام (BIPC-PR-03-10) کلیه خطرات شیمیایی، فیزیکی، ارگونومی، بیولوژیکی و روانی را در قالب شناسنامه شغلی ثبت کرده و رتبه ریسک باقیمانده را پس از اعمال موانع دفاعی محاسبه می‌نماید.`
    },
    {
      num: 16,
      title: 'مهندسی قابلیت اطمینان انسان و ارزیابی ریسک خطای انسانی (Petro-HRA)',
      category: 'comprehensive',
      summary: 'متدولوژی اختصاصی صنایع نفت و گاز نروژ (Equinor & SINTEF) برای پیش‌بینی احتمال خطای انسانی (HEP).',
      targetTab: 'ai-modules',
      subMethod: 'petro_hra',
      content: `روش Petro-HRA خطای انسانی را با آنالیز وظایف شغلی (HTA)، شناسایی حالات خطای شناختی و اعمال ۹ ضریب فرم‌دهنده عملکرد (PSFs) شامل زمان، استرس، پیچیدگی، ارگونومی و آموزش با فرمول:
HEP = Nominal HEP * Product(PSFi)
محاسبه و موانع پاپیونی (Bow-Tie) را استقرار می‌بخشد.`
    }
  ];

  const filteredChapters = chapters.filter(c => {
    const matchCat = selectedCategory === 'all' || c.category === selectedCategory;
    const matchSearch = searchQuery === '' || 
      c.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.summary.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.content.toLowerCase().includes(searchQuery.toLowerCase());
    return matchCat && matchSearch;
  });

  return (
    <div className="space-y-6 animate-fadeIn pb-12 text-right">
      
      {/* Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 rounded-3xl p-6 sm:p-8 text-white shadow-xl border border-indigo-500/20">
        <div className="space-y-3">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-400/30 text-indigo-300 text-xs font-semibold">
            <BookOpen className="w-4 h-4 text-indigo-300" />
            <span>دانشنامه مرجع دانشگاهی و راهنمای محاسباتی ۱۶ فصل</span>
          </div>

          <h1 className="text-xl sm:text-2xl font-black text-white">
            کتاب «روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای» دکتر مهدی جهانگیری و همکاران
          </h1>
          <p className="text-xs text-slate-300 max-w-3xl leading-relaxed">
            مطالعه مبانی علمی، فرمول‌های محاسباتی، متغیرهای ورودی، استانداردهای بین‌المللی و اتصال مستقیم هر فصل به محاسبه‌گر تخصصی و برنامه اقدامات اصلاحی.
          </p>
        </div>
      </div>

      {/* Filter and Search Bar */}
      <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-3" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="جستجو در فصول ۱۶ گانه، نام متد، فرمول‌ها یا کلیدواژه‌ها..."
              className="w-full pr-9 pl-4 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-medium focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex items-center gap-2">
            <select
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)}
              className="p-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-bold text-slate-800"
            >
              <option value="all">همه دسته‌های ارزیابی (۱۶ فصل)</option>
              <option value="chemical">عوامل شیمیایی (فصول ۱ تا ۵)</option>
              <option value="physical">عوامل فیزیکی (فصول ۶ تا ۸)</option>
              <option value="ergonomic">ارگونومی (فصول ۹ تا ۱۲)</option>
              <option value="biological">عوامل بیولوژیکی (فصل ۱۳)</option>
              <option value="psychosocial">روانی-اجتماعی (فصل ۱۴)</option>
              <option value="comprehensive">جامع و خطای انسانی (فصول ۱۵ و ۱۶)</option>
            </select>
          </div>
        </div>
      </div>

      {/* Chapters Accordion Cards */}
      <div className="space-y-4">
        {filteredChapters.map((ch) => {
          const isExpanded = expandedChapter === ch.num;

          return (
            <div 
              key={ch.num}
              className={`bg-white rounded-2xl border transition-all shadow-xs ${
                isExpanded ? 'border-indigo-400 shadow-md ring-2 ring-indigo-500/10' : 'border-slate-200'
              }`}
            >
              <div 
                onClick={() => setExpandedChapter(isExpanded ? null : ch.num)}
                className="p-5 flex items-center justify-between cursor-pointer select-none"
              >
                <div className="flex items-center gap-3">
                  <div className="w-9 h-9 rounded-xl bg-indigo-50 text-indigo-700 font-mono font-black flex items-center justify-center text-sm border border-indigo-200">
                    {ch.num}
                  </div>
                  <div>
                    <h2 className="text-sm font-black text-slate-900">{ch.title}</h2>
                    <p className="text-xs text-slate-500 mt-0.5">{ch.summary}</p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 hidden sm:inline">
                    فصل {ch.num}
                  </span>
                  {isExpanded ? <ChevronUp className="w-5 h-5 text-indigo-600" /> : <ChevronDown className="w-5 h-5 text-slate-400" />}
                </div>
              </div>

              {isExpanded && (
                <div className="px-5 pb-5 pt-2 border-t border-slate-100 text-xs space-y-4 text-slate-700 leading-relaxed animate-fadeIn">
                  <div className="bg-slate-50 rounded-xl p-4 border border-slate-200 whitespace-pre-line font-sans">
                    {ch.content}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2">
                    <span className="text-[11px] text-slate-400">
                      مرجع: کتاب «روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای» دکتر جهانگیری، فصل {ch.num}
                    </span>

                    <button
                      onClick={() => onNavigateToCalculator(ch.targetTab as ActiveTab, ch.subMethod)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold text-xs shadow-md shadow-indigo-600/20 transition-all cursor-pointer"
                    >
                      <span>ورود به محاسبه‌گر اختصاصی فصل {ch.num}</span>
                      <ArrowLeft className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

    </div>
  );
};
