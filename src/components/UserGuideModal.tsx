import React, { useState } from 'react';
import { 
  BookOpen, 
  HelpCircle, 
  CheckCircle2, 
  Building2, 
  GitMerge, 
  Calculator, 
  Sparkles, 
  FileText, 
  Database, 
  ShieldCheck, 
  Sliders, 
  X, 
  ArrowLeft, 
  Search, 
  Download, 
  Printer, 
  Layers, 
  Wrench, 
  Volume2, 
  FlaskConical, 
  Activity, 
  ChevronRight,
  Info
} from 'lucide-react';
import { ActiveTab } from './Navbar';

interface UserGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNavigateToTab?: (tab: ActiveTab) => void;
}

export const UserGuideModal: React.FC<UserGuideModalProps> = ({
  isOpen,
  onClose,
  onNavigateToTab
}) => {
  const [activeSection, setActiveSection] = useState<'quickstart' | 'org_seg' | 'risk_calc' | 'ai_actions' | 'chapters_ref' | 'db_tech'>('quickstart');

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-6 overflow-y-auto animate-fadeIn text-right text-xs">
      <div className="bg-white rounded-3xl max-w-5xl w-full p-5 sm:p-7 shadow-2xl border border-slate-200 space-y-5 max-h-[92vh] flex flex-col">
        
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-amber-500 via-rose-500 to-indigo-600 flex items-center justify-center text-white shadow-md">
              <BookOpen className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-base sm:text-lg font-black text-slate-900">
                  راهنمای جامع کاربری سامانه ارزیابی ریسک بهداشت حرفه‌ای (PetroHRA)
                </h2>
                <span className="text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 px-2 py-0.5 rounded">
                  نسخه سازمانی ۱۶ فصل
                </span>
              </div>
              <p className="text-[11px] text-slate-500 mt-0.5">
                مبنای استقرار: کتاب «روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای» دکتر مهدی جهانگیری و دستورالعمل BIPC-PR-03-10
              </p>
            </div>
          </div>
          
          <button 
            onClick={onClose} 
            className="p-2 rounded-xl text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-1.5 border-b border-slate-100 pb-3">
          {[
            { id: 'quickstart', label: 'شروع سریع و معرفی', icon: HelpCircle },
            { id: 'org_seg', label: 'چارت سازمانی و مشاغل (SEG)', icon: GitMerge },
            { id: 'risk_calc', label: 'تعیین مواجهه و نمره خطر', icon: Calculator },
            { id: 'ai_actions', label: 'اقدامات هوشمند AI و ALARP', icon: Sparkles },
            { id: 'chapters_ref', label: 'فرمول‌های ۱۶ فصل کتاب', icon: Layers },
            { id: 'db_tech', label: 'پایگاه داده لوکال PostgreSQL', icon: Database },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeSection === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveSection(tab.id as any)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl font-bold transition cursor-pointer ${
                  isActive
                    ? 'bg-slate-900 text-white shadow-sm'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-amber-400' : 'text-slate-500'}`} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto space-y-5 pr-1 leading-relaxed text-slate-700">
          
          {/* ============================================================== */}
          {/* TAB 1: QUICKSTART & OVERVIEW */}
          {/* ============================================================== */}
          {activeSection === 'quickstart' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 space-y-2">
                <h3 className="font-black text-sm flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-indigo-600" />
                  هدف و فلسفه ایجاد سامانه PetroHRA
                </h3>
                <p className="text-xs leading-relaxed text-indigo-900">
                  سامانه PetroHRA به منظور پیاده‌سازی گام‌به‌گام چرخه ارزیابی ریسک‌های بهداشت حرفه‌ای (HRA) در صنایع پرخطر کشور طراحی شده است. این سامانه کلیه فرمول‌ها، ضرایب تصحیح و جداول ۱۶ فصل کتاب مرجع دکتر مهدی جهانگیری (انتشارات فن‌آوران و دانشگاه علوم پزشکی شیراز) را به صورت الگوریتم‌های کامپیوتری و موتور هوش مصنوعی استنتاجی ارائه می‌کند.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-2">
                  <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center font-black">
                    ۱
                  </div>
                  <h4 className="font-bold text-xs text-slate-900">چند شرکتی (Multi-Enterprise)</h4>
                  <p className="text-[11px] text-slate-600">
                    سامانه به طور پیش‌فرض برای <strong>پتروشیمی بندر امام (BIPC)</strong> پیکربندی شده است، اما با کلیک بر روی انتخابگر شرکت در بالای هدر، می‌توانید شرکت‌های فولاد، پالایشگاه، خودروسازی، سیمان و غیره را تعریف و مدیریت کنید.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-800 flex items-center justify-center font-black">
                    ۲
                  </div>
                  <h4 className="font-bold text-xs text-slate-900">محاسبه نمره خطر برای هر شغل و SEG</h4>
                  <p className="text-[11px] text-slate-600">
                    برای هر سمت شغلی یا گروه دارای مواجهه مشابه (SEG)، میزان خطر ذاتی (HR) و میزان مواجهه (ER) یا دوز صدا و شاخص لیفتینگ ارگونومی به تفکیک قابل تعریف و ارزیابی است.
                  </p>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 shadow-xs space-y-2">
                  <div className="w-8 h-8 rounded-xl bg-indigo-100 text-indigo-800 flex items-center justify-center font-black">
                    ۳
                  </div>
                  <h4 className="font-bold text-xs text-slate-900">پیشنهاد هوشمند اقدام (AI CAP)</h4>
                  <p className="text-[11px] text-slate-600">
                    بر اساس سطح ریسک محاسبه‌شده، موتور هوش مصنوعی با رعایت اصل <strong>ALARP</strong> و سلسله‌مراتب پنج‌گانه کنترل، بسته اقدام اصلاحی شامل هزینه، جدول زمان‌بندی و استاندارد مرجع پیشنهاد می‌دهد.
                  </p>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <h4 className="font-bold text-xs text-slate-900 flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  نقشه راه ۳ دقیقه‌ای برای شروع به کار سریع ارزیاب بهداشت:
                </h4>
                <ol className="list-decimal list-inside space-y-1.5 text-xs text-slate-700 font-medium">
                  <li><strong>بررسی شرکت فعال:</strong> در منوی بالای سامانه مطمئن شوید شرکت مورد نظر (مثلاً پتروشیمی بندر امام) انتخاب شده است.</li>
                  <li><strong>ورود به بخش چرخه فلوچارت و چارت سازمانی:</strong> از منو وارد تب «چرخه فلوچارت و چارت سازمانی» شوید.</li>
                  <li><strong>تعریف یا انتخاب شغل و SEG:</strong> در زبانه «چارت سازمانی»، واحد، شغل و گروه مواجهه مشابه را مشاهده کنید.</li>
                  <li><strong>کلیک بر روی «نمره خطر و اقدام هوشمند»:</strong> در کارت هر شغل یا SEG، روی دکمه طلایی کلیک کنید.</li>
                  <li><strong>تکمیل مقادیر مواجهه و استعلام هوش مصنوعی:</strong> مقادیر اندازه‌گیری‌شده را وارد کرده و با یک کلیک راهکار مهندسی منطبق با کتاب را ذخیره نمایید.</li>
                </ol>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 2: ORGANIZATIONAL TREE & SEGS */}
          {/* ============================================================== */}
          {activeSection === 'org_seg' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 space-y-2">
                <h3 className="font-black text-sm flex items-center gap-2">
                  <GitMerge className="w-4 h-4 text-amber-600" />
                  سلسله‌مراتب سازمانی و مفهوم گروه مواجهه مشابه (SEG)
                </h3>
                <p className="text-xs text-amber-900 leading-relaxed">
                  بر اساس فصل اول کتاب دکتر جهانگیری و راهنمای NIOSH، ارزیابی تک‌تک کارکنان در مجتمع‌های بزرگ صنعتی به دلیل محدودیت منابع غیرممکن است؛ لذا کارشناسان بهداشت حرفه‌ای باید شاغلین را در «گروه‌های دارای مواجهه مشابه» یا Similar Exposure Groups (SEGs) دسته‌بندی کنند.
                </p>
              </div>

              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-1.5">
                  <span className="font-bold text-slate-900 text-xs block">۱. ساختار سلسله‌مراتبی داده‌ها در سامانه:</span>
                  <div className="text-[11px] text-slate-600 font-mono bg-slate-50 p-2.5 rounded-lg border border-slate-200 leading-relaxed">
                    شرکت صنعتی (Organization) ➔ واحد عملیاتی (Department) ➔ سمت شغلی (Job Position) ➔ گروه مواجهه مشابه (SEG) ➔ پرونده ارزیابی (Workflow Case)
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                  <span className="font-bold text-slate-900 text-xs block">۲. نحوه تعریف یک SEG جدید در سامانه:</span>
                  <ul className="list-disc list-inside space-y-1 text-slate-600 text-[11px]">
                    <li>وارد تب <strong>چرخه فلوچارت و چارت سازمانی</strong> شده و زبانه <strong>ساختار سازمانی و چارت</strong> را انتخاب کنید.</li>
                    <li>در بخش «گروه‌های دارای مواجهه مشابه (SEGs)»، دکمه آبی‌رنگ <strong>افزودن SEG جدید</strong> را بزنید.</li>
                    <li>کد یکتا (مانند SEG-BIPC-01)، نام گروه (مانند نوبتکاران تقطیر آروماتیک)، واحد مربوطه و مشاغل زیرمجموعه را تیک بزنید.</li>
                    <li>خطرات شناسایی‌شده (مانند بنزن، صدای بالای ۸۵ دسی‌بل، استرس گرمایی) را اضافه کرده و ذخیره نمایید.</li>
                  </ul>
                </div>

                <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-1">
                  <span className="font-bold text-xs block">۳. همگنی آماری در SEG:</span>
                  <p className="text-[11px] text-emerald-900">
                    طبق فصل ۱ کتاب، زمانی یک گروه واقعاً همگن (Homogeneous) محسوب می‌شود که ضریب تغییرات هندسی مواجهه (GSD) آن کمتر از ۱/۲ تا ۱/۵ باشد و ۹۵ درصد از توزیع مواجهه شاغلین آن گروه در همان محدوده دوز قرار گیرد.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 3: QUANTITATIVE RISK & EXPOSURE CALCULATION */}
          {/* ============================================================== */}
          {activeSection === 'risk_calc' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-teal-50 border border-teal-200 text-teal-950 space-y-2">
                <h3 className="font-black text-sm flex items-center gap-2">
                  <Calculator className="w-4 h-4 text-teal-600" />
                  تعیین میزان مواجهه و رتبه‌بندی ریسک بر اساس فصول کتاب مرجع
                </h3>
                <p className="text-xs text-teal-900 leading-relaxed">
                  در این سامانه برای هر شغل و هر گروه مواجهه، پارامترهای مواجهه به تفکیک ۵ عامل زیان‌آور (شیمیایی، فیزیکی، ارگونومی، روانی و بیولوژیک) تعریف و نمره خطر محاسبه می‌شود.
                </p>
              </div>

              {/* Chemical Risk Method */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-2 text-rose-700 font-bold text-xs">
                  <FlaskConical className="w-4 h-4" />
                  <span>۱. ارزیابی ریسک شیمیایی به روش نیمه‌کمی MOM / سنگاپور (فصل ۱ کتاب)</span>
                </div>
                <p className="text-[11px] text-slate-600">
                  در این متد، ریسک حاصل‌ضرب رتبه خطر ذاتی ماده (HR) در رتبه مواجهه کارگر (ER) است:
                </p>
                <div className="bg-slate-900 text-amber-300 p-3 rounded-xl font-mono text-center text-xs dir-ltr">
                  RR = √(HR × ER)  &nbsp;|&nbsp;  ER = Measured_Concentration / OEL
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px]">
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <strong className="block text-slate-900 mb-1">رتبه‌بندی خطر ماده (HR):</strong>
                    از ۱ (کم‌خطر / بدون اثر سمی) تا ۵ (مواد سرطان‌زا گروه 1 IARC مانند بنزن، آزبست، وینیل کلراید).
                  </div>
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                    <strong className="block text-slate-900 mb-1">رتبه‌بندی مواجهه (ER):</strong>
                    اگر نسبت غلظت به OEL کمتر از ۰/۱ باشد ER=1، بین ۰/۱ تا ۰/۵ برابر ER=2، بین ۰/۵ تا ۱ برابر ER=3، بین ۱ تا ۲ برابر ER=4 و بالاتر از ۲ برابر حد مجاز ER=5 خواهد بود.
                  </div>
                </div>
              </div>

              {/* Physical Risk: Noise */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-2 text-blue-700 font-bold text-xs">
                  <Volume2 className="w-4 h-4" />
                  <span>۲. ارزیابی مواجهه با صدا و دوز دریافتی (فصل ۸ کتاب)</span>
                </div>
                <div className="bg-slate-900 text-teal-300 p-3 rounded-xl font-mono text-center text-xs dir-ltr">
                  L_ex,8h = L_p + 10 × log10(T / 8)  &nbsp;|&nbsp;  Dose% = 100 × (T / 8) × 2^((L - 85) / 3)
                </div>
                <p className="text-[11px] text-slate-600">
                  حد مجاز مواجهه ۸ ساعته صدا طبق استاندارد بهداشت حرفه‌ای ایران و OSHA/NIOSH برابر <strong>85 dBA</strong> است. ترازهای بالاتر از 85 dBA در محدوده خطرناک (ALARP یا غیرقابل تحمل) قرار گرفته و نیازمند کنترل مهندسی صوت هستند.
                </p>
              </div>

              {/* Ergonomics: NIOSH & REBA */}
              <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2.5">
                <div className="flex items-center gap-2 text-emerald-700 font-bold text-xs">
                  <Activity className="w-4 h-4" />
                  <span>۳. ارزیابی ریسک ارگونومی (فصول ۱۰، ۱۱ و ۱۲ کتاب)</span>
                </div>
                <div className="bg-slate-900 text-emerald-300 p-3 rounded-xl font-mono text-center text-xs dir-ltr">
                  Lifting Index (LI) = Actual_Weight / RWL  &nbsp;|&nbsp;  RWL = LC × HM × VM × DM × AM × FM × CM
                </div>
                <p className="text-[11px] text-slate-600">
                  اگر شاخص بالابری (LI) بزرگتر از <strong>1.0</strong> باشد، وظیفه شغلی مستعد ایجاد کمردرد و آسیب‌های اسکلتی-عضلانی بوده و شاخص بالای <strong>3.0</strong> در ناحیه قرمز و خطر بحرانی قرار دارد.
                </p>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 4: SMART AI ACTIONS & ALARP */}
          {/* ============================================================== */}
          {activeSection === 'ai_actions' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-indigo-50 border border-indigo-200 text-indigo-950 space-y-2">
                <h3 className="font-black text-sm flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-indigo-600" />
                  موتور هوش مصنوعی و توجیه اقدامات بر اساس اصل ALARP
                </h3>
                <p className="text-xs text-indigo-900 leading-relaxed">
                  اصل <strong>ALARP (As Low As Reasonably Practicable)</strong> حکم می‌کند که اقدامات کنترل ریسک باید تا جایی پیش روند که هزینه یا دشواری کاهش بیشتر ریسک، با فایده حاصله «عدم تناسب فاحش» (Gross Disproportion) پیدا کند.
                </p>
              </div>

              <div className="space-y-3">
                <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
                  <h4 className="font-bold text-xs text-slate-900 flex items-center gap-2">
                    <Wrench className="w-4 h-4 text-amber-600" />
                    سلسله‌مراتب پنج‌گانه اقدامات پیشنهادی هوش مصنوعی:
                  </h4>
                  <div className="grid grid-cols-1 sm:grid-cols-5 gap-2 text-center text-[10px]">
                    <div className="p-2 rounded-xl bg-emerald-50 text-emerald-900 border border-emerald-200 font-bold">
                      ۱. حذف خطر (Elimination)
                    </div>
                    <div className="p-2 rounded-xl bg-teal-50 text-teal-900 border border-teal-200 font-bold">
                      ۲. جایگزینی (Substitution)
                    </div>
                    <div className="p-2 rounded-xl bg-blue-50 text-blue-900 border border-blue-200 font-bold">
                      ۳. کنترل مهندسی (Engineering)
                    </div>
                    <div className="p-2 rounded-xl bg-amber-50 text-amber-900 border border-amber-200 font-bold">
                      ۴. کنترل مدیریتی (Administrative)
                    </div>
                    <div className="p-2 rounded-xl bg-rose-50 text-rose-900 border border-rose-200 font-bold">
                      ۵. حفاظت فردی (PPE)
                    </div>
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-white border border-slate-200 space-y-2">
                  <h4 className="font-bold text-xs text-slate-900">
                    چگونه هوش مصنوعی برای شغل یا SEG اقدام پیشنهاد می‌دهد؟
                  </h4>
                  <ol className="list-decimal list-inside space-y-1.5 text-[11px] text-slate-600">
                    <li>روی دکمه <strong>نمره خطر و اقدام هوشمند</strong> در کارت شغل یا SEG کلیک کنید.</li>
                    <li>عامل زیان‌آور (مثلاً بخارات بنزن، صدای کمپرسور، حمل بار دستی) و مقادیر مواجهه را وارد کنید.</li>
                    <li>روی دکمه <strong>پیشنهاد اقدام هوشمند با AI</strong> کلیک کنید.</li>
                    <li>موتور هوش مصنوعی مستقیماً متن ۱۶ فصل کتاب را واکاوی کرده و راهکار فنی (مثلاً نصب هود مکنده موضعی LEV با سرعت ربایش ۰/۵ متر بر ثانیه، مافلر صوتی یا جک بالابر هیدرولیکی) را به همراه رفرنس دقیق فصل و استاندارد ارائه می‌دهد.</li>
                    <li>با کلیک بر روی <strong>ذخیره اقدام در کارنامه شغلی</strong>، رکورد بلافاصله در پایگاه داده محلی PostgreSQL ثبت می‌گردد.</li>
                  </ol>
                </div>
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 5: 16 CHAPTERS REFERENCE MATRIX */}
          {/* ============================================================== */}
          {activeSection === 'chapters_ref' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-purple-50 border border-purple-200 text-purple-950 space-y-1.5">
                <h3 className="font-black text-sm flex items-center gap-2">
                  <Layers className="w-4 h-4 text-purple-600" />
                  ماتریس ۱۶ فصل کتاب «روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای» دکتر جهانگیری
                </h3>
                <p className="text-xs text-purple-900">
                  کلیه روش‌های زیر به عنوان ماژول‌های محاسباتی تعاملی در سامانه پیاده‌سازی شده‌اند:
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                {[
                  { ch: 'فصل ۱', title: 'ارزیابی ریسک بهداشت شغلی (MOM و نانو)', cat: 'شیمیایی', std: 'MOM 2005 / ISO/TR 12885' },
                  { ch: 'فصل ۲', title: 'ارزیابی ریسک مواد محرک و خورنده پوستی', cat: 'شیمیایی', std: 'COSHH Essentials / GHS' },
                  { ch: 'فصل ۳', title: 'ارزیابی ریسک مواد سمّی و زیان‌آور تنفسی', cat: 'شیمیایی', std: 'HSE MDHS / ACGIH TLV' },
                  { ch: 'فصل ۴', title: 'ارزیابی ریسک مواد بیولوژیک و پاتوژن‌ها', cat: 'بیولوژیک', std: 'CDC/NIH Biosafety / OSHA' },
                  { ch: 'فصل ۵', title: 'ارزیابی ریسک استرس و عوامل روانی (HSE-MS)', cat: 'روانی', std: 'UK HSE MS / COPSOQ' },
                  { ch: 'فصل ۶', title: 'ارزیابی بار کاری ذهنی (NASA-TLX)', cat: 'ارگونومی', std: 'NASA Task Load Index' },
                  { ch: 'فصل ۷', title: 'ارزیابی ریسک استرس گرمایی (WBGT و PHS)', cat: 'فیزیکی', std: 'ISO 7243 / ISO 7933' },
                  { ch: 'فصل ۸', title: 'ارزیابی ریسک مواجهه با صدا و افت شنوایی', cat: 'فیزیکی', std: 'ISO 1999 / OSHA 1910.95' },
                  { ch: 'فصل ۹', title: 'ارزیابی ارتعاش تمام بدن (WBV) و دست-بازو (HAV)', cat: 'فیزیکی', std: 'ISO 2631 / ISO 5349' },
                  { ch: 'فصل ۱۰', title: 'ارزیابی وضعیت بدنی به روش REBA و RULA', cat: 'ارگونومی', std: 'Hignett & McAtamney' },
                  { ch: 'فصل ۱۱', title: 'ارزیابی سریع مواجهه ارگونومی (QEC)', cat: 'ارگونومی', std: 'David & Woods (UK HSE)' },
                  { ch: 'فصل ۱۲', title: 'ارزیابی بلند کردن بار دستی (NIOSH RNLE)', cat: 'ارگونومی', std: 'Waters et al. 1993' },
                  { ch: 'فصل ۱۳', title: 'ارزیابی حمل دستی بار به روش کشیدن و هل دادن', cat: 'ارگونومی', std: 'Snook & Ciriello Tables' },
                  { ch: 'فصل ۱۴', title: 'ارزیابی شاخص‌های شغلی کلید (KIM)', cat: 'ارگونومی', std: 'BAuA Germany (KIM-LHO)' },
                  { ch: 'فصل ۱۵', title: 'ارزیابی حرکات تکراری اندام فوقانی (OCRA)', cat: 'ارگونومی', std: 'ISO 11228-3 / Colombini' },
                  { ch: 'فصل ۱۶', title: 'ارزیابی ریسک روشنایی و پرتوهای غیریونساز', cat: 'فیزیکی', std: 'IESNA / ICNIRP / ACGIH' }
                ].map((item, idx) => (
                  <div key={idx} className="p-3 rounded-xl bg-white border border-slate-200 hover:border-indigo-300 transition shadow-xs flex items-center justify-between">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-black text-indigo-700 font-mono text-[11px]">{item.ch}</span>
                        <span className="font-bold text-slate-800 text-[11px]">{item.title}</span>
                      </div>
                      <span className="text-[10px] text-slate-500 font-mono mt-0.5 block">استاندارد: {item.std}</span>
                    </div>
                    <span className="text-[10px] bg-slate-100 text-slate-700 px-2 py-0.5 rounded font-bold">
                      {item.cat}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* ============================================================== */}
          {/* TAB 6: LOCAL POSTGRESQL ARCHITECTURE */}
          {/* ============================================================== */}
          {activeSection === 'db_tech' && (
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-950 space-y-2">
                <h3 className="font-black text-sm flex items-center gap-2">
                  <Database className="w-4 h-4 text-emerald-600" />
                  معماری پایگاه داده PostgreSQL محلی بر روی هارد سرور
                </h3>
                <p className="text-xs text-emerald-900 leading-relaxed">
                  سامانه PetroHRA به گونه‌ای مهندسی شده است که تمامی اطلاعات پرونده‌ها، شاغلین، چارت سازمانی و اقدامات اصلاحی مستقیماً در پایگاه داده رابطه‌ای <strong>PostgreSQL</strong> و درون فایل‌سیستم هارد سرور (مسیر <code>data/postgres_local/</code>) ذخیره می‌گردند.
                </p>
              </div>

              <div className="space-y-3">
                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                  <span className="font-bold text-slate-900 text-xs block">مشخصات فنی ذخیره‌سازی:</span>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-[11px] font-mono">
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">موتور پایگاه داده:</span>
                      <strong className="text-slate-900">PostgreSQL 16.x (Embedded PGlite Engine)</strong>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">مسیر فیزیکی روی دیسک:</span>
                      <strong className="text-slate-900">./data/postgres_local/</strong>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">وابستگی به کلود/اینترنت:</span>
                      <strong className="text-emerald-700">صفر درصد (۱۰۰٪ محلی و ایزوله)</strong>
                    </div>
                    <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                      <span className="text-slate-500 block">جداول فعال در دیتابیس:</span>
                      <strong className="text-indigo-700">۹ جدول رابطه‌ای (ACID Compliant)</strong>
                    </div>
                  </div>
                </div>

                <div className="p-3.5 rounded-xl bg-white border border-slate-200 space-y-2">
                  <span className="font-bold text-slate-900 text-xs block">پشتیبان‌گیری (Backup):</span>
                  <p className="text-[11px] text-slate-600 leading-relaxed">
                    برای تهیه نسخه پشتیبان کامل از کلیه داده‌های سازمانی، تنها کافی است پوشه <code>data/postgres_local/</code> را کپی کرده یا با استفاده از دکمه «خروجی پشتیبان» در بخش پرونده‌ها فایل JSON را دانلود نمایید.
                  </p>
                </div>
              </div>
            </div>
          )}

        </div>

        {/* Footer Actions */}
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-slate-200 text-xs">
          <div className="text-slate-500 text-[11px]">
            نیاز به مطالعه مستقیم متن کتاب دارید؟ وارد بخش <strong>«دانشنامه ۱۶ فصل»</strong> یا <strong>«دستیار RAG کتاب»</strong> شوید.
          </div>
          
          <div className="flex items-center gap-2">
            {onNavigateToTab && (
              <button
                onClick={() => {
                  onClose();
                  onNavigateToTab('hra-flowchart');
                }}
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold transition shadow-sm cursor-pointer"
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>ورود به چرخه فلوچارت و ارزیابی ریسک</span>
              </button>
            )}

            <button
              onClick={onClose}
              className="px-4 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold transition cursor-pointer"
            >
              بستن راهنما
            </button>
          </div>
        </div>

      </div>
    </div>
  );
};
