import { executeSql } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from './auditLogService.ts';

export const OEL_ED6_BATCH_ID = 'oel-ed6-impl-20261228-044500';
export const OEL_NEAR_LIMIT_SETTING_KEY = 'oel_near_limit_threshold';
export const DEFAULT_NEAR_LIMIT_THRESHOLD = 0.5;
export const MOLAR_VOLUME_25C = 24.45; // L/mol at 25°C, 760 mmHg

export type OelStatus = 'draft' | 'expert_verified' | 'rejected';
export type ParticulateFraction = 'total' | 'respirable' | 'inhalable' | 'thoracic';
export type ShiftRuleMethod = 'half_of_8h' | 'exchange_rate_3db' | 'none' | 'as_reported';
export type AgentClass = 'chemical' | 'noise' | 'other' | 'any';
export type DailyHoursSource = 'profile' | 'weekly_only' | 'missing';
export type QuarantineIssue =
  | 'multi_limit'
  | 'ppm_ge_100'
  | 'non_numeric'
  | 'no_limit'
  | 'unitless';
export type QuarantineReviewStatus = 'needs_review' | 'accepted_as_note' | 'ignored' | 'resolved';
export type AgentOelMappingType = 'exact' | 'group' | 'particulate_nos' | 'none';
export type MeasurementMetric = 'TWA' | 'STEL' | 'ceiling' | 'Leq' | 'WBGT' | 'other';
export type MeasurementYear = 1403 | 1401 | 1396;

export interface NoiseDurationLimitRow {
  durationHours: number;
  durationLabelFa: string;
  oelDba: number;
  alDba: number;
}

/** Table 3 of Iran Ministry of Health OEL Edition 6 (1405) — Noise (3 dB exchange rate) */
export const NOISE_DURATION_TABLE_ED6: ReadonlyArray<NoiseDurationLimitRow> = [
  { durationHours: 24, durationLabelFa: '۲۴ ساعت', oelDba: 80, alDba: 77 },
  { durationHours: 16, durationLabelFa: '۱۶ ساعت', oelDba: 82, alDba: 79 },
  { durationHours: 10, durationLabelFa: '۱۰ ساعت (مثال کتابچه)', oelDba: 84, alDba: 81 },
  { durationHours: 8, durationLabelFa: '۸ ساعت', oelDba: 85, alDba: 82 },
  { durationHours: 4, durationLabelFa: '۴ ساعت', oelDba: 88, alDba: 85 },
  { durationHours: 2, durationLabelFa: '۲ ساعت', oelDba: 91, alDba: 88 },
  { durationHours: 1, durationLabelFa: '۱ ساعت', oelDba: 94, alDba: 91 },
  { durationHours: 0.5, durationLabelFa: '۳۰ دقیقه', oelDba: 97, alDba: 94 },
  { durationHours: 0.25, durationLabelFa: '۱۵ دقیقه', oelDba: 100, alDba: 97 },
];

export interface NormalizedUnitInfo {
  unit: 'ppm' | 'mg/m3' | 'f/ml' | 'dBA' | null;
  particulateFraction: ParticulateFraction | null;
  raw: string;
}

export function normalizeOelUnit(rawUnit: string | null | undefined): NormalizedUnitInfo {
  const raw = String(rawUnit ?? '').trim();
  if (!raw) return { unit: null, particulateFraction: null, raw: '' };

  const compact = raw
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = compact.toLowerCase();

  let particulateFraction: ParticulateFraction | null = null;
  if (/\(\s*r\s*\)|respirable|قابل\s*تنفس/.test(lower)) particulateFraction = 'respirable';
  else if (/\(\s*i\s*\)|inhalable|قابل\s*استنشاق/.test(lower)) particulateFraction = 'inhalable';
  else if (/\(\s*t\s*\)|thoracic|سینه\s*ای|توراسیک/.test(lower)) particulateFraction = 'thoracic';
  else if (/\btotal\b|\(\s*total\s*\)|کلی/.test(lower)) particulateFraction = 'total';

  if (/\bppm\b/.test(lower)) {
    return { unit: 'ppm', particulateFraction: null, raw };
  }
  if (
    /mg\s*\/\s*m[³3]|میلی\s*گرم\s*بر\s*متر\s*مکع?ب/.test(lower)
  ) {
    return { unit: 'mg/m3', particulateFraction, raw };
  }
  if (/f\s*\/\s*ml|fiber|الیاف/.test(lower)) {
    return { unit: 'f/ml', particulateFraction, raw };
  }
  if (/dba|db\s*\(\s*a\s*\)|\bdb\b|دسی\s*بل/.test(lower)) {
    return { unit: 'dBA', particulateFraction: null, raw };
  }
  return { unit: null, particulateFraction, raw };
}

export interface UnitConversionResult {
  ok: boolean;
  value: number | null;
  unit: string | null;
  converted: boolean;
  error?: string;
}

/**
 * Converts between ppm and mg/m³ at 25°C, 760 mmHg (24.45 L/mol) strictly when MW > 0.
 * - ppm -> mg/m³: value * MW / 24.45
 * - mg/m³ -> ppm: value * 24.45 / MW
 */
export function convertOelUnit(
  value: number,
  fromUnitRaw: string | null | undefined,
  toUnitRaw: string | null | undefined,
  mw: number | null | undefined
): UnitConversionResult {
  const from = normalizeOelUnit(fromUnitRaw).unit;
  const to = normalizeOelUnit(toUnitRaw).unit;

  if (!from || !to) {
    return {
      ok: false,
      value: null,
      unit: to,
      converted: false,
      error: 'تبدیل واحد ممکن نیست (واحد نامشخص است)',
    };
  }
  if (from === to) {
    return { ok: true, value, unit: to, converted: false };
  }
  const isPpmMgPair =
    (from === 'ppm' && to === 'mg/m3') || (from === 'mg/m3' && to === 'ppm');
  if (!isPpmMgPair) {
    return {
      ok: false,
      value: null,
      unit: to,
      converted: false,
      error: `تبدیل واحد ممکن نیست (${from} به ${to})`,
    };
  }
  const mwNum = mw === null || mw === undefined ? NaN : Number(mw);
  if (!Number.isFinite(mwNum) || mwNum <= 0) {
    return {
      ok: false,
      value: null,
      unit: to,
      converted: false,
      error: 'تبدیل واحد ممکن نیست (جرم مولکولی MW تأیید نشده است)',
    };
  }
  const convertedVal =
    from === 'ppm' ? (value * mwNum) / MOLAR_VOLUME_25C : (value * MOLAR_VOLUME_25C) / mwNum;
  return {
    ok: true,
    value: Number(convertedVal.toFixed(4)),
    unit: to,
    converted: true,
  };
}

export function computeNoiseLimitForShift(shiftHours: number): {
  oelExact: number;
  alExact: number;
  oelRounded: number;
  alRounded: number;
} {
  if (!Number.isFinite(shiftHours) || shiftHours <= 0) {
    throw new Error('مدت شیفت برای محاسبه حد صدا باید عدد مثبت باشد.');
  }
  const delta = 3 * Math.log2(shiftHours / 8);
  const oelExact = Number((85 - delta).toFixed(2));
  const alExact = Number((82 - delta).toFixed(2));
  return {
    oelExact,
    alExact,
    oelRounded: Math.round(oelExact),
    alRounded: Math.round(alExact),
  };
}

export interface ShiftAdjustmentResult {
  adjustedLimit: number | null;
  adjustedAl: number | null;
  displayRoundedLimit: number | null;
  displayRoundedAl: number | null;
  method: ShiftRuleMethod | 'not_applicable' | 'unknown_hours';
  ruleYear: number | null;
  applied: boolean;
  noteFa: string;
}

export function computeAdjustedLimit(params: {
  baseLimit: number;
  metric: MeasurementMetric;
  agentClass: 'chemical' | 'noise' | 'other';
  shiftHours: number | null | undefined;
  dailyHoursSource?: DailyHoursSource | null;
  sourceYear: MeasurementYear | null | undefined;
}): ShiftAdjustmentResult {
  const { baseLimit, metric, agentClass, shiftHours, dailyHoursSource, sourceYear } = params;

  // STEL and Ceiling are NEVER adjusted
  if (metric === 'STEL' || metric === 'ceiling') {
    return {
      adjustedLimit: baseLimit,
      adjustedAl: null,
      displayRoundedLimit: null,
      displayRoundedAl: null,
      method: 'not_applicable',
      ruleYear: sourceYear ?? null,
      applied: false,
      noteFa: 'STEL و حد سقف (Ceiling) هرگز تعدیل شیفت نمی‌شوند',
    };
  }

  // Year 1396 has no recorded shift adjustment
  if (sourceYear === 1396) {
    return {
      adjustedLimit: baseLimit,
      adjustedAl: agentClass === 'noise' ? 82 : null,
      displayRoundedLimit: agentClass === 'noise' ? Math.round(baseLimit) : null,
      displayRoundedAl: agentClass === 'noise' ? 82 : null,
      method: 'none',
      ruleYear: 1396,
      applied: false,
      noteFa: 'در گزارش ۱۳۹۶ تعدیل شیفت ثبت نشده',
    };
  }

  // Unknown daily work hours: never infer from weekly hours
  if (
    dailyHoursSource === 'weekly_only' ||
    dailyHoursSource === 'missing' ||
    shiftHours === null ||
    shiftHours === undefined ||
    !Number.isFinite(Number(shiftHours)) ||
    Number(shiftHours) <= 0
  ) {
    return {
      adjustedLimit: null,
      adjustedAl: null,
      displayRoundedLimit: null,
      displayRoundedAl: null,
      method: 'unknown_hours',
      ruleYear: sourceYear ?? null,
      applied: false,
      noteFa: 'ساعت کار نامشخص (بدون استنتاج خودکار از ساعت هفتگی)',
    };
  }

  const hours = Number(shiftHours);
  if (Math.abs(hours - 8) < 0.01) {
    return {
      adjustedLimit: baseLimit,
      adjustedAl: agentClass === 'noise' ? 82 : null,
      displayRoundedLimit: agentClass === 'noise' ? Math.round(baseLimit) : null,
      displayRoundedAl: agentClass === 'noise' ? 82 : null,
      method: 'none',
      ruleYear: sourceYear ?? null,
      applied: false,
      noteFa: 'شیفت استاندارد ۸ ساعته (بدون نیاز به تعدیل)',
    };
  }

  if (agentClass === 'noise' && sourceYear === 1403) {
    const noise = computeNoiseLimitForShift(hours);
    return {
      adjustedLimit: noise.oelExact,
      adjustedAl: noise.alExact,
      displayRoundedLimit: noise.oelRounded,
      displayRoundedAl: noise.alRounded,
      method: 'exchange_rate_3db',
      ruleYear: 1403,
      applied: true,
      noteFa: `قاعده نرخ مبادله ۳ دسی‌بل (گزارش ۱۴۰۳) برای شیفت ${hours} ساعته`,
    };
  }

  if (
    agentClass === 'chemical' &&
    (sourceYear === 1403 || sourceYear === 1401) &&
    Math.abs(hours - 12) < 0.01
  ) {
    const adjusted = Number(((baseLimit * 8) / 12).toFixed(4));
    return {
      adjustedLimit: adjusted,
      adjustedAl: null,
      displayRoundedLimit: null,
      displayRoundedAl: null,
      method: 'half_of_8h',
      ruleYear: sourceYear,
      applied: true,
      noteFa: `تعدیل شیفت ۱۲ ساعته شیمیایی (گزارش ${sourceYear}): OEL_ed6_TWA × 8/12`,
    };
  }

  return {
    adjustedLimit: baseLimit,
    adjustedAl: null,
    displayRoundedLimit: null,
    displayRoundedAl: null,
    method: 'none',
    ruleYear: sourceYear ?? null,
    applied: false,
    noteFa: `قاعده تعدیل خاصی برای سال ${sourceYear ?? 'نامشخص'} و شیفت ${hours} ساعته ثبت نشده است`,
  };
}

function toAsciiDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 1776))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 1632))
    .replace(/٫/g, '.');
}

export interface ParsedProfileLimit {
  numericValue: number | null;
  unit: string | null;
  normalizedUnit: NormalizedUnitInfo['unit'];
  issue: QuarantineIssue | null;
}

export function classifyProfileLimitRow(
  rawLimit: string | null | undefined,
  rawUnitOfMeasure: string | null | undefined,
  agentHasMultipleLimits: boolean
): ParsedProfileLimit {
  const raw = String(rawLimit ?? '').trim();
  if (!raw || raw === '-' || raw === '—') {
    return { numericValue: null, unit: null, normalizedUnit: null, issue: 'no_limit' };
  }

  const ascii = toAsciiDigits(raw).replace(/,/g, '.').trim();
  // Check for strictly numeric + optional unit
  const numMatch = ascii.match(/^\.?(\d+(?:\.\d+)?)\s*(.*)$/);
  const fullNumMatch = ascii.match(/^(\d+(?:\.\d+)?|\.\d+)\s*(.*)$/);
  if (!fullNumMatch && !numMatch) {
    return {
      numericValue: null,
      unit: rawUnitOfMeasure ? String(rawUnitOfMeasure).trim() || null : null,
      normalizedUnit: normalizeOelUnit(rawUnitOfMeasure).unit,
      issue: 'non_numeric',
    };
  }

  const m = fullNumMatch || numMatch!;
  const numStr = m[1].startsWith('.') ? `0${m[1]}` : m[1];
  const numericValue = Number(numStr);
  const inlineUnit = (m[2] || '').trim();
  const unitCandidate = inlineUnit || String(rawUnitOfMeasure ?? '').trim();
  const norm = normalizeOelUnit(unitCandidate);

  // If trailing text is long or Persian control recommendation rather than a unit
  if (inlineUnit && !norm.unit && inlineUnit.length > 15) {
    return {
      numericValue: null,
      unit: null,
      normalizedUnit: null,
      issue: 'non_numeric',
    };
  }

  if (!Number.isFinite(numericValue)) {
    return { numericValue: null, unit: unitCandidate || null, normalizedUnit: norm.unit, issue: 'non_numeric' };
  }

  if (norm.unit === 'ppm' && numericValue >= 100) {
    return {
      numericValue,
      unit: unitCandidate || 'ppm',
      normalizedUnit: 'ppm',
      issue: 'ppm_ge_100',
    };
  }

  if (agentHasMultipleLimits) {
    return {
      numericValue,
      unit: unitCandidate || null,
      normalizedUnit: norm.unit,
      issue: 'multi_limit',
    };
  }

  if (!unitCandidate || !norm.unit) {
    return {
      numericValue,
      unit: unitCandidate || null,
      normalizedUnit: null,
      issue: 'unitless',
    };
  }

  return {
    numericValue,
    unit: unitCandidate,
    normalizedUnit: norm.unit,
    issue: null,
  };
}

function numOrNull(val: unknown): number | null {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

// =========================================================================
// SETTINGS (oel_near_limit_threshold, default 0.5)
// =========================================================================

export async function getNearLimitThreshold(): Promise<number> {
  try {
    const rows = await executeSql<{ value_json: unknown }>(
      `SELECT value_json FROM system_settings WHERE key = $1 LIMIT 1;`,
      [OEL_NEAR_LIMIT_SETTING_KEY]
    );
    if (!rows.length) return DEFAULT_NEAR_LIMIT_THRESHOLD;
    const raw = rows[0].value_json;
    const val = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number((raw as { value?: unknown })?.value);
    if (Number.isFinite(val) && val > 0 && val < 1) return val;
    return DEFAULT_NEAR_LIMIT_THRESHOLD;
  } catch {
    return DEFAULT_NEAR_LIMIT_THRESHOLD;
  }
}

export async function setNearLimitThreshold(
  threshold: number,
  actor: AuditActor
): Promise<number> {
  if (!Number.isFinite(threshold) || threshold <= 0 || threshold >= 1) {
    throw new Error('آستانه نزدیک حد باید عددی بین ۰ و ۱ باشد (مثلاً ۰.۵).');
  }
  const before = await getNearLimitThreshold();
  await executeSql(
    `
    INSERT INTO system_settings (key, value_json, description, updated_at, updated_by)
    VALUES ($1, $2::jsonb, $3, CURRENT_TIMESTAMP, $4)
    ON CONFLICT (key) DO UPDATE SET
      value_json = EXCLUDED.value_json,
      updated_at = CURRENT_TIMESTAMP,
      updated_by = EXCLUDED.updated_by;
    `,
    [
      OEL_NEAR_LIMIT_SETTING_KEY,
      JSON.stringify(threshold),
      'آستانه نسبت مواجهه به حد مجاز برای برچسب «نزدیک حد» در ارزیابی OEL ویرایش ۶',
      actor.username || actor.roleKey || 'system',
    ]
  );
  await recordAuditEvent({
    entity: 'system_settings',
    entityId: OEL_NEAR_LIMIT_SETTING_KEY,
    action: 'update',
    fieldName: 'value_json',
    actor,
    beforeJson: { threshold: before },
    afterJson: { threshold },
    reason: 'تنظیم آستانه «نزدیک حد» ارزیابی OEL ویرایش ۶',
    origin: 'human',
  });
  return threshold;
}

// =========================================================================
// SEED & MIGRATION (IDEMPOTENT, NON-DESTRUCTIVE, FULLY LOGGED)
// =========================================================================

interface Ed5SeedEntry {
  agentId: string;
  nameFa: string;
  nameEn: string;
  twa8hValue?: number | null;
  twa8hUnit?: string | null;
  stelValue?: number | null;
  stelUnit?: string | null;
  ceilingValue?: number | null;
  ceilingUnit?: string | null;
  sourceNote: string;
}

interface Ed6DraftSeedEntry {
  agentId: string;
  nameFa: string;
  nameEn: string;
  cas?: string | null;
  twa8hValue?: number | null;
  twa8hUnit?: string | null;
  stelValue?: number | null;
  stelUnit?: string | null;
  ceilingValue?: number | null;
  ceilingUnit?: string | null;
  mw?: number | null;
  notations?: string | null;
  skin?: boolean;
  sourcePage?: string | null;
  sourceNote: string;
  sourceStatus?: string | null;
}

const OEL_SOURCE_NOTE_DEFAULT = 'پیش‌نویس از دفترچهٔ ویرایش ۶ — نیازمند تأیید کارشناس';
const OEL_SOURCE_NOTE_VERIFIED_ENTRIES = 'دفترچهٔ ویرایش ۶ (ورودی ۳۷، ۲۲۰، ۵۷۱) — نیازمند تأیید کارشناس';

const ED5_COMPARISON_SEED: ReadonlyArray<Ed5SeedEntry> = [
  {
    agentId: 'chem_benzene',
    nameFa: 'بنزن',
    nameEn: 'Benzene',
    twa8hValue: 0.5,
    twa8hUnit: 'ppm',
    stelValue: 2.5,
    stelUnit: 'ppm',
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
  },
  {
    agentId: 'chem_formaldehyde',
    nameFa: 'فرمالدهید',
    nameEn: 'Formaldehyde',
    stelValue: 0.5,
    stelUnit: 'ppm',
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
  },
  {
    agentId: 'chem_heptane',
    nameFa: 'هپتان (n-Heptane)',
    nameEn: 'n-Heptane',
    twa8hValue: 400,
    twa8hUnit: 'ppm',
    stelValue: 500,
    stelUnit: 'ppm',
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
  },
  {
    agentId: 'chem_propane',
    nameFa: 'پروپان',
    nameEn: 'Propane',
    twa8hValue: null,
    twa8hUnit: null,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
  },
  {
    agentId: 'chem_butane',
    nameFa: 'بوتان',
    nameEn: 'Butane',
    twa8hValue: null,
    twa8hUnit: null,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
  },
  {
    agentId: 'chem_lpg',
    nameFa: 'ال پی جی (LPG)',
    nameEn: 'LPG',
    twa8hValue: null,
    twa8hUnit: null,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
  },
  {
    agentId: 'chem_pentane',
    nameFa: 'پنتان (n-Pentane)',
    nameEn: 'n-Pentane',
    twa8hValue: null,
    twa8hUnit: null,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
  },
  {
    agentId: 'chem_nh3',
    nameFa: 'آمونیاک',
    nameEn: 'Ammonia',
    twa8hValue: 25,
    twa8hUnit: 'ppm',
    stelValue: 35,
    stelUnit: 'ppm',
    sourceNote: OEL_SOURCE_NOTE_VERIFIED_ENTRIES,
  },
  {
    agentId: 'chem_cyclohexylamine',
    nameFa: 'سیکلوهگزیل‌آمین',
    nameEn: 'Cyclohexylamine',
    twa8hValue: 10,
    twa8hUnit: 'ppm',
    sourceNote: OEL_SOURCE_NOTE_VERIFIED_ENTRIES,
  },
  {
    agentId: 'chem_morpholine',
    nameFa: 'مورفولین',
    nameEn: 'Morpholine',
    twa8hValue: 20,
    twa8hUnit: 'ppm',
    sourceNote: OEL_SOURCE_NOTE_VERIFIED_ENTRIES,
  },
  {
    agentId: 'chem_hcl',
    nameFa: 'اسید کلریدریک',
    nameEn: 'Hydrogen Chloride',
    ceilingValue: 2,
    ceilingUnit: 'ppm',
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
  },
];

// All seeded strictly as status='draft' — never expert_verified until occupational_hygienist approves!
const ED6_DRAFT_SEED: ReadonlyArray<Ed6DraftSeedEntry> = [
  {
    agentId: 'chem_benzene',
    nameFa: 'بنزن',
    nameEn: 'Benzene',
    cas: '71-43-2',
    twa8hValue: 0.2,
    twa8hUnit: 'ppm',
    mw: 78.11,
    notations: 'پوست، سرطان‌زا (A1)',
    skin: true,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_formaldehyde',
    nameFa: 'فرمالدهید',
    nameEn: 'Formaldehyde',
    cas: '50-00-0',
    stelValue: 0.3,
    stelUnit: 'ppm',
    mw: 30.03,
    notations: 'حساسیت‌زا، سرطان‌زا',
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_heptane',
    nameFa: 'هپتان (n-Heptane)',
    nameEn: 'n-Heptane',
    cas: '142-82-5',
    twa8hValue: 200,
    twa8hUnit: 'ppm',
    stelValue: 400,
    stelUnit: 'ppm',
    mw: 100.2,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_propane',
    nameFa: 'پروپان',
    nameEn: 'Propane',
    cas: '74-98-6',
    twa8hValue: 1000,
    twa8hUnit: 'ppm',
    stelValue: 4000,
    stelUnit: 'ppm',
    mw: 44.1,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_butane',
    nameFa: 'بوتان',
    nameEn: 'Butane',
    cas: '106-97-8',
    twa8hValue: 1000,
    twa8hUnit: 'ppm',
    mw: 58.12,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_lpg',
    nameFa: 'ال پی جی (LPG)',
    nameEn: 'Liquefied Petroleum Gas',
    cas: '68476-85-7',
    twa8hValue: 1000,
    twa8hUnit: 'ppm',
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_pentane',
    nameFa: 'پنتان (n-Pentane)',
    nameEn: 'n-Pentane',
    cas: '109-66-0',
    twa8hValue: 1000,
    twa8hUnit: 'ppm',
    mw: 72.15,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_nh3',
    nameFa: 'آمونیاک',
    nameEn: 'Ammonia',
    cas: '7664-41-7',
    twa8hValue: 25,
    twa8hUnit: 'ppm',
    stelValue: 35,
    stelUnit: 'ppm',
    mw: 17.03,
    sourceNote: OEL_SOURCE_NOTE_VERIFIED_ENTRIES,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_cyclohexylamine',
    nameFa: 'سیکلوهگزیل‌آمین',
    nameEn: 'Cyclohexylamine',
    cas: '108-91-8',
    twa8hValue: 10,
    twa8hUnit: 'ppm',
    mw: 99.17,
    sourceNote: OEL_SOURCE_NOTE_VERIFIED_ENTRIES,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_morpholine',
    nameFa: 'مورفولین',
    nameEn: 'Morpholine',
    cas: '110-91-8',
    twa8hValue: 20,
    twa8hUnit: 'ppm',
    mw: 87.12,
    skin: true,
    notations: 'پوست',
    sourceNote: OEL_SOURCE_NOTE_VERIFIED_ENTRIES,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_hcl',
    nameFa: 'اسید کلریدریک',
    nameEn: 'Hydrogen Chloride',
    cas: '7647-01-0',
    ceilingValue: 2,
    ceilingUnit: 'ppm',
    mw: 36.46,
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'chem_naoh',
    nameFa: 'سود سوزآور',
    nameEn: 'Sodium Hydroxide',
    cas: '1310-73-2',
    ceilingValue: 2,
    ceilingUnit: 'mg/m3',
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: 'pending_excel_import',
  },
  {
    agentId: 'phys_noise',
    nameFa: 'صدا',
    nameEn: 'Noise',
    twa8hValue: 85,
    twa8hUnit: 'dBA',
    sourcePage: 'جدول ۳',
    sourceNote: OEL_SOURCE_NOTE_DEFAULT,
    sourceStatus: null,
  },
];

const NONE_MAPPING_AGENT_IDS: ReadonlyArray<string> = [
  'chem_paint',
  'chem_oil_industrial',
  'chem_oil_grease',
  'chem_oil',
  'chem_grease',
  'chem_wd40',
  'chem_isocyanate',
  'chem_toner',
  'chem_exhaust',
  'chem_ro_cleaners',
];

const GROUP_MAPPING_PROPOSALS: ReadonlyArray<{ agentId: string; note: string }> = [
  { agentId: 'chem_weld', note: 'پیشنهاد نگاشت گروهی: فیوم و گازهای جوشکاری — نیازمند تأیید کارشناس' },
  { agentId: 'chem_solder_fume', note: 'پیشنهاد نگاشت گروهی: بخارات لحیم‌کاری — نیازمند تأیید کارشناس' },
];

const PARTICULATE_NOS_PROPOSALS: ReadonlyArray<{ agentId: string; note: string }> = [
  { agentId: 'chem_dust', note: 'پیشنهاد نگاشت ذرات غیرطبقه‌بندی‌شده (Particulate NOS) — نیازمند تأیید کارشناس' },
  { agentId: 'chem_dust_polymer', note: 'پیشنهاد نگاشت گروهی/ذرات پلیمری — نیازمند تأیید کارشناس' },
  { agentId: 'chem_dust_wood', note: 'پیشنهاد نگاشت گروهی/گردوغبار چوب — نیازمند تأیید کارشناس' },
];

export interface OelEd6MigrationReport {
  batchId: string;
  shiftRulesSeeded: number;
  ed5Seeded: number;
  ed6DraftSeeded: number;
  dailyHoursUpdated: Record<DailyHoursSource, number>;
  quarantineInserted: number;
  quarantineByIssue: Record<string, number>;
  mappingsInserted: number;
  nearLimitThresholdSet: boolean;
}

export async function applyOelEd6Migration(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<OelEd6MigrationReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || OEL_ED6_BATCH_ID;
  const actor: AuditActor = options?.actor || { roleKey: 'system', username: 'migration-oel-ed6' };

  const existingAgentsRows = await executeSql<{ id: string }>(`SELECT id FROM agent_catalog;`);
  const existingAgents = new Set(existingAgentsRows.map((r) => r.id));

  // 1. Seed 4 confirmed oel_shift_rule rows (§3-3)
  const shiftRules: Array<{
    sourceYear: MeasurementYear;
    agentClass: AgentClass;
    shiftHours: string;
    method: ShiftRuleMethod;
    multiplier: number | null;
    evidenceRef: string;
  }> = [
    {
      sourceYear: 1403,
      agentClass: 'chemical',
      shiftHours: '12',
      method: 'half_of_8h',
      multiplier: Number((8 / 12).toFixed(6)),
      evidenceRef: 'تصمیم کارشناس HRA (2026-12-28) — گزارش ۱۴۰۳ (ستون TLV-TWA اصلاح‌شده؛ فرمول اجرایی §3-3: OEL_ed6_TWA × 8/12)',
    },
    {
      sourceYear: 1401,
      agentClass: 'chemical',
      shiftHours: '12',
      method: 'half_of_8h',
      multiplier: Number((8 / 12).toFixed(6)),
      evidenceRef: 'تصمیم کارشناس HRA (2026-12-28) — گزارش ۱۴۰۱ (دو حد ۸ و ۱۲ ساعته؛ فرمول اجرایی §3-3: OEL_ed6_TWA × 8/12)',
    },
    {
      sourceYear: 1403,
      agentClass: 'noise',
      shiftHours: 'any',
      method: 'exchange_rate_3db',
      multiplier: null,
      evidenceRef: 'تصمیم کارشناس HRA (2026-12-28) — گزارش ۱۴۰۳ (قاعده نرخ مبادله ۳ دسی‌بل، جدول ۳ ویرایش ۶)',
    },
    {
      sourceYear: 1396,
      agentClass: 'any',
      shiftHours: 'any',
      method: 'none',
      multiplier: 1,
      evidenceRef: 'تصمیم کارشناس HRA (2026-12-28) — در گزارش ۱۳۹۶ تعدیل شیفت ثبت نشده',
    },
  ];

  let shiftRulesSeeded = 0;
  for (const r of shiftRules) {
    const res = await executeSql<{ id: number }>(
      `
      INSERT INTO oel_shift_rule (
        source_year, agent_class, shift_hours, method, multiplier,
        evidence_ref, expert_confirmed, confirmed_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, TRUE, CURRENT_TIMESTAMP)
      ON CONFLICT (source_year, agent_class, shift_hours) DO NOTHING
      RETURNING id;
      `,
      [r.sourceYear, r.agentClass, r.shiftHours, r.method, r.multiplier, r.evidenceRef]
    );
    if (res.length) {
      shiftRulesSeeded++;
      await recordAuditEvent({
        entity: 'oel_shift_rule',
        entityId: String(res[0].id),
        action: 'insert',
        actor,
        afterJson: r,
        reason: 'ایجاد قاعده تعدیل شیفت مصوب کارشناس HRA',
        origin: 'system',
        batchId,
      });
    }
  }

  // 2. Seed oel_official_ed5 (comparison-only, never used in evaluation)
  let ed5Seeded = 0;
  for (const entry of ED5_COMPARISON_SEED) {
    if (!existingAgents.has(entry.agentId)) continue;
    const res = await executeSql<{ id: number }>(
      `
      INSERT INTO oel_official_ed5 (
        agent_id, edition, edition_year, name_fa, name_en,
        twa_8h_value, twa_8h_unit, stel_value, stel_unit,
        ceiling_value, ceiling_unit, source_note, import_batch_id
      )
      VALUES ($1, 5, '1400', $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
      ON CONFLICT ((COALESCE(agent_id, '')), name_fa) DO NOTHING
      RETURNING id;
      `,
      [
        entry.agentId,
        entry.nameFa,
        entry.nameEn,
        entry.twa8hValue ?? null,
        entry.twa8hUnit ?? null,
        entry.stelValue ?? null,
        entry.stelUnit ?? null,
        entry.ceilingValue ?? null,
        entry.ceilingUnit ?? null,
        entry.sourceNote,
        batchId,
      ]
    );
    if (res.length) {
      ed5Seeded++;
      await recordAuditEvent({
        entity: 'oel_official_ed5',
        entityId: String(res[0].id),
        action: 'insert',
        actor,
        afterJson: { agentId: entry.agentId, nameFa: entry.nameFa, edition: 5 },
        reason: 'ثبت ردیف مقایسه‌ای ویرایش پنجم (۱۴۰۰)',
        origin: 'system',
        batchId,
      });
    }
  }

  // 3. Seed oel_official Edition 6 rows strictly as status='draft'
  let ed6DraftSeeded = 0;
  const draftIdByAgent = new Map<string, number>();
  for (const entry of ED6_DRAFT_SEED) {
    if (!existingAgents.has(entry.agentId)) continue;
    const existing = await executeSql<{ id: number }>(
      `SELECT id FROM oel_official WHERE agent_id = $1 AND edition = 6 AND status <> 'rejected' LIMIT 1;`,
      [entry.agentId]
    );
    if (existing.length) {
      draftIdByAgent.set(entry.agentId, existing[0].id);
      continue;
    }
    const substanceUnique = entry.nameFa;
    const fallbackSubstance = `${entry.nameFa} [ed6:${entry.agentId}]`;
    const clash = await executeSql<{ id: number }>(
      `SELECT id FROM oel_official WHERE substance_name = $1 LIMIT 1;`,
      [substanceUnique]
    );
    const chosenSubstance = clash.length ? fallbackSubstance : substanceUnique;
    const legacyUnit = entry.twa8hUnit || entry.stelUnit || entry.ceilingUnit || null;

    const res = await executeSql<{ id: number }>(
      `
      INSERT INTO oel_official (
        substance_name, original_name, cas_number, twa, stel, ceiling, unit,
        edition_year, source, notes,
        agent_id, edition, cas, name_fa, name_en,
        twa_8h_value, twa_8h_unit, stel_value, stel_unit,
        ceiling_value, ceiling_unit, notations, skin, mw,
        source_page, source_note, source_status, status, import_batch_id
      )
      VALUES (
        $1, $2, $3, $4, $5, $6, $7,
        '1405', 'وزارت بهداشت - ویرایش ششم (۱۴۰۵)', $8,
        $9, 6, $3, $10, $2,
        $4, $11, $5, $12,
        $6, $13, $14, $15, $16,
        $17, $8, $18, 'draft', $19
      )
      RETURNING id;
      `,
      [
        chosenSubstance,
        entry.nameEn,
        entry.cas ?? null,
        entry.twa8hValue ?? null,
        entry.stelValue ?? null,
        entry.ceilingValue ?? null,
        legacyUnit,
        entry.sourceNote,
        entry.agentId,
        entry.nameFa,
        entry.twa8hUnit ?? null,
        entry.stelUnit ?? null,
        entry.ceilingUnit ?? null,
        entry.notations ?? null,
        Boolean(entry.skin),
        entry.mw ?? null,
        entry.sourcePage ?? null,
        entry.sourceStatus ?? null,
        batchId,
      ]
    );
    if (res.length) {
      ed6DraftSeeded++;
      draftIdByAgent.set(entry.agentId, res[0].id);
      await recordAuditEvent({
        entity: 'oel_official',
        entityId: String(res[0].id),
        action: 'insert',
        actor,
        afterJson: {
          agentId: entry.agentId,
          edition: 6,
          status: 'draft',
          twa: entry.twa8hValue ?? null,
          stel: entry.stelValue ?? null,
          ceiling: entry.ceilingValue ?? null,
        },
        reason: 'ثبت پیش‌نویس ویرایش ششم (۱۴۰۵) جهت بررسی و تأیید کارشناس بهداشت حرفه‌ای',
        origin: 'system',
        batchId,
      });
    }
  }

  // 4. Backfill exposure_jobs.daily_hours_source (idempotent; only updates NULL rows)
  const jobsToUpdate = await executeSql<{
    id: string;
    daily_work_hours: string | null;
    has_weekly: boolean;
  }>(`
    SELECT
      j.id,
      j.daily_work_hours::text,
      EXISTS (
        SELECT 1
        FROM exposure_job_activities a
        WHERE a.job_id = j.id
          AND NULLIF(BTRIM(COALESCE(a.metadata->>'weeklyWorkHours', '')), '') IS NOT NULL
      ) AS has_weekly
    FROM exposure_jobs j
    WHERE j.daily_hours_source IS NULL;
  `);

  const dailyHoursUpdated: Record<DailyHoursSource, number> = {
    profile: 0,
    weekly_only: 0,
    missing: 0,
  };
  const jobBuckets: Record<DailyHoursSource, string[]> = {
    profile: [],
    weekly_only: [],
    missing: [],
  };
  for (const j of jobsToUpdate) {
    const d = j.daily_work_hours === null ? NaN : Number(j.daily_work_hours);
    const src: DailyHoursSource =
      Number.isFinite(d) && d > 0 ? 'profile' : j.has_weekly ? 'weekly_only' : 'missing';
    dailyHoursUpdated[src]++;
    jobBuckets[src].push(j.id);
  }

  for (const src of ['profile', 'weekly_only', 'missing'] as DailyHoursSource[]) {
    const ids = jobBuckets[src];
    if (!ids.length) continue;
    await executeSql(
      `UPDATE exposure_jobs SET daily_hours_source = $1 WHERE id = ANY($2::text[]) AND daily_hours_source IS NULL;`,
      [src, ids]
    );
    await recordAuditEvent({
      entity: 'exposure_jobs',
      entityId: `batch:${src}`,
      action: 'backfill_daily_hours_source',
      fieldName: 'daily_hours_source',
      actor,
      beforeJson: { daily_hours_source: null, count: ids.length },
      afterJson: { daily_hours_source: src, count: ids.length, sampleIds: ids.slice(0, 20) },
      reason: 'بک‌فیل منبع ساعت کار روزانه از شناسنامه (بدون استنتاج از ساعت هفتگی)',
      origin: 'system',
      batchId,
    });
  }

  // 5. Backfill profile_limit_quarantine (non-destructive; never edits source rows)
  const expRows = await executeSql<{
    id: string;
    agent_id: string | null;
    oel_limit: string | null;
    unit_of_measure: string | null;
  }>(`
    SELECT id, agent_id, oel_limit, unit_of_measure
    FROM exposure_activity_exposures;
  `);

  // Count distinct raw non-empty limits per agent
  const distinctByAgent = new Map<string, Set<string>>();
  for (const row of expRows) {
    if (!row.agent_id) continue;
    const raw = String(row.oel_limit ?? '').trim();
    if (!raw || raw === '-' || raw === '—') continue;
    let set = distinctByAgent.get(row.agent_id);
    if (!set) {
      set = new Set();
      distinctByAgent.set(row.agent_id, set);
    }
    set.add(raw);
  }

  const quarantineByIssue: Record<string, number> = {};
  let quarantineInserted = 0;
  for (const row of expRows) {
    const agentDistinctCount = row.agent_id ? distinctByAgent.get(row.agent_id)?.size ?? 0 : 0;
    const parsed = classifyProfileLimitRow(
      row.oel_limit,
      row.unit_of_measure,
      agentDistinctCount > 1
    );
    if (!parsed.issue) continue;
    const ins = await executeSql<{ id: number }>(
      `
      INSERT INTO profile_limit_quarantine (
        exposure_row_id, agent_id, value, unit, issue, review_status, batch_id
      )
      VALUES ($1, $2, $3, $4, $5, 'needs_review', $6)
      ON CONFLICT (exposure_row_id) DO NOTHING
      RETURNING id;
      `,
      [
        row.id,
        row.agent_id ?? null,
        row.oel_limit ? String(row.oel_limit).trim() : null,
        parsed.unit,
        parsed.issue,
        batchId,
      ]
    );
    if (ins.length) {
      quarantineInserted++;
      quarantineByIssue[parsed.issue] = (quarantineByIssue[parsed.issue] || 0) + 1;
    }
  }
  if (quarantineInserted > 0) {
    await recordAuditEvent({
      entity: 'profile_limit_quarantine',
      entityId: `batch:${batchId}`,
      action: 'backfill',
      actor,
      afterJson: { inserted: quarantineInserted, byIssue: quarantineByIssue },
      reason: 'قرنطینه مقادیر حد ثبت‌شده در شناسنامه‌های شغلی (بدون تغییر ردیف مبدأ)',
      origin: 'system',
      batchId,
    });
  }

  // 6. Backfill agent_oel_mapping proposals (§3-6)
  let mappingsInserted = 0;
  const insertMapping = async (
    agentId: string,
    mappingType: AgentOelMappingType,
    oelOfficialId: number | null,
    note: string
  ) => {
    if (!existingAgents.has(agentId)) return;
    const res = await executeSql<{ id: number }>(
      `
      INSERT INTO agent_oel_mapping (
        agent_id, oel_official_id, mapping_type, note, confirmed_by_expert, batch_id
      )
      VALUES ($1, $2, $3, $4, FALSE, $5)
      ON CONFLICT (agent_id) DO NOTHING
      RETURNING id;
      `,
      [agentId, oelOfficialId, mappingType, note, batchId]
    );
    if (res.length) {
      mappingsInserted++;
      await recordAuditEvent({
        entity: 'agent_oel_mapping',
        entityId: String(res[0].id),
        action: 'insert',
        actor,
        afterJson: { agentId, mappingType, oelOfficialId, confirmedByExpert: false },
        reason: note,
        origin: 'system',
        batchId,
      });
    }
  };

  for (const agentId of NONE_MAPPING_AGENT_IDS) {
    await insertMapping(
      agentId,
      'none',
      null,
      'ماده‌ی منفرد قابل ارزیابی با OEL نیست (بر اساس §3-6، نیازمند تأیید نهایی کارشناس)'
    );
  }
  for (const item of GROUP_MAPPING_PROPOSALS) {
    await insertMapping(item.agentId, 'group', null, item.note);
  }
  for (const item of PARTICULATE_NOS_PROPOSALS) {
    await insertMapping(item.agentId, 'particulate_nos', null, item.note);
  }
  for (const [agentId, oelId] of draftIdByAgent.entries()) {
    await insertMapping(
      agentId,
      'exact',
      oelId,
      'نگاشت پیشنهادی دقیق به پیش‌نویس ویرایش ششم (۱۴۰۵) — نیازمند تأیید کارشناس'
    );
  }

  // 7. Ensure configurable near-limit threshold setting (default 0.5)
  const existingSetting = await executeSql<{ key: string }>(
    `SELECT key FROM system_settings WHERE key = $1 LIMIT 1;`,
    [OEL_NEAR_LIMIT_SETTING_KEY]
  );
  let nearLimitThresholdSet = false;
  if (!existingSetting.length) {
    await executeSql(
      `
      INSERT INTO system_settings (key, value_json, description, updated_at, updated_by)
      VALUES ($1, $2::jsonb, $3, CURRENT_TIMESTAMP, $4)
      ON CONFLICT (key) DO NOTHING;
      `,
      [
        OEL_NEAR_LIMIT_SETTING_KEY,
        JSON.stringify(DEFAULT_NEAR_LIMIT_THRESHOLD),
        'آستانه نسبت مواجهه به حد مجاز برای برچسب «نزدیک حد» در ارزیابی OEL ویرایش ۶ (پیش‌فرض ۰.۵)',
        actor.username || actor.roleKey || 'system',
      ]
    );
    nearLimitThresholdSet = true;
    await recordAuditEvent({
      entity: 'system_settings',
      entityId: OEL_NEAR_LIMIT_SETTING_KEY,
      action: 'insert',
      actor,
      afterJson: { threshold: DEFAULT_NEAR_LIMIT_THRESHOLD },
      reason: 'ایجاد تنظیم پیش‌فرض آستانه «نزدیک حد» OEL ویرایش ۶',
      origin: 'system',
      batchId,
    });
  }

  return {
    batchId,
    shiftRulesSeeded,
    ed5Seeded,
    ed6DraftSeeded,
    dailyHoursUpdated,
    quarantineInserted,
    quarantineByIssue,
    mappingsInserted,
    nearLimitThresholdSet,
  };
}

export async function rollbackOelEd6Migration(
  batchId: string,
  actor: AuditActor = { roleKey: 'system', username: 'rollback-oel-ed6' }
): Promise<{
  batchId: string;
  deletedQuarantine: number;
  deletedMappings: number;
  deletedEd6Drafts: number;
  deletedEd5: number;
  deletedMeasurements: number;
  deletedShiftRules: number;
  resetJobsDailyHoursSource: number;
}> {
  await initLocalPostgresDatabase();

  const delQuarantine = await executeSql<{ id: number }>(
    `DELETE FROM profile_limit_quarantine WHERE batch_id = $1 RETURNING id;`,
    [batchId]
  );
  const delMappings = await executeSql<{ id: number }>(
    `DELETE FROM agent_oel_mapping WHERE batch_id = $1 RETURNING id;`,
    [batchId]
  );
  const delMeasurements = await executeSql<{ id: number }>(
    `DELETE FROM exposure_measurement WHERE import_batch_id = $1 RETURNING id;`,
    [batchId]
  );
  // Only delete non-verified rows created by this batch so expert-verified data is never lost
  const delEd6 = await executeSql<{ id: number }>(
    `DELETE FROM oel_official WHERE import_batch_id = $1 AND status <> 'expert_verified' RETURNING id;`,
    [batchId]
  );
  const delEd5 = await executeSql<{ id: number }>(
    `DELETE FROM oel_official_ed5 WHERE import_batch_id = $1 RETURNING id;`,
    [batchId]
  );

  // Delete shift rules created in this batch (recorded in audit_log)
  const shiftRuleAuditRows = await executeSql<{ entity_id: string }>(
    `SELECT entity_id FROM audit_log WHERE batch_id = $1 AND entity = 'oel_shift_rule' AND action = 'insert';`,
    [batchId]
  );
  const shiftRuleIds = shiftRuleAuditRows
    .map((r) => Number(r.entity_id))
    .filter((n) => Number.isInteger(n) && n > 0);
  let deletedShiftRules = 0;
  if (shiftRuleIds.length) {
    const delShift = await executeSql<{ id: number }>(
      `DELETE FROM oel_shift_rule WHERE id = ANY($1::int[]) RETURNING id;`,
      [shiftRuleIds]
    );
    deletedShiftRules = delShift.length;
  }

  // Revert exposure_jobs.daily_hours_source if this batch performed the backfill
  const jobBackfillAudit = await executeSql<{ id: number }>(
    `SELECT id FROM audit_log WHERE batch_id = $1 AND entity = 'exposure_jobs' AND action = 'backfill_daily_hours_source' LIMIT 1;`,
    [batchId]
  );
  let resetJobsDailyHoursSource = 0;
  if (jobBackfillAudit.length) {
    const resetRows = await executeSql<{ id: string }>(
      `UPDATE exposure_jobs SET daily_hours_source = NULL WHERE daily_hours_source IS NOT NULL RETURNING id;`
    );
    resetJobsDailyHoursSource = resetRows.length;
  }

  // Delete system_settings key only if inserted by this batch
  const settingAudit = await executeSql<{ id: number }>(
    `SELECT id FROM audit_log WHERE batch_id = $1 AND entity = 'system_settings' AND entity_id = $2 AND action = 'insert' LIMIT 1;`,
    [batchId, OEL_NEAR_LIMIT_SETTING_KEY]
  );
  if (settingAudit.length) {
    await executeSql(`DELETE FROM system_settings WHERE key = $1;`, [OEL_NEAR_LIMIT_SETTING_KEY]);
  }

  const summary = {
    batchId,
    deletedQuarantine: delQuarantine.length,
    deletedMappings: delMappings.length,
    deletedEd6Drafts: delEd6.length,
    deletedEd5: delEd5.length,
    deletedMeasurements: delMeasurements.length,
    deletedShiftRules,
    resetJobsDailyHoursSource,
  };

  await recordAuditEvent({
    entity: 'oel_ed6_migration',
    entityId: batchId,
    action: 'rollback',
    actor,
    afterJson: summary,
    reason: `بازگردانی (rollback) کامل batch ${batchId}`,
    origin: 'system',
    batchId: `rollback-${batchId}`,
  });

  return summary;
}

// =========================================================================
// MEASUREMENT RESOLUTION (1403 -> 1401 -> 1396) & EVALUATION
// =========================================================================

export interface ResolvedMeasurementResult {
  found: boolean;
  labelFa: string;
  measurement: {
    id: number;
    agentId: string;
    complexId: string;
    unitId: string | null;
    jobGroup: string;
    measurementYear: MeasurementYear;
    metric: MeasurementMetric;
    value: number | null;
    censoredFlag: boolean;
    censoredBelow: number | null;
    valueUnit: string | null;
    shiftHours: number | null;
    limitUsedInReport: number | null;
    limitUnitInReport: string | null;
    evaluationInReport: string | null;
    sourceFile: string;
    sourceRef: string;
  } | null;
  fallbackLevel: 0 | 1 | 2 | null;
  matchLevel: 'unit' | 'job_group' | 'complex' | null;
}

const YEAR_PRIORITY: ReadonlyArray<{ year: MeasurementYear; fallbackLevel: 0 | 1 | 2 }> = [
  { year: 1403, fallbackLevel: 0 },
  { year: 1401, fallbackLevel: 1 },
  { year: 1396, fallbackLevel: 2 },
];

export async function resolveMeasurement(params: {
  agentId: string;
  complexId: string;
  unitId?: string | null;
  jobGroup?: string | null;
}): Promise<ResolvedMeasurementResult> {
  await initLocalPostgresDatabase();
  const { agentId, complexId, unitId, jobGroup } = params;
  const cleanUnit = unitId ? String(unitId).trim() : null;
  const cleanGroup = jobGroup ? String(jobGroup).trim() : null;

  for (const { year, fallbackLevel } of YEAR_PRIORITY) {
    // 1. Unit / job_group specific match within this year
    if (cleanUnit || cleanGroup) {
      const unitRows = await executeSql<Record<string, unknown>>(
        `
        SELECT *
        FROM exposure_measurement
        WHERE agent_id = $1
          AND complex_id = $2
          AND measurement_year = $3
          AND (
            ($4::text IS NOT NULL AND unit_id = $4::text)
            OR ($5::text IS NOT NULL AND BTRIM(job_group) <> '' AND LOWER(BTRIM(job_group)) = LOWER($5::text))
          )
        ORDER BY
          CASE WHEN $4::text IS NOT NULL AND unit_id = $4::text THEN 0 ELSE 1 END,
          id DESC
        LIMIT 1;
        `,
        [agentId, complexId, year, cleanUnit, cleanGroup]
      );
      if (unitRows.length) {
        const r = unitRows[0];
        const isUnitMatch = Boolean(cleanUnit && r.unit_id === cleanUnit);
        return {
          found: true,
          labelFa: isUnitMatch ? `اندازه‌گیری سال ${year} (سطح واحد)` : `اندازه‌گیری سال ${year} (سطح گروه شغلی)`,
          fallbackLevel,
          matchLevel: isUnitMatch ? 'unit' : 'job_group',
          measurement: mapMeasurementRow(r),
        };
      }
    }

    // 2. Complex-level match within this year
    const complexRows = await executeSql<Record<string, unknown>>(
      `
      SELECT *
      FROM exposure_measurement
      WHERE agent_id = $1
        AND complex_id = $2
        AND measurement_year = $3
        AND unit_id IS NULL
      ORDER BY
        CASE WHEN BTRIM(COALESCE(job_group, '')) = '' THEN 0 ELSE 1 END,
        id DESC
      LIMIT 1;
      `,
      [agentId, complexId, year]
    );
    if (complexRows.length) {
      return {
        found: true,
        labelFa: `اندازه‌گیری سال ${year} (سطح مجتمع)`,
        fallbackLevel,
        matchLevel: 'complex',
        measurement: mapMeasurementRow(complexRows[0]),
      };
    }
  }

  return {
    found: false,
    labelFa: 'بدون اندازه‌گیری رسمی',
    fallbackLevel: null,
    matchLevel: null,
    measurement: null,
  };
}

function mapMeasurementRow(r: Record<string, unknown>) {
  return {
    id: Number(r.id),
    agentId: String(r.agent_id),
    complexId: String(r.complex_id),
    unitId: r.unit_id ? String(r.unit_id) : null,
    jobGroup: String(r.job_group || ''),
    measurementYear: Number(r.measurement_year) as MeasurementYear,
    metric: String(r.metric) as MeasurementMetric,
    value: numOrNull(r.value),
    censoredFlag: Boolean(r.censored_flag),
    censoredBelow: numOrNull(r.censored_below),
    valueUnit: r.value_unit ? String(r.value_unit) : null,
    shiftHours: numOrNull(r.shift_hours),
    limitUsedInReport: numOrNull(r.limit_used_in_report),
    limitUnitInReport: r.limit_unit_in_report ? String(r.limit_unit_in_report) : null,
    evaluationInReport: r.evaluation_in_report ? String(r.evaluation_in_report) : null,
    sourceFile: String(r.source_file || ''),
    sourceRef: String(r.source_ref || ''),
  };
}

export interface ExposureEvaluationResult {
  oel_edition: 6;
  status:
    | 'زیر حد'
    | 'نزدیک حد'
    | 'بالاتر از حد'
    | 'داده ناکافی'
    | 'حد رسمی تأییدنشده'
    | 'بدون اندازه‌گیری رسمی'
    | 'شاخص ناهمخوان با نوع حد'
    | 'تبدیل واحد ممکن نیست'
    | 'کمتر از حد تشخیص (censored)'
    | 'ماده‌ی منفرد قابل ارزیابی با OEL نیست';
  statusDetailFa: string;
  ratio: number | null;
  nearLimitThreshold: number;
  exposure_year: MeasurementYear | null;
  fallback_level: 0 | 1 | 2 | null;
  match_level: 'unit' | 'job_group' | 'complex' | null;
  shift_hours: number | null;
  adjusted_limit: number | null;
  display_rounded_limit: number | null;
  base_limit: number | null;
  limit_unit: string | null;
  shift_rule_year: number | null;
  shift_rule_method: ShiftRuleMethod | 'not_applicable' | 'unknown_hours' | null;
  shift_rule_note: string | null;
  source_file: string | null;
  censored_flag: boolean;
  censored_below: number | null;
  suggested_er: number | null;
  officialOelId: number | null;
  officialOelStatus: OelStatus | 'missing';
}

function suggestErFromRatio(ratio: number | null, threshold: number): number | null {
  if (ratio === null || !Number.isFinite(ratio)) return null;
  if (ratio <= 0.1) return 1;
  if (ratio <= threshold) return 2;
  if (ratio <= 1.0) return 3;
  if (ratio <= 2.0) return 4;
  return 5;
}

export async function evaluateExposure(params: {
  agentId: string;
  complexId: string;
  unitId?: string | null;
  jobGroup?: string | null;
  jobId?: string | null;
  overrideMeasurement?: NonNullable<ResolvedMeasurementResult['measurement']>;
}): Promise<ExposureEvaluationResult> {
  await initLocalPostgresDatabase();
  const nearLimitThreshold = await getNearLimitThreshold();

  // Check mapping type first (e.g. 'none')
  const mappingRows = await executeSql<{ mapping_type: string; note: string | null }>(
    `SELECT mapping_type, note FROM agent_oel_mapping WHERE agent_id = $1 LIMIT 1;`,
    [params.agentId]
  );
  if (mappingRows.length && mappingRows[0].mapping_type === 'none') {
    return {
      oel_edition: 6,
      status: 'ماده‌ی منفرد قابل ارزیابی با OEL نیست',
      statusDetailFa: mappingRows[0].note || 'ماده‌ی منفرد قابل ارزیابی با OEL نیست',
      ratio: null,
      nearLimitThreshold,
      exposure_year: null,
      fallback_level: null,
      match_level: null,
      shift_hours: null,
      adjusted_limit: null,
      display_rounded_limit: null,
      base_limit: null,
      limit_unit: null,
      shift_rule_year: null,
      shift_rule_method: null,
      shift_rule_note: null,
      source_file: null,
      censored_flag: false,
      censored_below: null,
      suggested_er: null,
      officialOelId: null,
      officialOelStatus: 'missing',
    };
  }

  // Strictly Edition 6 AND expert_verified ONLY!
  const officialRows = await executeSql<Record<string, unknown>>(
    `
    SELECT *
    FROM oel_official
    WHERE agent_id = $1 AND edition = 6 AND status <> 'rejected'
    ORDER BY CASE WHEN status = 'expert_verified' THEN 0 ELSE 1 END, id DESC
    LIMIT 1;
    `,
    [params.agentId]
  );
  const official = officialRows[0] || null;
  const officialStatus: OelStatus | 'missing' = official
    ? (String(official.status) as OelStatus)
    : 'missing';

  const resolved: ResolvedMeasurementResult = params.overrideMeasurement
    ? {
        found: true,
        labelFa: `اندازه‌گیری سال ${params.overrideMeasurement.measurementYear}`,
        measurement: params.overrideMeasurement,
        fallbackLevel:
          params.overrideMeasurement.measurementYear === 1403
            ? 0
            : params.overrideMeasurement.measurementYear === 1401
              ? 1
              : 2,
        matchLevel: params.overrideMeasurement.unitId ? 'unit' : 'complex',
      }
    : await resolveMeasurement({
        agentId: params.agentId,
        complexId: params.complexId,
        unitId: params.unitId,
        jobGroup: params.jobGroup,
      });

  const m = resolved.measurement;

  // Draft / missing official OEL -> NEVER evaluate using draft or profile limits!
  if (!official || officialStatus !== 'expert_verified') {
    return {
      oel_edition: 6,
      status: 'حد رسمی تأییدنشده',
      statusDetailFa:
        officialStatus === 'draft'
          ? 'ردیف ویرایش ششم در وضعیت پیش‌نویس (draft) است و تا تأیید کارشناس بهداشت حرفه‌ای در ارزیابی استفاده نمی‌شود.'
          : 'حد رسمی تأییدشده ویرایش ششم برای این عامل ثبت نشده است.',
      ratio: null,
      nearLimitThreshold,
      exposure_year: m?.measurementYear ?? null,
      fallback_level: resolved.fallbackLevel,
      match_level: resolved.matchLevel,
      shift_hours: m?.shiftHours ?? null,
      adjusted_limit: null,
      display_rounded_limit: null,
      base_limit: null,
      limit_unit: null,
      shift_rule_year: m?.measurementYear ?? null,
      shift_rule_method: null,
      shift_rule_note: null,
      source_file: m?.sourceFile ?? null,
      censored_flag: m?.censoredFlag ?? false,
      censored_below: m?.censoredBelow ?? null,
      suggested_er: null,
      officialOelId: official ? Number(official.id) : null,
      officialOelStatus: officialStatus,
    };
  }

  if (!m) {
    return {
      oel_edition: 6,
      status: 'بدون اندازه‌گیری رسمی',
      statusDetailFa: 'در گزارش‌های ۱۴۰۳، ۱۴۰۱ و ۱۳۹۶ اندازه‌گیری رسمی برای این عامل یافت نشد.',
      ratio: null,
      nearLimitThreshold,
      exposure_year: null,
      fallback_level: null,
      match_level: null,
      shift_hours: null,
      adjusted_limit: null,
      display_rounded_limit: null,
      base_limit: numOrNull(official.twa_8h_value ?? official.stel_value ?? official.ceiling_value),
      limit_unit: (official.twa_8h_unit || official.stel_unit || official.ceiling_unit || null) as string | null,
      shift_rule_year: null,
      shift_rule_method: null,
      shift_rule_note: null,
      source_file: null,
      censored_flag: false,
      censored_below: null,
      suggested_er: null,
      officialOelId: Number(official.id),
      officialOelStatus: 'expert_verified',
    };
  }

  // Censored value: NEVER convert to numeric!
  if (m.censoredFlag) {
    return {
      oel_edition: 6,
      status: 'کمتر از حد تشخیص (censored)',
      statusDetailFa:
        m.censoredBelow !== null
          ? `تشخیص داده نشد / کمتر از ${m.censoredBelow} ${m.valueUnit || ''} (به عدد تبدیل نمی‌شود)`
          : 'تشخیص داده نشد / کمتر از حد تشخیص (به عدد تبدیل نمی‌شود)',
      ratio: null,
      nearLimitThreshold,
      exposure_year: m.measurementYear,
      fallback_level: resolved.fallbackLevel,
      match_level: resolved.matchLevel,
      shift_hours: m.shiftHours,
      adjusted_limit: null,
      display_rounded_limit: null,
      base_limit: null,
      limit_unit: null,
      shift_rule_year: m.measurementYear,
      shift_rule_method: null,
      shift_rule_note: null,
      source_file: m.sourceFile,
      censored_flag: true,
      censored_below: m.censoredBelow,
      suggested_er: null,
      officialOelId: Number(official.id),
      officialOelStatus: 'expert_verified',
    };
  }

  const twaVal = numOrNull(official.twa_8h_value);
  const stelVal = numOrNull(official.stel_value);
  const ceilingVal = numOrNull(official.ceiling_value);
  const isCeilingOnly = ceilingVal !== null && twaVal === null && stelVal === null;

  // Pick matching metric limit
  let baseLimit: number | null = null;
  let limitUnit: string | null = null;
  if (m.metric === 'ceiling') {
    baseLimit = ceilingVal;
    limitUnit = official.ceiling_unit ? String(official.ceiling_unit) : null;
  } else if (m.metric === 'STEL') {
    baseLimit = stelVal;
    limitUnit = official.stel_unit ? String(official.stel_unit) : null;
  } else if (m.metric === 'TWA' || m.metric === 'Leq') {
    if (isCeilingOnly) {
      return {
        oel_edition: 6,
        status: 'شاخص ناهمخوان با نوع حد',
        statusDetailFa:
          'این عامل فقط دارای حد سقف (Ceiling) است؛ اندازه‌گیری TWA بلندمدت با حد سقف مقایسه نمی‌شود.',
        ratio: null,
        nearLimitThreshold,
        exposure_year: m.measurementYear,
        fallback_level: resolved.fallbackLevel,
        match_level: resolved.matchLevel,
        shift_hours: m.shiftHours,
        adjusted_limit: null,
        display_rounded_limit: null,
        base_limit: ceilingVal,
        limit_unit: official.ceiling_unit ? String(official.ceiling_unit) : null,
        shift_rule_year: m.measurementYear,
        shift_rule_method: 'not_applicable',
        shift_rule_note: 'مقایسه TWA با حد فقط‌سقف مجاز نیست',
        source_file: m.sourceFile,
        censored_flag: false,
        censored_below: null,
        suggested_er: null,
        officialOelId: Number(official.id),
        officialOelStatus: 'expert_verified',
      };
    }
    baseLimit = twaVal;
    limitUnit = official.twa_8h_unit ? String(official.twa_8h_unit) : null;
  }

  if (baseLimit === null || m.value === null) {
    return {
      oel_edition: 6,
      status: 'داده ناکافی',
      statusDetailFa:
        baseLimit === null
          ? `حد متناظر برای شاخص ${m.metric} در ردیف ویرایش ۶ تعریف نشده است.`
          : 'مقدار عددی اندازه‌گیری موجود نیست.',
      ratio: null,
      nearLimitThreshold,
      exposure_year: m.measurementYear,
      fallback_level: resolved.fallbackLevel,
      match_level: resolved.matchLevel,
      shift_hours: m.shiftHours,
      adjusted_limit: null,
      display_rounded_limit: null,
      base_limit: baseLimit,
      limit_unit: limitUnit,
      shift_rule_year: m.measurementYear,
      shift_rule_method: null,
      shift_rule_note: null,
      source_file: m.sourceFile,
      censored_flag: false,
      censored_below: null,
      suggested_er: null,
      officialOelId: Number(official.id),
      officialOelStatus: 'expert_verified',
    };
  }

  // Unit conversion check (only ppm <-> mg/m³ with MW)
  const mw = numOrNull(official.mw);
  const conv = convertOelUnit(m.value, m.valueUnit || limitUnit, limitUnit || m.valueUnit, mw);
  if (!conv.ok || conv.value === null) {
    return {
      oel_edition: 6,
      status: 'تبدیل واحد ممکن نیست',
      statusDetailFa: conv.error || 'تبدیل واحد ممکن نیست',
      ratio: null,
      nearLimitThreshold,
      exposure_year: m.measurementYear,
      fallback_level: resolved.fallbackLevel,
      match_level: resolved.matchLevel,
      shift_hours: m.shiftHours,
      adjusted_limit: null,
      display_rounded_limit: null,
      base_limit: baseLimit,
      limit_unit: limitUnit,
      shift_rule_year: m.measurementYear,
      shift_rule_method: null,
      shift_rule_note: null,
      source_file: m.sourceFile,
      censored_flag: false,
      censored_below: null,
      suggested_er: null,
      officialOelId: Number(official.id),
      officialOelStatus: 'expert_verified',
    };
  }

  // Determine shift hours & source (never infer from weekly hours!)
  let shiftHours: number | null = m.shiftHours;
  let dailyHoursSource: DailyHoursSource | null = m.shiftHours !== null ? 'profile' : null;
  if (shiftHours === null && params.jobId) {
    const jobRows = await executeSql<{
      daily_work_hours: string | null;
      daily_hours_source: string | null;
    }>(`SELECT daily_work_hours::text, daily_hours_source FROM exposure_jobs WHERE id = $1 LIMIT 1;`, [
      params.jobId,
    ]);
    if (jobRows.length) {
      dailyHoursSource = (jobRows[0].daily_hours_source as DailyHoursSource) || 'missing';
      if (dailyHoursSource === 'profile') {
        shiftHours = numOrNull(jobRows[0].daily_work_hours);
      }
    }
  }

  // If shift_hours is null & year is not 1396, default to unknown for non-STEL/non-ceiling unless measurement is standard
  const isNoise = params.agentId === 'phys_noise' || normalizeOelUnit(limitUnit).unit === 'dBA';
  const agentClass: 'chemical' | 'noise' | 'other' = isNoise ? 'noise' : 'chemical';

  const adj = computeAdjustedLimit({
    baseLimit,
    metric: m.metric,
    agentClass,
    shiftHours,
    dailyHoursSource,
    sourceYear: m.measurementYear,
  });

  if (adj.adjustedLimit === null || adj.adjustedLimit <= 0) {
    return {
      oel_edition: 6,
      status: 'داده ناکافی',
      statusDetailFa: adj.noteFa,
      ratio: null,
      nearLimitThreshold,
      exposure_year: m.measurementYear,
      fallback_level: resolved.fallbackLevel,
      match_level: resolved.matchLevel,
      shift_hours: shiftHours,
      adjusted_limit: null,
      display_rounded_limit: null,
      base_limit: baseLimit,
      limit_unit: limitUnit,
      shift_rule_year: adj.ruleYear,
      shift_rule_method: adj.method,
      shift_rule_note: adj.noteFa,
      source_file: m.sourceFile,
      censored_flag: false,
      censored_below: null,
      suggested_er: null,
      officialOelId: Number(official.id),
      officialOelStatus: 'expert_verified',
    };
  }

  const ratio = Number((conv.value / adj.adjustedLimit).toFixed(4));
  const evalStatus: 'زیر حد' | 'نزدیک حد' | 'بالاتر از حد' =
    ratio <= nearLimitThreshold
      ? 'زیر حد'
      : ratio <= 1
        ? 'نزدیک حد'
        : 'بالاتر از حد';

  return {
    oel_edition: 6,
    status: evalStatus,
    statusDetailFa: `${evalStatus} (نسبت ${ratio}، آستانه نزدیک حد ${nearLimitThreshold})`,
    ratio,
    nearLimitThreshold,
    exposure_year: m.measurementYear,
    fallback_level: resolved.fallbackLevel,
    match_level: resolved.matchLevel,
    shift_hours: shiftHours,
    adjusted_limit: adj.adjustedLimit,
    display_rounded_limit: adj.displayRoundedLimit,
    base_limit: baseLimit,
    limit_unit: limitUnit,
    shift_rule_year: adj.ruleYear,
    shift_rule_method: adj.method,
    shift_rule_note: adj.noteFa,
    source_file: m.sourceFile,
    censored_flag: false,
    censored_below: null,
    suggested_er: suggestErFromRatio(ratio, nearLimitThreshold),
    officialOelId: Number(official.id),
    officialOelStatus: 'expert_verified',
  };
}

// =========================================================================
// CRUD, VERIFICATION, QUEUES, COMPARISON & CONFLICTS
// =========================================================================

export interface OfficialOelDto {
  id: number;
  agentId: string | null;
  edition: number;
  editionYear: string | null;
  cas: string | null;
  nameFa: string;
  nameEn: string | null;
  twa8hValue: number | null;
  twa8hUnit: string | null;
  stelValue: number | null;
  stelUnit: string | null;
  ceilingValue: number | null;
  ceilingUnit: string | null;
  notations: string | null;
  skin: boolean;
  particulateFraction: ParticulateFraction | null;
  mw: number | null;
  twa12hValue: number | null;
  twa12hUnit: string | null;
  twa12hMethod: string | null;
  sourcePage: string | null;
  sourceNote: string | null;
  sourceStatus: string | null;
  status: OelStatus;
  verifiedByUserId: number | null;
  verifiedAt: string | null;
  importBatchId: string | null;
  createdAt: string;
}

function mapOfficialOelRow(r: Record<string, unknown>): OfficialOelDto {
  return {
    id: Number(r.id),
    agentId: r.agent_id ? String(r.agent_id) : null,
    edition: Number(r.edition || 6),
    editionYear: r.edition_year ? String(r.edition_year) : '1405',
    cas: r.cas ? String(r.cas) : r.cas_number ? String(r.cas_number) : null,
    nameFa: String(r.name_fa || r.substance_name || ''),
    nameEn: r.name_en ? String(r.name_en) : r.original_name ? String(r.original_name) : null,
    twa8hValue: numOrNull(r.twa_8h_value ?? r.twa),
    twa8hUnit: r.twa_8h_unit ? String(r.twa_8h_unit) : r.unit ? String(r.unit) : null,
    stelValue: numOrNull(r.stel_value ?? r.stel),
    stelUnit: r.stel_unit ? String(r.stel_unit) : null,
    ceilingValue: numOrNull(r.ceiling_value ?? r.ceiling),
    ceilingUnit: r.ceiling_unit ? String(r.ceiling_unit) : null,
    notations: r.notations ? String(r.notations) : null,
    skin: Boolean(r.skin),
    particulateFraction: (r.particulate_fraction || null) as ParticulateFraction | null,
    mw: numOrNull(r.mw),
    twa12hValue: numOrNull(r.twa_12h_value),
    twa12hUnit: r.twa_12h_unit ? String(r.twa_12h_unit) : null,
    twa12hMethod: r.twa_12h_method ? String(r.twa_12h_method) : null,
    sourcePage: r.source_page ? String(r.source_page) : null,
    sourceNote: r.source_note ? String(r.source_note) : r.notes ? String(r.notes) : null,
    sourceStatus: r.source_status ? String(r.source_status) : null,
    status: String(r.status || 'draft') as OelStatus,
    verifiedByUserId: r.verified_by_user_id !== null && r.verified_by_user_id !== undefined ? Number(r.verified_by_user_id) : null,
    verifiedAt: r.verified_at ? new Date(String(r.verified_at)).toISOString() : null,
    importBatchId: r.import_batch_id ? String(r.import_batch_id) : null,
    createdAt: r.created_at ? new Date(String(r.created_at)).toISOString() : '',
  };
}

export async function listOfficialOel(filters?: {
  status?: string;
  q?: string;
  edition?: number;
}): Promise<OfficialOelDto[]> {
  await initLocalPostgresDatabase();
  const where: string[] = [];
  const params: Array<string | number> = [];

  if (filters?.status && ['draft', 'expert_verified', 'rejected'].includes(filters.status)) {
    params.push(filters.status);
    where.push(`status = $${params.length}`);
  }
  if (filters?.edition) {
    params.push(Number(filters.edition));
    where.push(`edition = $${params.length}`);
  }
  if (filters?.q && filters.q.trim()) {
    params.push(`%${filters.q.trim()}%`);
    where.push(
      `(COALESCE(name_fa, substance_name) ILIKE $${params.length} OR COALESCE(name_en, '') ILIKE $${params.length} OR COALESCE(cas, '') ILIKE $${params.length} OR COALESCE(agent_id, '') ILIKE $${params.length})`
    );
  }

  const sql = `
    SELECT *
    FROM oel_official
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''}
    ORDER BY
      CASE status WHEN 'expert_verified' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END,
      COALESCE(name_fa, substance_name) ASC;
  `;
  const rows = await executeSql<Record<string, unknown>>(sql, params);
  return rows.map(mapOfficialOelRow);
}

export interface UpsertOfficialOelPayload {
  agentId?: string | null;
  cas?: string | null;
  nameFa: string;
  nameEn?: string | null;
  twa8hValue?: number | null;
  twa8hUnit?: string | null;
  stelValue?: number | null;
  stelUnit?: string | null;
  ceilingValue?: number | null;
  ceilingUnit?: string | null;
  notations?: string | null;
  skin?: boolean;
  particulateFraction?: ParticulateFraction | null;
  mw?: number | null;
  twa12hValue?: number | null;
  twa12hUnit?: string | null;
  twa12hMethod?: string | null;
  sourcePage?: string | null;
  sourceNote?: string | null;
  batchId?: string | null;
}

export async function createOfficialOel(
  payload: UpsertOfficialOelPayload,
  actor: AuditActor
): Promise<OfficialOelDto> {
  await initLocalPostgresDatabase();
  if (!payload.nameFa?.trim()) {
    throw new Error('نام فارسی ماده الزامی است.');
  }
  const hasAnyLimit =
    (payload.twa8hValue !== null && payload.twa8hValue !== undefined) ||
    (payload.stelValue !== null && payload.stelValue !== undefined) ||
    (payload.ceilingValue !== null && payload.ceilingValue !== undefined);
  if (!hasAnyLimit) {
    throw new Error('حداقل یکی از مقادیر TWA، STEL یا سقف (Ceiling) باید وارد شود.');
  }

  const baseName = payload.nameFa.trim();
  const clash = await executeSql<{ id: number }>(
    `SELECT id FROM oel_official WHERE substance_name = $1 LIMIT 1;`,
    [baseName]
  );
  const substanceName = clash.length
    ? `${baseName} [ed6:${payload.agentId || Date.now()}]`
    : baseName;

  const unitLegacy = payload.twa8hUnit || payload.stelUnit || payload.ceilingUnit || null;
  const rows = await executeSql<Record<string, unknown>>(
    `
    INSERT INTO oel_official (
      substance_name, original_name, cas_number, twa, stel, ceiling, unit,
      edition_year, source, notes,
      agent_id, edition, cas, name_fa, name_en,
      twa_8h_value, twa_8h_unit, stel_value, stel_unit,
      ceiling_value, ceiling_unit, notations, skin, particulate_fraction, mw,
      twa_12h_value, twa_12h_unit, twa_12h_method,
      source_page, source_note, status, import_batch_id
    )
    VALUES (
      $1, $2, $3, $4, $5, $6, $7,
      '1405', 'وزارت بهداشت - ویرایش ششم (۱۴۰۵)', $8,
      $9, 6, $3, $10, $2,
      $4, $11, $5, $12,
      $6, $13, $14, $15, $16, $17,
      $18, $19, $20,
      $21, $8, 'draft', $22
    )
    RETURNING *;
    `,
    [
      substanceName,
      payload.nameEn ?? null,
      payload.cas ?? null,
      payload.twa8hValue ?? null,
      payload.stelValue ?? null,
      payload.ceilingValue ?? null,
      unitLegacy,
      payload.sourceNote ?? null,
      payload.agentId ?? null,
      baseName,
      payload.twa8hUnit ?? null,
      payload.stelUnit ?? null,
      payload.ceilingUnit ?? null,
      payload.notations ?? null,
      Boolean(payload.skin),
      payload.particulateFraction ?? null,
      payload.mw ?? null,
      payload.twa12hValue ?? null,
      payload.twa12hUnit ?? null,
      payload.twa12hMethod ?? null,
      payload.sourcePage ?? null,
      payload.batchId ?? OEL_ED6_BATCH_ID,
    ]
  );
  const created = mapOfficialOelRow(rows[0]);
  await recordAuditEvent({
    entity: 'oel_official',
    entityId: String(created.id),
    action: 'insert',
    actor,
    afterJson: created,
    reason: 'ثبت پیش‌نویس حد رسمی ویرایش ۶ (۱۴۰۵)',
    origin: 'human',
    batchId: payload.batchId ?? OEL_ED6_BATCH_ID,
  });
  return created;
}

export async function updateOfficialOel(
  id: number,
  payload: Partial<UpsertOfficialOelPayload>,
  actor: AuditActor
): Promise<OfficialOelDto> {
  await initLocalPostgresDatabase();
  const prevRows = await executeSql<Record<string, unknown>>(
    `SELECT * FROM oel_official WHERE id = $1 LIMIT 1;`,
    [id]
  );
  if (!prevRows.length) {
    throw new Error('ردیف حد رسمی OEL یافت نشد.');
  }
  const before = mapOfficialOelRow(prevRows[0]);

  const nextTwa = payload.twa8hValue !== undefined ? payload.twa8hValue : before.twa8hValue;
  const nextStel = payload.stelValue !== undefined ? payload.stelValue : before.stelValue;
  const nextCeiling =
    payload.ceilingValue !== undefined ? payload.ceilingValue : before.ceilingValue;
  if (nextTwa === null && nextStel === null && nextCeiling === null) {
    throw new Error('حداقل یکی از مقادیر TWA، STEL یا سقف (Ceiling) باید پر باشد.');
  }

  // Editing values resets status to 'draft' so expert hygienist must re-verify changed limits
  const rows = await executeSql<Record<string, unknown>>(
    `
    UPDATE oel_official SET
      agent_id = COALESCE($2, agent_id),
      cas = $3,
      cas_number = $3,
      name_fa = $4,
      name_en = $5,
      original_name = $5,
      twa_8h_value = $6,
      twa = $6,
      twa_8h_unit = $7,
      stel_value = $8,
      stel = $8,
      stel_unit = $9,
      ceiling_value = $10,
      ceiling = $10,
      ceiling_unit = $11,
      notations = $12,
      skin = $13,
      particulate_fraction = $14,
      mw = $15,
      twa_12h_value = $16,
      twa_12h_unit = $17,
      twa_12h_method = $18,
      source_page = $19,
      source_note = $20,
      notes = $20,
      status = 'draft',
      verified_by_user_id = NULL,
      verified_at = NULL,
      updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
    RETURNING *;
    `,
    [
      id,
      payload.agentId !== undefined ? payload.agentId : before.agentId,
      payload.cas !== undefined ? payload.cas : before.cas,
      payload.nameFa !== undefined ? payload.nameFa.trim() : before.nameFa,
      payload.nameEn !== undefined ? payload.nameEn : before.nameEn,
      nextTwa,
      payload.twa8hUnit !== undefined ? payload.twa8hUnit : before.twa8hUnit,
      nextStel,
      payload.stelUnit !== undefined ? payload.stelUnit : before.stelUnit,
      nextCeiling,
      payload.ceilingUnit !== undefined ? payload.ceilingUnit : before.ceilingUnit,
      payload.notations !== undefined ? payload.notations : before.notations,
      payload.skin !== undefined ? Boolean(payload.skin) : before.skin,
      payload.particulateFraction !== undefined
        ? payload.particulateFraction
        : before.particulateFraction,
      payload.mw !== undefined ? payload.mw : before.mw,
      payload.twa12hValue !== undefined ? payload.twa12hValue : before.twa12hValue,
      payload.twa12hUnit !== undefined ? payload.twa12hUnit : before.twa12hUnit,
      payload.twa12hMethod !== undefined ? payload.twa12hMethod : before.twa12hMethod,
      payload.sourcePage !== undefined ? payload.sourcePage : before.sourcePage,
      payload.sourceNote !== undefined ? payload.sourceNote : before.sourceNote,
    ]
  );

  const after = mapOfficialOelRow(rows[0]);
  await recordAuditEvent({
    entity: 'oel_official',
    entityId: String(id),
    action: 'update',
    actor,
    beforeJson: before,
    afterJson: after,
    reason: 'ویرایش حد رسمی OEL ویرایش ۶ (وضعیت جهت بازتأیید به draft بازگردانده شد)',
    origin: 'human',
  });
  return after;
}

export async function verifyOfficialOel(
  id: number,
  decision: 'expert_verified' | 'rejected',
  note: string | null,
  actor: AuditActor
): Promise<OfficialOelDto> {
  await initLocalPostgresDatabase();
  if (actor.roleKey !== 'occupational_hygienist') {
    throw new Error('تأیید یا رد نهایی حد رسمی OEL صرفاً توسط کارشناس بهداشت حرفه‌ای (occupational_hygienist) مجاز است.');
  }
  const prevRows = await executeSql<Record<string, unknown>>(
    `SELECT * FROM oel_official WHERE id = $1 LIMIT 1;`,
    [id]
  );
  if (!prevRows.length) {
    throw new Error('ردیف حد رسمی OEL یافت نشد.');
  }
  const before = mapOfficialOelRow(prevRows[0]);
  const rows = await executeSql<Record<string, unknown>>(
    `
    UPDATE oel_official SET
      status = $2,
      verified_by_user_id = $3,
      verified_at = CURRENT_TIMESTAMP,
      source_note = COALESCE(NULLIF($4, ''), source_note),
      updated_at = CURRENT_TIMESTAMP
    WHERE id = $1
    RETURNING *;
    `,
    [id, decision, actor.userId ?? null, note || '']
  );
  const after = mapOfficialOelRow(rows[0]);
  await recordAuditEvent({
    entity: 'oel_official',
    entityId: String(id),
    action: decision === 'expert_verified' ? 'expert_verify' : 'expert_reject',
    fieldName: 'status',
    actor,
    beforeJson: { status: before.status, verifiedByUserId: before.verifiedByUserId },
    afterJson: { status: after.status, verifiedByUserId: after.verifiedByUserId, verifiedAt: after.verifiedAt, note },
    reason: note || (decision === 'expert_verified' ? 'تأیید کارشناسی ویرایش ششم' : 'رد کارشناسی ویرایش ششم'),
    origin: 'human',
  });
  return after;
}

export async function getAgentOelBundle(params: {
  agentId: string;
  complexId?: string | null;
  allowedComplexIds?: string[] | null;
}) {
  await initLocalPostgresDatabase();
  const { agentId, complexId, allowedComplexIds } = params;

  const ed6Rows = await executeSql<Record<string, unknown>>(
    `SELECT * FROM oel_official WHERE agent_id = $1 AND edition = 6 ORDER BY CASE status WHEN 'expert_verified' THEN 0 WHEN 'draft' THEN 1 ELSE 2 END, id DESC;`,
    [agentId]
  );
  const ed5Rows = await executeSql<Record<string, unknown>>(
    `SELECT * FROM oel_official_ed5 WHERE agent_id = $1 ORDER BY id DESC;`,
    [agentId]
  );
  const mappingRows = await executeSql<Record<string, unknown>>(
    `SELECT * FROM agent_oel_mapping WHERE agent_id = $1 LIMIT 1;`,
    [agentId]
  );

  // Quarantined / profile limits for this agent (ALL raw limits tagged unverified)
  const profileLimits = await executeSql<{
    raw_value: string | null;
    raw_unit: string | null;
    row_count: string;
  }>(
    `
    SELECT
      NULLIF(BTRIM(COALESCE(e.oel_limit, '')), '') AS raw_value,
      NULLIF(BTRIM(COALESCE(e.unit_of_measure, '')), '') AS raw_unit,
      COUNT(*)::text AS row_count
    FROM exposure_activity_exposures e
    JOIN exposure_jobs j ON j.id = e.job_id
    WHERE e.agent_id = $1
      ${allowedComplexIds !== null && allowedComplexIds !== undefined ? `AND j.complex_id = ANY($2::text[])` : ''}
    GROUP BY raw_value, raw_unit
    ORDER BY COUNT(*) DESC
    LIMIT 30;
    `,
    allowedComplexIds !== null && allowedComplexIds !== undefined
      ? [agentId, allowedComplexIds]
      : [agentId]
  );

  // Latest measurement (respecting complex scope)
  let latestMeasurement: ResolvedMeasurementResult | null = null;
  if (complexId) {
    latestMeasurement = await resolveMeasurement({ agentId, complexId });
  } else {
    const scopeSql =
      allowedComplexIds !== null && allowedComplexIds !== undefined
        ? `AND m.complex_id = ANY($2::text[])`
        : '';
    const scopeParams: Array<string | string[]> =
      allowedComplexIds !== null && allowedComplexIds !== undefined
        ? [agentId, allowedComplexIds]
        : [agentId];
    const mRows = await executeSql<Record<string, unknown>>(
      `
      SELECT m.*
      FROM exposure_measurement m
      WHERE m.agent_id = $1 ${scopeSql}
      ORDER BY m.measurement_year DESC, m.id DESC
      LIMIT 1;
      `,
      scopeParams
    );
    if (mRows.length) {
      const m = mapMeasurementRow(mRows[0]);
      latestMeasurement = {
        found: true,
        labelFa: `اندازه‌گیری سال ${m.measurementYear}`,
        fallbackLevel: m.measurementYear === 1403 ? 0 : m.measurementYear === 1401 ? 1 : 2,
        matchLevel: m.unitId ? 'unit' : 'complex',
        measurement: m,
      };
    } else {
      latestMeasurement = {
        found: false,
        labelFa: 'بدون اندازه‌گیری رسمی',
        fallbackLevel: null,
        matchLevel: null,
        measurement: null,
      };
    }
  }

  let evaluation: ExposureEvaluationResult | null = null;
  if (latestMeasurement?.measurement) {
    evaluation = await evaluateExposure({
      agentId,
      complexId: latestMeasurement.measurement.complexId,
      overrideMeasurement: latestMeasurement.measurement,
    });
  } else {
    evaluation = await evaluateExposure({
      agentId,
      complexId: complexId || '',
    });
  }

  return {
    agentId,
    officialEd6: ed6Rows.map(mapOfficialOelRow),
    comparisonEd5: ed5Rows.map((r) => ({
      id: Number(r.id),
      agentId: r.agent_id ? String(r.agent_id) : null,
      edition: 5,
      editionYear: String(r.edition_year || '1400'),
      nameFa: String(r.name_fa),
      nameEn: r.name_en ? String(r.name_en) : null,
      twa8hValue: numOrNull(r.twa_8h_value),
      twa8hUnit: r.twa_8h_unit ? String(r.twa_8h_unit) : null,
      stelValue: numOrNull(r.stel_value),
      stelUnit: r.stel_unit ? String(r.stel_unit) : null,
      ceilingValue: numOrNull(r.ceiling_value),
      ceilingUnit: r.ceiling_unit ? String(r.ceiling_unit) : null,
      sourceNote: r.source_note ? String(r.source_note) : null,
      sourceStatus: r.source_status ? String(r.source_status) : null,
      status: String(r.status || 'draft') as OelStatus,
    })),
    mapping: mappingRows[0]
      ? {
          id: Number(mappingRows[0].id),
          agentId: String(mappingRows[0].agent_id),
          oelOfficialId: mappingRows[0].oel_official_id ? Number(mappingRows[0].oel_official_id) : null,
          mappingType: String(mappingRows[0].mapping_type) as AgentOelMappingType,
          note: mappingRows[0].note ? String(mappingRows[0].note) : null,
          confirmedByExpert: Boolean(mappingRows[0].confirmed_by_expert),
        }
      : null,
    profileLimitsUnverified: profileLimits.map((p) => ({
      value: p.raw_value || '—',
      unit: p.raw_unit || null,
      count: Number(p.row_count),
      labelFa: 'حد ثبت‌شده در شناسنامه (تأییدنشده)',
    })),
    latestMeasurement,
    evaluation,
    noiseTableEd6: agentId === 'phys_noise' ? NOISE_DURATION_TABLE_ED6 : undefined,
  };
}

export async function listEd5VsEd6Comparison() {
  await initLocalPostgresDatabase();
  const rows = await executeSql<Record<string, unknown>>(`
    SELECT
      e5.agent_id,
      COALESCE(a.name_fa, e5.name_fa) AS name_fa,
      COALESCE(a.name_en, e5.name_en) AS name_en,
      e5.twa_8h_value AS ed5_twa,
      e5.twa_8h_unit AS ed5_twa_unit,
      e5.stel_value AS ed5_stel,
      e5.stel_unit AS ed5_stel_unit,
      e5.ceiling_value AS ed5_ceiling,
      e5.ceiling_unit AS ed5_ceiling_unit,
      e5.source_note AS ed5_note,
      e6.id AS ed6_id,
      e6.twa_8h_value AS ed6_twa,
      e6.twa_8h_unit AS ed6_twa_unit,
      e6.stel_value AS ed6_stel,
      e6.stel_unit AS ed6_stel_unit,
      e6.ceiling_value AS ed6_ceiling,
      e6.ceiling_unit AS ed6_ceiling_unit,
      e6.status AS ed6_status,
      e6.source_note AS ed6_note
    FROM oel_official_ed5 e5
    LEFT JOIN agent_catalog a ON a.id = e5.agent_id
    LEFT JOIN LATERAL (
      SELECT *
      FROM oel_official o
      WHERE o.agent_id = e5.agent_id AND o.edition = 6 AND o.status <> 'rejected'
      ORDER BY CASE o.status WHEN 'expert_verified' THEN 0 ELSE 1 END, o.id DESC
      LIMIT 1
    ) e6 ON TRUE
    ORDER BY COALESCE(a.name_fa, e5.name_fa) ASC;
  `);

  return rows.map((r) => {
    const ed5Twa = numOrNull(r.ed5_twa);
    const ed6Twa = numOrNull(r.ed6_twa);
    const ed5Stel = numOrNull(r.ed5_stel);
    const ed6Stel = numOrNull(r.ed6_stel);
    const ed5C = numOrNull(r.ed5_ceiling);
    const ed6C = numOrNull(r.ed6_ceiling);
    const changed = ed5Twa !== ed6Twa || ed5Stel !== ed6Stel || ed5C !== ed6C;
    return {
      agentId: r.agent_id ? String(r.agent_id) : null,
      nameFa: String(r.name_fa || ''),
      nameEn: r.name_en ? String(r.name_en) : null,
      ed5: {
        twa: ed5Twa,
        twaUnit: r.ed5_twa_unit ? String(r.ed5_twa_unit) : null,
        stel: ed5Stel,
        stelUnit: r.ed5_stel_unit ? String(r.ed5_stel_unit) : null,
        ceiling: ed5C,
        ceilingUnit: r.ed5_ceiling_unit ? String(r.ed5_ceiling_unit) : null,
        note: r.ed5_note ? String(r.ed5_note) : null,
      },
      ed6: {
        id: r.ed6_id ? Number(r.ed6_id) : null,
        twa: ed6Twa,
        twaUnit: r.ed6_twa_unit ? String(r.ed6_twa_unit) : null,
        stel: ed6Stel,
        stelUnit: r.ed6_stel_unit ? String(r.ed6_stel_unit) : null,
        ceiling: ed6C,
        ceilingUnit: r.ed6_ceiling_unit ? String(r.ed6_ceiling_unit) : null,
        status: r.ed6_status ? (String(r.ed6_status) as OelStatus) : 'missing',
        note: r.ed6_note ? String(r.ed6_note) : null,
      },
      changed,
    };
  });
}

export async function listReviewQueue(filters?: {
  issue?: string;
  reviewStatus?: string;
  q?: string;
  allowedComplexIds?: string[] | null;
}) {
  await initLocalPostgresDatabase();
  const where: string[] = [];
  const params: Array<string | string[]> = [];

  if (
    filters?.issue &&
    ['multi_limit', 'ppm_ge_100', 'non_numeric', 'no_limit', 'unitless'].includes(filters.issue)
  ) {
    params.push(filters.issue);
    where.push(`q.issue = $${params.length}`);
  }
  if (
    filters?.reviewStatus &&
    ['needs_review', 'accepted_as_note', 'ignored', 'resolved'].includes(filters.reviewStatus)
  ) {
    params.push(filters.reviewStatus);
    where.push(`q.review_status = $${params.length}`);
  }
  if (filters?.q && filters.q.trim()) {
    params.push(`%${filters.q.trim()}%`);
    where.push(
      `(COALESCE(a.name_fa, '') ILIKE $${params.length} OR COALESCE(q.value, '') ILIKE $${params.length} OR COALESCE(q.agent_id, '') ILIKE $${params.length})`
    );
  }
  if (filters?.allowedComplexIds !== null && filters?.allowedComplexIds !== undefined) {
    params.push(filters.allowedComplexIds);
    where.push(`j.complex_id = ANY($${params.length}::text[])`);
  }

  const scopeJoin = `
    LEFT JOIN agent_catalog a ON a.id = q.agent_id
    LEFT JOIN exposure_activity_exposures e ON e.id = q.exposure_row_id
    LEFT JOIN exposure_jobs j ON j.id = e.job_id
    LEFT JOIN exposure_complexes c ON c.id = j.complex_id
  `;
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const groupedRows = await executeSql<{
    agent_id: string | null;
    agent_name_fa: string | null;
    issue: QuarantineIssue;
    review_status: QuarantineReviewStatus;
    row_count: string;
    sample_id: number;
    sample_values: string[];
  }>(
    `
    SELECT
      q.agent_id,
      COALESCE(a.name_fa, 'بدون نگاشت') AS agent_name_fa,
      q.issue,
      q.review_status,
      COUNT(*)::text AS row_count,
      MIN(q.id) AS sample_id,
      ARRAY_REMOVE(ARRAY_AGG(DISTINCT COALESCE(q.value, '—')), NULL) AS sample_values
    FROM profile_limit_quarantine q
    ${scopeJoin}
    ${whereSql}
    GROUP BY q.agent_id, a.name_fa, q.issue, q.review_status
    ORDER BY COUNT(*) DESC, agent_name_fa ASC;
    `,
    params
  );

  const countWhere: string[] = [];
  const countParams: Array<string | string[]> = [];

  if (
    filters?.reviewStatus &&
    ['needs_review', 'accepted_as_note', 'ignored', 'resolved'].includes(filters.reviewStatus)
  ) {
    countParams.push(filters.reviewStatus);
    countWhere.push(`q.review_status = $${countParams.length}`);
  }
  if (filters?.q && filters.q.trim()) {
    countParams.push(`%${filters.q.trim()}%`);
    countWhere.push(
      `(COALESCE(a.name_fa, '') ILIKE $${countParams.length} OR COALESCE(q.value, '') ILIKE $${countParams.length} OR COALESCE(q.agent_id, '') ILIKE $${countParams.length})`
    );
  }
  if (filters?.allowedComplexIds !== null && filters?.allowedComplexIds !== undefined) {
    countParams.push(filters.allowedComplexIds);
    countWhere.push(`j.complex_id = ANY($${countParams.length}::text[])`);
  }
  const countWhereSql = countWhere.length ? `WHERE ${countWhere.join(' AND ')}` : '';

  const countRows = await executeSql<{ issue: string; cnt: string }>(
    `
    SELECT g.issue, COUNT(*)::text AS cnt
    FROM (
      SELECT q.agent_id, a.name_fa, q.issue, q.review_status
      FROM profile_limit_quarantine q
      ${scopeJoin}
      ${countWhereSql}
      GROUP BY q.agent_id, a.name_fa, q.issue, q.review_status
    ) g
    GROUP BY g.issue;
    `,
    countParams
  );

  const countsByIssue: Record<string, number> = {};
  for (const r of countRows) countsByIssue[r.issue] = Number(r.cnt);

  return {
    items: groupedRows.map((r) => ({
      sampleId: Number(r.sample_id),
      agentId: r.agent_id,
      agentNameFa: r.agent_name_fa || 'بدون نگاشت',
      issue: r.issue,
      reviewStatus: r.review_status,
      rowCount: Number(r.row_count),
      sampleValues: (r.sample_values || []).slice(0, 6),
    })),
    countsByIssue,
    totalGroups: groupedRows.length,
  };
}

export async function decideReviewQueueItem(
  sampleId: number,
  decision: 'accepted_as_note' | 'ignored',
  reviewerNote: string | null,
  applyToAgentIssue: boolean,
  actor: AuditActor
): Promise<{ updatedCount: number }> {
  await initLocalPostgresDatabase();
  const target = await executeSql<{ id: number; agent_id: string | null; issue: string }>(
    `SELECT id, agent_id, issue FROM profile_limit_quarantine WHERE id = $1 LIMIT 1;`,
    [sampleId]
  );
  if (!target.length) {
    throw new Error('آیتم صف بررسی یافت نشد.');
  }
  const { agent_id: agentId, issue } = target[0];

  let updatedRows: Array<{ id: number }>;
  if (applyToAgentIssue && agentId) {
    updatedRows = await executeSql<{ id: number }>(
      `
      UPDATE profile_limit_quarantine SET
        review_status = $1,
        reviewer_note = $2,
        reviewed_by_user_id = $3,
        reviewed_at = CURRENT_TIMESTAMP
      WHERE agent_id = $4 AND issue = $5
      RETURNING id;
      `,
      [decision, reviewerNote, actor.userId ?? null, agentId, issue]
    );
  } else {
    updatedRows = await executeSql<{ id: number }>(
      `
      UPDATE profile_limit_quarantine SET
        review_status = $1,
        reviewer_note = $2,
        reviewed_by_user_id = $3,
        reviewed_at = CURRENT_TIMESTAMP
      WHERE id = $4
      RETURNING id;
      `,
      [decision, reviewerNote, actor.userId ?? null, sampleId]
    );
  }

  await recordAuditEvent({
    entity: 'profile_limit_quarantine',
    entityId: String(sampleId),
    action: 'expert_decision',
    fieldName: 'review_status',
    actor,
    afterJson: {
      decision,
      agentId,
      issue,
      applyToAgentIssue,
      updatedCount: updatedRows.length,
      reviewerNote,
    },
    reason: reviewerNote || `تصمیم کارشناس روی صف بررسی (${decision})`,
    origin: 'human',
  });

  return { updatedCount: updatedRows.length };
}

export async function listShiftRules() {
  await initLocalPostgresDatabase();
  const rows = await executeSql<Record<string, unknown>>(`
    SELECT * FROM oel_shift_rule ORDER BY source_year DESC, agent_class ASC, shift_hours ASC;
  `);
  return rows.map((r) => ({
    id: Number(r.id),
    sourceYear: Number(r.source_year) as MeasurementYear,
    agentClass: String(r.agent_class) as AgentClass,
    shiftHours: String(r.shift_hours),
    method: String(r.method) as ShiftRuleMethod,
    multiplier: numOrNull(r.multiplier),
    evidenceRef: r.evidence_ref ? String(r.evidence_ref) : null,
    expertConfirmed: Boolean(r.expert_confirmed),
    confirmedAt: r.confirmed_at ? new Date(String(r.confirmed_at)).toISOString() : null,
  }));
}

export async function listConflicts(allowedComplexIds?: string[] | null) {
  await initLocalPostgresDatabase();
  const scopeParams: Array<string[]> = [];
  const measScopeSql =
    allowedComplexIds !== null && allowedComplexIds !== undefined
      ? (() => {
          scopeParams.push(allowedComplexIds);
          return `AND m.complex_id = ANY($${scopeParams.length}::text[])`;
        })()
      : '';

  // 1. Report evaluation vs Ed.6 re-evaluation (does NOT mutate report rows)
  const measRows = await executeSql<Record<string, unknown>>(
    `
    SELECT m.*, a.name_fa AS agent_name_fa, c.name AS complex_name
    FROM exposure_measurement m
    JOIN agent_catalog a ON a.id = m.agent_id
    JOIN exposure_complexes c ON c.id = m.complex_id
    WHERE 1=1 ${measScopeSql}
    ORDER BY m.measurement_year DESC, m.id DESC
    LIMIT 500;
    `,
    scopeParams
  );

  const reportVsEd6: Array<{
    measurementId: number;
    agentId: string;
    agentNameFa: string;
    complexId: string;
    complexName: string;
    measurementYear: number;
    metric: string;
    value: number | null;
    valueUnit: string | null;
    limitUsedInReport: number | null;
    evaluationInReport: string | null;
    evaluationEd6: string;
    ratioEd6: number | null;
    adjustedLimitEd6: number | null;
    sourceFile: string;
  }> = [];

  for (const r of measRows) {
    const m = mapMeasurementRow(r);
    const evalRes = await evaluateExposure({
      agentId: m.agentId,
      complexId: m.complexId,
      overrideMeasurement: m,
    });
    const inRep = (m.evaluationInReport || '').trim();
    const isDiff =
      inRep &&
      evalRes.status !== 'حد رسمی تأییدنشده' &&
      inRep !== evalRes.status &&
      !inRep.includes(evalRes.status);
    if (isDiff || (m.limitUsedInReport !== null && evalRes.adjusted_limit !== null && Math.abs(m.limitUsedInReport - evalRes.adjusted_limit) > 0.001)) {
      reportVsEd6.push({
        measurementId: m.id,
        agentId: m.agentId,
        agentNameFa: String(r.agent_name_fa || m.agentId),
        complexId: m.complexId,
        complexName: String(r.complex_name || m.complexId),
        measurementYear: m.measurementYear,
        metric: m.metric,
        value: m.value,
        valueUnit: m.valueUnit,
        limitUsedInReport: m.limitUsedInReport,
        evaluationInReport: m.evaluationInReport,
        evaluationEd6: evalRes.status,
        ratioEd6: evalRes.ratio,
        adjustedLimitEd6: evalRes.adjusted_limit,
        sourceFile: m.sourceFile,
      });
    }
  }

  // 2. OEL Ed.6 evaluation vs stored COHRA initial_er (NEVER mutates stored R/ER!)
  const rfrParams: Array<string[]> = [];
  const rfrScopeSql =
    allowedComplexIds !== null && allowedComplexIds !== undefined
      ? (() => {
          rfrParams.push(allowedComplexIds);
          return `AND j.complex_id = ANY($${rfrParams.length}::text[])`;
        })()
      : '';

  const rfrRows = await executeSql<{
    rfr_id: number;
    agent_id: string;
    agent_name_fa: string;
    job_id: string;
    job_title: string;
    complex_id: string;
    complex_name: string;
    unit_id: string;
    initial_er: number | null;
    initial_hr: number | null;
    initial_score: string | null;
  }>(
    `
    SELECT
      r.id AS rfr_id,
      r.agent_id,
      COALESCE(a.name_fa, r.factor_name) AS agent_name_fa,
      j.id AS job_id,
      j.title AS job_title,
      j.complex_id,
      c.name AS complex_name,
      j.unit_id,
      r.initial_er,
      r.initial_hr,
      r.initial_score::text
    FROM risk_factor_results r
    JOIN risk_assessments ra ON ra.id = r.assessment_id
    JOIN exposure_jobs j ON j.id = ra.job_id
    JOIN exposure_complexes c ON c.id = j.complex_id
    JOIN oel_official o ON o.agent_id = r.agent_id AND o.edition = 6 AND o.status = 'expert_verified'
    LEFT JOIN agent_catalog a ON a.id = r.agent_id
    WHERE r.is_superseded = FALSE
      AND r.agent_id IS NOT NULL
      AND j.is_active = TRUE
      ${rfrScopeSql}
    LIMIT 300;
    `,
    rfrParams
  );

  const oelVsEr: Array<{
    factorResultId: number;
    agentId: string;
    agentNameFa: string;
    jobId: string;
    jobTitle: string;
    complexId: string;
    complexName: string;
    storedEr: number | null;
    storedHr: number | null;
    storedScore: number | null;
    suggestedEr: number | null;
    evaluationEd6: string;
    ratioEd6: number | null;
  }> = [];

  for (const r of rfrRows) {
    const evalRes = await evaluateExposure({
      agentId: r.agent_id,
      complexId: r.complex_id,
      unitId: r.unit_id,
      jobId: r.job_id,
    });
    if (evalRes.suggested_er === null || r.initial_er === null) continue;
    if (Math.abs(evalRes.suggested_er - r.initial_er) >= 2) {
      oelVsEr.push({
        factorResultId: r.rfr_id,
        agentId: r.agent_id,
        agentNameFa: r.agent_name_fa,
        jobId: r.job_id,
        jobTitle: r.job_title,
        complexId: r.complex_id,
        complexName: r.complex_name,
        storedEr: r.initial_er,
        storedHr: r.initial_hr,
        storedScore: numOrNull(r.initial_score),
        suggestedEr: evalRes.suggested_er,
        evaluationEd6: evalRes.status,
        ratioEd6: evalRes.ratio,
      });
    }
  }

  return { reportVsEd6, oelVsEr };
}

export async function getOelEd6SummaryStats() {
  await initLocalPostgresDatabase();
  const [oelCounts, unmappedAgents, measCounts, dailyHoursCounts, quarantineCounts, nearLimit] =
    await Promise.all([
      executeSql<{ status: string; cnt: string }>(
        `SELECT status, COUNT(*)::text AS cnt FROM oel_official WHERE edition = 6 GROUP BY status;`
      ),
      executeSql<{ cnt: string }>(`
        SELECT COUNT(*)::text AS cnt
        FROM agent_catalog a
        LEFT JOIN agent_oel_mapping m ON m.agent_id = a.id
        WHERE m.id IS NULL;
      `),
      executeSql<{ measurement_year: number; complex_id: string; cnt: string }>(`
        SELECT measurement_year, complex_id, COUNT(*)::text AS cnt
        FROM exposure_measurement
        GROUP BY measurement_year, complex_id
        ORDER BY measurement_year DESC, complex_id ASC;
      `),
      executeSql<{ src: string; total: string; active: string }>(`
        SELECT COALESCE(daily_hours_source, 'null') AS src,
               COUNT(*)::text AS total,
               COUNT(*) FILTER (WHERE is_active = TRUE)::text AS active
        FROM exposure_jobs
        GROUP BY src;
      `),
      executeSql<{ issue: string; rows: string; agents: string }>(`
        SELECT issue, COUNT(*)::text AS rows, COUNT(DISTINCT agent_id)::text AS agents
        FROM profile_limit_quarantine
        GROUP BY issue;
      `),
      getNearLimitThreshold(),
    ]);

  const ed5CountRows = await executeSql<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM oel_official_ed5;`
  );
  const shiftRuleCountRows = await executeSql<{ cnt: string }>(
    `SELECT COUNT(*)::text AS cnt FROM oel_shift_rule;`
  );
  const mappingByTypeRows = await executeSql<{ mapping_type: string; cnt: string }>(`
    SELECT mapping_type, COUNT(*)::text AS cnt FROM agent_oel_mapping GROUP BY mapping_type;
  `);

  const byStatus: Record<string, number> = { draft: 0, expert_verified: 0, rejected: 0 };
  for (const r of oelCounts) byStatus[r.status] = Number(r.cnt);

  return {
    oelEd6ByStatus: byStatus,
    ed5ComparisonCount: Number(ed5CountRows[0]?.cnt || 0),
    shiftRuleCount: Number(shiftRuleCountRows[0]?.cnt || 0),
    unmappedCatalogAgents: Number(unmappedAgents[0]?.cnt || 0),
    mappingsByType: Object.fromEntries(mappingByTypeRows.map((r) => [r.mapping_type, Number(r.cnt)])),
    measurementsByYearComplex: measCounts.map((r) => ({
      year: r.measurement_year,
      complexId: r.complex_id,
      count: Number(r.cnt),
    })),
    dailyHoursSource: dailyHoursCounts.map((r) => ({
      source: r.src,
      total: Number(r.total),
      active: Number(r.active),
    })),
    quarantineByIssue: quarantineCounts.map((r) => ({
      issue: r.issue,
      rows: Number(r.rows),
      distinctAgents: Number(r.agents),
    })),
    nearLimitThreshold: nearLimit,
  };
}
