import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import bcrypt from 'bcryptjs';
import { 
  DepartmentItem, 
  JobPositionItem, 
  JobActivityItem, 
  SimilarExposureGroupItem, 
  HraWorkflowCase, 
  OrganizationInfo,
  HarmfulAgentItem,
  JhaFormRecord,
  ExposureComplexItem,
  ExposureUnitItem,
  ExposureJobItem,
  ComplexThemeColor,
  ReferenceValueEntry,
  ReferenceValueCategory,
  ReferenceValueStatus,
  NioshReferenceTableRecord,
  NioshReferenceTableType,
} from '../types.ts';
import { parseNioshCmCsv, parseNioshFmCsv } from '../services/ergonomicRiskCalculators.ts';
import { DATA_DIR, executeSql } from './index.ts';
import { initLocalPostgresDatabase, syncJsonToLocalPostgres } from './postgresLocal.ts';
import { ensureRagTelemetrySchema, ingestStructuredBook } from '../services/bookIngestor.ts';
import { createInitialJobWorksheet } from './cohraExposureCatalog.ts';
import {
  syncJobCohraWorksheetToRelational,
  type SaveAssessmentVersionResult,
} from './relationalCohraSync.ts';
import { parseFlexibleDateToGregorianAndJalali } from './jalaliDate.ts';
import { DEFAULT_HARMFUL_AGENTS, DEFAULT_JHA_FORMS } from './jhaAndAgentsSeed.ts';
import {
  DEFAULT_EXPOSURE_COMPLEXES,
  DEFAULT_EXPOSURE_UNITS,
  DEFAULT_EXPOSURE_JOBS
} from './jobExposureSeed.ts';

// Database file on local server hard drive (resolved via APP_ROOT_DIR/data)
const DB_FILE_PATH = path.join(DATA_DIR, 'petro_hra_database.json');

const CURRENT_EXPOSURE_HIERARCHY_VERSION = '2026-11-29-pdf-v2';

// Interface for database schema stored on local hard drive
export interface LocalDbSchema {
  version: string;
  exposureHierarchyVersion?: string;
  lastUpdated: string;
  storageType: 'LOCAL_SERVER_HARD_DRIVE';
  organizations: OrganizationInfo[];
  departments: DepartmentItem[];
  jobs: JobPositionItem[];
  activities: JobActivityItem[];
  segs: SimilarExposureGroupItem[];
  workflowCases: HraWorkflowCase[];
  roles: Array<{
    id: number;
    key: string;
    title: string;
    description: string;
    allowedTabs: string[];
    permissions: string[];
    isSystem: boolean;
    createdAt: string;
  }>;
  users: Array<{
    id: number;
    username: string;
    passwordHash: string;
    fullName: string;
    email: string;
    phone: string;
    department: string;
    roleKey: string;
    isActive: boolean;
    createdAt: string;
  }>;
  correctiveActions: Array<{
    id: string;
    chapterNumber: number;
    chapterTitle: string;
    hazardCategory: string;
    hazardSource: string;
    controlLevel: string;
    controlLevelCode?: string;
    scopeType?: string;
    scopeId?: string | null;
    title: string;
    description: string;
    responsibleParty: string;
    responsibleRole?: string;
    targetTimeline: string;
    dueDateAuto?: string | null;
    estimatedCost: string;
    riskReductionPercent: number;
    alarpImpact: string;
    status: string;
    statusCode?: string;
    approvedByRole?: string | null;
    approvedAt?: string | null;
    referenceStandard: string;
    initialRiskScore: string;
    residualRiskScore: string;
    disproportionFactor: string;
    aiRationale: string;
    sourceAssessmentId?: string | null;
    jobId?: string | null;
    factorResultId?: number | null;
    dueDate?: string | null;
    completedAt?: string | null;
    isDemo?: boolean;
    createdAt: string;
  }>;
  assessments: any[];
  workers: any[];
  harmfulAgents?: HarmfulAgentItem[];
  jhaForms?: JhaFormRecord[];
  exposureComplexes?: ExposureComplexItem[];
  exposureUnits?: ExposureUnitItem[];
  exposureJobs?: ExposureJobItem[];
  referenceValues?: ReferenceValueEntry[];
  nioshReferenceTables?: NioshReferenceTableRecord[];
}

export const DEFAULT_REFERENCE_VALUES: ReferenceValueEntry[] = [
  {
    id: 'vib-hav',
    category: 'vibration',
    factorType: 'HAV',
    title: 'ارتعاش دست-بازو (Hand-Arm Vibration — A(8))',
    actionLimit: null,
    oel: null,
    unit: 'm/s²',
    source: 'تأییدنشده (خارج از کتاب) — نیازمند ثبت مقدار مرجع توسط مدیر سامانه',
    approvedDate: '',
    approvedBy: '',
    status: 'unverified',
    notes: 'حد اقدام (AL) و حد مجاز مواجهه شغلی (OEL) باید توسط مدیر سامانه از استاندارد مرجع معتبر (مانند حدود تماس کشوری / ISO 5349) ثبت و تأیید شود.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
  {
    id: 'vib-wbv',
    category: 'vibration',
    factorType: 'WBV',
    title: 'ارتعاش تمام بدن (Whole-Body Vibration — A(8))',
    actionLimit: null,
    oel: null,
    unit: 'm/s²',
    source: 'تأییدنشده (خارج از کتاب) — نیازمند ثبت مقدار مرجع توسط مدیر سامانه',
    approvedDate: '',
    approvedBy: '',
    status: 'unverified',
    notes: 'حد اقدام (AL) و حد مجاز مواجهه شغلی (OEL) باید توسط مدیر سامانه از استاندارد مرجع معتبر (مانند حدود تماس کشوری / ISO 2631) ثبت و تأیید شود.',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  },
];

// System functional sections including the new HRA Flowchart & Organizational Chart
export const ALL_SECTIONS = [
  { id: 'dashboard', title: 'داشبورد فرماندهی', icon: 'LayoutDashboard', desc: 'مشاهده شاخص‌های کلیدی و خلاصه‌های مدیریتی' },
  { id: 'hra-flowchart', title: 'چرخه ارزیابی HRA و چارت سازمانی', icon: 'GitMerge', desc: 'اجرای گام‌به‌گام فلوچارت ارزیابی، مدیریت واحدها، مشاغل، فعالیت‌ها و گروه‌های مواجهه (SEG)' },
  { id: 'corrective-actions', title: 'اقدامات اصلاحی (کتاب مرجع)', icon: 'Wrench', desc: 'برنامه اقدامات اصلاحی بر اساس ۱۶ فصل کتاب دکتر جهانگیری' },
  { id: 'petrochem-cohra', title: 'کاربرگ جامع COHRA', icon: 'FileText', desc: 'کاربرگ رسمی ۵ حیطه خطرات و محاسبه تراز ریسک' },
  { id: 'ergonomics', title: 'ارزیابی ارگونومی', icon: 'Activity', desc: 'معادله نایوش، REBA، RULA و QEC' },
  { id: 'chemical', title: 'ریسک شیمیایی', icon: 'FlaskConical', desc: 'مدل سرطان EPA IRIS، متد سنگاپور و COSHH' },
  { id: 'physical', title: 'ریسک فیزیکی', icon: 'Volume2', desc: 'صدای صنعتی، WBGT تنش حرارتی و ارتعاش' },
  { id: 'occupational-health', title: 'طب کار و شاغلین', icon: 'Stethoscope', desc: 'پرونده سلامت، ادیومتری شنوایی، اسپیرومتری و ماده ۹۲' },
  { id: 'ai-modules', title: 'هوش مصنوعی Petro-HRA', icon: 'Sparkles', desc: 'پیش‌بینی خطای انسانی، استنتاج فازی و شبیه‌سازها' },
  { id: 'encyclopedia', title: 'دانشنامه ۱۶ فصل', icon: 'BookOpen', desc: 'متن کامل کتاب مرجع دکتر مهدی جهانگیری' },
  { id: 'psychosocial', title: 'عوامل روانی-اجتماعی', icon: 'BrainCircuit', desc: 'استرس شغلی HSE-MS و فرسودگی Maslach' },
  { id: 'biological', title: 'عوامل بیولوژیکی', icon: 'ShieldAlert', desc: 'پایش لژیونلا و مخاطرات بیولوژیک آب و پساب' },
  { id: 'comprehensive', title: 'مدل‌های جامع و ALARP', icon: 'Layers', desc: 'تحلیل پاپیونی و سطوح پذیرش ALARP' },
  { id: 'analytics', title: 'گزارش‌های مدیریتی', icon: 'BarChart3', desc: 'داشبورد مدیریتی، نمودارها و ماتریس آماری ارزیابی‌ها' },
  { id: 'user-management', title: 'مدیریت کاربران و نقش‌ها', icon: 'Users', desc: 'تعریف نقش، سطوح دسترسی و مدیریت کاربران سیستم' },
  { id: 'rag-assistant', title: 'دستیار RAG کتاب دکتر جهانگیری', icon: 'Sparkles', desc: 'موتور هوشمند جستجو و پرسش و پاسخ تحلیلی مبتنی بر ۱۶ فصل کتاب مرجع' },
  { id: 'harmful-agents', title: 'بانک و فرم عوامل زیان‌آور ۵ دسته کلی', icon: 'Database', desc: 'ثبت، ویرایش و مدیریت کاتالوگ عوامل زیان‌آور شیمیایی، فیزیکی، ارگونومیکی، بیولوژیکی و روانی' },
  { id: 'jha-analysis', title: 'ارزیابی ریسک و کاربرگ رسمی JHA', icon: 'FileText', desc: 'شناسایی خطرات و ارزیابی ریسک به روش JHA به تفکیک وظایف شغل و گروه مواجهه (SEG) هر وظیفه' },
  { id: 'job-exposure-management', title: 'مدیریت مواجهه مشاغل', icon: 'Factory', desc: 'تعریف مجتمع، واحد و شغل و ثبت مشخصات مواجهه' },
];

export const ALL_TAB_IDS = ALL_SECTIONS.map(s => s.id);

// Pre-seeded standard enterprise roles
export const DEFAULT_ROLES = [
  {
    id: 1,
    key: 'admin',
    title: 'مدیر ارشد سیستم (Admin)',
    description: 'دسترسی کامل و تام به تمام بخش‌های سامانه، فلوچارت فرآیندی، ساختار سازمانی و کاربران',
    allowedTabs: ALL_TAB_IDS,
    permissions: ['all_access', 'manage_users', 'manage_roles', 'approve_records', 'delete_records', 'change_any_password'],
    isSystem: true,
    createdAt: new Date().toISOString()
  },
  {
    id: 2,
    key: 'hse_manager',
    title: 'رئیس امور HSE',
    description: 'مشاهده گزارش‌های کلان، فلوچارت فرآیندی، تصویب کارنامه‌های COHRA و اقدامات اصلاحی',
    allowedTabs: ['dashboard', 'hra-flowchart', 'job-exposure-management', 'harmful-agents', 'jha-analysis', 'corrective-actions', 'petrochem-cohra', 'analytics', 'encyclopedia', 'comprehensive'],
    permissions: ['view_dashboard', 'approve_cohra', 'manage_corrective_actions', 'view_reports'],
    isSystem: true,
    createdAt: new Date().toISOString()
  },
  {
    id: 3,
    key: 'occupational_hygienist',
    title: 'ارزیاب بهداشت حرفه‌ای',
    description: 'مدیریت پرونده‌های فلوچارت HRA، ثبت مشاغل و SEG، اندازه‌گیری و اجرای توصیه‌های هوش مصنوعی',
    allowedTabs: ['dashboard', 'hra-flowchart', 'job-exposure-management', 'harmful-agents', 'jha-analysis', 'corrective-actions', 'petrochem-cohra', 'ergonomics', 'chemical', 'physical', 'biological', 'psychosocial', 'ai-modules', 'encyclopedia'],
    permissions: ['create_assessment', 'edit_assessment', 'run_ai_models', 'view_workers'],
    isSystem: true,
    createdAt: new Date().toISOString()
  },
  {
    id: 4,
    key: 'occupational_physician',
    title: 'پزشک معتمد طب کار',
    description: 'دسترسی به پرونده‌های بالینی، ادیومتری، اسپیرومتری و صدور گواهی تناسب ماده ۹۲',
    allowedTabs: ['dashboard', 'hra-flowchart', 'occupational-health', 'petrochem-cohra', 'ai-modules', 'encyclopedia'],
    permissions: ['view_medical_dossier', 'edit_audiogram', 'issue_fitness_certificate'],
    isSystem: true,
    createdAt: new Date().toISOString()
  },
  {
    id: 5,
    key: 'unit_supervisor',
    title: 'سرپرست واحد عملیاتی',
    description: 'مشاهده ارزیابی‌های ریسک و وضعیت اقدامات اصلاحی واحد تحت سرپرستی',
    allowedTabs: ['dashboard', 'hra-flowchart', 'job-exposure-management', 'corrective-actions', 'petrochem-cohra', 'encyclopedia'],
    permissions: ['view_unit_risks', 'confirm_controls'],
    isSystem: true,
    createdAt: new Date().toISOString()
  },
  {
    id: 6,
    key: 'auditor',
    title: 'ممیز و بازرس ایمنی',
    description: 'بازرسی انطباق با استانداردها و مشاهده گزارش‌های ارزیابی ریسک',
    allowedTabs: ['dashboard', 'hra-flowchart', 'job-exposure-management', 'corrective-actions', 'petrochem-cohra', 'analytics', 'encyclopedia'],
    permissions: ['view_audit_reports', 'view_cohra'],
    isSystem: true,
    createdAt: new Date().toISOString()
  }
];

// Default Organizations
export const DEFAULT_ORGANIZATIONS: OrganizationInfo[] = [
  {
    id: 'ORG-BIPC',
    name: 'پتروشیمی بندر امام خمینی (BIPC)',
    code: 'BIPC',
    industryType: 'پتروشیمی و پالایشگاه',
    description: 'مجتمع پتروشیمی بندر امام خمینی شامل شرکت‌های فرآورش، بسپاران، کیمیا، آب‌نیرو و خوارزمی و واحدهای الفین، آروماتیک، کلرآلکالی و پلی‌اتیلن سنگین در منطقه ویژه اقتصادی پتروشیمی',
    docPrefix: 'BIPC-HRA',
    isDefault: true,
    hsePolicy: 'کاهش حداکثری ریسک‌های بهداشت حرفه‌ای بر مبنای اصل ALARP و استانداردهای ۱۶ گانه مرجع'
  },
  {
    id: 'ORG-TORC',
    name: 'شرکت پالایش نفت تهران',
    code: 'TORC',
    industryType: 'پالایشگاه نفت خام',
    description: 'پالایشگاه نفت تهران با ظرفیت پالایش ۲۵۰ هزار بشکه در روز شامل واحدهای تقطیر، تبدیل کاتالیستی، ایزومریزاسیون و هیدروتریتینگ',
    docPrefix: 'TORC-HRA',
    isDefault: false,
    hsePolicy: 'مدیریت مواجهه شغلی با بنزن و هیدروکربن‌ها طبق OEL کشوری و الزامات ایمنی فرآیند'
  },
  {
    id: 'ORG-KSC',
    name: 'شرکت فولاد خوزستان',
    code: 'KSC',
    industryType: 'صنایع فولاد و ذوب فلزات',
    description: 'مجتمع بزرگ تولید شمش، اسلب و بیلت فولادی شامل واحدهای احیای مستقیم مگامدول، کوره‌های قوس الکتریکی و ریخته‌گری مداوم',
    docPrefix: 'KSC-HRA',
    isDefault: false,
    hsePolicy: 'کنترل تنش حرارتی WBGT، ذرات و سیلیس و گازهای احتراقی کوره'
  },
  {
    id: 'ORG-PARS',
    name: 'شرکت پتروشیمی پارس',
    code: 'PARS',
    industryType: 'پتروشیمی و گاز',
    description: 'تولیدکننده استایرن منومر، اتیل‌بنزن، پروپان و بوتان در منطقه ویژه اقتصادی انرژی پارس (عسلویه)',
    docPrefix: 'PARS-HRA',
    isDefault: false,
    hsePolicy: 'پایش دوره‌ای آلاینده‌های فرار و استقرار سیستم‌های نمونه‌گیری بسته'
  },
  {
    id: 'ORG-AUTO',
    name: 'گروه صنعتی خودروسازی',
    code: 'AUTO',
    industryType: 'صنایع خودروسازی و قطعه‌سازی',
    description: 'خطوط پرس سنگین، رباتیک بدنه، رنگ الکترواستاتیک و مونتاژ نهایی خودرو',
    docPrefix: 'AUTO-HRA',
    isDefault: false,
    hsePolicy: 'پیشگیری از اختلالات اسکلتی-عضلانی با معادله نایوش، RULA و ارزیابی ارگونومی'
  }
];

// Default Units / Departments
export const DEFAULT_DEPARTMENTS: DepartmentItem[] = [
  {
    id: 'DEP-OLEFIN',
    organizationId: 'ORG-BIPC',
    name: 'واحد الفین (Olefin Plant)',
    code: 'OLF-100',
    supervisor: 'مهندس رضایی',
    location: 'شرکت فرآورش بندرامام - سایت ۳',
    employeeCount: 145,
    description: 'شکست حرارتی هیدروکربن‌های سبک و تولید اتیلن و پروپیلن پلیمری',
    createdAt: new Date().toISOString()
  },
  {
    id: 'DEP-AROMATIC',
    organizationId: 'ORG-BIPC',
    name: 'واحد آروماتیک (Aromatics Plant)',
    code: 'ARO-200',
    supervisor: 'مهندس مهدوی',
    location: 'شرکت فرآورش بندرامام - سایت ۲',
    employeeCount: 110,
    description: 'تولید بنزن، تولوئن و مخلوط زایلن‌ها با ریفرمینگ کاتالیستی نفتا',
    createdAt: new Date().toISOString()
  },
  {
    id: 'DEP-CHLOR',
    organizationId: 'ORG-BIPC',
    name: 'واحد کلرآلکالی (Chlor-Alkali)',
    code: 'CHL-300',
    supervisor: 'مهندس قاسمی',
    location: 'شرکت کیمیا بندرامام - فاز ۱',
    employeeCount: 95,
    description: 'تولید گاز کلر مایع، سود پرک هیدروکسید سدیم و اسید کلریدریک',
    createdAt: new Date().toISOString()
  },
  {
    id: 'DEP-HDPE',
    organizationId: 'ORG-BIPC',
    name: 'واحد پلی‌اتیلن سنگین (HDPE)',
    code: 'POL-400',
    supervisor: 'مهندس احمدی',
    location: 'شرکت بسپاران بندرامام',
    employeeCount: 130,
    description: 'پلیمریزاسیون اتیلن فاز دوغابی و اکستروژن و بسته‌بندی گرانول',
    createdAt: new Date().toISOString()
  },
  {
    id: 'DEP-MAINT',
    organizationId: 'ORG-BIPC',
    name: 'تعمیرات مرکزی و نگهداری (Maintenance)',
    code: 'MNT-500',
    supervisor: 'مهندس کریمی',
    location: 'شرکت خوارزمی بندرامام - کارگاه مرکزی',
    employeeCount: 180,
    description: 'اورهال و تعمیرات تخصصی کمپرسورها، پمپ‌های فرآیندی و مبدل‌ها',
    createdAt: new Date().toISOString()
  },
  {
    id: 'DEP-LAB',
    organizationId: 'ORG-BIPC',
    name: 'آزمایشگاه مرکزی کنترل کیفیت (QC Lab)',
    code: 'LAB-600',
    supervisor: 'دکتر بهمنی',
    location: 'ساختمان آزمایشگاه‌های مرکزی BIPC',
    employeeCount: 65,
    description: 'آنالیز گاز کروماتوگرافی GC، اسپکترومتری و کنترل خلوص مواد پتروشیمی',
    createdAt: new Date().toISOString()
  },
  {
    id: 'DEP-HSE',
    organizationId: 'ORG-BIPC',
    name: 'اداره بهداشت حرفه‌ای و محیط زیست (HSE)',
    code: 'HSE-700',
    supervisor: 'مهندس علیزاده',
    location: 'ساختمان مرکزی HSE مجتمع',
    employeeCount: 42,
    description: 'پایش مستمر عوامل زیان‌آور محیط کار، ارزیابی ریسک HRA و طب کار',
    createdAt: new Date().toISOString()
  }
];

// Default Job Positions
export const DEFAULT_JOBS: JobPositionItem[] = [
  {
    id: 'JOB-OLEFIN-OP',
    departmentId: 'DEP-OLEFIN',
    departmentName: 'واحد الفین (Olefin Plant)',
    title: 'اپراتور محوطه سایت کوره و تفکیک الفین',
    code: 'OP-OLF-01',
    shiftType: 'نوبت‌کاری ۱۲ ساعته (۴ شیفت)',
    workerCount: 32,
    description: 'سرکشی دوره‌ای کوره‌های پیرولیز، پایش نشتی ولوها و روانکاری پمپ‌ها',
    createdAt: new Date().toISOString()
  },
  {
    id: 'JOB-AROMATIC-SMP',
    departmentId: 'DEP-AROMATIC',
    departmentName: 'واحد آروماتیک (Aromatics Plant)',
    title: 'تکنسین نمونه‌برداری آروماتیک',
    code: 'TC-ARO-02',
    shiftType: 'نوبت‌کاری ۸ ساعته (۳ شیفت)',
    workerCount: 14,
    description: 'نمونه‌گیری دستی و بسته‌بندی نمونه‌های حاوی بنزن، تولوئن و زایلن',
    createdAt: new Date().toISOString()
  },
  {
    id: 'JOB-CHLOR-CELL',
    departmentId: 'DEP-CHLOR',
    departmentName: 'واحد کلرآلکالی (Chlor-Alkali)',
    title: 'تکنسین سالن سلول‌های الکترولیز کلر',
    code: 'TC-CHL-03',
    shiftType: 'نوبت‌کاری ۱۲ ساعته',
    workerCount: 20,
    description: 'پایش سل‌های غشایی، تست نشتی کلر و تعویض اندها و کاتدهای مستهلک',
    createdAt: new Date().toISOString()
  },
  {
    id: 'JOB-POLY-PACK',
    departmentId: 'DEP-HDPE',
    departmentName: 'واحد پلی‌اتیلن سنگین (HDPE)',
    title: 'متصدی بسته‌بندی و بارگیری پالت پلیمر',
    code: 'OP-PKG-04',
    shiftType: 'روزکار با اضافه کار ادواری',
    workerCount: 26,
    description: 'چیدمان کیسه‌های ۲۵ کیلوگرمی، شیرینگ پالت‌ها و اپراتوری لیفتراک',
    createdAt: new Date().toISOString()
  },
  {
    id: 'JOB-PUMP-MECH',
    departmentId: 'DEP-MAINT',
    departmentName: 'تعمیرات مرکزی و نگهداری (Maintenance)',
    title: 'مکانیک تجهیزات دوار و پمپ‌های فرآیندی',
    code: 'MC-PMP-05',
    shiftType: 'روزکار ثابت با کشیک اضطراری',
    workerCount: 38,
    description: 'تعمیرات پمپ‌های سانتریفیوژ، بالانس روتور و سنگ‌زنی قطعات فلزی',
    createdAt: new Date().toISOString()
  },
  {
    id: 'JOB-LAB-ANAL',
    departmentId: 'DEP-LAB',
    departmentName: 'آزمایشگاه مرکزی کنترل کیفیت (QC Lab)',
    title: 'کارشناس آنالیز دستگاهی و کروماتوگرافی',
    code: 'CH-LAB-06',
    shiftType: 'نوبت‌کاری ۸ ساعته',
    workerCount: 18,
    description: 'تزریق نمونه‌های فرار شیمیایی به دستگاه GC و کار با معرف‌های سمی',
    createdAt: new Date().toISOString()
  },
  {
    id: 'JOB-HSE-INSP',
    departmentId: 'DEP-HSE',
    departmentName: 'اداره بهداشت حرفه‌ای و محیط زیست (HSE)',
    title: 'کارشناس بازرسی و ارزیابی بهداشت حرفه‌ای',
    code: 'HS-INP-07',
    shiftType: 'روزکار تخصصی',
    workerCount: 12,
    description: 'نمونه‌برداری آلاینده‌های هوا، صداسنجی، ارزیابی ارگونومی و بررسی فلوچارت HRA',
    createdAt: new Date().toISOString()
  }
];

// Default Job Activities (Tasks with per-task SEG Assignment)
export const DEFAULT_ACTIVITIES: JobActivityItem[] = [
  {
    id: 'ACT-OLEFIN-ADMIN',
    jobId: 'JOB-OLEFIN-OP',
    jobTitle: 'اپراتور محوطه سایت کوره و تفکیک الفین',
    departmentId: 'DEP-OLEFIN',
    name: '۱- انجام امور ثبت گزارش‌های شیفت و مانیتورینگ در ایستگاه کاری',
    taskType: 'روتین',
    segId: 'SEG-01-CTL',
    segCode: 'SEG-OLF-CTL',
    segName: 'گروه مواجهه ایستگاه کنترل و ثبت گزارش الفین',
    frequency: 'روزانه',
    durationMinutes: 180,
    description: 'ثبت لاگ‌شیت‌های دیجیتال، بررسی آلارم‌ها و کار با نمایشگرهای اتاق کنترل',
    createdAt: new Date().toISOString()
  },
  {
    id: 'ACT-OLEFIN-ROUND',
    jobId: 'JOB-OLEFIN-OP',
    jobTitle: 'اپراتور محوطه سایت کوره و تفکیک الفین',
    departmentId: 'DEP-OLEFIN',
    name: '۲- حضور در سایت و بازرسی چشمی گیج‌های فشار کوره الفین',
    taskType: 'روتین',
    segId: 'SEG-01',
    segCode: 'SEG-OLF-NOISE',
    segName: 'اپراتورهای نوبت‌کار سایت الفین (مواجهه صدا و گرما)',
    frequency: 'روزانه',
    durationMinutes: 240,
    description: 'گشت‌زنی در کنار کوره شکست حرارتی با مواجهه حرارت تشعشعی و صدا',
    createdAt: new Date().toISOString()
  },
  {
    id: 'ACT-AROMATIC-SAMP',
    jobId: 'JOB-AROMATIC-SMP',
    jobTitle: 'تکنسین نمونه‌برداری آروماتیک',
    departmentId: 'DEP-AROMATIC',
    name: 'نمونه‌برداری دستی از ولوهای خطوط بنزن، تولوئن و زایلن',
    taskType: 'روتین',
    segId: 'SEG-02',
    segCode: 'SEG-ARO-BENZENE',
    segName: 'تکنسین‌های نمونه‌برداری آروماتیک (مواجهه با بنزن)',
    frequency: 'روزانه',
    durationMinutes: 180,
    description: 'باز کردن شیرهای نمونه‌گیری خطی و پر کردن بطری‌های آزمایشگاهی',
    createdAt: new Date().toISOString()
  },
  {
    id: 'ACT-CHLOR-INSPECT',
    jobId: 'JOB-CHLOR-CELL',
    jobTitle: 'تکنسین سالن سلول‌های الکترولیز کلر',
    departmentId: 'DEP-CHLOR',
    name: 'کنترل سل‌های غشایی و شناسایی نقاط نشت گاز کلر با آمونیاک',
    taskType: 'روتین',
    segId: 'SEG-03',
    segCode: 'SEG-CHL-GAS',
    segName: 'تکنسین‌های سالن سلول الکترولیز کلر',
    frequency: 'مداوم',
    durationMinutes: 300,
    description: 'مواجهه بالقوه با نشتی گاز کلر و میدان مغناطیسی جریان بالای الکترولیز',
    createdAt: new Date().toISOString()
  },
  {
    id: 'ACT-POLY-LIFT',
    jobId: 'JOB-POLY-PACK',
    jobTitle: 'متصدی بسته‌بندی و بارگیری پالت پلیمر',
    departmentId: 'DEP-HDPE',
    name: 'بارگیری، جابجایی و بلند کردن دستی کیسه‌های ۲۵ کیلویی رزین به روی پالت',
    taskType: 'روتین',
    segId: 'SEG-04',
    segCode: 'SEG-HDPE-LIFT',
    segName: 'کارگران خط بسته‌بندی و پالت‌چینی پلیمر',
    frequency: 'مداوم',
    durationMinutes: 280,
    description: 'بلند کردن تکراری و پرتاب کیسه‌ها از روی کانوایر با خم شدن مکرر کمر',
    createdAt: new Date().toISOString()
  },
  {
    id: 'ACT-MECH-OVERHAUL',
    jobId: 'JOB-PUMP-MECH',
    jobTitle: 'مکانیک تجهیزات دوار و پمپ‌های فرآیندی',
    departmentId: 'DEP-MAINT',
    name: 'سنگ‌زنی، آچارکشی و سنگین‌کاری دمونتاژ ایمپلر پمپ‌ها در کارگاه',
    taskType: 'غیرروتین',
    segId: 'SEG-05',
    segCode: 'SEG-MNT-VIB',
    segName: 'مکانیک‌های تجهیزات دوار کارگاه مرکزی',
    frequency: 'روزانه',
    durationMinutes: 260,
    description: 'کار با فرز سنگ‌زنی دستی، آچار بوکس سنگین بادی و مواجهه با ارتعاش و صدای ۹۴ دسی‌بل',
    createdAt: new Date().toISOString()
  },
  {
    id: 'ACT-LAB-EXTRACT',
    jobId: 'JOB-LAB-ANAL',
    jobTitle: 'کارشناس آنالیز دستگاهی و کروماتوگرافی',
    departmentId: 'DEP-LAB',
    name: 'آماده‌سازی نمونه‌های آلی و استخراج فاز جامد زیر هود',
    taskType: 'روتین',
    segId: 'SEG-02',
    segCode: 'SEG-ARO-BENZENE',
    segName: 'تکنسین‌های نمونه‌برداری آروماتیک (مواجهه با بنزن)',
    frequency: 'روزانه',
    durationMinutes: 200,
    description: 'پیپت کردن حلال‌های فرار و تزریق به هود شیمیایی',
    createdAt: new Date().toISOString()
  }
];

// Default Similar Exposure Groups (SEGs)
export const DEFAULT_SEGS: SimilarExposureGroupItem[] = [
  {
    id: 'SEG-01-CTL',
    code: 'SEG-OLF-CTL',
    name: 'گروه مواجهه ایستگاه کنترل و ثبت گزارش الفین',
    departmentId: 'DEP-OLEFIN',
    departmentName: 'واحد الفین (Olefin Plant)',
    jobIds: ['JOB-OLEFIN-OP'],
    jobTitles: ['اپراتور محوطه سایت کوره و تفکیک الفین'],
    memberCount: 16,
    identifiedHazards: ['ارگونومی کار با رایانه', 'روشنایی اتاق کنترل', 'استرس و بار کاری ذهنی', 'ریزگرد محیطی'],
    description: 'گروه مواجهه اختصاصی اپراتورها در ساعات انجام امور ثبت گزارش، مانیتورینگ و کار اداری ایستگاه کنترل.',
    createdAt: new Date().toISOString()
  },
  {
    id: 'SEG-01',
    code: 'SEG-OLF-NOISE',
    name: 'اپراتورهای نوبت‌کار سایت الفین (مواجهه صدا و گرما)',
    departmentId: 'DEP-OLEFIN',
    departmentName: 'واحد الفین (Olefin Plant)',
    jobIds: ['JOB-OLEFIN-OP'],
    jobTitles: ['اپراتور محوطه سایت کوره و تفکیک الفین'],
    memberCount: 32,
    identifiedHazards: ['صدای صنعتی بالای ۸۵ دسی‌بل', 'تنش حرارتی در فصول گرم', 'گاز متان و اتیلن'],
    description: 'گروه اپراتورهای سایت که پروفایل مواجهه یکسانی با توربوکمپرسورها و گرمای کوره دارند.',
    createdAt: new Date().toISOString()
  },
  {
    id: 'SEG-02',
    code: 'SEG-ARO-BENZENE',
    name: 'تکنسین‌های نمونه‌برداری آروماتیک (مواجهه با بنزن)',
    departmentId: 'DEP-AROMATIC',
    departmentName: 'واحد آروماتیک (Aromatics Plant)',
    jobIds: ['JOB-AROMATIC-SMP'],
    jobTitles: ['تکنسین نمونه‌برداری آروماتیک'],
    memberCount: 14,
    identifiedHazards: ['بخارات بنزن (سرطان‌زای قطعی گروه ۱)', 'تولوئن', 'زایلن مخلوط'],
    description: 'گروه تکنسین‌هایی که در حین نمونه‌برداری روزانه، بالاترین پتانسیل استنشاق و تماس پوستی با ترکیبات بنزن را دارند.',
    createdAt: new Date().toISOString()
  },
  {
    id: 'SEG-03',
    code: 'SEG-CHL-GAS',
    name: 'تکنسین‌های سالن سلول الکترولیز کلر',
    departmentId: 'DEP-CHLOR',
    departmentName: 'واحد کلرآلکالی (Chlor-Alkali)',
    jobIds: ['JOB-CHLOR-CELL'],
    jobTitles: ['تکنسین سالن سلول‌های الکترولیز کلر'],
    memberCount: 20,
    identifiedHazards: ['گاز کلر هوابرد', 'هیدروکسید سدیم خورنده', 'میدان مغناطیسی DC'],
    description: 'پرسنل مستقر در سالن الکترولیز با احتمال مواجهه ناگهانی یا تدریجی با کلر.',
    createdAt: new Date().toISOString()
  },
  {
    id: 'SEG-04',
    code: 'SEG-HDPE-LIFT',
    name: 'کارگران خط بسته‌بندی و پالت‌چینی پلیمر',
    departmentId: 'DEP-HDPE',
    departmentName: 'واحد پلی‌اتیلن سنگین (HDPE)',
    jobIds: ['JOB-POLY-PACK'],
    jobTitles: ['متصدی بسته‌بندی و بارگیری پالت پلیمر'],
    memberCount: 26,
    identifiedHazards: ['بلند کردن دستی کیسه ۲۵ کیلوگرمی', 'حرکات تکراری دست', 'غبار معلق پودر پلیمر'],
    description: 'کارگران خط انتهای بسته‌بندی با فشارهای بیومکانیکی ستون فقرات و ریسک آسیب L5/S1.',
    createdAt: new Date().toISOString()
  },
  {
    id: 'SEG-05',
    code: 'SEG-MNT-VIB',
    name: 'مکانیک‌های تجهیزات دوار کارگاه مرکزی',
    departmentId: 'DEP-MAINT',
    departmentName: 'تعمیرات مرکزی و نگهداری (Maintenance)',
    jobIds: ['JOB-PUMP-MECH'],
    jobTitles: ['مکانیک تجهیزات دوار و پمپ‌های فرآیندی'],
    memberCount: 38,
    identifiedHazards: ['ارتعاش دست و بازو', 'صدای سنگ‌زنی و چکش‌کاری', 'وضعیت نامناسب بدنی REBA'],
    description: 'پرسنل تعمیرات ماشین‌آلات صنعتی با فعالیت‌های مکانیکی سنگین و ارتعاش فرز.',
    createdAt: new Date().toISOString()
  }
];

// Default Workflow Cases strictly mapped to the Flowchart logic
export const DEFAULT_WORKFLOW_CASES: HraWorkflowCase[] = [
  {
    id: 'CASE-BIPC-001',
    caseNumber: 'HRA-2026-001',
    title: 'ارزیابی ریسک مواجهه با بنزن در شیرهای نمونه‌گیری واحد آروماتیک',
    currentStep: 'step10_ai_recommendation',
    status: 'need_controls',
    organization: {
      orgId: 'ORG-BIPC',
      orgName: 'شرکت صنایع پتروشیمی بندرامام (BIPC)',
      departmentId: 'DEP-AROMATIC',
      departmentName: 'واحد آروماتیک (Aromatics Plant)',
      jobId: 'JOB-AROMATIC-SMP',
      jobTitle: 'تکنسین نمونه‌برداری آروماتیک',
      shiftType: 'نوبت‌کاری ۸ ساعته',
      workersCount: 14
    },
    activitiesAndSeg: {
      activityId: 'ACT-AROMATIC-SAMP',
      activityName: 'نمونه‌برداری دستی از ولوهای خطوط بنزن، تولوئن و زایلن',
      segId: 'SEG-02',
      segCode: 'SEG-ARO-BENZENE',
      segName: 'تکنسین‌های نمونه‌برداری آروماتیک (مواجهه با بنزن)',
      similarExposedWorkers: 14,
      routineness: 'روتین'
    },
    identifiedHazards: {
      category: 'chemical',
      hazardName: 'بخارات بنزن (Benzene Vapor - CAS: 71-43-2)',
      hazardSources: 'باز کردن سپتوم شیرهای خطی بدون محفظه هدر برگشتی',
      exposureRoute: 'تنفسی'
    },
    selectedMethod: {
      methodId: 'ch5_epa_cancer',
      methodName: 'ارزیابی کمی ریسک سرطان و نسبت خطر EPA IRIS',
      referenceChapter: 5,
      chapterTitle: 'فصل ۵ کتاب دکتر جهانگیری: ارزیابی کمی ریسک سرطان EPA IRIS',
      evaluationStandard: 'کتاب دکتر جهانگیری و راهنمای ارزیابی ریسک سرطان EPA-IRIS'
    },
    dataAndMeasurements: {
      measuredValue: '1.85',
      unit: 'ppm (TWA 8hr)',
      oelStandardLimit: '0.5 ppm (حد مجاز کشوری وزارت بهداشت)',
      measurementDevice: 'پمپ نمونه‌برداری فردی SKC و جاذب زغال فعال چوب نارگیل',
      measurementDate: '۱۴۰۵/۰۷/۱۰',
      existingControls: ['ماسک نیم‌صورت کارتریج‌دار کارتریج ارگانیک ۶۰۰۱', 'آموزش بهداشت کار'],
      controlEffectivenessScore: 35
    },
    dataCompleteness: {
      isComplete: true
    },
    riskCalculation: {
      score: '2.86e-5 (ریسک سرطان سالیانه)',
      riskLevel: 'بسیار بالا',
      alarpZone: 'غیرقابل تحمل',
      priorityRank: 'اولویت ۱ (فوری)',
      isControlEffective: false,
      isRiskAcceptable: false,
      calculatedAt: '۱۴۰۵/۰۷/۱۵'
    },
    aiAssistance: {
      generatedAt: '۱۴۰۵/۰۷/۱۶',
      recommendedActions: [
        {
          level: 'کنترل‌های مهندسی و فنی (Engineering)',
          actionTitle: 'نصب شیرهای نمونه‌گیری حلقه بسته سپتوم‌دار (Closed-Loop Needle Sampler)',
          description: 'جایگزینی درگاه‌های باز با ماژول نمونه‌گیری بسته به همراه هدر تخلیه بخارات اضافی به شبکه فلر صنعتی.',
          expectedRiskReductionPercent: 95,
          disproportionRatio: '3.8 : 1 (توجیه کامل مطابق با اصل ALARP)',
          standardReference: 'فصل ۵ کتاب دکتر جهانگیری و استاندارد BIPC-PR-03-10'
        },
        {
          level: 'کنترل‌های مدیریتی و اجرایی (Administrative)',
          actionTitle: 'اجرای برنامه پایش بیولوژیکی ترانس‌مترانس موکونیک اسید ادرار (t,t-MA)',
          description: 'انجام آزمایش بیومارکر در پایان شیفت کاری به صورت فصلی برای کلیه اعضای SEG-02.',
          expectedRiskReductionPercent: 70,
          disproportionRatio: '1.6 : 1',
          standardReference: 'فصل ۱ کتاب دکتر جهانگیری و پروتکل ACGIH BEI'
        }
      ],
      modelRationale: 'بر اساس مدل استنتاج ۱۶ فصل و شیب سرطان‌زایی بنزن، ماسک تنفسی به دلیل فاکتور حفاظت APF محدود در آب و هوای شرجی جنوب ناکافی بوده و تنها کنترل مهندسی مسیر بسته سطح ریسک را به زیر تراز De Minimis می‌رساند.'
    },
    history: [
      { step: 'تعریف سازمان، واحد و شغل', timestamp: '۱۴۰۵/۰۷/۰۱', user: 'admin', actionNote: 'ثبت اطلاعات سازمان و شغل تکنسین نمونه‌برداری' },
      { step: 'ثبت فعالیت‌ها و SEG', timestamp: '۱۴۰۵/۰۷/۰۲', user: 'hygienist', actionNote: 'تخصیص به گروه مواجهه مشابه SEG-02' },
      { step: 'شناسایی عامل زیان‌آور', timestamp: '۱۴۰۵/۰۷/۰۳', user: 'hygienist', actionNote: 'ثبت بنزن و ترکیبات آروماتیک' },
      { step: 'انتخاب روش ارزیابی', timestamp: '۱۴۰۵/۰۷/۰۴', user: 'hygienist', actionNote: 'انتخاب روش EPA IRIS فصل ۵ کتاب دکتر جهانگیری' },
      { step: 'ثبت داده‌ها و کنترل‌ها', timestamp: '۱۴۰۵/۰۷/۱۱', user: 'hygienist', actionNote: 'غلظت ۱.۸۵ پی‌پی‌ام ثبت گردید' },
      { step: 'محاسبه سطح ریسک', timestamp: '۱۴۰۵/۰۷/۱۵', user: 'hygienist', actionNote: 'ریسک بسیار بالا و غیرقابل قبول ارزیابی شد' },
      { step: 'پیشنهاد هوش مصنوعی', timestamp: '۱۴۰۵/۰۷/۱۶', user: 'system_ai', actionNote: 'تولید خودکار پیشنهادات اصلاحی مهندسی توسط هوش مصنوعی آفلاین' }
    ],
    createdAt: '۱۴۰۵/۰۷/۰۱',
    updatedAt: new Date().toISOString()
  },
  {
    id: 'CASE-BIPC-002',
    caseNumber: 'HRA-2026-002',
    title: 'ارزیابی ریسک ارگونومی بلند کردن کیسه‌های پلیمر در خط بسته‌بندی HDPE',
    currentStep: 'step12_action_assignment',
    status: 'in_execution',
    organization: {
      orgId: 'ORG-BIPC',
      orgName: 'شرکت صنایع پتروشیمی بندرامام (BIPC)',
      departmentId: 'DEP-HDPE',
      departmentName: 'واحد پلی‌اتیلن سنگین (HDPE)',
      jobId: 'JOB-POLY-PACK',
      jobTitle: 'متصدی بسته‌بندی و بارگیری پالت پلیمر',
      shiftType: 'روزکار با اضافه کار',
      workersCount: 26
    },
    activitiesAndSeg: {
      activityId: 'ACT-POLY-LIFT',
      activityName: 'بارگیری، جابجایی و بلند کردن دستی کیسه‌های ۲۵ کیلویی رزین به روی پالت',
      segId: 'SEG-04',
      segCode: 'SEG-HDPE-LIFT',
      segName: 'کارگران خط بسته‌بندی و پالت‌چینی پلیمر',
      similarExposedWorkers: 26,
      routineness: 'روتین'
    },
    identifiedHazards: {
      category: 'ergonomic',
      hazardName: 'فشار بیومکانیکی به مهره‌های کمری و حرکات مکرر',
      hazardSources: 'برداشتن دستی کیسه‌ها از ارتفاع ۵۰ سانتی‌متری کانوایر و پیچش ۶۰ درجه تنه',
      exposureRoute: 'ارگونومیک'
    },
    selectedMethod: {
      methodId: 'ch9_niosh',
      methodName: 'معادله بلند کردن بار نایوش (NIOSH Lifting Equation)',
      referenceChapter: 9,
      chapterTitle: 'فصل ۹ کتاب دکتر جهانگیری: ارزیابی ارگونومی بلند کردن بار NIOSH',
      evaluationStandard: 'استاندارد ملی INSO و معادله رسمی نایوش'
    },
    dataAndMeasurements: {
      measuredValue: 'وزن بار: 25 kg | فاصله افقی: 42 cm | زاویه پیچش: 45 درجه',
      unit: 'LI Index',
      oelStandardLimit: 'حد وزن توصیه شده RWL: 11.2 kg',
      measurementDevice: 'زاویه‌سنج دیجیتال و متر لیزری ارگونومی',
      measurementDate: '۱۴۰۵/۰۶/۲۰',
      existingControls: ['کمربند طبی کارگری', 'چرخش شیفت بین دو کارگر'],
      controlEffectivenessScore: 20
    },
    dataCompleteness: {
      isComplete: true
    },
    riskCalculation: {
      score: 'LI = 2.23 (شاخص خطر بالا)',
      riskLevel: 'بالا',
      alarpZone: 'محدوده ALARP',
      priorityRank: 'اولویت ۱ (فوری)',
      isControlEffective: false,
      isRiskAcceptable: false,
      calculatedAt: '۱۴۰۵/۰۶/۲۲'
    },
    aiAssistance: {
      generatedAt: '۱۴۰۵/۰۶/۲۳',
      recommendedActions: [
        {
          level: 'کنترل‌های مهندسی و فنی (Engineering)',
          actionTitle: 'استقرار میز بالابر هیدرولیک فنری خودتنظیم و کانوایر غلتکی زاویه‌دار',
          description: 'نصب میز بالابر که با افزایش یا کاهش وزن پالت، ارتفاع را دقیقاً در سطح زانو تا ران کارگر ثابت نگه می‌دارد.',
          expectedRiskReductionPercent: 88,
          disproportionRatio: '2.9 : 1',
          standardReference: 'فصل ۹ کتاب دکتر جهانگیری و استاندارد ISO 11228-1'
        }
      ],
      modelRationale: 'به کارگیری میز بالابر با حذف ضریب ارتفاع عمودی و ضریب مسافت، شاخص LI را از ۲.۲۳ به زیر ۰.۸ می‌رساند.'
    },
    specialistApproval: {
      specialistName: 'مهندس حسینی (کارشناس ارشد ارگونومی و بهداشت)',
      specialistLicense: 'HSE-EXP-8472',
      isApproved: true,
      approvalDate: '۱۴۰۵/۰۶/۲۵',
      technicalComments: 'اقدام مهندسی مورد تأیید است و با توجه به نرخ بالای دردهای اسکلتی-عضلانی در این واحد، در اولویت بودجه قرار گرفت.'
    },
    actionExecution: {
      assignedDepartment: 'مدیریت امور پروژه‌های مهندسی و تدارکات کالا',
      responsiblePerson: 'مهندس کریمی (سرپرست مکانیک و پروژه‌ها)',
      targetDeadline: '۱۴۰۵/۱۱/۳۰',
      allocatedBudget: '۴۵۰,۰۰۰,۰۰۰ ریال (OPEX/CAPEX محدود)',
      executionProgressPercent: 60,
      status: 'در حال اجرا'
    },
    history: [
      { step: 'تعریف سازمان، واحد و شغل', timestamp: '۱۴۰۵/۰۶/۱۵', user: 'admin', actionNote: 'ثبت اطلاعات واحد پلی‌اتیلن و شغل متصدی بسته‌بندی' },
      { step: 'ثبت داده‌ها و اندازه‌گیری', timestamp: '۱۴۰۵/۰۶/۲۱', user: 'hygienist', actionNote: 'ثبت پارامترهای بیومکانیکی نایوش' },
      { step: 'محاسبه سطح ریسک', timestamp: '۱۴۰۵/۰۶/۲۲', user: 'hygienist', actionNote: 'شاخص LI = 2.23 محاسبه شد (ریسک بالا)' },
      { step: 'پیشنهاد هوش مصنوعی', timestamp: '۱۴۰۵/۰۶/۲۳', user: 'system_ai', actionNote: 'ارائه طرح مهندسی میز بالابر هیدرولیک' },
      { step: 'تأیید کارشناس بهداشت', timestamp: '۱۴۰۵/۰۶/۲۵', user: 'hygienist', actionNote: 'طرح اصلاحی توسط کارشناس تأیید شد' },
      { step: 'تعیین مسئول و مهلت', timestamp: '۱۴۰۵/۰۶/۲۸', user: 'admin', actionNote: 'مسئول اجرا تعیین و ۶۰٪ پیشرفت فیزیکی ثبت گردید' }
    ],
    createdAt: '۱۴۰۵/۰۶/۱۵',
    updatedAt: new Date().toISOString()
  },
  {
    id: 'CASE-BIPC-003',
    caseNumber: 'HRA-2026-003',
    title: 'ارزیابی تراز صدا در اتاق مانیتورینگ و کنترل فرآیند الفین',
    currentStep: 'step9_periodic_monitoring',
    status: 'closed_monitored',
    organization: {
      orgId: 'ORG-BIPC',
      orgName: 'شرکت صنایع پتروشیمی بندرامام (BIPC)',
      departmentId: 'DEP-OLEFIN',
      departmentName: 'واحد الفین (Olefin Plant)',
      jobId: 'JOB-OLEFIN-OP',
      jobTitle: 'کارشناس کنترل فرآیند و اتاق مانیتورینگ',
      shiftType: 'نوبت‌کاری ۱۲ ساعته',
      workersCount: 16
    },
    activitiesAndSeg: {
      activityId: 'ACT-OLEFIN-ROUND',
      activityName: 'پایش مستمر پارامترهای برج‌ها و بویلرهای الفین روی نمایشگرها',
      segId: 'SEG-01',
      segCode: 'SEG-OLF-NOISE',
      segName: 'اپراتورهای اتاق کنترل الفین',
      similarExposedWorkers: 16,
      routineness: 'روتین'
    },
    identifiedHazards: {
      category: 'physical',
      hazardName: 'صدای صنعتی زمینه و فن‌های سرور روم',
      hazardSources: 'سیستم‌های تهویه مطبوع HVAC و تجهیزات پردازشی کنترلر DCS',
      exposureRoute: 'صوتی'
    },
    selectedMethod: {
      methodId: 'ch8_noise_iso',
      methodName: 'ارزیابی ریسک صدا به روش WSH سنگاپور و ISO 1999',
      referenceChapter: 8,
      chapterTitle: 'فصل ۸ کتاب دکتر جهانگیری: ارزیابی ریسک مواجهه با صدا و مدل ISO 1999',
      evaluationStandard: 'کتاب دکتر جهانگیری و حد آستانه مجاز اتاق کنترل (۶۵ dBA)'
    },
    dataAndMeasurements: {
      measuredValue: '61.4',
      unit: 'dBA (Leq 8hr)',
      oelStandardLimit: '65 dBA (حد استاندارد اتاق کنترل)',
      measurementDevice: 'صداسنج کلاس ۱ مدل Quest SoundPro',
      measurementDate: '۱۴۰۵/۰۸/۰۱',
      existingControls: ['دیواره‌های اکوستیک دوجداره', 'شیشه‌های لمینت عایق صوتی', 'سامانه تهویه کم‌صدا'],
      controlEffectivenessScore: 92
    },
    dataCompleteness: {
      isComplete: true
    },
    riskCalculation: {
      score: '61.4 dBA',
      riskLevel: 'پایین',
      alarpZone: 'قابل قبول / پذیرفتنی',
      priorityRank: 'اولویت ۳ (پایش)',
      isControlEffective: true,
      isRiskAcceptable: true,
      calculatedAt: '۱۴۰۵/۰۸/۰۲'
    },
    periodicMonitoringPlan: {
      monitoringCycleMonths: 12,
      nextMonitoringDate: '۱۴۰۶/۰۸/۰۱',
      responsiblePerson: 'کارشناس ارزیابی صدا - اداره بهداشت حرفه‌ای',
      samplingProtocol: 'صداسنجی شبکه‌ای ۵ نقطه‌ای اتاق مانیتورینگ در شرایط لود کامل واحد',
      closedBySpecialist: 'مهندس حسینی (ارزیاب بهداشت حرفه‌ای)',
      closedAt: '۱۴۰۵/۰۸/۰۲',
      closureNote: 'تراز صوتی کاملاً در محدوده سبز و استاندارد است. پرونده بسته و به چرخه پایش دوره‌ای سالیانه هدایت شد.'
    },
    history: [
      { step: 'تعریف سازمان، واحد و شغل', timestamp: '۱۴۰۵/۰۸/۰۱', user: 'admin', actionNote: 'ثبت اطلاعات اتاق کنترل الفین' },
      { step: 'ثبت داده‌ها و اندازه‌گیری', timestamp: '۱۴۰5/۰۸/۰۱', user: 'hygienist', actionNote: 'اندازه‌گیری ۶۱.۴ دسی‌بل ثبت شد' },
      { step: 'محاسبه سطح ریسک', timestamp: '۱۴۰۵/۰۸/۰۲', user: 'hygienist', actionNote: 'سطح ریسک پذیرفتنی و کنترل موثر ارزیابی شد' },
      { step: 'بستن اقدام و پایش دوره‌ای', timestamp: '۱۴۰۵/۰۸/۰۲', user: 'hygienist', actionNote: 'پرونده با موفقیت بسته شد و پایش سالیانه ثبت گردید' }
    ],
    createdAt: '۱۴۰۵/۰۸/۰۱',
    updatedAt: new Date().toISOString()
  }
];

class LocalDatabaseManager {
  private dbPath: string;
  private inMemoryDb: LocalDbSchema | null = null;

  constructor(filePath: string) {
    this.dbPath = filePath;
  }

  public isInitialized(): boolean {
    return this.inMemoryDb !== null;
  }

  // Initialize and ensure database file exists on local hard drive
  public async init(options: { skipBackgroundPostgresSync?: boolean } = {}): Promise<void> {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }

      if (!fs.existsSync(this.dbPath)) {
        console.log(`[Local Hard Drive DB] Creating initial local database at: ${this.dbPath}`);
        const initialDb = await this.buildInitialData();
        this.writeAtomicSync(initialDb);
        this.inMemoryDb = initialDb;
      } else {
        const fileContent = fs.readFileSync(this.dbPath, 'utf-8');
        try {
          this.inMemoryDb = JSON.parse(fileContent);
          console.log(`[Local Hard Drive DB] Loaded database from hard drive (${this.inMemoryDb?.users.length} users, ${this.inMemoryDb?.roles.length} roles).`);
        } catch (e) {
          console.warn('[Local Hard Drive DB] Corrupted file, re-initializing defaults:', e);
          const initialDb = await this.buildInitialData();
          this.writeAtomicSync(initialDb);
          this.inMemoryDb = initialDb;
        }
      }

      // Auto-migrate schema if collections are missing (seamless upgrade for local database file)
      if (this.inMemoryDb) {
        let changed = false;

        if (!this.inMemoryDb.organizations || this.inMemoryDb.organizations.length === 0) {
          this.inMemoryDb.organizations = DEFAULT_ORGANIZATIONS;
          changed = true;
        }
        if (!this.inMemoryDb.departments || this.inMemoryDb.departments.length === 0) {
          this.inMemoryDb.departments = DEFAULT_DEPARTMENTS;
          changed = true;
        }
        if (!this.inMemoryDb.jobs || this.inMemoryDb.jobs.length === 0) {
          this.inMemoryDb.jobs = DEFAULT_JOBS;
          changed = true;
        }
        if (!this.inMemoryDb.activities || this.inMemoryDb.activities.length === 0) {
          this.inMemoryDb.activities = DEFAULT_ACTIVITIES;
          changed = true;
        }
        if (!this.inMemoryDb.segs || this.inMemoryDb.segs.length === 0) {
          this.inMemoryDb.segs = DEFAULT_SEGS;
          changed = true;
        }
        if (!this.inMemoryDb.workflowCases || this.inMemoryDb.workflowCases.length === 0) {
          this.inMemoryDb.workflowCases = DEFAULT_WORKFLOW_CASES;
          changed = true;
        }
        if (!this.inMemoryDb.harmfulAgents || this.inMemoryDb.harmfulAgents.length === 0) {
          this.inMemoryDb.harmfulAgents = DEFAULT_HARMFUL_AGENTS;
          changed = true;
        }
        if (!this.inMemoryDb.jhaForms || this.inMemoryDb.jhaForms.length === 0) {
          this.inMemoryDb.jhaForms = DEFAULT_JHA_FORMS;
          changed = true;
        }
        if (!this.inMemoryDb.referenceValues || this.inMemoryDb.referenceValues.length === 0) {
          this.inMemoryDb.referenceValues = DEFAULT_REFERENCE_VALUES.map(rv => ({ ...rv }));
          changed = true;
        }
        if (
          this.inMemoryDb.exposureHierarchyVersion !== CURRENT_EXPOSURE_HIERARCHY_VERSION ||
          !this.inMemoryDb.exposureComplexes ||
          this.inMemoryDb.exposureComplexes.length === 0 ||
          !this.inMemoryDb.exposureUnits ||
          this.inMemoryDb.exposureUnits.length === 0 ||
          !this.inMemoryDb.exposureJobs ||
          this.inMemoryDb.exposureJobs.length === 0
        ) {
          if (
            this.inMemoryDb.exposureHierarchyVersion === '2026-11-29-pdf-v1' &&
            Array.isArray(this.inMemoryDb.exposureComplexes) &&
            this.inMemoryDb.exposureComplexes.length > 0 &&
            Array.isArray(this.inMemoryDb.exposureUnits) &&
            Array.isArray(this.inMemoryDb.exposureJobs)
          ) {
            const existingComplexIds = new Set(this.inMemoryDb.exposureComplexes.map(c => c.id));
            for (const c of DEFAULT_EXPOSURE_COMPLEXES) {
              if (!existingComplexIds.has(c.id)) {
                this.inMemoryDb.exposureComplexes.push({ ...c });
              }
            }
            const existingUnitIds = new Set(this.inMemoryDb.exposureUnits.map(u => u.id));
            for (const u of DEFAULT_EXPOSURE_UNITS) {
              if (!existingUnitIds.has(u.id)) {
                this.inMemoryDb.exposureUnits.push({ ...u });
              }
            }
            const existingJobIds = new Set(this.inMemoryDb.exposureJobs.map(j => j.id));
            for (const j of DEFAULT_EXPOSURE_JOBS) {
              if (!existingJobIds.has(j.id)) {
                this.inMemoryDb.exposureJobs.push({ ...j });
              }
            }
          } else {
            this.inMemoryDb.exposureComplexes = DEFAULT_EXPOSURE_COMPLEXES.map(c => ({ ...c }));
            this.inMemoryDb.exposureUnits = DEFAULT_EXPOSURE_UNITS.map(u => ({ ...u }));
            this.inMemoryDb.exposureJobs = DEFAULT_EXPOSURE_JOBS.map(j => ({ ...j }));
            const validJobIds = new Set(this.inMemoryDb.exposureJobs.map(j => j.id));
            if (Array.isArray(this.inMemoryDb.correctiveActions)) {
              this.inMemoryDb.correctiveActions = this.inMemoryDb.correctiveActions.filter(
                a => !(a.isDemo === true && a.jobId && !validJobIds.has(a.jobId))
              );
            }
          }
          this.inMemoryDb.exposureHierarchyVersion = CURRENT_EXPOSURE_HIERARCHY_VERSION;
          changed = true;
        }
        // Ensure SEG-01-CTL exists for task-level SEG demos
        if (this.inMemoryDb.segs && !this.inMemoryDb.segs.some(s => s.id === 'SEG-01-CTL')) {
          this.inMemoryDb.segs.unshift(DEFAULT_SEGS[0]);
          changed = true;
        }
        // Backfill taskType and per-task SEG fields on pre-existing default activities
        if (this.inMemoryDb.activities) {
          for (const defAct of DEFAULT_ACTIVITIES) {
            const existing = this.inMemoryDb.activities.find(a => a.id === defAct.id);
            if (existing && !existing.segId && defAct.segId) {
              existing.taskType = existing.taskType || defAct.taskType;
              existing.segId = defAct.segId;
              existing.segCode = defAct.segCode;
              existing.segName = defAct.segName;
              changed = true;
            }
          }
        }

        // Backfill missing COHRA worksheets for all jobs that already have activities
        // so every job with recorded activities/exposures participates in Management Analytics.
        if (Array.isArray(this.inMemoryDb.exposureJobs)) {
          let backfilledCount = 0;
          for (const job of this.inMemoryDb.exposureJobs) {
            if (Array.isArray(job.activities) && job.activities.length > 0 && !job.cohraWorksheet) {
              job.cohraWorksheet = createInitialJobWorksheet(job);
              if (!job.updatedAt) {
                job.updatedAt = new Date().toISOString();
              }
              backfilledCount += 1;
              changed = true;
            }
          }
          if (backfilledCount > 0) {
            console.log(
              `[Local Hard Drive DB] Auto-initialized COHRA worksheets for ${backfilledCount} jobs with activities.`
            );
          }
        }

        // Ensure default admin user exists
        if (this.inMemoryDb.users) {
          const hasAdmin = this.inMemoryDb.users.some(u => u.username === 'admin');
          if (!hasAdmin) {
            console.log('[Local Hard Drive DB] Seeding default admin user...');
            const salt = await bcrypt.genSalt(10);
            const hash = await bcrypt.hash('admin', salt);
            this.inMemoryDb.users.push({
              id: 1,
              username: 'admin',
              passwordHash: hash,
              fullName: 'مدیر ارشد سامانه (Admin)',
              email: 'admin@bipc.ir',
              phone: '۰۶۱-۵۲۳۴۴۰۰۱',
              department: 'مدیریت ارشد HSE و فناوری اطلاعات',
              roleKey: 'admin',
              isActive: true,
              createdAt: new Date().toISOString()
            });
            changed = true;
          }
        }

        // Ensure admin and hygienist/HSE roles have access to new sections
        const adminRole = this.inMemoryDb.roles?.find(r => r.key === 'admin');
        if (adminRole && (!adminRole.allowedTabs.includes('harmful-agents') || !adminRole.allowedTabs.includes('jha-analysis') || !adminRole.allowedTabs.includes('job-exposure-management'))) {
          adminRole.allowedTabs = ALL_TAB_IDS;
          changed = true;
        }
        for (const rKey of ['occupational_hygienist', 'hse_manager', 'unit_supervisor', 'auditor']) {
          const role = this.inMemoryDb.roles?.find(r => r.key === rKey);
          if (role) {
            if (rKey === 'occupational_hygienist') {
              if (!role.allowedTabs.includes('harmful-agents')) {
                role.allowedTabs.push('harmful-agents');
                changed = true;
              }
              if (!role.allowedTabs.includes('jha-analysis')) {
                role.allowedTabs.push('jha-analysis');
                changed = true;
              }
            }
            if (!role.allowedTabs.includes('job-exposure-management')) {
              role.allowedTabs.push('job-exposure-management');
              changed = true;
            }
          }
        }

        if (changed) {
          this.saveJsonOnlySync();
        }
      }

      if (!options.skipBackgroundPostgresSync) {
        // Initialize and enqueue genuine PostgreSQL sync synchronously so analytics callers
        // awaiting waitForPendingPostgresSync() always wait for startup backfill without blocking port binding.
        const dbSnapshot = this.inMemoryDb;
        const bootstrapPromise = dbSnapshot
          ? syncJsonToLocalPostgres(dbSnapshot)
          : initLocalPostgresDatabase();
        void bootstrapPromise
          .then(async () => {
            await ensureRagTelemetrySchema();
            const chunkCheck = await executeSql<{ cnt: number }>(
              'SELECT COUNT(*)::int AS cnt FROM book_chunks WHERE book_version = 2;'
            ).catch(() => []);
            const chunkCount = Number(chunkCheck[0]?.cnt ?? 0);
            const structuredBookPath = path.join(DATA_DIR, 'book', 'book_structured_v2.json');
            if (chunkCount === 0 && fs.existsSync(structuredBookPath)) {
              console.log('[PostgreSQL Local] book_chunks (v2) is empty; restoring structured book index without API calls...');
              await ingestStructuredBook({ skipEmbeddings: true });
            }
          })
          .catch((pgErr) => {
            console.error('[PostgreSQL Local] Hard drive database init error:', pgErr);
          });
      }
    } catch (err) {
      console.error('[Local Hard Drive DB] Initialization error:', err);
    }
  }

  private async buildInitialData(): Promise<LocalDbSchema> {
    const salt = await bcrypt.genSalt(10);
    const adminHash = await bcrypt.hash('admin', salt);
    const hygienistHash = await bcrypt.hash('123456', salt);

    return {
      version: '3.0.0',
      lastUpdated: new Date().toISOString(),
      storageType: 'LOCAL_SERVER_HARD_DRIVE',
      organizations: DEFAULT_ORGANIZATIONS,
      departments: DEFAULT_DEPARTMENTS,
      jobs: DEFAULT_JOBS,
      activities: DEFAULT_ACTIVITIES,
      segs: DEFAULT_SEGS,
      workflowCases: DEFAULT_WORKFLOW_CASES,
      roles: DEFAULT_ROLES,
      users: [
        {
          id: 1,
          username: 'admin',
          passwordHash: adminHash,
          fullName: 'مدیر ارشد سامانه (Admin)',
          email: 'admin@bipc.ir',
          phone: '۰۶۱-۵۲۳۴۴۰۰۱',
          department: 'مدیریت ارشد HSE و فناوری اطلاعات',
          roleKey: 'admin',
          isActive: true,
          createdAt: new Date().toISOString()
        },
        {
          id: 2,
          username: 'hygienist',
          passwordHash: hygienistHash,
          fullName: 'مهندس حسینی (ارزیاب بهداشت)',
          email: 'hygienist@bipc.ir',
          phone: '۰۹۱۲۳۴۵۶۷۸۹',
          department: 'اداره بهداشت حرفه‌ای',
          roleKey: 'occupational_hygienist',
          isActive: true,
          createdAt: new Date().toISOString()
        }
      ],
      correctiveActions: [],
      assessments: [],
      workers: [],
      harmfulAgents: DEFAULT_HARMFUL_AGENTS,
      jhaForms: DEFAULT_JHA_FORMS,
      exposureHierarchyVersion: CURRENT_EXPOSURE_HIERARCHY_VERSION,
      exposureComplexes: DEFAULT_EXPOSURE_COMPLEXES.map(c => ({ ...c })),
      exposureUnits: DEFAULT_EXPOSURE_UNITS.map(u => ({ ...u })),
      exposureJobs: DEFAULT_EXPOSURE_JOBS.map(j => ({ ...j })),
      referenceValues: DEFAULT_REFERENCE_VALUES.map(rv => ({ ...rv })),
      nioshReferenceTables: []
    };
  }

  // Atomic disk write (writes to temp file then renames to avoid partial corruption)
  private writeAtomicSync(data: LocalDbSchema): void {
    const tempFile = `${this.dbPath}.tmp.${Date.now()}`;
    const serialized = JSON.stringify(data, null, 2);
    fs.writeFileSync(tempFile, serialized, 'utf-8');
    fs.renameSync(tempFile, this.dbPath);
  }

  public saveSync(): void {
    if (!this.inMemoryDb) return;
    this.inMemoryDb.lastUpdated = new Date().toISOString();
    this.writeAtomicSync(this.inMemoryDb);
    // Background sync to local PostgreSQL database on server hard drive
    syncJsonToLocalPostgres(this.inMemoryDb).catch(err => {
      console.warn('[PostgreSQL Sync Warning]:', err?.message || err);
    });
  }

  public saveJsonOnlySync(): void {
    if (!this.inMemoryDb) return;
    this.inMemoryDb.lastUpdated = new Date().toISOString();
    this.writeAtomicSync(this.inMemoryDb);
  }

  public getDb(): LocalDbSchema {
    if (!this.inMemoryDb) {
      if (fs.existsSync(this.dbPath)) {
        this.inMemoryDb = JSON.parse(fs.readFileSync(this.dbPath, 'utf-8'));
      } else {
        throw new Error('Local database on hard drive not initialized');
      }
    }
    return this.inMemoryDb!;
  }

  // =========================================================================
  // ORGANIZATIONS / COMPANIES & DEPARTMENTS & JOBS & SEGS
  // =========================================================================

  public getAllOrganizations(): OrganizationInfo[] {
    const db = this.getDb();
    if (!db.organizations || db.organizations.length === 0) {
      db.organizations = [...DEFAULT_ORGANIZATIONS];
      this.saveSync();
    }
    return db.organizations;
  }

  public getOrganization() {
    const orgs = this.getAllOrganizations();
    return orgs.find(o => o.isDefault) || orgs[0] || DEFAULT_ORGANIZATIONS[0];
  }

  public getOrganizationById(id: string): OrganizationInfo | undefined {
    return this.getAllOrganizations().find(o => o.id === id);
  }

  public upsertOrganization(data: Partial<OrganizationInfo>): OrganizationInfo {
    const db = this.getDb();
    if (!db.organizations) db.organizations = [...DEFAULT_ORGANIZATIONS];

    const targetId = data.id || `ORG-${Date.now().toString().slice(-4)}`;
    const existingIdx = db.organizations.findIndex(o => o.id === targetId || o.id === data.id);

    if (existingIdx >= 0) {
      db.organizations[existingIdx] = {
        ...db.organizations[existingIdx],
        ...data,
        id: db.organizations[existingIdx].id
      };
      if (data.isDefault) {
        db.organizations.forEach((o, i) => {
          o.isDefault = i === existingIdx;
        });
      }
      this.saveSync();
      return db.organizations[existingIdx];
    } else {
      const newOrg: OrganizationInfo = {
        id: targetId,
        name: data.name?.trim() || 'شرکت صنعتی جدید',
        code: data.code?.trim() || `ORG-${Date.now().toString().slice(-3)}`,
        industryType: data.industryType || 'صنایع عمومی',
        description: data.description?.trim() || '',
        docPrefix: data.docPrefix?.trim() || data.code?.trim() || 'HRA',
        isDefault: data.isDefault ?? false,
        hsePolicy: data.hsePolicy?.trim() || 'مدیریت و پایش مستمر ریسک‌های شغلی'
      };
      if (newOrg.isDefault) {
        db.organizations.forEach(o => o.isDefault = false);
      }
      db.organizations.push(newOrg);
      this.saveSync();
      return newOrg;
    }
  }

  public setDefaultOrganization(id: string): OrganizationInfo | undefined {
    const db = this.getDb();
    const orgs = this.getAllOrganizations();
    let selected: OrganizationInfo | undefined;
    orgs.forEach(o => {
      if (o.id === id) {
        o.isDefault = true;
        selected = o;
      } else {
        o.isDefault = false;
      }
    });
    this.saveSync();
    return selected;
  }

  public deleteOrganization(id: string): boolean {
    const db = this.getDb();
    if (!db.organizations) return false;
    if (id === 'ORG-BIPC') {
      throw new Error('شرکت پیش‌فرض پتروشیمی بندر امام خمینی (BIPC) به عنوان مرجع سیستم قابل حذف نیست.');
    }
    const idx = db.organizations.findIndex(o => o.id === id);
    if (idx >= 0) {
      db.organizations.splice(idx, 1);
      if (!db.organizations.some(o => o.isDefault)) {
        if (db.organizations[0]) db.organizations[0].isDefault = true;
      }
      this.saveSync();
      return true;
    }
    return false;
  }

  public updateOrganization(data: Partial<OrganizationInfo>) {
    return this.upsertOrganization(data);
  }

  public getAllDepartments(): DepartmentItem[] {
    return this.getDb().departments || [];
  }

  public createDepartment(data: Partial<DepartmentItem>): DepartmentItem {
    const db = this.getDb();
    if (!db.departments) db.departments = [];
    const newId = data.id || `DEP-${Date.now().toString().slice(-4)}`;
    const newDept: DepartmentItem = {
      id: newId,
      organizationId: 'ORG-BIPC',
      name: data.name?.trim() || 'واحد جدید',
      code: data.code?.trim() || `DEP-${Date.now().toString().slice(-3)}`,
      supervisor: data.supervisor?.trim() || 'نامشخص',
      location: data.location?.trim() || 'سایت عملیاتی',
      employeeCount: Number(data.employeeCount) || 10,
      description: data.description?.trim() || '',
      createdAt: new Date().toISOString()
    };
    db.departments.unshift(newDept);
    this.saveSync();
    return newDept;
  }

  public updateDepartment(id: string, updates: Partial<DepartmentItem>): DepartmentItem {
    const db = this.getDb();
    const dept = db.departments.find(d => d.id === id);
    if (!dept) throw new Error('واحد سازمانی یافت نشد.');
    Object.assign(dept, updates);
    this.saveSync();
    return dept;
  }

  public deleteDepartment(id: string): { success: boolean } {
    const db = this.getDb();
    const idx = db.departments.findIndex(d => d.id === id);
    if (idx === -1) throw new Error('واحد سازمانی یافت نشد.');
    db.departments.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  public getAllJobs(): JobPositionItem[] {
    return this.getDb().jobs || [];
  }

  public createJob(data: Partial<JobPositionItem>): JobPositionItem {
    const db = this.getDb();
    if (!db.jobs) db.jobs = [];
    const newId = data.id || `JOB-${Date.now().toString().slice(-4)}`;
    const newJob: JobPositionItem = {
      id: newId,
      departmentId: data.departmentId || '',
      departmentName: data.departmentName || '',
      title: data.title?.trim() || 'عنوان شغل',
      code: data.code?.trim() || `JB-${Date.now().toString().slice(-3)}`,
      shiftType: data.shiftType || 'روزکار',
      workerCount: Number(data.workerCount) || 5,
      description: data.description?.trim() || '',
      createdAt: new Date().toISOString()
    };
    db.jobs.unshift(newJob);
    this.saveSync();
    return newJob;
  }

  public updateJob(id: string, updates: Partial<JobPositionItem>): JobPositionItem {
    const db = this.getDb();
    const job = db.jobs.find(j => j.id === id);
    if (!job) throw new Error('شغل مورد نظر یافت نشد.');
    Object.assign(job, updates);
    this.saveSync();
    return job;
  }

  public deleteJob(id: string): { success: boolean } {
    const db = this.getDb();
    const idx = db.jobs.findIndex(j => j.id === id);
    if (idx === -1) throw new Error('شغل یافت نشد.');
    db.jobs.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  public getAllActivities(): JobActivityItem[] {
    return this.getDb().activities || [];
  }

  public createActivity(data: Partial<JobActivityItem>): JobActivityItem {
    const db = this.getDb();
    if (!db.activities) db.activities = [];
    const newId = data.id || `ACT-${Date.now().toString().slice(-4)}`;
    const newAct: JobActivityItem = {
      id: newId,
      jobId: data.jobId || '',
      jobTitle: data.jobTitle || '',
      departmentId: data.departmentId || '',
      name: data.name?.trim() || 'فعالیت شغلی',
      taskType: data.taskType || 'روتین',
      segId: data.segId || '',
      segCode: data.segCode || '',
      segName: data.segName || '',
      frequency: data.frequency || 'روزانه',
      durationMinutes: Number(data.durationMinutes) || 120,
      description: data.description?.trim() || '',
      createdAt: new Date().toISOString()
    };
    db.activities.unshift(newAct);
    this.saveSync();
    return newAct;
  }

  public updateActivity(id: string, updates: Partial<JobActivityItem>): JobActivityItem {
    const db = this.getDb();
    const act = db.activities.find(a => a.id === id);
    if (!act) throw new Error('وظیفه / فعالیت شغلی یافت نشد.');
    Object.assign(act, updates);
    this.saveSync();
    return act;
  }

  public deleteActivity(id: string): { success: boolean } {
    const db = this.getDb();
    const idx = db.activities.findIndex(a => a.id === id);
    if (idx === -1) throw new Error('فعالیت یافت نشد.');
    db.activities.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  // =========================================================================
  // 5-CATEGORY HARMFUL AGENTS CATALOG CRUD
  // =========================================================================
  public getAllHarmfulAgents(): HarmfulAgentItem[] {
    const db = this.getDb();
    if (!db.harmfulAgents || db.harmfulAgents.length === 0) {
      db.harmfulAgents = [...DEFAULT_HARMFUL_AGENTS];
      this.saveSync();
    }
    return db.harmfulAgents;
  }

  public createHarmfulAgent(data: Partial<HarmfulAgentItem>): HarmfulAgentItem {
    const db = this.getDb();
    if (!db.harmfulAgents) db.harmfulAgents = [...DEFAULT_HARMFUL_AGENTS];
    const now = new Date().toISOString();
    const catPrefix = (data.category || 'chemical').slice(0, 3).toUpperCase();
    const newAgent: HarmfulAgentItem = {
      id: data.id || `AGT-${catPrefix}-${Date.now().toString().slice(-4)}`,
      code: data.code?.trim() || `${catPrefix}-${Date.now().toString().slice(-3)}`,
      category: data.category || 'chemical',
      name: data.name?.trim() || 'عامل زیان‌آور جدید',
      englishName: data.englishName?.trim() || '',
      casOrStandard: data.casOrStandard?.trim() || '',
      oelLimit: data.oelLimit?.trim() || '',
      unit: data.unit?.trim() || '',
      exposureRoute: data.exposureRoute?.trim() || '',
      defaultCauses: Array.isArray(data.defaultCauses) ? data.defaultCauses : [],
      defaultConsequences: Array.isArray(data.defaultConsequences) ? data.defaultConsequences : [],
      defaultSopControls: Array.isArray(data.defaultSopControls) ? data.defaultSopControls : [],
      defaultPpeControls: Array.isArray(data.defaultPpeControls) ? data.defaultPpeControls : [],
      defaultOtherControls: Array.isArray(data.defaultOtherControls) ? data.defaultOtherControls : [],
      defaultLegalRequirements: Array.isArray(data.defaultLegalRequirements) ? data.defaultLegalRequirements : [],
      defaultRecommendations: Array.isArray(data.defaultRecommendations) ? data.defaultRecommendations : [],
      referenceChapter: Number(data.referenceChapter) || 1,
      description: data.description?.trim() || '',
      isSystemDefault: false,
      createdAt: now,
      updatedAt: now
    };
    db.harmfulAgents.unshift(newAgent);
    this.saveSync();
    return newAgent;
  }

  public updateHarmfulAgent(id: string, updates: Partial<HarmfulAgentItem>): HarmfulAgentItem {
    const db = this.getDb();
    const agents = this.getAllHarmfulAgents();
    const agent = agents.find(a => a.id === id);
    if (!agent) throw new Error('عامل زیان‌آور مورد نظر یافت نشد.');
    Object.assign(agent, updates, { updatedAt: new Date().toISOString() });
    this.saveSync();
    return agent;
  }

  public deleteHarmfulAgent(id: string): { success: boolean } {
    const db = this.getDb();
    const agents = this.getAllHarmfulAgents();
    const idx = agents.findIndex(a => a.id === id);
    if (idx === -1) throw new Error('عامل زیان‌آور یافت نشد.');
    db.harmfulAgents!.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  // =========================================================================
  // JOB HAZARD ANALYSIS (JHA) FORMS CRUD
  // =========================================================================
  public getAllJhaForms(): JhaFormRecord[] {
    const db = this.getDb();
    if (!db.jhaForms) {
      db.jhaForms = [...DEFAULT_JHA_FORMS];
      this.saveSync();
    }
    return db.jhaForms;
  }

  public createJhaForm(data: Partial<JhaFormRecord>): JhaFormRecord {
    const db = this.getDb();
    if (!db.jhaForms) db.jhaForms = [...DEFAULT_JHA_FORMS];
    const now = new Date().toISOString();
    const newForm: JhaFormRecord = {
      id: data.id || `JHA-${Date.now().toString().slice(-5)}`,
      documentCode: data.documentCode?.trim() || `BIPC-JHA-${Date.now().toString().slice(-4)}`,
      organizationId: data.organizationId || 'ORG-BIPC',
      organizationName: data.organizationName || this.getOrganization().name,
      departmentId: data.departmentId || '',
      departmentName: data.departmentName || '',
      jobId: data.jobId || '',
      jobTitle: data.jobTitle || '',
      taskId: data.taskId || '',
      taskName: data.taskName?.trim() || 'وظیفه شغلی',
      taskType: data.taskType || 'روتین',
      segId: data.segId || '',
      segCode: data.segCode || '',
      segName: data.segName || 'تعیین نشده',
      assessorName: data.assessorName?.trim() || 'کارشناس بهداشت حرفه‌ای',
      assessmentDate: data.assessmentDate || new Date().toLocaleDateString('fa-IR'),
      hazards: Array.isArray(data.hazards) ? data.hazards : [],
      createdAt: now,
      updatedAt: now
    };
    db.jhaForms.unshift(newForm);
    this.saveSync();
    return newForm;
  }

  public updateJhaForm(id: string, updates: Partial<JhaFormRecord>): JhaFormRecord {
    const db = this.getDb();
    const forms = this.getAllJhaForms();
    const form = forms.find(f => f.id === id);
    if (!form) throw new Error('فرم JHA مورد نظر یافت نشد.');
    Object.assign(form, updates, { updatedAt: new Date().toISOString() });
    this.saveSync();
    return form;
  }

  public deleteJhaForm(id: string): { success: boolean } {
    const db = this.getDb();
    const forms = this.getAllJhaForms();
    const idx = forms.findIndex(f => f.id === id);
    if (idx === -1) throw new Error('فرم JHA یافت نشد.');
    db.jhaForms!.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  public getAllSegs(): SimilarExposureGroupItem[] {
    return this.getDb().segs || [];
  }

  public createSeg(data: Partial<SimilarExposureGroupItem>): SimilarExposureGroupItem {
    const db = this.getDb();
    if (!db.segs) db.segs = [];
    const newId = data.id || `SEG-${Date.now().toString().slice(-4)}`;
    const newSeg: SimilarExposureGroupItem = {
      id: newId,
      code: data.code?.trim() || `SEG-${Date.now().toString().slice(-3)}`,
      name: data.name?.trim() || 'گروه مواجهه مشابه جدید',
      departmentId: data.departmentId || '',
      departmentName: data.departmentName || '',
      jobIds: data.jobIds || [],
      jobTitles: data.jobTitles || [],
      memberCount: Number(data.memberCount) || 10,
      identifiedHazards: data.identifiedHazards || [],
      description: data.description?.trim() || '',
      createdAt: new Date().toISOString()
    };
    db.segs.unshift(newSeg);
    this.saveSync();
    return newSeg;
  }

  public updateSeg(id: string, updates: Partial<SimilarExposureGroupItem>): SimilarExposureGroupItem {
    const db = this.getDb();
    const seg = db.segs.find(s => s.id === id);
    if (!seg) throw new Error('گروه مواجهه مشابه (SEG) یافت نشد.');
    Object.assign(seg, updates);
    this.saveSync();
    return seg;
  }

  public deleteSeg(id: string): { success: boolean } {
    const db = this.getDb();
    const idx = db.segs.findIndex(s => s.id === id);
    if (idx === -1) throw new Error('گروه مواجهه یافت نشد.');
    db.segs.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  // =========================================================================
  // HRA WORKFLOW CASES (Strictly modeled after the user's Flowchart)
  // =========================================================================

  public getAllWorkflowCases(): HraWorkflowCase[] {
    return this.getDb().workflowCases || [];
  }

  public getWorkflowCaseById(id: string): HraWorkflowCase | undefined {
    return this.getDb().workflowCases.find(c => c.id === id);
  }

  public createWorkflowCase(data: Partial<HraWorkflowCase>): HraWorkflowCase {
    const db = this.getDb();
    if (!db.workflowCases) db.workflowCases = [];
    const id = data.id || `CASE-BIPC-${Date.now().toString().slice(-4)}`;
    const caseNumber = data.caseNumber || `HRA-${new Date().getFullYear()}-${Date.now().toString().slice(-3)}`;

    const newCase: HraWorkflowCase = {
      id,
      caseNumber,
      title: data.title?.trim() || 'پرونده ارزیابی ریسک جدید HRA',
      currentStep: data.currentStep || 'step1_org_definition',
      status: data.status || 'active',
      organization: data.organization || {
        orgId: 'ORG-BIPC',
        orgName: 'مجتمع پتروشیمی بندرامام',
        departmentId: '',
        departmentName: '',
        jobId: '',
        jobTitle: ''
      },
      activitiesAndSeg: data.activitiesAndSeg || {
        activityName: '',
        segCode: '',
        segName: '',
        similarExposedWorkers: 0,
        routineness: 'روتین'
      },
      identifiedHazards: data.identifiedHazards || {
        category: 'chemical',
        hazardName: '',
        hazardSources: '',
        exposureRoute: 'تنفسی'
      },
      selectedMethod: data.selectedMethod || {
        methodId: '',
        methodName: '',
        referenceChapter: 1,
        chapterTitle: '',
        evaluationStandard: ''
      },
      dataAndMeasurements: data.dataAndMeasurements || {
        measuredValue: '',
        unit: '',
        oelStandardLimit: '',
        existingControls: [],
        controlEffectivenessScore: 50
      },
      dataCompleteness: data.dataCompleteness || {
        isComplete: true
      },
      riskCalculation: data.riskCalculation || {
        score: '',
        riskLevel: 'متوسط',
        alarpZone: 'محدوده ALARP',
        priorityRank: 'اولویت ۲ (متوسط)',
        isControlEffective: false,
        isRiskAcceptable: false,
        calculatedAt: new Date().toISOString()
      },
      periodicMonitoringPlan: data.periodicMonitoringPlan,
      aiAssistance: data.aiAssistance,
      specialistApproval: data.specialistApproval,
      actionExecution: data.actionExecution,
      reassessment: data.reassessment,
      history: data.history || [
        {
          step: 'افتتاح پرونده',
          timestamp: new Date().toISOString(),
          user: 'کارشناس بهداشت حرفه‌ای',
          actionNote: 'پرونده ارزیابی ریسک در سامانه فلوچارت ایجاد شد.'
        }
      ],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    db.workflowCases.unshift(newCase);
    this.saveSync();
    return newCase;
  }

  public updateWorkflowCase(id: string, updates: Partial<HraWorkflowCase>): HraWorkflowCase {
    const db = this.getDb();
    const c = db.workflowCases.find(item => item.id === id);
    if (!c) throw new Error('پرونده ارزیابی فلوچارت یافت نشد.');

    // Merge updates
    Object.assign(c, updates);
    c.updatedAt = new Date().toISOString();
    this.saveSync();
    return c;
  }

  public deleteWorkflowCase(id: string): { success: boolean } {
    const db = this.getDb();
    const idx = db.workflowCases.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('پرونده فلوچارت یافت نشد.');
    db.workflowCases.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  // =========================================================================
  // ROLES & USERS
  // =========================================================================

  public getAllRoles() {
    return this.getDb().roles;
  }

  public createRole(data: { key: string; title: string; description?: string; allowedTabs: string[]; permissions?: string[] }) {
    const db = this.getDb();
    const cleanKey = data.key.trim().toLowerCase().replace(/\s+/g, '_');
    if (db.roles.some(r => r.key === cleanKey)) {
      throw new Error(`نقش با شناسه "${cleanKey}" قبلاً ثبت شده است.`);
    }

    const newId = db.roles.length > 0 ? Math.max(...db.roles.map(r => r.id)) + 1 : 1;
    const newRole = {
      id: newId,
      key: cleanKey,
      title: data.title.trim(),
      description: data.description?.trim() || '',
      allowedTabs: data.allowedTabs || [],
      permissions: data.permissions || ['custom_access'],
      isSystem: false,
      createdAt: new Date().toISOString()
    };
    db.roles.push(newRole);
    this.saveSync();
    return newRole;
  }

  public updateRole(key: string, data: { title?: string; description?: string; allowedTabs?: string[]; permissions?: string[] }) {
    const db = this.getDb();
    const role = db.roles.find(r => r.key === key);
    if (!role) throw new Error('نقش یافت نشد.');

    if (role.isSystem && data.allowedTabs && !data.allowedTabs.includes('dashboard')) {
      data.allowedTabs.push('dashboard');
    }

    if (data.title) role.title = data.title.trim();
    if (data.description !== undefined) role.description = data.description.trim();
    if (data.allowedTabs) role.allowedTabs = data.allowedTabs;
    if (data.permissions) role.permissions = data.permissions;

    this.saveSync();
    return role;
  }

  public deleteRole(key: string) {
    const db = this.getDb();
    const role = db.roles.find(r => r.key === key);
    if (!role) throw new Error('نقش یافت نشد.');
    if (role.isSystem) throw new Error('نقش‌های پیش‌فرض و سیستمی غیرقابل حذف هستند.');

    const userCount = db.users.filter(u => u.roleKey === key).length;
    if (userCount > 0) {
      throw new Error(`امکان حذف نقش وجود ندارد؛ ${userCount} کاربر با این نقش تعریف شده‌اند.`);
    }

    db.roles = db.roles.filter(r => r.key !== key);
    this.saveSync();
    return { success: true };
  }

  public getAllUsers() {
    const db = this.getDb();
    return db.users.map(({ passwordHash, ...rest }) => ({
      ...rest,
      roleTitle: db.roles.find(r => r.key === rest.roleKey)?.title || rest.roleKey
    }));
  }

  public async createUser(data: {
    username: string;
    password: string;
    fullName: string;
    email?: string;
    phone?: string;
    department?: string;
    roleKey: string;
  }) {
    const db = this.getDb();
    const cleanUsername = data.username.trim().toLowerCase();
    if (db.users.some(u => u.username === cleanUsername)) {
      throw new Error(`نام کاربری "${cleanUsername}" تکراری است.`);
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(data.password, salt);

    const newId = db.users.length > 0 ? Math.max(...db.users.map(u => u.id)) + 1 : 1;
    const newUser = {
      id: newId,
      username: cleanUsername,
      passwordHash: hash,
      fullName: data.fullName.trim(),
      email: data.email?.trim() || '',
      phone: data.phone?.trim() || '',
      department: data.department?.trim() || 'عملیات',
      roleKey: data.roleKey,
      isActive: true,
      createdAt: new Date().toISOString()
    };

    db.users.push(newUser);
    this.saveSync();

    const { passwordHash, ...safeUser } = newUser;
    return {
      ...safeUser,
      roleTitle: db.roles.find(r => r.key === safeUser.roleKey)?.title || safeUser.roleKey
    };
  }

  public async updateUser(id: number, data: Partial<{
    fullName: string;
    email: string;
    phone: string;
    department: string;
    roleKey: string;
    isActive: boolean;
    password?: string;
  }>) {
    const db = this.getDb();
    const user = db.users.find(u => u.id === id);
    if (!user) throw new Error('کاربر یافت نشد.');

    if (data.fullName !== undefined) user.fullName = data.fullName.trim();
    if (data.email !== undefined) user.email = data.email.trim();
    if (data.phone !== undefined) user.phone = data.phone.trim();
    if (data.department !== undefined) user.department = data.department.trim();
    if (data.roleKey !== undefined) user.roleKey = data.roleKey;
    if (data.isActive !== undefined) user.isActive = data.isActive;

    if (data.password && data.password.trim().length > 0) {
      const salt = await bcrypt.genSalt(10);
      user.passwordHash = await bcrypt.hash(data.password.trim(), salt);
    }

    this.saveSync();

    const { passwordHash, ...safeUser } = user;
    return {
      ...safeUser,
      roleTitle: db.roles.find(r => r.key === safeUser.roleKey)?.title || safeUser.roleKey
    };
  }

  public deleteUser(id: number) {
    const db = this.getDb();
    const user = db.users.find(u => u.id === id);
    if (!user) throw new Error('کاربر یافت نشد.');
    if (user.username === 'admin') throw new Error('کاربر اصلی ادمین سیستم قابل حذف نمی‌باشد.');

    db.users = db.users.filter(u => u.id !== id);
    this.saveSync();
    return { success: true };
  }

  public async authenticateUser(username: string, pass: string) {
    const db = this.getDb();
    const cleanUser = username.trim().toLowerCase();
    const user = db.users.find(u => u.username === cleanUser);
    if (!user || !user.isActive) return null;

    const isMatch = await bcrypt.compare(pass, user.passwordHash);
    if (!isMatch) return null;

    const role = db.roles.find(r => r.key === user.roleKey);
    const isAdmin = user.username === 'admin' || user.roleKey === 'admin';

    return {
      id: user.id,
      username: user.username,
      fullName: user.fullName,
      email: user.email,
      department: user.department,
      roleKey: user.roleKey,
      roleTitle: role ? role.title : user.roleKey,
      allowedTabs: isAdmin ? ALL_TAB_IDS : (role ? role.allowedTabs : ['dashboard']),
      permissions: isAdmin ? ['all_access'] : (role ? role.permissions : []),
      isAdmin
    };
  }

  public async changeUserPassword(id: number, currentPass: string, newPass: string) {
    const db = this.getDb();
    const user = db.users.find(u => u.id === id);
    if (!user) throw new Error('کاربر یافت نشد.');

    const match = await bcrypt.compare(currentPass, user.passwordHash);
    if (!match) throw new Error('کلمه عبور فعلی نادرست است.');

    const salt = await bcrypt.genSalt(10);
    user.passwordHash = await bcrypt.hash(newPass, salt);
    this.saveSync();
    return { success: true };
  }

  // Corrective Actions
  public getAllCorrectiveActions() {
    return this.getDb().correctiveActions;
  }

  public createCorrectiveAction(data: {
    id?: string;
    chapterNumber?: number | string;
    chapterTitle?: string;
    hazardCategory?: string;
    hazardSource?: string;
    controlLevel?: string;
    title?: string;
    description?: string;
    responsibleParty?: string;
    targetTimeline?: string;
    estimatedCost?: string;
    riskReductionPercent?: number | string;
    alarpImpact?: string;
    status?: string;
    referenceStandard?: string;
    initialRiskScore?: string;
    residualRiskScore?: string;
    disproportionFactor?: string;
    aiRationale?: string;
    sourceAssessmentId?: string | null;
    jobId?: string | null;
    factorResultId?: number | null;
    dueDate?: string | null;
    completedAt?: string | null;
  }) {
    const db = this.getDb();
    const newId = data.id || `CAP-${Date.now().toString().slice(-4)}`;
    const timeline = data.targetTimeline || '۱۴۰۵/۱۲/۲۹';
    const parsedDue = parseFlexibleDateToGregorianAndJalali(data.dueDate || timeline);
    const statusValue = data.status || 'برنامه‌ریزی‌شده';
    const newAction = {
      id: newId,
      chapterNumber: data.chapterNumber !== undefined && Number.isFinite(Number(data.chapterNumber)) ? Number(data.chapterNumber) : 1,
      chapterTitle: data.chapterTitle || 'فصل ۱ کتاب دکتر جهانگیری',
      hazardCategory: data.hazardCategory || 'chemical',
      hazardSource: data.hazardSource || 'منبع ناشناخته مواجهه',
      controlLevel: data.controlLevel || 'کنترل‌های مهندسی و فنی (Engineering)',
      title: data.title || 'اقدام اصلاحی تخصصی',
      description: data.description || '',
      responsibleParty: data.responsibleParty || 'واحد HSE',
      targetTimeline: timeline,
      estimatedCost: data.estimatedCost || 'متوسط (سرمایه‌ای محدود)',
      riskReductionPercent: Number(data.riskReductionPercent) || 85,
      alarpImpact: data.alarpImpact || 'تقلیل سطح ریسک به محدوده قابل تحمل ALARP',
      status: statusValue,
      referenceStandard: data.referenceStandard || 'کتاب دکتر جهانگیری',
      initialRiskScore: data.initialRiskScore || 'سطح ریسک بالا',
      residualRiskScore: data.residualRiskScore || 'سطح ریسک پذیرفتنی',
      disproportionFactor: data.disproportionFactor || '2.5 : 1',
      aiRationale: data.aiRationale || 'توصیه شده توسط مدل هوش مصنوعی ارزیابی و تخصیص بهینه منابع',
      sourceAssessmentId: data.sourceAssessmentId || null,
      jobId: data.jobId || null,
      factorResultId: data.factorResultId ?? null,
      dueDate: parsedDue.gregorianDate,
      completedAt:
        data.completedAt ||
        (statusValue.includes('تکمیل') || statusValue === 'done' ? new Date().toISOString() : null),
      createdAt: new Date().toISOString()
    };

    db.correctiveActions.unshift(newAction);
    this.saveSync();
    return newAction;
  }

  public updateCorrectiveAction(
    id: string,
    updates: Partial<LocalDbSchema['correctiveActions'][number]>
  ) {
    const db = this.getDb();
    const action = db.correctiveActions.find(a => a.id === id);
    if (!action) throw new Error('اقدام اصلاحی یافت نشد.');

    Object.assign(action, updates);
    if (updates.dueDate !== undefined) {
      action.dueDate = parseFlexibleDateToGregorianAndJalali(updates.dueDate).gregorianDate ?? updates.dueDate;
    } else if (updates.targetTimeline !== undefined) {
      action.dueDate = parseFlexibleDateToGregorianAndJalali(updates.targetTimeline).gregorianDate ?? action.dueDate ?? null;
    }
    if (updates.status && (updates.status.includes('تکمیل') || updates.status === 'done') && !action.completedAt) {
      action.completedAt = new Date().toISOString();
    }
    this.saveSync();
    return action;
  }

  public deleteCorrectiveAction(id: string) {
    const db = this.getDb();
    const idx = db.correctiveActions.findIndex(a => a.id === id);
    if (idx === -1) throw new Error('اقدام اصلاحی یافت نشد.');

    db.correctiveActions.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  public upsertCorrectiveActionInJsonOnly(action: {
    id: string;
    chapterNumber: number;
    chapterTitle: string;
    hazardCategory: string;
    hazardSource: string;
    controlLevel: string;
    controlLevelCode?: string;
    scopeType?: string;
    scopeId?: string | null;
    title: string;
    description: string;
    responsibleParty: string;
    responsibleRole?: string;
    targetTimeline: string;
    dueDateAuto?: string | null;
    estimatedCost: string;
    riskReductionPercent: number;
    alarpImpact: string;
    status: string;
    statusCode?: string;
    approvedByRole?: string | null;
    approvedAt?: string | null;
    referenceStandard: string;
    initialRiskScore?: string;
    residualRiskScore?: string;
    disproportionFactor?: string;
    aiRationale?: string;
    sourceAssessmentId?: string | null;
    jobId?: string | null;
    factorResultId?: number | null;
    dueDate?: string | null;
    completedAt?: string | null;
    isDemo?: boolean;
    createdAt?: string;
  }): void {
    const db = this.getDb();
    const record = {
      id: action.id,
      chapterNumber: action.chapterNumber,
      chapterTitle: action.chapterTitle,
      hazardCategory: action.hazardCategory,
      hazardSource: action.hazardSource,
      controlLevel: action.controlLevel,
      controlLevelCode: action.controlLevelCode,
      scopeType: action.scopeType,
      scopeId: action.scopeId ?? null,
      title: action.title,
      description: action.description,
      responsibleParty: action.responsibleParty,
      responsibleRole: action.responsibleRole,
      targetTimeline: action.targetTimeline,
      dueDateAuto: action.dueDateAuto ?? null,
      estimatedCost: action.estimatedCost,
      riskReductionPercent: action.riskReductionPercent,
      alarpImpact: action.alarpImpact,
      status: action.status,
      statusCode: action.statusCode,
      approvedByRole: action.approvedByRole ?? null,
      approvedAt: action.approvedAt ?? null,
      referenceStandard: action.referenceStandard,
      initialRiskScore: action.initialRiskScore || '',
      residualRiskScore: action.residualRiskScore || '',
      disproportionFactor: action.disproportionFactor || '',
      aiRationale: action.aiRationale || '',
      sourceAssessmentId: action.sourceAssessmentId ?? null,
      jobId: action.jobId ?? null,
      factorResultId: action.factorResultId ?? null,
      dueDate: action.dueDate ?? null,
      completedAt: action.completedAt ?? null,
      isDemo: action.isDemo ?? false,
      createdAt: action.createdAt || new Date().toISOString(),
    };
    const idx = db.correctiveActions.findIndex(a => a.id === action.id);
    if (idx >= 0) {
      db.correctiveActions[idx] = record;
    } else {
      db.correctiveActions.unshift(record);
    }
    this.saveJsonOnlySync();
  }

  public removeCorrectiveActionInJsonOnly(id: string): void {
    const db = this.getDb();
    const idx = db.correctiveActions.findIndex(a => a.id === id);
    if (idx >= 0) {
      db.correctiveActions.splice(idx, 1);
      this.saveJsonOnlySync();
    }
  }

  // =========================================================================
  // JOB EXPOSURE MANAGEMENT HIERARCHY (COMPLEX -> UNIT -> JOB & EXPOSURE SPECS)
  // =========================================================================

  private ensureExposureSeeded() {
    const db = this.getDb();
    let changed = false;
    if (!db.exposureComplexes || db.exposureComplexes.length === 0) {
      db.exposureComplexes = DEFAULT_EXPOSURE_COMPLEXES.map(c => ({ ...c }));
      changed = true;
    }
    if (!db.exposureUnits || db.exposureUnits.length === 0) {
      db.exposureUnits = DEFAULT_EXPOSURE_UNITS.map(u => ({ ...u }));
      changed = true;
    }
    if (!db.exposureJobs || db.exposureJobs.length === 0) {
      db.exposureJobs = DEFAULT_EXPOSURE_JOBS.map(j => ({ ...j }));
      changed = true;
    }
    if (changed) this.saveSync();
  }

  public getExposureHierarchy(options?: { includeInactive?: boolean }) {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const allComplexes = db.exposureComplexes || [];
    const allUnits = db.exposureUnits || [];
    const allJobs = db.exposureJobs || [];
    if (options?.includeInactive) {
      return {
        complexes: allComplexes,
        units: allUnits,
        jobs: allJobs,
      };
    }
    const activeComplexIds = new Set(
      allComplexes.filter((c) => c.isActive !== false).map((c) => c.id)
    );
    const activeUnits = allUnits.filter(
      (u) => u.isActive !== false && activeComplexIds.has(u.complexId)
    );
    const activeUnitIds = new Set(activeUnits.map((u) => u.id));
    const activeJobs = allJobs.filter(
      (j) => j.isActive !== false && activeComplexIds.has(j.complexId) && activeUnitIds.has(j.unitId)
    );
    return {
      complexes: allComplexes.filter((c) => c.isActive !== false),
      units: activeUnits,
      jobs: activeJobs,
    };
  }

  public replaceExposureHierarchyInJsonOnly(payload: {
    complexes: ExposureComplexItem[];
    units: ExposureUnitItem[];
    jobs: ExposureJobItem[];
  }): void {
    this.ensureExposureSeeded();
    const db = this.getDb();
    db.exposureComplexes = payload.complexes;
    db.exposureUnits = payload.units;
    db.exposureJobs = payload.jobs;
    this.saveJsonOnlySync();
  }

  public createExposureComplex(data: Partial<ExposureComplexItem>): ExposureComplexItem {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const name = data.name?.trim();
    if (!name) throw new Error('نام مجتمع الزامی است.');
    if (db.exposureComplexes!.some(c => c.isActive !== false && c.name === name)) {
      throw new Error(`مجتمع «${name}» قبلاً ثبت شده است.`);
    }
    const palette: ComplexThemeColor[] = ['crimson', 'emerald', 'purple', 'amber', 'teal', 'magenta', 'blue'];
    const themeColor = data.themeColor || palette[db.exposureComplexes!.length % palette.length];
    const created: ExposureComplexItem = {
      id: data.id || `CMP-${Date.now().toString(36).toUpperCase()}`,
      name,
      themeColor,
      isActive: data.isActive ?? true,
      mergedIntoComplexId: data.mergedIntoComplexId ?? null,
      isOfficial: data.isOfficial ?? true,
      createdAt: new Date().toISOString()
    };
    db.exposureComplexes!.push(created);
    this.saveSync();
    return created;
  }

  public updateExposureComplex(id: string, updates: Partial<ExposureComplexItem>): ExposureComplexItem {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const item = db.exposureComplexes!.find(c => c.id === id);
    if (!item) throw new Error('مجتمع مورد نظر یافت نشد.');
    if (updates.name !== undefined) {
      const cleanName = updates.name.trim();
      if (!cleanName) throw new Error('نام مجتمع نمی‌تواند خالی باشد.');
      item.name = cleanName;
    }
    if (updates.themeColor !== undefined) {
      item.themeColor = updates.themeColor;
    }
    this.saveSync();
    return item;
  }

  public deleteExposureComplex(id: string): { success: boolean } {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const idx = db.exposureComplexes!.findIndex(c => c.id === id);
    if (idx === -1) throw new Error('مجتمع مورد نظر یافت نشد.');
    db.exposureComplexes!.splice(idx, 1);
    db.exposureUnits = db.exposureUnits!.filter(u => u.complexId !== id);
    db.exposureJobs = db.exposureJobs!.filter(j => j.complexId !== id);
    this.saveSync();
    return { success: true };
  }

  public createExposureUnit(data: Partial<ExposureUnitItem>): ExposureUnitItem {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const name = data.name?.trim();
    const complexId = data.complexId;
    if (!complexId) throw new Error('شناسه مجتمع الزامی است.');
    if (!name) throw new Error('نام واحد الزامی است.');
    if (db.exposureUnits!.some(u => u.isActive !== false && u.complexId === complexId && u.name === name)) {
      throw new Error(`واحد «${name}» در این مجتمع قبلاً ثبت شده است.`);
    }
    const created: ExposureUnitItem = {
      id: data.id || `UNT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
      complexId,
      name,
      isActive: data.isActive ?? true,
      mergedIntoUnitId: data.mergedIntoUnitId ?? null,
      isOfficial: data.isOfficial ?? true,
      source: data.source ?? 'رسمی',
      createdAt: new Date().toISOString()
    };
    db.exposureUnits!.push(created);
    this.saveSync();
    return created;
  }

  public updateExposureUnit(id: string, updates: Partial<ExposureUnitItem>): ExposureUnitItem {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const item = db.exposureUnits!.find(u => u.id === id);
    if (!item) throw new Error('واحد مورد نظر یافت نشد.');
    if (updates.name !== undefined) {
      const cleanName = updates.name.trim();
      if (!cleanName) throw new Error('نام واحد نمی‌تواند خالی باشد.');
      item.name = cleanName;
    }
    this.saveSync();
    return item;
  }

  public deleteExposureUnit(id: string): { success: boolean } {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const idx = db.exposureUnits!.findIndex(u => u.id === id);
    if (idx === -1) throw new Error('واحد مورد نظر یافت نشد.');
    db.exposureUnits!.splice(idx, 1);
    db.exposureJobs = db.exposureJobs!.filter(j => j.unitId !== id);
    this.saveSync();
    return { success: true };
  }

  public createExposureJob(data: Partial<ExposureJobItem>): ExposureJobItem {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const title = data.title?.trim();
    if (!data.complexId || !data.unitId) throw new Error('انتخاب مجتمع و واحد الزامی است.');
    if (!title) throw new Error('عنوان شغل الزامی است.');
    const created: ExposureJobItem = {
      id: data.id || `EXP-JOB-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
      complexId: data.complexId,
      unitId: data.unitId,
      title,
      roleType: data.roleType?.trim() || 'سایر',
      workType: data.workType?.trim() || '',
      workerCount: Math.max(1, Number(data.workerCount) || 1),
      officialWorkerCount:
        data.officialWorkerCount !== undefined && data.officialWorkerCount !== null
          ? Number(data.officialWorkerCount)
          : undefined,
      contractorWorkerCount:
        data.contractorWorkerCount !== undefined && data.contractorWorkerCount !== null
          ? Number(data.contractorWorkerCount)
          : undefined,
      subcontractorWorkerCount:
        data.subcontractorWorkerCount !== undefined && data.subcontractorWorkerCount !== null
          ? Number(data.subcontractorWorkerCount)
          : undefined,
      dailyWorkHours:
        data.dailyWorkHours !== undefined && data.dailyWorkHours !== null
          ? Number(data.dailyWorkHours)
          : undefined,
      segGroup: data.segGroup?.trim() || '',
      exposureAgents: Array.isArray(data.exposureAgents) ? data.exposureAgents : [],
      exposureDurationHours: data.exposureDurationHours?.trim() || '',
      existingControls: data.existingControls?.trim() || '',
      exposureNotes: data.exposureNotes?.trim() || '',
      activities: Array.isArray(data.activities) ? data.activities : [],
      cohraWorksheet: data.cohraWorksheet || undefined,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    if (created.activities && created.activities.length > 0 && !created.cohraWorksheet) {
      created.cohraWorksheet = createInitialJobWorksheet(created);
    }
    db.exposureJobs!.push(created);
    this.saveSync();
    return created;
  }

  public updateExposureJob(id: string, updates: Partial<ExposureJobItem>): ExposureJobItem {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const item = db.exposureJobs!.find(j => j.id === id);
    if (!item) throw new Error('شغل مورد نظر یافت نشد.');
    if (updates.title !== undefined) {
      const cleanTitle = updates.title.trim();
      if (!cleanTitle) throw new Error('عنوان شغل نمی‌تواند خالی باشد.');
      item.title = cleanTitle;
    }
    if (updates.roleType !== undefined) item.roleType = updates.roleType.trim() || 'سایر';
    if (updates.workType !== undefined) item.workType = updates.workType.trim();
    if (updates.workerCount !== undefined) item.workerCount = Math.max(1, Number(updates.workerCount) || 1);
    if (updates.officialWorkerCount !== undefined) item.officialWorkerCount = updates.officialWorkerCount;
    if (updates.contractorWorkerCount !== undefined) item.contractorWorkerCount = updates.contractorWorkerCount;
    if (updates.subcontractorWorkerCount !== undefined) item.subcontractorWorkerCount = updates.subcontractorWorkerCount;
    if (updates.dailyWorkHours !== undefined) item.dailyWorkHours = updates.dailyWorkHours;
    if (updates.segGroup !== undefined) item.segGroup = updates.segGroup.trim();
    if (updates.exposureAgents !== undefined) item.exposureAgents = updates.exposureAgents;
    if (updates.exposureDurationHours !== undefined) item.exposureDurationHours = updates.exposureDurationHours.trim();
    if (updates.existingControls !== undefined) item.existingControls = updates.existingControls.trim();
    if (updates.exposureNotes !== undefined) item.exposureNotes = updates.exposureNotes.trim();
    if (updates.activities !== undefined && Array.isArray(updates.activities)) {
      item.activities = updates.activities;
      // Keep flattened exposureAgents summary synchronized with unique activity exposures when activities change
      const uniqueAgents = Array.from(
        new Set(
          updates.activities.flatMap(a => (a.exposures || []).map(e => e.agentName?.trim()).filter(Boolean))
        )
      );
      if (uniqueAgents.length > 0 || updates.exposureAgents === undefined) {
        item.exposureAgents = uniqueAgents;
      }
    }
    if (updates.cohraWorksheet !== undefined) {
      item.cohraWorksheet = updates.cohraWorksheet;
    } else if (Array.isArray(item.activities) && item.activities.length > 0 && !item.cohraWorksheet) {
      item.cohraWorksheet = createInitialJobWorksheet(item);
    }
    item.updatedAt = new Date().toISOString();
    this.saveSync();
    return item;
  }

  public commitExposureUnitInMemoryOnly(unit: ExposureUnitItem): void {
    this.ensureExposureSeeded();
    const db = this.getDb();
    if (!db.exposureUnits!.some(u => u.id === unit.id)) {
      db.exposureUnits!.push(unit);
      this.saveJsonOnlySync();
    }
  }

  public commitExposureJobInMemoryOnly(job: ExposureJobItem): void {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const idx = db.exposureJobs!.findIndex(j => j.id === job.id);
    if (idx >= 0) {
      db.exposureJobs![idx] = job;
    } else {
      db.exposureJobs!.push(job);
    }
    this.saveJsonOnlySync();
  }

  /**
   * Appends a brand-new versioned COHRA assessment into normalized PostgreSQL/PGlite
   * tables (`risk_assessments` + `risk_factor_results`) on every server worksheet save,
   * or idempotently when triggered automatically from activity-only updates.
   */
  public async recordJobCohraRelationalVersion(
    job: ExposureJobItem,
    options: { idempotent?: boolean } = {}
  ): Promise<SaveAssessmentVersionResult> {
    await initLocalPostgresDatabase();
    const db = this.getDb();
    const complexName = db.exposureComplexes?.find(c => c.id === job.complexId)?.name;
    const unitName = db.exposureUnits?.find(u => u.id === job.unitId)?.name;
    return syncJobCohraWorksheetToRelational(job, {
      idempotent: Boolean(options.idempotent),
      complexName,
      unitName,
    });
  }

  public deleteExposureJob(id: string): { success: boolean } {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const idx = db.exposureJobs!.findIndex(j => j.id === id);
    if (idx === -1) throw new Error('شغل مورد نظر یافت نشد.');
    db.exposureJobs!.splice(idx, 1);
    this.saveSync();
    return { success: true };
  }

  public importExposureRows(
    rows: Array<{
      complex: string;
      unit: string;
      jobTitle: string;
      roleType?: string;
      workType?: string;
      workerCount?: number;
      segGroup?: string;
      exposureAgents?: string[];
      exposureDurationHours?: string;
      existingControls?: string;
      exposureNotes?: string;
    }>,
    mode: 'merge' | 'replace' = 'merge'
  ) {
    this.ensureExposureSeeded();
    const db = this.getDb();
    const palette: ComplexThemeColor[] = ['crimson', 'emerald', 'purple', 'amber', 'teal', 'magenta', 'blue'];

    if (mode === 'replace') {
      db.exposureComplexes = [];
      db.exposureUnits = [];
      db.exposureJobs = [];
    }

    let importedJobsCount = 0;
    const now = new Date().toISOString();

    for (const r of rows) {
      const complexName = (r.complex || '').trim();
      const unitName = (r.unit || '').trim();
      const jobTitle = (r.jobTitle || '').trim();
      if (!complexName || !unitName || !jobTitle) continue;

      let comp = db.exposureComplexes!.find(c => c.name === complexName);
      if (!comp) {
        comp = {
          id: `CMP-${Date.now().toString(36).toUpperCase()}-${db.exposureComplexes!.length + 1}`,
          name: complexName,
          themeColor: palette[db.exposureComplexes!.length % palette.length],
          createdAt: now
        };
        db.exposureComplexes!.push(comp);
      }

      let unit = db.exposureUnits!.find(u => u.complexId === comp!.id && u.name === unitName);
      if (!unit) {
        unit = {
          id: `UNT-${Date.now().toString(36).toUpperCase()}-${db.exposureUnits!.length + 1}`,
          complexId: comp.id,
          name: unitName,
          createdAt: now
        };
        db.exposureUnits!.push(unit);
      }

      const job: ExposureJobItem = {
        id: `EXP-JOB-${Date.now().toString(36).toUpperCase()}-${db.exposureJobs!.length + 1}`,
        complexId: comp.id,
        unitId: unit.id,
        title: jobTitle,
        roleType: (r.roleType || '').trim() || 'سایر',
        workType: (r.workType || '').trim(),
        workerCount: Math.max(1, Number(r.workerCount) || 1),
        segGroup: (r.segGroup || '').trim() || '',
        exposureAgents: Array.isArray(r.exposureAgents) ? r.exposureAgents : [],
        exposureDurationHours: (r.exposureDurationHours || '').trim() || '',
        existingControls: (r.existingControls || '').trim() || '',
        exposureNotes: (r.exposureNotes || '').trim() || '',
        createdAt: now,
        updatedAt: now
      };
      db.exposureJobs!.push(job);
      importedJobsCount += 1;
    }

    this.saveSync();
    return {
      complexes: db.exposureComplexes!,
      units: db.exposureUnits!,
      jobs: db.exposureJobs!,
      importedJobsCount
    };
  }

  // =========================================================================
  // ADMIN-MANAGED REFERENCE VALUES (Postgres-Backed + JSON Fallback)
  // =========================================================================

  private ensureReferenceValuesSeeded() {
    const db = this.getDb();
    if (!db.referenceValues || db.referenceValues.length === 0) {
      db.referenceValues = DEFAULT_REFERENCE_VALUES.map(rv => ({ ...rv }));
      this.saveSync();
    }
  }

  public async getReferenceValues(category?: string): Promise<ReferenceValueEntry[]> {
    this.ensureReferenceValuesSeeded();
    try {
      await initLocalPostgresDatabase();
      const rows = category
        ? await executeSql<{
            id: string;
            category: string;
            factor_type: string;
            title: string;
            action_limit: string | number | null;
            oel: string | number | null;
            unit: string;
            source: string;
            approved_date: string;
            approved_by: string;
            status: string;
            notes: string | null;
            created_at: string;
            updated_at: string;
          }>(
            `SELECT id, category, factor_type, title, action_limit, oel, unit, source, approved_date, approved_by, status, notes, created_at, updated_at
             FROM reference_values WHERE category = $1 ORDER BY id ASC;`,
            [category]
          )
        : await executeSql<{
            id: string;
            category: string;
            factor_type: string;
            title: string;
            action_limit: string | number | null;
            oel: string | number | null;
            unit: string;
            source: string;
            approved_date: string;
            approved_by: string;
            status: string;
            notes: string | null;
            created_at: string;
            updated_at: string;
          }>(
            `SELECT id, category, factor_type, title, action_limit, oel, unit, source, approved_date, approved_by, status, notes, created_at, updated_at
             FROM reference_values ORDER BY category ASC, id ASC;`
          );

      if (rows.length > 0) {
        return rows.map((r) => ({
          id: r.id,
          category: (r.category as ReferenceValueCategory) || 'vibration',
          factorType: r.factor_type,
          title: r.title,
          actionLimit: r.action_limit !== null && r.action_limit !== undefined ? Number(r.action_limit) : null,
          oel: r.oel !== null && r.oel !== undefined ? Number(r.oel) : null,
          unit: r.unit || 'm/s²',
          source: r.source || '',
          approvedDate: r.approved_date || '',
          approvedBy: r.approved_by || '',
          status: (r.status as ReferenceValueStatus) || 'unverified',
          notes: r.notes || '',
          createdAt: typeof r.created_at === 'string' ? r.created_at : new Date(r.created_at).toISOString(),
          updatedAt: typeof r.updated_at === 'string' ? r.updated_at : new Date(r.updated_at).toISOString(),
        }));
      }
    } catch {
      // Fallback cleanly to in-memory synced store if Postgres WASM is still initializing
    }

    const list = this.getDb().referenceValues || [];
    return category ? list.filter((rv) => rv.category === category) : list;
  }

  public async upsertReferenceValue(
    input: {
      id?: string;
      category?: ReferenceValueCategory;
      factorType: string;
      title: string;
      actionLimit: number | null;
      oel: number | null;
      unit?: string;
      source?: string;
      approvedDate?: string;
      approvedBy?: string;
      status?: ReferenceValueStatus;
      notes?: string;
    },
    actorName: string
  ): Promise<ReferenceValueEntry> {
    this.ensureReferenceValuesSeeded();
    const db = this.getDb();
    const list = db.referenceValues!;

    const category: ReferenceValueCategory = input.category || 'vibration';
    const factorType = (input.factorType || '').trim();
    const title = (input.title || '').trim();
    if (!factorType || !title) {
      throw new Error('نوع عامل و عنوان مقدار مرجع الزامی است.');
    }

    const parsedAl =
      input.actionLimit === null || input.actionLimit === undefined || String(input.actionLimit).trim() === ''
        ? null
        : Number(input.actionLimit);
    const parsedOel =
      input.oel === null || input.oel === undefined || String(input.oel).trim() === ''
        ? null
        : Number(input.oel);

    if (parsedAl !== null && (!Number.isFinite(parsedAl) || parsedAl < 0)) {
      throw new Error('حد اقدام (AL) باید عدد نامنفی معتبر باشد.');
    }
    if (parsedOel !== null && (!Number.isFinite(parsedOel) || parsedOel < 0)) {
      throw new Error('حد مجاز مواجهه شغلی (OEL) باید عدد نامنفی معتبر باشد.');
    }
    if (parsedAl !== null && parsedOel !== null && parsedOel < parsedAl) {
      throw new Error('حد مجاز (OEL) نمی‌تواند از حد اقدام (AL) کوچک‌تر باشد.');
    }

    const source = (input.source || '').trim();
    const hasVerifiedNumericLimits = parsedAl !== null && parsedOel !== null && source.length > 0;
    const status: ReferenceValueStatus =
      input.status === 'unverified'
        ? 'unverified'
        : hasVerifiedNumericLimits
          ? (input.status === 'verified_book' ? 'verified_book' : 'admin_verified')
          : 'unverified';

    const now = new Date().toISOString();
    const existingIdx = list.findIndex(
      (rv) => (input.id && rv.id === input.id) || (rv.category === category && rv.factorType === factorType)
    );

    const record: ReferenceValueEntry = {
      id: existingIdx >= 0 ? list[existingIdx].id : (input.id || `ref-${category}-${factorType.toLowerCase()}-${Date.now().toString(36)}`),
      category,
      factorType,
      title,
      actionLimit: parsedAl,
      oel: parsedOel,
      unit: (input.unit || 'm/s²').trim() || 'm/s²',
      source: source || 'تأییدنشده (خارج از کتاب)',
      approvedDate:
        status === 'admin_verified'
          ? (input.approvedDate?.trim() || new Date().toLocaleDateString('fa-IR'))
          : (input.approvedDate?.trim() || ''),
      approvedBy:
        status === 'admin_verified'
          ? (input.approvedBy?.trim() || actorName || 'admin')
          : (input.approvedBy?.trim() || ''),
      status,
      notes: (input.notes || '').trim(),
      createdAt: existingIdx >= 0 ? list[existingIdx].createdAt : now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      list[existingIdx] = record;
    } else {
      list.push(record);
    }

    this.saveSync();

    await initLocalPostgresDatabase();
    await executeSql(
      `
      INSERT INTO reference_values (
        id, category, factor_type, title, action_limit, oel, unit,
        source, approved_date, approved_by, status, notes, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
      ON CONFLICT (id) DO UPDATE SET
        category = EXCLUDED.category,
        factor_type = EXCLUDED.factor_type,
        title = EXCLUDED.title,
        action_limit = EXCLUDED.action_limit,
        oel = EXCLUDED.oel,
        unit = EXCLUDED.unit,
        source = EXCLUDED.source,
        approved_date = EXCLUDED.approved_date,
        approved_by = EXCLUDED.approved_by,
        status = EXCLUDED.status,
        notes = EXCLUDED.notes,
        updated_at = EXCLUDED.updated_at;
      `,
      [
        record.id,
        record.category,
        record.factorType,
        record.title,
        record.actionLimit,
        record.oel,
        record.unit,
        record.source,
        record.approvedDate,
        record.approvedBy,
        record.status,
        record.notes || '',
        record.createdAt,
        record.updatedAt,
      ]
    );

    return record;
  }

  public async deleteReferenceValue(id: string): Promise<{ success: boolean }> {
    this.ensureReferenceValuesSeeded();
    const db = this.getDb();
    const list = db.referenceValues!;
    const idx = list.findIndex((rv) => rv.id === id);
    if (idx === -1) {
      throw new Error('ردیف مقدار مرجع یافت نشد.');
    }
    if (id === 'vib-hav' || id === 'vib-wbv') {
      // Reset system base vibration rows to unverified instead of breaking lookup keys
      list[idx] = {
        ...DEFAULT_REFERENCE_VALUES.find((d) => d.id === id)!,
        updatedAt: new Date().toISOString(),
      };
      this.saveSync();
      await initLocalPostgresDatabase();
      const resetItem = list[idx];
      await executeSql(
        `UPDATE reference_values
         SET action_limit = NULL, oel = NULL, source = $2, approved_date = '', approved_by = '', status = 'unverified', notes = $3, updated_at = $4
         WHERE id = $1;`,
        [id, resetItem.source, resetItem.notes || '', resetItem.updatedAt]
      );
      return { success: true };
    }

    list.splice(idx, 1);
    this.saveSync();
    await initLocalPostgresDatabase();
    await executeSql(`DELETE FROM reference_values WHERE id = $1;`, [id]);
    return { success: true };
  }

  // =========================================================================
  // ADMIN-MANAGED NIOSH FM / CM REFERENCE TABLES (CSV -> Postgres-Backed)
  // =========================================================================

  public async getNioshReferenceTables(): Promise<NioshReferenceTableRecord[]> {
    try {
      await initLocalPostgresDatabase();
      const rows = await executeSql<{
        id: string;
        table_type: string;
        title: string;
        source: string;
        approved_date: string;
        approved_by: string;
        status: string;
        csv_text: string;
        rows_json: unknown;
        notes: string | null;
        created_at: string;
        updated_at: string;
      }>(
        `SELECT id, table_type, title, source, approved_date, approved_by, status, csv_text, rows_json, notes, created_at, updated_at
         FROM niosh_reference_tables ORDER BY id ASC;`
      );
      if (rows.length > 0) {
        return rows.map((r) => ({
          id: (r.id === 'CM' ? 'CM' : 'FM') as NioshReferenceTableType,
          tableType: (r.table_type === 'CM' ? 'CM' : 'FM') as NioshReferenceTableType,
          title: r.title,
          source: r.source || '',
          approvedDate: r.approved_date || '',
          approvedBy: r.approved_by || '',
          status: (r.status as ReferenceValueStatus) || 'unverified',
          csvText: r.csv_text || '',
          rows: Array.isArray(r.rows_json)
            ? r.rows_json
            : typeof r.rows_json === 'string'
              ? JSON.parse(r.rows_json)
              : [],
          notes: r.notes || '',
          createdAt: typeof r.created_at === 'string' ? r.created_at : new Date(r.created_at).toISOString(),
          updatedAt: typeof r.updated_at === 'string' ? r.updated_at : new Date(r.updated_at).toISOString(),
        }));
      }
    } catch {
      // Fallback cleanly to in-memory JSON backup if Postgres WASM is initializing
    }

    return this.getDb().nioshReferenceTables || [];
  }

  public async upsertNioshReferenceTable(
    tableType: NioshReferenceTableType,
    input: {
      csvText?: string;
      source?: string;
      approvedDate?: string;
      approvedBy?: string;
      notes?: string;
    },
    actorName: string
  ): Promise<NioshReferenceTableRecord> {
    if (tableType !== 'FM' && tableType !== 'CM') {
      throw new Error('نوع جدول باید FM یا CM باشد.');
    }

    const csvText = (input.csvText || '').trim();
    if (!csvText) {
      throw new Error('محتوای فایل CSV جدول الزامی است.');
    }

    const source = (input.source || '').trim();
    if (!source) {
      throw new Error('نام منبع استاندارد (source) برای ثبت جدول الزامی است.');
    }

    const parsedRows = tableType === 'FM' ? parseNioshFmCsv(csvText) : parseNioshCmCsv(csvText);
    const db = this.getDb();
    if (!db.nioshReferenceTables) db.nioshReferenceTables = [];

    const now = new Date().toISOString();
    const existingIdx = db.nioshReferenceTables.findIndex((t) => t.tableType === tableType);
    const title =
      tableType === 'FM'
        ? 'جدول ضریب بسامد بلند کردن بار NIOSH (FM)'
        : 'جدول ضریب کیفیت دستگیره NIOSH (CM)';

    const record: NioshReferenceTableRecord = {
      id: tableType,
      tableType,
      title,
      source,
      approvedDate: (input.approvedDate || '').trim() || new Date().toLocaleDateString('fa-IR'),
      approvedBy: (input.approvedBy || '').trim() || actorName || 'admin',
      status: 'admin_verified',
      csvText,
      rows: parsedRows,
      notes: (input.notes || '').trim(),
      createdAt: existingIdx >= 0 ? db.nioshReferenceTables[existingIdx].createdAt : now,
      updatedAt: now,
    };

    if (existingIdx >= 0) {
      db.nioshReferenceTables[existingIdx] = record;
    } else {
      db.nioshReferenceTables.push(record);
    }

    this.saveSync();

    await initLocalPostgresDatabase();
    await executeSql(
      `
      INSERT INTO niosh_reference_tables (
        id, table_type, title, source, approved_date, approved_by, status, csv_text, rows_json, notes, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12)
      ON CONFLICT (id) DO UPDATE SET
        table_type = EXCLUDED.table_type,
        title = EXCLUDED.title,
        source = EXCLUDED.source,
        approved_date = EXCLUDED.approved_date,
        approved_by = EXCLUDED.approved_by,
        status = EXCLUDED.status,
        csv_text = EXCLUDED.csv_text,
        rows_json = EXCLUDED.rows_json,
        notes = EXCLUDED.notes,
        updated_at = EXCLUDED.updated_at;
      `,
      [
        record.id,
        record.tableType,
        record.title,
        record.source,
        record.approvedDate,
        record.approvedBy,
        record.status,
        record.csvText,
        JSON.stringify(record.rows),
        record.notes || '',
        record.createdAt,
        record.updatedAt,
      ]
    );

    return record;
  }

  public async deleteNioshReferenceTable(tableType: NioshReferenceTableType): Promise<{ success: boolean }> {
    if (tableType !== 'FM' && tableType !== 'CM') {
      throw new Error('نوع جدول باید FM یا CM باشد.');
    }
    const db = this.getDb();
    if (!db.nioshReferenceTables) db.nioshReferenceTables = [];
    db.nioshReferenceTables = db.nioshReferenceTables.filter((t) => t.tableType !== tableType);
    this.saveSync();
    await initLocalPostgresDatabase();
    await executeSql(`DELETE FROM niosh_reference_tables WHERE id = $1;`, [tableType]);
    return { success: true };
  }
}

// Export singleton instance tied to the server local hard disk
export const localDb = new LocalDatabaseManager(DB_FILE_PATH);
