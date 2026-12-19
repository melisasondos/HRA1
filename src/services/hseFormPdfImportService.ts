import {
  ActivityExposureItem,
  ComplexThemeColor,
  ExposureComplexItem,
  ExposureJobActivity,
  ExposureJobItem,
  ExposureUnitItem,
  FiveHazardCategory,
  HarmfulAgentItem,
  HsePdfCommitItemReport,
  HsePdfExtractedExposure,
  HsePdfFormMetadata,
  HsePdfPreviewJobItem,
  HsePdfPreviewStatus,
  HsePdfSpecialConditionEntry,
  HsePdfUnitResolution,
} from '../types.ts';
import { COHRA_EXPOSURE_CATALOG, FIVE_CATEGORIES_ORDER } from '../db/cohraExposureCatalog.ts';

export const HSE_PDF_SOURCE_TAG = 'شناسنامه HSE-605-F02';

export interface RawExtractedHseExposureRow {
  rowNumber?: number | null;
  agentName?: string | null;
  exposureType?: string | null;
  durationText?: string | null;
  exposureAmount?: string | null;
  oelLimit?: string | null;
  evaluation?: string | null;
  existingControls?: string | null;
  requiredControls?: string | null;
}

export interface RawExtractedHseForm {
  formCode?: string | null;
  jobTitle?: string | null;
  totalWorkers?: number | string | null;
  maleWorkers?: number | string | null;
  femaleWorkers?: number | string | null;
  officialWorkers?: number | string | null;
  contractorWorkers?: number | string | null;
  subcontractorWorkers?: number | string | null;
  dailyWorkHours?: number | string | null;
  weeklyWorkHours?: number | string | null;
  unitWorkType?: string | null;
  dutiesText?: string | null;
  physical?: RawExtractedHseExposureRow[] | null;
  chemical?: RawExtractedHseExposureRow[] | null;
  ergonomic?: RawExtractedHseExposureRow[] | null;
  biological?: RawExtractedHseExposureRow[] | null;
  psychosocial?: RawExtractedHseExposureRow[] | null;
  specialConditions?: Array<{
    factor?: string | null;
    existingControls?: string | null;
    requiredControls?: string | null;
  }> | null;
  ppeItems?: string[] | null;
  workClothes?: string | null;
  mainAccidentFactor?: string | null;
  measurementReference?: string | null;
  measurementCompany?: string | null;
  measurementDate?: string | null;
  occupationalDiseaseSummary?: string | null;
  nonOccupationalDiseaseSummary?: string | null;
  preparedDate?: string | null;
  lastReviewDate?: string | null;
}

export function normalizeDigitsToAscii(input: string): string {
  return String(input || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

export function normalizePersianText(input: string): string {
  return normalizeDigitsToAscii(String(input || ''))
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200c\u200d\u200e\u200f\u00a0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeCompareKey(input: string): string {
  return normalizePersianText(input).toLowerCase();
}

/**
 * Checks if a table cell in HSE-605-F02 is empty or only contains pre-printed dots/dashes.
 */
export function isEmptyFormPlaceholder(raw?: string | null): boolean {
  if (raw === null || raw === undefined) return true;
  const cleaned = normalizePersianText(String(raw));
  if (!cleaned) return true;
  // Pre-printed placeholders observed in HSE-605-F02: "", "-", "--", "---", ".", "..", "...", "…", "/"
  return /^[-—–._…/\\:;|*\s]+$/.test(cleaned);
}

export function cleanNullableText(raw?: string | null): string | undefined {
  if (isEmptyFormPlaceholder(raw)) return undefined;
  return normalizePersianText(String(raw));
}

/**
 * Preserves verbatim evaluation string (like "مطلوب", "1", "3") while normalizing Persian digits/yeh/keh.
 */
export function cleanVerbatimEvaluation(raw?: string | null): string | undefined {
  if (raw === null || raw === undefined) return undefined;
  const trimmed = String(raw)
    .replace(/[\u200c\u200d\u200e\u200f\u00a0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!trimmed || /^[-—–._…/\\:;|*\s]+$/.test(trimmed)) return undefined;
  return normalizeDigitsToAscii(trimmed)
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک');
}

/**
 * Checks if a cell is strictly a zero-value indicator (e.g. "0", "0 ساعت", "0 دقیقه").
 */
export function isZeroDurationOrEmptyCell(raw?: string | null): boolean {
  if (isEmptyFormPlaceholder(raw)) return true;
  const norm = normalizePersianText(String(raw)).toLowerCase();
  return /^(?:0+(?:[./٫]0+)?)\s*(?:ساعته|ساعت|دقیقه|دقيقه|min|mins|hr|hrs|h)?$/.test(norm);
}

/**
 * Cleans control/type/limit columns where standalone "0" in templates means empty ("none").
 */
export function cleanZeroableFormText(raw?: string | null): string | undefined {
  const cleaned = cleanNullableText(raw);
  if (!cleaned) return undefined;
  if (/^0+(?:[./٫]0+)?$/.test(cleaned)) return undefined;
  return cleaned;
}

export function parseNullableInt(raw?: number | string | null): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw) : null;
  }
  const normalized = normalizePersianText(String(raw));
  if (!normalized || isEmptyFormPlaceholder(normalized)) return null;
  const match = normalized.match(/\d+/);
  if (!match) return null;
  const val = parseInt(match[0], 10);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

export function parseDurationHours(raw?: string | number | null): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Number(raw.toFixed(3)) : null;
  }
  const norm = normalizePersianText(String(raw)).toLowerCase();
  if (!norm || isEmptyFormPlaceholder(norm)) return null;

  // Handle Persian verbal durations commonly seen on HSE-605-F02 ("نیم ساعت", "یک ساعت", "ربع ساعت")
  if (/نیم\s*ساعت/.test(norm)) return 0.5;
  if (/ربع\s*ساعت/.test(norm)) return 0.25;
  if (/^یک\s*ساعت(?:\s|$)/.test(norm)) return 1;
  if (/^دو\s*ساعت(?:\s|$)/.test(norm)) return 2;

  // Handle "2 ساعت و 30 دقیقه"
  const comboMatch = norm.match(/(\d+(?:[./٫]\d+)?)\s*(?:ساعته|ساعت|hr|hrs|h).*?(\d+(?:[./٫]\d+)?)\s*(?:دقیقه|دقيقه|min|m\b)/);
  if (comboMatch) {
    const hrs = parseFloat(comboMatch[1].replace(/[/٫]/g, '.'));
    const mins = parseFloat(comboMatch[2].replace(/[/٫]/g, '.'));
    if (Number.isFinite(hrs) && Number.isFinite(mins)) {
      return Number((hrs + mins / 60).toFixed(3));
    }
  }

  // Handle minutes ("15 دقیقه", "20 دقیقه", "30 min")
  const minMatch = norm.match(/(\d+(?:[./٫]\d+)?)\s*(?:دقیقه|دقيقه|min|mins|minute|minutes)/);
  if (minMatch) {
    const mins = parseFloat(minMatch[1].replace(/[/٫]/g, '.'));
    return Number.isFinite(mins) ? Number((mins / 60).toFixed(3)) : null;
  }

  // Handle hours ("6h", "2 ساعت ناپیوسته", "4 ساعت", "12 ساعته", "1.5 hr")
  const hrMatch = norm.match(/(\d+(?:[./٫]\d+)?)\s*(?:ساعته|ساعت|hours|hour|hrs|hr|h\b)/);
  if (hrMatch) {
    const hrs = parseFloat(hrMatch[1].replace(/[/٫]/g, '.'));
    return Number.isFinite(hrs) ? Number(hrs.toFixed(3)) : null;
  }

  // Bare number fallback (e.g. ergonomic column whose header is "مدت مواجهه (ساعت)")
  const bareMatch = norm.match(/^(\d+(?:[./٫]\d+)?)$/);
  if (bareMatch) {
    const hrs = parseFloat(bareMatch[1].replace(/[/٫]/g, '.'));
    return Number.isFinite(hrs) ? Number(hrs.toFixed(3)) : null;
  }

  return null;
}

export function cleanJobTitleFromFilename(rawFileName: string): {
  cleaned: string;
  isGeneric: boolean;
} {
  const baseName = String(rawFileName || '')
    .split(/[\\/]/)
    .pop() || '';

  let title = baseName.replace(/\.pdf$/i, '');
  title = normalizePersianText(title);

  // Replace underscores with spaces
  title = title.replace(/_+/g, ' ');

  // Remove trailing duplicate indicators e.g. "(1)", "(2)", "[1]", "- copy", "کپی"
  title = title
    .replace(/\s*(?:\(\s*\d+\s*\)|\[\s*\d+\s*\])\s*$/g, '')
    .replace(/\s*[-–—]?\s*(?:copy|کپی)(?:\s*\d+)?\s*$/gi, '');

  // Strip common HSE form prefixes
  const prefixes = [
    /^(?:فرم\s*)?شناسنامه\s*بهداشت\s*حرفه\s*ای\s*شغل\s*[:\-–—]?\s*/i,
    /^(?:فرم\s*)?شناسنامه\s*بهداشت\s*حرفه\s*ای\s*[:\-–—]?\s*/i,
    /^(?:فرم\s*)?شناسنامه\s*شغلی\s*[:\-–—]?\s*/i,
    /^(?:فرم\s*)?شناسنامه\s*شغل\s*[:\-–—]?\s*/i,
    /^hse[\s_-]*605[\s_-]*f02\s*[:\-–—]?\s*/i,
  ];
  for (const rx of prefixes) {
    title = title.replace(rx, '');
  }

  title = title
    .replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  const lower = title.toLowerCase();
  const isGeneric =
    !title ||
    title.length < 2 ||
    /^\d+$/.test(title) ||
    /^(?:sheet|page|صفحه|برگه|scan|doc|document|file|untitled|new|فایل)[\s\-_#]*\d*$/i.test(lower) ||
    (/^[a-f0-9\-_]{6,}$/i.test(title) && !/[آ-یa-z]/i.test(title.replace(/[a-f0-9\-_]/gi, '')));

  return { cleaned: title, isGeneric };
}

export function resolveComplexStrict(
  complexIdOrName: string,
  complexes: ExposureComplexItem[],
  aliases?: Array<{ complexId: string; aliasName: string }>
): ExposureComplexItem {
  const raw = String(complexIdOrName || '').trim();
  if (!raw) {
    throw new Error('انتخاب یا وارد کردن نام مجتمع الزامی است.');
  }
  const byId = complexes.find((c) => c.id === raw);
  if (byId) return byId;

  const targetKey = normalizeCompareKey(raw);
  const byName = complexes.find((c) => normalizeCompareKey(c.name) === targetKey);
  if (byName) return byName;

  if (aliases && aliases.length > 0) {
    const aliasHit = aliases.find((a) => normalizeCompareKey(a.aliasName) === targetKey);
    if (aliasHit) {
      const targetComplex = complexes.find((c) => c.id === aliasHit.complexId);
      if (targetComplex) return targetComplex;
    }
  }

  throw new Error(
    `مجتمع «${raw}» در سامانه وجود ندارد. لطفاً یکی از مجتمع‌های ثبت‌شده را انتخاب کنید (ساخت مجتمع جدید مجاز نیست).`
  );
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

function stripUnitPrefix(norm: string): string {
  return norm.replace(/^واحد\s+/, '').trim();
}

export function computeUnitSimilarity(aRaw: string, bRaw: string): number {
  const a = stripUnitPrefix(normalizeCompareKey(aRaw));
  const b = stripUnitPrefix(normalizeCompareKey(bRaw));
  if (!a || !b) return 0;
  if (a === b) return 1;

  const compactA = a.replace(/[\s\-_().]/g, '');
  const compactB = b.replace(/[\s\-_().]/g, '');
  if (compactA === compactB) return 0.96;

  if (compactA.length >= 3 && compactB.length >= 3) {
    if (compactA.includes(compactB) || compactB.includes(compactA)) {
      const ratio = Math.min(compactA.length, compactB.length) / Math.max(compactA.length, compactB.length);
      return Math.max(0.72, Number((0.7 + ratio * 0.25).toFixed(3)));
    }
  }

  const tokensA = new Set(a.split(/[\s\-_،,().]+/).filter(Boolean));
  const tokensB = new Set(b.split(/[\s\-_،,().]+/).filter(Boolean));
  let inter = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) inter++;
  }
  const unionSize = new Set([...tokensA, ...tokensB]).size;
  const jaccard = unionSize > 0 ? inter / unionSize : 0;

  const maxLen = Math.max(compactA.length, compactB.length);
  const dist = levenshtein(compactA, compactB);
  const editSim = maxLen > 0 ? Math.max(0, 1 - dist / maxLen) : 0;

  return Number(Math.max(jaccard, editSim).toFixed(3));
}

export function resolveUnitForComplex(
  requestedUnitName: string,
  complexId: string,
  units: ExposureUnitItem[],
  unitAliases?: Array<{ unitId: string; aliasName: string; sourceComplexId?: string | null }>
): HsePdfUnitResolution {
  const cleanName = normalizePersianText(requestedUnitName);
  if (!cleanName) {
    throw new Error('نام واحد الزامی است.');
  }
  const targetKey = normalizeCompareKey(cleanName);
  const complexUnits = units.filter((u) => u.complexId === complexId);

  const exact = complexUnits.find((u) => normalizeCompareKey(u.name) === targetKey);
  if (exact) {
    return {
      requestedName: cleanName,
      normalizedName: cleanName,
      matchType: 'exact',
      exactUnitId: exact.id,
      exactUnitName: exact.name,
      candidates: [{ unitId: exact.id, unitName: exact.name, similarityScore: 1 }],
    };
  }

  if (unitAliases && unitAliases.length > 0) {
    const aliasHit = unitAliases.find((a) => {
      if (normalizeCompareKey(a.aliasName) !== targetKey) return false;
      const targetUnit = units.find((u) => u.id === a.unitId);
      if (!targetUnit) return false;
      return targetUnit.complexId === complexId || a.sourceComplexId === complexId;
    });
    if (aliasHit) {
      const targetUnit = units.find((u) => u.id === aliasHit.unitId);
      if (targetUnit) {
        return {
          requestedName: cleanName,
          normalizedName: cleanName,
          matchType: 'exact',
          exactUnitId: targetUnit.id,
          exactUnitName: targetUnit.name,
          candidates: [{ unitId: targetUnit.id, unitName: targetUnit.name, similarityScore: 1 }],
        };
      }
    }
  }

  const candidates = complexUnits
    .map((u) => ({
      unitId: u.id,
      unitName: u.name,
      similarityScore: computeUnitSimilarity(cleanName, u.name),
    }))
    .filter((c) => c.similarityScore >= 0.58)
    .sort((a, b) => b.similarityScore - a.similarityScore)
    .slice(0, 5);

  if (candidates.length > 0) {
    return {
      requestedName: cleanName,
      normalizedName: cleanName,
      matchType: 'approximate',
      candidates,
    };
  }

  return {
    requestedName: cleanName,
    normalizedName: cleanName,
    matchType: 'new',
    candidates: [],
  };
}

interface CatalogAliasRule {
  category: FiveHazardCategory;
  catalogKey: string;
  patterns: string[];
}

function normalizeAgentAliasToken(raw: string): string {
  return normalizePersianText(raw)
    .toLowerCase()
    .replace(/\s*\(\s*/g, ' (')
    .replace(/\)\s*/g, ') ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isGarbageOrControlAgentName(rawName: string): boolean {
  const norm = normalizeAgentAliasToken(rawName);
  if (!norm) return true;
  if (isEmptyFormPlaceholder(norm)) return true;
  // Single-character non-informative letters like "n" or bare punctuation/numbers
  if (/^[a-z0-9]$/.test(norm)) return true;
  // Ambiguous short non-chemical noise tokens explicitly observed in broken OCR
  if (norm === 'mn') return true;
  // Control instructions / PPE sentences mistakenly placed into the agent column
  const controlKeywords = [
    'استفاده از',
    'آموزش',
    'دستکش',
    'ماسک',
    'عینک',
    'گوشی',
    'سایبان',
    'کلاه',
    'کفش',
    'تهویه',
    'رعایت',
    'نصب تابلو',
    'انجام کار',
    'نوشیدن آب',
    'دستورالعمل',
    'ffp2',
    'msds',
  ];
  if (norm.length >= 20 && controlKeywords.some((kw) => norm.includes(kw))) {
    return true;
  }
  if (controlKeywords.some((kw) => norm.startsWith(kw))) {
    return true;
  }
  return false;
}

const HSE_FORM_CATALOG_ALIASES: CatalogAliasRule[] = [
  // Physical
  { category: 'physical', catalogKey: 'phy_noise', patterns: ['صدا', 'سر و صدا', 'سروصدا', 'تراز فشار صوت', 'noise'] },
  { category: 'physical', catalogKey: 'phy_wbv', patterns: ['ارتعاش', 'ارتعاش تمام بدن', 'ارتعاش کل بدن', 'ارتعاش تمام بدن (wbv)', 'wbv'] },
  { category: 'physical', catalogKey: 'phy_hav', patterns: ['ارتعاش دست و بازو', 'ارتعاش (دست و بازو)', 'ارتعاش دست و بازو (hav)', 'hav'] },
  { category: 'physical', catalogKey: 'phy_lighting', patterns: ['روشنایی نامناسب', 'روشنایی', 'روشنایی عمومی و موضعی', 'نور', 'illumination', 'lighting'] },
  { category: 'physical', catalogKey: 'phy_wbgt', patterns: ['استرس حرارتی', 'استرس حرارتی (wbgt)', 'تنش حرارتی', 'گرما', 'wbgt', 'heat stress'] },
  { category: 'physical', catalogKey: 'phy_electric', patterns: ['میدانهای الکتریکی', 'میدان های الکتریکی', 'شدت میدان الکتریکی', 'electric field'] },
  { category: 'physical', catalogKey: 'phy_magnetic', patterns: ['میدانهای مغناطیسی', 'میدان های مغناطیسی', 'چگالی شار مغناطیسی', 'magnetic field'] },
  { category: 'physical', catalogKey: 'phy_xgamma', patterns: ['پرتوهای یونیزه بویژه x', 'پرتوهای یونیزان', 'پرتوهای یونیزه', 'اشعه گاما', 'اشعه x', 'اشعه x و گاما', 'اشعه x و گاما (پرتوهای یون ساز)', 'x و گاما'] },
  { category: 'physical', catalogKey: 'phy_uv', patterns: ['پرتوهای ماوراءبنفش', 'پرتوهای ماوراء بنفش', 'پرتوهای ماوراء بنفش (uv)', 'ماوراء بنفش', 'ماوراءبنفش', 'uv'] },
  { category: 'physical', catalogKey: 'phy_ir', patterns: ['پرتوهای مادون قرمز', 'پرتوهای مادون قرمز (ir)', 'مادون قرمز', 'ir'] },
  // Chemical
  { category: 'chemical', catalogKey: 'chem_naoh', patterns: ['سود سوزآور', 'سود سوز آور', 'سود سوز اور', 'سود سوز آور (naoh)', 'سود سوز آور(naoh)', 'هیدروکسید سدیم', 'sodium hydroxide', 'sodium hydroxide (naoh)', 'naoh'] },
  { category: 'chemical', catalogKey: 'chem_h2so4', patterns: ['اسید سولفوریک', 'سولفوریک اسید', 'sulfuric acid', 'sulfuric acid (h2so4)', 'h2so4'] },
  { category: 'chemical', catalogKey: 'chem_morpholine', patterns: ['مورفولین', 'مرفولین', 'مورفلین', 'morpholine', 'morpholine (c4h9no)'] },
  { category: 'chemical', catalogKey: 'chem_cyclohexylamine', patterns: ['سیکلو هگزیل آمین', 'سیکلو هگزیل امین', 'سیکلوهگزیل آمین', 'سیکلوهگزیل امین', 'سیکو هگزیل آمین', 'cyclohexylamine', 'cyclohexylamine (c6h13n)'] },
  { category: 'chemical', catalogKey: 'chem_ammonia', patterns: ['آمونیاک', 'امونیاک', 'ammonia', 'ammonia (nh3)', 'nh3'] },
  { category: 'chemical', catalogKey: 'chem_hcl', patterns: ['اسید کلریدریک', 'کلریدریک اسید', 'هیدروکلریک اسید', 'جوهر نمک', 'hydrochloric acid', 'hydrochloric acid (hcl)', 'hcl'] },
  { category: 'chemical', catalogKey: 'chem_naocl', patterns: ['هیپوکلریت سدیم', 'آب ژاول', 'آب ژاول (کلر)', 'آب ژاول)(کلر)', 'آب ژاول ( کلر )', 'sodium hypochlorite', 'sodium hypochlorite (naocl)', 'naocl'] },
  { category: 'chemical', catalogKey: 'chem_n2h4', patterns: ['هیدرازین', 'hydrazine', 'hydrazine (n2h4)', 'n2h4'] },
  { category: 'chemical', catalogKey: 'chem_benzene', patterns: ['بنزن', 'بخارات بنزن', 'benzene', 'benzene (بنزن)'] },
  { category: 'chemical', catalogKey: 'chem_h2s', patterns: ['سولفید هیدروژن', 'هیدروژن سولفید', 'hydrogen sulfide', 'hydrogen sulfide (h2s)', 'h2s'] },
  { category: 'chemical', catalogKey: 'chem_cl2', patterns: ['گاز کلر', 'کلر', 'chlorine', 'chlorine gas', 'chlorine gas (cl2)', 'cl2', 'cl'] },
  { category: 'chemical', catalogKey: 'chem_co', patterns: ['مونوکسید کربن', 'منوکسید کربن', 'carbon monoxide', 'carbon monoxide (co)', 'co'] },
  { category: 'chemical', catalogKey: 'chem_methanol', patterns: ['متانول', 'methanol', 'methanol (ch3oh)'] },
  { category: 'chemical', catalogKey: 'chem_gasoline', patterns: ['بنزین', 'gasoline', 'gasoline (بنزین)'] },
  { category: 'chemical', catalogKey: 'chem_thinner', patterns: ['تینر', 'تینر فوری', 'تینر روغنی', 'تینر فوری و روغنی', 'thinner', 'thinner (تینر فوری و روغنی)'] },
  { category: 'chemical', catalogKey: 'chem_grease', patterns: ['گریس', 'گریس نسوز', 'گریس صنعتی', 'grease', 'grease (گریس نسوز/صنعتی)'] },
  { category: 'chemical', catalogKey: 'chem_rockwool', patterns: ['پشم سنگ', 'rock wool', 'rock wool (پشم سنگ)'] },
  { category: 'chemical', catalogKey: 'chem_glasswool', patterns: ['پشم شیشه', 'glass wool', 'glass wool (پشم شیشه)'] },
  { category: 'chemical', catalogKey: 'chem_trisodium', patterns: ['تری سدیم فسفات', 'tri-sodium phosphate', 'tri-sodium phosphate (na3po4)'] },
  { category: 'chemical', catalogKey: 'chem_biocide', patterns: ['بایوساید', 'بیوساید', 'بایوساید برج خنک کننده', 'biocide', 'cw biocide'] },
  { category: 'chemical', catalogKey: 'chem_nalco', patterns: ['نالکو', 'nalco', 'nalco-77335'] },
  { category: 'chemical', catalogKey: 'chem_sbs', patterns: ['بی سولفیت سدیم', 'سولفیت سدیم', 'sodium bisulphite', 'sbs'] },
  { category: 'chemical', catalogKey: 'chem_turbotect', patterns: ['توربوتکت', 'turbotect', 'turbotect (turbine wash)'] },
  { category: 'chemical', catalogKey: 'chem_ascarel', patterns: ['آسکارل', 'اسکارل', 'روغن آسکارل', 'ascarel', 'ascarel oil (pcb)', 'pcb'] },
  { category: 'chemical', catalogKey: 'chem_hydraulic', patterns: ['روغن هیدرولیک', 'hydraulic oil', 'hydraulic oil (روغن هیدرولیک)'] },
  { category: 'chemical', catalogKey: 'chem_lubricant', patterns: ['روغن توربین', 'روغن کمپرسور', 'روغن توربین و کمپرسور', 'lubricant', 'lubricant (روغن توربین و کمپرسور)'] },
  { category: 'chemical', catalogKey: 'chem_epoxy', patterns: ['رنگ اپوکسی', 'epoxy color', 'epoxy', 'epoxy color (رنگ اپوکسی)'] },
  { category: 'chemical', catalogKey: 'chem_sandblast', patterns: ['سندبلاست', 'سیلیس و سرباره', 'sand blast', 'sand blast (سیلیس و سرباره)'] },
  { category: 'chemical', catalogKey: 'chem_urea', patterns: ['اوره', 'urea', 'urea ((nh2)2co)'] },
  // Ergonomic
  { category: 'ergonomic', catalogKey: 'erg_niosh', patterns: ['برداشتن/حمل بار', 'برداشتن و حمل بار', 'حمل بار', 'بلند کردن بار', 'بلند کردن بار (wisha / niosh)'] },
  { category: 'ergonomic', catalogKey: 'erg_rosa', patterns: ['کار با کامپیوتر', 'کار با رایانه', 'پوسچر نامناسب کار با رایانه', 'پوسچر نامناسب کار با رایانه (rosa)', 'rosa'] },
  { category: 'ergonomic', catalogKey: 'erg_reba', patterns: ['پوسچر نامناسب تمام بدن', 'پوسچر نامناسب تمام بدن (reba)', 'reba'] },
  { category: 'ergonomic', catalogKey: 'erg_rula', patterns: ['فشار اندام فوقانی', 'فشار اندام فوقانی (rula)', 'rula'] },
  // Biological
  { category: 'biological', catalogKey: 'bio_waste', patterns: ['پسماند و محیط'] },
  { category: 'biological', catalogKey: 'bio_food_water', patterns: ['خوراکی (آب، غذا)', 'خوراکی (آب،غذا)'] },
  { category: 'biological', catalogKey: 'bio_animals', patterns: ['موجودات زنده (حیوانات، حشرات)'] },
  { category: 'biological', catalogKey: 'bio_cooling_water', patterns: ['آب غیرشرب (صنعتی، خنک کننده)', 'لژیونلا'] },
  { category: 'biological', catalogKey: 'bio_human', patterns: ['ناقل انسانی'] },
  // Psychosocial
  { category: 'psychosocial', catalogKey: 'psy_demands', patterns: ['تقاضا', 'تقاضا (demands)'] },
  { category: 'psychosocial', catalogKey: 'psy_control', patterns: ['کنترل', 'کنترل (control)'] },
  { category: 'psychosocial', catalogKey: 'psy_role', patterns: ['نقش', 'نقش (role)'] },
  { category: 'psychosocial', catalogKey: 'psy_support', patterns: ['حمایت', 'حمایت مدیریت و همکاران'] },
  { category: 'psychosocial', catalogKey: 'psy_relationships', patterns: ['روابط', 'روابط کاری'] },
  { category: 'psychosocial', catalogKey: 'psy_change', patterns: ['تغییر', 'مدیریت تغییر'] },
];

const EXACT_ALIAS_LOOKUP: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const item of COHRA_EXPOSURE_CATALOG) {
    map.set(`${item.category}::${normalizeAgentAliasToken(item.name)}`, item.catalogKey);
  }
  for (const rule of HSE_FORM_CATALOG_ALIASES) {
    for (const p of rule.patterns) {
      map.set(`${rule.category}::${normalizeAgentAliasToken(p)}`, rule.catalogKey);
    }
  }
  return map;
})();

function extractParentheticalPrefixTarget(norm: string): string | null {
  const m = norm.match(/^عوامل\s+زیان\s*آور\s+(?:شیمیایی|فیزیکی|ارگونومی|بیولوژیکی|روانی)\s*\(([^()]+)\)$/);
  return m ? normalizeAgentAliasToken(m[1]) : null;
}

export function matchAgentToCatalog(
  category: FiveHazardCategory,
  rawAgentName: string,
  harmfulAgents: HarmfulAgentItem[] = []
): { catalogKey?: string; isCustomAgent: boolean } {
  const norm = normalizeAgentAliasToken(rawAgentName);
  if (!norm || isGarbageOrControlAgentName(norm)) {
    return { isCustomAgent: true };
  }

  // 1. Exact lookup against COHRA_EXPOSURE_CATALOG and strict normalized aliases (zero .includes()!)
  const directKey = EXACT_ALIAS_LOOKUP.get(`${category}::${norm}`);
  if (directKey) {
    return { catalogKey: directKey, isCustomAgent: false };
  }

  // 1b. Handle wrapped forms like "عوامل زیان آور شیمیایی (آمونیاک)" only when the inner token itself is an exact alias
  const unwrapped = extractParentheticalPrefixTarget(norm);
  if (unwrapped) {
    const wrappedKey = EXACT_ALIAS_LOOKUP.get(`${category}::${unwrapped}`);
    if (wrappedKey) {
      return { catalogKey: wrappedKey, isCustomAgent: false };
    }
  }

  // 2. Exact normalized match against admin harmful_agents table (no .includes())
  const dbMatch = harmfulAgents.find((ha) => {
    if (ha.category !== category) return false;
    const haNorm = normalizeAgentAliasToken(ha.name);
    const haEnNorm = normalizeAgentAliasToken(ha.englishName || '');
    return haNorm === norm || (Boolean(haEnNorm) && haEnNorm === norm);
  });
  if (dbMatch) {
    // Check if the matched harmfulAgent's canonical Persian/English name maps to a COHRA catalogKey
    const viaName = EXACT_ALIAS_LOOKUP.get(`${category}::${normalizeAgentAliasToken(dbMatch.name)}`);
    const viaEn = dbMatch.englishName
      ? EXACT_ALIAS_LOOKUP.get(`${category}::${normalizeAgentAliasToken(dbMatch.englishName)}`)
      : undefined;
    const catalogKey = viaName || viaEn;
    return catalogKey ? { catalogKey, isCustomAgent: false } : { isCustomAgent: false };
  }

  return { isCustomAgent: true };
}

/**
 * Cleans duties text from form header echoes and optionally builds single or dash-split activity titles.
 */
export function buildActivitiesTitlesFromDuties(
  dutiesRaw: string | null | undefined,
  jobTitle: string,
  splitByDash: boolean
): {
  dutiesText: string;
  hasDuties: boolean;
  activityTitle: string;
  splitActivityTitles: string[];
} {
  let clean = normalizePersianText(dutiesRaw || '');
  clean = clean
    .replace(/^شرح\s*مختصری\s*از\s*وظایف(?:\s*و\s*مسئولیت\s*های\s*محوله\s*به\s*فرد\s*در\s*این\s*شغل)?\s*[:\-–—]?\s*/i, '')
    .replace(/^[\s\-–—:]+|[\s\-–—:]+$/g, '')
    .trim();

  if (isEmptyFormPlaceholder(clean)) {
    const fallbackTitle = normalizePersianText(jobTitle).slice(0, 200) || 'شغل بدون عنوان';
    return {
      dutiesText: '',
      hasDuties: false,
      activityTitle: fallbackTitle,
      splitActivityTitles: [fallbackTitle],
    };
  }

  const singleTitle = clean.length > 200 ? `${clean.slice(0, 197).trim()}...` : clean;
  if (!splitByDash) {
    return {
      dutiesText: clean,
      hasDuties: true,
      activityTitle: singleTitle,
      splitActivityTitles: [singleTitle],
    };
  }

  const parts = clean
    .split(/\s*[-–—\n]\s*/g)
    .map((p) => p.trim())
    .filter((p) => p.length > 0 && !isEmptyFormPlaceholder(p))
    .map((p) => (p.length > 200 ? `${p.slice(0, 197).trim()}...` : p));

  const splitActivityTitles = parts.length > 0 ? parts : [singleTitle];
  return {
    dutiesText: clean,
    hasDuties: true,
    activityTitle: splitActivityTitles[0],
    splitActivityTitles,
  };
}

export function inferRoleAndWorkTypeFromJob(
  title: string,
  unitName: string
): { roleType: string; workType: string } {
  const t = normalizePersianText(title);
  const u = normalizePersianText(unitName);

  if (
    t.includes('مدیر') ||
    t.includes('رئیس') ||
    t.includes('سرپرست') ||
    t.includes('معاون')
  ) {
    const isOps = u.includes('بهره برداری') || u.includes('تعمیرات') || u.includes('HSE');
    return { roleType: 'مدیریت/سرپرستی', workType: isOps ? 'اداری و عملیاتی' : 'اداری' };
  }
  if (t.includes('کارشناس') || t.includes('مهندس') || t.includes('HSE')) {
    return {
      roleType: 'کارشناس/مهندس',
      workType: u.includes('HSE') || u.includes('تعمیرات') ? 'اداری و عملیاتی' : 'اداری',
    };
  }
  if (t.includes('تکنسین') || t.includes('استادکار') || t.includes('اپراتور') || t.includes('نوبتکار')) {
    return { roleType: 'تکنسین/استادکار', workType: 'عملیاتی' };
  }
  return { roleType: 'سایر', workType: 'عملیاتی' };
}

/**
 * Validates and transforms raw Gemini-extracted JSON of an HSE-605-F02 form into a clean,
 * zero-hallucination, zero-PII preview item ready for user review and transactional commit.
 */
export function buildPreviewJobItemFromRawForm(params: {
  fileId: string;
  fileName: string;
  raw: RawExtractedHseForm;
  existingJobsInUnit: ExposureJobItem[];
  harmfulAgents: HarmfulAgentItem[];
  splitByDash: boolean;
}): HsePdfPreviewJobItem {
  const { fileId, fileName, raw, existingJobsInUnit, harmfulAgents, splitByDash } = params;

  const { cleaned: fileTitleCleaned, isGeneric } = cleanJobTitleFromFilename(fileName);
  const formJobTitle = cleanNullableText(raw.jobTitle) || '';

  const usedFormTitleFallback = isGeneric || !fileTitleCleaned;
  const resolvedJobTitle = usedFormTitleFallback
    ? formJobTitle || fileTitleCleaned || fileName.replace(/\.pdf$/i, '')
    : fileTitleCleaned;

  const normalizedTargetTitle = normalizeCompareKey(resolvedJobTitle);
  const compactTargetTitle = normalizedTargetTitle.replace(/[\s\-_().]+/g, '');
  const exactMatchedJob = existingJobsInUnit.find(
    (j) => normalizeCompareKey(j.title) === normalizedTargetTitle
  );
  const compactMatches = !exactMatchedJob && compactTargetTitle
    ? existingJobsInUnit.filter(
        (j) => normalizeCompareKey(j.title).replace(/[\s\-_().]+/g, '') === compactTargetTitle
      )
    : [];
  const existingJob =
    exactMatchedJob || (compactMatches.length === 1 ? compactMatches[0] : undefined);

  // Worker counts (nullable, strict no-guessing)
  const officialWorkers = parseNullableInt(raw.officialWorkers);
  const contractorWorkers = parseNullableInt(raw.contractorWorkers);
  const subcontractorWorkers = parseNullableInt(raw.subcontractorWorkers);
  let workerCount = parseNullableInt(raw.totalWorkers);
  if (workerCount === null) {
    const sum = (officialWorkers || 0) + (contractorWorkers || 0) + (subcontractorWorkers || 0);
    const hasAnyPart =
      officialWorkers !== null || contractorWorkers !== null || subcontractorWorkers !== null;
    if (hasAnyPart) workerCount = sum;
  }

  const dailyWorkHours = parseDurationHours(raw.dailyWorkHours ?? null);
  const weeklyWorkHours = parseDurationHours(raw.weeklyWorkHours ?? null);

  const dutiesInfo = buildActivitiesTitlesFromDuties(raw.dutiesText, resolvedJobTitle, splitByDash);

  const exposures: HsePdfExtractedExposure[] = [];
  const categoryCounts: Record<FiveHazardCategory, number> = {
    physical: 0,
    chemical: 0,
    ergonomic: 0,
    biological: 0,
    psychosocial: 0,
  };

  let hasNeedsReview = false;

  const processCategoryRows = (
    category: FiveHazardCategory,
    rows?: RawExtractedHseExposureRow[] | null
  ) => {
    if (!Array.isArray(rows)) return;
    rows.forEach((row, idx) => {
      const rawName = cleanNullableText(row.agentName) || '';
      const exposureType = cleanZeroableFormText(row.exposureType);
      const rawDurationText = cleanNullableText(row.durationText);
      const isZeroDuration = isZeroDurationOrEmptyCell(rawDurationText);
      const durationText = isZeroDuration ? undefined : rawDurationText;
      const durationHours = durationText ? parseDurationHours(durationText) : null;
      const rawExposureAmount = cleanNullableText(row.exposureAmount);
      const oelLimit = cleanZeroableFormText(row.oelLimit);
      const evaluation = cleanVerbatimEvaluation(row.evaluation);
      const existingControls = cleanZeroableFormText(row.existingControls);
      const requiredControls = cleanZeroableFormText(row.requiredControls);

      // Treat standalone "0" exposureAmount as empty when no limit/evaluation accompanies it
      const exposureAmount =
        rawExposureAmount &&
        !/^0+(?:[./٫]0+)?$/.test(rawExposureAmount)
          ? rawExposureAmount
          : oelLimit || evaluation
          ? rawExposureAmount
          : undefined;

      // Strict check: has at least ONE non-empty real column besides pre-printed agent name
      const hasNonNameData = Boolean(
        exposureType ||
          durationText ||
          exposureAmount ||
          oelLimit ||
          evaluation ||
          existingControls ||
          requiredControls
      );

      if (!hasNonNameData) {
        return; // Empty or zero-filled pre-printed row -> skip
      }

      let agentName = rawName;
      let needsReview = false;
      let reviewReason: string | undefined;

      if (!agentName) {
        needsReview = true;
        hasNeedsReview = true;
        reviewReason = 'ردیف دارای داده ولی نام عامل خالی/ناخوانا است';
        const rowLabel = row.rowNumber ? `ردیف ${row.rowNumber}` : `ردیف ${idx + 1}`;
        agentName = `عامل نامشخص (${rowLabel}) - نیازمند بازبینی`;
      }

      const catalogMatch = matchAgentToCatalog(category, agentName, harmfulAgents);

      categoryCounts[category] += 1;
      exposures.push({
        id: `PREV-EXP-${fileId}-${category}-${idx + 1}`,
        category,
        agentName,
        catalogKey: catalogMatch.catalogKey,
        isCustomAgent: catalogMatch.isCustomAgent,
        exposureType,
        durationText,
        durationHours,
        exposureAmount,
        oelLimit,
        evaluation,
        existingControls,
        requiredControls,
        needsReview,
        reviewReason,
        rowNumber: typeof row.rowNumber === 'number' ? row.rowNumber : idx + 1,
      });
    });
  };

  for (const cat of FIVE_CATEGORIES_ORDER) {
    processCategoryRows(cat, raw[cat]);
  }

  // Filter special conditions strictly to rows with real control values
  const specialConditions: HsePdfSpecialConditionEntry[] = (Array.isArray(raw.specialConditions)
    ? raw.specialConditions
    : []
  )
    .map((sc) => {
      const factor = cleanNullableText(sc.factor);
      const existingControls = cleanNullableText(sc.existingControls);
      const requiredControls = cleanNullableText(sc.requiredControls);
      if (!factor || (!existingControls && !requiredControls)) return null;
      return { factor, existingControls, requiredControls } as HsePdfSpecialConditionEntry;
    })
    .filter((v): v is HsePdfSpecialConditionEntry => v !== null);

  const ppeItems = Array.isArray(raw.ppeItems)
    ? Array.from(
        new Set(
          raw.ppeItems
            .map((p) => cleanNullableText(p))
            .filter((v): v is string => Boolean(v))
        )
      )
    : [];

  // Strict PII removal: notice metadata holds NO preparer/reviewer/approver/employee personal names!
  const metadata: HsePdfFormMetadata = {
    formCode: cleanNullableText(raw.formCode) || 'HSE-605-F02',
    weeklyWorkHours,
    unitWorkType: cleanNullableText(raw.unitWorkType),
    ppeItems,
    workClothes: cleanNullableText(raw.workClothes),
    mainAccidentFactor: cleanNullableText(raw.mainAccidentFactor),
    measurementReference: cleanNullableText(raw.measurementReference),
    measurementCompany: cleanNullableText(raw.measurementCompany),
    measurementDate: cleanNullableText(raw.measurementDate),
    occupationalDiseaseSummary: cleanNullableText(raw.occupationalDiseaseSummary),
    nonOccupationalDiseaseSummary: cleanNullableText(raw.nonOccupationalDiseaseSummary),
    preparedDate: cleanNullableText(raw.preparedDate),
    lastReviewDate: cleanNullableText(raw.lastReviewDate),
    specialConditions,
  };

  const flags: string[] = [];
  let status: HsePdfPreviewStatus = 'ready';

  if (hasNeedsReview) {
    flags.push('نیازمند بازبینی');
    status = 'needs_review';
  }
  if (!dutiesInfo.hasDuties) {
    flags.push('بدون شرح وظایف');
    if (status === 'ready') status = 'no_duties';
  }
  if (exposures.length === 0) {
    flags.push('بدون مواجهه ثبت‌شده');
    if (status === 'ready') status = 'no_exposures';
  }

  return {
    fileId,
    fileName,
    fileTitleCleaned,
    usedFormTitleFallback,
    formJobTitle,
    jobTitle: resolvedJobTitle,
    existingJobId: existingJob?.id,
    existingJobWillReuse: Boolean(existingJob),
    workerCount,
    officialWorkers,
    contractorWorkers,
    subcontractorWorkers,
    dailyWorkHours,
    dutiesText: dutiesInfo.dutiesText,
    activityTitle: dutiesInfo.activityTitle,
    splitActivityTitles: dutiesInfo.splitActivityTitles,
    status,
    flags,
    skip: false,
    exposures,
    categoryCounts,
    metadata,
  };
}

let localIdSeq = 0;
function nextUniqueSeqTag(): string {
  localIdSeq = (localIdSeq + 1) % 1000000;
  return `${Date.now().toString(36).toUpperCase()}-${localIdSeq.toString(36).toUpperCase()}-${Math.floor(Math.random() * 9000 + 1000)}`;
}

function previewExposureToActivityExposure(
  exp: HsePdfExtractedExposure,
  existingId?: string
): ActivityExposureItem {
  const detailParts: string[] = [];
  if (exp.exposureAmount) detailParts.push(`میزان: ${exp.exposureAmount}`);
  if (exp.oelLimit) detailParts.push(`حد مجاز: ${exp.oelLimit}`);
  if (exp.durationText) detailParts.push(`مدت: ${exp.durationText}`);
  if (exp.evaluation) detailParts.push(`ارزیابی: ${exp.evaluation}`);
  if (exp.exposureType) detailParts.push(`نوع: ${exp.exposureType}`);
  if (exp.existingControls) detailParts.push(`کنترل موجود: ${exp.existingControls}`);
  if (exp.requiredControls) detailParts.push(`کنترل مورد نیاز: ${exp.requiredControls}`);

  return {
    id: existingId || `EXP-PDF-${nextUniqueSeqTag()}`,
    category: exp.category,
    catalogKey: exp.catalogKey || undefined,
    agentName: exp.agentName.trim(),
    unit: exp.unit,
    sourceOrDetails: detailParts.join(' | ') || undefined,
    exposureDurationText: exp.durationText,
    exposureDurationHours: exp.durationHours ?? null,
    exposureAmount: exp.exposureAmount,
    oelLimit: exp.oelLimit,
    evaluation: exp.evaluation,
    existingControls: exp.existingControls,
    requiredControls: exp.requiredControls,
    needsReview: Boolean(exp.needsReview),
    isCustomAgent: Boolean(exp.isCustomAgent),
    metadata: exp.reviewReason ? { reviewReason: exp.reviewReason } : undefined,
  };
}

export function buildActivityNotesFromMetadata(meta: HsePdfFormMetadata): string {
  const lines: string[] = [`فرم منبع: ${meta.formCode || 'HSE-605-F02'}`];
  if (meta.unitWorkType) lines.push(`نوع کار واحد: ${meta.unitWorkType}`);
  if (meta.weeklyWorkHours !== undefined && meta.weeklyWorkHours !== null) {
    lines.push(`ساعات کار هفتگی: ${meta.weeklyWorkHours} ساعت`);
  }
  if (meta.ppeItems && meta.ppeItems.length > 0) {
    lines.push(`PPE: ${meta.ppeItems.join('، ')}`);
  }
  if (meta.workClothes) lines.push(`لباس کار: ${meta.workClothes}`);
  if (meta.mainAccidentFactor) lines.push(`مهم‌ترین عامل حادثه‌ساز: ${meta.mainAccidentFactor}`);
  if (meta.measurementReference || meta.measurementCompany || meta.measurementDate) {
    const refParts = [
      meta.measurementReference,
      meta.measurementCompany ? `شرکت: ${meta.measurementCompany}` : '',
      meta.measurementDate ? `تاریخ: ${meta.measurementDate}` : '',
    ].filter(Boolean);
    lines.push(`مرجع اندازه‌گیری: ${refParts.join(' · ')}`);
  }
  if (meta.specialConditions && meta.specialConditions.length > 0) {
    const scText = meta.specialConditions
      .map((s) =>
        `${s.factor}${s.existingControls ? ` [موجود: ${s.existingControls}]` : ''}${s.requiredControls ? ` [مورد نیاز: ${s.requiredControls}]` : ''}`
      )
      .join(' | ');
    lines.push(`سایر عوامل/شرایط ویژه: ${scText}`);
  }
  if (meta.preparedDate || meta.lastReviewDate) {
    lines.push(
      `تاریخ تهیه: ${meta.preparedDate || '—'} · آخرین بازنگری: ${meta.lastReviewDate || '—'}`
    );
  }
  return lines.join('\n');
}

/**
 * Pure, idempotent upsert engine for one job + its imported activities & exposures.
 * Never overwrites workerCount of an existing job.
 */
export function applyPreviewJobToJobRecord(params: {
  item: HsePdfPreviewJobItem;
  complexId: string;
  unitId: string;
  unitName: string;
  existingJob?: ExposureJobItem;
  splitByDash: boolean;
  nowIso?: string;
}): {
  job: ExposureJobItem;
  itemReport: HsePdfCommitItemReport;
  activitiesCreated: number;
  activitiesUpdated: number;
} {
  const { item, complexId, unitId, unitName, existingJob, splitByDash } = params;
  const now = params.nowIso || new Date().toISOString();
  const cleanTitle = normalizePersianText(item.jobTitle);
  if (!cleanTitle) {
    throw new Error(`عنوان شغل برای فایل «${item.fileName}» خالی است.`);
  }

  const desiredTitles = splitByDash
    ? (item.splitActivityTitles && item.splitActivityTitles.length > 0
        ? item.splitActivityTitles
        : [item.activityTitle]
      ).map((t) => normalizePersianText(t)).filter(Boolean)
    : [normalizePersianText(item.activityTitle || cleanTitle)];

  const finalTitles =
    desiredTitles.length > 0 ? desiredTitles : [cleanTitle];

  const priorActivities: ExposureJobActivity[] = existingJob?.activities
    ? existingJob.activities.map((a) => ({
        ...a,
        exposures: Array.isArray(a.exposures) ? [...a.exposures] : [],
      }))
    : [];

  // Preserve manual (non-PDF) activities untouched
  const manualActivities = priorActivities.filter((a) => a.sourceTag !== HSE_PDF_SOURCE_TAG);
  const priorPdfActivities = priorActivities.filter((a) => a.sourceTag === HSE_PDF_SOURCE_TAG);

  const metaNotes = buildActivityNotesFromMetadata(item.metadata);
  const fullDescription = [item.dutiesText, metaNotes].filter(Boolean).join('\n\n');
  const durationMinutes =
    item.dailyWorkHours && item.dailyWorkHours > 0
      ? Math.round(item.dailyWorkHours * 60)
      : 480;

  let activitiesCreated = 0;
  let activitiesUpdated = 0;
  let exposuresAdded = 0;
  let exposuresUpdated = 0;

  const nextPdfActivities: ExposureJobActivity[] = finalTitles.map((actTitle, idx) => {
    const existingPdfAct =
      priorPdfActivities.find(
        (a) =>
          (a.metadata && typeof a.metadata.splitIndex === 'number' && a.metadata.splitIndex === idx) ||
          (idx === 0 && !splitByDash && priorPdfActivities.length === 1)
      ) || priorPdfActivities[idx];

    const targetExposuresInput = idx === 0 ? item.exposures : [];
    const existingExps = existingPdfAct?.exposures || [];

    const nextExposures: ActivityExposureItem[] = targetExposuresInput.map((rawExp) => {
      const targetKey = `${rawExp.category}::${normalizeCompareKey(rawExp.agentName)}`;
      const matchedPrior = existingExps.find(
        (pe) => `${pe.category}::${normalizeCompareKey(pe.agentName)}` === targetKey
      );
      if (matchedPrior) {
        exposuresUpdated += 1;
      } else {
        exposuresAdded += 1;
      }
      return previewExposureToActivityExposure(rawExp, matchedPrior?.id);
    });

    if (existingPdfAct) {
      activitiesUpdated += 1;
      return {
        ...existingPdfAct,
        title: actTitle.slice(0, 200),
        taskType: 'روتین',
        frequency: 'روزانه',
        durationMinutes,
        description: fullDescription,
        sourceTag: HSE_PDF_SOURCE_TAG,
        importFlags: [...item.flags],
        metadata: {
          ...item.metadata,
          splitIndex: idx,
          sourceFileName: item.fileName,
          importedAt: now,
        },
        exposures: nextExposures,
        updatedAt: now,
      };
    } else {
      activitiesCreated += 1;
      return {
        id: `ACT-PDF-${nextUniqueSeqTag()}`,
        title: actTitle.slice(0, 200),
        taskType: 'روتین',
        frequency: 'روزانه',
        durationMinutes,
        description: fullDescription,
        sourceTag: HSE_PDF_SOURCE_TAG,
        importFlags: [...item.flags],
        metadata: {
          ...item.metadata,
          splitIndex: idx,
          sourceFileName: item.fileName,
          importedAt: now,
        },
        exposures: nextExposures,
        createdAt: now,
        updatedAt: now,
      };
    }
  });

  const mergedActivities = [...manualActivities, ...nextPdfActivities];
  const uniqueAgentNames = Array.from(
    new Set(
      mergedActivities
        .flatMap((a) => (a.exposures || []).map((e) => e.agentName?.trim()))
        .filter((v): v is string => Boolean(v))
    )
  );

  const inferred = inferRoleAndWorkTypeFromJob(cleanTitle, unitName);

  let nextJob: ExposureJobItem;
  let action: 'created' | 'updated';

  if (existingJob) {
    action = 'updated';
    nextJob = {
      ...existingJob,
      // Strict requirement: NEVER overwrite existing workerCount!
      workerCount: existingJob.workerCount,
      officialWorkerCount:
        existingJob.officialWorkerCount !== undefined && existingJob.officialWorkerCount !== null
          ? existingJob.officialWorkerCount
          : item.officialWorkers ?? undefined,
      contractorWorkerCount:
        existingJob.contractorWorkerCount !== undefined && existingJob.contractorWorkerCount !== null
          ? existingJob.contractorWorkerCount
          : item.contractorWorkers ?? undefined,
      subcontractorWorkerCount:
        existingJob.subcontractorWorkerCount !== undefined && existingJob.subcontractorWorkerCount !== null
          ? existingJob.subcontractorWorkerCount
          : item.subcontractorWorkers ?? undefined,
      dailyWorkHours:
        existingJob.dailyWorkHours !== undefined && existingJob.dailyWorkHours !== null
          ? existingJob.dailyWorkHours
          : item.dailyWorkHours ?? undefined,
      exposureDurationHours:
        existingJob.exposureDurationHours && existingJob.exposureDurationHours.trim()
          ? existingJob.exposureDurationHours
          : item.dailyWorkHours !== null
          ? `${item.dailyWorkHours} ساعت`
          : existingJob.exposureDurationHours,
      exposureAgents: uniqueAgentNames,
      activities: mergedActivities,
      updatedAt: now,
    };
  } else {
    action = 'created';
    const initialCount =
      item.workerCount !== null && item.workerCount > 0 ? item.workerCount : 1;
    nextJob = {
      id: `EXP-JOB-${nextUniqueSeqTag()}`,
      complexId,
      unitId,
      title: cleanTitle,
      roleType: inferred.roleType,
      workType: item.metadata.unitWorkType || inferred.workType,
      workerCount: initialCount,
      officialWorkerCount: item.officialWorkers ?? undefined,
      contractorWorkerCount: item.contractorWorkers ?? undefined,
      subcontractorWorkerCount: item.subcontractorWorkers ?? undefined,
      dailyWorkHours: item.dailyWorkHours ?? undefined,
      segGroup: '',
      exposureAgents: uniqueAgentNames,
      exposureDurationHours: item.dailyWorkHours !== null ? `${item.dailyWorkHours} ساعت` : '',
      existingControls: item.metadata.ppeItems?.join('، ') || '',
      exposureNotes: metaNotes,
      activities: mergedActivities,
      createdAt: now,
      updatedAt: now,
    };
  }

  const customAgents = item.exposures
    .filter((e) => e.isCustomAgent)
    .map((e) => ({ category: e.category, agentName: e.agentName }));
  const reviewItemsCount = item.exposures.filter((e) => e.needsReview).length;

  return {
    job: nextJob,
    activitiesCreated,
    activitiesUpdated,
    itemReport: {
      fileId: item.fileId,
      fileName: item.fileName,
      jobTitle: nextJob.title,
      jobId: nextJob.id,
      action,
      activitiesSaved: nextPdfActivities.length,
      exposuresAdded,
      exposuresUpdated,
      customAgents,
      reviewItemsCount,
      flags: [...item.flags],
    },
  };
}

export function buildCreatedExposureUnit(
  complexId: string,
  unitName: string,
  existingUnits: ExposureUnitItem[]
): ExposureUnitItem {
  const cleanName = normalizePersianText(unitName);
  const existingExact = existingUnits.find(
    (u) => u.complexId === complexId && normalizeCompareKey(u.name) === normalizeCompareKey(cleanName)
  );
  if (existingExact) return existingExact;

  return {
    id: `UNT-${Date.now().toString(36).toUpperCase()}-${Math.floor(Math.random() * 900 + 100)}`,
    complexId,
    name: cleanName,
    createdAt: new Date().toISOString(),
  };
}

export const COMPLEX_COLORS_PALETTE: ComplexThemeColor[] = [
  'crimson',
  'emerald',
  'purple',
  'amber',
  'teal',
  'magenta',
  'blue',
];
