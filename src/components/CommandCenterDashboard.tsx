import React, { useState, useMemo, useEffect } from 'react';
import { apiFetch } from '../services/authService';
import { 
  ShieldCheck, 
  AlertTriangle, 
  Activity, 
  FlaskConical, 
  Volume2, 
  FileText, 
  Sparkles, 
  BookOpen, 
  Users, 
  CheckCircle2, 
  Wrench, 
  ArrowLeft, 
  Sliders, 
  TrendingDown, 
  Stethoscope, 
  GitMerge, 
  Building2,
  Search,
  BrainCircuit,
  BarChart3,
  Layers,
  Database,
  ExternalLink,
  HelpCircle,
  FolderKanban,
  Check,
  Calculator,
  Cpu,
  BarChart2,
  Factory,
  Lock
} from 'lucide-react';
import { ActiveTab, AssessmentRecord, AuthUser, OrganizationInfo } from '../types';

export type ModuleCategory = 'all' | 'core_hra' | 'calculators' | 'ai_knowledge' | 'management';

interface DashboardProps {
  records: AssessmentRecord[];
  currentUser?: AuthUser | null;
  onNavigateToTab: (tab: ActiveTab) => void;
  onOpenAICopilot: (prefill: any) => void;
  onOpenSaved: () => void;
  onOpenDeploymentGuide: () => void;
  onOpenUserGuide?: () => void;
  onOpenCompanyManager?: () => void;
  activeCompany?: OrganizationInfo | null;
  activeCategoryView?: ModuleCategory | null;
  onChangeCategoryView?: (cat: ModuleCategory | null) => void;
  canGoBack?: boolean;
  onGoBack?: () => void;
  previousPageLabel?: string;
}

interface ModuleItem {
  id: ActiveTab;
  title: string;
  category: ModuleCategory;
  categoryLabel: string;
  kicker: string;
  description: string;
  icon: React.ElementType;
  badge: string;
  accentColor: string;
  highlight?: boolean;
}

export const CommandCenterDashboard: React.FC<DashboardProps> = ({
  records,
  currentUser,
  onNavigateToTab,
  onOpenAICopilot,
  onOpenSaved,
  onOpenDeploymentGuide,
  onOpenUserGuide,
  onOpenCompanyManager,
  activeCompany,
  activeCategoryView: controlledCategoryView,
  onChangeCategoryView
}) => {
  const [corpusSummary, setCorpusSummary] = useState<{ totalChapters: number; totalChunks: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/rag/corpus')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!cancelled && data && typeof data.totalChunks === 'number') {
          setCorpusSummary({
            totalChapters: Number(data.totalChapters || 16),
            totalChunks: Number(data.totalChunks || 0),
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const canAccessAnalytics =
    !currentUser || currentUser.isAdmin || currentUser.allowedTabs.includes('analytics');
  // activeCategoryView is null by default: shows only the 4 big category blocks
  // When user clicks a category tile, it switches to that dedicated category view!
  const [internalCategoryView, setInternalCategoryView] = useState<ModuleCategory | null>(null);
  const activeCategoryView = controlledCategoryView !== undefined ? controlledCategoryView : internalCategoryView;
  const setActiveCategoryView = (cat: ModuleCategory | null) => {
    if (onChangeCategoryView) {
      onChangeCategoryView(cat);
    } else {
      setInternalCategoryView(cat);
    }
  };
  const [searchQuery, setSearchQuery] = useState('');

  const highRiskCount = records.filter(r => r.alarpStatus === 'غیرقابل تحمل').length;
  const alarpCount = records.filter(r => r.alarpStatus === 'محدوده ALARP' || r.alarpStatus === 'قابل تحمل').length;
  const acceptableCount = records.filter(r => r.alarpStatus === 'پذیرفتنی').length;

  // Complete Catalog of ALL 15 System Modules
  const modules: ModuleItem[] = [
    // 1. چرخه اصلی HRA و چارت سازمانی (۴ مورد)
    {
      id: 'hra-flowchart',
      title: 'چرخه فلوچارت و ساختار سازمانی HRA',
      category: 'core_hra',
      categoryLabel: 'چرخه اصلی HRA و چارت سازمانی',
      kicker: 'مدیریت واحدها، مشاغل و گروه‌های مواجهه (SEGs)',
      description: 'تعریف ساختار سازمانی، خوشه‌بندی گروه‌های مواجهه مشابه (SEG)، رصد گام‌های تصمیم‌گیری فلوچارت، محاسبه نمره خطر هر شغل و اتصال به هوش مصنوعی.',
      icon: GitMerge,
      badge: 'هسته مرکزی',
      accentColor: 'orange',
      highlight: true
    },
    {
      id: 'corrective-actions',
      title: 'اقدامات اصلاحی بر اساس کتاب (CAP)',
      category: 'core_hra',
      categoryLabel: 'چرخه اصلی HRA و چارت سازمانی',
      kicker: 'سلسله‌مراتب پنج‌گانه و اصل ALARP',
      description: 'مدیریت برنامه جامع اقدامات اصلاحی منطبق بر ۱۶ فصل کتاب دکتر جهانگیری، تحلیل ضریب عدم تناسب (Disproportion Factor) و اولویت‌بندی بودجه کاهش ریسک.',
      icon: Wrench,
      badge: 'مدیریت CAP',
      accentColor: 'orange',
      highlight: true
    },
    {
      id: 'petrochem-cohra',
      title: 'کاربرگ جامع خطرات پنج‌گانه COHRA',
      category: 'core_hra',
      categoryLabel: 'چرخه اصلی HRA و چارت سازمانی',
      kicker: 'دستورالعمل رسمی BIPC-PR-03-10',
      description: 'ارزیابی یکپارچه خطرات شیمیایی، فیزیکی، ارگونومی، بیولوژیکی و روانی متناظر با شرح وظایف شغلی با فرمول تراز ریسک RR = (Se × Pr) ÷ ۱۰.',
      icon: FileText,
      badge: 'کاربرگ رسمی',
      accentColor: 'orange'
    },
    {
      id: 'occupational-health',
      title: 'مرکز طب کار و پرونده سلامت شاغلین',
      category: 'core_hra',
      categoryLabel: 'چرخه اصلی HRA و چارت سازمانی',
      kicker: 'پایش بالینی و ماده ۹۲ قانون کار',
      description: 'پرونده‌های سلامت شغلی کارکنان، پایش شنوایی‌سنجی (ناچ ۴۰۰۰ هرتز)، اسپیرومتری ریه، بیومارکرهای BEI و صدور گواهی رسمی تناسب شغلی.',
      icon: Stethoscope,
      badge: 'ماده ۹۲',
      accentColor: 'orange'
    },
    {
      id: 'harmful-agents',
      title: 'بانک و فرم ثبت عوامل زیان‌آور (۵ دسته)',
      category: 'core_hra',
      categoryLabel: 'چرخه اصلی HRA و چارت سازمانی',
      kicker: 'شیمیایی، فیزیکی، ارگونومی، بیولوژیک، روانی',
      description: 'ثبت، ویرایش و مدیریت عوامل زیان‌آور محیط کار در ۵ دسته کلی همراه با علل، پیامدها، کنترل‌های SOP/PPE و الزامات قانونی برای استفاده در JHA و HRA.',
      icon: Database,
      badge: 'کاتالوگ ۵گانه',
      accentColor: 'orange',
      highlight: true
    },
    {
      id: 'jha-analysis',
      title: 'شناسایی خطرات و ارزیابی ریسک JHA',
      category: 'core_hra',
      categoryLabel: 'چرخه اصلی HRA و چارت سازمانی',
      kicker: 'تخصیص گروه مواجهه (SEG) برای هر وظیفه شغل',
      description: 'تدوین فرم رسمی JHA به تفکیک وظایف شغل (روتین/غیرروتین/اضطراری)، تعیین SEG اختصاصی هر وظیفه، ماتریس ریسک S×P=R و چاپ کاربرگ رسمی.',
      icon: FileText,
      badge: 'فرم JHA',
      accentColor: 'orange',
      highlight: true
    },

    // 2. محاسبه‌گرهای ارزیابی ریسک (۶ مورد)
    {
      id: 'chemical',
      title: 'ارزیابی ریسک مواد شیمیایی و سرطان‌زایی',
      category: 'calculators',
      categoryLabel: 'محاسبه‌گرهای ارزیابی ریسک',
      kicker: 'فصول ۱ تا ۳ کتاب دکتر جهانگیری',
      description: 'مدل نیمه‌کمی MOM سنگاپور (RR = √(HR × ER))، ارزیابی کمی ریسک سرطان EPA IRIS (بنزن و ترکیبات آلی فرار)، COSHH و نانوذرات.',
      icon: FlaskConical,
      badge: 'MOM / IRIS',
      accentColor: 'sky'
    },
    {
      id: 'physical',
      title: 'عوامل زیان‌آور فیزیکی (صدا، گرما، ارتعاش)',
      category: 'calculators',
      categoryLabel: 'محاسبه‌گرهای ارزیابی ریسک',
      kicker: 'فصول ۶ تا ۹ و ۱۶ کتاب مرجع',
      description: 'محاسبه دوز و تراز معادل صدا (ISO 1999 و OSHA)، پایش استرس گرمایی WBGT و TWL، ارتعاش دست-بازو و تمام بدن و ارزیابی روشنایی محیط کار.',
      icon: Volume2,
      badge: 'صدا و گرما',
      accentColor: 'sky'
    },
    {
      id: 'ergonomics',
      title: 'محاسبه‌گرهای تخصصی ارگونومی',
      category: 'calculators',
      categoryLabel: 'محاسبه‌گرهای ارزیابی ریسک',
      kicker: 'فصول ۱۰ تا ۱۵ کتاب مرجع',
      description: 'معادله بلند کردن بار نایوش (NIOSH RWL & LI)، متدهای ارزیابی وضعیت بدنی REBA و RULA، روش ارزیابی سریع مواجهه QEC و راهنمای KIM.',
      icon: Activity,
      badge: 'NIOSH / REBA',
      accentColor: 'sky'
    },
    {
      id: 'psychosocial',
      title: 'عوامل استرس‌زای روانی و بار کاری ذهنی',
      category: 'calculators',
      categoryLabel: 'محاسبه‌گرهای ارزیابی ریسک',
      kicker: 'فصول ۵ و ۶ کتاب مرجع',
      description: 'پرسشنامه استاندارد ۳۵ سوالی مدیریت استرس شغلی HSE-MS، ارزیابی بار کاری ذهنی چندبعدی NASA-TLX و سنجش فرسودگی شغلی.',
      icon: BrainCircuit,
      badge: 'HSE-MS / NASA',
      accentColor: 'sky'
    },
    {
      id: 'biological',
      title: 'عوامل زیان‌آور بیولوژیک و پاتوژن‌ها',
      category: 'calculators',
      categoryLabel: 'محاسبه‌گرهای ارزیابی ریسک',
      kicker: 'فصل ۴ کتاب مرجع',
      description: 'رتبه‌بندی خطرات زیستی، طبقه‌بندی سطوح ایمنی زیستی (BSL 1-4)، پایش کارکنان در معرض عفونت‌ها و دستورالعمل‌های حفاظت زیستی CDC/NIH.',
      icon: ShieldCheck,
      badge: 'Biosafety',
      accentColor: 'sky'
    },
    {
      id: 'comprehensive',
      title: 'طبقه‌بندی ALARP و معرفی روش‌های ارزیابی جامع',
      category: 'calculators',
      categoryLabel: 'محاسبه‌گرهای ارزیابی ریسک',
      kicker: 'فصل ۱ (ص ۳۹–۴۲) و معرفی فصول ۱۱، ۱۲، ۱۳، ۱۵ و ۱۶',
      description: 'طبقه‌بندی سه‌سطحی ریسک و ALARP، سلسله‌مراتب کنترل و ارزیابی اثربخشی (فصل ۱)، همراه با معرفی مستند روش‌های پاپیونی، TV-OHRA، HRA-IOGP، IOH و HIA (ماشین‌حساب‌ها به‌زودی).',
      icon: Layers,
      badge: 'ALARP · فصول ۱۱–۱۶',
      accentColor: 'sky'
    },

    // 3. هوش مصنوعی و دانش فنی (۳ مورد)
    {
      id: 'rag-assistant',
      title: 'دستیار هوشمند RAG کتاب (۱۶ فصل مرجع)',
      category: 'ai_knowledge',
      categoryLabel: 'هوش مصنوعی و دانش فنی',
      kicker: corpusSummary
        ? `پایگاه دانش کتاب: ${corpusSummary.totalChapters.toLocaleString('fa-IR')} فصل و ${corpusSummary.totalChunks.toLocaleString('fa-IR')} قطعه نمایه‌شده`
        : 'جستجوی مستقیم در متن کامل ۱۶ فصل کتاب',
      description: 'سامانه پرسش و پاسخ مستند از متن کامل کتاب دکتر جهانگیری؛ بازیابی فرمول‌ها، جدول‌ها، کدهای خطر و حدود آستانه با استناد دقیق به شماره فصل، بخش، جدول و رابطه.',
      icon: Sparkles,
      badge: corpusSummary ? `${corpusSummary.totalChunks.toLocaleString('fa-IR')} سند کتاب` : 'RAG هوشمند',
      accentColor: 'purple',
      highlight: true
    },
    {
      id: 'ai-modules',
      title: 'موتور هوش مصنوعی تحلیلی Petro-HRA',
      category: 'ai_knowledge',
      categoryLabel: 'هوش مصنوعی و دانش فنی',
      kicker: 'استنتاج فازی ALARP و شبیه‌سازها',
      description: 'پیش‌بینی احتمال خطای انسانی (HEP)، اتوماسیون پیشنهاد اقدامات مهندسی، شبیه‌ساز افت شنوایی در طول عمر کاری و تحلیل کوهورت‌های شغلی.',
      icon: Sparkles,
      badge: 'مدل‌های تحلیلی',
      accentColor: 'purple'
    },
    {
      id: 'encyclopedia',
      title: 'دانشنامه مدون ۱۶ فصل کتاب مرجع',
      category: 'ai_knowledge',
      categoryLabel: 'هوش مصنوعی و دانش فنی',
      kicker: 'مرجع علمی و استانداردهای حاکم',
      description: 'خلاصه کاربردی، متدولوژی، تعاریف استاندارد (ACGIH / OSHA / ISO)، فرمول‌ها و ماتریس‌های تصمیم‌گیری کلیه ۱۶ فصل کتاب دکتر جهانگیری.',
      icon: BookOpen,
      badge: '۱۶ فصل',
      accentColor: 'purple'
    },

    // 4. مدیریت و گزارش‌ها (۲ مورد)
    {
      id: 'analytics',
      title: 'گزارش‌های مدیریتی و پایش ریسک',
      category: 'management',
      categoryLabel: 'مدیریت و گزارش‌ها',
      kicker: 'ماتریس وضعیت ریسک و تصمیم‌گیری',
      description: 'پوشش ارزیابی مشاغل، ماتریس تجمیعی COHRA، مقایسه مجتمع‌ها، نقشه حرارتی استرس ۷ بعدی، روند زمانی و دوره‌های آموزشی.',
      icon: BarChart3,
      badge: 'گزارش مدیریتی',
      accentColor: 'green'
    },
    {
      id: 'user-management',
      title: 'مدیریت کاربران و دسترسی‌ها (RBAC)',
      category: 'management',
      categoryLabel: 'مدیریت و گزارش‌ها',
      kicker: 'امنیت و کنترل دسترسی سازمانی',
      description: 'تعریف نقش‌های سازمانی (ارزیاب بهداشت، پزشک طب کار، مدیر HSE، مدیر سیستم)، تخصیص تب‌های مجاز به هر کاربر و مدیریت رمزهای عبور.',
      icon: Users,
      badge: 'امنیت RBAC',
      accentColor: 'green'
    }
  ];

  // Filtering based on active category view and search query
  const filteredModules = useMemo(() => {
    if (!activeCategoryView) return [];

    return modules.filter(m => {
      const matchCategory = activeCategoryView === 'all' || m.category === activeCategoryView;
      if (!matchCategory) return false;

      if (!searchQuery.trim()) return true;

      const q = searchQuery.toLowerCase().trim();
      return (
        m.title.toLowerCase().includes(q) ||
        m.description.toLowerCase().includes(q) ||
        m.kicker.toLowerCase().includes(q) ||
        m.badge.toLowerCase().includes(q) ||
        m.categoryLabel.toLowerCase().includes(q)
      );
    });
  }, [modules, activeCategoryView, searchQuery]);

  // Information for the 4 diagram category cards
  // Exactly matching the user's uploaded images
  const categoryTiles = [
    // Top-Right in diagram (Blue): محاسبه گرهای ارزیابی ریسک (۶)
    {
      id: 'calculators' as ModuleCategory,
      title: 'محاسبه گرهای ارزیابی ریسک (۶)',
      count: 6,
      bgColor: 'bg-[#72b8ea]',
      hoverBg: 'hover:bg-[#63aee4]',
      borderColor: 'border-[#5aa5db]',
      textColor: 'text-slate-950',
      icon: Calculator
    },
    // Top-Left in diagram (Peach/Orange): چرخه اصلی HRA و چارت سازمانی (۶)
    {
      id: 'core_hra' as ModuleCategory,
      title: 'چرخه اصلی HRA و چارت سازمانی\n(۶)',
      count: 6,
      bgColor: 'bg-[#f59e79]',
      hoverBg: 'hover:bg-[#f19066]',
      borderColor: 'border-[#e1825b]',
      textColor: 'text-slate-950',
      icon: GitMerge
    },
    // Bottom-Right in diagram (Green): مدیریت و گزارش ها (۲)
    {
      id: 'management' as ModuleCategory,
      title: 'مدیریت و گزارش ها (۲)',
      count: 2,
      bgColor: 'bg-[#85c980]',
      hoverBg: 'hover:bg-[#78bf73]',
      borderColor: 'border-[#6cb767]',
      textColor: 'text-slate-950',
      icon: BarChart2
    },
    // Bottom-Left in diagram (Purple): هوش مصنوعی و دانش فنی (۳)
    {
      id: 'ai_knowledge' as ModuleCategory,
      title: 'هوش مصنوعی و دانش فنی (۳)',
      count: 3,
      bgColor: 'bg-[#c084ba]',
      hoverBg: 'hover:bg-[#b774b0]',
      borderColor: 'border-[#a865a1]',
      textColor: 'text-slate-950',
      icon: Cpu
    }
  ];

  // Helper title for current active category view
  const currentCategoryTitle = useMemo(() => {
    if (!activeCategoryView) return '';
    if (activeCategoryView === 'all') return 'تمامی ماژول‌های سامانه (۱۷ بخش)';
    const tile = categoryTiles.find(t => t.id === activeCategoryView);
    return tile ? tile.title.replace('\n', ' ') : '';
  }, [activeCategoryView]);

  return (
    <div className="space-y-6 animate-fadeIn pb-16 text-right">
      
      {/* ========================================================================= */}
      {/* 1. CLEAN EXECUTIVE HERO BANNER (Removed verbose subtitle as requested) */}
      {/* ========================================================================= */}
      <div className="bg-gradient-to-r from-slate-950 via-slate-900 to-indigo-950 rounded-3xl p-5 sm:p-7 text-white shadow-xl border border-slate-800 relative overflow-hidden">
        <div className="relative z-10 flex flex-wrap items-center justify-between gap-4">
          <div>
            <div className="flex items-center gap-2 mb-1.5">
              <span className="font-bold text-xs text-amber-400">
                {activeCompany?.name || 'شرکت پتروشیمی بندر امام (BIPC)'}
              </span>
            </div>
            <h1 className="text-xl sm:text-2xl font-black text-white leading-tight">
              سامانه مدیریت و ارزیابی ریسک‌های بهداشت حرفه‌ای (HRA)
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {onOpenCompanyManager && (
              <button
                type="button"
                onClick={onOpenCompanyManager}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition cursor-pointer"
                title="تغییر یا مدیریت شرکت‌های صنعتی"
              >
                <Building2 className="w-3.5 h-3.5 text-amber-400" />
                <span>مدیریت شرکت‌ها</span>
              </button>
            )}

            {onOpenUserGuide && (
              <button
                type="button"
                onClick={onOpenUserGuide}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-900/60 hover:bg-indigo-800 text-indigo-200 border border-indigo-700/70 text-xs font-bold transition cursor-pointer"
                title="راهنمای جامع کاربری سامانه"
              >
                <BookOpen className="w-3.5 h-3.5 text-indigo-300" />
                <span>راهنما</span>
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ========================================================================= */}
      {/* 2. SUMMARY KPI METRIC BOXES */}
      {/* ========================================================================= */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">

        <div 
          onClick={() => onNavigateToTab('corrective-actions')}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-rose-200/80 bg-rose-50/20 shadow-xs hover:border-rose-300 transition cursor-pointer flex items-center justify-between group"
        >
          <div>
            <span className="text-xs font-bold text-rose-700 block">ریسک‌های غیرقابل تحمل</span>
            <span className="text-2xl font-black font-mono text-rose-600 mt-1 block group-hover:scale-105 transition-transform">
              {highRiskCount}
            </span>
            <span className="text-[11px] text-rose-600/80 mt-0.5 block">نیازمند مداخله فوری مهندسی ➔</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-rose-100 flex items-center justify-center text-rose-600">
            <AlertTriangle className="w-6 h-6" />
          </div>
        </div>

        <div 
          onClick={() => onNavigateToTab('corrective-actions')}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-amber-200/80 bg-amber-50/20 shadow-xs hover:border-amber-300 transition cursor-pointer flex items-center justify-between group"
        >
          <div>
            <span className="text-xs font-bold text-amber-800 block">محدوده قابل تحمل ALARP</span>
            <span className="text-2xl font-black font-mono text-amber-600 mt-1 block group-hover:scale-105 transition-transform">
              {alarpCount}
            </span>
            <span className="text-[11px] text-amber-700/80 mt-0.5 block">تحت کنترل‌های مهندسی-اداری ➔</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-amber-100 flex items-center justify-center text-amber-700">
            <ShieldCheck className="w-6 h-6" />
          </div>
        </div>

        <div 
          onClick={() => onNavigateToTab('analytics')}
          className="bg-white rounded-2xl p-4 sm:p-5 border border-emerald-200/80 bg-emerald-50/20 shadow-xs hover:border-emerald-300 transition cursor-pointer flex items-center justify-between group"
        >
          <div>
            <span className="text-xs font-bold text-emerald-800 block">ریسک‌های پذیرفتنی</span>
            <span className="text-2xl font-black font-mono text-emerald-600 mt-1 block group-hover:scale-105 transition-transform">
              {acceptableCount}
            </span>
            <span className="text-[11px] text-emerald-700/80 mt-0.5 block">پایش مستمر در چرخه HRA ➔</span>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-emerald-100 flex items-center justify-center text-emerald-600">
            <CheckCircle2 className="w-6 h-6" />
          </div>
        </div>

      </div>

      {/* ========================================================================= */}
      {/* 3. DEFAULT VIEW: 4 BIG ROUNDED CATEGORY BLOCKS (NO MODULES DISPLAYED BELOW BY DEFAULT) */}
      {/* ========================================================================= */}
      {activeCategoryView === null ? (
        <div className="space-y-5 pt-2">
          
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base sm:text-lg font-black text-slate-900 flex items-center gap-2">
                <FolderKanban className="w-5 h-5 text-indigo-600" />
                <span>پورتال دسترسی به ماژول‌های سامانه</span>
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                برای مشاهده و دسترسی به ماژول‌های هر بخش، روی کادر مربوطه در زیر کلیک کنید.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
              <button
                type="button"
                onClick={() => {
                  setActiveCategoryView('all');
                  setSearchQuery('');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="px-4 py-2 rounded-xl text-xs font-black bg-slate-900 hover:bg-slate-800 text-white transition shadow-sm cursor-pointer whitespace-nowrap flex items-center gap-1.5"
              >
                <span>نمایش همه ماژول‌ها (۱۷ بخش)</span>
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Dedicated Banners above the 4 Category Tiles: Job Exposure Management + Management Reports */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div
              role="button"
              tabIndex={0}
              onClick={() => {
                onNavigateToTab('job-exposure-management');
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onNavigateToTab('job-exposure-management');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              className="w-full bg-[#065269] hover:bg-[#05475b] rounded-[26px] px-6 py-5 sm:px-7 sm:py-6 text-white shadow-lg hover:shadow-xl transition-all duration-200 cursor-pointer flex items-center justify-between gap-4 select-none group hover:scale-[1.006] active:scale-[0.995]"
            >
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white/15 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                  <Factory className="w-7 h-7 text-white stroke-[1.8]" />
                </div>
                <div className="text-right">
                  <h3 className="text-lg sm:text-xl font-black text-white leading-tight tracking-tight">
                    مدیریت مواجهه مشاغل
                  </h3>
                  <p className="text-xs sm:text-sm text-white/85 font-medium mt-1">
                    تعریف مجتمع، واحد و شغل و ثبت مشخصات مواجهه
                  </p>
                </div>
              </div>
              <ArrowLeft className="w-5 h-5 text-white/70 group-hover:text-white group-hover:-translate-x-1 transition-all shrink-0 hidden sm:block" />
            </div>

            {canAccessAnalytics ? (
              <div
                role="button"
                tabIndex={0}
                onClick={() => {
                  onNavigateToTab('analytics');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onNavigateToTab('analytics');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }
                }}
                className="w-full bg-[#134e4a] hover:bg-[#0f3f3c] rounded-[26px] px-6 py-5 sm:px-7 sm:py-6 text-white shadow-lg hover:shadow-xl transition-all duration-200 cursor-pointer flex items-center justify-between gap-4 select-none group hover:scale-[1.006] active:scale-[0.995]"
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white/15 flex items-center justify-center shrink-0 group-hover:scale-105 transition-transform">
                    <BarChart3 className="w-7 h-7 text-white stroke-[1.8]" />
                  </div>
                  <div className="text-right">
                    <h3 className="text-lg sm:text-xl font-black text-white leading-tight tracking-tight">
                      گزارش‌های مدیریتی
                    </h3>
                    <p className="text-xs sm:text-sm text-white/85 font-medium mt-1">
                      داشبورد تحلیلی مجتمع‌ها، ماتریس تجمیعی و اقدامات اصلاحی
                    </p>
                  </div>
                </div>
                <ArrowLeft className="w-5 h-5 text-white/70 group-hover:text-white group-hover:-translate-x-1 transition-all shrink-0 hidden sm:block" />
              </div>
            ) : (
              <div
                aria-disabled="true"
                className="w-full bg-slate-800/70 rounded-[26px] px-6 py-5 sm:px-7 sm:py-6 text-slate-300 border border-slate-700 flex items-center justify-between gap-4 select-none opacity-80"
                title="دسترسی به گزارش‌های مدیریتی محدود به نقش‌های مجاز است"
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
                    <Lock className="w-6 h-6 text-slate-300" />
                  </div>
                  <div className="text-right">
                    <h3 className="text-lg sm:text-xl font-black text-slate-200 leading-tight tracking-tight">
                      گزارش‌های مدیریتی
                    </h3>
                    <p className="text-xs text-slate-400 font-medium mt-1">
                      دسترسی محدود به نقش‌های مجاز مدیریت HSE و بازرسی
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 4 Colored Category Blocks in 2x2 Grid exactly matching the user's diagrams */}
          {/* In RTL: Top-Right = Blue, Top-Left = Orange, Bottom-Right = Green, Bottom-Left = Purple */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 sm:gap-6">
            {categoryTiles.map((tile) => {
              return (
                <div
                  key={tile.id}
                  onClick={() => {
                    setActiveCategoryView(tile.id);
                    setSearchQuery('');
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`
                    min-h-[140px] sm:min-h-[160px] rounded-[32px] p-6 
                    ${tile.bgColor} ${tile.hoverBg} border-2 ${tile.borderColor} 
                    shadow-md hover:shadow-xl transition-all duration-200 cursor-pointer 
                    flex flex-col items-center justify-center text-center select-none group
                    hover:scale-[1.015] active:scale-[0.99]
                  `}
                >
                  {/* Big Category Label exactly formatted as in user's diagram */}
                  <h3 className={`text-base sm:text-xl font-black ${tile.textColor} leading-relaxed whitespace-pre-line tracking-tight`}>
                    {tile.title}
                  </h3>

                  <span className="text-[11px] font-bold text-slate-950/70 mt-2.5 block group-hover:text-slate-950 transition-colors">
                    مشاهده ماژول‌های این بخش ➔
                  </span>
                </div>
              );
            })}
          </div>

        </div>
      ) : (
        /* ========================================================================= */
        /* 4. DEDICATED CATEGORY PAGE / ALL MODULES VIEW (Shown only when clicked)   */
        /* ========================================================================= */
        <div className="space-y-5 pt-2 animate-fadeIn">
          
          {/* Category Title & Search Box */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-black text-slate-900">{currentCategoryTitle}</h2>
              <span className="text-xs text-slate-500 font-bold">
                برای ورود به هر ابزار، روی کارت مورد نظر کلیک کنید:
              </span>
            </div>

            <div className="relative w-full sm:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="جستجوی سریع ماژول در این بخش..."
                className="w-full pl-3 pr-9 py-2 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 placeholder-slate-400 focus:outline-hidden focus:ring-2 focus:ring-indigo-500 shadow-xs"
              />
              {searchQuery && (
                <button 
                  onClick={() => setSearchQuery('')}
                  className="absolute left-2.5 top-2 text-[11px] text-slate-400 hover:text-slate-600 font-bold"
                >
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Module Cards Grid */}
          {filteredModules.length === 0 ? (
            <div className="p-10 text-center bg-white rounded-3xl border border-slate-200 shadow-xs space-y-2">
              <p className="text-xs font-bold text-slate-700">هیچ ماژولی با عبارت «{searchQuery}» در این بخش یافت نشد.</p>
              <button 
                onClick={() => setSearchQuery('')}
                className="text-xs text-indigo-600 font-bold hover:underline"
              >
                نمایش همه ماژول‌های این بخش
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {filteredModules.map((item) => {
                const Icon = item.icon;
                
                const colorMap: Record<string, { bg: string; text: string; border: string; hoverBorder: string; btn: string }> = {
                  orange: { bg: 'bg-orange-50', text: 'text-orange-700', border: 'border-orange-200', hoverBorder: 'hover:border-orange-400', btn: 'text-orange-700 hover:text-orange-900' },
                  sky: { bg: 'bg-sky-50', text: 'text-sky-700', border: 'border-sky-200', hoverBorder: 'hover:border-sky-400', btn: 'text-sky-700 hover:text-sky-900' },
                  purple: { bg: 'bg-purple-50', text: 'text-purple-700', border: 'border-purple-200', hoverBorder: 'hover:border-purple-400', btn: 'text-purple-700 hover:text-purple-900' },
                  green: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', hoverBorder: 'hover:border-emerald-400', btn: 'text-emerald-700 hover:text-emerald-900' },
                  slate: { bg: 'bg-slate-100', text: 'text-slate-700', border: 'border-slate-200', hoverBorder: 'hover:border-slate-400', btn: 'text-slate-700 hover:text-slate-900' }
                };

                const colors = colorMap[item.accentColor] || colorMap.sky;

                return (
                  <div
                    key={item.id}
                    onClick={() => {
                      onNavigateToTab(item.id);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    className={`bg-white rounded-3xl p-5 border ${colors.border} ${colors.hoverBorder} shadow-xs hover:shadow-md transition-all cursor-pointer group flex flex-col justify-between relative overflow-hidden`}
                  >
                    {/* Top: Icon & Metadata */}
                    <div>
                      <div className="flex items-center justify-between gap-3 mb-2.5">
                        <div className={`w-10 h-10 rounded-2xl ${colors.bg} ${colors.text} flex items-center justify-center font-bold transition-transform group-hover:scale-105`}>
                          <Icon className="w-5 h-5" />
                        </div>

                        <span className="text-[11px] text-slate-500 font-medium">
                          {item.categoryLabel}
                        </span>
                      </div>

                      {/* Kicker */}
                      <span className="text-[11px] font-bold text-slate-500 block mb-1">
                        {item.kicker}
                      </span>

                      {/* Title */}
                      <h3 className="text-sm font-black text-slate-900 group-hover:text-indigo-600 transition-colors leading-snug">
                        {item.title}
                      </h3>

                      {/* Description */}
                      <p className="text-xs text-slate-500 leading-relaxed mt-1.5">
                        {item.description}
                      </p>
                    </div>

                    {/* Bottom Action Footer */}
                    <div className="pt-3.5 mt-3.5 border-t border-slate-100 flex items-center justify-between text-xs">
                      <span className="text-[10px] font-mono text-slate-400 font-medium">
                        {item.badge}
                      </span>

                      <div className={`flex items-center gap-1 font-bold ${colors.btn} group-hover:gap-2 transition-all`}>
                        <span>ورود به بخش</span>
                        <ArrowLeft className="w-3.5 h-3.5" />
                      </div>
                    </div>

                  </div>
                );
              })}
            </div>
          )}

        </div>
      )}

    </div>
  );
};
