/**
 * Pure read-only classifier for COHRA View 2 diagnostics:
 * - Flags suspect OEL rows (`oel_suspect = true`) without mutating risk_factor_results
 * - Splits Level 4 & 5 rows into «بالاتر از حد مجاز» vs «نزدیک به حد مجاز»
 * - Categorizes unassessed rows into 3 distinct groups
 */

export type OelSuspectRuleKey =
  | 'nh3_wrong_oel'
  | 'amine_wrong_oel'
  | 'hcl_wrong_oel'
  | 'h2s_unit_ug'
  | 'oel_version_conflict';

export interface OelSuspectRuleMeta {
  key: OelSuspectRuleKey;
  labelFa: string;
}

export const OEL_SUSPECT_RULES: Record<OelSuspectRuleKey, OelSuspectRuleMeta> = {
  nh3_wrong_oel: {
    key: 'nh3_wrong_oel',
    labelFa: 'آمونیاک (NH3) با حد مجاز نامتعارف (۱۱۸۷ یا ۲۸۷)',
  },
  amine_wrong_oel: {
    key: 'amine_wrong_oel',
    labelFa: 'آمین‌ها / مورفولین با حد مجاز نامتعارف (۴۷۵، ۹۵۰، ۱۱۵ یا ۲۳۰)',
  },
  hcl_wrong_oel: {
    key: 'hcl_wrong_oel',
    labelFa: 'اسید کلریدریک (HCl) با حد مجاز نامتعارف (۹۵)',
  },
  h2s_unit_ug: {
    key: 'h2s_unit_ug',
    labelFa: 'سولفید هیدروژن (H2S) با واحد میکروگرم (µg)',
  },
  oel_version_conflict: {
    key: 'oel_version_conflict',
    labelFa: 'تضاد نسخه/مقدار حد مجاز (بنزن، کلر، استایرن، اتیلن یا اتیلن دی‌کلراید)',
  },
};

export interface OelSuspectClassification {
  isSuspect: boolean;
  ruleKey: OelSuspectRuleKey | null;
  reasonFa: string | null;
  canonicalConflictKey: string | null;
}

export type UnassessedBucketKey =
  | 'non_cohra_category'
  | 'missing_measurement'
  | 'unknown_agent_or_missing_oel';

export type HighRiskOelGroupKey = 'above_oel' | 'near_oel';

export function normalizeAgentForOelCheck(raw: string | null | undefined): string {
  return String(raw || '')
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/[\u064B-\u065F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function toFiniteNumber(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  return Number.isFinite(num) ? num : null;
}

function approxIn(value: number | null, targets: number[], tolerance = 0.5): boolean {
  if (value === null) return false;
  return targets.some((t) => Math.abs(value - t) <= tolerance);
}

/**
 * Returns the canonical key if the agent belongs to the version-conflict watchlist:
 * Benzene, Chlorine, Styrene, Ethylene, or Ethylene Dichloride (EDC).
 */
export function getConflictWatchlistAgentKey(factorName: string | null | undefined): string | null {
  const n = normalizeAgentForOelCheck(factorName);
  if (!n) return null;

  // Check EDC first (contains "اتیلن" and "کلر")
  if (
    n.includes('اتیلن دی کلراید') ||
    n.includes('اتیلن دی کلرید') ||
    n.includes('دی کلرواتان') ||
    n.includes('ethylene dichloride') ||
    /\bedc\b/.test(n)
  ) {
    return 'edc';
  }

  // Benzene (exclude ethylbenzene)
  if ((n.includes('بنزن') || n.includes('benzene')) && !n.includes('اتیل بنزن') && !n.includes('ethylbenzene')) {
    return 'benzene';
  }

  // Styrene
  if (n.includes('استایرن') || n.includes('styrene')) {
    return 'styrene';
  }

  // Chlorine (exclude hydrochloric acid, chloride salts, PVC, etc.)
  if (
    (n === 'کلر' || n.includes('گاز کلر') || /\bchlorine\b/.test(n) || /^کلر\s*\(/.test(n)) &&
    !n.includes('کلرید') &&
    !n.includes('کلریدریک')
  ) {
    return 'chlorine';
  }

  // Ethylene (exclude polyethylene, ethylene glycol, EDC)
  if (
    (n === 'اتیلن' || n.includes('گاز اتیلن') || /\bethylene\b/.test(n) || /^اتیلن\s*\(/.test(n)) &&
    !n.includes('پلی اتیلن') &&
    !n.includes('گلیکول') &&
    !n.includes('اکسید') &&
    !n.includes('دی کلر')
  ) {
    return 'ethylene';
  }

  return null;
}

/**
 * Builds the set of watchlist agent keys that actually have >= 2 distinct positive OEL values
 * in the current representative risk rows.
 */
export function detectConflictingOelAgentKeys(
  rows: Array<{ factorName: string | null; oel: number | string | null }>
): Map<string, number[]> {
  const oelsByKey = new Map<string, Set<number>>();
  for (const row of rows) {
    const key = getConflictWatchlistAgentKey(row.factorName);
    if (!key) continue;
    const oelNum = toFiniteNumber(row.oel);
    if (oelNum === null || oelNum <= 0) continue;
    const rounded = Math.round(oelNum * 10000) / 10000;
    let set = oelsByKey.get(key);
    if (!set) {
      set = new Set<number>();
      oelsByKey.set(key, set);
    }
    set.add(rounded);
  }

  const conflicts = new Map<string, number[]>();
  for (const [key, set] of oelsByKey.entries()) {
    if (set.size >= 2) {
      conflicts.set(key, Array.from(set).sort((a, b) => a - b));
    }
  }
  return conflicts;
}

/**
 * Pure per-row classifier for suspect OEL values.
 * Does NOT alter data or recalculate risk ranks.
 */
export function classifyOelSuspect(
  row: {
    factorName: string | null;
    oel: number | string | null;
    unitOfMeasure: string | null;
    measuredText?: string | null;
  },
  conflictOelsByAgent: Map<string, number[]>
): OelSuspectClassification {
  const n = normalizeAgentForOelCheck(row.factorName);
  const oelNum = toFiniteNumber(row.oel);
  const unitNorm = normalizeAgentForOelCheck(row.unitOfMeasure);
  const measuredTextNorm = normalizeAgentForOelCheck(row.measuredText);

  // 1) NH3 with 1187 or 287
  if (
    (n.includes('آمونیاک') || n.includes('ammonia') || /\bnh3\b/.test(n)) &&
    approxIn(oelNum, [1187, 287])
  ) {
    return {
      isSuspect: true,
      ruleKey: 'nh3_wrong_oel',
      reasonFa: `حد مجاز ثبت‌شده (${oelNum}) برای آمونیاک نامتعارف است (مقدار مورد انتظار نزدیک به ۲۵ ppm).`,
      canonicalConflictKey: null,
    };
  }

  // 2) Amines / Morpholine / Cyclohexylamine / Ethanolamine with 475 / 950 / 115 / 230
  if (
    (n.includes('آمین') ||
      n.includes('amine') ||
      n.includes('مورفولین') ||
      n.includes('morpholine') ||
      n.includes('سیکلو هگزیل') ||
      n.includes('سیکلوهگزیل') ||
      n.includes('سیکو هگزیل') ||
      n.includes('اتانول آمین')) &&
    approxIn(oelNum, [475, 950, 115, 230])
  ) {
    return {
      isSuspect: true,
      ruleKey: 'amine_wrong_oel',
      reasonFa: `حد مجاز ثبت‌شده (${oelNum}) برای آمین‌ها/مورفولین در دست بازبینی است.`,
      canonicalConflictKey: null,
    };
  }

  // 3) HCl with 95
  if (
    (n.includes('hcl') ||
      n.includes('کلریدریک') ||
      n.includes('هیدروکلریک') ||
      n.includes('کلرید هیدروژن') ||
      n.includes('هیدروژن کلرید')) &&
    approxIn(oelNum, [95])
  ) {
    return {
      isSuspect: true,
      ruleKey: 'hcl_wrong_oel',
      reasonFa: `حد مجاز ثبت‌شده (${oelNum}) برای اسید کلریدریک نامتعارف است.`,
      canonicalConflictKey: null,
    };
  }

  // 4) H2S with µg / ug / میکروگرم
  if (
    (n.includes('h2s') ||
      n.includes('سولفید هیدروژن') ||
      n.includes('هیدروژن سولفید')) &&
    (unitNorm.includes('µg') ||
      unitNorm.includes('μg') ||
      unitNorm.includes('ug') ||
      unitNorm.includes('میکروگرم') ||
      unitNorm.includes('میکرو گرم') ||
      measuredTextNorm.includes('µg') ||
      measuredTextNorm.includes('μg') ||
      measuredTextNorm.includes('ug') ||
      measuredTextNorm.includes('میکروگرم') ||
      measuredTextNorm.includes('میکرو گرم'))
  ) {
    return {
      isSuspect: true,
      ruleKey: 'h2s_unit_ug',
      reasonFa: 'واحد ثبت‌شده برای H2S میکروگرم (µg) است و نیاز به بازبینی تبدیل واحد دارد.',
      canonicalConflictKey: null,
    };
  }

  // 5) Version/OEL conflict for Benzene, Chlorine, Styrene, Ethylene, EDC
  const conflictKey = getConflictWatchlistAgentKey(row.factorName);
  if (conflictKey && oelNum !== null && oelNum > 0 && conflictOelsByAgent.has(conflictKey)) {
    const distinctOels = conflictOelsByAgent.get(conflictKey) || [];
    return {
      isSuspect: true,
      ruleKey: 'oel_version_conflict',
      reasonFa: `چند حد مجاز متفاوت (${distinctOels.join(' ، ')}) برای این عامل ثبت شده است؛ نسخه مرجع در دست بازبینی.`,
      canonicalConflictKey: conflictKey,
    };
  }

  return {
    isSuspect: false,
    ruleKey: null,
    reasonFa: null,
    canonicalConflictKey: null,
  };
}

/**
 * Classifies unassessed representative risk rows into the 3 explicit COHRA buckets.
 */
export function classifyUnassessedBucket(row: {
  category: string | null;
  measuredValue: number | string | null;
  oel: number | string | null;
}): UnassessedBucketKey {
  const cat = String(row.category || '').trim().toLowerCase();
  if (cat === 'ergonomic' || cat === 'psychosocial' || cat === 'biological') {
    return 'non_cohra_category';
  }
  const hasMeasurement =
    row.measuredValue !== null &&
    row.measuredValue !== undefined &&
    String(row.measuredValue).trim() !== '' &&
    Number.isFinite(Number(row.measuredValue));

  if (!hasMeasurement) {
    return 'missing_measurement';
  }

  // Has measurement value in physical/chemical, but unassessed -> unknown agent (missing catalog key/HR) or missing OEL
  return 'unknown_agent_or_missing_oel';
}

/**
 * Splits assessed Level 4 & 5 rows into «بالاتر از حد مجاز» vs «نزدیک به حد مجاز».
 */
export function classifyHighRiskOelGroup(row: {
  measuredValue: number | string | null;
  oel: number | string | null;
}): HighRiskOelGroupKey {
  const m = toFiniteNumber(row.measuredValue);
  const o = toFiniteNumber(row.oel);
  if (m !== null && o !== null && o > 0 && m > o) {
    return 'above_oel';
  }
  return 'near_oel';
}
