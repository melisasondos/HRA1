import type {
  ActiveTab,
  AuthUser,
  CorrectiveActionsDeepLink,
  ReportsDeepLink,
  UserManagementDeepLink,
} from '../types';
import { isTabAllowedByMatrix } from '../auth/rbacCatalog';

export type NavGroupId =
  | 'exposure'
  | 'risk-calc'
  | 'hra-cycle'
  | 'corrective-actions'
  | 'reports-monitoring'
  | 'knowledge-ref'
  | 'system-admin';

export type NavActionPayload =
  | { kind: 'tab'; tab: ActiveTab }
  | {
      kind: 'corrective-actions';
      tab: 'corrective-actions';
      target: CorrectiveActionsDeepLink['target'];
      riskLevel?: 'all' | 'high' | 'moderate';
      actionStatus?: string;
    }
  | {
      kind: 'reports';
      tab: 'analytics';
      reportId?: ReportsDeepLink['reportId'];
      openFullPrint?: boolean;
    }
  | {
      kind: 'user-management';
      tab: 'user-management';
      subTab: UserManagementDeepLink['subTab'];
    }
  | {
      kind: 'modal';
      modal: 'companies' | 'backup';
    };

export interface NavMenuItem {
  id: string;
  label: string;
  moduleKey: ActiveTab | 'companies' | 'backup';
  requiredTab: ActiveTab | 'admin-or-companies';
  groupId: NavGroupId;
  action: NavActionPayload;
  subTags?: ReadonlyArray<string>;
  requiresAllComplexes?: boolean;
}

export interface NavGroupDefinition {
  id: NavGroupId;
  title: string;
  adminOnly?: boolean;
  items: ReadonlyArray<NavMenuItem>;
}

export const TAB_SHORT_TITLES: Record<ActiveTab, string> = {
  dashboard: 'صفحه‌ی اصلی',
  'job-exposure-management': 'مدیریت مواجهه مشاغل',
  'hra-flowchart': 'چرخه‌ی HRA و چارت سازمانی',
  'harmful-agents': 'عوامل زیان‌آور ۵ دسته',
  'jha-analysis': 'فرم شناسایی خطرات JHA',
  'corrective-actions': 'اقدامات اصلاحی',
  'petrochem-cohra': 'کاربرگ جامع COHRA',
  'occupational-health': 'طب کار و پایش سلامت',
  chemical: 'ریسک مواد شیمیایی',
  physical: 'عوامل فیزیکی',
  ergonomics: 'محاسبه‌گرهای ارگونومی',
  psychosocial: 'استرس و بار ذهنی',
  biological: 'عوامل بیولوژیک',
  comprehensive: 'ارزیابی جامع و ALARP',
  'rag-assistant': 'جستجوی آفلاین کتاب',
  'ai-modules': 'مدل‌های تحلیلی آفلاین',
  encyclopedia: 'دانشنامه ۱۶ فصل',
  analytics: 'گزارش‌های مدیریتی',
  'user-management': 'مدیریت سامانه',
};

export const MEGA_MENU_GROUPS: ReadonlyArray<NavGroupDefinition> = [
  {
    id: 'exposure',
    title: 'مدیریت مواجهه مشاغل',
    items: [
      {
        id: 'exposure-hierarchy',
        label: 'مدیریت مواجهه مشاغل',
        subTags: ['مجتمع', 'واحد', 'شغل', 'فعالیت و مواجهه', 'شناسنامه‌ی شغلی'],
        moduleKey: 'job-exposure-management',
        requiredTab: 'job-exposure-management',
        groupId: 'exposure',
        action: { kind: 'tab', tab: 'job-exposure-management' },
      },
      {
        id: 'exposure-cohra',
        label: 'کاربرگ جامع خطرات پنج‌گانه COHRA',
        moduleKey: 'petrochem-cohra',
        requiredTab: 'petrochem-cohra',
        groupId: 'exposure',
        action: { kind: 'tab', tab: 'petrochem-cohra' },
      },
      {
        id: 'exposure-agents',
        label: 'ثبت و ویرایش عوامل ۵ دسته کلی',
        moduleKey: 'harmful-agents',
        requiredTab: 'harmful-agents',
        groupId: 'exposure',
        action: { kind: 'tab', tab: 'harmful-agents' },
      },
      {
        id: 'exposure-jha',
        label: 'فرم شناسایی خطرات و ریسک JHA',
        moduleKey: 'jha-analysis',
        requiredTab: 'jha-analysis',
        groupId: 'exposure',
        requiresAllComplexes: true,
        action: { kind: 'tab', tab: 'jha-analysis' },
      },
    ],
  },
  {
    id: 'risk-calc',
    title: 'محاسبه‌ی ریسک',
    items: [
      {
        id: 'calc-physical',
        label: 'عوامل فیزیکی (صدا، گرما، ارتعاش)',
        moduleKey: 'physical',
        requiredTab: 'physical',
        groupId: 'risk-calc',
        action: { kind: 'tab', tab: 'physical' },
      },
      {
        id: 'calc-chemical',
        label: 'ریسک مواد شیمیایی',
        moduleKey: 'chemical',
        requiredTab: 'chemical',
        groupId: 'risk-calc',
        action: { kind: 'tab', tab: 'chemical' },
      },
      {
        id: 'calc-ergonomics',
        label: 'محاسبه‌گرهای ارگونومی (NIOSH / REBA)',
        moduleKey: 'ergonomics',
        requiredTab: 'ergonomics',
        groupId: 'risk-calc',
        action: { kind: 'tab', tab: 'ergonomics' },
      },
      {
        id: 'calc-psychosocial',
        label: 'استرس شغلی و بار ذهنی',
        moduleKey: 'psychosocial',
        requiredTab: 'psychosocial',
        groupId: 'risk-calc',
        action: { kind: 'tab', tab: 'psychosocial' },
      },
      {
        id: 'calc-biological',
        label: 'عوامل بیولوژیک',
        moduleKey: 'biological',
        requiredTab: 'biological',
        groupId: 'risk-calc',
        action: { kind: 'tab', tab: 'biological' },
      },
      {
        id: 'calc-comprehensive',
        label: 'ارزیابی جامع و تلفیقی (ALARP)',
        moduleKey: 'comprehensive',
        requiredTab: 'comprehensive',
        groupId: 'risk-calc',
        action: { kind: 'tab', tab: 'comprehensive' },
      },
    ],
  },
  {
    id: 'hra-cycle',
    title: 'چرخه‌ی HRA و چارت سازمانی',
    items: [
      {
        id: 'hra-flowchart-item',
        label: 'چرخه فلوچارت و ساختار سازمانی HRA',
        moduleKey: 'hra-flowchart',
        requiredTab: 'hra-flowchart',
        groupId: 'hra-cycle',
        requiresAllComplexes: true,
        action: { kind: 'tab', tab: 'hra-flowchart' },
      },
      {
        id: 'occ-health-item',
        label: 'طب کار و پایش سلامت شاغلین',
        moduleKey: 'occupational-health',
        requiredTab: 'occupational-health',
        groupId: 'hra-cycle',
        action: { kind: 'tab', tab: 'occupational-health' },
      },
    ],
  },
  {
    id: 'corrective-actions',
    title: 'اقدامات اصلاحی',
    items: [
      {
        id: 'ca-risk-map',
        label: 'نقشه‌ی ریسک',
        moduleKey: 'corrective-actions',
        requiredTab: 'corrective-actions',
        groupId: 'corrective-actions',
        action: { kind: 'corrective-actions', tab: 'corrective-actions', target: 'risk-map' },
      },
      {
        id: 'ca-top-priorities',
        label: '۱۰ اولویت اول',
        moduleKey: 'corrective-actions',
        requiredTab: 'corrective-actions',
        groupId: 'corrective-actions',
        action: { kind: 'corrective-actions', tab: 'corrective-actions', target: 'top-priorities' },
      },
      {
        id: 'ca-actions-list',
        label: 'فهرست اقدام‌ها',
        moduleKey: 'corrective-actions',
        requiredTab: 'corrective-actions',
        groupId: 'corrective-actions',
        action: { kind: 'corrective-actions', tab: 'corrective-actions', target: 'actions-list' },
      },
      {
        id: 'ca-library',
        label: 'کتابخانه‌ی اقدامات',
        moduleKey: 'corrective-actions',
        requiredTab: 'corrective-actions',
        groupId: 'corrective-actions',
        action: { kind: 'corrective-actions', tab: 'corrective-actions', target: 'library' },
      },
      {
        id: 'ca-rules',
        label: 'قواعد کنترلی',
        moduleKey: 'corrective-actions',
        requiredTab: 'corrective-actions',
        groupId: 'corrective-actions',
        action: { kind: 'corrective-actions', tab: 'corrective-actions', target: 'rules' },
      },
    ],
  },
  {
    id: 'reports-monitoring',
    title: 'گزارش‌ها و پایش',
    items: [
      {
        id: 'rep-management',
        label: 'گزارش‌های مدیریتی',
        moduleKey: 'analytics',
        requiredTab: 'analytics',
        groupId: 'reports-monitoring',
        action: { kind: 'reports', tab: 'analytics', reportId: 'risk-by-complex' },
      },
      {
        id: 'rep-cohra-matrix',
        label: 'ماتریس COHRA',
        moduleKey: 'analytics',
        requiredTab: 'analytics',
        groupId: 'reports-monitoring',
        action: { kind: 'reports', tab: 'analytics', reportId: 'cumulative-matrix' },
      },
      {
        id: 'rep-audit',
        label: 'گزارش ممیزی',
        moduleKey: 'analytics',
        requiredTab: 'analytics',
        groupId: 'reports-monitoring',
        action: { kind: 'reports', tab: 'analytics', openFullPrint: true },
      },
    ],
  },
  {
    id: 'knowledge-ref',
    title: 'دانش فنی و مرجع',
    items: [
      {
        id: 'know-encyclopedia',
        label: 'دانشنامه ۱۶ فصل کتاب',
        moduleKey: 'encyclopedia',
        requiredTab: 'encyclopedia',
        groupId: 'knowledge-ref',
        action: { kind: 'tab', tab: 'encyclopedia' },
      },
      {
        id: 'know-book-search',
        label: 'جستجوی آفلاین کتاب (۱۶ فصل)',
        moduleKey: 'rag-assistant',
        requiredTab: 'rag-assistant',
        groupId: 'knowledge-ref',
        action: { kind: 'tab', tab: 'rag-assistant' },
      },
      {
        id: 'know-offline-models',
        label: 'مدل‌های تحلیلی آفلاین Petro-HRA',
        moduleKey: 'ai-modules',
        requiredTab: 'ai-modules',
        groupId: 'knowledge-ref',
        action: { kind: 'tab', tab: 'ai-modules' },
      },
    ],
  },
  {
    id: 'system-admin',
    title: 'مدیریت سامانه',
    adminOnly: true,
    items: [
      {
        id: 'sys-companies',
        label: 'شرکت‌ها',
        moduleKey: 'companies',
        requiredTab: 'admin-or-companies',
        groupId: 'system-admin',
        requiresAllComplexes: true,
        action: { kind: 'modal', modal: 'companies' },
      },
      {
        id: 'sys-users-roles',
        label: 'کاربران و نقش‌ها',
        moduleKey: 'user-management',
        requiredTab: 'user-management',
        groupId: 'system-admin',
        action: { kind: 'user-management', tab: 'user-management', subTab: 'users' },
      },
      {
        id: 'sys-backup',
        label: 'پشتیبان‌گیری و بازیابی',
        moduleKey: 'backup',
        requiredTab: 'user-management',
        groupId: 'system-admin',
        action: { kind: 'modal', modal: 'backup' },
      },
      {
        id: 'sys-settings',
        label: 'تنظیمات',
        moduleKey: 'user-management',
        requiredTab: 'user-management',
        groupId: 'system-admin',
        action: { kind: 'user-management', tab: 'user-management', subTab: 'bi-tokens' },
      },
    ],
  },
];

export function normalizeFaMenuQuery(input: string): string {
  return String(input || '')
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200c\s]+/g, ' ')
    .trim()
    .toLowerCase();
}

export function canUserAccessNavItem(
  item: NavMenuItem,
  currentUser: AuthUser | null
): boolean {
  if (!currentUser) return false;
  if (item.requiresAllComplexes && !currentUser.allComplexes) return false;
  if (currentUser.isAdmin) return true;
  if (item.requiredTab === 'admin-or-companies') {
    return (
      isTabAllowedByMatrix('job-exposure-management', currentUser.modulePermissions, currentUser.isAdmin, currentUser.allComplexes) ||
      Number(currentUser.modulePermissions?.user_management ?? 0) >= 1 ||
      Number(currentUser.modulePermissions?.audit_log ?? 0) >= 1
    );
  }
  if (item.action.kind === 'user-management') {
    if (item.action.subTab === 'users' || item.action.subTab === 'roles') {
      return Number(currentUser.modulePermissions?.user_management ?? 0) >= 1;
    }
    if (item.action.subTab === 'audit-log') {
      return Number(currentUser.modulePermissions?.audit_log ?? 0) >= 1;
    }
    if (item.action.subTab === 'bi-tokens') {
      return Number(currentUser.modulePermissions?.backup_restore ?? 0) >= 4;
    }
    return true;
  }
  if (currentUser.modulePermissions) {
    return isTabAllowedByMatrix(
      item.requiredTab,
      currentUser.modulePermissions,
      currentUser.isAdmin,
      currentUser.allComplexes
    );
  }
  return currentUser.allowedTabs.includes(item.requiredTab);
}

export function getVisibleNavGroups(
  currentUser: AuthUser | null,
  searchQuery = ''
): NavGroupDefinition[] {
  const q = normalizeFaMenuQuery(searchQuery);

  const visibleGroups: NavGroupDefinition[] = [];
  for (const group of MEGA_MENU_GROUPS) {
    const canSeeAdminGroup =
      Boolean(currentUser?.isAdmin) ||
      Number(currentUser?.modulePermissions?.user_management ?? 0) >= 1 ||
      Number(currentUser?.modulePermissions?.audit_log ?? 0) >= 1 ||
      Number(currentUser?.modulePermissions?.backup_restore ?? 0) >= 4;

    if (group.adminOnly && currentUser && !canSeeAdminGroup) {
      continue;
    }

    const allowedItems = group.items.filter((item) =>
      canUserAccessNavItem(item, currentUser)
    );
    if (allowedItems.length === 0) continue;

    if (!q) {
      visibleGroups.push({ ...group, items: allowedItems });
      continue;
    }

    const groupMatch = normalizeFaMenuQuery(group.title).includes(q);
    if (groupMatch) {
      visibleGroups.push({ ...group, items: allowedItems });
      continue;
    }

    const matchedItems = allowedItems.filter((item) => {
      if (normalizeFaMenuQuery(item.label).includes(q)) return true;
      if (
        item.subTags &&
        item.subTags.some((t) => normalizeFaMenuQuery(t).includes(q))
      ) {
        return true;
      }
      return false;
    });

    if (matchedItems.length > 0) {
      visibleGroups.push({ ...group, items: matchedItems });
    }
  }

  return visibleGroups;
}

export function getActiveTabDisplayName(
  activeTab: ActiveTab,
  categoryLabel?: string
): string {
  if (categoryLabel) return categoryLabel;
  return TAB_SHORT_TITLES[activeTab] || 'صفحه‌ی اصلی';
}

export type MegaMenuEvent =
  | { type: 'TOGGLE' }
  | { type: 'OPEN' }
  | { type: 'CLOSE' }
  | { type: 'ESCAPE' }
  | { type: 'CLICK_OUTSIDE' }
  | { type: 'SELECT_ITEM' };

export function reduceMegaMenuOpen(isOpen: boolean, event: MegaMenuEvent): boolean {
  switch (event.type) {
    case 'TOGGLE':
      return !isOpen;
    case 'OPEN':
      return true;
    case 'CLOSE':
    case 'ESCAPE':
    case 'CLICK_OUTSIDE':
    case 'SELECT_ITEM':
      return false;
    default:
      return isOpen;
  }
}

export type HomeCardTargetKey =
  | 'unassessedUnits'
  | 'highRisk'
  | 'highRiskWithoutAction'
  | 'inProgressActions'
  | 'overdueWorksheets'
  | 'topFactor'
  | 'complexAttention'
  | 'quickTopPriorities'
  | 'quickCreateAction'
  | 'quickReports'
  | 'quickJobExposure';

export function resolveHomeCardDestination(
  cardKey: HomeCardTargetKey,
  extra?: { factorSearch?: string; complexId?: string }
): {
  tab: ActiveTab;
  correctiveDeepLink?: Omit<CorrectiveActionsDeepLink, 'nonce'>;
  reportsDeepLink?: Omit<ReportsDeepLink, 'nonce'>;
} {
  switch (cardKey) {
    case 'unassessedUnits':
      return {
        tab: 'corrective-actions',
        correctiveDeepLink: { target: 'risk-map' },
      };
    case 'highRisk':
      return {
        tab: 'corrective-actions',
        correctiveDeepLink: { target: 'agent-groups', riskLevel: 'high' },
      };
    case 'highRiskWithoutAction':
    case 'quickTopPriorities':
      return {
        tab: 'corrective-actions',
        correctiveDeepLink: { target: 'top-priorities' },
      };
    case 'inProgressActions':
      return {
        tab: 'corrective-actions',
        correctiveDeepLink: { target: 'actions-list', actionStatus: 'in_progress' },
      };
    case 'overdueWorksheets':
      return {
        tab: 'analytics',
        reportsDeepLink: { reportId: 'overdue-reviews' },
      };
    case 'topFactor':
      return {
        tab: 'corrective-actions',
        correctiveDeepLink: {
          target: 'agent-groups',
          riskLevel: 'high',
          search: extra?.factorSearch || '',
        },
      };
    case 'complexAttention':
      return {
        tab: 'corrective-actions',
        correctiveDeepLink: {
          target: 'risk-map',
          complexId: extra?.complexId,
        },
      };
    case 'quickCreateAction':
      return {
        tab: 'corrective-actions',
        correctiveDeepLink: { target: 'create' },
      };
    case 'quickReports':
      return {
        tab: 'analytics',
        reportsDeepLink: { reportId: 'risk-by-complex' },
      };
    case 'quickJobExposure':
      return {
        tab: 'job-exposure-management',
      };
  }
}
