import { executeSql, withDbTransaction, type SqlParam, type SqlRunner } from '../db/index.ts';
import { COHRA_EXPOSURE_CATALOG } from '../db/cohraExposureCatalog.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { recordJobChange } from './jobChangeHistoryService.ts';
import type { FiveHazardCategory } from '../types.ts';

export const AGENT_CATALOG_BATCH_ID = 'agent-catalog-stage3-20261225-225100';

export type AgentCatalogCategory = FiveHazardCategory;
export type AgentOelStatus = 'verified' | 'provisional' | 'conflict' | 'none';
export type AgentCatalogSource = 'data' | 'book' | 'legacy' | 'manual';

export interface AgentCatalogRecord {
  id: string;
  category: AgentCatalogCategory;
  subcategory: string | null;
  nameFa: string;
  nameEn: string | null;
  casNo: string | null;
  standardUnit: string | null;
  oelTwa: number | null;
  oelStel: number | null;
  oelC: number | null;
  oelSourceRef: string | null;
  oelStatus: AgentOelStatus;
  isActive: boolean;
  inUse: boolean;
  source: AgentCatalogSource;
  legacyHarmfulAgentId: string | null;
  controlAgentKey: string | null;
  needsExpertReview: boolean;
  reviewNote: string | null;
  aliases: Array<{ id: number; aliasRaw: string; aliasNorm: string; source: string; confidence: number }>;
  usageRiskCount: number;
  usageExposureCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AgentCatalogListFilter {
  q?: string;
  category?: string;
  inUseOnly?: boolean;
  oelStatus?: string;
  source?: string;
  needsReviewOnly?: boolean;
  includeInactive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface AgentCatalogListResult {
  items: AgentCatalogRecord[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
  countsByCategory: Record<string, number>;
  countsBySource: Record<string, number>;
  countsByOelStatus: Record<string, number>;
}

export interface ReviewQueueItem {
  table: 'risk_factor_results' | 'exposure_activity_exposures';
  category: string;
  rawName: string;
  rowCount: number;
  label: 'داده نامعتبر' | 'مورد مبهم' | 'نیاز به بررسی کارشناسی';
  reason: string;
}

export interface AgentCatalogBuildReport {
  batchId: string;
  totalAgents: number;
  countsByCategory: Record<string, number>;
  countsBySource: Record<string, number>;
  countsByOelStatus: Record<string, number>;
  totalAliases: number;
  riskRowsTotal: number;
  riskRowsLinked: number;
  riskRowsUnlinked: number;
  exposureRowsTotal: number;
  exposureRowsLinked: number;
  exposureRowsUnlinked: number;
  virusCategoryFixedRows: number;
  virusCategoryFixedJobs: string[];
  reviewQueue: ReviewQueueItem[];
  bookAgents: Array<{ id: string; category: string; nameFa: string; ref: string }>;
}

const PERSIAN_DIGIT_MAP: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

/**
 * Normalizes agent names for deterministic synonym/alias matching.
 * Handles spaces, ی/ي/ى, ک/ك, Persian/Arabic digits, case, ZWNJ,
 * prefix `عوامل زیان آور شیمیایی(...)`, and outer/inner parens punctuation.
 */
export function normalizeAgentName(raw: string): string {
  if (!raw) return '';
  let s = String(raw);
  // Normalize Arabic characters to Persian
  s = s.replace(/[\u064a\u0649\u06cc]/g, 'ی').replace(/[\u0643\u06a9]/g, 'ک');
  // Normalize Persian/Arabic digits to ASCII
  s = s.replace(/[۰-۹٠-٩]/g, (ch) => PERSIAN_DIGIT_MAP[ch] ?? ch);
  // Replace ZWNJ and underscores/tabs with spaces
  s = s.replace(/[\u200c\u200b\u00a0_]+/g, ' ');
  s = s.trim();
  // Strip wrapping prefix `عوامل زیان آور شیمیایی(...)`
  const prefixMatch = s.match(/^عوامل\s+زیان\s*آور\s+شیمیایی\s*\(([^)]+)\)\s*$/);
  if (prefixMatch) {
    s = prefixMatch[1];
  }
  s = s.toLowerCase();
  // Normalize commas/slashes/dots inside spaces gently
  s = s.replace(/\s*\(\s*/g, ' (').replace(/\s*\)\s*/g, ') ');
  s = s.replace(/\s+/g, ' ').trim();
  // Also collapse stray punctuation spacing around Persian phrases
  s = s.replace(/\(\s*\)/g, '').trim();
  return s;
}

/**
 * Stricter compact key for duplicate detection in UI/API (strips parens & spaces).
 */
export function normalizeAgentCompactKey(raw: string): string {
  return normalizeAgentName(raw)
    .replace(/[()[\]{},.;:/\\\-+]/g, '')
    .replace(/\s+/g, '');
}

function isValidCategory(val: string): val is AgentCatalogCategory {
  return (
    val === 'chemical' ||
    val === 'physical' ||
    val === 'ergonomic' ||
    val === 'biological' ||
    val === 'psychosocial'
  );
}

// Ambiguous or invalid raw labels that MUST stay agent_id = NULL and enter review queue
const AMBIGUOUS_RAW_RULES: Array<{
  category?: AgentCatalogCategory;
  matchNorms: string[];
  label: 'داده نامعتبر' | 'مورد مبهم';
  reason: string;
}> = [
  {
    category: 'psychosocial',
    matchNorms: ['n'],
    label: 'داده نامعتبر',
    reason: 'مقدار نامعتبر/نویز («n») در دستهٔ روانی-اجتماعی؛ حذف نشده و نیازمند بررسی کارشناسی است.',
  },
  {
    category: 'chemical',
    matchNorms: [
      normalizeAgentName('استفاده از ماسک ffp2 , استفاده از دستکش ضد برش_ آموزش msds به پرسنل'),
    ],
    label: 'داده نامعتبر',
    reason: 'متن اقدام کنترلی به‌جای نام عامل شیمیایی ثبت شده است؛ حذف نشده و با برچسب داده نامعتبر در صف بررسی است.',
  },
  {
    category: 'chemical',
    matchNorms: [
      normalizeAgentName('آب ژاول (کلر)'),
      normalizeAgentName('آب ژاول)(کلر)'),
    ],
    label: 'مورد مبهم',
    reason: 'آب ژاول هیپوکلریت سدیم (NaOCl) است نه گاز کلر (Cl2)؛ نیازمند تعیین دقیق عامل توسط کارشناس.',
  },
  {
    category: 'chemical',
    matchNorms: ['lmp'],
    label: 'مورد مبهم',
    reason: 'اختصار «LMP» در داده‌های خام مبهم است و نیازمند تأیید هویت شیمیایی توسط کارشناس است.',
  },
  {
    category: 'chemical',
    matchNorms: [normalizeAgentName('پودر رخشا')],
    label: 'مورد مبهم',
    reason: 'نام تجاری/مخلوط پاک‌کننده بدون ترکیب شیمیایی مشخص در داده‌ها.',
  },
  {
    category: 'chemical',
    matchNorms: [normalizeAgentName('شوینده ها'), normalizeAgentName('شوینده‌ها')],
    label: 'مورد مبهم',
    reason: 'گروه کلی شوینده‌ها بدون مشخص بودن مادهٔ مؤثره (اسیدی/قلیایی/حلال).',
  },
  {
    category: 'chemical',
    matchNorms: [normalizeAgentName('آب صابون'), normalizeAgentName('آب و صابون')],
    label: 'مورد مبهم',
    reason: 'مخلوط غیرمشخص آب و صابون بدون کد CAS یا برگه MSDS.',
  },
  {
    category: 'chemical',
    matchNorms: [normalizeAgentName('اسپری crc')],
    label: 'مورد مبهم',
    reason: 'نام تجاری «اسپری CRC» چند محصول مختلف (روان‌کننده/حلال/کنتاکت‌شور) دارد.',
  },
  {
    category: 'physical',
    matchNorms: [normalizeAgentName('ارتعاش')],
    label: 'مورد مبهم',
    reason: 'ارتعاش بدون تفکیک تمام‌بدن (WBV) از دست‌وبازو (HAV) ثبت شده است.',
  },
];

function findAmbiguousRule(category: string, rawName: string) {
  const norm = normalizeAgentName(rawName);
  return AMBIGUOUS_RAW_RULES.find(
    (rule) => (!rule.category || rule.category === category) && rule.matchNorms.includes(norm)
  );
}

interface CatalogSeedDef {
  id: string;
  category: AgentCatalogCategory;
  subcategory?: string | null;
  nameFa: string;
  nameEn?: string | null;
  casNo?: string | null;
  standardUnit?: string | null;
  source?: AgentCatalogSource;
  legacyHarmfulAgentId?: string | null;
  controlAgentKey?: string | null;
  needsExpertReview?: boolean;
  reviewNote?: string | null;
  aliases?: string[];
}

// 16 exact book-sourced agents (source='book', in_use=false, oel_status='none', NO invented OELs)
export const BOOK_SOURCED_AGENTS: CatalogSeedDef[] = [
  // Physical (1)
  {
    id: 'phys_cold_stress',
    category: 'physical',
    subcategory: 'دمایی',
    nameFa: 'استرس سرمایی',
    nameEn: 'Cold Stress',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۸، قطعه ch8_text_intro_788_160 (فاقد OEL در داده‌های فعلی)',
    aliases: ['استرس سرمایی', 'سرما', 'cold stress'],
  },
  // Ergonomic (4)
  {
    id: 'erg_contact_stress',
    category: 'ergonomic',
    subcategory: 'فیزیکی-ارگونومیک',
    nameFa: 'فشار تماسی',
    nameEn: 'Contact Stress',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۹، قطعه ch9_text_9.2.1_857_173',
    aliases: ['فشار تماسی', 'contact stress'],
  },
  {
    id: 'erg_static_posture',
    category: 'ergonomic',
    subcategory: 'پوسچر',
    nameFa: 'پوسچرهای استاتیک',
    nameEn: 'Static Postures',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۹، قطعه ch9_text_9.2.1_857_173',
    aliases: ['پوسچرهای استاتیک', 'پوسچر استاتیک', 'static postures'],
  },
  {
    id: 'erg_hand_tools_force',
    category: 'ergonomic',
    subcategory: 'اعمال نیرو',
    nameFa: 'کار با ابزارهای دستی/اعمال نیروی زیاد',
    nameEn: 'Hand Tools / Forceful Exertion',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۹، قطعات ch9_text_9.2.1_857_173 و ch9_table_868_p1',
    aliases: ['کار با ابزارهای دستی/اعمال نیروی زیاد', 'اعمال نیروی زیاد', 'ابزارهای دستی'],
  },
  {
    id: 'erg_physical_workload',
    category: 'ergonomic',
    subcategory: 'فیزیولوژیک',
    nameFa: 'بار کار جسمانی/خستگی فیزیولوژیک',
    nameEn: 'Physical Workload / Physiological Fatigue',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۱۴، جدول ۱۴-۱۸ (ص ۳۴۸)',
    aliases: ['بار کار جسمانی/خستگی فیزیولوژیک', 'بار کار جسمانی', 'خستگی فیزیولوژیک'],
  },
  // Biological (5)
  {
    id: 'bio_legionella',
    category: 'biological',
    subcategory: 'باکتریایی',
    nameFa: 'لژیونلا',
    nameEn: 'Legionella',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۷، قطعه ch7_table_692_p1',
    aliases: ['لژیونلا', 'legionella'],
  },
  {
    id: 'bio_bloodborne',
    category: 'biological',
    subcategory: 'خونی',
    nameFa: 'بیماری‌های منتقله از خون (هپاتیت)',
    nameEn: 'Bloodborne Pathogens (Hepatitis)',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۷، قطعه ch7_text_7.1_669_138',
    aliases: ['بیماری‌های منتقله از خون (هپاتیت)', 'هپاتیت', 'bloodborne pathogens'],
  },
  {
    id: 'bio_tb_respiratory',
    category: 'biological',
    subcategory: 'تنفسی',
    nameFa: 'سل/عوامل تنفسی',
    nameEn: 'Tuberculosis / Respiratory Pathogens',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۷، قطعه ch7_text_7.2.1_683_141',
    aliases: ['سل/عوامل تنفسی', 'سل', 'tuberculosis'],
  },
  {
    id: 'bio_bioaerosols',
    category: 'biological',
    subcategory: 'آئروسل زیستی',
    nameFa: 'آئروسل‌ها و گردوغبار زیستی',
    nameEn: 'Bioaerosols & Organic Dust',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۷، قطعه ch7_table_692_p1',
    aliases: ['آئروسل‌ها و گردوغبار زیستی', 'آئروسل زیستی', 'bioaerosols'],
  },
  {
    id: 'bio_allergens_toxins',
    category: 'biological',
    subcategory: 'آلرژن و سم زیستی',
    nameFa: 'آلرژن‌ها و سموم بیولوژیک',
    nameEn: 'Biological Allergens & Toxins',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۷، قطعه ch7_text_7.2.1_683_141',
    aliases: ['آلرژن‌ها و سموم بیولوژیک', 'سموم بیولوژیک', 'biological toxins'],
  },
  // Psychosocial (6)
  {
    id: 'psy_violence',
    category: 'psychosocial',
    subcategory: 'خشونت و رفتار',
    nameFa: 'خشونت در محیط کار',
    nameEn: 'Workplace Violence',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۱۰، قطعه ch10_text_10.1_958_188',
    aliases: ['خشونت در محیط کار', 'workplace violence'],
  },
  {
    id: 'psy_bullying',
    category: 'psychosocial',
    subcategory: 'خشونت و رفتار',
    nameFa: 'قلدری و آزار',
    nameEn: 'Bullying & Harassment',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۱۰، قطعه ch10_table_1019_p1',
    aliases: ['قلدری و آزار', 'آزار و قلدری', 'bullying'],
  },
  {
    id: 'psy_burnout',
    category: 'psychosocial',
    subcategory: 'فرسودگی',
    nameFa: 'فرسودگی شغلی',
    nameEn: 'Job Burnout',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۱۰، قطعه ch10_text_10.1_958_188 و جدول ۱۰-۲۰ (MBI)',
    aliases: ['فرسودگی شغلی', 'burnout'],
  },
  {
    id: 'psy_job_insecurity',
    category: 'psychosocial',
    subcategory: 'امنیت شغلی',
    nameFa: 'ناامنی شغلی',
    nameEn: 'Job Insecurity',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۱۰، قطعه ch10_text_10.1_958_188',
    aliases: ['ناامنی شغلی', 'job insecurity'],
  },
  {
    id: 'psy_long_hours',
    category: 'psychosocial',
    subcategory: 'زمان کار',
    nameFa: 'ساعات کاری طولانی/اضافه‌کاری',
    nameEn: 'Long Working Hours / Overtime',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۱۰، قطعات ch10_text_10.2_961_189 و ch10_table_1024_p1',
    aliases: ['ساعات کاری طولانی/اضافه‌کاری', 'ساعات کاری طولانی', 'اضافه‌کاری', 'overtime'],
  },
  {
    id: 'psy_demand_resource_imbalance',
    category: 'psychosocial',
    subcategory: 'سازمانی',
    nameFa: 'عدم تعادل انتظارات و منابع',
    nameEn: 'Demand-Resource Imbalance',
    source: 'book',
    reviewNote: 'منبع کتاب: فصل ۱۰، قطعه ch10_text_10.1_958_188 و جدول ۱۰-۱۳ (ص ۲۳۵)',
    aliases: ['عدم تعادل انتظارات و منابع', 'demand-resource imbalance'],
  },
];

// Map legacy harmful_agents (13 rows) to unified catalog IDs (no duplicates)
const LEGACY_HARMFUL_AGENT_MAP: Record<string, string> = {
  'AGT-BIO-01': 'bio_gen',
  'AGT-CHM-01': 'chem_benzene',
  'AGT-CHM-02': 'chem_toxgas',
  'AGT-CHM-03': 'chem_toxgas',
  'AGT-CHM-04': 'chem_dust',
  'AGT-ERG-01': 'erg_pc',
  'AGT-ERG-02': 'erg_lift',
  'AGT-PHY-01': 'phys_noise',
  'AGT-PHY-02': 'phys_light',
  'AGT-PHY-03': 'phys_heat',
  'AGT-PHY-04': 'phys_uv',
  'AGT-PHY-05': 'phys_elec',
  'AGT-PSY-01': 'psy_shift',
};

// Map COHRA catalog keys to unified catalog IDs where names represent the same factor
const COHRA_KEY_TO_CATALOG_ID: Record<string, string> = {
  phy_noise: 'phys_noise',
  phy_wbv: 'phys_wbv',
  phy_hav: 'phys_hav',
  phy_lighting: 'phys_light',
  phy_wbgt: 'phys_heat',
  phy_magnetic: 'phys_magnetic',
  phy_electric: 'phys_electric',
  phy_uv: 'phys_uv',
  phy_ir: 'phys_ir',
  phy_xgamma: 'phys_ion',
  erg_niosh: 'erg_lift',
  erg_rosa: 'erg_pc',
  chem_h2so4: 'chem_h2so4',
  chem_naoh: 'chem_naoh',
  chem_hcl: 'chem_hcl',
  chem_methanol: 'chem_meoh',
  chem_benzene: 'chem_benzene',
  chem_h2s: 'chem_h2s',
  chem_cl2: 'chem_cl2',
  chem_ammonia: 'chem_nh3',
};

// Individual agents discovered in risk_factor_results & OEL reference that merit canonical catalog rows
const DATA_EXTRA_AGENTS: CatalogSeedDef[] = [
  // Missing from control_action_agent (from oel_reference)
  {
    id: 'chem_h2s',
    category: 'chemical',
    subcategory: 'گاز سمی',
    nameFa: 'سولفید هیدروژن (H2S)',
    nameEn: 'Hydrogen Sulfide',
    casNo: '7783-06-4',
    standardUnit: 'ppm',
    aliases: ['سولفید هیدروژن', 'h2s', 'hydrogen sulfide'],
  },
  {
    id: 'chem_lmp',
    category: 'chemical',
    subcategory: 'نیاز به بررسی',
    nameFa: 'LMP',
    nameEn: 'LMP',
    needsExpertReview: true,
    reviewNote: 'اختصار «LMP» از oel_reference وارد شده ولی نیازمند تأیید هویت شیمیایی توسط کارشناس است؛ ردیف‌های خام فعلاً پیوند نشده‌اند.',
    aliases: [],
  },
  // Specific biological agents
  {
    id: 'bio_virus',
    category: 'biological',
    subcategory: 'ویروس',
    nameFa: 'ویروس',
    nameEn: 'Virus',
    aliases: ['ویروس', 'virus'],
  },
  {
    id: 'bio_bacteria',
    category: 'biological',
    subcategory: 'باکتری',
    nameFa: 'باکتری',
    nameEn: 'Bacteria',
    aliases: ['باکتری', 'bacteria'],
  },
  {
    id: 'bio_fungus',
    category: 'biological',
    subcategory: 'قارچ',
    nameFa: 'قارچ',
    nameEn: 'Fungus',
    aliases: ['قارچ', 'fungus'],
  },
  {
    id: 'bio_parasite',
    category: 'biological',
    subcategory: 'انگل',
    nameFa: 'انگل',
    nameEn: 'Parasite',
    aliases: ['انگل', 'parasite'],
  },
  // Specific physical agents (HAV vs WBV + magnetic/electric separated)
  {
    id: 'phys_hav',
    category: 'physical',
    subcategory: 'ارتعاش',
    nameFa: 'ارتعاش دست و بازو (HAV)',
    nameEn: 'Hand-Arm Vibration',
    standardUnit: 'm/s²',
    aliases: ['ارتعاش (دست و بازو)', 'ارتعاش دست و بازو', 'hav'],
  },
  {
    id: 'phys_wbv',
    category: 'physical',
    subcategory: 'ارتعاش',
    nameFa: 'ارتعاش تمام بدن (WBV)',
    nameEn: 'Whole-Body Vibration',
    standardUnit: 'm/s²',
    aliases: ['ارتعاش تمام بدن (wbv)', 'ارتعاش تمام بدن', 'wbv'],
  },
  {
    id: 'phys_magnetic',
    category: 'physical',
    subcategory: 'میدان الکترومغناطیسی',
    nameFa: 'میدان‌های مغناطیسی',
    nameEn: 'Magnetic Fields',
    standardUnit: 'mT',
    aliases: ['میدانهای مغناطیسی', 'میدان‌های مغناطیسی', 'چگالی شار مغناطیسی'],
  },
  {
    id: 'phys_electric',
    category: 'physical',
    subcategory: 'میدان الکترومغناطیسی',
    nameFa: 'میدان‌های الکتریکی',
    nameEn: 'Electric Fields',
    standardUnit: 'kV/m',
    aliases: ['میدانهای الکتریکی', 'میدان‌های الکتریکی', 'شدت میدان الکتریکی'],
  },
  // Specific chemicals found in risk_factor_results & COHRA
  {
    id: 'chem_morpholine',
    category: 'chemical',
    subcategory: 'آمین',
    nameFa: 'مورفولین',
    nameEn: 'Morpholine',
    casNo: '110-91-8',
    aliases: ['مورفولین', 'مورفلین', 'عوامل زیان آور شیمیایی(مورفولین)', 'morpholine'],
  },
  {
    id: 'chem_cyclohexylamine',
    category: 'chemical',
    subcategory: 'آمین',
    nameFa: 'سیکلوهگزیل‌آمین',
    nameEn: 'Cyclohexylamine',
    casNo: '108-91-8',
    aliases: [
      'سیکلو هگزیل آمین',
      'سیکلوهگزیل آمین',
      'سیکلو هگزیل امین',
      'سیکلوهگزیل‌آمین',
      'سیکو هگزیل آمین',
      'عوامل زیان آور شیمیایی (سیکلو هگزیل آمین)',
      'cyclohexylamine',
    ],
  },
  {
    id: 'chem_styrene',
    category: 'chemical',
    subcategory: 'آروماتیک / مونومر',
    nameFa: 'استایرن',
    nameEn: 'Styrene',
    casNo: '100-42-5',
    aliases: ['استایرن', 'styrene'],
  },
  {
    id: 'chem_toluene',
    category: 'chemical',
    subcategory: 'حلال آروماتیک',
    nameFa: 'تولوئن',
    nameEn: 'Toluene',
    casNo: '108-88-3',
    aliases: ['تولوئن', 'toluene'],
  },
  {
    id: 'chem_xylene',
    category: 'chemical',
    subcategory: 'حلال آروماتیک',
    nameFa: 'زایلین',
    nameEn: 'Xylene',
    casNo: '1330-20-7',
    aliases: ['زایلین', 'xylene'],
  },
  {
    id: 'chem_ethylbenzene',
    category: 'chemical',
    subcategory: 'حلال آروماتیک',
    nameFa: 'اتیل بنزن',
    nameEn: 'Ethylbenzene',
    casNo: '100-41-4',
    aliases: ['اتیل بنزن', 'ethylbenzene'],
  },
  {
    id: 'chem_hexane',
    category: 'chemical',
    subcategory: 'حلال آلیفاتیک',
    nameFa: 'هگزان (n-Hexane)',
    nameEn: 'n-Hexane',
    casNo: '110-54-3',
    aliases: ['هگزان', 'n-hexane'],
  },
  {
    id: 'chem_pentane',
    category: 'chemical',
    subcategory: 'حلال آلیفاتیک',
    nameFa: 'پنتان (n-Pentane)',
    nameEn: 'n-Pentane',
    casNo: '109-66-0',
    aliases: ['پنتان', 'n-pentane'],
  },
  {
    id: 'chem_heptane',
    category: 'chemical',
    subcategory: 'حلال آلیفاتیک',
    nameFa: 'هپتان (n-Heptane)',
    nameEn: 'n-Heptane',
    casNo: '142-82-5',
    aliases: ['هپتان', 'n-heptane', 'ان- هپتان'],
  },
  {
    id: 'chem_ethylene',
    category: 'chemical',
    subcategory: 'گاز هیدروکربنی',
    nameFa: 'اتیلن',
    nameEn: 'Ethylene',
    casNo: '74-85-1',
    aliases: ['اتیلن', 'ethylene'],
  },
  {
    id: 'chem_propylene',
    category: 'chemical',
    subcategory: 'گاز هیدروکربنی',
    nameFa: 'پروپیلن',
    nameEn: 'Propylene',
    casNo: '115-07-1',
    aliases: ['پروپیلن', 'propylene'],
  },
  {
    id: 'chem_propane',
    category: 'chemical',
    subcategory: 'گاز هیدروکربنی',
    nameFa: 'پروپان',
    nameEn: 'Propane',
    casNo: '74-98-6',
    aliases: ['پروپان', 'propane'],
  },
  {
    id: 'chem_butane',
    category: 'chemical',
    subcategory: 'گاز هیدروکربنی',
    nameFa: 'بوتان',
    nameEn: 'Butane',
    casNo: '106-97-8',
    aliases: ['بوتان', 'butane'],
  },
  {
    id: 'chem_lpg',
    category: 'chemical',
    subcategory: 'گاز هیدروکربنی',
    nameFa: 'ال پی جی (LPG)',
    nameEn: 'LPG',
    aliases: ['ال پی جی', 'lpg'],
  },
  {
    id: 'chem_gasoline',
    category: 'chemical',
    subcategory: 'سوخت',
    nameFa: 'بنزین',
    nameEn: 'Gasoline',
    casNo: '86290-81-5',
    aliases: ['بنزین', 'gasoline', 'gasoline (بنزین)'],
  },
  {
    id: 'chem_acetone',
    category: 'chemical',
    subcategory: 'حلال آلی',
    nameFa: 'استون',
    nameEn: 'Acetone',
    casNo: '67-64-1',
    aliases: ['استون', 'acetone'],
  },
  {
    id: 'chem_ethanol',
    category: 'chemical',
    subcategory: 'الکل',
    nameFa: 'اتانول',
    nameEn: 'Ethanol',
    casNo: '64-17-5',
    aliases: ['اتانول', 'ethanol'],
  },
  {
    id: 'chem_edc',
    category: 'chemical',
    subcategory: 'حلال کلره',
    nameFa: 'اتیلن دی کلراید',
    nameEn: 'Ethylene Dichloride',
    casNo: '107-06-2',
    aliases: ['اتیلن دی کلراید', 'edc'],
  },
  {
    id: 'chem_ccl4',
    category: 'chemical',
    subcategory: 'حلال کلره',
    nameFa: 'تتراکلرید کربن',
    nameEn: 'Carbon Tetrachloride',
    casNo: '56-23-5',
    aliases: ['carbon tetrachloride', 'تتراکلرید کربن'],
  },
  {
    id: 'chem_hno3',
    category: 'chemical',
    subcategory: 'اسید',
    nameFa: 'اسید نیتریک (HNO3)',
    nameEn: 'Nitric Acid',
    casNo: '7697-37-2',
    aliases: ['hno3', 'اسید نیتریک'],
  },
  {
    id: 'chem_acetic_acid',
    category: 'chemical',
    subcategory: 'اسید',
    nameFa: 'اسید استیک',
    nameEn: 'Acetic Acid',
    casNo: '64-19-7',
    aliases: ['acetic acid', 'اسید استیک'],
  },
  {
    id: 'chem_pyridine',
    category: 'chemical',
    subcategory: 'ترکیب آلی',
    nameFa: 'پیریدین',
    nameEn: 'Pyridine',
    casNo: '110-86-1',
    aliases: ['pyridine', 'پیریدین'],
  },
  {
    id: 'chem_phenol',
    category: 'chemical',
    subcategory: 'حساسیت‌زا / سمی',
    nameFa: 'فنول',
    nameEn: 'Phenol',
    casNo: '108-95-2',
    aliases: ['فنول', 'phenol'],
  },
  {
    id: 'chem_formaldehyde',
    category: 'chemical',
    subcategory: 'حساسیت‌زا / سرطان‌زا',
    nameFa: 'فرمالدهید',
    nameEn: 'Formaldehyde',
    casNo: '50-00-0',
    aliases: ['formaldehyde', 'فرمالدهید'],
  },
  {
    id: 'chem_isocyanate',
    category: 'chemical',
    subcategory: 'حساسیت‌زا',
    nameFa: 'ایزوسیانات',
    nameEn: 'Isocyanate',
    aliases: ['ایزوسیانات', 'isocyanate'],
  },
  {
    id: 'chem_naphthalene',
    category: 'chemical',
    subcategory: 'آروماتیک',
    nameFa: 'نفتالین',
    nameEn: 'Naphthalene',
    casNo: '91-20-3',
    aliases: ['نفتالین', 'naphthalene'],
  },
  {
    id: 'chem_co',
    category: 'chemical',
    subcategory: 'گاز سمی',
    nameFa: 'مونوکسید کربن (CO)',
    nameEn: 'Carbon Monoxide',
    casNo: '630-08-0',
    aliases: ['co', 'مونوکسید کربن', 'carbon monoxide (co)'],
  },
  {
    id: 'chem_no',
    category: 'chemical',
    subcategory: 'گاز سمی',
    nameFa: 'اکسید نیتروژن (NO)',
    nameEn: 'Nitric Oxide',
    casNo: '10102-43-9',
    aliases: ['no', 'اکسید نیتروژن'],
  },
  {
    id: 'chem_exhaust',
    category: 'chemical',
    subcategory: 'گاز احتراق',
    nameFa: 'دود اگزوز',
    nameEn: 'Exhaust Fumes',
    aliases: ['دود اگزوز'],
  },
  {
    id: 'chem_dust_polymer',
    category: 'chemical',
    subcategory: 'گردوغبار',
    nameFa: 'گردوغبار مواد پلیمری',
    nameEn: 'Polymer Dust',
    aliases: ['گردوغبار پلیمری', 'گردوغبار مواد پلیمری'],
  },
  {
    id: 'chem_dust_wood',
    category: 'chemical',
    subcategory: 'گردوغبار',
    nameFa: 'گردوغبار چوب',
    nameEn: 'Wood Dust',
    aliases: ['گردوغبار چوب'],
  },
  {
    id: 'chem_mn',
    category: 'chemical',
    subcategory: 'فلزات',
    nameFa: 'منگنز (Mn)',
    nameEn: 'Manganese',
    casNo: '7439-96-5',
    aliases: ['mn', 'منگنز'],
  },
  {
    id: 'chem_fe',
    category: 'chemical',
    subcategory: 'فلزات',
    nameFa: 'آهن (Fe)',
    nameEn: 'Iron',
    casNo: '7439-89-6',
    aliases: ['fe', 'آهن'],
  },
  {
    id: 'chem_zn',
    category: 'chemical',
    subcategory: 'فلزات',
    nameFa: 'روی (Zn)',
    nameEn: 'Zinc',
    casNo: '7440-66-6',
    aliases: ['zn', 'روی'],
  },
  {
    id: 'chem_solder_fume',
    category: 'chemical',
    subcategory: 'فیوم',
    nameFa: 'بخارات لحیم‌کاری',
    nameEn: 'Solder Fumes',
    aliases: ['بخارات لحیم کاری', 'بخارات لحیم‌کاری'],
  },
  {
    id: 'chem_toner',
    category: 'chemical',
    subcategory: 'ذرات',
    nameFa: 'تونر',
    nameEn: 'Toner',
    aliases: ['تونر'],
  },
  {
    id: 'chem_wd40',
    category: 'chemical',
    subcategory: 'اسپری و روان‌کننده',
    nameFa: 'اسپری WD-40',
    nameEn: 'WD-40 Spray',
    aliases: ['اسپری wd40', 'wd-40', 'wd-40 specialist air duster'],
  },
  {
    id: 'chem_paint',
    category: 'chemical',
    subcategory: 'رنگ و پوشش',
    nameFa: 'رنگ',
    nameEn: 'Paint',
    aliases: ['رنگ'],
  },
  {
    id: 'chem_oil_industrial',
    category: 'chemical',
    subcategory: 'روغن و گریس',
    nameFa: 'روغن صنعتی',
    nameEn: 'Industrial Oil',
    aliases: ['روغن', 'روغن صنعتی'],
  },
  {
    id: 'chem_grease',
    category: 'chemical',
    subcategory: 'روغن و گریس',
    nameFa: 'گریس',
    nameEn: 'Grease',
    aliases: ['گریس', 'grease (گریس نسوز/صنعتی)'],
  },
  {
    id: 'chem_oil_grease',
    category: 'chemical',
    subcategory: 'روغن و گریس',
    nameFa: 'روغن و گریس',
    nameEn: 'Oil & Grease',
    aliases: ['روغن وگریس', 'روغن و گریس'],
  },
  // Extra chemicals from DEFAULT_CHEMICALS_55 (ensuring full coverage in unified catalog)
  { id: 'chem_ferric_chloride', category: 'chemical', subcategory: 'نمک شیمیایی', nameFa: 'کلرید فریک (FeCl3)', nameEn: 'Ferric Chloride (FeCl3)' },
  { id: 'chem_citric_acid', category: 'chemical', subcategory: 'اسید', nameFa: 'اسید سیتریک', nameEn: 'Citric Acid (C6H8O7)' },
  { id: 'chem_edta', category: 'chemical', subcategory: 'شلات‌کننده', nameFa: 'EDTA', nameEn: 'EDTA (C10H16N2O8)' },
  { id: 'chem_phosphoric_acid', category: 'chemical', subcategory: 'اسید', nameFa: 'اسید فسفریک (H3PO4)', nameEn: 'Phosphoric acid (H3PO4)' },
  { id: 'chem_koh', category: 'chemical', subcategory: 'قلیایی', nameFa: 'هیدروکسید پتاسیم (KOH)', nameEn: 'Potassium Hydroxide (KOH)' },
  { id: 'chem_libr', category: 'chemical', subcategory: 'نمک شیمیایی', nameFa: 'لیتیوم بروماید (LiBr)', nameEn: 'Lithium bromide (LiBr)' },
  { id: 'chem_dtbp', category: 'chemical', subcategory: 'پراکسید آلی', nameFa: 'دی-ترت-بوتیل پراکسید (DTBP)', nameEn: 'Di-tert-butyl peroxide (DTBP)' },
  { id: 'chem_copper_sulfate', category: 'chemical', subcategory: 'نمک فلزی', nameFa: 'سولفات مس (II)', nameEn: 'Copper (II) Sulfate, Pentahydrate' },
  { id: 'chem_antiscalant', category: 'chemical', subcategory: 'تصفیه آب', nameFa: 'آنتی‌اسکالانت', nameEn: 'Antiscalant' },
  { id: 'chem_polyelectrolyte_anionic', category: 'chemical', subcategory: 'تصفیه آب', nameFa: 'پلی‌الکترولیت آنیونی', nameEn: 'Anionic Polyelectrolyte' },
  { id: 'chem_polyelectrolyte_cationic', category: 'chemical', subcategory: 'تصفیه آب', nameFa: 'پلی‌الکترولیت کاتیونی', nameEn: 'Cationic Polyelectrolyte' },
  { id: 'chem_polyphosphate', category: 'chemical', subcategory: 'تصفیه آب', nameFa: 'پلی‌فسفات', nameEn: 'Polyphosphate' },
  { id: 'chem_sodium_sulfite', category: 'chemical', subcategory: 'تصفیه آب', nameFa: 'سولفیت سدیم کاتالیزشده', nameEn: 'Catalyzed Sodium Sulfite (Na2SO3)' },
  { id: 'chem_ro_cleaners', category: 'chemical', subcategory: 'تصفیه آب', nameFa: 'شوینده‌های RO', nameEn: 'RO CLEANERS' },
  { id: 'chem_anion_resin', category: 'chemical', subcategory: 'رزین', nameFa: 'رزین تبادل آنیونی', nameEn: 'ANION EXCHANGE RESIN' },
  { id: 'chem_cation_resin', category: 'chemical', subcategory: 'رزین', nameFa: 'رزین تبادل کاتیونی', nameEn: 'CATION EXCHANGE RESIN' },
  { id: 'chem_activated_carbon', category: 'chemical', subcategory: 'جاذب', nameFa: 'کربن فعال', nameEn: 'ACTIVATED CARBON' },
  { id: 'chem_cw_corrosion_inhibitor', category: 'chemical', subcategory: 'تصفیه آب', nameFa: 'بازدارنده خوردگی برج خنک‌کننده', nameEn: 'CW Corrosion Inhibitor' },
  { id: 'chem_cw_dispersant', category: 'chemical', subcategory: 'تصفیه آب', nameFa: 'پراکنده‌ساز برج خنک‌کننده', nameEn: 'CW Dispersant' },
  { id: 'chem_emulsion_breaker', category: 'chemical', subcategory: 'فرآیندی', nameFa: 'امولسیون‌شکن', nameEn: 'Emulsion Breaker' },
  { id: 'chem_activated_alumina', category: 'chemical', subcategory: 'جاذب', nameFa: 'آلومینای فعال', nameEn: 'ACTIVATED ALUMINA' },
  { id: 'chem_molecular_sieve_5a', category: 'chemical', subcategory: 'جاذب', nameFa: 'مولکولار سیو 5A', nameEn: 'MOLECULAR SIEVE 5A' },
  { id: 'chem_molecular_sieve_13x', category: 'chemical', subcategory: 'جاذب', nameFa: 'مولکولار سیو 13X', nameEn: 'MOLECULAR SIEVE 13X' },
  { id: 'chem_coolanol', category: 'chemical', subcategory: 'روغن و خنک‌کننده', nameFa: 'کولانول (روغن خنک‌کننده)', nameEn: 'Coolanol liquid' },
  { id: 'chem_anti_seize', category: 'chemical', subcategory: 'خمیر صنعتی', nameFa: 'خمیر ضد گریپاژ', nameEn: 'Anti Seize' },
  { id: 'chem_glue', category: 'chemical', subcategory: 'چسب', nameFa: 'چسب‌های اپوکسی و پلی‌اورتان', nameEn: 'Glue (Epoxy/Polyurethane)' },
  { id: 'chem_magnaglo', category: 'chemical', subcategory: 'تست غیرمخرب', nameFa: 'آئروسل مگناگلو 14HF', nameEn: 'MAGNAGLO 14HF Aerosol' },
];

// Explicit deterministic synonym groups required by Stage 3 Section 1.2
const EXPLICIT_SYNONYM_ALIASES: Array<{ agentId: string; rawAliases: string[] }> = [
  { agentId: 'chem_h2so4', rawAliases: ['اسید سولفوریک', 'H2SO4', 'h2so4'] },
  {
    agentId: 'chem_nh3',
    rawAliases: ['آمونیاک', 'NH3', 'امونیاک', 'عوامل زیان آور شیمیایی(آمونیاک)'],
  },
  {
    agentId: 'chem_naoh',
    rawAliases: [
      'سود سوزآور',
      'سود سوز آور',
      'سود سوز اور',
      'NAOH',
      'NaoH',
      'سود',
      'سود سوز آور(NAOH)',
      'سود سوز آور (NAOH)',
    ],
  },
  { agentId: 'chem_hcl', rawAliases: ['اسید کلریدریک', 'HCL', 'جوهر نمک'] },
  { agentId: 'chem_cl2', rawAliases: ['کلر', 'CL', 'CL2'] },
  {
    agentId: 'chem_butadiene',
    rawAliases: ['1,3-بوتادین', '1,3-BUTADIENE', '1و3بوتادین', '1.3-BUTADIENE'],
  },
  {
    agentId: 'chem_dust',
    rawAliases: ['گردوغبار', 'گردوغبار کلی', 'گرد و غبار', 'گردو غبار', 'گردوغبارکلی', 'گرد و غبار عمومی'],
  },
  {
    agentId: 'chem_weld',
    rawAliases: ['فیوم جوشکاری', 'فیوم جوشکای', 'فیوم', 'گازهای جوشکاری'],
  },
  { agentId: 'phys_light', rawAliases: ['روشنایی', 'روشنایی نامناسب'] },
  { agentId: 'phys_ion', rawAliases: ['پرتوهای یونیزه بویژه X', 'اشعه گاما', 'پرتوهای یونیزان'] },
  { agentId: 'phys_heat', rawAliases: ['استرس حرارتی', 'استرس حرارتی (WBGT)'] },
  {
    agentId: 'erg_stand',
    rawAliases: ['ایستادن/راه رفتن طولانی', 'ایستادن/ راه رفتن طولانی'],
  },
  {
    agentId: 'erg_bend',
    rawAliases: [
      'خم کردن تکراری',
      'خم کردن تکراری(نام اندام)',
      'خم کردن تکراری (نام اندام)',
      'خم کردن تکراری(مچ دست )گردن- شانه کمر',
    ],
  },
];

function slugifyCatalogIdFromCohra(cohraKey: string, category: AgentCatalogCategory): string {
  const mapped = COHRA_KEY_TO_CATALOG_ID[cohraKey];
  if (mapped) return mapped;
  if (cohraKey.startsWith('phy_')) return `phys_${cohraKey.slice(4)}`;
  if (cohraKey.startsWith('chem_')) return cohraKey;
  if (cohraKey.startsWith('erg_')) return cohraKey;
  if (cohraKey.startsWith('bio_')) return cohraKey;
  if (cohraKey.startsWith('psy_')) return cohraKey;
  return `${category}_${cohraKey}`;
}

/**
 * Deterministic, idempotent builder for Stage 3 Unified Agent Catalog.
 * Never deletes or overwrites raw factor_name / agent_name / OEL values in source tables.
 * Exception: fixes category of `ویروس` from ergonomic -> biological with audit_log + job_change_history.
 */
export async function buildAndSyncAgentCatalog(options?: {
  batchId?: string;
  actorRole?: string;
  actorUsername?: string | null;
}): Promise<AgentCatalogBuildReport> {
  const batchId = options?.batchId || AGENT_CATALOG_BATCH_ID;
  const actorRole = options?.actorRole || 'system_migration';
  await ensureRelationalCohraSchema();

  const virusFixedJobsSet = new Set<string>();
  let virusCategoryFixedRows = 0;

  await withDbTransaction(async (run) => {
    const seedMap = new Map<string, CatalogSeedDef>();
    const addSeed = (def: CatalogSeedDef) => {
      const existing = seedMap.get(def.id);
      if (!existing) {
        seedMap.set(def.id, { ...def, aliases: [...(def.aliases || [])] });
      } else {
        existing.subcategory = existing.subcategory ?? def.subcategory;
        existing.nameEn = existing.nameEn ?? def.nameEn;
        existing.casNo = existing.casNo ?? def.casNo;
        existing.standardUnit = existing.standardUnit ?? def.standardUnit;
        existing.legacyHarmfulAgentId = existing.legacyHarmfulAgentId ?? def.legacyHarmfulAgentId;
        existing.controlAgentKey = existing.controlAgentKey ?? def.controlAgentKey;
        if (def.needsExpertReview) existing.needsExpertReview = true;
        if (def.reviewNote && !existing.reviewNote) existing.reviewNote = def.reviewNote;
        const mergedAliases = new Set([...(existing.aliases || []), ...(def.aliases || [])]);
        existing.aliases = Array.from(mergedAliases);
      }
    };

    // 1. Base from control_action_agent (45 rows)
    const ctrlAgents = await run<{ key: string; category: string; canonical_name: string }>(
      `SELECT key, category, canonical_name FROM control_action_agent ORDER BY category, key;`
    );
    for (const ca of ctrlAgents) {
      if (!isValidCategory(ca.category)) continue;
      addSeed({
        id: ca.key,
        category: ca.category,
        nameFa: ca.canonical_name.trim(),
        source: 'data',
        controlAgentKey: ca.key,
        aliases: [ca.canonical_name.trim()],
      });
    }

    // 2. Extra data agents (incl. chem_h2s, chem_lmp, individual chemicals/bio/phys, DEFAULT_CHEMICALS_55 extras)
    for (const def of DATA_EXTRA_AGENTS) {
      addSeed({ ...def, source: def.source || 'data' });
    }

    // 3. COHRA_EXPOSURE_CATALOG (56 rows)
    for (const item of COHRA_EXPOSURE_CATALOG) {
      const targetId = slugifyCatalogIdFromCohra(item.catalogKey, item.category);
      const isExisting = seedMap.has(targetId);
      addSeed({
        id: targetId,
        category: item.category,
        nameFa: item.name,
        standardUnit: item.unit || null,
        source: 'data',
        aliases: isExisting ? [item.name] : [item.name],
      });
    }

    // 4. Legacy harmful_agents (13 rows) — mapped without duplicating
    const legacyRows = await run<{ id: string; name: string; category: string }>(
      `SELECT id, name, category FROM harmful_agents ORDER BY id;`
    );
    for (const leg of legacyRows) {
      const mappedId = LEGACY_HARMFUL_AGENT_MAP[leg.id];
      if (mappedId && seedMap.has(mappedId)) {
        const entry = seedMap.get(mappedId)!;
        if (!entry.legacyHarmfulAgentId) {
          entry.legacyHarmfulAgentId = leg.id;
        }
      } else if (isValidCategory(leg.category)) {
        addSeed({
          id: `legacy_${leg.id.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          category: leg.category,
          nameFa: leg.name,
          source: 'legacy',
          legacyHarmfulAgentId: leg.id,
        });
      }
    }

    // 5. Book-sourced agents (16 rows) — strictly source='book', in_use=false, oel_status='none'
    for (const bookDef of BOOK_SOURCED_AGENTS) {
      addSeed({ ...bookDef, source: 'book' });
    }

    // 6. Load oel_reference (ONLY source for catalog OEL right now)
    const oelRefRows = await run<{
      agent_key: string;
      matched_control_agent_key: string | null;
      oel_value: string | null;
      unit: string | null;
      basis: string;
      conflict: boolean;
      conflict_candidates: string | null;
    }>(`
      SELECT agent_key, matched_control_agent_key, oel_value, unit, basis, conflict, conflict_candidates
      FROM oel_reference;
    `);
    const oelByKey = new Map<string, typeof oelRefRows[number]>();
    for (const r of oelRefRows) {
      oelByKey.set(r.agent_key, r);
      if (r.matched_control_agent_key && !oelByKey.has(r.matched_control_agent_key)) {
        oelByKey.set(r.matched_control_agent_key, r);
      }
    }

    // Upsert all agent_catalog rows idempotently
    for (const def of seedMap.values()) {
      const oel = def.source === 'book' ? undefined : oelByKey.get(def.id);
      let oelTwa: number | null = null;
      let oelStel: number | null = null;
      const oelC: number | null = null;
      let oelSourceRef: string | null = null;
      let oelStatus: AgentOelStatus = 'none';
      let standardUnit: string | null = def.standardUnit || null;
      let needsReview = Boolean(def.needsExpertReview);
      let reviewNote: string | null = def.reviewNote || null;

      if (oel) {
        oelSourceRef = 'oel_reference';
        if (oel.conflict) {
          // Conflicting OEL: leave numeric OEL empty and mark conflict + review note
          oelStatus = 'conflict';
          needsReview = true;
          const candText = oel.conflict_candidates ? ` (${oel.conflict_candidates})` : '';
          reviewNote = reviewNote
            ? `${reviewNote} | تعارض مقادیر OEL در داده‌های خام${candText}`
            : `تعارض مقادیر OEL در داده‌های خام${candText}`;
        } else if (oel.oel_value !== null && Number.isFinite(Number(oel.oel_value))) {
          oelStatus = 'provisional';
          if (oel.basis === 'STEL') {
            oelStel = Number(oel.oel_value);
          } else {
            oelTwa = Number(oel.oel_value);
          }
          if (!standardUnit && oel.unit) {
            standardUnit = oel.unit;
          }
        }
      }

      // Note: do NOT override manually edited rows on re-run; only upsert deterministic fields
      await run(
        `
        INSERT INTO agent_catalog (
          id, category, subcategory, name_fa, name_en, cas_no, standard_unit,
          oel_twa, oel_stel, oel_c, oel_source_ref, oel_status,
          is_active, in_use, source, legacy_harmful_agent_id, control_agent_key,
          needs_expert_review, review_note, updated_at
        )
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE,FALSE,$13,$14,$15,$16,$17,CURRENT_TIMESTAMP)
        ON CONFLICT (id) DO UPDATE SET
          category = EXCLUDED.category,
          subcategory = COALESCE(agent_catalog.subcategory, EXCLUDED.subcategory),
          name_fa = CASE WHEN agent_catalog.source = 'manual' THEN agent_catalog.name_fa ELSE EXCLUDED.name_fa END,
          name_en = COALESCE(agent_catalog.name_en, EXCLUDED.name_en),
          cas_no = COALESCE(agent_catalog.cas_no, EXCLUDED.cas_no),
          standard_unit = COALESCE(agent_catalog.standard_unit, EXCLUDED.standard_unit),
          oel_twa = CASE WHEN agent_catalog.oel_status = 'verified' THEN agent_catalog.oel_twa ELSE EXCLUDED.oel_twa END,
          oel_stel = CASE WHEN agent_catalog.oel_status = 'verified' THEN agent_catalog.oel_stel ELSE EXCLUDED.oel_stel END,
          oel_source_ref = CASE WHEN agent_catalog.oel_status = 'verified' THEN agent_catalog.oel_source_ref ELSE EXCLUDED.oel_source_ref END,
          oel_status = CASE WHEN agent_catalog.oel_status = 'verified' THEN agent_catalog.oel_status ELSE EXCLUDED.oel_status END,
          legacy_harmful_agent_id = COALESCE(agent_catalog.legacy_harmful_agent_id, EXCLUDED.legacy_harmful_agent_id),
          control_agent_key = COALESCE(agent_catalog.control_agent_key, EXCLUDED.control_agent_key),
          needs_expert_review = CASE WHEN agent_catalog.source = 'manual' THEN agent_catalog.needs_expert_review ELSE EXCLUDED.needs_expert_review END,
          review_note = CASE WHEN agent_catalog.source = 'manual' THEN agent_catalog.review_note ELSE COALESCE(EXCLUDED.review_note, agent_catalog.review_note) END,
          updated_at = CURRENT_TIMESTAMP;
        `,
        [
          def.id,
          def.category,
          def.subcategory || null,
          def.nameFa,
          def.nameEn || null,
          def.casNo || null,
          standardUnit,
          oelTwa,
          oelStel,
          oelC,
          oelSourceRef,
          oelStatus,
          def.source || 'data',
          def.legacyHarmfulAgentId || null,
          def.controlAgentKey || null,
          needsReview,
          reviewNote,
        ]
      );
    }

    // 7. Build deterministic alias dictionary (never add ambiguous/noise labels as aliases!)
    const aliasInserts = new Map<string, { aliasRaw: string; agentId: string; source: string; confidence: number }>();
    const registerAlias = (raw: string, agentId: string, source: string, confidence = 1.0) => {
      if (!seedMap.has(agentId)) return;
      const trimmed = String(raw || '').trim();
      if (!trimmed) return;
      const norm = normalizeAgentName(trimmed);
      if (!norm) return;
      // Block ambiguous/invalid raw names from ever auto-linking!
      const cat = seedMap.get(agentId)!.category;
      if (findAmbiguousRule(cat, trimmed)) return;
      if (!aliasInserts.has(norm)) {
        aliasInserts.set(norm, { aliasRaw: trimmed, agentId, source, confidence });
      }
    };

    // Priority 1: Explicit synonym groups (highest precision for Stage 3 requirements)
    for (const grp of EXPLICIT_SYNONYM_ALIASES) {
      for (const raw of grp.rawAliases) {
        registerAlias(raw, grp.agentId, 'synonym_group', 1.0);
      }
    }

    // Priority 2: Canonical names & defined aliases of seed entries
    for (const def of seedMap.values()) {
      registerAlias(def.nameFa, def.id, def.source === 'book' ? 'book' : 'canonical', 1.0);
      if (def.nameEn) registerAlias(def.nameEn, def.id, def.source === 'book' ? 'book' : 'canonical', 1.0);
      for (const al of def.aliases || []) {
        registerAlias(al, def.id, def.source === 'book' ? 'book' : 'data', 0.98);
      }
    }

    // Priority 3: Import ALL control_action_alias (138 rows), mapping exact individual chemicals first
    const ctrlAliases = await run<{ alias_raw: string; alias_norm: string; agent_key: string }>(
      `SELECT alias_raw, alias_norm, agent_key FROM control_action_alias ORDER BY id;`
    );
    for (const ca of ctrlAliases) {
      if (seedMap.has(ca.agent_key)) {
        registerAlias(ca.alias_raw, ca.agent_key, 'control_action_alias', 0.95);
      }
    }

    // Upsert aliases cleanly
    for (const [aliasNorm, meta] of aliasInserts.entries()) {
      await run(
        `
        INSERT INTO agent_catalog_alias (alias_raw, alias_norm, agent_id, source, confidence)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (alias_norm) DO UPDATE SET
          agent_id = CASE WHEN agent_catalog_alias.source = 'manual' THEN agent_catalog_alias.agent_id ELSE EXCLUDED.agent_id END,
          source = CASE WHEN agent_catalog_alias.source = 'manual' THEN agent_catalog_alias.source ELSE EXCLUDED.source END;
        `,
        [meta.aliasRaw, aliasNorm, meta.agentId, meta.source, meta.confidence]
      );
    }

    // Reload complete alias map from DB for linking (includes any manual aliases)
    const dbAliases = await run<{ alias_norm: string; agent_id: string; category: string }>(`
      SELECT a.alias_norm, a.agent_id, c.category
      FROM agent_catalog_alias a
      JOIN agent_catalog c ON c.id = a.agent_id
      WHERE c.is_active = TRUE;
    `);
    const resolverMap = new Map<string, { agentId: string; category: string }>();
    for (const row of dbAliases) {
      resolverMap.set(row.alias_norm, { agentId: row.agent_id, category: row.category });
    }

    // 8. Category fix: `ویروس` currently under `ergonomic` (10 rows) -> `biological` + `bio_virus`
    //    Log before/after in BOTH audit_log AND job_change_history!
    const misclassifiedVirusRfr = await run<{
      id: number;
      assessment_id: number;
      job_id: string;
      category: string;
      factor_name: string;
      factor_key: string;
      agent_id: string | null;
    }>(`
      SELECT r.id, r.assessment_id, ra.job_id, r.category, r.factor_name, r.factor_key, r.agent_id
      FROM risk_factor_results r
      JOIN risk_assessments ra ON ra.id = r.assessment_id
      WHERE r.is_demo = FALSE
        AND r.is_superseded = FALSE
        AND r.category = 'ergonomic'
        AND TRIM(r.factor_name) = 'ویروس'
      ORDER BY r.id;
    `);

    for (const row of misclassifiedVirusRfr) {
      await run(
        `
        UPDATE risk_factor_results
        SET category = 'biological', agent_id = 'bio_virus'
        WHERE id = $1;
        `,
        [row.id]
      );
      virusCategoryFixedRows += 1;
      virusFixedJobsSet.add(row.job_id);

      await run(
        `
        INSERT INTO audit_log (entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id)
        VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,'system',$9);
        `,
        [
          'risk_factor_results',
          String(row.id),
          'fix_category',
          'category',
          actorRole,
          JSON.stringify({ category: row.category, factor_name: row.factor_name, agent_id: row.agent_id }),
          JSON.stringify({ category: 'biological', factor_name: row.factor_name, agent_id: 'bio_virus' }),
          'اصلاح دسته‌بندی عامل «ویروس» از ارگونومیک به بیولوژیکی (مرحلهٔ ۳)',
          batchId,
        ]
      );

      await recordJobChange(run, {
        jobId: row.job_id,
        batchId,
        actorRole,
        actorUsername: options?.actorUsername || null,
        source: 'system',
        reason: 'اصلاح دسته‌بندی «ویروس» از ارگونومیک به بیولوژیکی',
        entries: [
          {
            eventType: 'exposure_updated',
            entityType: 'risk_result',
            entityId: String(row.id),
            fieldName: 'category',
            oldValue: 'ارگونومیک (ergonomic)',
            newValue: 'بیولوژیکی (biological)',
            summaryFa: `اصلاح دسته‌بندی عامل «${row.factor_name}» از ارگونومیک به بیولوژیکی (مرحلهٔ ۳)`,
            reason: 'اصلاح دسته‌بندی «ویروس» از ارگونومیک به بیولوژیکی',
          },
        ],
      });
    }

    // Also check exposure_activity_exposures for any ergonomic `ویروس`
    const misclassifiedVirusEae = await run<{
      id: string;
      job_id: string;
      category: string;
      agent_name: string;
    }>(`
      SELECT id, job_id, category, agent_name
      FROM exposure_activity_exposures
      WHERE category = 'ergonomic' AND TRIM(agent_name) = 'ویروس'
      ORDER BY id;
    `);
    for (const row of misclassifiedVirusEae) {
      await run(
        `
        UPDATE exposure_activity_exposures
        SET category = 'biological', agent_id = 'bio_virus'
        WHERE id = $1;
        `,
        [row.id]
      );
      virusCategoryFixedRows += 1;
      virusFixedJobsSet.add(row.job_id);
      await run(
        `
        INSERT INTO audit_log (entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id)
        VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,$8,'system',$9);
        `,
        [
          'exposure_activity_exposures',
          row.id,
          'fix_category',
          'category',
          actorRole,
          JSON.stringify({ category: row.category, agent_name: row.agent_name }),
          JSON.stringify({ category: 'biological', agent_name: row.agent_name, agent_id: 'bio_virus' }),
          'اصلاح دسته‌بندی عامل «ویروس» از ارگونومیک به بیولوژیکی در مواجهه‌ها (مرحلهٔ ۳)',
          batchId,
        ]
      );
      await recordJobChange(run, {
        jobId: row.job_id,
        batchId,
        actorRole,
        actorUsername: options?.actorUsername || null,
        source: 'system',
        reason: 'اصلاح دسته‌بندی «ویروس» از ارگونومیک به بیولوژیکی',
        entries: [
          {
            eventType: 'exposure_updated',
            entityType: 'exposure',
            entityId: row.id,
            fieldName: 'category',
            oldValue: 'ارگونومیک (ergonomic)',
            newValue: 'بیولوژیکی (biological)',
            summaryFa: `اصلاح دسته‌بندی مواجهه «${row.agent_name}» از ارگونومیک به بیولوژیکی (مرحلهٔ ۳)`,
            reason: 'اصلاح دسته‌بندی «ویروس» از ارگونومیک به بیولوژیکی',
          },
        ],
      });
    }

    // 9. Link risk_factor_results.agent_id deterministically (raw factor_name untouched!)
    const distinctRfr = await run<{ category: string; factor_name: string }>(`
      SELECT DISTINCT category, factor_name
      FROM risk_factor_results
      WHERE is_demo = FALSE AND is_superseded = FALSE;
    `);
    for (const row of distinctRfr) {
      if (findAmbiguousRule(row.category, row.factor_name)) {
        await run(
          `
          UPDATE risk_factor_results
          SET agent_id = NULL
          WHERE is_demo = FALSE AND is_superseded = FALSE
            AND category = $1 AND factor_name = $2 AND agent_id IS NOT NULL;
          `,
          [row.category, row.factor_name]
        );
        continue;
      }
      const norm = normalizeAgentName(row.factor_name);
      const match = resolverMap.get(norm);
      if (match && match.category === row.category) {
        await run(
          `
          UPDATE risk_factor_results
          SET agent_id = $1
          WHERE is_demo = FALSE AND is_superseded = FALSE
            AND category = $2 AND factor_name = $3
            AND (agent_id IS DISTINCT FROM $1);
          `,
          [match.agentId, row.category, row.factor_name]
        );
      } else {
        // Explicit fallback for compact normalization (only if category matches)
        const compact = normalizeAgentCompactKey(row.factor_name);
        let fallbackAgentId: string | null = null;
        if (compact === '13بوتادین' || compact === '13butadiene') fallbackAgentId = 'chem_butadiene';
        if (fallbackAgentId && seedMap.get(fallbackAgentId)?.category === row.category) {
          await run(
            `
            UPDATE risk_factor_results
            SET agent_id = $1
            WHERE is_demo = FALSE AND is_superseded = FALSE
              AND category = $2 AND factor_name = $3
              AND (agent_id IS DISTINCT FROM $1);
            `,
            [fallbackAgentId, row.category, row.factor_name]
          );
        }
      }
    }

    // 10. Link exposure_activity_exposures.agent_id deterministically (raw agent_name untouched!)
    const distinctEae = await run<{ category: string; agent_name: string }>(`
      SELECT DISTINCT category, agent_name
      FROM exposure_activity_exposures;
    `);
    for (const row of distinctEae) {
      if (findAmbiguousRule(row.category, row.agent_name)) {
        await run(
          `
          UPDATE exposure_activity_exposures
          SET agent_id = NULL
          WHERE category = $1 AND agent_name = $2 AND agent_id IS NOT NULL;
          `,
          [row.category, row.agent_name]
        );
        continue;
      }
      const norm = normalizeAgentName(row.agent_name);
      const match = resolverMap.get(norm);
      if (match && match.category === row.category) {
        await run(
          `
          UPDATE exposure_activity_exposures
          SET agent_id = $1
          WHERE category = $2 AND agent_name = $3
            AND (agent_id IS DISTINCT FROM $1);
          `,
          [match.agentId, row.category, row.agent_name]
        );
      }
    }

    // 11. Recompute agent_catalog.in_use strictly from linked rows
    await run(`
      UPDATE agent_catalog c
      SET in_use = (
        EXISTS (
          SELECT 1 FROM risk_factor_results r
          WHERE r.agent_id = c.id AND r.is_demo = FALSE AND r.is_superseded = FALSE
        )
        OR EXISTS (
          SELECT 1 FROM exposure_activity_exposures e
          WHERE e.agent_id = c.id
        )
      ),
      updated_at = CURRENT_TIMESTAMP;
    `);

    // 12. Write ONE summary batch audit_log entry for the structural agent_id linking (no per-job history!)
    const [rfrStats] = await run<{ total: number; linked: number }>(`
      SELECT COUNT(*)::int AS total, COUNT(agent_id)::int AS linked
      FROM risk_factor_results
      WHERE is_demo = FALSE AND is_superseded = FALSE;
    `);
    const [eaeStats] = await run<{ total: number; linked: number }>(`
      SELECT COUNT(*)::int AS total, COUNT(agent_id)::int AS linked
      FROM exposure_activity_exposures;
    `);
    const [catStats] = await run<{ total: number }>(`SELECT COUNT(*)::int AS total FROM agent_catalog;`);
    const [alStats] = await run<{ total: number }>(`SELECT COUNT(*)::int AS total FROM agent_catalog_alias;`);

    await run(
      `
      INSERT INTO audit_log (entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id)
      VALUES ($1,$2,$3,$4,$5,NULL,$6::jsonb,$7,'system',$8);
      `,
      [
        'agent_catalog',
        'stage3_build',
        'build_and_link',
        'agent_id',
        actorRole,
        JSON.stringify({
          totalAgents: Number(catStats?.total ?? 0),
          totalAliases: Number(alStats?.total ?? 0),
          riskRowsTotal: Number(rfrStats?.total ?? 0),
          riskRowsLinked: Number(rfrStats?.linked ?? 0),
          riskRowsUnlinked: Number(rfrStats?.total ?? 0) - Number(rfrStats?.linked ?? 0),
          exposureRowsTotal: Number(eaeStats?.total ?? 0),
          exposureRowsLinked: Number(eaeStats?.linked ?? 0),
          exposureRowsUnlinked: Number(eaeStats?.total ?? 0) - Number(eaeStats?.linked ?? 0),
          virusCategoryFixedRows,
        }),
        'ساخت کاتالوگ واحد عوامل (agent_catalog) و پیوند ساختاری agent_id بدون تغییر نام‌های خام',
        batchId,
      ]
    );
  });

  return buildAgentCatalogReport({
    batchId,
    virusCategoryFixedRows,
    virusCategoryFixedJobs: Array.from(virusFixedJobsSet),
  });
}

export async function buildAgentCatalogReport(meta?: {
  batchId?: string;
  virusCategoryFixedRows?: number;
  virusCategoryFixedJobs?: string[];
}): Promise<AgentCatalogBuildReport> {
  await ensureRelationalCohraSchema();

  const catRows = await executeSql<{ category: string; cnt: number }>(`
    SELECT category, COUNT(*)::int AS cnt FROM agent_catalog GROUP BY category ORDER BY category;
  `);
  const srcRows = await executeSql<{ source: string; cnt: number }>(`
    SELECT source, COUNT(*)::int AS cnt FROM agent_catalog GROUP BY source ORDER BY source;
  `);
  const oelRows = await executeSql<{ oel_status: string; cnt: number }>(`
    SELECT oel_status, COUNT(*)::int AS cnt FROM agent_catalog GROUP BY oel_status ORDER BY oel_status;
  `);
  const [alCnt] = await executeSql<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM agent_catalog_alias;`);
  const [rfrStats] = await executeSql<{ total: number; linked: number }>(`
    SELECT COUNT(*)::int AS total, COUNT(agent_id)::int AS linked
    FROM risk_factor_results
    WHERE is_demo = FALSE AND is_superseded = FALSE;
  `);
  const [eaeStats] = await executeSql<{ total: number; linked: number }>(`
    SELECT COUNT(*)::int AS total, COUNT(agent_id)::int AS linked
    FROM exposure_activity_exposures;
  `);

  const unlinkedRfr = await executeSql<{ category: string; raw_name: string; cnt: number }>(`
    SELECT category, TRIM(factor_name) AS raw_name, COUNT(*)::int AS cnt
    FROM risk_factor_results
    WHERE is_demo = FALSE AND is_superseded = FALSE AND agent_id IS NULL
    GROUP BY category, TRIM(factor_name)
    ORDER BY cnt DESC, category, raw_name;
  `);
  const unlinkedEae = await executeSql<{ category: string; raw_name: string; cnt: number }>(`
    SELECT category, TRIM(agent_name) AS raw_name, COUNT(*)::int AS cnt
    FROM exposure_activity_exposures
    WHERE agent_id IS NULL
    GROUP BY category, TRIM(agent_name)
    ORDER BY cnt DESC, category, raw_name;
  `);

  const reviewQueue: ReviewQueueItem[] = [];
  for (const r of unlinkedRfr) {
    const rule = findAmbiguousRule(r.category, r.raw_name);
    reviewQueue.push({
      table: 'risk_factor_results',
      category: r.category,
      rawName: r.raw_name,
      rowCount: Number(r.cnt),
      label: rule?.label || 'نیاز به بررسی کارشناسی',
      reason: rule?.reason || 'نگاشت قطعی در کاتالوگ پیدا نشد؛ agent_id برابر NULL نگه‌داشته شد.',
    });
  }
  for (const e of unlinkedEae) {
    const rule = findAmbiguousRule(e.category, e.raw_name);
    reviewQueue.push({
      table: 'exposure_activity_exposures',
      category: e.category,
      rawName: e.raw_name,
      rowCount: Number(e.cnt),
      label: rule?.label || 'نیاز به بررسی کارشناسی',
      reason: rule?.reason || 'نگاشت قطعی در کاتالوگ پیدا نشد؛ agent_id برابر NULL نگه‌داشته شد.',
    });
  }

  const bookRows = await executeSql<{ id: string; category: string; name_fa: string; review_note: string | null }>(`
    SELECT id, category, name_fa, review_note FROM agent_catalog WHERE source = 'book' ORDER BY category, id;
  `);

  const countsByCategory: Record<string, number> = {};
  let totalAgents = 0;
  for (const r of catRows) {
    countsByCategory[r.category] = Number(r.cnt);
    totalAgents += Number(r.cnt);
  }
  const countsBySource: Record<string, number> = {};
  for (const r of srcRows) countsBySource[r.source] = Number(r.cnt);
  const countsByOelStatus: Record<string, number> = {};
  for (const r of oelRows) countsByOelStatus[r.oel_status] = Number(r.cnt);

  return {
    batchId: meta?.batchId || AGENT_CATALOG_BATCH_ID,
    totalAgents,
    countsByCategory,
    countsBySource,
    countsByOelStatus,
    totalAliases: Number(alCnt?.cnt ?? 0),
    riskRowsTotal: Number(rfrStats?.total ?? 0),
    riskRowsLinked: Number(rfrStats?.linked ?? 0),
    riskRowsUnlinked: Number(rfrStats?.total ?? 0) - Number(rfrStats?.linked ?? 0),
    exposureRowsTotal: Number(eaeStats?.total ?? 0),
    exposureRowsLinked: Number(eaeStats?.linked ?? 0),
    exposureRowsUnlinked: Number(eaeStats?.total ?? 0) - Number(eaeStats?.linked ?? 0),
    virusCategoryFixedRows: meta?.virusCategoryFixedRows ?? 0,
    virusCategoryFixedJobs: meta?.virusCategoryFixedJobs ?? [],
    reviewQueue,
    bookAgents: bookRows.map((b) => ({
      id: b.id,
      category: b.category,
      nameFa: b.name_fa,
      ref: b.review_note || '',
    })),
  };
}

// =========================================================================
// QUERY & CRUD SERVICES (Parameterized SQL, No Hard Delete)
// =========================================================================

export async function listAgentCatalog(filter: AgentCatalogListFilter = {}): Promise<AgentCatalogListResult> {
  await ensureRelationalCohraSchema();

  const conditions: string[] = [];
  const params: SqlParam[] = [];

  if (!filter.includeInactive) {
    conditions.push(`c.is_active = TRUE`);
  }
  if (filter.inUseOnly) {
    conditions.push(`c.in_use = TRUE`);
  }
  if (filter.needsReviewOnly) {
    conditions.push(`c.needs_expert_review = TRUE`);
  }
  if (filter.category && filter.category !== 'all' && isValidCategory(filter.category)) {
    params.push(filter.category);
    conditions.push(`c.category = $${params.length}`);
  }
  if (filter.oelStatus && ['verified', 'provisional', 'conflict', 'none'].includes(filter.oelStatus)) {
    params.push(filter.oelStatus);
    conditions.push(`c.oel_status = $${params.length}`);
  }
  if (filter.source && ['data', 'book', 'legacy', 'manual'].includes(filter.source)) {
    params.push(filter.source);
    conditions.push(`c.source = $${params.length}`);
  }
  const q = (filter.q || '').trim();
  if (q) {
    const qNorm = normalizeAgentName(q);
    params.push(`%${q}%`);
    const pRaw = `$${params.length}`;
    params.push(`%${qNorm}%`);
    const pNorm = `$${params.length}`;
    conditions.push(`(
      c.id ILIKE ${pRaw}
      OR c.name_fa ILIKE ${pRaw}
      OR COALESCE(c.name_en, '') ILIKE ${pRaw}
      OR COALESCE(c.cas_no, '') ILIKE ${pRaw}
      OR COALESCE(c.subcategory, '') ILIKE ${pRaw}
      OR EXISTS (
        SELECT 1 FROM agent_catalog_alias al
        WHERE al.agent_id = c.id AND (al.alias_raw ILIKE ${pRaw} OR al.alias_norm ILIKE ${pNorm})
      )
    )`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const page = Math.max(1, Math.floor(Number(filter.page) || 1));
  const pageSize = Math.min(200, Math.max(1, Math.floor(Number(filter.pageSize) || 50)));
  const offset = (page - 1) * pageSize;

  const [countRow] = await executeSql<{ total: number }>(
    `SELECT COUNT(*)::int AS total FROM agent_catalog c ${whereSql};`,
    params
  );
  const total = Number(countRow?.total ?? 0);

  const listParams: SqlParam[] = [...params, pageSize, offset];
  const rows = await executeSql<{
    id: string;
    category: AgentCatalogCategory;
    subcategory: string | null;
    name_fa: string;
    name_en: string | null;
    cas_no: string | null;
    standard_unit: string | null;
    oel_twa: string | null;
    oel_stel: string | null;
    oel_c: string | null;
    oel_source_ref: string | null;
    oel_status: AgentOelStatus;
    is_active: boolean;
    in_use: boolean;
    source: AgentCatalogSource;
    legacy_harmful_agent_id: string | null;
    control_agent_key: string | null;
    needs_expert_review: boolean;
    review_note: string | null;
    created_at: string;
    updated_at: string;
    usage_risk_count: number;
    usage_exposure_count: number;
  }>(
    `
    SELECT
      c.*,
      (SELECT COUNT(*)::int FROM risk_factor_results r WHERE r.agent_id = c.id AND r.is_demo = FALSE AND r.is_superseded = FALSE) AS usage_risk_count,
      (SELECT COUNT(*)::int FROM exposure_activity_exposures e WHERE e.agent_id = c.id) AS usage_exposure_count
    FROM agent_catalog c
    ${whereSql}
    ORDER BY c.in_use DESC, c.category ASC, c.name_fa ASC
    LIMIT $${params.length + 1} OFFSET $${params.length + 2};
    `,
    listParams
  );

  const ids = rows.map((r) => r.id);
  const aliasMap = new Map<string, AgentCatalogRecord['aliases']>();
  if (ids.length > 0) {
    const aliasRows = await executeSql<{
      id: number;
      agent_id: string;
      alias_raw: string;
      alias_norm: string;
      source: string;
      confidence: string;
    }>(
      `SELECT id, agent_id, alias_raw, alias_norm, source, confidence FROM agent_catalog_alias WHERE agent_id = ANY($1) ORDER BY id;`,
      [ids]
    );
    for (const a of aliasRows) {
      const list = aliasMap.get(a.agent_id) || [];
      list.push({
        id: Number(a.id),
        aliasRaw: a.alias_raw,
        aliasNorm: a.alias_norm,
        source: a.source,
        confidence: Number(a.confidence),
      });
      aliasMap.set(a.agent_id, list);
    }
  }

  // Summary counts for filter chips (respect active & inUseOnly toggle cleanly)
  const summaryWhereParts: string[] = [];
  if (!filter.includeInactive) summaryWhereParts.push('is_active = TRUE');
  if (filter.inUseOnly) summaryWhereParts.push('in_use = TRUE');
  const summaryWhere = summaryWhereParts.length > 0 ? `WHERE ${summaryWhereParts.join(' AND ')}` : '';
  const catCounts = await executeSql<{ category: string; cnt: number }>(
    `SELECT category, COUNT(*)::int AS cnt FROM agent_catalog ${summaryWhere} GROUP BY category;`
  );
  const srcCounts = await executeSql<{ source: string; cnt: number }>(
    `SELECT source, COUNT(*)::int AS cnt FROM agent_catalog ${summaryWhere} GROUP BY source;`
  );
  const oelCounts = await executeSql<{ oel_status: string; cnt: number }>(
    `SELECT oel_status, COUNT(*)::int AS cnt FROM agent_catalog ${summaryWhere} GROUP BY oel_status;`
  );

  const countsByCategory: Record<string, number> = {};
  for (const r of catCounts) countsByCategory[r.category] = Number(r.cnt);
  const countsBySource: Record<string, number> = {};
  for (const r of srcCounts) countsBySource[r.source] = Number(r.cnt);
  const countsByOelStatus: Record<string, number> = {};
  for (const r of oelCounts) countsByOelStatus[r.oel_status] = Number(r.cnt);

  return {
    items: rows.map((r) => ({
      id: r.id,
      category: r.category,
      subcategory: r.subcategory,
      nameFa: r.name_fa,
      nameEn: r.name_en,
      casNo: r.cas_no,
      standardUnit: r.standard_unit,
      oelTwa: r.oel_twa !== null ? Number(r.oel_twa) : null,
      oelStel: r.oel_stel !== null ? Number(r.oel_stel) : null,
      oelC: r.oel_c !== null ? Number(r.oel_c) : null,
      oelSourceRef: r.oel_source_ref,
      oelStatus: r.oel_status,
      isActive: Boolean(r.is_active),
      inUse: Boolean(r.in_use),
      source: r.source,
      legacyHarmfulAgentId: r.legacy_harmful_agent_id,
      controlAgentKey: r.control_agent_key,
      needsExpertReview: Boolean(r.needs_expert_review),
      reviewNote: r.review_note,
      aliases: aliasMap.get(r.id) || [],
      usageRiskCount: Number(r.usage_risk_count ?? 0),
      usageExposureCount: Number(r.usage_exposure_count ?? 0),
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at),
    })),
    total,
    page,
    pageSize,
    totalPages: Math.max(1, Math.ceil(total / pageSize)),
    countsByCategory,
    countsBySource,
    countsByOelStatus,
  };
}

export async function getAgentCatalogById(id: string): Promise<AgentCatalogRecord | null> {
  await ensureRelationalCohraSchema();
  const rows = await executeSql<{
    id: string;
    category: AgentCatalogCategory;
    subcategory: string | null;
    name_fa: string;
    name_en: string | null;
    cas_no: string | null;
    standard_unit: string | null;
    oel_twa: string | null;
    oel_stel: string | null;
    oel_c: string | null;
    oel_source_ref: string | null;
    oel_status: AgentOelStatus;
    is_active: boolean;
    in_use: boolean;
    source: AgentCatalogSource;
    legacy_harmful_agent_id: string | null;
    control_agent_key: string | null;
    needs_expert_review: boolean;
    review_note: string | null;
    created_at: string;
    updated_at: string;
    usage_risk_count: number;
    usage_exposure_count: number;
  }>(
    `
    SELECT
      c.*,
      (SELECT COUNT(*)::int FROM risk_factor_results r WHERE r.agent_id = c.id AND r.is_demo = FALSE AND r.is_superseded = FALSE) AS usage_risk_count,
      (SELECT COUNT(*)::int FROM exposure_activity_exposures e WHERE e.agent_id = c.id) AS usage_exposure_count
    FROM agent_catalog c
    WHERE c.id = $1;
    `,
    [id]
  );
  const r = rows[0];
  if (!r) return null;

  const aliasRows = await executeSql<{
    id: number;
    alias_raw: string;
    alias_norm: string;
    source: string;
    confidence: string;
  }>(
    `SELECT id, alias_raw, alias_norm, source, confidence FROM agent_catalog_alias WHERE agent_id = $1 ORDER BY id;`,
    [id]
  );

  return {
    id: r.id,
    category: r.category,
    subcategory: r.subcategory,
    nameFa: r.name_fa,
    nameEn: r.name_en,
    casNo: r.cas_no,
    standardUnit: r.standard_unit,
    oelTwa: r.oel_twa !== null ? Number(r.oel_twa) : null,
    oelStel: r.oel_stel !== null ? Number(r.oel_stel) : null,
    oelC: r.oel_c !== null ? Number(r.oel_c) : null,
    oelSourceRef: r.oel_source_ref,
    oelStatus: r.oel_status,
    isActive: Boolean(r.is_active),
    inUse: Boolean(r.in_use),
    source: r.source,
    legacyHarmfulAgentId: r.legacy_harmful_agent_id,
    controlAgentKey: r.control_agent_key,
    needsExpertReview: Boolean(r.needs_expert_review),
    reviewNote: r.review_note,
    aliases: aliasRows.map((a) => ({
      id: Number(a.id),
      aliasRaw: a.alias_raw,
      aliasNorm: a.alias_norm,
      source: a.source,
      confidence: Number(a.confidence),
    })),
    usageRiskCount: Number(r.usage_risk_count ?? 0),
    usageExposureCount: Number(r.usage_exposure_count ?? 0),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

export async function findDuplicateCatalogAgent(
  input: { nameFa: string; nameEn?: string | null; casNo?: string | null; aliases?: string[] },
  excludeId?: string
): Promise<{ id: string; nameFa: string; category: string; matchedBy: string } | null> {
  await ensureRelationalCohraSchema();
  const candidates = [input.nameFa, input.nameEn || '', ...(input.aliases || [])]
    .map((s) => s.trim())
    .filter(Boolean);
  const norms = Array.from(new Set(candidates.map(normalizeAgentName).filter(Boolean)));
  const compacts = Array.from(new Set(candidates.map(normalizeAgentCompactKey).filter(Boolean)));

  if (input.casNo?.trim()) {
    const casRows = await executeSql<{ id: string; name_fa: string; category: string }>(
      `SELECT id, name_fa, category FROM agent_catalog WHERE cas_no = $1 AND ($2::text IS NULL OR id <> $2) LIMIT 1;`,
      [input.casNo.trim(), excludeId || null]
    );
    if (casRows[0]) {
      return {
        id: casRows[0].id,
        nameFa: casRows[0].name_fa,
        category: casRows[0].category,
        matchedBy: `شماره CAS (${input.casNo.trim()})`,
      };
    }
  }

  if (norms.length > 0) {
    const aliasHits = await executeSql<{ id: string; name_fa: string; category: string; alias_raw: string }>(
      `
      SELECT c.id, c.name_fa, c.category, a.alias_raw
      FROM agent_catalog_alias a
      JOIN agent_catalog c ON c.id = a.agent_id
      WHERE a.alias_norm = ANY($1)
        AND ($2::text IS NULL OR c.id <> $2)
      LIMIT 1;
      `,
      [norms, excludeId || null]
    );
    if (aliasHits[0]) {
      return {
        id: aliasHits[0].id,
        nameFa: aliasHits[0].name_fa,
        category: aliasHits[0].category,
        matchedBy: `نام/مترادف «${aliasHits[0].alias_raw}»`,
      };
    }
  }

  if (compacts.length > 0) {
    const allAgents = await executeSql<{ id: string; name_fa: string; name_en: string | null; category: string }>(
      `SELECT id, name_fa, name_en, category FROM agent_catalog WHERE ($1::text IS NULL OR id <> $1);`,
      [excludeId || null]
    );
    for (const a of allAgents) {
      if (
        compacts.includes(normalizeAgentCompactKey(a.name_fa)) ||
        (a.name_en && compacts.includes(normalizeAgentCompactKey(a.name_en)))
      ) {
        return {
          id: a.id,
          nameFa: a.name_fa,
          category: a.category,
          matchedBy: `نام مشابه «${a.name_fa}»`,
        };
      }
    }
    const allAliases = await executeSql<{ agent_id: string; alias_raw: string; name_fa: string; category: string }>(
      `
      SELECT a.agent_id, a.alias_raw, c.name_fa, c.category
      FROM agent_catalog_alias a
      JOIN agent_catalog c ON c.id = a.agent_id
      WHERE ($1::text IS NULL OR c.id <> $1);
      `,
      [excludeId || null]
    );
    for (const al of allAliases) {
      if (compacts.includes(normalizeAgentCompactKey(al.alias_raw))) {
        return {
          id: al.agent_id,
          nameFa: al.name_fa,
          category: al.category,
          matchedBy: `املای مشابه مترادف «${al.alias_raw}»`,
        };
      }
    }
  }

  return null;
}

export class AgentCatalogError extends Error {
  statusCode: number;
  details?: Record<string, unknown>;
  constructor(statusCode: number, message: string, details?: Record<string, unknown>) {
    super(message);
    this.statusCode = statusCode;
    this.details = details;
  }
}

export interface AgentCatalogMutationInput {
  id?: string;
  category: AgentCatalogCategory;
  subcategory?: string | null;
  nameFa: string;
  nameEn?: string | null;
  casNo?: string | null;
  standardUnit?: string | null;
  oelTwa?: number | null;
  oelStel?: number | null;
  oelC?: number | null;
  oelSourceRef?: string | null;
  oelStatus?: AgentOelStatus;
  needsExpertReview?: boolean;
  reviewNote?: string | null;
  aliases?: string[];
}

function generateManualAgentId(category: AgentCatalogCategory, nameEn?: string | null, nameFa?: string): string {
  const prefixMap: Record<AgentCatalogCategory, string> = {
    chemical: 'chem',
    physical: 'phys',
    ergonomic: 'erg',
    biological: 'bio',
    psychosocial: 'psy',
  };
  const baseSlug = (nameEn || nameFa || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 32);
  if (baseSlug) return `${prefixMap[category]}_${baseSlug}`;
  return `${prefixMap[category]}_${Date.now().toString(36)}`;
}

export async function createAgentCatalogItem(
  input: AgentCatalogMutationInput,
  actor: { roleKey: string; username?: string | null; canEditOel: boolean }
): Promise<AgentCatalogRecord> {
  if (!isValidCategory(input.category)) {
    throw new AgentCatalogError(400, 'دستهٔ عامل نامعتبر است.');
  }
  const nameFa = (input.nameFa || '').trim();
  if (!nameFa) {
    throw new AgentCatalogError(400, 'نام فارسی عامل الزامی است.');
  }

  const wantsOel =
    (input.oelTwa !== undefined && input.oelTwa !== null) ||
    (input.oelStel !== undefined && input.oelStel !== null) ||
    (input.oelC !== undefined && input.oelC !== null) ||
    (input.oelStatus !== undefined && input.oelStatus !== 'none');

  if (wantsOel && !actor.canEditOel) {
    throw new AgentCatalogError(
      403,
      'برای ثبت یا تغییر مقادیر OEL و وضعیت آن، سطح دسترسی حداقل ۳ در ماژول oel_reference لازم است.'
    );
  }

  const dup = await findDuplicateCatalogAgent({
    nameFa,
    nameEn: input.nameEn,
    casNo: input.casNo,
    aliases: input.aliases,
  });
  if (dup) {
    throw new AgentCatalogError(
      409,
      `عامل مشابهی در کاتالوگ وجود دارد: «${dup.nameFa}» (${dup.id}) — تطابق از طریق ${dup.matchedBy}`,
      { duplicate: dup }
    );
  }

  let newId = (input.id || '').trim() || generateManualAgentId(input.category, input.nameEn, nameFa);
  if (!/^[a-z][a-z0-9_]{2,60}$/.test(newId)) {
    newId = generateManualAgentId(input.category, input.nameEn, nameFa);
  }

  const exists = await executeSql<{ id: string }>(`SELECT id FROM agent_catalog WHERE id = $1;`, [newId]);
  if (exists[0]) {
    newId = `${newId}_${Date.now().toString(36).slice(-4)}`;
  }

  const oelStatus: AgentOelStatus =
    wantsOel && input.oelStatus && ['verified', 'provisional', 'conflict', 'none'].includes(input.oelStatus)
      ? input.oelStatus
      : 'none';

  await withDbTransaction(async (run) => {
    await run(
      `
      INSERT INTO agent_catalog (
        id, category, subcategory, name_fa, name_en, cas_no, standard_unit,
        oel_twa, oel_stel, oel_c, oel_source_ref, oel_status,
        is_active, in_use, source, needs_expert_review, review_note
      )
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,TRUE,FALSE,'manual',$13,$14);
      `,
      [
        newId,
        input.category,
        input.subcategory?.trim() || null,
        nameFa,
        input.nameEn?.trim() || null,
        input.casNo?.trim() || null,
        input.standardUnit?.trim() || null,
        wantsOel ? input.oelTwa ?? null : null,
        wantsOel ? input.oelStel ?? null : null,
        wantsOel ? input.oelC ?? null : null,
        wantsOel ? input.oelSourceRef?.trim() || null : null,
        oelStatus,
        Boolean(input.needsExpertReview),
        input.reviewNote?.trim() || null,
      ]
    );

    const aliasesToAdd = new Set<string>([nameFa]);
    if (input.nameEn?.trim()) aliasesToAdd.add(input.nameEn.trim());
    for (const al of input.aliases || []) {
      if (al.trim()) aliasesToAdd.add(al.trim());
    }
    for (const raw of aliasesToAdd) {
      const norm = normalizeAgentName(raw);
      if (!norm) continue;
      await run(
        `
        INSERT INTO agent_catalog_alias (alias_raw, alias_norm, agent_id, source, confidence)
        VALUES ($1,$2,$3,'manual',1.000)
        ON CONFLICT (alias_norm) DO NOTHING;
        `,
        [raw, norm, newId]
      );
    }

    await run(
      `
      INSERT INTO audit_log (entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin)
      VALUES ('agent_catalog',$1,'create',NULL,$2,NULL,$3::jsonb,$4,'human');
      `,
      [
        newId,
        actor.roleKey,
        JSON.stringify({
          id: newId,
          category: input.category,
          nameFa,
          nameEn: input.nameEn?.trim() || null,
          casNo: input.casNo?.trim() || null,
          oelStatus,
          actorUsername: actor.username || null,
        }),
        `افزودن عامل جدید «${nameFa}» به کاتالوگ واحد عوامل`,
      ]
    );
  });

  return (await getAgentCatalogById(newId))!;
}

export async function updateAgentCatalogItem(
  id: string,
  input: Partial<AgentCatalogMutationInput>,
  actor: { roleKey: string; username?: string | null; canEditOel: boolean }
): Promise<AgentCatalogRecord> {
  const before = await getAgentCatalogById(id);
  if (!before) {
    throw new AgentCatalogError(404, 'عامل موردنظر در کاتالوگ یافت نشد.');
  }

  const nextCategory = input.category ?? before.category;
  if (!isValidCategory(nextCategory)) {
    throw new AgentCatalogError(400, 'دستهٔ عامل نامعتبر است.');
  }
  const nextNameFa = (input.nameFa ?? before.nameFa).trim();
  if (!nextNameFa) {
    throw new AgentCatalogError(400, 'نام فارسی عامل الزامی است.');
  }

  const oelFieldChanged =
    (input.oelTwa !== undefined && input.oelTwa !== before.oelTwa) ||
    (input.oelStel !== undefined && input.oelStel !== before.oelStel) ||
    (input.oelC !== undefined && input.oelC !== before.oelC) ||
    (input.oelStatus !== undefined && input.oelStatus !== before.oelStatus) ||
    (input.oelSourceRef !== undefined && (input.oelSourceRef || null) !== before.oelSourceRef);

  if (oelFieldChanged && !actor.canEditOel) {
    throw new AgentCatalogError(
      403,
      'برای تغییر مقادیر OEL یا وضعیت OEL، سطح دسترسی حداقل ۳ در ماژول oel_reference الزامی است.'
    );
  }

  if (
    nextNameFa !== before.nameFa ||
    (input.nameEn !== undefined && (input.nameEn?.trim() || null) !== before.nameEn) ||
    (input.casNo !== undefined && (input.casNo?.trim() || null) !== before.casNo)
  ) {
    const dup = await findDuplicateCatalogAgent(
      {
        nameFa: nextNameFa,
        nameEn: input.nameEn ?? before.nameEn,
        casNo: input.casNo ?? before.casNo,
      },
      id
    );
    if (dup) {
      throw new AgentCatalogError(
        409,
        `نام یا مشخصات تکراری با عامل «${dup.nameFa}» (${dup.id}) — تطابق از طریق ${dup.matchedBy}`,
        { duplicate: dup }
      );
    }
  }

  const nextOelTwa = input.oelTwa !== undefined ? input.oelTwa : before.oelTwa;
  const nextOelStel = input.oelStel !== undefined ? input.oelStel : before.oelStel;
  const nextOelC = input.oelC !== undefined ? input.oelC : before.oelC;
  const nextOelSourceRef =
    input.oelSourceRef !== undefined ? input.oelSourceRef?.trim() || null : before.oelSourceRef;
  const nextOelStatus: AgentOelStatus =
    input.oelStatus && ['verified', 'provisional', 'conflict', 'none'].includes(input.oelStatus)
      ? input.oelStatus
      : before.oelStatus;

  await withDbTransaction(async (run) => {
    await run(
      `
      UPDATE agent_catalog SET
        category = $2,
        subcategory = $3,
        name_fa = $4,
        name_en = $5,
        cas_no = $6,
        standard_unit = $7,
        oel_twa = $8,
        oel_stel = $9,
        oel_c = $10,
        oel_source_ref = $11,
        oel_status = $12,
        needs_expert_review = $13,
        review_note = $14,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [
        id,
        nextCategory,
        input.subcategory !== undefined ? input.subcategory?.trim() || null : before.subcategory,
        nextNameFa,
        input.nameEn !== undefined ? input.nameEn?.trim() || null : before.nameEn,
        input.casNo !== undefined ? input.casNo?.trim() || null : before.casNo,
        input.standardUnit !== undefined ? input.standardUnit?.trim() || null : before.standardUnit,
        nextOelTwa,
        nextOelStel,
        nextOelC,
        nextOelSourceRef,
        nextOelStatus,
        input.needsExpertReview !== undefined ? Boolean(input.needsExpertReview) : before.needsExpertReview,
        input.reviewNote !== undefined ? input.reviewNote?.trim() || null : before.reviewNote,
      ]
    );

    if (Array.isArray(input.aliases)) {
      for (const raw of input.aliases) {
        const trimmed = raw.trim();
        const norm = normalizeAgentName(trimmed);
        if (!norm) continue;
        await run(
          `
          INSERT INTO agent_catalog_alias (alias_raw, alias_norm, agent_id, source, confidence)
          VALUES ($1,$2,$3,'manual',1.000)
          ON CONFLICT (alias_norm) DO NOTHING;
          `,
          [trimmed, norm, id]
        );
      }
    }

    await run(
      `
      INSERT INTO audit_log (entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin)
      VALUES ('agent_catalog',$1,'update',NULL,$2,$3::jsonb,$4::jsonb,$5,'human');
      `,
      [
        id,
        actor.roleKey,
        JSON.stringify({
          category: before.category,
          nameFa: before.nameFa,
          nameEn: before.nameEn,
          casNo: before.casNo,
          standardUnit: before.standardUnit,
          oelTwa: before.oelTwa,
          oelStel: before.oelStel,
          oelC: before.oelC,
          oelStatus: before.oelStatus,
          oelSourceRef: before.oelSourceRef,
        }),
        JSON.stringify({
          category: nextCategory,
          nameFa: nextNameFa,
          nameEn: input.nameEn !== undefined ? input.nameEn?.trim() || null : before.nameEn,
          casNo: input.casNo !== undefined ? input.casNo?.trim() || null : before.casNo,
          standardUnit: input.standardUnit !== undefined ? input.standardUnit?.trim() || null : before.standardUnit,
          oelTwa: nextOelTwa,
          oelStel: nextOelStel,
          oelC: nextOelC,
          oelStatus: nextOelStatus,
          oelSourceRef: nextOelSourceRef,
          actorUsername: actor.username || null,
        }),
        `ویرایش عامل «${nextNameFa}» در کاتالوگ واحد`,
      ]
    );
  });

  return (await getAgentCatalogById(id))!;
}

export async function setAgentCatalogActiveStatus(
  id: string,
  isActive: boolean,
  actor: { roleKey: string; username?: string | null },
  reason?: string
): Promise<AgentCatalogRecord> {
  const before = await getAgentCatalogById(id);
  if (!before) {
    throw new AgentCatalogError(404, 'عامل موردنظر در کاتالوگ یافت نشد.');
  }
  await withDbTransaction(async (run) => {
    await run(
      `UPDATE agent_catalog SET is_active = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
      [id, isActive]
    );
    await run(
      `
      INSERT INTO audit_log (entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin)
      VALUES ('agent_catalog',$1,$2,'is_active',$3,$4::jsonb,$5::jsonb,$6,'human');
      `,
      [
        id,
        isActive ? 'reactivate' : 'deactivate',
        actor.roleKey,
        JSON.stringify({ isActive: before.isActive }),
        JSON.stringify({ isActive, actorUsername: actor.username || null }),
        reason || (isActive ? `فعال‌سازی مجدد عامل «${before.nameFa}»` : `غیرفعال‌سازی عامل «${before.nameFa}» (بدون حذف فیزیکی)`),
      ]
    );
  });
  return (await getAgentCatalogById(id))!;
}

/**
 * Compatibility adapter returning active agent_catalog items in legacy HarmfulAgentItem shape.
 */
export async function listLegacyCompatibleHarmfulAgents(): Promise<
  Array<{
    id: string;
    name: string;
    category: AgentCatalogCategory;
    unit: string;
    limitTwa: string;
    limitAl: string;
    method: string;
    chapter: number;
    description: string;
    inUse: boolean;
    oelStatus: AgentOelStatus;
    source: AgentCatalogSource;
  }>
> {
  await ensureRelationalCohraSchema();
  const rows = await executeSql<{
    id: string;
    name_fa: string;
    category: AgentCatalogCategory;
    standard_unit: string | null;
    oel_twa: string | null;
    oel_status: AgentOelStatus;
    source: AgentCatalogSource;
    in_use: boolean;
    review_note: string | null;
    legacy_harmful_agent_id: string | null;
  }>(`
    SELECT id, name_fa, category, standard_unit, oel_twa, oel_status, source, in_use, review_note, legacy_harmful_agent_id
    FROM agent_catalog
    WHERE is_active = TRUE
    ORDER BY in_use DESC, category ASC, name_fa ASC;
  `);

  const chapterMap: Record<AgentCatalogCategory, number> = {
    biological: 7,
    physical: 8,
    ergonomic: 9,
    psychosocial: 10,
    chemical: 11,
  };

  return rows.map((r) => ({
    id: r.legacy_harmful_agent_id || r.id,
    name: r.name_fa,
    category: r.category,
    unit: r.standard_unit || '—',
    limitTwa: r.oel_twa !== null ? String(Number(r.oel_twa)) : '—',
    limitAl: '—',
    method: r.oel_status === 'verified' ? 'OEL رسمی' : r.oel_status === 'provisional' ? 'موقت (داده)' : r.source === 'book' ? 'مرجع کتاب' : 'COHRA',
    chapter: chapterMap[r.category],
    description: r.review_note || '',
    inUse: Boolean(r.in_use),
    oelStatus: r.oel_status,
    source: r.source,
  }));
}

/**
 * Clean rollback helper for Stage 3 migration.
 * Reverts `ویروس` category fixes, clears agent_id columns, and drops catalog tables cleanly.
 */
export async function rollbackAgentCatalogMigration(batchId = AGENT_CATALOG_BATCH_ID): Promise<{
  virusRevertedRfr: number;
  virusRevertedEae: number;
  auditEntriesRemoved: number;
}> {
  await ensureRelationalCohraSchema();
  let virusRevertedRfr = 0;
  let virusRevertedEae = 0;
  let auditEntriesRemoved = 0;

  await withDbTransaction(async (run) => {
    const fixedRfr = await run<{ entity_id: string }>(`
      SELECT entity_id FROM audit_log
      WHERE batch_id = $1 AND entity = 'risk_factor_results' AND action = 'fix_category';
    `, [batchId]);
    for (const r of fixedRfr) {
      await run(
        `UPDATE risk_factor_results SET category = 'ergonomic', agent_id = NULL WHERE id = $1;`,
        [Number(r.entity_id)]
      );
      virusRevertedRfr += 1;
    }

    const fixedEae = await run<{ entity_id: string }>(`
      SELECT entity_id FROM audit_log
      WHERE batch_id = $1 AND entity = 'exposure_activity_exposures' AND action = 'fix_category';
    `, [batchId]);
    for (const e of fixedEae) {
      await run(
        `UPDATE exposure_activity_exposures SET category = 'ergonomic', agent_id = NULL WHERE id = $1;`,
        [e.entity_id]
      );
      virusRevertedEae += 1;
    }

    await run(`UPDATE risk_factor_results SET agent_id = NULL WHERE agent_id IS NOT NULL;`);
    await run(`UPDATE exposure_activity_exposures SET agent_id = NULL WHERE agent_id IS NOT NULL;`);
    await run(`DELETE FROM agent_catalog_alias;`);
    await run(`DELETE FROM agent_catalog;`);

    const deletedAudit = await run<{ id: number }>(
      `DELETE FROM audit_log WHERE batch_id = $1 RETURNING id;`,
      [batchId]
    );
    auditEntriesRemoved = deletedAudit.length;
  });

  // Note: job_change_history is strictly append-only (trigger-enforced).
  // We log a compensating entry rather than deleting history rows.
  await executeSql(
    `
    INSERT INTO audit_log (entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id)
    VALUES ('agent_catalog','stage3_rollback','rollback',NULL,'system_rollback',NULL,$1::jsonb,$2,'system',$3);
    `,
    [
      JSON.stringify({ virusRevertedRfr, virusRevertedEae, auditEntriesRemoved }),
      'بازگردانی (rollback) مهاجرت کاتالوگ واحد عوامل مرحلهٔ ۳',
      `${batchId}-rollback`,
    ]
  );

  return { virusRevertedRfr, virusRevertedEae, auditEntriesRemoved };
}

export type { SqlRunner };
