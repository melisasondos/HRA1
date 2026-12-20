import { parseMeasurementText, toAsciiDigitsAndClean } from './cohraExposureCalculator.ts';

export type UnitUniquenessStatus = 'unanimous' | 'conflict' | 'no_unit';
export type UnitlessGroupCode = 'الف' | 'ب' | 'ج';
export type OfficialComparisonGroup =
  | 'منتظر_فایل_فهرست_رسمی'
  | 'هم_خوان'
  | 'فقط_واحد_ناقص_یا_غلط'
  | 'مقدار_متفاوت_از_فهرست_رسمی'
  | 'در_فهرست_رسمی_نیست';

export interface ExposureAuditInputRow {
  id: string;
  category: string;
  catalogKey: string | null;
  agentName: string;
  normalizedAgentName: string;
  exposureAmount: string | null;
  oelLimit: string | null;
  unitOfMeasure: string | null;
  exposureDurationText: string | null;
  complexName: string;
  unitName: string;
  jobTitle: string;
}

export interface OfficialOelRow {
  substanceName: string;
  originalName: string | null;
  aliases: string[];
  casNumber: string | null;
  twa: number | null;
  stel: number | null;
  ceiling: number | null;
  unit: string | null;
  editionYear: string | null;
  notes: string | null;
}

export interface SubstanceOelVariantCount {
  oelValue: number | null;
  oelRawLabel: string;
  unit: string | null;
  count: number;
}

export interface SubstanceUnitCount {
  unit: string;
  count: number;
}

export interface SubstanceOelSummaryRow {
  substanceName: string;
  category: 'physical' | 'chemical';
  isPhysicalFixedUnit: boolean;
  fixedPhysicalUnit: string | null;
  variableOelNotConflict: boolean;
  aliasesFound: string[];
  totalRows: number;
  numericOelRows: number;
  numericMeasuredRows: number;
  measuredMissingUnitRows: number;
  oelMissingUnitRows: number;
  eitherMissingUnitRows: number;
  oelVariants: SubstanceOelVariantCount[];
  oelUnits: SubstanceUnitCount[];
  measuredUnits: SubstanceUnitCount[];
  unitUniqueness: UnitUniquenessStatus;
  hasValueConflict: boolean;
  distinctNumericOels: number[];
  officialStatus: OfficialComparisonGroup;
  officialTwa: number | null;
  officialStel: number | null;
  officialUnit: string | null;
  notes: string[];
}

export interface SuspiciousSampleItem {
  exposureId: string;
  complexName: string;
  unitName: string;
  jobTitle: string;
  agentName: string;
  measuredRaw: string | null;
  oelRaw: string | null;
  unitCol: string | null;
}

export interface SuspiciousFindingGroup {
  issueCode: string;
  titleFa: string;
  substanceName: string;
  rowCount: number;
  samples: SuspiciousSampleItem[];
  recommendationNote: string;
}

export interface UnitlessSubstanceBreakdown {
  group: UnitlessGroupCode;
  substanceName: string;
  category: 'physical' | 'chemical';
  totalRows: number;
  missingMeasuredUnitRows: number;
  missingOelUnitRows: number;
  eitherMissingUnitRows: number;
  observedUnits: string[];
  observedOelValues: string[];
  proposedUnitForReview: string | null;
  reason: string;
  sample: SuspiciousSampleItem | null;
}

export interface OfficialComparisonRow {
  substanceName: string;
  comparisonGroup: OfficialComparisonGroup;
  dbUnitSummary: string;
  dbOelValues: string;
  officialTwa: number | null;
  officialStel: number | null;
  officialCeiling: number | null;
  officialUnit: string | null;
  totalRows: number;
  note: string;
}

export interface OelAuditStage2And3Report {
  oelOfficialRowCount: number;
  oelOfficialStatusMessage: string;
  totalPhysicalChemicalRows: number;
  substanceCount: number;
  substanceSummary: SubstanceOelSummaryRow[];
  suspiciousFindings: SuspiciousFindingGroup[];
  unitlessTotals: {
    groupA: number;
    groupB: number;
    groupC: number;
    totalEitherMissingUnitRows: number;
    totalMissingMeasuredUnitRows: number;
    totalMissingOelUnitRows: number;
  };
  unitlessBySubstance: UnitlessSubstanceBreakdown[];
  officialComparison: OfficialComparisonRow[];
  csv: string;
}

interface SubstanceRule {
  substanceName: string;
  category: 'physical' | 'chemical';
  fixedPhysicalUnit?: string;
  variableOelExpected?: boolean;
  match: (normLower: string, catalogKey: string | null) => boolean;
}

function cleanAgentForMatching(raw: string): string {
  return toAsciiDigitsAndClean(raw)
    .toLowerCase()
    .replace(/[()]/g, ' ')
    .replace(/عوامل زیان آور شیمیایی/g, ' ')
    .replace(/[،,;؛]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const SUBSTANCE_RULES: readonly SubstanceRule[] = [
  // Physical fixed-unit agents
  {
    substanceName: 'صدا',
    category: 'physical',
    fixedPhysicalUnit: 'dB',
    variableOelExpected: true,
    match: (n, ck) => ck === 'phy_noise' || n === 'صدا',
  },
  {
    substanceName: 'استرس حرارتی',
    category: 'physical',
    fixedPhysicalUnit: '°C',
    variableOelExpected: true,
    match: (n, ck) => ck === 'phy_wbgt' || n === 'استرس حرارتی',
  },
  {
    substanceName: 'روشنایی',
    category: 'physical',
    fixedPhysicalUnit: 'lux',
    variableOelExpected: true,
    match: (n, ck) => ck === 'phy_lighting' || n === 'روشنایی' || n === 'روشنایی نامناسب',
  },
  {
    substanceName: 'ارتعاش',
    category: 'physical',
    fixedPhysicalUnit: 'm/s²',
    variableOelExpected: true, // WBV 0.87 vs HAV 5/12
    match: (n, ck) => ck === 'phy_wbv' || ck === 'phy_hav' || n.startsWith('ارتعاش'),
  },
  {
    substanceName: 'پرتوهای مادون قرمز (IR)',
    category: 'physical',
    fixedPhysicalUnit: 'mW/cm²',
    match: (n, ck) => ck === 'phy_ir' || n.includes('مادون قرمز'),
  },
  {
    substanceName: 'پرتوهای ماوراءبنفش (UV)',
    category: 'physical',
    fixedPhysicalUnit: 'mW/cm²',
    match: (n, ck) => ck === 'phy_uv' || n.includes('ماوراءبنفش') || n.includes('ماورای بنفش'),
  },
  {
    substanceName: 'میدانهای الکترومغناطیسی (EMF - مغناطیسی)',
    category: 'physical',
    fixedPhysicalUnit: 'mT',
    match: (n, ck) => ck === 'phy_magnetic' || n.includes('مغناطیسی'),
  },
  {
    substanceName: 'میدانهای الکترومغناطیسی (EMF - الکتریکی)',
    category: 'physical',
    fixedPhysicalUnit: 'mT',
    match: (n, ck) => ck === 'phy_electric' || n.includes('الکتریکی'),
  },
  {
    substanceName: 'پرتوهای یونیزان (اشعه X و گاما)',
    category: 'physical',
    fixedPhysicalUnit: 'mSv/yr',
    match: (n, ck) => ck === 'phy_xgamma' || n.includes('اشعه گاما') || n.includes('یونیزه'),
  },

  // Chemical substances (substance-level, NEVER merged into broad category buckets)
  {
    substanceName: 'اسید سولفوریک (H2SO4)',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_h2so4' || n.includes('سولفوریک') || n === 'h2so4',
  },
  {
    substanceName: 'اسید کلریدریک (HCl)',
    category: 'chemical',
    match: (n, ck) =>
      ck === 'chem_hcl' || n.includes('کلریدریک') || n === 'hcl' || n.includes('جوهر نمک'),
  },
  {
    substanceName: 'اسید استیک (Acetic Acid)',
    category: 'chemical',
    match: (n) => n === 'acetic acid' || n.includes('اسید استیک'),
  },
  {
    substanceName: 'اسید نیتریک (HNO3)',
    category: 'chemical',
    match: (n) => n === 'hno3' || n.includes('اسید نیتریک'),
  },
  {
    substanceName: 'آمونیاک (NH3)',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_ammonia' || n === 'nh3' || n.includes('امونیاک') || n.includes('آمونیاک'),
  },
  {
    substanceName: 'مورفولین',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_morpholine' || n.includes('مورفولین') || n.includes('مورفلین'),
  },
  {
    substanceName: 'سیکلوهگزیل آمین',
    category: 'chemical',
    match: (n, ck) =>
      ck === 'chem_cyclohexylamine' ||
      n.includes('سیکلو هگزیل') ||
      n.includes('سیکلوهگزیل') ||
      n.includes('سیکو هگزیل'),
  },
  {
    substanceName: 'سود سوزآور (NaOH)',
    category: 'chemical',
    match: (n, ck) =>
      ck === 'chem_naoh' || n.includes('سود سوز') || n === 'سود' || n.includes('naoh'),
  },
  {
    substanceName: 'آب ژاول (هیپوکلریت سدیم)',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_naocl' || n.includes('ژاول'),
  },
  {
    substanceName: 'کلر (Cl2)',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_cl2' || n === 'cl' || n === 'cl2' || n === 'کلر',
  },
  {
    substanceName: 'سولفید هیدروژن (H2S)',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_h2s' || n === 'h2s' || n.includes('سولفید هیدروژن'),
  },
  {
    substanceName: '۱،۳-بوتادین (1,3-Butadiene)',
    category: 'chemical',
    match: (n) => n.includes('butadiene') || n.includes('بوتادین'),
  },
  {
    substanceName: 'بنزن',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_benzene' || n === 'بنزن',
  },
  {
    substanceName: 'تولوئن',
    category: 'chemical',
    match: (n) => n === 'تولوئن' || n === 'toluene',
  },
  {
    substanceName: 'اتیل بنزن',
    category: 'chemical',
    match: (n) => n === 'اتیل بنزن' || n === 'ethylbenzene',
  },
  {
    substanceName: 'زایلین',
    category: 'chemical',
    match: (n) => n === 'زایلین' || n === 'زایلن' || n === 'xylene',
  },
  {
    substanceName: 'استایرن',
    category: 'chemical',
    match: (n) => n === 'styrene' || n === 'استایرن',
  },
  {
    substanceName: 'اتیلن',
    category: 'chemical',
    match: (n) => n === 'اتیلن' || n === 'ethylene',
  },
  {
    substanceName: 'اتیلن دی کلراید (EDC)',
    category: 'chemical',
    match: (n) => n.includes('اتیلن دی کلراید'),
  },
  {
    substanceName: 'متانول',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_methanol' || n === 'متانول' || n === 'methanol',
  },
  {
    substanceName: 'اتانول',
    category: 'chemical',
    match: (n) => n === 'اتانول' || n === 'ethanol',
  },
  {
    substanceName: 'استون',
    category: 'chemical',
    match: (n) => n === 'استون' || n === 'acetone',
  },
  {
    substanceName: 'ان-هگزان (n-Hexane)',
    category: 'chemical',
    match: (n) => n === 'هگزان' || n === 'n-hexane' || n === 'n hexane',
  },
  {
    substanceName: 'ان-هپتان (n-Heptane)',
    category: 'chemical',
    match: (n) => n === 'n-heptane' || n === 'ان- هپتان' || n === 'ان هپتان',
  },
  {
    substanceName: 'پنتان (n-Pentane)',
    category: 'chemical',
    match: (n) => n === 'n-pentane' || n === 'پنتان',
  },
  {
    substanceName: 'پروپیلن',
    category: 'chemical',
    match: (n) => n === 'پروپیلن',
  },
  {
    substanceName: 'پروپان',
    category: 'chemical',
    match: (n) => n === 'پروپان',
  },
  {
    substanceName: 'بوتان',
    category: 'chemical',
    match: (n) => n === 'بوتان',
  },
  {
    substanceName: 'ال پی جی (LPG)',
    category: 'chemical',
    match: (n) => n === 'ال پی جی' || n === 'lpg',
  },
  {
    substanceName: 'LMP',
    category: 'chemical',
    match: (n) => n === 'lmp',
  },
  {
    substanceName: 'فرمالدهید',
    category: 'chemical',
    match: (n) => n === 'formaldehyde' || n === 'فرمالدهید',
  },
  {
    substanceName: 'تتراکلرید کربن',
    category: 'chemical',
    match: (n) => n === 'carbon tetrachloride' || n.includes('تتراکلرید کربن'),
  },
  {
    substanceName: 'فنول',
    category: 'chemical',
    match: (n) => n === 'فنول' || n === 'phenol',
  },
  {
    substanceName: 'پیریدین',
    category: 'chemical',
    match: (n) => n === 'pyridine' || n === 'پیریدین',
  },
  {
    substanceName: 'نفتالین',
    category: 'chemical',
    match: (n) => n === 'نفتالین' || n === 'naphthalene',
  },
  {
    substanceName: 'بنزین',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_gasoline' || n === 'بنزین',
  },
  {
    substanceName: 'منوکسید کربن (CO)',
    category: 'chemical',
    match: (n, ck) => ck === 'chem_co' || n === 'co',
  },
  {
    substanceName: 'مونوکسید نیتروژن (NO)',
    category: 'chemical',
    match: (n) => n === 'no',
  },
  {
    substanceName: 'منگنز (Mn)',
    category: 'chemical',
    match: (n) => n === 'mn',
  },
  {
    substanceName: 'آهن (Fe)',
    category: 'chemical',
    match: (n) => n === 'fe',
  },
  {
    substanceName: 'روی (Zn)',
    category: 'chemical',
    match: (n) => n === 'zn',
  },
  {
    substanceName: 'گرد و غبار کلی',
    category: 'chemical',
    match: (n) =>
      n === 'گردوغبار کلی' ||
      n === 'گردوغبارکلی' ||
      n === 'گرد و غبار عمومی' ||
      n === 'گرد و غبار' ||
      n === 'گردو غبار',
  },
  {
    substanceName: 'گرد و غبار پلیمری',
    category: 'chemical',
    match: (n) => n.includes('گردوغبار') && n.includes('پلیمری'),
  },
  {
    substanceName: 'گرد و غبار چوب',
    category: 'chemical',
    match: (n) => n.includes('گردوغبار') && n.includes('چوب'),
  },
  {
    substanceName: 'فیوم و گازهای جوشکاری',
    category: 'chemical',
    match: (n) => n === 'فیوم' || n.includes('فیوم جوشک') || n.includes('گازهای جوشکاری'),
  },
  {
    substanceName: 'ایزوسیانات',
    category: 'chemical',
    match: (n) => n.includes('ایزوسیانات'),
  },
  {
    substanceName: 'اسپری CRC',
    category: 'chemical',
    match: (n) => n.includes('اسپری crc'),
  },
  {
    substanceName: 'اسپری WD40',
    category: 'chemical',
    match: (n) => n.includes('wd40'),
  },
  {
    substanceName: 'آب و صابون / شوینده‌ها',
    category: 'chemical',
    match: (n) => n === 'آب صابون' || n === 'آب و صابون' || n === 'شوینده ها' || n === 'پودر رخشا',
  },
];

export function normalizeSubstanceIdentity(row: {
  category: string;
  catalogKey: string | null;
  agentName: string;
}): {
  substanceName: string;
  category: 'physical' | 'chemical';
  fixedPhysicalUnit: string | null;
  variableOelExpected: boolean;
  isControlGarbageName: boolean;
  categoryMisclassified: boolean;
} {
  const cleaned = cleanAgentForMatching(row.agentName);

  if (cleaned.startsWith('استفاده از ماسک')) {
    return {
      substanceName: 'ردیف‌های متنی نامعتبر (عبارت PPE در ستون عامل)',
      category: 'chemical',
      fixedPhysicalUnit: null,
      variableOelExpected: false,
      isControlGarbageName: true,
      categoryMisclassified: false,
    };
  }

  for (const rule of SUBSTANCE_RULES) {
    if (rule.match(cleaned, row.catalogKey)) {
      return {
        substanceName: rule.substanceName,
        category: rule.category,
        fixedPhysicalUnit: rule.fixedPhysicalUnit ?? null,
        variableOelExpected: Boolean(rule.variableOelExpected),
        isControlGarbageName: false,
        categoryMisclassified: row.category !== rule.category,
      };
    }
  }

  return {
    substanceName: row.agentName.trim(),
    category: row.category === 'physical' ? 'physical' : 'chemical',
    fixedPhysicalUnit: null,
    variableOelExpected: false,
    isControlGarbageName: false,
    categoryMisclassified: false,
  };
}

function normalizeDisplayUnitLabel(unit: string | null): string | null {
  if (!unit) return null;
  const u = unit.trim();
  if (!u) return null;
  if (u === 'Lux' || u.toLowerCase() === 'lux') return 'lux';
  return u;
}

function parseExposureFieldUnit(
  rawText: string | null,
  unitCol: string | null,
  catalogKey: string | null
): {
  numericVal: number | null;
  unitLabel: string | null;
  isNumericNoUnit: boolean;
  isControlOrInvalid: boolean;
  isDurationOnly: boolean;
  isCorruptedRawUnit: boolean;
} {
  const raw = String(rawText ?? '').trim();
  const parsed = parseMeasurementText(raw, { catalogKey: catalogKey ?? undefined });
  const explicitColUnit = normalizeDisplayUnitLabel(unitCol);
  const parsedUnit = normalizeDisplayUnitLabel(parsed.displayUnit);
  const unitLabel = parsedUnit ?? explicitColUnit ?? null;
  const isCorruptedRawUnit = parsed.unit === 'invalid';
  const numericVal =
    parsed.value !== null && !parsed.isControlOrInvalidText && !parsed.isDurationOnly
      ? Number(parsed.value)
      : null;

  return {
    numericVal,
    unitLabel,
    isNumericNoUnit: numericVal !== null && unitLabel === null,
    isControlOrInvalid: parsed.isControlOrInvalidText,
    isDurationOnly: parsed.isDurationOnly,
    isCorruptedRawUnit,
  };
}

function toSampleItem(r: ExposureAuditInputRow): SuspiciousSampleItem {
  return {
    exposureId: r.id,
    complexName: r.complexName,
    unitName: r.unitName,
    jobTitle: r.jobTitle,
    agentName: r.agentName,
    measuredRaw: r.exposureAmount,
    oelRaw: r.oelLimit,
    unitCol: r.unitOfMeasure,
  };
}

function escapeCsvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

export function buildOelAuditStage2And3Report(input: {
  exposures: ReadonlyArray<ExposureAuditInputRow>;
  officialRows: ReadonlyArray<OfficialOelRow>;
}): OelAuditStage2And3Report {
  const physChemRows = input.exposures.filter(
    (r) => r.category === 'physical' || r.category === 'chemical'
  );

  const officialBySubstance = new Map<string, OfficialOelRow>();
  for (const off of input.officialRows) {
    officialBySubstance.set(off.substanceName.trim().toLowerCase(), off);
    for (const al of off.aliases) {
      officialBySubstance.set(al.trim().toLowerCase(), off);
    }
  }

  interface ParsedRowWrap {
    row: ExposureAuditInputRow;
    identity: ReturnType<typeof normalizeSubstanceIdentity>;
    meas: ReturnType<typeof parseExposureFieldUnit>;
    oel: ReturnType<typeof parseExposureFieldUnit>;
  }

  const wrapped: ParsedRowWrap[] = physChemRows.map((row) => ({
    row,
    identity: normalizeSubstanceIdentity(row),
    meas: parseExposureFieldUnit(row.exposureAmount, row.unitOfMeasure, row.catalogKey),
    oel: parseExposureFieldUnit(row.oelLimit, row.unitOfMeasure, row.catalogKey),
  }));

  // Stage 2: Group by normalized substanceName
  const bySubstance = new Map<string, ParsedRowWrap[]>();
  for (const w of wrapped) {
    const arr = bySubstance.get(w.identity.substanceName) ?? [];
    arr.push(w);
    bySubstance.set(w.identity.substanceName, arr);
  }

  const substanceSummary: SubstanceOelSummaryRow[] = [];

  for (const [substanceName, list] of bySubstance.entries()) {
    const first = list[0];
    const aliasesSet = new Set<string>();
    const oelVariantMap = new Map<string, SubstanceOelVariantCount>();
    const oelUnitCounts = new Map<string, number>();
    const measUnitCounts = new Map<string, number>();
    const distinctOelNums = new Set<number>();
    const notes: string[] = [];

    let numericOelRows = 0;
    let numericMeasuredRows = 0;
    let measuredMissingUnitRows = 0;
    let oelMissingUnitRows = 0;
    let eitherMissingUnitRows = 0;
    let misclassifiedCount = 0;

    for (const w of list) {
      aliasesSet.add(w.row.agentName);
      if (w.identity.categoryMisclassified) misclassifiedCount += 1;

      if (w.meas.numericVal !== null) {
        numericMeasuredRows += 1;
        if (w.meas.unitLabel) {
          measUnitCounts.set(w.meas.unitLabel, (measUnitCounts.get(w.meas.unitLabel) ?? 0) + 1);
        } else {
          measuredMissingUnitRows += 1;
        }
      }

      if (w.oel.numericVal !== null) {
        numericOelRows += 1;
        distinctOelNums.add(w.oel.numericVal);
        if (w.oel.unitLabel) {
          oelUnitCounts.set(w.oel.unitLabel, (oelUnitCounts.get(w.oel.unitLabel) ?? 0) + 1);
        } else {
          oelMissingUnitRows += 1;
        }

        const key = `${w.oel.numericVal}::${w.oel.unitLabel ?? ''}`;
        const existing = oelVariantMap.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          oelVariantMap.set(key, {
            oelValue: w.oel.numericVal,
            oelRawLabel: String(w.oel.numericVal),
            unit: w.oel.unitLabel,
            count: 1,
          });
        }
      }

      if (w.meas.isNumericNoUnit || w.oel.isNumericNoUnit) {
        eitherMissingUnitRows += 1;
      }
    }

    const oelUnits = Array.from(oelUnitCounts.entries())
      .map(([unit, count]) => ({ unit, count }))
      .sort((a, b) => b.count - a.count);
    const measuredUnits = Array.from(measUnitCounts.entries())
      .map(([unit, count]) => ({ unit, count }))
      .sort((a, b) => b.count - a.count);

    // Combine explicit units observed across oel + measured for uniqueness check
    const allObservedExplicitUnits = new Set<string>([
      ...oelUnits.map((u) => u.unit),
      ...measuredUnits.map((u) => u.unit),
    ]);

    let unitUniqueness: UnitUniquenessStatus;
    if (first.identity.fixedPhysicalUnit) {
      // Physical agents have fixed unit; conflict only if a non-matching explicit unit like °C appears on EMF
      const wrongUnits = Array.from(allObservedExplicitUnits).filter(
        (u) => u.toLowerCase() !== first.identity.fixedPhysicalUnit!.toLowerCase()
      );
      if (wrongUnits.length > 0) {
        unitUniqueness = 'conflict';
        notes.push(`واحد غیرمرتبط با عامل فیزیکی: ${wrongUnits.join('، ')}`);
      } else if (allObservedExplicitUnits.size === 0) {
        unitUniqueness = 'no_unit';
      } else {
        unitUniqueness = 'unanimous';
      }
    } else {
      if (allObservedExplicitUnits.size === 0) {
        unitUniqueness = 'no_unit';
      } else if (allObservedExplicitUnits.size === 1) {
        unitUniqueness = 'unanimous';
      } else {
        unitUniqueness = 'conflict';
      }
    }

    if (first.identity.variableOelExpected) {
      notes.push('OEL متغیر ناشی از مدت مواجهه/سنگینی کار/نوع وظیفه است و تضاد محسوب نمی‌شود.');
    }
    if (misclassifiedCount > 0) {
      notes.push(`${misclassifiedCount} ردیف با دسته اشتباه physical در جدول ثبت شده‌اند.`);
    }

    const hasValueConflict =
      !first.identity.variableOelExpected && distinctOelNums.size > 1;

    const officialMatch =
      officialBySubstance.get(substanceName.toLowerCase()) ??
      Array.from(aliasesSet)
        .map((a) => officialBySubstance.get(cleanAgentForMatching(a)))
        .find(Boolean) ??
      null;

    let officialStatus: OfficialComparisonGroup = 'منتظر_فایل_فهرست_رسمی';
    if (input.officialRows.length > 0) {
      if (!officialMatch) {
        officialStatus = 'در_فهرست_رسمی_نیست';
      } else {
        const expectedUnit = officialMatch.unit ? normalizeDisplayUnitLabel(officialMatch.unit) : null;
        const unitMatches =
          expectedUnit !== null &&
          unitUniqueness === 'unanimous' &&
          allObservedExplicitUnits.has(expectedUnit);
        const twaMatches =
          officialMatch.twa !== null &&
          distinctOelNums.size === 1 &&
          distinctOelNums.has(Number(officialMatch.twa));
        if (twaMatches && unitMatches) {
          officialStatus = 'هم_خوان';
        } else if (twaMatches && !unitMatches) {
          officialStatus = 'فقط_واحد_ناقص_یا_غلط';
        } else {
          officialStatus = 'مقدار_متفاوت_از_فهرست_رسمی';
        }
      }
    }

    substanceSummary.push({
      substanceName,
      category: first.identity.category,
      isPhysicalFixedUnit: Boolean(first.identity.fixedPhysicalUnit),
      fixedPhysicalUnit: first.identity.fixedPhysicalUnit,
      variableOelNotConflict: first.identity.variableOelExpected,
      aliasesFound: Array.from(aliasesSet),
      totalRows: list.length,
      numericOelRows,
      numericMeasuredRows,
      measuredMissingUnitRows,
      oelMissingUnitRows,
      eitherMissingUnitRows,
      oelVariants: Array.from(oelVariantMap.values()).sort((a, b) => b.count - a.count),
      oelUnits,
      measuredUnits,
      unitUniqueness,
      hasValueConflict,
      distinctNumericOels: Array.from(distinctOelNums).sort((a, b) => a - b),
      officialStatus,
      officialTwa: officialMatch?.twa ?? null,
      officialStel: officialMatch?.stel ?? null,
      officialUnit: officialMatch?.unit ?? null,
      notes,
    });
  }

  substanceSummary.sort((a, b) => b.totalRows - a.totalRows || a.substanceName.localeCompare(b.substanceName, 'fa'));

  // Stage 3A: Specific Suspicious Findings
  const suspiciousConfigs: Array<{
    issueCode: string;
    titleFa: string;
    substanceName: string;
    recommendationNote: string;
    predicate: (w: ParsedRowWrap) => boolean;
  }> = [
    {
      issueCode: 'emf_degc',
      titleFa: 'ردیف‌های EMF با واحد اشتباه °C (دمای WBGT)',
      substanceName: 'میدانهای الکترومغناطیسی (EMF - الکتریکی/مغناطیسی)',
      recommendationNote: 'مقدار دمایی (مثل 34c / 29c) اشتباهاً از ستون استرس حرارتی وارد شده؛ نیازمند حذف واحد °C یا پاک‌سازی مقدار نامعتبر در مرحله ۴.',
      predicate: (w) =>
        (w.identity.substanceName.includes('EMF') || w.row.catalogKey === 'phy_magnetic' || w.row.catalogKey === 'phy_electric') &&
        (w.meas.unitLabel === '°C' || w.oel.unitLabel === '°C'),
    },
    {
      issueCode: 'hcl_95',
      titleFa: 'اسید کلریدریک (HCl) با مقدار OEL مشکوک 95',
      substanceName: 'اسید کلریدریک (HCl)',
      recommendationNote: 'مقدار 95PPM احتمالاً جابه‌جایی با صدای ۹۵ dB یا خطای OCR است (در بقیه ردیف‌ها 2ppm است).',
      predicate: (w) =>
        w.identity.substanceName === 'اسید کلریدریک (HCl)' && w.oel.numericVal === 95,
    },
    {
      issueCode: 'nh3_1187_287',
      titleFa: 'آمونیاک (NH3) با مقادیر OEL مشکوک 1187 و 287',
      substanceName: 'آمونیاک (NH3)',
      recommendationNote: 'مقادیر 1187PPM و 287PPM با ۲۵ ppm سایر ردیف‌ها هم‌خوان نیست؛ منتظر مطابقت با فهرست رسمی و تأیید کارشناس.',
      predicate: (w) =>
        w.identity.substanceName === 'آمونیاک (NH3)' &&
        (w.oel.numericVal === 1187 || w.oel.numericVal === 287),
    },
    {
      issueCode: 'amines_475_950_115_230',
      titleFa: 'آمین‌ها (مورفولین و سیکلوهگزیل‌آمین) با مقادیر مشکوک 475 / 950 / 115 / 230',
      substanceName: 'مورفولین / سیکلوهگزیل آمین',
      recommendationNote: 'مقادیر 475/115 برای سیکلوهگزیل‌آمین (در برابر 10ppm) و 950/230 برای مورفولین (در برابر 20ppm) احتمالاً خطای OCR یا تبدیل غیرعادی هستند.',
      predicate: (w) =>
        (w.identity.substanceName === 'مورفولین' || w.identity.substanceName === 'سیکلوهگزیل آمین') &&
        (w.oel.numericVal === 475 ||
          w.oel.numericVal === 950 ||
          w.oel.numericVal === 115 ||
          w.oel.numericVal === 230),
    },
    {
      issueCode: 'h2s_ug',
      titleFa: 'سولفید هیدروژن (H2S) با واحد نامعتبر µg (میکروگرم بدون مخرج)',
      substanceName: 'سولفید هیدروژن (H2S)',
      recommendationNote: 'واحد میکروگرم (µg) فاقد مخرج حجم (m³) و ناسازگار با ppm است؛ منتظر فهرست رسمی و تصمیم کارشناس.',
      predicate: (w) =>
        w.identity.substanceName === 'سولفید هیدروژن (H2S)' &&
        (w.meas.unitLabel === 'µg' || w.oel.unitLabel === 'µg'),
    },
    {
      issueCode: 'h2so4_ppm',
      titleFa: 'اسید سولفوریک (H2SO4) با واحد مشکوک ppm (در برابر mg/m³)',
      substanceName: 'اسید سولفوریک (H2SO4)',
      recommendationNote: 'اسید سولفوریک ذره/میست غیرفرار است و در ۳۶ ردیف به‌جای mg/m³ واحد ppm ثبت شده؛ کاندید تبدیل دسته‌ای ppm→mg/m³ در مرحله ۴.',
      predicate: (w) =>
        w.identity.substanceName === 'اسید سولفوریک (H2SO4)' &&
        (w.meas.unitLabel === 'ppm' || w.oel.unitLabel === 'ppm'),
    },
    {
      issueCode: 'dust_ppm',
      titleFa: 'گرد و غبار با واحد اشتباه ppm (در برابر mg/m³)',
      substanceName: 'گرد و غبار کلی',
      recommendationNote: 'گرد و غبار ذره است و واحد ppm برای آن اشتباه است؛ کاندید تبدیل دسته‌ای ppm→mg/m³ در مرحله ۴.',
      predicate: (w) =>
        w.identity.substanceName.startsWith('گرد و غبار') &&
        (w.meas.unitLabel === 'ppm' || w.oel.unitLabel === 'ppm'),
    },
  ];

  const suspiciousFindings: SuspiciousFindingGroup[] = suspiciousConfigs.map((cfg) => {
    const matched = wrapped.filter(cfg.predicate);
    return {
      issueCode: cfg.issueCode,
      titleFa: cfg.titleFa,
      substanceName: cfg.substanceName,
      rowCount: matched.length,
      samples: matched.slice(0, 6).map((w) => toSampleItem(w.row)),
      recommendationNote: cfg.recommendationNote,
    };
  });

  // Stage 3B: Unitless rows classified into Group الف / ب / ج
  const unitlessBySubstance: UnitlessSubstanceBreakdown[] = [];
  let groupATotal = 0;
  let groupBTotal = 0;
  let groupCTotal = 0;
  let totalMissingMeasuredUnitRows = 0;
  let totalMissingOelUnitRows = 0;
  let totalEitherMissingUnitRows = 0;

  const summaryMap = new Map(substanceSummary.map((s) => [s.substanceName, s]));

  for (const [substanceName, list] of bySubstance.entries()) {
    const summary = summaryMap.get(substanceName)!;
    const unitlessRows = list.filter((w) => w.meas.isNumericNoUnit || w.oel.isNumericNoUnit);
    if (unitlessRows.length === 0) continue;

    const missMeas = unitlessRows.filter((w) => w.meas.isNumericNoUnit).length;
    const missOel = unitlessRows.filter((w) => w.oel.isNumericNoUnit).length;
    totalMissingMeasuredUnitRows += missMeas;
    totalMissingOelUnitRows += missOel;
    totalEitherMissingUnitRows += unitlessRows.length;

    const observedUnits = Array.from(
      new Set([
        ...summary.oelUnits.map((u) => u.unit),
        ...summary.measuredUnits.map((u) => u.unit),
      ])
    );

    let group: UnitlessGroupCode;
    let proposedUnit: string | null = null;
    let reason: string;

    if (summary.isPhysicalFixedUnit && summary.fixedPhysicalUnit) {
      if (summary.unitUniqueness === 'conflict') {
        group = 'ب';
        proposedUnit = summary.fixedPhysicalUnit;
        reason = `عامل فیزیکی با واحد ثابت ${summary.fixedPhysicalUnit} است ولی ردیف‌هایی با واحد ناسازگار (${observedUnits.join('، ')}) دارد؛ نیازمند تأیید.`;
      } else {
        group = 'الف';
        proposedUnit = summary.fixedPhysicalUnit;
        reason = `عامل فیزیکی با واحد ثابت ${summary.fixedPhysicalUnit} (استنتاج قطعی).`;
      }
    } else if (
      summary.unitUniqueness === 'unanimous' &&
      !summary.hasValueConflict &&
      observedUnits.length === 1
    ) {
      // Check if observed unit itself is known-suspicious (like Dust with ppm-only!)
      if (substanceName.startsWith('گرد و غبار') && observedUnits[0] === 'ppm') {
        group = 'ب';
        proposedUnit = 'mg/m³';
        reason = 'واحد ثبت‌شده در چند ردیف ppm است که برای گردوغبار غلط است؛ نیازمند تأیید کارشناس و تطبیق با فهرست رسمی.';
      } else {
        group = 'الف';
        proposedUnit = observedUnits[0];
        reason = `ماده یکتا با واحد هم‌رأی (${observedUnits[0]}) و مقدار OEL یکسان (${summary.distinctNumericOels.join('، ') || '—'}).`;
      }
    } else if (summary.unitUniqueness === 'no_unit') {
      group = 'ج';
      proposedUnit = null;
      reason = 'هیچ ردیفی از این ماده در پایگاه داده دارای واحد نیست (no_unit)؛ بدون راه‌حل تا دریافت فهرست رسمی.';
    } else {
      group = 'ب';
      const invalidChemicalUnits = new Set(['µg', '°C']);
      if (substanceName.startsWith('گرد و غبار')) {
        proposedUnit = 'mg/m³';
      } else {
        proposedUnit =
          summary.oelUnits.find((u) => !invalidChemicalUnits.has(u.unit))?.unit ??
          summary.measuredUnits.find((u) => !invalidChemicalUnits.has(u.unit))?.unit ??
          null;
      }
      reason = `دارای تضاد واحد یا مقدار OEL (${summary.oelVariants.map((v) => `${v.oelRawLabel} ${v.unit ?? 'بدون‌واحد'}×${v.count}`).slice(0, 4).join(' | ')})؛ نیازمند تأیید یا فایل رسمی.`;
    }

    if (group === 'الف') groupATotal += unitlessRows.length;
    else if (group === 'ب') groupBTotal += unitlessRows.length;
    else groupCTotal += unitlessRows.length;

    unitlessBySubstance.push({
      group,
      substanceName,
      category: summary.category,
      totalRows: summary.totalRows,
      missingMeasuredUnitRows: missMeas,
      missingOelUnitRows: missOel,
      eitherMissingUnitRows: unitlessRows.length,
      observedUnits,
      observedOelValues: summary.oelVariants.map(
        (v) => `${v.oelRawLabel} ${v.unit ?? 'بدون‌واحد'} (${v.count})`
      ),
      proposedUnitForReview: proposedUnit,
      reason,
      sample: toSampleItem(unitlessRows[0].row),
    });
  }

  const groupOrder: Record<UnitlessGroupCode, number> = { الف: 0, ب: 1, ج: 2 };
  unitlessBySubstance.sort(
    (a, b) =>
      groupOrder[a.group] - groupOrder[b.group] ||
      b.eitherMissingUnitRows - a.eitherMissingUnitRows ||
      a.substanceName.localeCompare(b.substanceName, 'fa')
  );

  const officialComparison: OfficialComparisonRow[] = substanceSummary.map((s) => ({
    substanceName: s.substanceName,
    comparisonGroup: s.officialStatus,
    dbUnitSummary: s.oelUnits.map((u) => `${u.unit}×${u.count}`).join('، ') || 'بدون واحد',
    dbOelValues:
      s.oelVariants
        .slice(0, 4)
        .map((v) => `${v.oelRawLabel} ${v.unit ?? 'بدون‌واحد'}×${v.count}`)
        .join(' | ') || '—',
    officialTwa: s.officialTwa,
    officialStel: s.officialStel,
    officialCeiling: null,
    officialUnit: s.officialUnit,
    totalRows: s.totalRows,
    note: s.notes.join(' ؛ '),
  }));

  const csvHeader = [
    'بخش_گزارش',
    'دسته',
    'کد_یا_ماده',
    'عنوان_یا_دلیل',
    'تعداد_ردیف_تحت_تاثیر',
    'مقادیر_OEL_یافت_شده_در_داده',
    'واحدهای_یافت_شده',
    'واحد_پیشنهادی_فقط_خواندنی',
    'وضعیت_فهرست_رسمی',
    'نمونه (مجتمع / واحد / شغل / اندازه‌گیری / OEL)',
    'تصمیم کارشناس',
  ].join(',');

  const csvRows: string[] = [];

  for (const f of suspiciousFindings) {
    const sample = f.samples[0];
    const sampleStr = sample
      ? `${sample.complexName} / ${sample.unitName} / ${sample.jobTitle} | meas=${sample.measuredRaw ?? '—'} | oel=${sample.oelRaw ?? '—'}`
      : '—';
    csvRows.push(
      [
        'موارد مشکوک (مرحله ۳)',
        'مشکوک',
        f.substanceName,
        f.titleFa,
        f.rowCount,
        f.samples.map((s) => s.oelRaw ?? '—').slice(0, 3).join(' | '),
        '',
        '',
        input.officialRows.length === 0 ? 'منتظر فایل فهرست رسمی' : 'نیازمند تطبیق',
        sampleStr,
        '', // ستون تصمیم کارشناس (خالی)
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const u of unitlessBySubstance) {
    const sampleStr = u.sample
      ? `${u.sample.complexName} / ${u.sample.unitName} / ${u.sample.jobTitle} | meas=${u.sample.measuredRaw ?? '—'} | oel=${u.sample.oelRaw ?? '—'}`
      : '—';
    csvRows.push(
      [
        'ردیف‌های بدون واحد (مرحله ۳)',
        u.group,
        u.substanceName,
        u.reason,
        u.eitherMissingUnitRows,
        u.observedOelValues.slice(0, 4).join(' | '),
        u.observedUnits.join('، ') || 'بدون واحد',
        u.proposedUnitForReview ?? 'نامشخص (منتظر فایل رسمی)',
        input.officialRows.length === 0 ? 'منتظر فایل فهرست رسمی' : summaryMap.get(u.substanceName)?.officialStatus ?? '',
        sampleStr,
        '', // ستون تصمیم کارشناس (خالی)
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  return {
    oelOfficialRowCount: input.officialRows.length,
    oelOfficialStatusMessage:
      input.officialRows.length === 0
        ? 'منتظر دریافت جدول کتاب جهانگیری (COHRA)'
        : `${input.officialRows.length} ماده در کتاب جهانگیری (COHRA) (oel_official) بارگذاری شده است.`,
    totalPhysicalChemicalRows: physChemRows.length,
    substanceCount: substanceSummary.length,
    substanceSummary,
    suspiciousFindings,
    unitlessTotals: {
      groupA: groupATotal,
      groupB: groupBTotal,
      groupC: groupCTotal,
      totalEitherMissingUnitRows,
      totalMissingMeasuredUnitRows,
      totalMissingOelUnitRows,
    },
    unitlessBySubstance,
    officialComparison,
    csv: '\uFEFF' + [csvHeader, ...csvRows].join('\n'),
  };
}
