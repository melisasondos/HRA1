import React, { useState } from 'react';
import { 
  ShieldCheck, 
  LayoutDashboard, 
  BookOpen, 
  Activity, 
  FlaskConical, 
  Volume2, 
  BrainCircuit, 
  Stethoscope, 
  Sparkles, 
  BarChart3, 
  Users, 
  FileText, 
  CheckCircle2,
  Sliders,
  Menu,
  X,
  Wrench,
  LogOut,
  User,
  Shield,
  Key,
  GitMerge,
  Building2,
  ChevronDown,
  Database,
  ArrowRight,
  Layers,
  LayoutGrid,
  Factory
} from 'lucide-react';
import { ActiveTab, AuthUser, OrganizationInfo } from '../types';

export type { ActiveTab };

interface NavbarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  savedCount: number;
  onOpenSaved: () => void;
  onOpenDeploymentGuide?: () => void;
  currentUser: AuthUser | null;
  onLogout: () => void;
  activeCompany?: OrganizationInfo | null;
  onOpenCompanyManager?: () => void;
  onOpenUserGuide?: () => void;
  canGoBack?: boolean;
  onGoBack?: () => void;
  previousPageLabel?: string;
  onGoToDashboard?: () => void;
  isCategoryView?: boolean;
  categoryLabel?: string;
}

const TAB_TITLES: Record<ActiveTab, string> = {
  'dashboard': 'داشبورد اصلی',
  'hra-flowchart': 'چرخه فلوچارت و ساختار سازمانی HRA',
  'corrective-actions': 'اقدامات اصلاحی (کتاب مرجع)',
  'petrochem-cohra': 'کاربرگ رسمی پنج‌گانه COHRA',
  'ergonomics': 'ارزیابی ارگونومی (NIOSH / REBA)',
  'chemical': 'ارزیابی ریسک شیمیایی (MOM)',
  'physical': 'عوامل فیزیکی (صدا، گرما، ارتعاش)',
  'biological': 'ارزیابی عوامل بیولوژیک',
  'psychosocial': 'استرس شغلی و بار کاری ذهنی',
  'comprehensive': 'ارزیابی جامع و متدهای تلفیقی',
  'occupational-health': 'طب کار و پایش سلامت شاغلین',
  'ai-modules': 'هوش مصنوعی تحلیلی Petro-HRA',
  'encyclopedia': 'دانشنامه ۱۶ فصل کتاب',
  'analytics': 'گزارش‌های مدیریتی',
  'user-management': 'مدیریت کاربران (RBAC)',
  'rag-assistant': 'دستیار RAG کتاب (۱۶ فصل)',
  'harmful-agents': 'بانک عوامل زیان‌آور ۵ دسته کلی',
  'jha-analysis': 'فرم ارزیابی ریسک به روش JHA',
  'job-exposure-management': 'مدیریت مواجهه مشاغل'
};

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  savedCount,
  onOpenSaved,
  onOpenDeploymentGuide,
  currentUser,
  onLogout,
  activeCompany,
  onOpenCompanyManager,
  onOpenUserGuide,
  canGoBack = false,
  onGoBack,
  previousPageLabel,
  onGoToDashboard,
  isCategoryView = false,
  categoryLabel
}) => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [modulesDropdownOpen, setModulesDropdownOpen] = useState(false);

  const allNavItems = [
    { id: 'dashboard', label: 'داشبورد اصلی', icon: LayoutDashboard },
    { id: 'job-exposure-management', label: 'مدیریت مواجهه مشاغل', icon: Factory, category: 'چرخه اصلی' },
    { id: 'hra-flowchart', label: 'چرخه فلوچارت و ساختار سازمانی', icon: GitMerge, category: 'چرخه اصلی' },
    { id: 'harmful-agents', label: 'ثبت و ویرایش عوامل ۵ دسته کلی', icon: Database, category: 'چرخه اصلی' },
    { id: 'jha-analysis', label: 'فرم شناسایی خطرات و ریسک (JHA)', icon: FileText, category: 'چرخه اصلی' },
    { id: 'corrective-actions', label: 'اقدامات اصلاحی (کتاب مرجع)', icon: Wrench, category: 'چرخه اصلی' },
    { id: 'petrochem-cohra', label: 'کاربرگ جامع COHRA', icon: FileText, category: 'چرخه اصلی' },
    { id: 'occupational-health', label: 'طب کار و پایش شاغلین', icon: Stethoscope, category: 'چرخه اصلی' },
    { id: 'chemical', label: 'ریسک مواد شیمیایی', icon: FlaskConical, category: 'محاسبه‌گرها' },
    { id: 'physical', label: 'عوامل فیزیکی (صدا/گرما)', icon: Volume2, category: 'محاسبه‌گرها' },
    { id: 'ergonomics', label: 'محاسبه‌گرهای ارگونومی', icon: Activity, category: 'محاسبه‌گرها' },
    { id: 'psychosocial', label: 'استرس و بار ذهنی', icon: BrainCircuit, category: 'محاسبه‌گرها' },
    { id: 'biological', label: 'عوامل بیولوژیک', icon: ShieldCheck, category: 'محاسبه‌گرها' },
    { id: 'comprehensive', label: 'ارزیابی جامع و تلفیقی', icon: Layers, category: 'محاسبه‌گرها' },
    { id: 'rag-assistant', label: 'دستیار RAG کتاب (۱۶ فصل)', icon: Sparkles, category: 'هوش مصنوعی و کتاب' },
    { id: 'ai-modules', label: 'هوش مصنوعی Petro-HRA', icon: Sparkles, category: 'هوش مصنوعی و کتاب' },
    { id: 'encyclopedia', label: 'دانشنامه ۱۶ فصل کتاب', icon: BookOpen, category: 'هوش مصنوعی و کتاب' },
    { id: 'analytics', label: 'گزارش‌های مدیریتی', icon: BarChart3, category: 'مدیریت و گزارش' },
    { id: 'user-management', label: 'مدیریت کاربران (RBAC)', icon: Users, category: 'مدیریت و گزارش' },
  ];

  // Filter allowed tabs by RBAC
  const visibleNavItems = allNavItems.filter(item => {
    if (!currentUser) return true;
    if (currentUser.isAdmin) return true;
    return currentUser.allowedTabs.includes(item.id);
  });

  const isDashboard = activeTab === 'dashboard' && !isCategoryView;

  return (
    <header className="w-full bg-slate-900 border-b border-slate-800 text-white sticky top-0 z-40 shadow-md print:hidden">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="flex items-center justify-between gap-2 min-h-16 py-1.5">
          
          {/* Right Group: Brand & Active Company */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            
            {/* Logo */}
            <div 
              className="flex items-center gap-2 cursor-pointer group shrink-0" 
              onClick={() => {
                if (onGoToDashboard) {
                  onGoToDashboard();
                } else {
                  setActiveTab('dashboard');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
              }}
              title="بازگشت به داشبورد اصلی"
            >
              <div className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-gradient-to-tr from-amber-500 via-rose-500 to-indigo-600 flex items-center justify-center shadow-lg shadow-amber-500/20 group-hover:scale-105 transition-transform shrink-0">
                <ShieldCheck className="w-5 h-5 sm:w-6 sm:h-6 text-white" />
              </div>
              <div className="hidden md:block">
                <div className="flex items-center gap-2">
                  <span className="font-black text-sm tracking-tight text-white">PetroHRA</span>
                  <span className="text-[10px] bg-amber-500/20 text-amber-300 border border-amber-500/30 font-bold px-1.5 py-0.2 rounded">
                    {activeCompany?.code || 'BIPC'}
                  </span>
                </div>
                <p className="hidden lg:block text-[10px] text-slate-400 font-medium">
                  سامانه ارزیابی ریسک بهداشت حرفه‌ای
                </p>
              </div>
            </div>

            {/* Active Company Switcher Button */}
            {onOpenCompanyManager && (
              <button
                type="button"
                onClick={onOpenCompanyManager}
                className="flex items-center gap-1.5 sm:gap-2 px-2 sm:px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-xs font-bold text-slate-200 transition shadow-xs group min-w-0 max-w-[155px] sm:max-w-[205px]"
                title="تغییر یا مدیریت شرکت‌های صنعتی"
              >
                <Building2 className="w-4 h-4 text-amber-400 shrink-0 group-hover:scale-110 transition-transform" />
                <div className="flex flex-col text-right min-w-0">
                  <span className="text-[9px] text-slate-400 font-normal leading-tight">شرکت فعال:</span>
                  <span className="text-[11px] font-black text-white truncate">
                    {activeCompany?.name || 'پتروشیمی بندر امام (BIPC)'}
                  </span>
                </div>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              </button>
            )}
          </div>

          {/* Center Group: Clean State-Aware Navigation */}
          <div className="hidden sm:flex items-center justify-center gap-2 min-w-0 flex-1">
            {!isDashboard ? (
              // When on a subpage, provide both "Back to Previous Page" and "Back to Main Dashboard"
              <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
                {onGoBack && (
                  <button
                    type="button"
                    onClick={onGoBack}
                    disabled={!canGoBack}
                    title={previousPageLabel ? `بازگشت به: ${previousPageLabel}` : 'بازگشت به صفحه قبلی'}
                    className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl font-black text-xs transition-all whitespace-nowrap shrink-0 border ${
                      canGoBack
                        ? 'bg-slate-800 hover:bg-slate-700 text-slate-100 border-slate-600 cursor-pointer shadow-xs group'
                        : 'bg-slate-800/40 text-slate-500 border-slate-800 cursor-not-allowed'
                    }`}
                  >
                    <ArrowRight className={`w-3.5 h-3.5 ${canGoBack ? 'text-sky-400 group-hover:-translate-x-0.5 transition-transform' : 'text-slate-600'}`} />
                    <span>صفحه قبلی</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    if (onGoToDashboard) {
                      onGoToDashboard();
                    } else {
                      setActiveTab('dashboard');
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }
                  }}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 font-black text-xs shadow-md shadow-amber-500/20 transition-all cursor-pointer group whitespace-nowrap shrink-0"
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  <span>داشبورد اصلی</span>
                </button>
                <span className="text-slate-600 hidden lg:inline shrink-0">|</span>
                <span className="hidden lg:inline text-xs text-slate-300 font-bold truncate max-w-[160px] xl:max-w-[220px]">
                  {isCategoryView && categoryLabel ? categoryLabel : TAB_TITLES[activeTab]}
                </span>
              </div>
            ) : (
              // When on Dashboard, show clean indicator (+ quick back button if there is history)
              <div className="hidden md:flex items-center gap-2.5 text-xs text-slate-300 font-medium min-w-0">
                {canGoBack && onGoBack && (
                  <button
                    type="button"
                    onClick={onGoBack}
                    title={previousPageLabel ? `بازگشت به: ${previousPageLabel}` : 'بازگشت به صفحه قبلی'}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-bold transition cursor-pointer whitespace-nowrap shrink-0"
                  >
                    <ArrowRight className="w-3.5 h-3.5 text-sky-400" />
                    <span>صفحه قبلی</span>
                  </button>
                )}
                <div className="flex items-center gap-2 min-w-0">
                  <LayoutDashboard className="w-4 h-4 text-amber-400 shrink-0" />
                  <span className="truncate">داشبورد مدیریت و پورتال دسترسی</span>
                </div>
              </div>
            )}
          </div>

          {/* Left Group: Quick Actions, Quick Switcher & User Profile */}
          <div className="flex items-center gap-2 shrink-0">

            {/* Quick Switcher Dropdown (Mega menu button) */}
            <div className="relative">
              <button
                onClick={() => setModulesDropdownOpen(!modulesDropdownOpen)}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold border border-slate-700 text-slate-200 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                title="فهرست و دسترسی سریع به ماژول‌ها"
              >
                <LayoutGrid className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                <span className="hidden sm:inline">فهرست بخش‌ها</span>
                <ChevronDown className="w-3 h-3 text-slate-400 shrink-0" />
              </button>

              {/* Quick Switcher Dropdown Menu */}
              {modulesDropdownOpen && (
                <div 
                  className="absolute left-0 mt-2 w-72 rounded-2xl bg-white text-slate-900 border border-slate-200 shadow-2xl p-3 z-50 animate-fadeIn text-xs max-h-[80vh] overflow-y-auto space-y-1"
                  onClick={() => setModulesDropdownOpen(false)}
                >
                  <div className="px-2 py-1.5 text-[11px] font-black text-slate-400 border-b border-slate-100 mb-1 flex items-center justify-between">
                    <span>دسترسی سریع به بخش‌ها</span>
                    <span className="text-[10px] text-slate-400">({visibleNavItems.length} ماژول)</span>
                  </div>

                  {visibleNavItems.map((item) => {
                    const Icon = item.icon;
                    const isActive = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        onClick={() => {
                          setActiveTab(item.id as ActiveTab);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className={`w-full flex items-center justify-between p-2 rounded-xl text-right transition cursor-pointer ${
                          isActive 
                            ? 'bg-amber-100 text-amber-950 font-black' 
                            : 'hover:bg-slate-100 text-slate-700 font-bold'
                        }`}
                      >
                        <div className="flex items-center gap-2">
                          <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-amber-700' : 'text-slate-500'}`} />
                          <span className="text-xs">{item.label}</span>
                        </div>
                        {isActive && <span className="text-[10px] text-amber-700 font-mono">فعال</span>}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* User Profile & Role Indicator */}
            {currentUser && (
              <div className="relative">
                <button
                  onClick={() => setUserDropdownOpen(!userDropdownOpen)}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 text-right transition-all cursor-pointer"
                >
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${
                    currentUser.isAdmin ? 'bg-amber-500 text-slate-950' : 'bg-indigo-600 text-white'
                  }`}>
                    {currentUser.username.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="hidden xl:block text-right">
                    <span className="block text-xs font-bold text-slate-200">{currentUser.fullName}</span>
                    <span className="block text-[10px] text-amber-400 font-medium">{currentUser.roleTitle}</span>
                  </div>
                </button>

                {/* Dropdown Menu */}
                {userDropdownOpen && (
                  <div className="absolute left-0 mt-2 w-64 rounded-2xl bg-white text-slate-900 border border-slate-200 shadow-2xl p-3 z-50 space-y-2 animate-fadeIn text-xs">
                    <div className="p-2 rounded-xl bg-slate-50 border border-slate-100">
                      <span className="font-black text-slate-900 block">{currentUser.fullName}</span>
                      <span className="text-[11px] font-mono text-slate-500 block">یوزرنیم: {currentUser.username}</span>
                      <div className="mt-1 flex items-center gap-1">
                        <Shield className="w-3 h-3 text-indigo-600" />
                        <span className="text-[10px] font-bold text-indigo-800">{currentUser.roleTitle}</span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      {onOpenUserGuide && (
                        <button
                          onClick={() => {
                            setUserDropdownOpen(false);
                            onOpenUserGuide();
                          }}
                          className="w-full flex items-center gap-2 p-2 rounded-xl hover:bg-indigo-50 text-indigo-700 font-bold text-right cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-indigo-600" />
                          <span>راهنمای جامع کاربری سامانه</span>
                        </button>
                      )}

                      <button
                        onClick={() => {
                          setActiveTab('user-management');
                          setUserDropdownOpen(false);
                        }}
                        className="w-full flex items-center gap-2 p-2 rounded-xl hover:bg-slate-100 text-slate-700 font-bold text-right cursor-pointer"
                      >
                        <Key className="w-3.5 h-3.5 text-slate-500" />
                        <span>مدیریت دسترسی و تغییر رمز</span>
                      </button>

                      <button
                        onClick={() => {
                          setUserDropdownOpen(false);
                          onLogout();
                        }}
                        className="w-full flex items-center gap-2 p-2 rounded-xl hover:bg-rose-50 text-rose-600 font-bold text-right cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5 text-rose-500" />
                        <span>خروج از حساب کاربری</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Mobile Hamburger Button */}
            <button
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              className="md:hidden p-2 rounded-lg bg-slate-800 text-slate-300 hover:text-white"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-800 bg-slate-900 px-4 py-3 space-y-1 max-h-[70vh] overflow-y-auto">
          <div className="flex items-center gap-2 mb-2">
            {canGoBack && onGoBack && (
              <button
                type="button"
                onClick={() => {
                  onGoBack();
                  setMobileMenuOpen(false);
                }}
                className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-sky-300 bg-slate-800 border border-slate-700"
              >
                <ArrowRight className="w-4 h-4" />
                <span>بازگشت به صفحه قبلی</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                if (onGoToDashboard) {
                  onGoToDashboard();
                } else {
                  setActiveTab('dashboard');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }
                setMobileMenuOpen(false);
              }}
              className="flex-1 flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold text-amber-400 bg-amber-500/10"
            >
              <LayoutDashboard className="w-4 h-4" />
              <span>داشبورد اصلی</span>
            </button>
          </div>

          <div className="text-[10px] text-slate-500 font-bold px-3 py-1">ماژول‌های ارزیابی ریسک:</div>
          {visibleNavItems.filter(i => i.id !== 'dashboard').map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => {
                  setActiveTab(item.id as ActiveTab);
                  setMobileMenuOpen(false);
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-semibold text-right transition-all ${
                  isActive
                    ? 'bg-amber-500 text-slate-950 font-black'
                    : 'text-slate-300 hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4" />
                <span>{item.label}</span>
              </button>
            );
          })}

          <div className="pt-2 border-t border-slate-800">
            <button
              onClick={onLogout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-xl text-xs font-bold text-rose-400 hover:bg-rose-500/10"
            >
              <LogOut className="w-4 h-4" />
              <span>خروج از حساب</span>
            </button>
          </div>
        </div>
      )}
    </header>
  );
};
