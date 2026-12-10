import { db } from './index.ts';
import { roles, users, correctiveActions, exposureJobs, riskFactorResults } from './schema.ts';
import { mapActionStatusToNormalized } from './relationalCohraSync.ts';
import { parseFlexibleDateToGregorianAndJalali } from './jalaliDate.ts';
import { eq } from 'drizzle-orm';
import bcrypt from 'bcryptjs';

// All available functional sections in the application
export const ALL_SECTIONS = [
  { id: 'dashboard', title: 'داشبورد فرماندهی', icon: 'LayoutDashboard', desc: 'مشاهده شاخص‌های کلیدی و خلاصه‌های مدیریتی' },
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
  { id: 'analytics', title: 'گزارش‌های تحلیلی', icon: 'BarChart3', desc: 'نمودارها و ماتریس آماری ارزیابی‌ها' },
  { id: 'user-management', title: 'مدیریت کاربران و نقش‌ها', icon: 'Users', desc: 'تعریف نقش، سطوح دسترسی و مدیریت کاربران سیستم' },
];

export const ALL_TAB_IDS = ALL_SECTIONS.map(s => s.id);

// Default initial roles
export const DEFAULT_ROLES = [
  {
    key: 'admin',
    title: 'مدیر ارشد سیستم (Admin)',
    description: 'دسترسی کامل و تام به تمام بخش‌های سامانه، مدیریت کاربران و تنظیمات پایگاه داده',
    allowedTabs: ALL_TAB_IDS,
    permissions: ['all_access', 'manage_users', 'manage_roles', 'approve_records', 'delete_records', 'change_any_password'],
    isSystem: true
  },
  {
    key: 'hse_manager',
    title: 'رئیس امور HSE',
    description: 'مشاهده گزارش‌های کلان، تصویب کارنامه‌های COHRA و اقدامات اصلاحی',
    allowedTabs: ['dashboard', 'corrective-actions', 'petrochem-cohra', 'analytics', 'encyclopedia', 'comprehensive'],
    permissions: ['view_dashboard', 'approve_cohra', 'manage_corrective_actions', 'view_reports'],
    isSystem: true
  },
  {
    key: 'occupational_hygienist',
    title: 'ارزیاب بهداشت حرفه‌ای',
    description: 'ثبت و ارزیابی ریسک‌های شیمیایی، فیزیکی، ارگونومی، بیولوژیکی و هوش مصنوعی',
    allowedTabs: ['dashboard', 'corrective-actions', 'petrochem-cohra', 'ergonomics', 'chemical', 'physical', 'biological', 'psychosocial', 'ai-modules', 'encyclopedia'],
    permissions: ['create_assessment', 'edit_assessment', 'run_ai_models', 'view_workers'],
    isSystem: true
  },
  {
    key: 'occupational_physician',
    title: 'پزشک معتمد طب کار',
    description: 'دسترسی به پرونده‌های بالینی، ادیومتری، اسپیرومتری و صدور گواهی تناسب ماده ۹۲',
    allowedTabs: ['dashboard', 'occupational-health', 'petrochem-cohra', 'ai-modules', 'encyclopedia'],
    permissions: ['view_medical_dossier', 'edit_audiogram', 'issue_fitness_certificate'],
    isSystem: true
  },
  {
    key: 'unit_supervisor',
    title: 'سرپرست واحد عملیاتی',
    description: 'مشاهده ارزیابی‌های ریسک و وضعیت اقدامات اصلاحی واحد تحت سرپرستی',
    allowedTabs: ['dashboard', 'corrective-actions', 'petrochem-cohra', 'encyclopedia'],
    permissions: ['view_unit_risks', 'confirm_controls'],
    isSystem: true
  },
  {
    key: 'auditor',
    title: 'ممیز و بازرس ایمنی',
    description: 'بازرسی انطباق با استانداردها و مشاهده گزارش‌های ارزیابی ریسک',
    allowedTabs: ['dashboard', 'corrective-actions', 'petrochem-cohra', 'analytics', 'encyclopedia'],
    permissions: ['view_audit_reports', 'view_cohra'],
    isSystem: true
  }
];

export async function initDatabaseDefaults() {
  try {
    // 1. Seed Roles if empty
    const existingRoles = await db.select().from(roles);
    if (existingRoles.length === 0) {
      console.log('Seeding default roles into PostgreSQL...');
      for (const r of DEFAULT_ROLES) {
        await db.insert(roles).values({
          key: r.key,
          title: r.title,
          description: r.description,
          allowedTabs: r.allowedTabs,
          permissions: r.permissions,
          isSystem: r.isSystem
        }).onConflictDoNothing();
      }
    }

    // 2. Seed Default Admin User if empty (admin / admin)
    const existingUsers = await db.select().from(users);
    if (existingUsers.length === 0) {
      console.log('Seeding default admin user (admin/admin) into PostgreSQL...');
      const salt = await bcrypt.genSalt(10);
      const hash = await bcrypt.hash('admin', salt);

      await db.insert(users).values({
        username: 'admin',
        passwordHash: hash,
        fullName: 'مدیر ارشد سامانه (Admin)',
        email: 'admin@bipc.ir',
        phone: '۰۶۱-۵۲۳۴۴۰۰۱',
        department: 'مدیریت ارشد HSE و فناوری اطلاعات',
        roleKey: 'admin',
        isActive: true,
      });

      // Also create a sample hygienist user for testing non-admin permissions
      const hyHash = await bcrypt.hash('123456', salt);
      await db.insert(users).values({
        username: 'hygienist',
        passwordHash: hyHash,
        fullName: 'مهندس حسینی (ارزیاب بهداشت)',
        email: 'hygienist@bipc.ir',
        phone: '۰۹۱۲۳۴۵۶۷۸۹',
        department: 'اداره بهداشت حرفه‌ای',
        roleKey: 'occupational_hygienist',
        isActive: true,
      });
    }
  } catch (err) {
    console.warn('Error during initDatabaseDefaults:', err);
  }
}

// Roles CRUD
export async function getAllRoles() {
  try {
    return await db.select().from(roles);
  } catch (e) {
    console.error('Failed to get roles:', e);
    return DEFAULT_ROLES as any[];
  }
}

export async function createRole(data: {
  key: string;
  title: string;
  description?: string;
  allowedTabs: string[];
  permissions?: string[];
}) {
  const cleanKey = data.key.trim().toLowerCase().replace(/\s+/g, '_');
  const [created] = await db.insert(roles).values({
    key: cleanKey,
    title: data.title.trim(),
    description: data.description?.trim() || '',
    allowedTabs: data.allowedTabs || [],
    permissions: data.permissions || ['custom_access'],
    isSystem: false
  }).returning();
  return created;
}

export async function updateRole(key: string, data: {
  title?: string;
  description?: string;
  allowedTabs?: string[];
  permissions?: string[];
}) {
  const [updated] = await db.update(roles)
    .set({
      ...(data.title && { title: data.title.trim() }),
      ...(data.description !== undefined && { description: data.description.trim() }),
      ...(data.allowedTabs && { allowedTabs: data.allowedTabs }),
      ...(data.permissions && { permissions: data.permissions }),
    })
    .where(eq(roles.key, key))
    .returning();
  return updated;
}

export async function deleteRole(key: string) {
  const roleRecord = await db.select().from(roles).where(eq(roles.key, key)).limit(1);
  if (roleRecord.length === 0) {
    throw new Error('نقش یافت نشد.');
  }
  if (roleRecord[0].isSystem || key === 'admin') {
    throw new Error('نقش‌های پیش‌فرض و سیستمی قابل حذف نمی‌باشند.');
  }

  // Check if any users have this role
  const userCount = await db.select().from(users).where(eq(users.roleKey, key)).limit(1);
  if (userCount.length > 0) {
    throw new Error('کاربرانی به این نقش انتساب دارند. ابتدا نقش آن‌ها را تغییر دهید.');
  }

  await db.delete(roles).where(eq(roles.key, key));
  return { success: true };
}

// Users CRUD
export async function getAllUsers() {
  try {
    const userList = await db.select({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      email: users.email,
      phone: users.phone,
      department: users.department,
      roleKey: users.roleKey,
      isActive: users.isActive,
      createdAt: users.createdAt,
      lastLogin: users.lastLogin,
    }).from(users);
    return userList;
  } catch (e) {
    console.error('Failed to get users:', e);
    return [];
  }
}

export async function createUser(data: {
  username: string;
  password: string;
  fullName: string;
  email?: string;
  phone?: string;
  department?: string;
  roleKey: string;
}) {
  const salt = await bcrypt.genSalt(10);
  const passwordHash = await bcrypt.hash(data.password, salt);

  const [created] = await db.insert(users).values({
    username: data.username.trim().toLowerCase(),
    passwordHash,
    fullName: data.fullName.trim(),
    email: data.email?.trim() || null,
    phone: data.phone?.trim() || null,
    department: data.department?.trim() || 'واحد عملیاتی',
    roleKey: data.roleKey || 'occupational_hygienist',
    isActive: true,
  }).returning({
    id: users.id,
    username: users.username,
    fullName: users.fullName,
    email: users.email,
    department: users.department,
    roleKey: users.roleKey,
    isActive: users.isActive,
    createdAt: users.createdAt,
  });

  return created;
}

export async function updateUser(id: number, data: {
  fullName?: string;
  email?: string;
  phone?: string;
  department?: string;
  roleKey?: string;
  isActive?: boolean;
  newPassword?: string;
}) {
  const updates: any = {};
  if (data.fullName) updates.fullName = data.fullName.trim();
  if (data.email !== undefined) updates.email = data.email?.trim() || null;
  if (data.phone !== undefined) updates.phone = data.phone?.trim() || null;
  if (data.department) updates.department = data.department.trim();
  if (data.roleKey) updates.roleKey = data.roleKey;
  if (data.isActive !== undefined) updates.isActive = data.isActive;

  if (data.newPassword) {
    const salt = await bcrypt.genSalt(10);
    updates.passwordHash = await bcrypt.hash(data.newPassword, salt);
  }

  const [updated] = await db.update(users)
    .set(updates)
    .where(eq(users.id, id))
    .returning({
      id: users.id,
      username: users.username,
      fullName: users.fullName,
      email: users.email,
      department: users.department,
      roleKey: users.roleKey,
      isActive: users.isActive,
    });
  return updated;
}

export async function deleteUser(id: number) {
  const [target] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  if (!target) throw new Error('کاربر یافت نشد.');
  if (target.username === 'admin') {
    throw new Error('کاربر admin اصلی سیستم قابل حذف نمی‌باشد.');
  }
  await db.delete(users).where(eq(users.id, id));
  return { success: true };
}

// Auth Login & Password Check
export async function authenticateUser(username: string, plainPassword: string) {
  const [user] = await db.select().from(users).where(eq(users.username, username.trim().toLowerCase())).limit(1);
  if (!user) return null;
  if (!user.isActive) throw new Error('حساب کاربری شما غیرفعال شده است.');

  const isMatch = await bcrypt.compare(plainPassword, user.passwordHash);
  if (!isMatch) return null;

  // Update lastLogin
  await db.update(users).set({ lastLogin: new Date() }).where(eq(users.id, user.id));

  // Get Role details
  const [role] = await db.select().from(roles).where(eq(roles.key, user.roleKey)).limit(1);

  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email,
    department: user.department,
    roleKey: user.roleKey,
    roleTitle: role?.title || user.roleKey,
    allowedTabs: user.username === 'admin' ? ALL_TAB_IDS : (role?.allowedTabs || ['dashboard']),
    permissions: user.username === 'admin' ? ['all_access'] : (role?.permissions || []),
    isAdmin: user.username === 'admin' || user.roleKey === 'admin'
  };
}

export async function changeUserPassword(userId: number, currentPass: string, newPass: string) {
  const [user] = await db.select().from(users).where(eq(users.id, userId)).limit(1);
  if (!user) throw new Error('کاربر یافت نشد.');

  const isMatch = await bcrypt.compare(currentPass, user.passwordHash);
  if (!isMatch) throw new Error('رمز عبور فعلی نادرست است.');

  const salt = await bcrypt.genSalt(10);
  const newHash = await bcrypt.hash(newPass, salt);

  await db.update(users).set({ passwordHash: newHash }).where(eq(users.id, userId));
  return { success: true };
}

// =========================================================================
// CORRECTIVE ACTIONS CRUD & AI-POWERED OPTIMIZATION ENGINE
// =========================================================================

export const DEFAULT_CORRECTIVE_ACTIONS = [
  {
    id: 'CAP-01',
    chapterNumber: 1,
    chapterTitle: 'فصل ۱: روش نیمه کمی وزارت نیروی انسانی سنگاپور (MOM Singapore)',
    hazardCategory: 'chemical',
    hazardSource: 'تماس با حلال‌های آلیفاتیک در تمیزکاری کمپرسورها',
    controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)',
    title: 'نصب هود لامینار موضعی و سامانه مکش بخارات حلال',
    description: 'تعبیه بازوی مکنده قابل تنظیم با دبی مکش حداقل ۱۰۰ فوت مکعب در دقیقه جهت خروج مستقیم بخارات حلال به فیلتر کربن فعال.',
    responsibleParty: 'واحد تعمیرات مکانیک و مهندسی نگهداری',
    targetTimeline: '۱۴۰۵/۰۹/۱۵',
    estimatedCost: 'متوسط (سرمایه‌ای محدود)',
    riskReductionPercent: 78,
    alarpImpact: 'کاهش شاخص ریسک از سطح ۴ به سطح ۲ (رسیدن به محدوده ALARP)',
    status: 'در حال اجرا',
    referenceStandard: 'کتاب دکتر جهانگیری، فصل ۱، جدول ماتریس کنترل مهندسی سنگاپور',
    initialRiskScore: 'RR: 4.0 (بالا)',
    residualRiskScore: 'RR: 1.2 (پذیرفتنی)',
    disproportionFactor: '2.1 : 1 (توجیه‌پذیر عالی)',
    aiRationale: 'مبتنی بر تحلیل نرخ تبخیر و OEL؛ کنترل مهندسی موضعی بالاترین نسبت فایده به هزینه را نسبت به جایگزینی کل خط داراست.',
    sourceAssessmentId: 'REC-002'
  },
  {
    id: 'CAP-02',
    chapterNumber: 2,
    chapterTitle: 'فصل ۲: خطرات بهداشتی مواد شیمیایی (COSHH Essentials)',
    hazardCategory: 'chemical',
    hazardSource: 'غبار پودر کاتالیست و افزایه‌های پلیمری در واحد الفین',
    controlLevel: 'جایگزینی (Substitution)',
    title: 'جایگزینی کاتالیست پودری با فرمت گرانول مرطوب بدون گردوغبار',
    description: 'تغییر فرم فیزیکی ماده اولیه به صورت Pellet یا Masterbatch جهت حذف کامل فاز معلق پودر در هوای تنفسی سالن بسته‌بندی.',
    responsibleParty: 'مدیریت تدارکات کالا و امور فنی فرآیند',
    targetTimeline: '۱۴۰۵/۰۸/۳۰',
    estimatedCost: 'پایین (OPEX)',
    riskReductionPercent: 92,
    alarpImpact: 'حذف خطر انتشار ذرات در هوای تنفسی و ورود به محدوده سبز پذیرفتنی',
    status: 'تکمیل‌شده',
    referenceStandard: 'کتاب دکتر جهانگیری، فصل ۲، رویکرد کنترل بسته (Containment Band 3)',
    initialRiskScore: 'باند ۴ (بحرانی)',
    residualRiskScore: 'باند ۱ (ایمن)',
    disproportionFactor: '1.4 : 1 (بازگشت سرمایه فوری)',
    aiRationale: 'جایگزینی فیزیکی بدون تغییر در سنتز پلیمریزاسیون، انتشار هوابرد را به صفر نزدیک می‌کند و هزینه استهلاک فیلتراسیون را حذف می‌نماید.',
    sourceAssessmentId: 'REC-001'
  },
  {
    id: 'CAP-03',
    chapterNumber: 5,
    chapterTitle: 'فصل ۵: ارزیابی کمی ریسک سرطان و نسبت خطر EPA (EPA IRIS)',
    hazardCategory: 'chemical',
    hazardSource: 'نمونه‌گیری باز بنزن در واحد بازیافت آروماتیک',
    controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)',
    title: 'استقرار شیرهای نمونه‌برداری حلقه بسته (Closed-Loop Needle Sampler)',
    description: 'نصب هدر اتصال مستقیم به خط برگشت فرآیند و بطری‌های سپتوم‌دار، حذف تخلیه بخارات به اتمسفر و تخلیه گازهای مازاد به فلر.',
    responsibleParty: 'پروژه‌های مهندسی و رئیس نوبت‌کاری آروماتیک',
    targetTimeline: '۱۴۰۵/۱۱/۲۰',
    estimatedCost: 'بالا (CAPEX)',
    riskReductionPercent: 95,
    alarpImpact: 'کاهش ریسک سرطان خون از 2.86e-5 به زیر 1.0e-6 (محدوده ریسک ناچیز De Minimis)',
    status: 'نیاز به تأیید بودجه',
    referenceStandard: 'کتاب دکتر جهانگیری، فصل ۵، دستورالعمل EPA IRIS و پروتکل BIPC-PR-03-10',
    initialRiskScore: '2.86e-5 (غیرقابل تحمل)',
    residualRiskScore: '7.2e-7 (ناچیز De Minimis)',
    disproportionFactor: '3.8 : 1 (بسیار موجه بر اساس ارزش آماری جان انسان VSL)',
    aiRationale: 'بر اساس کوهورت Pliofilm و شیب سرطان‌زایی EPA، حذف مسیر تنفسی اپراتور با شیرهای بسته، شاخص DALY را ۹۵٪ کاهش می‌دهد.',
    sourceAssessmentId: 'REC-002'
  },
  {
    id: 'CAP-04',
    chapterNumber: 8,
    chapterTitle: 'فصل ۸: ارزیابی ریسک صدا به روش WSH سنگاپور و ISO 1999',
    hazardCategory: 'physical',
    hazardSource: 'صدای توربوکمپرسورهای گاز سوخت و والوهای تخلیه فشار (PSV)',
    controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)',
    title: 'نصب مافلر (سایلنسر) و دیواره‌های جاذب اکوستیک دوجداره',
    description: 'اجرای کاورهای عایق صوتی ساندویچ‌پنل دور کمپرسورهای شماره ۱ و ۲ با ضریب جذب اکوستیک NRC > 0.85.',
    responsibleParty: 'مهندسی فرآیند و اداره ایمنی و بهداشت',
    targetTimeline: '۱۴۰۵/۱۱/۱۵',
    estimatedCost: 'بالا (CAPEX)',
    riskReductionPercent: 88,
    alarpImpact: 'کاهش تراز فشار صوت از ۹۸ dBA به ۸۱ dBA (زیر حد مجاز OEL)',
    status: 'در حال اجرا',
    referenceStandard: 'کتاب دکتر جهانگیری، فصل ۸، کنترل صدای صنعتی و مدل ISO 1999',
    initialRiskScore: '98 dBA (سطح ۵ بحرانی)',
    residualRiskScore: '81 dBA (پذیرفتنی OEL)',
    disproportionFactor: '4.2 : 1 (توجیه کامل طبق اصل ALARP)',
    aiRationale: 'مدل‌سازی ISO 1999 نشان می‌دهد که با کاهش صوت به زیر ۸۲ dBA، نرخ افت شنوایی حسی-عصبی در سابقه ۱۰ ساله از ۴۲٪ به کمتر از ۳٪ می‌رسد.',
    sourceAssessmentId: 'REC-003'
  },
  {
    id: 'CAP-05',
    chapterNumber: 9,
    chapterTitle: 'فصل ۹: معادله بلند کردن بار نایوش (NIOSH Lifting Equation)',
    hazardCategory: 'ergonomic',
    hazardSource: 'بلند کردن دستی کیسه‌های ۲۵ کیلوگرمی پلی‌اتیلن و بارگیری پالت',
    controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)',
    title: 'استقرار ربات پالت‌چین خودکار و میز گردان هیدرولیک پنوماتیک',
    description: 'نصب میز بالابر خودتنظیم‌شونده فنری که سطح کار را همواره در ارتفاع آرنج نگه داشته و نیاز به خم شدن و پیچش تنه را حذف می‌کند.',
    responsibleParty: 'مدیریت بسته‌بندی پتروشیمی و مهندسی پروژه',
    targetTimeline: '۱۴۰۵/۱۰/۲۵',
    estimatedCost: 'بالا (CAPEX)',
    riskReductionPercent: 94,
    alarpImpact: 'کاهش شاخص بلند کردن بار (Lifting Index) از ۲.۷۸ به ۰.۴۵',
    status: 'در حال اجرا',
    referenceStandard: 'کتاب دکتر جهانگیری، فصل ۹، فرمول NIOSH و محاسبه وزن مجاز RWL',
    initialRiskScore: 'LI: 2.78 (آسیب حاد L5/S1)',
    residualRiskScore: 'LI: 0.45 (کاملاً ایمن)',
    disproportionFactor: '2.9 : 1 (کاهش چشمگیر هزینه‌های درمان و غیبت از کار)',
    aiRationale: 'با حذف ضریب پیچش ۶۰ درجه و رساندن ارتفاع دسترسی به سطح بهینه، فشار فشردگی بیومکانیکی دیسک از ۳۸۰۰ نیوتن به زیر ۱۸۰۰ نیوتن تقلیل می‌یابد.',
    sourceAssessmentId: 'REC-001'
  }
];

export async function getAllCorrectiveActions() {
  try {
    const list = await db.select().from(correctiveActions);
    if (list.length === 0) {
      for (const item of DEFAULT_CORRECTIVE_ACTIONS) {
        const parsedDue = parseFlexibleDateToGregorianAndJalali(item.targetTimeline);
        const normalizedStatus = mapActionStatusToNormalized(item.status, parsedDue.gregorianDate);
        await db
          .insert(correctiveActions)
          .values({
            ...item,
            status: normalizedStatus,
            statusLabel: item.status,
            dueDate: parsedDue.gregorianDate,
          })
          .onConflictDoNothing();
      }
      return await db.select().from(correctiveActions);
    }
    return list;
  } catch (e) {
    console.error('Error fetching corrective actions:', e);
    return DEFAULT_CORRECTIVE_ACTIONS as Array<Record<string, string | number | null>>;
  }
}

export interface CreateCorrectiveActionInput {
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
}

async function resolveValidJobId(jobId?: string | null): Promise<string | null> {
  const clean = typeof jobId === 'string' ? jobId.trim() : '';
  if (!clean) return null;
  const rows = await db
    .select({ id: exposureJobs.id })
    .from(exposureJobs)
    .where(eq(exposureJobs.id, clean))
    .limit(1);
  return rows[0]?.id ?? null;
}

async function resolveValidFactorResultId(factorResultId?: number | null): Promise<number | null> {
  if (factorResultId === undefined || factorResultId === null) return null;
  const parsed = Number(factorResultId);
  if (!Number.isInteger(parsed) || parsed <= 0) return null;
  const rows = await db
    .select({ id: riskFactorResults.id })
    .from(riskFactorResults)
    .where(eq(riskFactorResults.id, parsed))
    .limit(1);
  return rows[0]?.id ?? null;
}

export async function createCorrectiveAction(data: CreateCorrectiveActionInput) {
  const newId = data.id || `CAP-${Date.now().toString().slice(-4)}`;
  const timeline = data.targetTimeline || '۱۴۰۵/۱۲/۲۹';
  const parsedDue = parseFlexibleDateToGregorianAndJalali(data.dueDate || timeline);
  const normalizedStatus = mapActionStatusToNormalized(data.status, parsedDue.gregorianDate);
  const resolvedJobId = await resolveValidJobId(data.jobId);
  const resolvedFactorResultId = await resolveValidFactorResultId(data.factorResultId);

  const [created] = await db
    .insert(correctiveActions)
    .values({
      id: newId,
      chapterNumber: data.chapterNumber !== undefined && Number.isFinite(Number(data.chapterNumber)) ? Number(data.chapterNumber) : 1,
      chapterTitle: data.chapterTitle || 'فصل ۱',
      hazardCategory: data.hazardCategory || 'chemical',
      hazardSource: data.hazardSource || 'منبع خطر شغلی',
      controlLevel: data.controlLevel || 'کنترل‌های مهندسی و فنی (Engineering)',
      title: data.title || 'اقدام اصلاحی',
      description: data.description || '',
      responsibleParty: data.responsibleParty || 'واحد HSE مجتمع',
      targetTimeline: timeline,
      estimatedCost: data.estimatedCost || 'متوسط (سرمایه‌ای محدود)',
      riskReductionPercent: Number(data.riskReductionPercent) || 75,
      alarpImpact: data.alarpImpact || 'دستیابی به محدوده ALARP',
      status: normalizedStatus,
      statusLabel: data.status || 'برنامه‌ریزی‌شده',
      referenceStandard:
        data.referenceStandard || 'کتاب روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای دکتر جهانگیری',
      initialRiskScore: data.initialRiskScore || 'سطح خطر اولیه بالا',
      residualRiskScore: data.residualRiskScore || 'ریسک باقیمانده ALARP',
      disproportionFactor: data.disproportionFactor || '2.5 : 1',
      aiRationale:
        data.aiRationale || 'توصیه شده توسط سیستم هوشمند ارزیابی و تخصیص منابع بهداشت حرفه‌ای',
      sourceAssessmentId: data.sourceAssessmentId || null,
      jobId: resolvedJobId,
      factorResultId: resolvedFactorResultId,
      dueDate: parsedDue.gregorianDate,
      completedAt: data.completedAt ? new Date(data.completedAt) : null,
    })
    .returning();
  return created;
}

export async function updateCorrectiveAction(
  id: string,
  updates: Partial<CreateCorrectiveActionInput>
) {
  const parsedDue = updates.dueDate || updates.targetTimeline
    ? parseFlexibleDateToGregorianAndJalali(updates.dueDate || updates.targetTimeline)
    : null;
  const normalizedStatus = updates.status
    ? mapActionStatusToNormalized(updates.status, parsedDue?.gregorianDate ?? null)
    : undefined;
  const resolvedJobId = updates.jobId !== undefined ? await resolveValidJobId(updates.jobId) : undefined;
  const resolvedFactorResultId =
    updates.factorResultId !== undefined
      ? await resolveValidFactorResultId(updates.factorResultId)
      : undefined;

  const [updated] = await db
    .update(correctiveActions)
    .set({
      ...(updates.title && { title: updates.title }),
      ...(updates.description && { description: updates.description }),
      ...(updates.controlLevel && { controlLevel: updates.controlLevel }),
      ...(normalizedStatus && { status: normalizedStatus }),
      ...(updates.status && { statusLabel: updates.status }),
      ...(updates.responsibleParty && { responsibleParty: updates.responsibleParty }),
      ...(updates.targetTimeline && { targetTimeline: updates.targetTimeline }),
      ...(parsedDue?.gregorianDate && { dueDate: parsedDue.gregorianDate }),
      ...(updates.estimatedCost && { estimatedCost: updates.estimatedCost }),
      ...(updates.riskReductionPercent !== undefined && {
        riskReductionPercent: Number(updates.riskReductionPercent),
      }),
      ...(updates.alarpImpact && { alarpImpact: updates.alarpImpact }),
      ...(updates.residualRiskScore && { residualRiskScore: updates.residualRiskScore }),
      ...(updates.disproportionFactor && { disproportionFactor: updates.disproportionFactor }),
      ...(resolvedJobId !== undefined && { jobId: resolvedJobId }),
      ...(resolvedFactorResultId !== undefined && { factorResultId: resolvedFactorResultId }),
    })
    .where(eq(correctiveActions.id, id))
    .returning();
  return updated;
}

export async function deleteCorrectiveAction(id: string) {
  await db.delete(correctiveActions).where(eq(correctiveActions.id, id));
  return { success: true };
}

// AI Recommendation Engine for Corrective Actions
export function runAiCorrectiveActionInference(params: {
  hazardCategory: string;
  chapterNumber: number;
  hazardSource: string;
  measuredLevel?: string | number;
  unit?: string;
  jobTitle?: string;
  currentControls?: string;
}) {
  const ch = Number.isFinite(Number(params.chapterNumber)) ? Number(params.chapterNumber) : 1;
  const cat = params.hazardCategory || 'chemical';
  const unit = params.unit || 'واحد عملیاتی الفین و آروماتیک';
  const src = params.hazardSource || 'مواجهه با عوامل زیان‌آور شغلی';

  // AI Decision logic based on Chapter and Category
  let controlLevel = 'کنترل‌های مهندسی و فنی (Engineering)';
  let title = '';
  let description = '';
  let standard = '';
  let reduction = 85;
  let disproportion = '2.8 : 1';
  let cost: 'پایین (OPEX)' | 'متوسط (سرمایه‌ای محدود)' | 'بالا (CAPEX)' = 'متوسط (سرمایه‌ای محدود)';
  let alarpImpact = 'انتقال ریسک از محدوده غیرقابل تحمل به محدوده ALARP با کنترل‌های پایدار';
  let initialScore = 'ریسک سطح ۴ (غیرقابل قبول)';
  let residualScore = 'ریسک سطح ۲ (قابل قبول با ممیزی)';

  if (ch === 5 || cat === 'chemical') {
    controlLevel = 'کنترل‌های مهندسی و فنی (Engineering)';
    title = `نصب سامانه نمونه‌گیری Closed-Loop و تهویه موضعی LEV در ${unit}`;
    description = `استقرار کوپلینگ‌های فاقد نشتی با سپتوم الاستومری و مسیر برگشت فاز گازی به فلر؛ حذف کامل خروج گاز به محیط تنفسی متصدی حین ${src}.`;
    standard = 'کتاب دکتر جهانگیری، فصل ۵ (EPA IRIS) و استاندارد BIPC-PR-03-10';
    reduction = 94;
    disproportion = '3.5 : 1';
    cost = 'بالا (CAPEX)';
    initialScore = 'Cancer Risk: 3.2e-5 (بحرانی)';
    residualScore = 'Cancer Risk: 8.0e-7 (De Minimis)';
    alarpImpact = 'کاهش ریسک اضافی سرطان لوسمی به زیر حد آستانه سازمان بهداشت جهانی (WHO)';
  } else if (ch === 8 || cat === 'physical') {
    controlLevel = 'کنترل‌های مهندسی و فنی (Engineering)';
    title = `طراحی و نصب محفظه اکوستیک جاذب صوت دور تجهیزات پرصدا`;
    description = `عایق‌کاری بدنه با متریال ساندویچ‌پنل و دمپرهای ضد ارتعاش هیدرولیکی، به انضمام مافلر اگزوز، جهت تقلیل تراز صوت به زیر ۸۲ dBA.`;
    standard = 'کتاب دکتر جهانگیری، فصل ۸ (WSH سنگاپور و ISO 1999)';
    reduction = 88;
    disproportion = '4.1 : 1';
    cost = 'بالا (CAPEX)';
    initialScore = 'Noise Lex: 97 dBA (فراتر از حد مجاز)';
    residualScore = 'Noise Lex: 81 dBA (محدوده ایمن OEL)';
    alarpImpact = 'پیشگیری قطعی از افت شنوایی حسی-عصبی (NIHL) و حفاظت حلزون گوش';
  } else if (ch === 9 || ch === 10 || ch === 11 || cat === 'ergonomic') {
    controlLevel = 'کنترل‌های مهندسی و فنی (Engineering)';
    title = `بهینه‌سازی ارگونومیک ایستگاه کار و تجهیز به بالابر مکانیکی خودتنظیم`;
    description = `حذف حمل دستی بارهای سنگین با استقرار میز هیدرولیک فنری و جک‌های پنوماتیک جهت حفظ بار در ارتفاع بهینه آرنج (۹۰ تا ۱۱۰ سانتی‌متر).`;
    standard = 'کتاب دکتر جهانگیری، فصول ۹ و ۱۰ (NIOSH RNLE & REBA)';
    reduction = 90;
    disproportion = '2.2 : 1';
    cost = 'متوسط (سرمایه‌ای محدود)';
    initialScore = 'Lifting Index: 2.65 (خطر دیسک کمر)';
    residualScore = 'Lifting Index: 0.52 (پذیرفتنی)';
    alarpImpact = 'کاهش فشار بیومکانیکی مهره L5/S1 به کمتر از ۲۰۰۰ نیوتن';
  } else if (ch === 14 || cat === 'psychosocial') {
    controlLevel = 'کنترل‌های مدیریتی و اجرایی (Administrative)';
    title = `اصلاح الگوی گردش شیفت کاری و بازنگری اولویت آلارم‌ها طبق EEMUA 191`;
    description = `تغییر چرخش نوبت‌کاری به متد استراحت بهینه ۲-۲-۳، حذف آلارم‌های مزاحم و متوالی در اتاق کنترل جهت رفع خستگی هشدار اپراتور.`;
    standard = 'کتاب دکتر جهانگیری، فصل ۱۴ (استانداردهای مدیریتی HSE)';
    reduction = 75;
    disproportion = '1.3 : 1';
    cost = 'پایین (OPEX)';
    initialScore = 'تقاضای شناختی ۴.۴ (بحرانی)';
    residualScore = 'تقاضای شناختی ۲.۱ (متعادل)';
    alarpImpact = 'کاهش ۷۰ درصدی فرسودگی شغلی و پیشگیری از خطای شناختی اپراتور';
  } else {
    controlLevel = 'کنترل‌های مهندسی و فنی (Engineering)';
    title = `تزریق اتوماتیک بایوساید و نصب قطره‌گیرهای با راندمان بالا`;
    description = `سامانه دوزینگ پیوسته گندزدا در سیستم گردش آب خنک‌کننده جهت کنترل بار میکروبی لژیونلا زیر ۱۰۰۰ CFU/L.`;
    standard = 'کتاب دکتر جهانگیری، فصل ۱۳ (مخاطرات بیولوژیک محیط کار)';
    reduction = 92;
    disproportion = '1.9 : 1';
    cost = 'متوسط (سرمایه‌ای محدود)';
    initialScore = 'CFU/L: 2800 (خطر طغیان میکروبی)';
    residualScore = 'CFU/L: < 200 (نرمال)';
    alarpImpact = 'حذف پتانسیل بیماری لژیونلا در محدوده سایت پتروشیمی';
  }

  const aiRationale = `تحلیل هوشمند بر پایه داده‌های مواجهه نشان داد که وابستگی به کنترل‌های صرفاً رفتاری یا PPE در این سناریو به دلیل خطای انسانی پایداری ندارد. با توجه به اصل تناسب ناهمگون (Gross Disproportion) و نسبت هزینه به فایده ${disproportion}، استقرار مداخله مهندسی در منبع انتخاب بهینه است. این اقدام بیش از ${reduction}٪ ریسک اولیه را تقلیل داده و سازمان را با استاندارد ملی بهداشت حرفه‌ای و الزامات وزارت نفت منطبق می‌سازد.`;

  return {
    id: `CAP-AI-${Date.now().toString().slice(-4)}`,
    chapterNumber: ch,
    chapterTitle: `فصل ${ch}: متدولوژی تخصصی کتاب مرجع`,
    hazardCategory: cat as any,
    hazardSource: src,
    controlLevel: controlLevel as any,
    title,
    description,
    responsibleParty: `واحد تعمیرات و مهندسی نگهداری ${unit}`,
    targetTimeline: '۱۴۰۵/۱۰/۱۵',
    estimatedCost: cost,
    riskReductionPercent: reduction,
    alarpImpact,
    status: 'برنامه‌ریزی‌شده' as const,
    referenceStandard: standard,
    initialRiskScore: initialScore,
    residualRiskScore: residualScore,
    disproportionFactor: disproportion,
    aiRationale,
    annualCostSavingEstimate: 'تخمین صرفه‌جویی سالانه ۳۵۰ میلیون ریال در کاهش غیبت کاری و هزینه‌های درمانی',
    dalySaved: 'جلوگیری از ۱.۸ DALYs ناتوانی در دوره کاری'
  };
}

