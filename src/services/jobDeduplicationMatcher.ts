export type MatchCategory = 'الف' | 'ب' | 'ج';

export type JobSourceKind = 'فهرست رسمی' | 'شناسنامه';

export interface DedupeComplexRecord {
  id: string;
  name: string;
}

export interface DedupeUnitRecord {
  id: string;
  complexId: string;
  name: string;
}

export interface DedupeJobRecord {
  id: string;
  complexId: string;
  complexName: string;
  unitId: string;
  unitName: string;
  title: string;
  workerCount: number;
  officialHeadcount: number | null;
  source: JobSourceKind;
  activityCount: number;
  exposureCount: number;
  riskFactorCount: number;
  correctiveActionCount: number;
  createdAt?: string | null;
}

export interface UnitResolution {
  canonicalComplexId: string;
  canonicalComplexName: string;
  canonicalUnitId: string | null;
  canonicalUnitName: string | null;
  candidateUnitIds: string[];
  resolutionMethod: string;
  isDuplicateUnit: boolean;
}

export interface JobMatchCandidateResult {
  complexName: string;
  unitName: string;
  passportUnitName: string;
  passportJobId: string;
  passportTitle: string;
  passportHeadcount: number;
  officialJobId: string | null;
  officialTitle: string | null;
  officialHeadcount: number | null;
  officialUnitName: string | null;
  normalizedPassportTitle: string;
  normalizedOfficialTitle: string | null;
  score: number;
  stringSimilarity: number;
  wordSetSimilarity: number;
  headcountBonusApplied: boolean;
  headcountMatches: boolean | null;
  category: MatchCategory;
  matchReason: string;
  activityCount: number;
  exposureCount: number;
  riskFactorCount: number;
  correctiveActionCount: number;
}

export interface HeadcountMismatchRow {
  complexName: string;
  unitName: string;
  officialJobId: string;
  officialTitle: string;
  officialHeadcount: number;
  passportJobId: string;
  passportTitle: string;
  passportHeadcount: number;
  category: MatchCategory;
  score: number;
}

export interface ComplexDedupeSummaryRow {
  complexId: string;
  complexName: string;
  officialTargetCount: number | null;
  currentTotalJobs: number;
  officialDbJobs: number;
  passportJobs: number;
  categoryA: number;
  categoryB: number;
  categoryC: number;
  projectedActiveAfterAutoMerge: number;
  projectedActiveAfterABMerge: number;
}

export interface JobDeduplicationPhase3Report {
  totalJobs: number;
  officialJobsCount: number;
  passportJobsCount: number;
  totalUnits: number;
  duplicateUnitsCount: number;
  duplicateComplexesCount: number;
  categoryACount: number;
  categoryBCount: number;
  categoryCCount: number;
  officialWithoutPassportCount: number;
  passportUnmatchedCount: number;
  headcountMismatchCount: number;
  unmatchedOrgSummaryRowNote: string;
  rows: JobMatchCandidateResult[];
  unmatchedOfficialJobs: Array<{
    jobId: string;
    complexName: string;
    unitName: string;
    title: string;
    headcount: number;
  }>;
  headcountMismatches: HeadcountMismatchRow[];
  complexSummary: ComplexDedupeSummaryRow[];
  unitDeduplicationSummary: Array<{
    sourceComplexName: string;
    sourceUnitId: string;
    sourceUnitName: string;
    targetComplexName: string;
    targetUnitId: string | null;
    targetUnitName: string | null;
    method: string;
    jobCount: number;
  }>;
  csv: string;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

const COMPLEX_CANONICAL_ALIASES: Record<string, string> = {
  'ستادیبندرامام': 'CMP-HQ',
  'اداریستادیبندرامام': 'CMP-HQ',
  'اداراتستادی': 'CMP-HQ',
};

const ROLE_PATTERNS: Array<{ group: string; pattern: RegExp }> = [
  { group: 'assistant', pattern: /(?:^|\s)(?:کمک)(?=\s|$)/ },
  { group: 'deputy', pattern: /(?:^|\s)(?:معاون|معاونت)(?=\s|$)/ },
  { group: 'chief', pattern: /(?:^|\s)(?:رئیس|رییس|ریئس|مدیر)(?=\s|$)/ },
  { group: 'supervisor', pattern: /(?:^|\s)(?:سرپرست|فورمن|سرکارگر|استادکار|استاد کار)(?=\s|$)/ },
  { group: 'engineer', pattern: /(?:^|\s)(?:مهندس|مهندسی)(?=\s|$)/ },
  { group: 'specialist', pattern: /(?:^|\s)(?:کارشناس)(?=\s|$)/ },
  { group: 'technician', pattern: /(?:^|\s)(?:تکنسین|تعمیرکار)(?=\s|$)/ },
  { group: 'board_operator', pattern: /(?:^|\s)(?:بردمن|برد من|اتاق کنترل)(?=\s|$)/ },
  { group: 'field_operator', pattern: /(?:^|\s)(?:سایت من|کارگر سایت|نوبتکار سایت)(?=\s|$)/ },
  { group: 'inspector', pattern: /(?:^|\s)(?:بازرس|بازرسی)(?=\s|$)/ },
  { group: 'chemist', pattern: /(?:^|\s)(?:شیمیست)(?=\s|$)/ },
  { group: 'sampler', pattern: /(?:^|\s)(?:نمونه گیر|نمونه بر)(?=\s|$)/ },
  { group: 'accountant', pattern: /(?:^|\s)(?:حسابدار)(?=\s|$)/ },
  { group: 'warehouse', pattern: /(?:^|\s)(?:انباردار|انبار دار)(?=\s|$)/ },
  { group: 'driver', pattern: /(?:^|\s)(?:راننده)(?=\s|$)/ },
  { group: 'guard', pattern: /(?:^|\s)(?:حراست|انتظامات|نگهبان)(?=\s|$)/ },
  { group: 'secretary', pattern: /(?:^|\s)منشی(?=\s|$)/ },
  { group: 'clerk', pattern: /(?:^|\s)(?:کارمند|مسئول|مسوول|متصدی|اداری)(?=\s|$)/ },
  { group: 'tea_worker', pattern: /(?:^|\s)(?:آبدارچی|ابدارچی|ابدراچی|آبدراچی)(?=\s|$)/ },
  { group: 'cleaner', pattern: /(?:^|\s)(?:نظافتچی|نظافت چی)(?=\s|$)/ },
  { group: 'worker', pattern: /(?:^|\s)کارگر(?!\s+سایت)(?=\s|$)/ },
];

export function normalizeBasicPersianText(input: string | null | undefined): string {
  return String(input ?? '')
    .replace(/[\u200c\u200d\u200e\u200f\ufeff]/g, ' ')
    .replace(/[يئ]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[آأإ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[۰-۹]/g, (ch) => String(FA_DIGITS.indexOf(ch)))
    .replace(/[٠-٩]/g, (ch) => String(AR_DIGITS.indexOf(ch)))
    .replace(/[:\-_()/،,;؛.]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function compactNormalizedText(input: string | null | undefined): string {
  return normalizeBasicPersianText(input).replace(/\s+/g, '');
}

export function normalizeUnitKey(input: string | null | undefined): string {
  return normalizeBasicPersianText(input)
    .replace(/(?<=^|\s)شناسنامه(?=\s|$)/g, ' ')
    .replace(/(?<=^|\s)bd\s*sr(?=\s|$)/g, 'bdsr')
    .replace(/(?<=^|\s)و(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function sortedUnitTokens(input: string | null | undefined): string {
  return normalizeUnitKey(input).split(' ').filter(Boolean).sort().join('|');
}

export function normalizeJobTitleForMatching(
  rawTitle: string,
  options?: {
    unitNames?: ReadonlyArray<string>;
    companyNames?: ReadonlyArray<string>;
  }
): string {
  let s = String(rawTitle ?? '').trim();

  // Separate Persian/Arabic script boundaries from ASCII letters/digits (e.g. "کارشناسHSE" -> "کارشناس HSE")
  s = s
    .replace(/([\u0600-\u06FF])([A-Za-z0-9])/g, '$1 $2')
    .replace(/([A-Za-z0-9])([\u0600-\u06FF])/g, '$1 $2');

  // Strip leading/trailing punctuation and fixed prefixes like "عنوان شغل" / "نام شغل" before matching (only in normalized output)
  const edgePunctPattern =
    /^[\s\u200c\u200d\u200e\u200f\ufeff;؛:：،\-_.|/()[\]«»"']+|[\s\u200c\u200d\u200e\u200f\ufeff;؛:：،\-_.|/()[\]«»"']+$/gu;
  for (let pass = 0; pass < 3; pass += 1) {
    const trimmedEdges = s.replace(edgePunctPattern, '').trim();
    if (trimmedEdges.length > 0) s = trimmedEdges;
    const withoutPrefix = s
      .replace(/^(?:عنوان|نام)[\s\u200c]+شغل(?:[\s\u200c]*[:：؛;\-]*[\s\u200c]+|$)/u, '')
      .replace(edgePunctPattern, '')
      .trim();
    if (withoutPrefix.length > 0 && withoutPrefix !== s) {
      s = withoutPrefix;
    } else {
      break;
    }
  }

  // Strip explicit trailing "واحد : X" clauses before stripping unit names
  s = s.replace(/[\s\u200c]+واحد[\s\u200c]*:[\s\u200c]*.*$/u, ' ');

  // Normalize Persian/Arabic characters, digits, ZWNJ, and punctuation
  s = normalizeBasicPersianText(s);

  // Unify common compound spellings and orthographic variants
  s = s
    .replace(/(?<=^|\s)(?:رییس|ریئس|رئیس)(?=\s|$)/g, 'رئیس')
    .replace(/(?<=^|\s)(?:مسیول|مسوول|مسئول)(?=\s|$)/g, 'مسئول')
    .replace(/(?<=^|\s)کارگر\s*سایت(?=\s|$)/g, 'کارگر سایت')
    .replace(/(?<=^|\s)برد\s*من(?=\s|$)/g, 'بردمن')
    .replace(/(?<=^|\s)سایت\s*من(?=\s|$)/g, 'سایت من')
    .replace(/(?<=^|\s)سرویس\s*کار(?=\s|$)/g, 'سرویسکار')
    .replace(/(?<=^|\s)نظافت\s*چی(?=\s|$)/g, 'نظافتچی')
    .replace(/(?<=^|\s)انبار\s*دار(?=\s|$)/g, 'انباردار')
    .replace(/(?<=^|\s)نوبت\s*کار(?=\s|$)/g, 'نوبتکار')
    .replace(/(?<=^|\s)نوبتکار\s*سایت(?=\s|$)/g, 'نوبتکار سایت')
    .replace(/(?<=^|\s)نوبتکار\s*ارشد(?=\s|$)/g, 'نوبتکار ارشد')
    .replace(/(?<=^|\s)مبدل\s*کار(?=\s|$)/g, 'مبدل کار')
    .replace(/(?<=^|\s)پنچر\s*گیر(?=\s|$)/g, 'پنچرگیر')
    .replace(/(?<=^|\s)ابزار\s*دقیق(?=\s|$)/g, 'ابزار دقیق')
    .replace(/(?<=^|\s)bd\s*sr(?=\s|$)/g, 'bdsr')
    .replace(/\s+/g, ' ')
    .trim();

  const unitList = Array.from(
    new Set(
      (options?.unitNames ?? [])
        .flatMap((u) => {
          const norm = normalizeBasicPersianText(u);
          const stripped = normalizeUnitKey(u);
          const joinedVa = norm.replace(/\s+و\s+/g, 'و');
          const droppedVa = norm.replace(/\s+و\s+/g, '');
          return [norm, stripped, joinedVa, droppedVa, norm.replace(/\s+/g, '')];
        })
        .filter((u) => u.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  const companyList = Array.from(
    new Set(
      (options?.companyNames ?? [])
        .map((c) => normalizeBasicPersianText(c))
        .filter((c) => c.length >= 2)
    )
  ).sort((a, b) => b.length - a.length);

  // Strip "شرکت <company>" or "شرکت ..." suffix when attached (never erasing the whole title)
  for (const comp of companyList) {
    const escaped = comp.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const afterComp = s
      .replace(new RegExp(`(?<=^|\\s)(?:شرکت\\s+)?${escaped}(?:\\s+واحد.*)?$`, 'g'), ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (afterComp.length > 0) s = afterComp;
    // Also strip glued unit+شرکت like "mtbeشرکت"
    for (const unit of unitList) {
      const escUnit = unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const afterGlued = s
        .replace(new RegExp(`(?<=^|\\s)${escUnit}\\s*شرکت.*$`, 'g'), ' ')
        .replace(/\s+/g, ' ')
        .trim();
      if (afterGlued.length > 0) s = afterGlued;
    }
  }
  const afterGenericCo = s.replace(/\s+شرکت\s+.*$/g, ' ').replace(/\s+/g, ' ').trim();
  if (afterGenericCo.length > 0) s = afterGenericCo;

  // Strip trailing unit phrases or "واحد <unit>" ONLY when it does not erase the title or strip "واحد" from "رئیس واحد"
  for (const unit of unitList) {
    const escUnit = unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const afterTrail = s
      .replace(new RegExp(`(?:^|\\s)${escUnit}$`, 'g'), ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (afterTrail.length > 0) s = afterTrail;

    const afterVahedUnit = s
      .replace(
        new RegExp(`(?<=^|\\s)واحد\\s+${escUnit}(?=\\s|$)`, 'g'),
        (match, offset, full) => {
          const before = full.slice(0, offset).trim();
          if (/(?:رئیس|معاون|سرپرست|مسئول)$/.test(before)) return 'واحد';
          return ' ';
        }
      )
      .replace(/\s+/g, ' ')
      .trim();
    if (afterVahedUnit.length > 0) s = afterVahedUnit;
  }

  s = s
    .replace(/(?<=^|\s)واحد\s*$/g, (match, offset, full) => {
      const before = full.slice(0, offset).trim();
      if (/(?:رئیس|معاون|سرپرست|مسئول)$/.test(before)) return match;
      return '';
    })
    .replace(/\s+/g, ' ')
    .trim();

  return s;
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function computeStringSimilarity(a: string, b: string): number {
  const ca = a.replace(/\s+/g, '');
  const cb = b.replace(/\s+/g, '');
  if (!ca || !cb) return 0;
  if (ca === cb) return 1;
  const maxLen = Math.max(ca.length, cb.length);
  return Math.max(0, 1 - levenshteinDistance(ca, cb) / maxLen);
}

export function computeWordSetSimilarity(a: string, b: string): number {
  const tokensA = new Set(a.split(' ').filter(Boolean));
  const tokensB = new Set(b.split(' ').filter(Boolean));
  if (tokensA.size === 0 || tokensB.size === 0) return 0;
  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection += 1;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union > 0 ? intersection / union : 0;
}

export function extractJobRoles(normalizedTitle: string): Set<string> {
  const roles = new Set<string>();
  const s = normalizeBasicPersianText(normalizedTitle)
    .replace(/(?<=^|\s)(?:رییس|ریئس|رئیس)(?=\s|$)/g, 'رئیس')
    .replace(/(?<=^|\s)(?:مسیول|مسوول|مسئول)(?=\s|$)/g, 'مسئول')
    .replace(/(?<=^|\s)برد\s*من(?=\s|$)/g, 'بردمن')
    .replace(/(?<=^|\s)سایت\s*من(?=\s|$)/g, 'سایت من')
    .replace(/(?<=^|\s)نظافت\s*چی(?=\s|$)/g, 'نظافتچی')
    .replace(/(?<=^|\s)انبار\s*دار(?=\s|$)/g, 'انباردار');

  for (const rp of ROLE_PATTERNS) {
    if (rp.pattern.test(s)) {
      roles.add(rp.group);
    }
  }
  return roles;
}

export type RoleCompatibility = 'compatible' | 'review_only' | 'incompatible';

export function evaluateRoleCompatibility(
  normalizedA: string,
  normalizedB: string
): RoleCompatibility {
  const rolesA = extractJobRoles(normalizedA);
  const rolesB = extractJobRoles(normalizedB);

  const hasSupA = rolesA.has('chief') || rolesA.has('deputy') || rolesA.has('supervisor');
  const hasSupB = rolesB.has('chief') || rolesB.has('deputy') || rolesB.has('supervisor');

  if (rolesA.size === 0 || rolesB.size === 0) {
    // If one side has assistant ("کمک") and the other is a full role, never auto-merge
    if (rolesA.has('assistant') !== rolesB.has('assistant')) return 'incompatible';
    // If one side is supervisory (رئیس/معاون/سرپرست) and the other has no role at all (e.g. سرپرست تراشکاری vs تراشکاری)
    if (hasSupA !== hasSupB) return 'incompatible';
    return 'compatible';
  }

  // Assistant must always match assistant
  if (rolesA.has('assistant') !== rolesB.has('assistant')) {
    return 'incompatible';
  }

  // Chief vs Deputy is strictly incompatible (never merge رئیس with معاون)
  if ((rolesA.has('chief') && rolesB.has('deputy')) || (rolesA.has('deputy') && rolesB.has('chief'))) {
    return 'incompatible';
  }

  // Secretary ("منشی") must only match another secretary
  if (rolesA.has('secretary') !== rolesB.has('secretary')) {
    return 'incompatible';
  }

  // Worker vs supervisory/engineer/specialist is strictly incompatible
  if (
    (rolesA.has('worker') && (hasSupB || rolesB.has('engineer') || rolesB.has('specialist'))) ||
    (rolesB.has('worker') && (hasSupA || rolesA.has('engineer') || rolesA.has('specialist')))
  ) {
    return 'incompatible';
  }

  // Supervisory tier mismatch: e.g. سرپرست بازرسی vs بازرس (never auto-merge in الف!)
  if (hasSupA !== hasSupB) {
    const nonSupA = new Set([...rolesA].filter((r) => !['chief', 'deputy', 'supervisor'].includes(r)));
    const nonSupB = new Set([...rolesB].filter((r) => !['chief', 'deputy', 'supervisor'].includes(r)));
    for (const r of nonSupA) {
      if (nonSupB.has(r)) return 'review_only';
    }
    return 'incompatible';
  }

  // Exact role intersection -> compatible
  for (const r of rolesA) {
    if (rolesB.has(r)) return 'compatible';
  }

  // Allow review_only for closely adjacent supervisory/operator/engineering pairs when rest of title aligns:
  const supervisoryPair =
    (rolesA.has('chief') && rolesB.has('supervisor')) ||
    (rolesA.has('supervisor') && rolesB.has('chief'));
  const operatorPair =
    (rolesA.has('board_operator') && rolesB.has('field_operator')) ||
    (rolesA.has('field_operator') && rolesB.has('board_operator'));
  const techEngPair =
    (rolesA.has('engineer') && rolesB.has('technician')) ||
    (rolesA.has('technician') && rolesB.has('engineer')) ||
    (rolesA.has('engineer') && rolesB.has('specialist')) ||
    (rolesA.has('specialist') && rolesB.has('engineer'));

  if (supervisoryPair || operatorPair || techEngPair) {
    return 'review_only';
  }

  return 'incompatible';
}

export function scoreJobPair(input: {
  officialTitleNormalized: string;
  passportTitleNormalized: string;
  officialHeadcount: number | null;
  passportHeadcount: number | null;
}): {
  score: number;
  stringSimilarity: number;
  wordSetSimilarity: number;
  headcountBonusApplied: boolean;
  headcountMatches: boolean | null;
  roleCompatibility: RoleCompatibility;
} {
  const strSim = computeStringSimilarity(
    input.officialTitleNormalized,
    input.passportTitleNormalized
  );
  const wordSim = computeWordSetSimilarity(
    input.officialTitleNormalized,
    input.passportTitleNormalized
  );
  const hasHeads =
    input.officialHeadcount !== null &&
    input.passportHeadcount !== null &&
    input.officialHeadcount > 0 &&
    input.passportHeadcount > 0;
  const headcountMatches = hasHeads
    ? input.officialHeadcount === input.passportHeadcount
    : null;
  const headcountBonusApplied = headcountMatches === true;

  const base = Math.max(strSim, wordSim);
  const score = Math.min(1, Number((base + (headcountBonusApplied ? 0.05 : 0)).toFixed(4)));
  const roleCompatibility = evaluateRoleCompatibility(
    input.officialTitleNormalized,
    input.passportTitleNormalized
  );

  return {
    score,
    stringSimilarity: Number(strSim.toFixed(4)),
    wordSetSimilarity: Number(wordSim.toFixed(4)),
    headcountBonusApplied,
    headcountMatches,
    roleCompatibility,
  };
}

export function hasSharedDomainToken(normA: string, normB: string): boolean {
  const genericTokens = new Set([
    'رئیس',
    'معاون',
    'سرپرست',
    'مدیر',
    'کارشناس',
    'مهندس',
    'مهندسی',
    'تکنسین',
    'کارمند',
    'مسئول',
    'متصدی',
    'واحد',
    'اداره',
    'کارگاه',
    'نوبتکار',
    'شیفت',
    'ارشد',
    'کار',
    'فنی',
    'عمومی',
    'گروه',
    'عملیات',
    'روزکار',
    'کارخانه',
  ]);
  const tokensA = new Set(normA.split(' ').filter((w) => w.length >= 2 && !genericTokens.has(w)));
  const tokensB = new Set(normB.split(' ').filter((w) => w.length >= 2 && !genericTokens.has(w)));
  for (const t of tokensA) {
    if (tokensB.has(t)) return true;
  }
  const specsA = new Set(SPECIALTY_DISCIPLINE_GROUPS.filter((g) => g.pattern.test(normA)).map((g) => g.key));
  const specsB = new Set(SPECIALTY_DISCIPLINE_GROUPS.filter((g) => g.pattern.test(normB)).map((g) => g.key));
  for (const s of specsA) {
    if (specsB.has(s)) return true;
  }
  return false;
}

const SPECIALTY_DISCIPLINE_GROUPS: ReadonlyArray<{ key: string; pattern: RegExp }> = [
  { key: 'electrical', pattern: /(?:^|\s)(?:برق|برقکار)(?=\s|$)/ },
  { key: 'instrument', pattern: /(?:^|\s)ابزار\s*دقیق(?=\s|$)/ },
  { key: 'mechanical', pattern: /(?:^|\s)مکانیک(?=\s|$)/ },
  { key: 'machinery', pattern: /(?:^|\s)(?:ماشینری|ماشین\s*الات)(?=\s|$)/ },
  { key: 'welding', pattern: /(?:^|\s)(?:جوشکار|جوشکاری)(?=\s|$)/ },
  { key: 'turning', pattern: /(?:^|\s)(?:تراشکار|تراشکاری)(?=\s|$)/ },
  { key: 'civil', pattern: /(?:^|\s)(?:ساختمانی|سیویل)(?=\s|$)/ },
  { key: 'hvac', pattern: /(?:^|\s)تهویه(?=\s|$)/ },
  { key: 'cims', pattern: /(?:^|\s)cims(?=\s|$)/ },
  { key: 'energy', pattern: /(?:^|\s)انرژی(?=\s|$)/ },
  { key: 'legal', pattern: /(?:^|\s)حقوقی(?=\s|$)/ },
  { key: 'it_network', pattern: /(?:^|\s)(?:شبکه|کامپیوتر|نرم\s*افزار)(?=\s|$)/ },
  { key: 'pr', pattern: /(?:^|\s)روابط\s*عمومی(?=\s|$)/ },
  { key: 'media', pattern: /(?:^|\s)(?:انتشارات|سمعی|بصری)(?=\s|$)/ },
  { key: 'procurement', pattern: /(?:^|\s)(?:تدارکات|خرید)(?=\s|$)/ },
  { key: 'warehouse', pattern: /(?:^|\s)(?:انبار|انباردار|انبارداری)(?=\s|$)/ },
  { key: 'tire', pattern: /(?:^|\s)پنچرگیر(?=\s|$)/ },
  { key: 'carwash', pattern: /(?:^|\s)کارواش(?=\s|$)/ },
  { key: 'labor_relations', pattern: /(?:^|\s)(?:روابط\s*کار|مددکاری)(?=\s|$)/ },
  { key: 'shipping', pattern: /(?:^|\s)(?:تحویل\s*کشتیرانی|کشتیرانی)(?=\s|$)/ },
  { key: 'metal_protection', pattern: /(?:^|\s)حفاظت\s*فلزات(?=\s|$)/ },
  { key: 'ndt', pattern: /(?:^|\s)غیر\s*مخرب|ndt(?=\s|$)/ },
  { key: 'planning', pattern: /(?:^|\s)برنامه\s*ریزی(?=\s|$)/ },
  { key: 'safety', pattern: /(?:^|\s)(?:ایمنی|hse)(?=\s|$)/ },
];

export function hasConflictingSpecialtyDiscipline(normA: string, normB: string): boolean {
  const specsA = new Set(SPECIALTY_DISCIPLINE_GROUPS.filter((g) => g.pattern.test(normA)).map((g) => g.key));
  const specsB = new Set(SPECIALTY_DISCIPLINE_GROUPS.filter((g) => g.pattern.test(normB)).map((g) => g.key));
  if (specsA.size === 0 || specsB.size === 0) return false;
  for (const s of specsA) {
    if (specsB.has(s)) return false;
  }
  return true;
}

function isShiftLikePair(normA: string, normB: string): boolean {
  return hasSharedDomainToken(normA, normB);
}

export function resolveCanonicalComplex(
  complexId: string,
  complexName: string,
  allComplexes: ReadonlyArray<DedupeComplexRecord>
): { canonicalComplexId: string; canonicalComplexName: string; isDuplicateComplex: boolean } {
  const compKey = compactNormalizedText(complexName);
  const aliasId = COMPLEX_CANONICAL_ALIASES[compKey];
  if (aliasId) {
    const target = allComplexes.find((c) => c.id === aliasId);
    if (target) {
      return {
        canonicalComplexId: target.id,
        canonicalComplexName: target.name,
        isDuplicateComplex: target.id !== complexId,
      };
    }
  }
  return {
    canonicalComplexId: complexId,
    canonicalComplexName: complexName,
    isDuplicateComplex: false,
  };
}

export function resolveUnitToOfficialUnits(
  job: DedupeJobRecord,
  allComplexes: ReadonlyArray<DedupeComplexRecord>,
  officialUnits: ReadonlyArray<DedupeUnitRecord>
): UnitResolution {
  const { canonicalComplexId, canonicalComplexName } = resolveCanonicalComplex(
    job.complexId,
    job.complexName,
    allComplexes
  );

  // Special handling for PDF-extracted complex "انبارها مدیریت پشتیبانی" (CMP-MXBKB31P-1P0-5851)
  if (job.complexId === 'CMP-MXBKB31P-1P0-5851') {
    const uNorm = normalizeBasicPersianText(job.unitName);
    if (uNorm.includes('رنگ') || uNorm.includes('سنگ زن')) {
      const sptComplex = allComplexes.find((c) => c.id === 'CMP-SPT');
      const paintUnit = officialUnits.find(
        (u) => u.complexId === 'CMP-SPT' && u.name.includes('رنگ و سند')
      );
      return {
        canonicalComplexId: sptComplex?.id ?? 'CMP-SPT',
        canonicalComplexName: sptComplex?.name ?? 'پشتیبانی تعمیرات',
        canonicalUnitId: paintUnit?.id ?? null,
        canonicalUnitName: paintUnit?.name ?? null,
        candidateUnitIds: paintUnit ? [paintUnit.id] : [],
        resolutionMethod: 'pdf_warehouse_paint_to_spt',
        isDuplicateUnit: true,
      };
    }
    const hqComplex = allComplexes.find((c) => c.id === 'CMP-HQ');
    const whUnit = officialUnits.find(
      (u) => u.complexId === 'CMP-HQ' && u.name.includes('عملیات کالا و انبار')
    );
    return {
      canonicalComplexId: hqComplex?.id ?? 'CMP-HQ',
      canonicalComplexName: hqComplex?.name ?? 'ادارات ستادی',
      canonicalUnitId: whUnit?.id ?? null,
      canonicalUnitName: whUnit?.name ?? null,
      candidateUnitIds: whUnit ? [whUnit.id] : [],
      resolutionMethod: 'pdf_warehouse_to_hq_inventory',
      isDuplicateUnit: true,
    };
  }

  const complexOfficialUnits = officialUnits.filter(
    (u) => u.complexId === canonicalComplexId
  );

  // Direct official unit already
  const directSelf = complexOfficialUnits.find((u) => u.id === job.unitId);
  if (directSelf) {
    return {
      canonicalComplexId,
      canonicalComplexName,
      canonicalUnitId: directSelf.id,
      canonicalUnitName: directSelf.name,
      candidateUnitIds: [directSelf.id],
      resolutionMethod: 'exact_official_unit',
      isDuplicateUnit: false,
    };
  }

  const uNorm = normalizeUnitKey(job.unitName);
  const uCompact = uNorm.replace(/\s+/g, '');
  const uSorted = sortedUnitTokens(job.unitName);

  // 1. Exact normalized match against official unit in canonical complex
  for (const u of complexOfficialUnits) {
    const ouNorm = normalizeUnitKey(u.name);
    if (ouNorm === uNorm || ouNorm.replace(/\s+/g, '') === uCompact) {
      return {
        canonicalComplexId,
        canonicalComplexName,
        canonicalUnitId: u.id,
        canonicalUnitName: u.name,
        candidateUnitIds: [u.id],
        resolutionMethod: 'normalized_unit_match',
        isDuplicateUnit: true,
      };
    }
  }

  // 2. Token-sorted unit match (e.g. بسپاران BD-SR بهره برداری <-> بهره برداری BDSR)
  for (const u of complexOfficialUnits) {
    if (sortedUnitTokens(u.name) === uSorted && uSorted.length > 0) {
      return {
        canonicalComplexId,
        canonicalComplexName,
        canonicalUnitId: u.id,
        canonicalUnitName: u.name,
        candidateUnitIds: [u.id],
        resolutionMethod: 'token_sorted_unit_match',
        isDuplicateUnit: true,
      };
    }
  }

  // 3. Complex-specific canonical unit mappings observed in Phase 1
  if (canonicalComplexId === 'CMP-BSP') {
    const fixedNorm = uNorm.replace(/(?<=^|\s)تعمرات(?=\s|$)/g, 'تعمیرات');
    const lineMatch = fixedNorm.match(/(?<![a-z])(bdsr|hd|ld|pp|pvc)(?![a-z])/);
    const lineCode = lineMatch ? lineMatch[1] : null;

    if (fixedNorm.includes('انبار') || fixedNorm.includes('بسته بندی')) {
      if (fixedNorm.includes('تعمیرات بسته بندی')) {
        const u = complexOfficialUnits.find((ou) =>
          normalizeUnitKey(ou.name).includes('تعمیرات بسته بندی')
        );
        if (u) {
          return {
            canonicalComplexId,
            canonicalComplexName,
            canonicalUnitId: u.id,
            canonicalUnitName: u.name,
            candidateUnitIds: [u.id],
            resolutionMethod: 'bsp_packaging_maint_unit',
            isDuplicateUnit: true,
          };
        }
      }
      const u = complexOfficialUnits.find((ou) =>
        normalizeUnitKey(ou.name).includes('انبارهای محصول')
      );
      if (u) {
        return {
          canonicalComplexId,
          canonicalComplexName,
          canonicalUnitId: u.id,
          canonicalUnitName: u.name,
          candidateUnitIds: [u.id],
          resolutionMethod: 'bsp_warehouse_unit',
          isDuplicateUnit: true,
        };
      }
    }

    if (fixedNorm.includes('مهندسی فرایند')) {
      const u = complexOfficialUnits.find((ou) =>
        normalizeUnitKey(ou.name).includes('مهندسی فرایند')
      );
      if (u) {
        return {
          canonicalComplexId,
          canonicalComplexName,
          canonicalUnitId: u.id,
          canonicalUnitName: u.name,
          candidateUnitIds: [u.id],
          resolutionMethod: 'bsp_process_eng_unit',
          isDuplicateUnit: true,
        };
      }
    }

    if (fixedNorm.includes('بهره برداری') && lineCode) {
      const u = complexOfficialUnits.find((ou) => {
        const k = normalizeUnitKey(ou.name);
        return k.includes('بهره برداری') && k.includes(lineCode);
      });
      if (u) {
        return {
          canonicalComplexId,
          canonicalComplexName,
          canonicalUnitId: u.id,
          canonicalUnitName: u.name,
          candidateUnitIds: [u.id],
          resolutionMethod: 'bsp_ops_line_unit',
          isDuplicateUnit: true,
        };
      }
    }

    if (lineCode) {
      const maintCandidates = complexOfficialUnits
        .filter((ou) => {
          const k = normalizeUnitKey(ou.name);
          return (k.includes('تعمیرات') || k.includes('سرویس های تعمیراتی')) && k.includes(lineCode);
        })
        .map((ou) => ou.id);
      if (maintCandidates.length > 0) {
        const primary = complexOfficialUnits.find((ou) => ou.id === maintCandidates[0])!;
        return {
          canonicalComplexId,
          canonicalComplexName,
          canonicalUnitId: primary.id,
          canonicalUnitName: primary.name,
          candidateUnitIds: maintCandidates,
          resolutionMethod: 'bsp_line_maintenance_unit',
          isDuplicateUnit: true,
        };
      }
    }
  }

  if (canonicalComplexId === 'CMP-ABN') {
    if (
      uNorm.includes('تعمیرات') ||
      uNorm.includes('ابزاردقیق') ||
      uNorm.includes('ماشینری') ||
      uNorm.includes('مکانیک') ||
      uNorm.includes('ولوشاپ') ||
      uNorm.includes('جوشکاری') ||
      uNorm.includes('ساختمانی')
    ) {
      const maint = complexOfficialUnits.find((ou) => normalizeUnitKey(ou.name) === 'تعمیرات');
      if (maint) {
        return {
          canonicalComplexId,
          canonicalComplexName,
          canonicalUnitId: maint.id,
          canonicalUnitName: maint.name,
          candidateUnitIds: [maint.id],
          resolutionMethod: 'abn_maintenance_subunit',
          isDuplicateUnit: true,
        };
      }
    }
    if (uNorm.includes('تصفیه خانه')) {
      const cands = complexOfficialUnits
        .filter((ou) => ['اب صنعتی', 'پساب صنعتی'].includes(normalizeUnitKey(ou.name)))
        .map((ou) => ou.id);
      if (cands.length > 0) {
        const primary = complexOfficialUnits.find((ou) => ou.id === cands[0])!;
        return {
          canonicalComplexId,
          canonicalComplexName,
          canonicalUnitId: primary.id,
          canonicalUnitName: primary.name,
          candidateUnitIds: cands,
          resolutionMethod: 'abn_water_treatment_subunit',
          isDuplicateUnit: true,
        };
      }
    }
  }

  if (canonicalComplexId === 'CMP-HQ') {
    if (uNorm.includes('دفاتر پیمانکاران')) {
      const srvComplex = allComplexes.find((c) => c.id === 'CMP-SRV');
      const srvUnit = officialUnits.find(
        (ou) => ou.complexId === 'CMP-SRV' && normalizeUnitKey(ou.name) === 'خدمات پشتیبانی'
      );
      if (srvComplex && srvUnit) {
        return {
          canonicalComplexId: srvComplex.id,
          canonicalComplexName: srvComplex.name,
          canonicalUnitId: srvUnit.id,
          canonicalUnitName: srvUnit.name,
          candidateUnitIds: [srvUnit.id],
          resolutionMethod: 'hq_contractor_offices_to_srv_services',
          isDuplicateUnit: true,
        };
      }
    }
    if (uNorm.includes('تغذیه')) {
      const srvComplex = allComplexes.find((c) => c.id === 'CMP-SRV');
      const restUnit = officialUnits.find(
        (ou) => ou.complexId === 'CMP-SRV' && normalizeUnitKey(ou.name) === 'رستوران'
      );
      if (srvComplex && restUnit) {
        return {
          canonicalComplexId: srvComplex.id,
          canonicalComplexName: srvComplex.name,
          canonicalUnitId: restUnit.id,
          canonicalUnitName: restUnit.name,
          candidateUnitIds: [restUnit.id],
          resolutionMethod: 'hq_nutrition_to_srv_restaurant',
          isDuplicateUnit: true,
        };
      }
    }
  }

  if (canonicalComplexId === 'CMP-SRV' && uNorm === 'خدمات') {
    const srvUnit = complexOfficialUnits.find(
      (ou) => normalizeUnitKey(ou.name) === 'خدمات پشتیبانی'
    );
    if (srvUnit) {
      return {
        canonicalComplexId,
        canonicalComplexName,
        canonicalUnitId: srvUnit.id,
        canonicalUnitName: srvUnit.name,
        candidateUnitIds: [srvUnit.id],
        resolutionMethod: 'srv_services_unit',
        isDuplicateUnit: true,
      };
    }
  }

  if (canonicalComplexId === 'CMP-SPT') {
    const sptAliases: Array<{ match: (s: string) => boolean; targets: string[] }> = [
      { match: (s) => s.includes('عایق') || s.includes('پلیت'), targets: ['عایق و پلیت بندی'] },
      { match: (s) => s.includes('ولو') || s.includes('سوپاپ'), targets: ['ولوشاپ'] },
      { match: (s) => s.includes('مبدل'), targets: ['مبدل شاپ'] },
      { match: (s) => s.includes('پمپ') || s.includes('جت'), targets: ['پمپ و جت'] },
      { match: (s) => s.includes('پساب'), targets: ['پساب صنعتی'] },
      { match: (s) => s.includes('ماشین الات حساس'), targets: ['ماشین آلات حساس'] },
      { match: (s) => s === 'نقاش', targets: ['رنگ و سند پلاست'] },
      { match: (s) => s.includes('سرپرست اداره') || s.includes('سرپرست اداری'), targets: ['اداری'] },
      { match: (s) => s.includes('الکتروموتور') || s.includes('سیم پیچی'), targets: ['سیم پیچی'] },
      { match: (s) => s === 'داربست بندی', targets: ['داربست بندی'] },
      { match: (s) => s === 'جوشکاری', targets: ['جوشکاری', 'کارگاه متمرکز'] },
      { match: (s) => s === 'آهنگر' || s === 'اهنگر', targets: ['کارگاه متمرکز', 'جوشکاری'] },
      { match: (s) => s === 'برق', targets: ['کارگاه متمرکز', 'سیم پیچی', 'ابزار دقیق'] },
      { match: (s) => s.includes('الکترونیک'), targets: ['ابزار دقیق', 'آنالایزر'] },
      { match: (s) => s.includes('جرثقیل') || s.includes('لیفتراک'), targets: ['حمل و نقل سنگین'] },
      { match: (s) => s.includes('پنچر') || s.includes('کارواش') || s.includes('صافکار') || s.includes('سرویس کار') || s.includes('هیدرولیک'), targets: ['تعمیرگاه سنگین', 'حمل و نقل سنگین'] },
      { match: (s) => s === 'ریگر', targets: ['داربست بندی', 'حمل و نقل سنگین'] },
      { match: (s) => s === 'مکانیک', targets: ['تعمیرگاه سنگین', 'کارگاه متمرکز', 'مبدل شاپ', 'پمپ و جت'] },
      { match: (s) => s === 'برنامه ریز' || s === 'انبار دار' || s === 'انباردار', targets: complexOfficialUnits.map((u) => u.name) },
    ];
    for (const rule of sptAliases) {
      if (rule.match(uNorm)) {
        const targetNorms = new Set(rule.targets.map((t) => normalizeUnitKey(t)));
        const matchedUnits = complexOfficialUnits.filter((ou) => targetNorms.has(normalizeUnitKey(ou.name)));
        if (matchedUnits.length > 0) {
          return {
            canonicalComplexId,
            canonicalComplexName,
            canonicalUnitId: matchedUnits[0].id,
            canonicalUnitName: matchedUnits[0].name,
            candidateUnitIds: matchedUnits.map((m) => m.id),
            resolutionMethod: 'spt_single_job_unit_map',
            isDuplicateUnit: true,
          };
        }
      }
    }
  }

  // 4. Longest official unit name contained inside PDF-concatenated unit name (e.g. "آبدارچی - منابع انسانی" -> "منابع انسانی")
  const containedMatches = complexOfficialUnits
    .filter((ou) => {
      const k = normalizeUnitKey(ou.name);
      return k.length >= 3 && (uNorm.includes(k) || uCompact.includes(k.replace(/\s+/g, '')));
    })
    .sort((a, b) => b.name.length - a.name.length);

  if (containedMatches.length > 0) {
    return {
      canonicalComplexId,
      canonicalComplexName,
      canonicalUnitId: containedMatches[0].id,
      canonicalUnitName: containedMatches[0].name,
      candidateUnitIds: [containedMatches[0].id],
      resolutionMethod: 'contained_official_unit',
      isDuplicateUnit: true,
    };
  }

  return {
    canonicalComplexId,
    canonicalComplexName,
    canonicalUnitId: null,
    canonicalUnitName: null,
    candidateUnitIds: [],
    resolutionMethod: 'unmatched_unit',
    isDuplicateUnit: false,
  };
}

interface PotentialLink {
  passportJob: DedupeJobRecord;
  officialJob: DedupeJobRecord;
  unitRes: UnitResolution;
  passportNormalized: string;
  officialNormalized: string;
  score: number;
  stringSimilarity: number;
  wordSetSimilarity: number;
  headcountBonusApplied: boolean;
  headcountMatches: boolean | null;
  category: 'الف' | 'ب';
  reason: string;
}

export function buildJobDeduplicationPlan(input: {
  complexes: ReadonlyArray<DedupeComplexRecord>;
  units: ReadonlyArray<DedupeUnitRecord>;
  jobs: ReadonlyArray<DedupeJobRecord>;
  officialTargetsByComplexId?: ReadonlyMap<string, number>;
  unmatchedOrgSummaryNote?: string;
}): JobDeduplicationPhase3Report {
  const officialJobs = input.jobs.filter((j) => j.source === 'فهرست رسمی');
  const passportJobs = input.jobs.filter((j) => j.source === 'شناسنامه');

  const officialUnitIdSet = new Set(officialJobs.map((j) => j.unitId));
  const officialUnits = input.units.filter((u) => officialUnitIdSet.has(u.id));
  const officialUnitNamesByComplex = new Map<string, string[]>();
  for (const ou of officialUnits) {
    const arr = officialUnitNamesByComplex.get(ou.complexId) ?? [];
    arr.push(ou.name);
    officialUnitNamesByComplex.set(ou.complexId, arr);
  }
  const allCompanyNames = input.complexes.map((c) => c.name);

  const normalizedTitleById = new Map<string, string>();
  for (const job of input.jobs) {
    const canonicalComplexId = resolveCanonicalComplex(
      job.complexId,
      job.complexName,
      input.complexes
    ).canonicalComplexId;
    const scopedUnitNames = [
      job.unitName,
      ...(officialUnitNamesByComplex.get(canonicalComplexId) ?? []),
    ];
    normalizedTitleById.set(
      job.id,
      normalizeJobTitleForMatching(job.title, {
        unitNames: scopedUnitNames,
        companyNames: [job.complexName, ...allCompanyNames],
      })
    );
  }

  const officialJobsByUnitId = new Map<string, DedupeJobRecord[]>();
  for (const oj of officialJobs) {
    const arr = officialJobsByUnitId.get(oj.unitId) ?? [];
    arr.push(oj);
    officialJobsByUnitId.set(oj.unitId, arr);
  }

  // Track unit-level duplicates for reporting
  const unitResByJobId = new Map<string, UnitResolution>();
  const unitDedupMap = new Map<
    string,
    {
      sourceComplexName: string;
      sourceUnitId: string;
      sourceUnitName: string;
      targetComplexName: string;
      targetUnitId: string | null;
      targetUnitName: string | null;
      method: string;
      jobCount: number;
    }
  >();

  const potentialLinks: PotentialLink[] = [];

  for (const pj of passportJobs) {
    const unitRes = resolveUnitToOfficialUnits(pj, input.complexes, officialUnits);
    unitResByJobId.set(pj.id, unitRes);

    if (unitRes.isDuplicateUnit) {
      const existing = unitDedupMap.get(pj.unitId);
      if (existing) {
        existing.jobCount += 1;
      } else {
        unitDedupMap.set(pj.unitId, {
          sourceComplexName: pj.complexName,
          sourceUnitId: pj.unitId,
          sourceUnitName: pj.unitName,
          targetComplexName: unitRes.canonicalComplexName,
          targetUnitId: unitRes.canonicalUnitId,
          targetUnitName: unitRes.canonicalUnitName,
          method: unitRes.resolutionMethod,
          jobCount: 1,
        });
      }
    }

    const candidateOfficialJobs: DedupeJobRecord[] = [];
    for (const uid of unitRes.candidateUnitIds) {
      const list = officialJobsByUnitId.get(uid);
      if (list) candidateOfficialJobs.push(...list);
    }

    const pjNorm = normalizedTitleById.get(pj.id) ?? '';
    const pjHeadcount = pj.workerCount;

    for (const oj of candidateOfficialJobs) {
      const ojNorm = normalizedTitleById.get(oj.id) ?? '';
      const ojHeadcount = oj.officialHeadcount ?? oj.workerCount;
      const scored = scoreJobPair({
        officialTitleNormalized: ojNorm,
        passportTitleNormalized: pjNorm,
        officialHeadcount: ojHeadcount,
        passportHeadcount: pjHeadcount,
      });

      if (scored.roleCompatibility === 'incompatible') {
        continue;
      }

      const identicalNorm =
        pjNorm.length > 0 &&
        (pjNorm === ojNorm || pjNorm.replace(/\s+/g, '') === ojNorm.replace(/\s+/g, ''));

      let category: 'الف' | 'ب' | null = null;
      let reason = '';

      if (scored.roleCompatibility === 'compatible') {
        const subsetWithMultiHeadcount =
          scored.headcountMatches === true &&
          pjHeadcount >= 2 &&
          scored.wordSetSimilarity >= 0.3 &&
          (ojNorm.split(' ').includes(pjNorm) || pjNorm.split(' ').includes(ojNorm));
        if (identicalNorm || scored.score >= 0.9) {
          category = 'الف';
          reason = identicalNorm ? 'عنوان_نرمال_یکسان' : 'شباهت_بالای_0.9';
        } else if (scored.score >= 0.65) {
          category = 'ب';
          reason = 'شباهت_متوسط_0.65_تا_0.9';
        } else if (
          subsetWithMultiHeadcount ||
          (scored.headcountMatches &&
            (scored.score >= 0.55 || (scored.score >= 0.4 && hasSharedDomainToken(ojNorm, pjNorm))))
        ) {
          category = 'ب';
          reason = 'headcount_برابر_و_شباهت_نسبی';
        }
      } else if (scored.roleCompatibility === 'review_only') {
        if (
          scored.score >= 0.65 ||
          (scored.headcountMatches && (scored.score >= 0.45 || hasSharedDomainToken(pjNorm, ojNorm)))
        ) {
          category = 'ب';
          reason = scored.headcountMatches
            ? 'نقش_نزدیک_با_headcount_برابر'
            : 'نقش_نزدیک_نیازمند_بررسی';
        }
      }

      if (category) {
        potentialLinks.push({
          passportJob: pj,
          officialJob: oj,
          unitRes,
          passportNormalized: pjNorm,
          officialNormalized: ojNorm,
          score: scored.score,
          stringSimilarity: scored.stringSimilarity,
          wordSetSimilarity: scored.wordSetSimilarity,
          headcountBonusApplied: scored.headcountBonusApplied,
          headcountMatches: scored.headcountMatches,
          category,
          reason,
        });
      }
    }
  }

  // Detect ties where two official jobs in the same pool compete for the same passport job with near-equal score
  const linksByPassport = new Map<string, PotentialLink[]>();
  for (const link of potentialLinks) {
    const arr = linksByPassport.get(link.passportJob.id) ?? [];
    arr.push(link);
    linksByPassport.set(link.passportJob.id, arr);
  }
  for (const links of linksByPassport.values()) {
    links.sort(
      (a, b) =>
        (a.category === 'الف' ? 0 : 1) - (b.category === 'الف' ? 0 : 1) ||
        b.score - a.score ||
        (b.headcountMatches ? 1 : 0) - (a.headcountMatches ? 1 : 0)
    );
    if (
      links.length >= 2 &&
      links[0].category === 'الف' &&
      Math.abs(links[0].score - links[1].score) < 0.05 &&
      !links[0].headcountMatches &&
      links[0].officialNormalized !== links[0].passportNormalized
    ) {
      links[0].category = 'ب';
      links[0].reason = 'ابهام_بین_دو_شغل_رسمی';
    }
  }

  // 1-to-1 greedy global assignment sorted by priority: Category الف first, exact normalized title, score DESC, headcount match
  const sortedLinks = [...potentialLinks].sort(
    (a, b) =>
      (a.category === 'الف' ? 0 : 1) - (b.category === 'الف' ? 0 : 1) ||
      (a.passportNormalized === a.officialNormalized ? 0 : 1) -
        (b.passportNormalized === b.officialNormalized ? 0 : 1) ||
      b.score - a.score ||
      (b.headcountMatches ? 1 : 0) - (a.headcountMatches ? 1 : 0) ||
      a.passportJob.id.localeCompare(b.passportJob.id)
  );

  const assignedOfficial = new Set<string>();
  const assignedPassport = new Map<string, PotentialLink>();

  for (const link of sortedLinks) {
    if (assignedPassport.has(link.passportJob.id)) continue;
    if (assignedOfficial.has(link.officialJob.id)) continue;
    assignedOfficial.add(link.officialJob.id);
    assignedPassport.set(link.passportJob.id, link);
  }

  const rows: JobMatchCandidateResult[] = [];
  const headcountMismatches: HeadcountMismatchRow[] = [];

  for (const pj of passportJobs) {
    const unitRes = unitResByJobId.get(pj.id)!;
    const assigned = assignedPassport.get(pj.id);

    if (assigned) {
      const oj = assigned.officialJob;
      const ojHeadcount = oj.officialHeadcount ?? oj.workerCount;
      const displayUnit =
        oj.unitName === pj.unitName ? oj.unitName : `${oj.unitName} ← ${pj.unitName}`;

      rows.push({
        complexName: unitRes.canonicalComplexName,
        unitName: displayUnit,
        passportUnitName: pj.unitName,
        passportJobId: pj.id,
        passportTitle: pj.title,
        passportHeadcount: pj.workerCount,
        officialJobId: oj.id,
        officialTitle: oj.title,
        officialHeadcount: ojHeadcount,
        officialUnitName: oj.unitName,
        normalizedPassportTitle: assigned.passportNormalized,
        normalizedOfficialTitle: assigned.officialNormalized,
        score: assigned.score,
        stringSimilarity: assigned.stringSimilarity,
        wordSetSimilarity: assigned.wordSetSimilarity,
        headcountBonusApplied: assigned.headcountBonusApplied,
        headcountMatches: assigned.headcountMatches,
        category: assigned.category,
        matchReason: assigned.reason,
        activityCount: pj.activityCount,
        exposureCount: pj.exposureCount,
        riskFactorCount: pj.riskFactorCount,
        correctiveActionCount: pj.correctiveActionCount,
      });

      if (pj.workerCount !== ojHeadcount) {
        headcountMismatches.push({
          complexName: unitRes.canonicalComplexName,
          unitName: oj.unitName,
          officialJobId: oj.id,
          officialTitle: oj.title,
          officialHeadcount: ojHeadcount,
          passportJobId: pj.id,
          passportTitle: pj.title,
          passportHeadcount: pj.workerCount,
          category: assigned.category,
          score: assigned.score,
        });
      }
    } else {
      const pjNorm = normalizedTitleById.get(pj.id) ?? '';
      const unitLabel = unitRes.canonicalUnitName
        ? unitRes.canonicalUnitName === pj.unitName
          ? unitRes.canonicalUnitName
          : `${unitRes.canonicalUnitName} ← ${pj.unitName}`
        : pj.unitName;

      rows.push({
        complexName: unitRes.canonicalComplexName,
        unitName: unitLabel,
        passportUnitName: pj.unitName,
        passportJobId: pj.id,
        passportTitle: pj.title,
        passportHeadcount: pj.workerCount,
        officialJobId: null,
        officialTitle: null,
        officialHeadcount: null,
        officialUnitName: unitRes.canonicalUnitName,
        normalizedPassportTitle: pjNorm,
        normalizedOfficialTitle: null,
        score: 0,
        stringSimilarity: 0,
        wordSetSimilarity: 0,
        headcountBonusApplied: false,
        headcountMatches: null,
        category: 'ج',
        matchReason:
          unitRes.candidateUnitIds.length === 0 ? 'واحد_بدون_تطبیق_یا_شغل_جدید' : 'شغل_جدید_بدون_معادل_رسمی',
        activityCount: pj.activityCount,
        exposureCount: pj.exposureCount,
        riskFactorCount: pj.riskFactorCount,
        correctiveActionCount: pj.correctiveActionCount,
      });
    }
  }

  const categoryOrder: Record<MatchCategory, number> = { الف: 0, ب: 1, ج: 2 };
  rows.sort(
    (a, b) =>
      categoryOrder[a.category] - categoryOrder[b.category] ||
      a.complexName.localeCompare(b.complexName, 'fa') ||
      a.unitName.localeCompare(b.unitName, 'fa') ||
      b.score - a.score
  );

  const unmatchedOfficialJobs = officialJobs
    .filter((oj) => !assignedOfficial.has(oj.id))
    .map((oj) => ({
      jobId: oj.id,
      complexName: oj.complexName,
      unitName: oj.unitName,
      title: oj.title,
      headcount: oj.officialHeadcount ?? oj.workerCount,
    }));

  const categoryACount = rows.filter((r) => r.category === 'الف').length;
  const categoryBCount = rows.filter((r) => r.category === 'ب').length;
  const categoryCCount = rows.filter((r) => r.category === 'ج').length;

  // Build per-complex summary using canonical complex IDs
  const canonicalComplexList = input.complexes.filter(
    (c) => resolveCanonicalComplex(c.id, c.name, input.complexes).canonicalComplexId === c.id
  );
  const complexSummary: ComplexDedupeSummaryRow[] = canonicalComplexList.map((c) => {
    const offCount = officialJobs.filter((j) => j.complexId === c.id).length;
    const rawInCanonical = input.jobs.filter(
      (j) => resolveCanonicalComplex(j.complexId, j.complexName, input.complexes).canonicalComplexId === c.id
    );
    const catARows = rows.filter((r) => r.complexName === c.name && r.category === 'الف').length;
    const catBRows = rows.filter((r) => r.complexName === c.name && r.category === 'ب').length;
    const catCRows = rows.filter((r) => r.complexName === c.name && r.category === 'ج').length;
    const pasCount = catARows + catBRows + catCRows;
    return {
      complexId: c.id,
      complexName: c.name,
      officialTargetCount: input.officialTargetsByComplexId?.get(c.id) ?? null,
      currentTotalJobs: rawInCanonical.length,
      officialDbJobs: offCount,
      passportJobs: pasCount,
      categoryA: catARows,
      categoryB: catBRows,
      categoryC: catCRows,
      projectedActiveAfterAutoMerge: offCount + catBRows + catCRows,
      projectedActiveAfterABMerge: offCount + catCRows,
    };
  });

  const unitDeduplicationSummary = Array.from(unitDedupMap.values()).sort(
    (a, b) =>
      a.targetComplexName.localeCompare(b.targetComplexName, 'fa') ||
      a.sourceUnitName.localeCompare(b.sourceUnitName, 'fa')
  );

  const duplicateComplexesCount = input.complexes.filter(
    (c) => resolveCanonicalComplex(c.id, c.name, input.complexes).isDuplicateComplex
  ).length + (input.complexes.some((c) => c.id === 'CMP-MXBKB31P-1P0-5851') ? 1 : 0);

  return {
    totalJobs: input.jobs.length,
    officialJobsCount: officialJobs.length,
    passportJobsCount: passportJobs.length,
    totalUnits: input.units.length,
    duplicateUnitsCount: unitDeduplicationSummary.length,
    duplicateComplexesCount,
    categoryACount,
    categoryBCount,
    categoryCCount,
    officialWithoutPassportCount: unmatchedOfficialJobs.length,
    passportUnmatchedCount: categoryCCount,
    headcountMismatchCount: headcountMismatches.length,
    unmatchedOrgSummaryRowNote:
      input.unmatchedOrgSummaryNote ??
      'ردیف «ستادی بندرامام / بسیج / کارمند اداری» (۳ ریسک) در org_summary_assessment بی‌تطبیق است و معادل شناسنامه‌ای آن در EXP-JOB-MXBKB304-13A-4015 (اداری ستادی بندرامام / کارمند اداری بسیج / کارمند اداری، ۶ نفر) قرار دارد.',
    rows,
    unmatchedOfficialJobs,
    headcountMismatches,
    complexSummary,
    unitDeduplicationSummary,
    csv: formatJobDeduplicationCsv(rows),
  };
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function formatJobDeduplicationCsv(rows: ReadonlyArray<JobMatchCandidateResult>): string {
  const header = [
    'مجتمع',
    'واحد',
    'عنوان رسمی',
    'headcount رسمی',
    'عنوان شناسنامه',
    'headcount شناسنامه',
    'امتیاز',
    'دسته (الف/ب/ج)',
    'تعداد فعالیت',
    'تعداد ردیف ریسک',
    'تعداد اقدام اصلاحی',
  ].join(',');

  const lines = rows.map((r) =>
    [
      r.complexName,
      r.unitName,
      r.officialTitle ?? '',
      r.officialHeadcount ?? '',
      r.passportTitle,
      r.passportHeadcount,
      r.score.toFixed(2),
      r.category,
      r.activityCount,
      r.riskFactorCount,
      r.correctiveActionCount,
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return '\uFEFF' + [header, ...lines].join('\n');
}
