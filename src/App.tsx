/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from 'react';
import { Navbar } from './components/Navbar';
import { CommandCenterDashboard, ModuleCategory } from './components/CommandCenterDashboard';
import { CorrectiveActionsHub } from './components/CorrectiveActionsHub';
import { HraWorkflowHub } from './components/HraWorkflowHub';
import { EncyclopediaView } from './components/EncyclopediaView';
import { ErgonomicsHub } from './components/ErgonomicsHub';
import { ChemicalRiskHub } from './components/ChemicalRiskHub';
import { PhysicalRiskHub } from './components/PhysicalRiskHub';
import { PsychosocialHub } from './components/PsychosocialHub';
import { BiologicalRiskHub } from './components/BiologicalRiskHub';
import { ComprehensiveHub } from './components/ComprehensiveHub';
import { PetrochemCohraWorksheet } from './components/PetrochemCohraWorksheet';
import { OccupationalHealthHub } from './components/OccupationalHealthHub';
import { AIModulesHub } from './components/AIModulesHub';
import { AnalyticsDashboardView } from './components/AnalyticsDashboardView';
import { UserManagementHub } from './components/UserManagementHub';
import { BookRagAssistantView } from './components/BookRagAssistantView';
import { HarmfulAgentsRegistryView } from './components/HarmfulAgentsRegistryView';
import { JhaAnalysisHub } from './components/JhaAnalysisHub';
import { JobExposureManagementHub } from './components/JobExposureManagementHub';
import { SavedRecordsModal } from './components/SavedRecordsModal';
import { DeploymentRoadmapModal } from './components/DeploymentRoadmapModal';
import { UserGuideModal } from './components/UserGuideModal';
import { CompanyManagerModal } from './components/CompanyManagerModal';
import { LoginModal } from './components/LoginModal';
import {
  AssessmentRecord,
  WorkerRecord,
  AuthUser,
  ActiveTab,
  OrganizationInfo,
  HomeSummaryDto,
  CorrectiveActionsDeepLink,
  ReportsDeepLink,
  UserManagementDeepLink,
} from './types';
import { fetchWorkers, fetchAssessments, createAssessment, deleteAssessment } from './services/storageService';
import { fetchOrganizations, setDefaultOrganizationApi } from './services/workflowService';
import { fetchHomeSummary } from './services/homeSummaryService';
import {
  resolveHomeCardDestination,
  type HomeCardTargetKey,
  type NavActionPayload,
} from './utils/navigationCatalog';
import {
  fetchCurrentUserApi,
  getStoredSession,
  logoutUser,
  subscribeUnauthorized,
} from './services/authService';
import { isTabAllowedByMatrix } from './auth/rbacCatalog';
import { AlertTriangle, Lock } from 'lucide-react';

const TAB_TITLES: Record<string, string> = {
  'dashboard': 'داشبورد فرماندهی',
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
  'harmful-agents': 'بانک و فرم عوامل زیان‌آور ۵ دسته کلی',
  'jha-analysis': 'فرم شناسایی خطرات و ارزیابی ریسک JHA',
  'job-exposure-management': 'مدیریت مواجهه مشاغل'
};

interface NavSnapshot {
  tab: ActiveTab;
  dashboardCategory: ModuleCategory | null;
  subMethod?: string;
}

const CATEGORY_LABELS: Record<ModuleCategory, string> = {
  all: 'داشبورد (همه ماژول‌ها)',
  core_hra: 'داشبورد (چرخه اصلی HRA)',
  calculators: 'داشبورد (محاسبه‌گرها)',
  ai_knowledge: 'داشبورد (هوش مصنوعی و کتاب)',
  management: 'داشبورد (مدیریت و گزارش‌ها)',
};

export default function App() {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(() => {
    return getStoredSession();
  });

  const [activeTab, setActiveTab] = useState<ActiveTab>('dashboard');
  const [dashboardCategory, setDashboardCategory] = useState<ModuleCategory | null>(null);
  const [initialSubMethod, setInitialSubMethod] = useState<string | undefined>(undefined);
  const [navHistory, setNavHistory] = useState<NavSnapshot[]>([]);
  const [records, setRecords] = useState<AssessmentRecord[]>([]);
  const [workers, setWorkers] = useState<WorkerRecord[]>([]);
  const [preselectedWorkerForCohra, setPreselectedWorkerForCohra] = useState<WorkerRecord | null>(null);
  const [isSavedModalOpen, setIsSavedModalOpen] = useState(false);
  const [isDeploymentModalOpen, setIsDeploymentModalOpen] = useState(false);
  const [isUserGuideOpen, setIsUserGuideOpen] = useState(false);
  const [isCompanyModalOpen, setIsCompanyModalOpen] = useState(false);
  const [companies, setCompanies] = useState<OrganizationInfo[]>([]);
  const [activeCompany, setActiveCompany] = useState<OrganizationInfo | null>(null);
  const [aiPrefill, setAiPrefill] = useState<any>(null);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [isMegaMenuOpen, setIsMegaMenuOpen] = useState(false);
  const [homeSummary, setHomeSummary] = useState<HomeSummaryDto | null>(null);
  const [isLoadingHomeSummary, setIsLoadingHomeSummary] = useState(false);
  const [homeSummaryError, setHomeSummaryError] = useState<string | null>(null);
  const [correctiveDeepLink, setCorrectiveDeepLink] = useState<CorrectiveActionsDeepLink | null>(null);
  const [reportsDeepLink, setReportsDeepLink] = useState<ReportsDeepLink | null>(null);
  const [userMgmtDeepLink, setUserMgmtDeepLink] = useState<UserManagementDeepLink | null>(null);

  const [homeComplexFilterId, setHomeComplexFilterId] = useState<string | null>(null);
  const [accessBanner, setAccessBanner] = useState<string | null>(null);
  const [idleWarningVisible, setIdleWarningVisible] = useState(false);
  const [idleSecondsLeft, setIdleSecondsLeft] = useState(120);

  const loadHomeSummary = async (options?: { refresh?: boolean; complexId?: string | null }) => {
    const targetComplex =
      options && 'complexId' in options ? options.complexId : homeComplexFilterId;
    setIsLoadingHomeSummary(true);
    setHomeSummaryError(null);
    try {
      const data = await fetchHomeSummary({
        refresh: options?.refresh,
        complexId: targetComplex || null,
      });
      setHomeSummary(data);
    } catch (e: unknown) {
      setHomeSummaryError(
        e instanceof Error ? e.message : 'خطا در دریافت داده‌های صفحه اول'
      );
    } finally {
      setIsLoadingHomeSummary(false);
    }
  };

  const handleChangeHomeComplexFilter = (complexId: string | null) => {
    const normalized = complexId || null;
    setHomeComplexFilterId(normalized);
    loadHomeSummary({ complexId: normalized });
  };

  // Load companies from PostgreSQL local storage
  const loadCompanies = async () => {
    try {
      const orgs = await fetchOrganizations();
      setCompanies(orgs);
      const def = orgs.find(o => o.isDefault) || orgs[0];
      if (def) setActiveCompany(def);
    } catch (e) {
      console.warn('Failed to load companies:', e);
    }
  };

  // Validate & hydrate authoritative session from server on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const fresh = await fetchCurrentUserApi();
      if (cancelled) return;
      if (fresh) {
        setCurrentUser(fresh);
      } else {
        setCurrentUser(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load persistent local records & workers when authenticated
  useEffect(() => {
    if (!currentUser || currentUser.mustChangePassword) return;
    async function initData() {
      const [loadedWorkers, loadedAssessments] = await Promise.all([
        fetchWorkers(),
        fetchAssessments(),
      ]);
      setWorkers(loadedWorkers);
      setRecords(loadedAssessments);
    }
    initData();
  }, [currentUser?.id, currentUser?.mustChangePassword]);

  // Return to login screen automatically on any 401 response
  useEffect(() => {
    return subscribeUnauthorized(() => {
      setCurrentUser(null);
      setNavHistory([]);
      setDashboardCategory(null);
      setActiveTab('dashboard');
      setInitialSubMethod(undefined);
      setCompanies([]);
      setActiveCompany(null);
      setIdleWarningVisible(false);
      setSessionNotice('نشست کاری شما منقضی شده یا نیاز به احراز هویت مجدد دارد. لطفاً دوباره وارد شوید.');
    });
  }, []);

  // Inactivity warning modal before server-side idle timeout expires
  useEffect(() => {
    if (!currentUser || currentUser.mustChangePassword) {
      setIdleWarningVisible(false);
      return;
    }
    const timeoutMin = Math.max(5, Math.min(480, Number(currentUser.idleTimeoutMinutes ?? 30)));
    const timeoutMs = timeoutMin * 60 * 1000;
    const warningMs = Math.max(1000, timeoutMs - 2 * 60 * 1000);
    let lastActivityAt = Date.now();

    const markActive = () => {
      lastActivityAt = Date.now();
      setIdleWarningVisible(false);
    };

    const events = ['mousemove', 'keydown', 'click', 'scroll', 'touchstart'];
    for (const ev of events) {
      window.addEventListener(ev, markActive, { passive: true });
    }

    const interval = window.setInterval(() => {
      const elapsed = Date.now() - lastActivityAt;
      if (elapsed >= warningMs && elapsed < timeoutMs) {
        setIdleWarningVisible(true);
        setIdleSecondsLeft(Math.max(1, Math.ceil((timeoutMs - elapsed) / 1000)));
      } else if (elapsed >= timeoutMs) {
        void logoutUser().then(() => {
          setCurrentUser(null);
          setIdleWarningVisible(false);
          setSessionNotice('به دلیل عدم فعالیت، نشست کاری شما بسته شد. لطفاً مجدداً وارد شوید.');
        });
      }
    }, 5000);

    return () => {
      window.clearInterval(interval);
      for (const ev of events) {
        window.removeEventListener(ev, markActive);
      }
    };
  }, [currentUser?.id, currentUser?.idleTimeoutMinutes, currentUser?.mustChangePassword]);

  // Load organizations & home summary only when authenticated, and enforce matrix tab access
  useEffect(() => {
    if (currentUser && !currentUser.mustChangePassword) {
      if (currentUser.allComplexes) {
        loadCompanies();
      } else {
        setCompanies([]);
        setActiveCompany(null);
      }
      loadHomeSummary();
      if (!isTabAllowedByMatrix(activeTab, currentUser.modulePermissions, currentUser.isAdmin, currentUser.allComplexes)) {
        const fallbackTab =
          (currentUser.allowedTabs.find((t) =>
            isTabAllowedByMatrix(t, currentUser.modulePermissions, currentUser.isAdmin, currentUser.allComplexes)
          ) as ActiveTab) || 'user-management';
        setActiveTab(fallbackTab);
      }
    } else if (!currentUser) {
      setCompanies([]);
      setActiveCompany(null);
      setHomeSummary(null);
      setIsMegaMenuOpen(false);
    }
  }, [currentUser?.id, currentUser?.roleKey, currentUser?.allComplexes, currentUser?.mustChangePassword]);

  useEffect(() => {
    if (currentUser && !currentUser.mustChangePassword && activeTab === 'dashboard') {
      loadHomeSummary();
    }
  }, [activeTab]);

  const handleSaveRecord = async (record: Omit<AssessmentRecord, 'id' | 'createdAt'>) => {
    const saved = await createAssessment(record);
    setRecords(prev => [saved, ...prev.filter(r => r.id !== saved.id)]);
  };

  const handleDeleteRecord = async (id: string) => {
    setRecords(prev => prev.filter(r => r.id !== id));
    await deleteAssessment(id);
  };

  const handleClearAll = () => {
    if (window.confirm('آیا از حذف کلیه پرونده‌های ارزیابی اطمینان دارید؟')) {
      setRecords([]);
      localStorage.removeItem('petrohra_persistent_assessments_v2');
    }
  };

  const getSnapshotLabel = (snap: NavSnapshot): string => {
    if (snap.tab !== 'dashboard') {
      return TAB_TITLES[snap.tab] || snap.tab;
    }
    return snap.dashboardCategory
      ? CATEGORY_LABELS[snap.dashboardCategory]
      : 'داشبورد اصلی (۴ دسته‌بندی)';
  };

  const previousSnapshot = navHistory.length > 0 ? navHistory[navHistory.length - 1] : null;
  const previousPageLabel = previousSnapshot ? getSnapshotLabel(previousSnapshot) : undefined;

  const navigateTo = (
    nextTab: ActiveTab,
    options?: {
      dashboardCategory?: ModuleCategory | null;
      subMethod?: string;
      resetSubMethod?: boolean;
    }
  ) => {
    if (
      currentUser &&
      !isTabAllowedByMatrix(nextTab, currentUser.modulePermissions, currentUser.isAdmin, currentUser.allComplexes)
    ) {
      setAccessBanner('نقش کاربری شما مجوز دسترسی به این بخش را ندارد.');
      window.setTimeout(() => setAccessBanner(null), 4000);
      return;
    }
    setAccessBanner(null);

    const nextCategory =
      options?.dashboardCategory !== undefined
        ? options.dashboardCategory
        : nextTab === 'dashboard'
          ? null
          : dashboardCategory;

    const isSameView = activeTab === nextTab && dashboardCategory === nextCategory && options?.subMethod === undefined;
    if (!isSameView) {
      setNavHistory(prev => [
        ...prev.slice(-29),
        {
          tab: activeTab,
          dashboardCategory,
          subMethod: initialSubMethod,
        },
      ]);
    }

    if (options?.subMethod !== undefined) {
      setInitialSubMethod(options.subMethod);
    } else if (options?.resetSubMethod) {
      setInitialSubMethod(undefined);
    }

    setActiveTab(nextTab);
    setDashboardCategory(nextCategory);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleChangeDashboardCategory = (nextCat: ModuleCategory | null) => {
    if (activeTab === 'dashboard' && dashboardCategory === nextCat) return;
    setNavHistory(prev => [
      ...prev.slice(-29),
      {
        tab: activeTab,
        dashboardCategory,
        subMethod: initialSubMethod,
      },
    ]);
    setActiveTab('dashboard');
    setDashboardCategory(nextCat);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoToMainDashboard = () => {
    if (activeTab === 'dashboard' && dashboardCategory === null) {
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    setNavHistory(prev => [
      ...prev.slice(-29),
      {
        tab: activeTab,
        dashboardCategory,
        subMethod: initialSubMethod,
      },
    ]);
    setInitialSubMethod(undefined);
    setActiveTab('dashboard');
    setDashboardCategory(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleGoBack = () => {
    if (navHistory.length === 0) return;
    const target = navHistory[navHistory.length - 1];
    setNavHistory(prev => prev.slice(0, -1));
    setInitialSubMethod(target.subMethod);
    setActiveTab(target.tab);
    setDashboardCategory(target.dashboardCategory);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleNavigateToCalculator = (tab: ActiveTab, subMethod?: string) => {
    navigateTo(tab, { subMethod, resetSubMethod: subMethod === undefined });
  };

  const handleOpenAICopilot = (prefill: any) => {
    if (
      currentUser &&
      !isTabAllowedByMatrix('ai-modules', currentUser.modulePermissions, currentUser.isAdmin)
    ) {
      setAccessBanner('نقش کاربری شما مجوز دسترسی به این بخش را ندارد.');
      window.setTimeout(() => setAccessBanner(null), 4000);
      return;
    }
    setAiPrefill(prefill);
    navigateTo('ai-modules', { resetSubMethod: true });
  };

  const handleNavigateMenuAction = (action: NavActionPayload) => {
    const nonce = Date.now();
    if (action.kind === 'modal') {
      if (action.modal === 'companies' && currentUser?.allComplexes) setIsCompanyModalOpen(true);
      if (action.modal === 'backup') setIsSavedModalOpen(true);
      return;
    }
    if (action.kind === 'corrective-actions') {
      setCorrectiveDeepLink({
        nonce,
        target: action.target,
        riskLevel: action.riskLevel,
        actionStatus: action.actionStatus,
      });
      navigateTo('corrective-actions', { resetSubMethod: true });
      return;
    }
    if (action.kind === 'reports') {
      setReportsDeepLink({
        nonce,
        reportId: action.reportId,
        openFullPrint: action.openFullPrint,
      });
      navigateTo('analytics', { resetSubMethod: true });
      return;
    }
    if (action.kind === 'user-management') {
      setUserMgmtDeepLink({
        nonce,
        subTab: action.subTab,
      });
      navigateTo('user-management', { resetSubMethod: true });
      return;
    }
    navigateTo(action.tab, {
      dashboardCategory: action.tab === 'dashboard' ? null : undefined,
      resetSubMethod: true,
    });
  };

  const handleNavigateHomeCard = (
    cardKey: HomeCardTargetKey,
    extra?: { factorSearch?: string; complexId?: string }
  ) => {
    const dest = resolveHomeCardDestination(cardKey, extra);
    const nonce = Date.now();
    if (dest.correctiveDeepLink) {
      setCorrectiveDeepLink({ nonce, ...dest.correctiveDeepLink });
    }
    if (dest.reportsDeepLink) {
      setReportsDeepLink({ nonce, ...dest.reportsDeepLink });
    }
    navigateTo(dest.tab, { resetSubMethod: true });
  };

  const handleLogout = async () => {
    await logoutUser();
    setCurrentUser(null);
    setSessionNotice(null);
    setIdleWarningVisible(false);
    setNavHistory([]);
    setDashboardCategory(null);
    setActiveTab('dashboard');
    setInitialSubMethod(undefined);
    setIsMegaMenuOpen(false);
  };

  // If not logged in or forced password change required, show LoginModal
  if (!currentUser || currentUser.mustChangePassword) {
    return (
      <LoginModal
        sessionNotice={sessionNotice}
        forcePasswordChangeUser={currentUser?.mustChangePassword ? currentUser : null}
        onCancelForcePasswordChange={() => {
          void handleLogout();
        }}
        onSuccess={(user) => {
          setSessionNotice(null);
          setCurrentUser(user);
          setNavHistory([]);
          setDashboardCategory(null);
          const firstTab =
            (user.allowedTabs.find((t) =>
              isTabAllowedByMatrix(t, user.modulePermissions, user.isAdmin, user.allComplexes)
            ) as ActiveTab) || 'user-management';
          setActiveTab(firstTab);
        }}
      />
    );
  }

  // Check if current tab is allowed by role's 11x5 module matrix & complex scope
  const isTabAllowed = isTabAllowedByMatrix(
    activeTab,
    currentUser.modulePermissions,
    currentUser.isAdmin,
    currentUser.allComplexes
  );

  return (
    <div className="min-h-screen bg-[#F4F6F9] text-slate-900 flex flex-col font-sans selection:bg-[#24476B] selection:text-white text-right overflow-x-clip">
      {/* Slim Light-Palette DEV Mode Banner */}
      {currentUser.devDefaultAdminActive && (
        <div className="w-full bg-rose-50 text-rose-800 px-4 py-1.5 text-center text-xs font-medium flex items-center justify-center gap-2 z-50 border-b border-rose-200 print:hidden">
          <AlertTriangle className="w-3.5 h-3.5 text-rose-600 shrink-0" />
          <span>حالت توسعه فعال است — فقط برای محیط غیرعملیاتی</span>
        </div>
      )}

      {/* Top Navbar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={(tab) => {
          navigateTo(tab, {
            dashboardCategory: tab === 'dashboard' ? null : undefined,
            resetSubMethod: true,
          });
        }}
        savedCount={records.length}
        onOpenSaved={() => setIsSavedModalOpen(true)}
        onOpenDeploymentGuide={() => setIsDeploymentModalOpen(true)}
        currentUser={currentUser}
        onLogout={handleLogout}
        activeCompany={activeCompany}
        onOpenCompanyManager={currentUser.allComplexes ? () => setIsCompanyModalOpen(true) : undefined}
        onOpenUserGuide={() => setIsUserGuideOpen(true)}
        canGoBack={navHistory.length > 0}
        onGoBack={handleGoBack}
        previousPageLabel={previousPageLabel}
        onGoToDashboard={handleGoToMainDashboard}
        isCategoryView={activeTab === 'dashboard' && dashboardCategory !== null}
        categoryLabel={dashboardCategory ? CATEGORY_LABELS[dashboardCategory] : undefined}
        unactionedHighRiskCount={homeSummary?.stats.highRiskWithoutActionCount ?? null}
        isMegaMenuOpen={isMegaMenuOpen}
        onSetMegaMenuOpen={setIsMegaMenuOpen}
        onNavigateAction={handleNavigateMenuAction}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-6">
        {accessBanner && (
          <div className="mb-4 p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold flex items-center justify-between">
            <span>{accessBanner}</span>
            <button
              type="button"
              onClick={() => setAccessBanner(null)}
              className="text-rose-600 hover:text-rose-900 font-black cursor-pointer"
            >
              ×
            </button>
          </div>
        )}
        
        {/* Access Denied Warning if tab is not permitted for this role */}
        {!isTabAllowed ? (
          <div className="p-12 text-center bg-white rounded-3xl border border-rose-200 shadow-sm space-y-3">
            <div className="w-16 h-16 rounded-3xl bg-rose-50 border border-rose-200 flex items-center justify-center mx-auto text-rose-600">
              <Lock className="w-8 h-8" />
            </div>
            <h2 className="text-base font-black text-slate-900">عدم دسترسی به این بخش</h2>
            <p className="text-xs text-slate-500 max-w-md mx-auto leading-relaxed">
              نقش سازمانی شما (<strong>{currentUser.roleTitle}</strong>) مجوز مشاهده یا ویرایش این بخش را ندارد. لطفاً با مدیر ارشد سیستم تماس بگیرید.
            </p>
            {/* Access Denied Back Button */}
            <button
              onClick={() => navigateTo((currentUser.allowedTabs[0] as ActiveTab) || 'dashboard', { dashboardCategory: null, resetSubMethod: true })}
              className="px-5 py-2.5 rounded-xl bg-slate-900 text-white font-bold text-xs"
            >
              بازگشت به بخش‌های مجاز
            </button>
          </div>
        ) : (
          <>
            {activeTab === 'dashboard' && (
              <CommandCenterDashboard
                records={records}
                currentUser={currentUser}
                activeCompany={activeCompany}
                summary={homeSummary}
                isLoadingSummary={isLoadingHomeSummary}
                summaryError={homeSummaryError}
                complexFilterId={homeComplexFilterId}
                onChangeComplexFilter={handleChangeHomeComplexFilter}
                onRefreshSummary={() => loadHomeSummary({ refresh: true, complexId: homeComplexFilterId })}
                onNavigateCard={handleNavigateHomeCard}
                onOpenMegaMenu={() => setIsMegaMenuOpen(true)}
                onNavigateToTab={(tab) => handleNavigateToCalculator(tab)}
                onOpenAICopilot={handleOpenAICopilot}
                onOpenSaved={() => setIsSavedModalOpen(true)}
                onOpenDeploymentGuide={() => setIsDeploymentModalOpen(true)}
                onOpenUserGuide={() => setIsUserGuideOpen(true)}
                onOpenCompanyManager={currentUser.allComplexes ? () => setIsCompanyModalOpen(true) : undefined}
                activeCategoryView={dashboardCategory}
                onChangeCategoryView={handleChangeDashboardCategory}
                canGoBack={navHistory.length > 0}
                onGoBack={handleGoBack}
                previousPageLabel={previousPageLabel}
              />
            )}

            {activeTab === 'hra-flowchart' && (
              <HraWorkflowHub 
                onNavigateToCalculator={handleNavigateToCalculator} 
                activeCompany={activeCompany}
              />
            )}

            {activeTab === 'corrective-actions' && (
              <CorrectiveActionsHub deepLink={correctiveDeepLink} />
            )}

            {activeTab === 'encyclopedia' && (
              <EncyclopediaView onNavigateToCalculator={handleNavigateToCalculator} />
            )}

            {activeTab === 'ergonomics' && (
              <ErgonomicsHub 
                onSaveRecord={handleSaveRecord} 
                onOpenAICopilot={handleOpenAICopilot} 
                currentUser={currentUser}
              />
            )}

            {activeTab === 'chemical' && (
              <ChemicalRiskHub 
                onSaveRecord={handleSaveRecord} 
                onOpenAICopilot={handleOpenAICopilot} 
              />
            )}

            {activeTab === 'physical' && (
              <PhysicalRiskHub 
                onSaveRecord={handleSaveRecord} 
                onOpenAICopilot={handleOpenAICopilot} 
                currentUser={currentUser}
              />
            )}

            {activeTab === 'biological' && (
              <BiologicalRiskHub 
                onSaveRecord={(rec) => {
                  const { id, createdAt, ...rest } = rec;
                  handleSaveRecord(rest);
                }} 
              />
            )}

            {activeTab === 'petrochem-cohra' && (
              <PetrochemCohraWorksheet 
                workers={workers}
                preselectedWorker={preselectedWorkerForCohra}
                isGlobalScope={Boolean(currentUser.allComplexes)}
                onSaveRecord={(rec) => {
                  const { id, createdAt, ...rest } = rec;
                  handleSaveRecord(rest);
                }} 
              />
            )}

            {activeTab === 'user-management' && (
              <UserManagementHub
                currentUser={currentUser}
                deepLink={userMgmtDeepLink}
                onRefreshSession={async () => {
                  const fresh = await fetchCurrentUserApi();
                  if (fresh) setCurrentUser(fresh);
                }}
              />
            )}

            {activeTab === 'rag-assistant' && (
              <BookRagAssistantView 
                currentUser={currentUser}
                onBack={() => {
                  if (navHistory.length > 0) {
                    handleGoBack();
                  } else {
                    handleGoToMainDashboard();
                  }
                }}
                onNavigateToWorkflow={
                  currentUser.allComplexes
                    ? () => navigateTo('hra-flowchart', { resetSubMethod: true })
                    : undefined
                }
                onNavigateToEncyclopedia={() => navigateTo('encyclopedia', { resetSubMethod: true })}
              />
            )}

            {activeTab === 'harmful-agents' && (
              <HarmfulAgentsRegistryView />
            )}

            {activeTab === 'jha-analysis' && (
              <JhaAnalysisHub
                activeCompany={activeCompany}
                onNavigateToAgents={() => handleNavigateToCalculator('harmful-agents')}
              />
            )}

            {activeTab === 'job-exposure-management' && (
              <JobExposureManagementHub
                onBackToDashboard={handleGoToMainDashboard}
              />
            )}

            {activeTab === 'psychosocial' && (
              <PsychosocialHub 
                onSaveRecord={handleSaveRecord} 
                onOpenAICopilot={handleOpenAICopilot} 
                currentUser={currentUser}
              />
            )}

            {activeTab === 'comprehensive' && (
              <ComprehensiveHub 
                initialSubMethod={initialSubMethod}
                onSaveRecord={handleSaveRecord} 
                onOpenAICopilot={handleOpenAICopilot} 
              />
            )}

            {activeTab === 'analytics' && (
              <AnalyticsDashboardView 
                records={records}
                currentUser={currentUser}
                deepLink={reportsDeepLink}
                onOpenAICopilot={handleOpenAICopilot} 
                onNavigateToTab={(tabId) => handleNavigateToCalculator(tabId)} 
              />
            )}

            {activeTab === 'occupational-health' && (
              <OccupationalHealthHub 
                records={records}
                onOpenAICopilot={handleOpenAICopilot} 
                onNavigateToCalculator={handleNavigateToCalculator}
                onNavigateToCohraWithWorker={(w) => {
                  setPreselectedWorkerForCohra(w);
                  handleNavigateToCalculator('petrochem-cohra');
                }}
              />
            )}

            {activeTab === 'ai-modules' && (
              <AIModulesHub 
                prefillData={aiPrefill} 
                onNavigateToCohra={() => {
                  handleNavigateToCalculator('petrochem-cohra');
                }}
              />
            )}
          </>
        )}
      </main>

      {/* Footer */}
      <footer className="bg-white border-t border-[#E3E8EE] mt-10 py-5 text-center text-xs text-slate-600 print:hidden">
        <div className="max-w-7xl mx-auto px-4 font-medium">
          PetroHRA • {activeCompany?.name || 'پالایشگاه بندر امام خمینی (BIPC)'} — مبنای محاسبات: روش COHRA
        </div>
      </footer>

      {/* Saved Records Dossier Modal */}
      <SavedRecordsModal
        isOpen={isSavedModalOpen}
        onClose={() => setIsSavedModalOpen(false)}
        records={records}
        onDeleteRecord={handleDeleteRecord}
        onClearAll={handleClearAll}
      />

      {/* Organizational Deployment Roadmap & RACI Modal */}
      <DeploymentRoadmapModal
        isOpen={isDeploymentModalOpen}
        onClose={() => setIsDeploymentModalOpen(false)}
        onNavigateToTab={(tab) => {
          handleNavigateToCalculator(tab);
        }}
      />

      {/* Comprehensive PetroHRA User Guide Modal */}
      <UserGuideModal
        isOpen={isUserGuideOpen}
        onClose={() => setIsUserGuideOpen(false)}
        onNavigateToTab={(tab) => {
          handleNavigateToCalculator(tab);
        }}
      />

      {/* Multi-Company / Industrial Enterprise Manager Modal */}
      {currentUser.allComplexes && (
        <CompanyManagerModal
          isOpen={isCompanyModalOpen}
          onClose={() => setIsCompanyModalOpen(false)}
          companies={companies}
          activeCompany={activeCompany}
          onSelectCompany={async (comp) => {
            setActiveCompany(comp);
            try {
              await setDefaultOrganizationApi(comp.id);
              await loadCompanies();
            } catch (e) {
              console.error('Error switching company:', e);
            }
          }}
          onRefreshCompanies={loadCompanies}
        />
      )}

      {/* Idle Timeout Warning Modal */}
      {idleWarningVisible && (
        <div
          dir="rtl"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-xs"
        >
          <div className="bg-white rounded-3xl max-w-sm w-full p-6 shadow-2xl border border-amber-200 space-y-4 text-right text-xs">
            <div className="flex items-center gap-2 text-amber-800 font-black text-sm">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0" />
              <span>هشدار پایان نشست کاری</span>
            </div>
            <p className="text-slate-600 leading-relaxed">
              نشست کاری شما به دلیل عدم فعالیت تا حدود{' '}
              <strong>{Math.max(1, Math.ceil(idleSecondsLeft / 60))} دقیقه</strong> دیگر منقضی خواهد شد. برای ادامهٔ کار روی دکمهٔ زیر کلیک کنید.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => void handleLogout()}
                className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 font-bold cursor-pointer"
              >
                خروج
              </button>
              <button
                type="button"
                onClick={async () => {
                  setIdleWarningVisible(false);
                  const fresh = await fetchCurrentUserApi();
                  if (fresh) setCurrentUser(fresh);
                }}
                className="px-5 py-2 rounded-xl bg-[#24476B] hover:bg-[#1B365D] text-white font-black cursor-pointer"
              >
                ادامهٔ نشست
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
