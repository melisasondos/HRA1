export type ModuleKey =
  | 'org_structure'
  | 'jobs'
  | 'activities'
  | 'risks'
  | 'oel_reference'
  | 'review_queues'
  | 'bulk_import'
  | 'reports'
  | 'backup_restore'
  | 'user_management'
  | 'audit_log';

export type AccessLevel = 0 | 1 | 2 | 3 | 4;

export type RoleKey =
  | 'admin'
  | 'hse_manager'
  | 'occupational_hygienist'
  | 'occupational_physician'
  | 'unit_supervisor'
  | 'auditor';

export interface ModuleDefinition {
  order: number;
  key: ModuleKey;
  titleFa: string;
  descriptionFa: string;
}

export interface AccessLevelDefinition {
  level: AccessLevel;
  key: 'none' | 'view' | 'edit' | 'approve' | 'manage';
  labelFa: string;
  shortLabelFa: string;
  colorClass: string;
}

export const MODULE_DEFINITIONS: readonly ModuleDefinition[] = [
  { order: 1, key: 'org_structure', titleFa: 'ساختار سازمانی', descriptionFa: 'شرکت‌ها، مجتمع‌ها و واحدها' },
  { order: 2, key: 'jobs', titleFa: 'مشاغل', descriptionFa: 'فهرست مشاغل رسمی و شناسنامه‌ای' },
  { order: 3, key: 'activities', titleFa: 'فعالیت‌ها', descriptionFa: 'فعالیت‌ها، وظایف و گروه‌های مواجهه' },
  { order: 4, key: 'risks', titleFa: 'ریسک‌ها', descriptionFa: 'ارزیابی ریسک، COHRA، JHA و اقدامات اصلاحی' },
  { order: 5, key: 'oel_reference', titleFa: 'مرجع OEL', descriptionFa: 'حدود مجاز مواجهه شغلی و جداول مرجع نایوش' },
  { order: 6, key: 'review_queues', titleFa: 'صف‌های بازبینی', descriptionFa: 'تطبیق واحدها، مشاغل و ریسک‌های نیازمند بازبینی' },
  { order: 7, key: 'bulk_import', titleFa: 'ورود دادهٔ انبوه', descriptionFa: 'ورود فایل‌های اکسل و شناسنامه‌های PDF' },
  { order: 8, key: 'reports', titleFa: 'گزارش‌ها', descriptionFa: 'داشبورد مدیریتی، نمودارها، چاپ و خلاصهٔ رسمی' },
  { order: 9, key: 'backup_restore', titleFa: 'پشتیبان و بازیابی', descriptionFa: 'پشتیبان‌گیری، بازیابی، بازگردانی دسته‌ای و توکن BI' },
  { order: 10, key: 'user_management', titleFa: 'مدیریت کاربران', descriptionFa: 'کاربران، نقش‌ها، ماتریس مجوز و تنظیمات نشست' },
  { order: 11, key: 'audit_log', titleFa: 'audit_log', descriptionFa: 'تاریخچهٔ ممیزی تغییرات و رویدادهای امنیتی' },
] as const;

export const MODULE_KEYS: readonly ModuleKey[] = MODULE_DEFINITIONS.map((m) => m.key);

export const ACCESS_LEVELS: readonly AccessLevelDefinition[] = [
  { level: 0, key: 'none', labelFa: 'بدون دسترسی', shortLabelFa: 'ندارد', colorClass: 'bg-slate-100 text-slate-500 border-slate-200' },
  { level: 1, key: 'view', labelFa: 'مشاهده', shortLabelFa: 'مشاهده', colorClass: 'bg-sky-50 text-sky-700 border-sky-200' },
  { level: 2, key: 'edit', labelFa: 'ویرایش', shortLabelFa: 'ویرایش', colorClass: 'bg-amber-50 text-amber-800 border-amber-200' },
  { level: 3, key: 'approve', labelFa: 'تأیید', shortLabelFa: 'تأیید', colorClass: 'bg-emerald-50 text-emerald-700 border-emerald-200' },
  { level: 4, key: 'manage', labelFa: 'مدیریت', shortLabelFa: 'مدیریت', colorClass: 'bg-indigo-50 text-indigo-700 border-indigo-200' },
] as const;

export interface RoleSeedDefinition {
  id: number;
  key: RoleKey;
  title: string;
  description: string;
  defaultAllComplexes: boolean;
  isSystem: boolean;
}

export const SYSTEM_ROLE_DEFINITIONS: readonly RoleSeedDefinition[] = [
  {
    id: 1,
    key: 'admin',
    title: 'مدیر ارشد سیستم',
    description: 'دسترسی کامل به تمام ماژول‌ها، مجتمع‌ها، کاربران، پشتیبان و تنظیمات امنیتی',
    defaultAllComplexes: true,
    isSystem: true,
  },
  {
    id: 2,
    key: 'hse_manager',
    title: 'رئیس امور HSE',
    description: 'ویرایش ساختار و مشاغل، تأیید ریسک‌ها و مرجع OEL و صف‌های بازبینی، مشاهدهٔ گزارش‌ها و ممیزی',
    defaultAllComplexes: true,
    isSystem: true,
  },
  {
    id: 3,
    key: 'occupational_hygienist',
    title: 'ارزیاب بهداشت حرفه‌ای',
    description: 'ویرایش ساختار، مشاغل، فعالیت‌ها، ریسک‌ها، مرجع OEL، صف‌های بازبینی و ورود دادهٔ انبوه',
    defaultAllComplexes: false,
    isSystem: true,
  },
  {
    id: 4,
    key: 'occupational_physician',
    title: 'پزشک معتمد طب کار',
    description: 'مشاهدهٔ اطلاعات پایه و گزارش‌ها، ویرایش بخش ریسک‌ها و پرونده سلامت شاغلین',
    defaultAllComplexes: false,
    isSystem: true,
  },
  {
    id: 5,
    key: 'unit_supervisor',
    title: 'سرپرست واحد عملیاتی',
    description: 'مشاهدهٔ داده‌های مجتمع‌های اختصاص‌داده‌شده در بخش‌های پایه، ریسک‌ها و گزارش‌ها',
    defaultAllComplexes: false,
    isSystem: true,
  },
  {
    id: 6,
    key: 'auditor',
    title: 'ممیز و بازرس ایمنی',
    description: 'دسترسی فقط‌خواندنی به ساختار، مشاغل، فعالیت‌ها، ریسک‌ها، صف‌ها، گزارش‌ها و ممیزی',
    defaultAllComplexes: false,
    isSystem: true,
  },
] as const;

export type RolePermissionMatrix = Record<ModuleKey, AccessLevel>;

// Exact initial permission matrix requested (modules 1 to 11 in order)
// 1: org_structure, 2: jobs, 3: activities, 4: risks, 5: oel_reference,
// 6: review_queues, 7: bulk_import, 8: reports, 9: backup_restore, 10: user_management, 11: audit_log
export const INITIAL_ROLE_MATRIX: Record<RoleKey, RolePermissionMatrix> = {
  admin: {
    org_structure: 4,
    jobs: 4,
    activities: 4,
    risks: 4,
    oel_reference: 4,
    review_queues: 4,
    bulk_import: 4,
    reports: 4,
    backup_restore: 4,
    user_management: 4,
    audit_log: 4,
  },
  hse_manager: {
    org_structure: 2,
    jobs: 2,
    activities: 2,
    risks: 3,
    oel_reference: 3,
    review_queues: 3,
    bulk_import: 2,
    reports: 1,
    backup_restore: 0,
    user_management: 0,
    audit_log: 1,
  },
  occupational_hygienist: {
    org_structure: 2,
    jobs: 2,
    activities: 2,
    risks: 2,
    oel_reference: 2,
    review_queues: 2,
    bulk_import: 2,
    reports: 1,
    backup_restore: 0,
    user_management: 0,
    audit_log: 0,
  },
  occupational_physician: {
    org_structure: 1,
    jobs: 1,
    activities: 1,
    risks: 2,
    oel_reference: 1,
    review_queues: 1,
    bulk_import: 0,
    reports: 1,
    backup_restore: 0,
    user_management: 0,
    audit_log: 0,
  },
  unit_supervisor: {
    org_structure: 1,
    jobs: 1,
    activities: 1,
    risks: 1,
    oel_reference: 1,
    review_queues: 0,
    bulk_import: 0,
    reports: 1,
    backup_restore: 0,
    user_management: 0,
    audit_log: 0,
  },
  auditor: {
    org_structure: 1,
    jobs: 1,
    activities: 1,
    risks: 1,
    oel_reference: 1,
    review_queues: 1,
    bulk_import: 0,
    reports: 1,
    backup_restore: 0,
    user_management: 0,
    audit_log: 1,
  },
};

export interface TabRequirement {
  module: ModuleKey;
  minLevel: AccessLevel;
  // Allow user's own profile password change inside user-management tab for all authenticated users
  alwaysAllowSelfProfile?: boolean;
}

export const TAB_ACCESS_REQUIREMENTS: Record<string, TabRequirement> = {
  dashboard: { module: 'reports', minLevel: 1 },
  'hra-flowchart': { module: 'org_structure', minLevel: 1 },
  'corrective-actions': { module: 'risks', minLevel: 1 },
  'petrochem-cohra': { module: 'risks', minLevel: 1 },
  ergonomics: { module: 'risks', minLevel: 1 },
  chemical: { module: 'risks', minLevel: 1 },
  physical: { module: 'risks', minLevel: 1 },
  'occupational-health': { module: 'risks', minLevel: 1 },
  'ai-modules': { module: 'risks', minLevel: 1 },
  encyclopedia: { module: 'oel_reference', minLevel: 1 },
  psychosocial: { module: 'risks', minLevel: 1 },
  biological: { module: 'risks', minLevel: 1 },
  comprehensive: { module: 'risks', minLevel: 1 },
  analytics: { module: 'reports', minLevel: 1 },
  'user-management': { module: 'user_management', minLevel: 1, alwaysAllowSelfProfile: true },
  'rag-assistant': { module: 'oel_reference', minLevel: 1 },
  'harmful-agents': { module: 'oel_reference', minLevel: 1 },
  'jha-analysis': { module: 'risks', minLevel: 1 },
  'job-exposure-management': { module: 'jobs', minLevel: 1 },
};

export function createEmptyMatrix(): RolePermissionMatrix {
  return {
    org_structure: 0,
    jobs: 0,
    activities: 0,
    risks: 0,
    oel_reference: 0,
    review_queues: 0,
    bulk_import: 0,
    reports: 0,
    backup_restore: 0,
    user_management: 0,
    audit_log: 0,
  };
}

export function computeAllowedTabsFromMatrix(matrix: Partial<RolePermissionMatrix>): string[] {
  const allowed: string[] = [];
  for (const [tabId, req] of Object.entries(TAB_ACCESS_REQUIREMENTS)) {
    const level = Number(matrix[req.module] ?? 0);
    if (level >= req.minLevel || req.alwaysAllowSelfProfile) {
      // Only include user-management tab when user has user_management OR audit_log OR backup_restore
      // (Every logged-in user can still access their own Profile via navbar button / user-management subTab=password)
      if (tabId === 'user-management') {
        const hasAdminTabs =
          Number(matrix.user_management ?? 0) >= 1 ||
          Number(matrix.audit_log ?? 0) >= 1 ||
          Number(matrix.backup_restore ?? 0) >= 1;
        if (hasAdminTabs) {
          allowed.push(tabId);
        }
        continue;
      }
      allowed.push(tabId);
    }
  }
  return allowed;
}

export const GLOBAL_SCOPE_ONLY_TABS = new Set<string>(['hra-flowchart', 'jha-analysis']);

export function isTabAllowedByMatrix(
  tabId: string,
  matrix: Partial<RolePermissionMatrix> | undefined,
  isAdmin = false,
  allComplexes?: boolean
): boolean {
  if (allComplexes === false && GLOBAL_SCOPE_ONLY_TABS.has(tabId)) {
    return false;
  }
  if (isAdmin) return true;
  if (!matrix) return false;
  if (tabId === 'user-management') {
    // Authenticated users can always open My Profile inside user-management
    return true;
  }
  const req = TAB_ACCESS_REQUIREMENTS[tabId];
  if (!req) return false;
  return Number(matrix[req.module] ?? 0) >= req.minLevel;
}

export function getAccessLevelLabelFa(level: number): string {
  const found = ACCESS_LEVELS.find((l) => l.level === level);
  return found ? found.labelFa : 'بدون دسترسی';
}

export function getModuleTitleFa(key: ModuleKey): string {
  const found = MODULE_DEFINITIONS.find((m) => m.key === key);
  return found ? found.titleFa : key;
}
