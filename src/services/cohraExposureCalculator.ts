import type {
  ActivityExposureItem,
  CohraRiskLevel,
  CohraWorksheetRowValues,
  FiveHazardCategory,
  RiskLevelSource,
} from '../types.ts';
import {
  COHRA_EXPOSURE_CATALOG,
  calcCohraRiskScoreAndLevel,
  findCatalogItem,
  scoreToRiskLevel,
} from '../db/cohraExposureCatalog.ts';
import {
  isGarbageOrControlAgentName,
  matchAgentToCatalog,
} from './hseFormPdfImportService.ts';

export type CanonicalUnit =
  | 'db'
  | 'degc'
  | 'lux'
  | 'm_s2'
  | 'ppm'
  | 'ppb'
  | 'mg_m3'
  | 'ug_m3'
  | 't'
  | 'mt'
  | 'ut'
  | 'v_m'
  | 'kv_m'
  | 'w_m2'
  | 'mw_cm2'
  | 'msv_yr'
  | 'hr'
  | 'min'
  | 'bare_ug'
  | 'invalid';

export interface ParsedMetricValue {
  raw: string;
  value: number | null;
  minVal: number | null;
  maxVal: number | null;
  unit: CanonicalUnit | null;
  displayUnit: string | null;
  isRange: boolean;
  isControlOrInvalidText: boolean;
  isDurationOnly: boolean;
}

export interface CalculatedCohraAssessment {
  catalogKey?: string;
  isUnknownAgent: boolean;
  measuredValue: number | null;
  measuredText: string | null;
  oel: number | null;
  al: number | null;
  unitOfMeasure: string | null;
  initialEr: number | null;
  initialHr: number | null;
  initialScore: number | null;
  initialLevelRank: 1 | 2 | 3 | 4 | 5 | null;
  initialLevelFa: CohraRiskLevel | 'ارزیابی‌نشده';
  levelSource: RiskLevelSource;
  levelBasis: string;
  initialErDefault: number | null;
  initialHrDefault: number | null;
  initialScoreDefault: number | null;
  residualEr: number | null;
  residualHr: number | null;
  residualScore: number | null;
  residualLevelRank: 1 | 2 | 3 | 4 | 5 | null;
}

const FA_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

export function toAsciiDigitsAndClean(raw: string): string {
  return String(raw || '')
    .replace(/[۰-۹]/g, (d) => String(FA_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)))
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u030a\u02da\u00b0\u2103\u200c\u200d\u200e\u200f\u00a0]/g, (ch) =>
      ch === '\u030a' || ch === '\u02da' || ch === '\u00b0' ? '°' : ch === '\u2103' ? '°c' : ' '
    )
    .replace(/٫/g, '.')
    .replace(/,/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

export function formatFaNumberInline(n: number): string {
  const s = Number.isInteger(n)
    ? String(n)
    : Number(n.toFixed(4)).toString().replace('.', '/');
  return s.replace(/\d/g, (d) => FA_DIGITS[Number(d)]);
}

function detectUnitFromText(textNorm: string, catalogKey?: string): {
  unit: CanonicalUnit | null;
  displayUnit: string | null;
  isDurationOnly: boolean;
  isCorruptedUnit: boolean;
} {
  const t = textNorm.toLowerCase();

  // Corrupted / invalid units explicitly seen in real OCR data
  if (/(?:mw\s*\/\s*cm3|mv\s*\/\s*m2|mw\s*\/\s*m3)/i.test(t)) {
    return { unit: 'invalid', displayUnit: null, isDurationOnly: false, isCorruptedUnit: true };
  }

  // Duration strings falsely entered in measurement / OEL columns (note: JS \b does not match after Persian letters)
  if (/(?:\d\s*(?:(?:h|hr|hrs|min|mins)\b|ساعته|ساعت|دقیقه)|\(h\))/i.test(t) && !/(?:ppm|ppb|mg|ug|db|lux|lx|wbgt|°c|درجه|mt|ut|µt|kv|v\/m|mw|m\/s2)/i.test(t)) {
    return { unit: 'hr', displayUnit: null, isDurationOnly: true, isCorruptedUnit: false };
  }

  // Noise dB (including attached "89db" or truncated "90d" for phy_noise)
  if (/(?:^|[\d\s(/.,])(?:db|dba)\b|دسی\s*بل|دسیبل/.test(t) || (catalogKey === 'phy_noise' && /\d\s*d\b/.test(t))) {
    return { unit: 'db', displayUnit: 'dB', isDurationOnly: false, isCorruptedUnit: false };
  }

  // Temperature (°C, c0 typo, °c, c attached to number like 32c or 29.5c)
  if (/درجه\s*سانتی\s*گراد|سانتی\s*گراد|°\s*c|c°|\bc0\b|\d\s*c0\b|\d\s*c\b|\bc\s*\d/.test(t)) {
    return { unit: 'degc', displayUnit: '°C', isDurationOnly: false, isCorruptedUnit: false };
  }

  // Lighting Lux
  if (/(?:^|[\d\s(/.,])(?:lux|lx)\b|لوکس/.test(t)) {
    return { unit: 'lux', displayUnit: 'Lux', isDurationOnly: false, isCorruptedUnit: false };
  }

  // Vibration m/s2
  if (/m\s*\/\s*s\s*[2²]|m\s*\/\s*s2/.test(t)) {
    return { unit: 'm_s2', displayUnit: 'm/s²', isDurationOnly: false, isCorruptedUnit: false };
  }

  // Radiation mW/cm2, W/m2, mSv/yr
  if (/mw\s*\/\s*cm\s*[2²]?/.test(t)) {
    return { unit: 'mw_cm2', displayUnit: 'mW/cm²', isDurationOnly: false, isCorruptedUnit: false };
  }
  if (/\bw\s*\/\s*m\s*[2²]/.test(t)) {
    return { unit: 'w_m2', displayUnit: 'W/m²', isDurationOnly: false, isCorruptedUnit: false };
  }
  if (/msv/.test(t)) {
    return { unit: 'msv_yr', displayUnit: 'mSv/yr', isDurationOnly: false, isCorruptedUnit: false };
  }

  // Magnetic flux µT, mT, T
  if (/µt|μt|(?:^|[\d\s(/.,])ut\b|میکرو\s*تسلا|میکروتسلا/.test(t)) {
    return { unit: 'ut', displayUnit: 'µT', isDurationOnly: false, isCorruptedUnit: false };
  }
  if (/(?:^|[\d\s(/.,])mt\b|میلی\s*تسلا|میلیتسلا/.test(t)) {
    return { unit: 'mt', displayUnit: 'mT', isDurationOnly: false, isCorruptedUnit: false };
  }

  // Electric field kV/m, V/m
  if (/kv\s*\/\s*m/.test(t)) {
    return { unit: 'kv_m', displayUnit: 'kV/m', isDurationOnly: false, isCorruptedUnit: false };
  }
  if (/\bv\s*\/\s*m/.test(t)) {
    return { unit: 'v_m', displayUnit: 'V/m', isDurationOnly: false, isCorruptedUnit: false };
  }

  // Chemical concentrations
  if (/(?:^|[\d\s(/.,])ppm\b/.test(t)) {
    return { unit: 'ppm', displayUnit: 'ppm', isDurationOnly: false, isCorruptedUnit: false };
  }
  if (/(?:^|[\d\s(/.,])ppb\b/.test(t)) {
    return { unit: 'ppb', displayUnit: 'ppb', isDurationOnly: false, isCorruptedUnit: false };
  }
  // mg/m3 (including typos mg/m4, میلی گرم برمتر مکب, میلی گرم بر متر مکعب)
  if (/mg\s*\/\s*m\s*[34³]|میلی\s*گرم\s*(?:بر|در)\s*متر\s*(?:مکعب|مکب)/.test(t)) {
    return { unit: 'mg_m3', displayUnit: 'mg/m³', isDurationOnly: false, isCorruptedUnit: false };
  }
  if (/(?:µg|μg|ug)\s*\/\s*m\s*[3³]|میکرو\s*گرم\s*(?:بر|در)\s*متر\s*(?:مکعب|مکب)/.test(t)) {
    return { unit: 'ug_m3', displayUnit: 'µg/m³', isDurationOnly: false, isCorruptedUnit: false };
  }
  // Bare microgram (no /m3 — incompatible with ppm and ambiguous as concentration)
  if (/میکرو\s*گرم|میکروگرم|\b(?:µg|μg|ug)\b/.test(t)) {
    return { unit: 'bare_ug', displayUnit: 'µg', isDurationOnly: false, isCorruptedUnit: false };
  }

  return { unit: null, displayUnit: null, isDurationOnly: false, isCorruptedUnit: false };
}

function normalizeDecimalSlashes(cleaned: string): string {
  // Handle leading-dot slash like "./33" -> "0.33" and slash decimals like "0/08", "30/4", "1/2"
  return cleaned
    .replace(/\.\s*\/\s*(\d+)/g, '0.$1')
    .replace(/(\d+)\s*\/\s*(\d+)/g, '$1.$2');
}

function isControlOrQualitativeText(cleanedLower: string): boolean {
  if (!cleanedLower) return true;
  if (/^[-—–._…/\\:;|*\s]+$/.test(cleanedLower)) return true;
  const controlTokens = [
    'استفاده از',
    'انجام ',
    'نصب ',
    'کاهش ',
    'افزایش ',
    'کنترل ',
    'آموزش',
    'رعایت ',
    'رفع ',
    'مطلوب',
    'مجاز',
    'نامطلوب',
    'غیرمجاز',
    'پایین تر از حد',
    'بالاتر از حد',
    'در حد مجاز',
    'نتیجه اعلام نشد',
    'ثبت نشده',
    'تست نشده',
    'عدم حضور',
    'نوشیدن آب',
    'دستورالعمل',
    'تجهیزات حفاظت',
    'وسایل حفاظت',
    'سایبان',
    'تهویه',
  ];
  return controlTokens.some((tok) => cleanedLower.includes(tok));
}

export function parseMeasurementText(
  rawText: string | null | undefined,
  options: { higherIsBetter?: boolean; catalogKey?: string } = {}
): ParsedMetricValue {
  const raw = rawText === null || rawText === undefined ? '' : String(rawText).trim();
  if (!raw) {
    return {
      raw: '',
      value: null,
      minVal: null,
      maxVal: null,
      unit: null,
      displayUnit: null,
      isRange: false,
      isControlOrInvalidText: false,
      isDurationOnly: false,
    };
  }

  const cleaned = toAsciiDigitsAndClean(raw);
  const lower = cleaned.toLowerCase();
  const unitInfo = detectUnitFromText(lower, options.catalogKey);

  if (unitInfo.isCorruptedUnit) {
    return {
      raw,
      value: null,
      minVal: null,
      maxVal: null,
      unit: 'invalid',
      displayUnit: null,
      isRange: false,
      isControlOrInvalidText: true,
      isDurationOnly: false,
    };
  }

  if (unitInfo.isDurationOnly) {
    return {
      raw,
      value: null,
      minVal: null,
      maxVal: null,
      unit: unitInfo.unit,
      displayUnit: null,
      isRange: false,
      isControlOrInvalidText: false,
      isDurationOnly: true,
    };
  }

  // Strip known textual unit words BEFORE checking control/qualitative prose so "30/4 درجه سانتیگراد" or "2 میلی گرم بر متر مکعب" parses cleanly
  const textWithoutUnitNoise = normalizeDecimalSlashes(
    cleaned
      .replace(/درجه\s*سانتی\s*گراد|سانتی\s*گراد|میلی\s*گرم\s*(?:بر|در)\s*متر\s*(?:مکعب|مکب)|میکرو\s*گرم\s*(?:بر|در)\s*متر\s*(?:مکعب|مکب)|میکرو\s*تسلا|میکروتسلا|میلی\s*تسلا|میلیتسلا|دسی\s*بل|دسیبل|لوکس/gi, ' ')
      .replace(/(?:mw\s*\/\s*cm\s*[2²]?|w\s*\/\s*m\s*[2²]|m\s*\/\s*s\s*[2²]|mg\s*\/\s*m\s*[34³]|(?:µg|μg|ug)\s*\/\s*m\s*[3³]|kv\s*\/\s*m|v\s*\/\s*m|msv\/yr|ppm|ppb|lux|lx|dba|db|c0|°c|c°|µt|μt|mt|ut)/gi, ' ')
  );

  // Extract all numbers (handles "دفاتر 55 دسی بل -کارگاه 74 دسی بل", "200_300", "0.9-1.3", "25.8-22.5", "32", "°C32")
  const matches = textWithoutUnitNoise.match(/\d+(?:\.\d+)?/g);
  if (!matches || matches.length === 0 || isControlOrQualitativeText(lower)) {
    // Special case: text like "دفاتر 55 دسی بل -کارگاه 74 دسی بل" or "روشنایی عمومی..."? No, "دفاتر 55 - کارگاه 74" is NOT in controlTokens!
    // What about "40-50" or "25.8-22.5"? Those have numbers and aren't in controlTokens!
    // What if a valid number is mixed with control prose like "89db ،استفاده از وسایل..."? Reject if prose dominates!
    const hasControlProse = isControlOrQualitativeText(lower);
    if (!matches || matches.length === 0 || hasControlProse) {
      return {
        raw,
        value: null,
        minVal: null,
        maxVal: null,
        unit: unitInfo.unit,
        displayUnit: unitInfo.displayUnit,
        isRange: false,
        isControlOrInvalidText: true,
        isDurationOnly: false,
      };
    }
  }

  // Notice "36.6 C0": "C0" was already stripped above, leaving just ["36.6"]!
  const nums = matches.map(Number).filter((n) => Number.isFinite(n));
  if (nums.length === 0) {
    return {
      raw,
      value: null,
      minVal: null,
      maxVal: null,
      unit: unitInfo.unit,
      displayUnit: unitInfo.displayUnit,
      isRange: false,
      isControlOrInvalidText: true,
      isDurationOnly: false,
    };
  }

  const minVal = Math.min(...nums);
  const maxVal = Math.max(...nums);
  const isRange = nums.length > 1;
  // Conservative bound:
  // - For standard hazards (noise, heat, chemical, radiation): worst case = MAX(measured), MIN(oel)
  // - For lighting (higher is better): handled by caller passing higherIsBetter
  const value = options.higherIsBetter ? minVal : maxVal;

  return {
    raw,
    value,
    minVal,
    maxVal,
    unit: unitInfo.unit,
    displayUnit: unitInfo.displayUnit,
    isRange,
    isControlOrInvalidText: false,
    isDurationOnly: false,
  };
}

function getUnitDimension(u: CanonicalUnit | null): string | null {
  if (!u) return null;
  if (u === 'db') return 'sound';
  if (u === 'degc') return 'temp';
  if (u === 'lux') return 'light';
  if (u === 'm_s2') return 'vib';
  if (u === 'ppm' || u === 'ppb') return 'gas_ratio';
  if (u === 'mg_m3' || u === 'ug_m3') return 'mass_conc';
  if (u === 't' || u === 'mt' || u === 'ut') return 'magnetic';
  if (u === 'v_m' || u === 'kv_m') return 'electric';
  if (u === 'w_m2' || u === 'mw_cm2') return 'irradiance';
  if (u === 'msv_yr') return 'dose';
  if (u === 'bare_ug') return 'bare_ug';
  return u;
}

function isExpectedUnitForCatalog(
  catalogKey: string | undefined,
  category: FiveHazardCategory,
  unit: CanonicalUnit | null
): boolean {
  if (!unit) return true; // Bare unit relies on peer or catalog unit
  if (unit === 'invalid' || unit === 'hr' || unit === 'min' || unit === 'bare_ug') return false;
  if (category === 'chemical') {
    return unit === 'ppm' || unit === 'ppb' || unit === 'mg_m3' || unit === 'ug_m3';
  }
  switch (catalogKey) {
    case 'phy_noise':
      return unit === 'db';
    case 'phy_wbgt':
      return unit === 'degc';
    case 'phy_lighting':
      return unit === 'lux';
    case 'phy_wbv':
    case 'phy_hav':
      return unit === 'm_s2';
    case 'phy_magnetic':
      return unit === 't' || unit === 'mt' || unit === 'ut';
    case 'phy_electric':
      // Note: some HSE forms write µT/mT for substation EMF rows under electric/magnetic; reject °C on phy_electric!
      return unit === 'v_m' || unit === 'kv_m' || unit === 't' || unit === 'mt' || unit === 'ut';
    case 'phy_uv':
    case 'phy_ir':
      return unit === 'w_m2' || unit === 'mw_cm2';
    case 'phy_xgamma':
      return unit === 'msv_yr';
    default:
      return true;
  }
}

export function convertUnitToTarget(
  val: number,
  fromUnit: CanonicalUnit | null,
  toUnit: CanonicalUnit | null
): number | null {
  if (!fromUnit || !toUnit || fromUnit === toUnit) return val;
  if (getUnitDimension(fromUnit) !== getUnitDimension(toUnit)) return null;

  // Gas ratio: ppb <-> ppm
  if (fromUnit === 'ppb' && toUnit === 'ppm') return val / 1000;
  if (fromUnit === 'ppm' && toUnit === 'ppb') return val * 1000;

  // Mass concentration: ug/m3 <-> mg/m3
  if (fromUnit === 'ug_m3' && toUnit === 'mg_m3') return val / 1000;
  if (fromUnit === 'mg_m3' && toUnit === 'ug_m3') return val * 1000;

  // Magnetic flux: uT <-> mT <-> T
  if (fromUnit === 'ut' && toUnit === 'mt') return val / 1000;
  if (fromUnit === 'mt' && toUnit === 'ut') return val * 1000;
  if (fromUnit === 'ut' && toUnit === 't') return val / 1_000_000;
  if (fromUnit === 'mt' && toUnit === 't') return val / 1000;
  if (fromUnit === 't' && toUnit === 'mt') return val * 1000;

  // Electric field: V/m <-> kV/m
  if (fromUnit === 'v_m' && toUnit === 'kv_m') return val / 1000;
  if (fromUnit === 'kv_m' && toUnit === 'v_m') return val * 1000;

  // Irradiance: mW/cm2 = 10 W/m2
  if (fromUnit === 'mw_cm2' && toUnit === 'w_m2') return val * 10;
  if (fromUnit === 'w_m2' && toUnit === 'mw_cm2') return val / 10;

  return val;
}

function isPlausibleOelForAgent(catalogKey: string | undefined, oelVal: number): boolean {
  if (!(oelVal > 0)) return false;
  switch (catalogKey) {
    case 'phy_noise':
      return oelVal >= 35 && oelVal <= 120; // Reject shifted duration/eval 1..3
    case 'phy_wbgt':
      return oelVal >= 15 && oelVal <= 45; // Reject shifted 1..3
    case 'phy_lighting':
      return oelVal >= 20 && oelVal <= 3000; // Reject shifted 1..3
    case 'phy_uv':
      return oelVal >= 0.001 && oelVal <= 50; // Note: 1 mW/cm2 IS valid for UV!
    case 'phy_ir':
      return oelVal >= 1 && oelVal <= 500;
    case 'chem_co':
      return oelVal >= 5; // Reject shifted 3
    default:
      return true;
  }
}

/**
 * Chapter 14 ER Tables (Dr. Jahangiri):
 * - Table 14-5: Chemical
 * - Table 14-11: Noise (including Office/Control Room <= 65 dB rule)
 * - Table 14-12: Vibration
 * - Table 14-13: WBGT Heat Stress
 * - Table 14-14: Inverted Lighting
 * - Table 14-15: Radiation & EMF
 */
export function computeChapter14ER(params: {
  category: FiveHazardCategory;
  catalogKey?: string;
  measured: number;
  oel: number;
}): { er: number; al: number | null } {
  const { category, catalogKey, measured, oel } = params;

  if (catalogKey === 'phy_noise') {
    if (oel <= 65) {
      // Office / Control Room Noise (Table 14-11 note)
      const er = measured < 65 ? 1 : measured <= 75 ? 4 : 5;
      return { er, al: 65 };
    }
    const al = Number((oel - 3).toFixed(2));
    let er = 1;
    if (measured > oel) er = 5;
    else if (measured >= al) er = 4;
    else if (measured >= al - 5) er = 3;
    else if (measured >= al - 15) er = 2;
    else er = 1;
    return { er, al };
  }

  if (catalogKey === 'phy_lighting') {
    // Inverted Lighting (Table 14-14): higher lux is better
    const ratio = measured / oel;
    const al = Number((oel * 0.75).toFixed(2));
    let er = 1;
    if (ratio >= 1.0) er = 1;
    else if (ratio >= 0.75) er = 2;
    else if (ratio >= 0.5) er = 3;
    else if (ratio >= 0.25) er = 4;
    else er = 5;
    return { er, al };
  }

  if (catalogKey === 'phy_wbgt') {
    // Thermal stress WBGT (Table 14-13)
    const diff = measured - oel;
    const al = Number((oel - 2).toFixed(2));
    let er = 1;
    if (diff > 2) er = 5;
    else if (diff > 0) er = 4;
    else if (diff >= -2) er = 3;
    else if (diff >= -5) er = 2;
    else er = 1;
    return { er, al };
  }

  if (catalogKey === 'phy_wbv' || catalogKey === 'phy_hav') {
    // Vibration (Table 14-12)
    const ratio = measured / oel;
    const al = Number((oel * 0.5).toFixed(4));
    let er = 1;
    if (ratio > 1.0) er = 5;
    else if (ratio >= 0.75) er = 4;
    else if (ratio >= 0.5) er = 3;
    else if (ratio >= 0.25) er = 2;
    else er = 1;
    return { er, al };
  }

  if (
    category === 'chemical' ||
    catalogKey === 'phy_uv' ||
    catalogKey === 'phy_ir' ||
    catalogKey === 'phy_xgamma' ||
    catalogKey === 'phy_magnetic' ||
    catalogKey === 'phy_electric'
  ) {
    // Chemical (Table 14-5) & Radiation / EMF (Table 14-15)
    const ratio = measured / oel;
    const al = Number((oel * 0.5).toFixed(4));
    let er = 1;
    if (ratio > 1.0) er = 5;
    else if (ratio >= 0.75) er = 4;
    else if (ratio >= 0.5) er = 3;
    else if (ratio >= 0.1) er = 2;
    else er = 1;
    return { er, al };
  }

  // Generic ratio fallback (still requires valid oel)
  const ratio = measured / oel;
  const al = Number((oel * 0.5).toFixed(4));
  const er = ratio > 1 ? 5 : ratio >= 0.75 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.1 ? 2 : 1;
  return { er, al };
}

function getCatalogHr(catalogKey?: string): number | null {
  if (!catalogKey) return null;
  const item = COHRA_EXPOSURE_CATALOG.find((c) => c.catalogKey === catalogKey);
  if (!item) return null;
  if (item.category === 'physical' || item.category === 'ergonomic') {
    return item.defaults.initialHR ?? null;
  }
  if (item.category === 'chemical') {
    return item.defaults.hr ?? null;
  }
  if (item.category === 'biological') {
    return item.defaults.severity ?? null;
  }
  return item.defaults.stressRiskRank ?? null;
}

function getCatalogDefaultsTriple(
  catalogKey: string | undefined,
  category: FiveHazardCategory
): { erDefault: number | null; hrDefault: number | null; scoreDefault: number | null } {
  const item = catalogKey
    ? COHRA_EXPOSURE_CATALOG.find((c) => c.catalogKey === catalogKey)
    : undefined;
  if (!item) {
    // Fallback generic default values previously generated by buildDefaultRowValues
    if (category === 'biological') return { erDefault: 2, hrDefault: 3, scoreDefault: 2 };
    if (category === 'psychosocial') return { erDefault: null, hrDefault: 3, scoreDefault: 3 };
    return { erDefault: 2, hrDefault: 3, scoreDefault: 3 };
  }
  if (item.category === 'physical' || item.category === 'ergonomic') {
    return {
      erDefault: item.defaults.initialER ?? null,
      hrDefault: item.defaults.initialHR ?? null,
      scoreDefault: item.defaults.initialRR ?? null,
    };
  }
  if (item.category === 'chemical') {
    return {
      erDefault: item.defaults.er ?? null,
      hrDefault: item.defaults.hr ?? null,
      scoreDefault: item.defaults.initialScore ?? null,
    };
  }
  if (item.category === 'biological') {
    return {
      erDefault: item.defaults.probability ?? null,
      hrDefault: item.defaults.severity ?? null,
      scoreDefault: item.defaults.bioInitialScore ?? null,
    };
  }
  return {
    erDefault: null,
    hrDefault: item.defaults.stressRiskRank ?? null,
    scoreDefault: item.defaults.stressUnfavorableScore ?? item.defaults.stressRiskRank ?? null,
  };
}

function aggregateExposuresConservatively(
  exposures: ReadonlyArray<ActivityExposureItem>,
  catalogKey: string | undefined,
  category: FiveHazardCategory
): { rawAmount: string | null; rawOel: string | null; rawUnit: string | null } {
  if (!exposures || exposures.length === 0) {
    return { rawAmount: null, rawOel: null, rawUnit: null };
  }
  if (exposures.length === 1) {
    const e = exposures[0];
    return {
      rawAmount: e.exposureAmount ?? null,
      rawOel: e.oelLimit ?? null,
      rawUnit: e.unit ?? null,
    };
  }

  const isLighting = catalogKey === 'phy_lighting';
  let bestPair: {
    rawAmount: string | null;
    rawOel: string | null;
    rawUnit: string | null;
    ratioScore: number;
  } | null = null;

  for (const e of exposures) {
    const amtParsed = parseMeasurementText(e.exposureAmount, {
      higherIsBetter: isLighting,
      catalogKey,
    });
    const oelParsed = parseMeasurementText(e.oelLimit, {
      higherIsBetter: !isLighting,
      catalogKey,
    });
    let score = -Infinity;
    if (amtParsed.value !== null && oelParsed.value !== null && oelParsed.value > 0) {
      const converted = convertUnitToTarget(
        amtParsed.value,
        amtParsed.unit ?? oelParsed.unit,
        oelParsed.unit ?? amtParsed.unit
      );
      if (converted !== null) {
        score = isLighting ? oelParsed.value / Math.max(converted, 0.0001) : converted / oelParsed.value;
      }
    } else if (amtParsed.value !== null) {
      score = -1000 + (isLighting ? -amtParsed.value : amtParsed.value);
    }
    if (!bestPair || score > bestPair.ratioScore) {
      bestPair = {
        rawAmount: e.exposureAmount ?? null,
        rawOel: e.oelLimit ?? null,
        rawUnit: e.unit ?? null,
        ratioScore: score,
      };
    }
  }

  return (
    bestPair ?? {
      rawAmount: exposures[0].exposureAmount ?? null,
      rawOel: exposures[0].oelLimit ?? null,
      rawUnit: exposures[0].unit ?? null,
    }
  );
}

/**
 * Pure COHRA calculator resolving real measurements from activity exposures
 * while preserving explicit manual user edits (`isManualAssessment`) and catalog defaults (`initial_*_default`).
 */
export function calculateRealCohraFactorAssessment(params: {
  category: FiveHazardCategory;
  agentName: string;
  catalogKey?: string;
  exposures?: ReadonlyArray<ActivityExposureItem>;
  savedValues?: CohraWorksheetRowValues | null;
}): CalculatedCohraAssessment {
  const { category, agentName, exposures = [], savedValues } = params;

  // Strict catalog re-verification (prevents legacy mis-matched keys like H2S->chem_h2so4 or n->psy_demands)
  const verifiedMatch = matchAgentToCatalog(category, agentName, []);
  const effectiveCatalogKey = verifiedMatch.catalogKey;
  const isGarbage = isGarbageOrControlAgentName(agentName);
  const isUnknownAgent = isGarbage || !effectiveCatalogKey;
  const defaultsTriple = getCatalogDefaultsTriple(effectiveCatalogKey, category);

  // Explicit manual assessment saved by a user in UI/API -> preserve exact manual values
  if (savedValues?.isManualAssessment) {
    let er: number | null = null;
    let hr: number | null = null;
    let score: number | null = null;
    let levelFa: CohraRiskLevel | 'ارزیابی‌نشده' = 'ارزیابی‌نشده';

    if (category === 'physical' || category === 'ergonomic') {
      er = savedValues.initialER ?? null;
      hr = savedValues.initialHR ?? null;
      score = savedValues.initialRR ?? (er && hr ? calcCohraRiskScoreAndLevel(er, hr).score : null);
    } else if (category === 'chemical') {
      er = savedValues.er ?? null;
      hr = savedValues.hr ?? null;
      score = savedValues.initialScore ?? (er && hr ? calcCohraRiskScoreAndLevel(er, hr).score : null);
    } else if (category === 'biological') {
      er = savedValues.probability ?? null;
      hr = savedValues.severity ?? null;
      score = savedValues.bioInitialScore ?? null;
    } else {
      hr = savedValues.stressRiskRank ?? null;
      score = savedValues.stressUnfavorableScore ?? savedValues.stressRiskRank ?? null;
    }

    const boundedRank =
      score !== null && Number.isFinite(score)
        ? (Math.min(5, Math.max(1, Math.round(score))) as 1 | 2 | 3 | 4 | 5)
        : null;
    if (boundedRank !== null) {
      levelFa = scoreToRiskLevel(boundedRank);
    }

    const fallbackParsedAmt = parseMeasurementText(savedValues.measuredExposure, {
      higherIsBetter: effectiveCatalogKey === 'phy_lighting',
      catalogKey: effectiveCatalogKey,
    });
    const fallbackParsedOel = parseMeasurementText(savedValues.oelTwa, {
      higherIsBetter: effectiveCatalogKey !== 'phy_lighting',
      catalogKey: effectiveCatalogKey,
    });

    const residualScoreVal =
      savedValues.residualRR ??
      savedValues.residualScore ??
      savedValues.bioResidualScore ??
      savedValues.stressResidualScore ??
      null;
    const residualLevelRank =
      residualScoreVal !== null && Number.isFinite(residualScoreVal)
        ? (Math.min(5, Math.max(1, Math.round(residualScoreVal))) as 1 | 2 | 3 | 4 | 5)
        : null;

    return {
      catalogKey: effectiveCatalogKey,
      isUnknownAgent,
      measuredValue: fallbackParsedAmt.value,
      measuredText: savedValues.measuredExposure?.trim() || null,
      oel: fallbackParsedOel.value,
      al: parseMeasurementText(savedValues.alTwa).value,
      unitOfMeasure: savedValues.unit?.trim() || fallbackParsedAmt.displayUnit || null,
      initialEr: er,
      initialHr: hr,
      initialScore: score,
      initialLevelRank: boundedRank,
      initialLevelFa: levelFa,
      levelSource: savedValues.levelSource || 'manual',
      levelBasis: savedValues.levelBasis?.trim() || 'ثبت/ویرایش دستی در کاربرگ COHRA',
      initialErDefault: defaultsTriple.erDefault,
      initialHrDefault: defaultsTriple.hrDefault,
      initialScoreDefault: defaultsTriple.scoreDefault,
      residualEr: savedValues.residualER ?? savedValues.residualProbability ?? null,
      residualHr: savedValues.residualHR ?? savedValues.residualSeverity ?? null,
      residualScore: residualScoreVal,
      residualLevelRank,
    };
  }

  // Ergonomic, Biological, Psychosocial without real measurement or manual completion -> unassessed in DB, keep catalog defaults for reference
  if (category === 'ergonomic' || category === 'biological' || category === 'psychosocial') {
    return {
      catalogKey: effectiveCatalogKey,
      isUnknownAgent,
      measuredValue: null,
      measuredText: null,
      oel: null,
      al: null,
      unitOfMeasure: null,
      initialEr: null,
      initialHr: null,
      initialScore: null,
      initialLevelRank: null,
      initialLevelFa: 'ارزیابی‌نشده',
      levelSource: 'catalog_default',
      levelBasis: isGarbage
        ? 'نام عامل نامعتبر/نامشخص (نیازمند اصلاح)'
        : 'پیش‌فرض، نیازمند تکمیل کاربرگ',
      initialErDefault: defaultsTriple.erDefault,
      initialHrDefault: defaultsTriple.hrDefault,
      initialScoreDefault: defaultsTriple.scoreDefault,
      residualEr: null,
      residualHr: null,
      residualScore: null,
      residualLevelRank: null,
    };
  }

  // Physical & Chemical: calculate strictly from exposure_activity_exposures
  const { rawAmount, rawOel, rawUnit } = aggregateExposuresConservatively(
    exposures,
    effectiveCatalogKey,
    category
  );

  const isLighting = effectiveCatalogKey === 'phy_lighting';
  const catalogUnitStr =
    rawUnit ||
    (effectiveCatalogKey
      ? COHRA_EXPOSURE_CATALOG.find((c) => c.catalogKey === effectiveCatalogKey)?.unit
      : undefined) ||
    null;

  // Lighting OEL like "200_300" means minimum standard 200..300 (treat lower bound 200 or upper 300: wait - 200..300 lux range in Iran OEL -> use minVal=200 or maxVal=300; let's use minVal for lighting OEL range, maxVal for measured if range? Wait: for lighting exposure "200-500" vs "200", higherIsBetter=true uses minVal=200! And for OEL "200_300" vs "327", minVal=200 gives >=1, maxVal=300 ALSO gives >=1!).
  const amtParsed = parseMeasurementText(rawAmount, {
    higherIsBetter: isLighting,
    catalogKey: effectiveCatalogKey,
  });
  const oelParsed = parseMeasurementText(rawOel, {
    higherIsBetter: !isLighting,
    catalogKey: effectiveCatalogKey,
  });

  const measuredText = rawAmount?.trim() || null;

  // Missing or invalid measurement / control prose / duration-only
  if (amtParsed.isControlOrInvalidText || amtParsed.isDurationOnly || amtParsed.value === null) {
    return {
      catalogKey: effectiveCatalogKey,
      isUnknownAgent,
      measuredValue: null,
      measuredText,
      oel: oelParsed.value !== null && isPlausibleOelForAgent(effectiveCatalogKey, oelParsed.value) ? oelParsed.value : null,
      al: null,
      unitOfMeasure: oelParsed.displayUnit || catalogUnitStr,
      initialEr: null,
      initialHr: null,
      initialScore: null,
      initialLevelRank: null,
      initialLevelFa: 'ارزیابی‌نشده',
      levelSource: 'catalog_default',
      levelBasis: isGarbage
        ? 'نام عامل نامعتبر/نامشخص'
        : amtParsed.isDurationOnly
        ? 'مدت زمان به جای مقدار مواجهه ثبت شده است'
        : amtParsed.isControlOrInvalidText
        ? 'متن کنترلی یا مقدار نامعتبر در ستون مواجهه'
        : 'فاقد مقدار اندازه‌گیری معتبر',
      initialErDefault: defaultsTriple.erDefault,
      initialHrDefault: defaultsTriple.hrDefault,
      initialScoreDefault: defaultsTriple.scoreDefault,
      residualEr: null,
      residualHr: null,
      residualScore: null,
      residualLevelRank: null,
    };
  }

  // Zero measured without a valid OEL (e.g. "0" noise or "0" gamma with empty OEL)
  if (amtParsed.value === 0 && (oelParsed.value === null || oelParsed.value <= 0)) {
    return {
      catalogKey: effectiveCatalogKey,
      isUnknownAgent,
      measuredValue: null,
      measuredText,
      oel: null,
      al: null,
      unitOfMeasure: amtParsed.displayUnit || catalogUnitStr,
      initialEr: null,
      initialHr: null,
      initialScore: null,
      initialLevelRank: null,
      initialLevelFa: 'ارزیابی‌نشده',
      levelSource: 'catalog_default',
      levelBasis: 'مقدار صفر بدون حد مجاز (OEL) معتبر',
      initialErDefault: defaultsTriple.erDefault,
      initialHrDefault: defaultsTriple.hrDefault,
      initialScoreDefault: defaultsTriple.scoreDefault,
      residualEr: null,
      residualHr: null,
      residualScore: null,
      residualLevelRank: null,
    };
  }

  // Missing or implausible OEL
  if (
    oelParsed.isControlOrInvalidText ||
    oelParsed.isDurationOnly ||
    oelParsed.value === null ||
    !isPlausibleOelForAgent(effectiveCatalogKey, oelParsed.value)
  ) {
    return {
      catalogKey: effectiveCatalogKey,
      isUnknownAgent,
      measuredValue: amtParsed.value,
      measuredText,
      oel: null,
      al: null,
      unitOfMeasure: amtParsed.displayUnit || catalogUnitStr,
      initialEr: null,
      initialHr: null,
      initialScore: null,
      initialLevelRank: null,
      initialLevelFa: 'ارزیابی‌نشده',
      levelSource: 'catalog_default',
      levelBasis: 'فاقد حد مجاز (OEL) معتبر',
      initialErDefault: defaultsTriple.erDefault,
      initialHrDefault: defaultsTriple.hrDefault,
      initialScoreDefault: defaultsTriple.scoreDefault,
      residualEr: null,
      residualHr: null,
      residualScore: null,
      residualLevelRank: null,
    };
  }

  // Unit compatibility check against agent type and between measured & OEL
  if (
    !isExpectedUnitForCatalog(effectiveCatalogKey, category, amtParsed.unit) ||
    !isExpectedUnitForCatalog(effectiveCatalogKey, category, oelParsed.unit)
  ) {
    return {
      catalogKey: effectiveCatalogKey,
      isUnknownAgent,
      measuredValue: amtParsed.value,
      measuredText,
      oel: oelParsed.value,
      al: null,
      unitOfMeasure: oelParsed.displayUnit || amtParsed.displayUnit || catalogUnitStr,
      initialEr: null,
      initialHr: null,
      initialScore: null,
      initialLevelRank: null,
      initialLevelFa: 'ارزیابی‌نشده',
      levelSource: 'catalog_default',
      levelBasis: `ناسازگاری یا نامعتبر بودن واحد (${amtParsed.displayUnit || 'نامشخص'} در برابر ${oelParsed.displayUnit || catalogUnitStr || 'نامشخص'})`,
      initialErDefault: defaultsTriple.erDefault,
      initialHrDefault: defaultsTriple.hrDefault,
      initialScoreDefault: defaultsTriple.scoreDefault,
      residualEr: null,
      residualHr: null,
      residualScore: null,
      residualLevelRank: null,
    };
  }

  const targetUnit = oelParsed.unit ?? amtParsed.unit;
  let normalizedMeasured = amtParsed.value;
  if (amtParsed.unit && targetUnit && amtParsed.unit !== targetUnit) {
    const converted = convertUnitToTarget(amtParsed.value, amtParsed.unit, targetUnit);
    if (converted === null) {
      return {
        catalogKey: effectiveCatalogKey,
        isUnknownAgent,
        measuredValue: amtParsed.value,
        measuredText,
        oel: oelParsed.value,
        al: null,
        unitOfMeasure: oelParsed.displayUnit || amtParsed.displayUnit || catalogUnitStr,
        initialEr: null,
        initialHr: null,
        initialScore: null,
        initialLevelRank: null,
        initialLevelFa: 'ارزیابی‌نشده',
        levelSource: 'catalog_default',
        levelBasis: `ناسازگاری واحد (${amtParsed.displayUnit} در برابر ${oelParsed.displayUnit})`,
        initialErDefault: defaultsTriple.erDefault,
        initialHrDefault: defaultsTriple.hrDefault,
        initialScoreDefault: defaultsTriple.scoreDefault,
        residualEr: null,
        residualHr: null,
        residualScore: null,
        residualLevelRank: null,
      };
    }
    normalizedMeasured = converted;
  }

  const normalizedOel = oelParsed.value;
  const displayUnit = oelParsed.displayUnit || amtParsed.displayUnit || catalogUnitStr || '';
  const { er, al } = computeChapter14ER({
    category,
    catalogKey: effectiveCatalogKey,
    measured: normalizedMeasured,
    oel: normalizedOel,
  });

  // HR ONLY from matched catalog item (never invent HR for uncataloged agents!)
  const hr = getCatalogHr(effectiveCatalogKey);
  if (hr === null) {
    return {
      catalogKey: effectiveCatalogKey,
      isUnknownAgent: true,
      measuredValue: Number(normalizedMeasured.toFixed(4)),
      measuredText,
      oel: Number(normalizedOel.toFixed(4)),
      al,
      unitOfMeasure: displayUnit || null,
      initialEr: er,
      initialHr: null,
      initialScore: null,
      initialLevelRank: null,
      initialLevelFa: 'ارزیابی‌نشده',
      levelSource: 'catalog_default',
      levelBasis: `عامل فاقد کلید کاتالوگ (HR نامشخص) — ER=${formatFaNumberInline(er)} (${formatFaNumberInline(normalizedMeasured)} در برابر ${formatFaNumberInline(normalizedOel)}${displayUnit ? ' ' + displayUnit : ''})`,
      initialErDefault: null,
      initialHrDefault: null,
      initialScoreDefault: null,
      residualEr: null,
      residualHr: null,
      residualScore: null,
      residualLevelRank: null,
    };
  }

  const { score, level } = calcCohraRiskScoreAndLevel(er, hr);
  const rank = score as 1 | 2 | 3 | 4 | 5;
  const unitSuffix = displayUnit ? ` ${displayUnit}` : '';
  const levelBasis =
    effectiveCatalogKey === 'phy_noise' && normalizedOel <= 65
      ? `${formatFaNumberInline(normalizedMeasured)} در برابر ${formatFaNumberInline(normalizedOel)}${unitSuffix} (اداری)`
      : `${formatFaNumberInline(normalizedMeasured)} در برابر ${formatFaNumberInline(normalizedOel)}${unitSuffix}`;

  return {
    catalogKey: effectiveCatalogKey,
    isUnknownAgent: false,
    measuredValue: Number(normalizedMeasured.toFixed(4)),
    measuredText,
    oel: Number(normalizedOel.toFixed(4)),
    al,
    unitOfMeasure: displayUnit || null,
    initialEr: er,
    initialHr: hr,
    initialScore: score,
    initialLevelRank: rank,
    initialLevelFa: level,
    levelSource: 'measured',
    levelBasis,
    initialErDefault: defaultsTriple.erDefault,
    initialHrDefault: defaultsTriple.hrDefault,
    initialScoreDefault: defaultsTriple.scoreDefault,
    residualEr: null,
    residualHr: null,
    residualScore: null,
    residualLevelRank: null,
  };
}
