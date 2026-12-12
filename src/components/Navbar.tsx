import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BarChart3,
  BookOpen,
  Building2,
  ChevronDown,
  FileSpreadsheet,
  GitMerge,
  Home,
  Key,
  LayoutDashboard,
  LogOut,
  Search,
  Settings,
  Shield,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type { ActiveTab, AuthUser, OrganizationInfo } from '../types';
import { toFaDigits } from '../utils/persianAndExport';
import {
  getActiveTabDisplayName,
  getVisibleNavGroups,
  reduceMegaMenuOpen,
  type NavActionPayload,
  type NavGroupId,
} from '../utils/navigationCatalog';

export type { ActiveTab };

interface NavbarProps {
  activeTab: ActiveTab;
  setActiveTab: (tab: ActiveTab) => void;
  savedCount?: number;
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
  unactionedHighRiskCount?: number | null;
  isMegaMenuOpen?: boolean;
  onSetMegaMenuOpen?: (open: boolean) => void;
  onNavigateAction?: (action: NavActionPayload) => void;
}

const GROUP_ICONS: Record<NavGroupId, React.ComponentType<{ className?: string }>> = {
  exposure: FileSpreadsheet,
  'risk-calc': Activity,
  'hra-cycle': GitMerge,
  'corrective-actions': Wrench,
  'reports-monitoring': BarChart3,
  'knowledge-ref': BookOpen,
  'system-admin': Settings,
};

export const Navbar: React.FC<NavbarProps> = ({
  activeTab,
  setActiveTab,
  onOpenSaved,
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
  categoryLabel,
  unactionedHighRiskCount = null,
  isMegaMenuOpen: controlledMegaOpen,
  onSetMegaMenuOpen,
  onNavigateAction,
}) => {
  const [internalMegaOpen, setInternalMegaOpen] = useState(false);
  const [userDropdownOpen, setUserDropdownOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const isMegaOpen =
    controlledMegaOpen !== undefined ? controlledMegaOpen : internalMegaOpen;

  const setMegaOpen = (next: boolean) => {
    if (onSetMegaMenuOpen) {
      onSetMegaMenuOpen(next);
    } else {
      setInternalMegaOpen(next);
    }
  };

  const toggleButtonRef = useRef<HTMLButtonElement | null>(null);
  const megaPanelRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const userMenuRef = useRef<HTMLDivElement | null>(null);

  const visibleGroups = useMemo(
    () => getVisibleNavGroups(currentUser, searchQuery),
    [currentUser, searchQuery]
  );

  const currentSectionLabel = getActiveTabDisplayName(
    activeTab,
    isCategoryView ? categoryLabel : undefined
  );
  const hasHighRiskAlert =
    typeof unactionedHighRiskCount === 'number' && unactionedHighRiskCount > 0;

  // Focus search input when Mega Menu opens
  useEffect(() => {
    if (isMegaOpen) {
      setUserDropdownOpen(false);
      const timer = window.setTimeout(() => {
        searchInputRef.current?.focus();
      }, 20);
      return () => window.clearTimeout(timer);
    }
    setSearchQuery('');
  }, [isMegaOpen]);

  // Close Mega Menu & User Menu on Escape or click-outside
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (isMegaOpen) {
          e.preventDefault();
          setMegaOpen(reduceMegaMenuOpen(isMegaOpen, { type: 'ESCAPE' }));
          toggleButtonRef.current?.focus();
        } else if (userDropdownOpen) {
          setUserDropdownOpen(false);
        }
      }
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        isMegaOpen &&
        megaPanelRef.current &&
        !megaPanelRef.current.contains(target) &&
        toggleButtonRef.current &&
        !toggleButtonRef.current.contains(target)
      ) {
        setMegaOpen(reduceMegaMenuOpen(isMegaOpen, { type: 'CLICK_OUTSIDE' }));
      }
      if (
        userDropdownOpen &&
        userMenuRef.current &&
        !userMenuRef.current.contains(target)
      ) {
        setUserDropdownOpen(false);
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [isMegaOpen, userDropdownOpen]);

  const handlePanelKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!megaPanelRef.current) return;
    if (
      e.key !== 'ArrowDown' &&
      e.key !== 'ArrowUp' &&
      e.key !== 'ArrowLeft' &&
      e.key !== 'ArrowRight'
    ) {
      return;
    }

    const focusables = Array.from(
      megaPanelRef.current.querySelectorAll<HTMLElement>(
        'input, button:not([disabled])'
      )
    );
    if (focusables.length === 0) return;

    const currentIdx = focusables.indexOf(document.activeElement as HTMLElement);
    if (currentIdx === -1) return;

    // Allow Left/Right inside text input without hijacking cursor
    if (
      document.activeElement?.tagName === 'INPUT' &&
      (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
    ) {
      return;
    }

    e.preventDefault();
    const delta = e.key === 'ArrowDown' || e.key === 'ArrowLeft' ? 1 : -1;
    const nextIdx = (currentIdx + delta + focusables.length) % focusables.length;
    focusables[nextIdx]?.focus();
  };

  const handleSelectAction = (action: NavActionPayload) => {
    setMegaOpen(reduceMegaMenuOpen(isMegaOpen, { type: 'SELECT_ITEM' }));
    if (onNavigateAction) {
      onNavigateAction(action);
      return;
    }

    if (action.kind === 'modal') {
      if (action.modal === 'companies') onOpenCompanyManager?.();
      if (action.modal === 'backup') onOpenSaved();
      return;
    }
    setActiveTab(action.tab);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoHome = () => {
    setMegaOpen(reduceMegaMenuOpen(isMegaOpen, { type: 'SELECT_ITEM' }));
    if (onGoToDashboard) {
      onGoToDashboard();
    } else {
      setActiveTab('dashboard');
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  return (
    <header className="w-full bg-slate-900 border-b border-slate-800 text-white sticky top-0 z-40 shadow-sm print:hidden">
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 relative">
        <div className="flex items-center justify-between gap-2 min-h-16 py-1.5">
          {/* Right Side (RTL Start): Logo + "داشبورد اصلی" Mega-Menu Button + Back */}
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={handleGoHome}
              title="بازگشت به صفحه‌ی اصلی"
              className="flex items-center gap-2 cursor-pointer group shrink-0 text-right"
            >
              <div className="w-9 h-9 rounded-xl bg-[#24476B] border border-white/15 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5 text-white" />
              </div>
              <div className="hidden sm:block">
                <div className="flex items-center gap-1.5">
                  <span className="font-black text-sm tracking-tight text-white">
                    PetroHRA
                  </span>
                  <span className="text-[10px] bg-slate-800 text-slate-200 border border-slate-700 font-bold px-1.5 py-0.5 rounded">
                    {activeCompany?.code || 'BIPC'}
                  </span>
                </div>
              </div>
            </button>

            {/* Main Mega-Menu Trigger Button: داشبورد اصلی */}
            <button
              ref={toggleButtonRef}
              type="button"
              aria-expanded={isMegaOpen}
              aria-haspopup="true"
              aria-controls="petrohra-mega-menu"
              onClick={() =>
                setMegaOpen(reduceMegaMenuOpen(isMegaOpen, { type: 'TOGGLE' }))
              }
              className={`flex items-center gap-2 px-3 py-1.5 rounded-xl border text-right transition cursor-pointer min-w-0 max-w-[210px] sm:max-w-[260px] ${
                isMegaOpen
                  ? 'bg-[#24476B] border-slate-500 text-white'
                  : 'bg-slate-800 hover:bg-slate-700/90 border-slate-700 text-white'
              }`}
            >
              <div className="relative shrink-0">
                <LayoutDashboard className="w-4 h-4 text-slate-200" />
                {hasHighRiskAlert && (
                  <span
                    aria-label="دارای ریسک سطح ۴ و ۵ بدون اقدام"
                    className="absolute -top-1 -right-1 w-2 h-2 rounded-full bg-[#D1495B] ring-2 ring-slate-900"
                  />
                )}
              </div>
              <div className="flex flex-col min-w-0">
                <div className="flex items-center gap-1 text-xs font-black leading-tight whitespace-nowrap">
                  <span>داشبورد اصلی</span>
                  <ChevronDown
                    className={`w-3.5 h-3.5 text-slate-300 transition-transform ${
                      isMegaOpen ? 'rotate-180' : ''
                    }`}
                  />
                </div>
                <span className="text-[10px] text-slate-300 font-medium truncate">
                  {currentSectionLabel}
                </span>
              </div>
            </button>

            {canGoBack && onGoBack && activeTab !== 'dashboard' && (
              <button
                type="button"
                onClick={onGoBack}
                title={
                  previousPageLabel
                    ? `بازگشت به: ${previousPageLabel}`
                    : 'بازگشت به صفحه‌ی قبلی'
                }
                className="hidden md:flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-800/80 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition cursor-pointer shrink-0"
              >
                <ArrowRight className="w-3.5 h-3.5 text-slate-300" />
                <span>قبلی</span>
              </button>
            )}
          </div>

          {/* Left Side (RTL End): Active Company & User Account */}
          <div className="flex items-center gap-2 shrink-0">
            {onOpenCompanyManager && (
              <button
                type="button"
                onClick={onOpenCompanyManager}
                className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-xs font-bold text-slate-200 transition min-w-0 max-w-[140px] sm:max-w-[215px] cursor-pointer"
                title="تغییر یا مدیریت شرکت فعال"
              >
                <Building2 className="w-4 h-4 text-[#E9A23B] shrink-0" />
                <div className="flex flex-col text-right min-w-0">
                  <span className="text-[9px] text-slate-400 font-normal leading-tight hidden sm:block">
                    شرکت فعال
                  </span>
                  <span className="text-[11px] font-bold text-white truncate">
                    {activeCompany?.name || 'پالایشگاه بندر امام خمینی (BIPC)'}
                  </span>
                </div>
              </button>
            )}

            {currentUser && (
              <div ref={userMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setUserDropdownOpen((v) => !v)}
                  aria-expanded={userDropdownOpen}
                  className="flex items-center gap-2 px-2.5 py-1.5 rounded-xl bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-right transition cursor-pointer"
                >
                  <div
                    className={`w-7 h-7 rounded-lg flex items-center justify-center font-bold text-xs ${
                      currentUser.isAdmin
                        ? 'bg-[#E9A23B] text-slate-950'
                        : 'bg-[#24476B] text-white'
                    }`}
                  >
                    {currentUser.username.slice(0, 2).toUpperCase()}
                  </div>
                  <div className="hidden lg:block text-right">
                    <span className="block text-xs font-bold text-slate-100 leading-tight">
                      {currentUser.roleTitle}
                    </span>
                    <span className="block text-[10px] text-slate-400 font-mono">
                      {currentUser.username}
                    </span>
                  </div>
                </button>

                {userDropdownOpen && (
                  <div className="absolute left-0 mt-2 w-60 rounded-2xl bg-white text-slate-900 border border-[#E3E8EE] shadow-xl p-3 z-50 space-y-2 text-xs">
                    <div className="p-2.5 rounded-xl bg-[#F4F6F9] border border-[#E3E8EE]">
                      <span className="font-black text-slate-900 block">
                        {currentUser.fullName}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500 block mt-0.5">
                        {currentUser.username}
                      </span>
                      <div className="mt-1 flex items-center gap-1">
                        <Shield className="w-3 h-3 text-[#24476B]" />
                        <span className="text-[10px] font-bold text-[#24476B]">
                          {currentUser.roleTitle}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      {onOpenUserGuide && (
                        <button
                          type="button"
                          onClick={() => {
                            setUserDropdownOpen(false);
                            onOpenUserGuide();
                          }}
                          className="w-full flex items-center gap-2 p-2 rounded-xl hover:bg-slate-100 text-slate-700 font-bold text-right cursor-pointer"
                        >
                          <BookOpen className="w-3.5 h-3.5 text-[#24476B]" />
                          <span>راهنمای کاربری سامانه</span>
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('user-management');
                          setUserDropdownOpen(false);
                        }}
                        className="w-full flex items-center gap-2 p-2 rounded-xl hover:bg-slate-100 text-slate-700 font-bold text-right cursor-pointer"
                      >
                        <Key className="w-3.5 h-3.5 text-slate-500" />
                        <span>حساب و تغییر رمز عبور</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUserDropdownOpen(false);
                          onLogout();
                        }}
                        className="w-full flex items-center gap-2 p-2 rounded-xl hover:bg-rose-50 text-[#D1495B] font-bold text-right cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>خروج از سامانه</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Mega-Menu Panel (Desktop right-aligned dropdown / Mobile full-width right drawer) */}
        {isMegaOpen && (
          <div
            id="petrohra-mega-menu"
            ref={megaPanelRef}
            onKeyDown={handlePanelKeyDown}
            role="dialog"
            aria-label="فهرست ماژول‌های سامانه"
            className="fixed inset-x-0 top-16 bottom-0 sm:bottom-auto sm:inset-x-auto sm:right-3 sm:left-3 lg:right-8 lg:left-8 sm:top-[calc(4rem+0.25rem)] bg-white text-slate-900 border border-[#E3E8EE] sm:rounded-2xl shadow-2xl z-50 flex flex-col max-h-[calc(100vh-4rem)] sm:max-h-[calc(100vh-5.5rem)] overflow-hidden"
          >
            {/* Mega-Menu Top Bar: Search + Home Link + Close */}
            <div className="p-3 sm:p-4 border-b border-[#E3E8EE] bg-[#F4F6F9] flex flex-wrap items-center gap-2 shrink-0">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-4 h-4 text-slate-400 absolute right-3 top-2.5 pointer-events-none" />
                <input
                  ref={searchInputRef}
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="جستجوی بخش، کاربرگ، گزارش یا ابزار..."
                  className="w-full bg-white border border-[#E3E8EE] focus:border-[#24476B] rounded-xl pr-9 pl-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:outline-none"
                />
                {searchQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchQuery('')}
                    aria-label="پاک کردن جستجو"
                    className="absolute left-2.5 top-2 text-slate-400 hover:text-slate-700 cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              <button
                type="button"
                onClick={handleGoHome}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border text-xs font-bold transition cursor-pointer shrink-0 ${
                  activeTab === 'dashboard' && !isCategoryView
                    ? 'bg-[#24476B] border-[#24476B] text-white'
                    : 'bg-white border-[#E3E8EE] hover:border-[#24476B] text-slate-800'
                }`}
              >
                <Home className="w-3.5 h-3.5" />
                <span>صفحه‌ی اصلی</span>
              </button>

              <button
                type="button"
                onClick={() =>
                  setMegaOpen(reduceMegaMenuOpen(isMegaOpen, { type: 'CLOSE' }))
                }
                aria-label="بستن منو"
                className="p-2 rounded-xl border border-[#E3E8EE] bg-white hover:bg-slate-100 text-slate-600 cursor-pointer sm:hidden"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Mega-Menu Groups Grid */}
            <div className="p-4 sm:p-5 overflow-y-auto flex-1">
              {visibleGroups.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  بخشی مطابق جستجوی شما پیدا نشد.
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
                  {visibleGroups.map((group) => {
                    const GroupIcon = GROUP_ICONS[group.id] || LayoutDashboard;
                    const showCaBadge =
                      group.id === 'corrective-actions' && hasHighRiskAlert;

                    return (
                      <section
                        key={group.id}
                        className="space-y-2 pb-3 sm:pb-0 border-b sm:border-b-0 border-[#E3E8EE] last:border-b-0"
                      >
                        <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-[#E3E8EE]">
                          <div className="flex items-center gap-2 min-w-0">
                            <GroupIcon className="w-4 h-4 text-[#24476B] shrink-0" />
                            <h3 className="text-xs font-black text-slate-900 truncate">
                              {group.title}
                            </h3>
                          </div>
                          {showCaBadge && (
                            <span
                              title="تعداد ریسک‌های سطح ۴ و ۵ بدون اقدام اصلاحی"
                              className="px-1.5 py-0.5 rounded-md bg-[#D1495B]/10 text-[#D1495B] text-[10px] font-black tabular-nums shrink-0"
                            >
                              {toFaDigits(unactionedHighRiskCount!)} بدون اقدام
                            </span>
                          )}
                        </div>

                        <ul className="space-y-1">
                          {group.items.map((item) => {
                            const isCurrentModule =
                              activeTab === item.moduleKey &&
                              (item.action.kind !== 'reports' &&
                                item.action.kind !== 'corrective-actions' &&
                                item.action.kind !== 'user-management');
                            const isGroupCurrent =
                              activeTab === item.moduleKey && !isCurrentModule;

                            return (
                              <li key={item.id}>
                                <button
                                  type="button"
                                  onClick={() => handleSelectAction(item.action)}
                                  className={`w-full text-right px-2.5 py-1.5 rounded-lg text-xs transition cursor-pointer flex flex-col gap-0.5 border-r-2 ${
                                    isCurrentModule
                                      ? 'border-r-[#24476B] bg-[#F4F6F9] font-black text-[#24476B]'
                                      : isGroupCurrent
                                        ? 'border-r-[#24476B]/50 hover:bg-[#F4F6F9] font-bold text-slate-800'
                                        : 'border-r-transparent hover:bg-[#F4F6F9] font-medium text-slate-700 hover:text-slate-900'
                                  }`}
                                >
                                  <span>{item.label}</span>
                                  {item.subTags && item.subTags.length > 0 && (
                                    <span className="text-[10px] text-slate-400 font-normal">
                                      {item.subTags.join(' · ')}
                                    </span>
                                  )}
                                </button>
                              </li>
                            );
                          })}
                        </ul>
                      </section>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </header>
  );
};
