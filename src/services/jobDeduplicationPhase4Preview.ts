import {
  buildJobDeduplicationPlan,
  resolveUnitToOfficialUnits,
  type DedupeComplexRecord,
  type DedupeJobRecord,
  type DedupeUnitRecord,
  type JobMatchCandidateResult,
} from './jobDeduplicationMatcher.ts';

export interface UnitMappingPreviewRow {
  index: number;
  sourceComplexName: string;
  sourceUnitId: string;
  sourceUnitName: string;
  targetComplexName: string;
  targetUnitId: string | null;
  targetUnitName: string | null;
  method: string;
  reasonFa: string;
  isSemanticMapping: boolean;
  semanticTag: string;
  jobCount: number;
  alternativeCandidates: string;
}

export interface JobSampleAndHeadcountCsvRow {
  section: '۳۰_نمونه_تصادفی_الف' | 'اختلاف_headcount_الف' | 'اختلاف_headcount_ب';
  category: 'الف' | 'ب';
  complexName: string;
  unitName: string;
  officialJobId: string;
  officialTitle: string;
  officialHeadcount: number;
  passportJobId: string;
  passportTitle: string;
  passportHeadcount: number;
  headcountDiff: number;
  headcountAbsDiff: number;
  score: number;
  matchReason: string;
  riskFactorCount: number;
}

export interface Phase4Band0PreviewReport {
  totalCategoryA: number;
  randomSampleCount: number;
  headcountMismatchCategoryACount: number;
  headcountMismatchCategoryBCount: number;
  headcountMismatchTotalCount: number;
  unitMappingCount: number;
  semanticUnitMappingCount: number;
  featuredSemanticCount: {
    warehouses: number;
    contractorOffices: number;
    restaurant: number;
    otherSemantic: number;
    textualOrContained: number;
  };
  sampleRows: JobMatchCandidateResult[];
  mismatchRows: JobSampleAndHeadcountCsvRow[];
  unitMappingRows: UnitMappingPreviewRow[];
  sampleAndHeadcountCsv: string;
  unitMappingCsv: string;
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const s = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function pickDeterministicRandomSample<T>(
  items: ReadonlyArray<T>,
  count: number,
  seed = 20261214
): T[] {
  const arr = [...items];
  const rng = mulberry32(seed);
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr.slice(0, Math.min(count, arr.length));
}

function describeUnitMethod(
  method: string,
  sourceComplexName: string,
  sourceUnitName: string,
  targetComplexName: string,
  targetUnitName: string | null
): {
  reasonFa: string;
  isSemanticMapping: boolean;
  semanticTag: string;
} {
  switch (method) {
    case 'pdf_warehouse_to_hq_inventory':
      return {
        reasonFa: `نگاشت محتوایی (انبارها): واحد استخراج‌شده از مجتمع «${sourceComplexName}» به «${targetComplexName} / ${targetUnitName ?? ''}» متصل شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - انبارها',
      };
    case 'pdf_warehouse_paint_to_spt':
      return {
        reasonFa: `نگاشت محتوایی (انبارها/کارگاه رنگ): کارگاه رنگ و سندبلاست از «${sourceComplexName}» به «${targetComplexName} / ${targetUnitName ?? ''}» متصل شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - انبارها و رنگ',
      };
    case 'bsp_warehouse_unit':
      return {
        reasonFa: `نگاشت محتوایی (انبارها): واحد خطی انبار/بسته‌بندی بسپاران به واحد رسمی «${targetUnitName ?? ''}» متصل شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - انبارها',
      };
    case 'hq_contractor_offices_to_srv_services':
      return {
        reasonFa: `نگاشت محتوایی بین‌مجتمعی (دفاتر پیمانکاران): «${sourceUnitName}» در ستاد به «${targetComplexName} / ${targetUnitName ?? ''}» نگاشت شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - دفاتر پیمانکاران',
      };
    case 'hq_nutrition_to_srv_restaurant':
      return {
        reasonFa: `نگاشت محتوایی بین‌مجتمعی (رستوران/تغذیه): «${sourceUnitName}» به «${targetComplexName} / ${targetUnitName ?? ''}» نگاشت شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - رستوران/تغذیه',
      };
    case 'srv_services_unit':
      return {
        reasonFa: `نگاشت محتوایی: «خدمات» به واحد رسمی «${targetUnitName ?? ''}» متصل شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - خدمات',
      };
    case 'abn_water_treatment_subunit':
      return {
        reasonFa: `نگاشت محتوایی زیرواحد: «تصفیه خانه مرکزی» به واحد رسمی تصفیه/آب/پساب («${targetUnitName ?? ''}») نگاشت شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - تصفیه‌خانه',
      };
    case 'abn_maintenance_subunit':
      return {
        reasonFa: `نگاشت محتوایی زیرواحد: کارگاه/واحد تخصصی تعمیرات آب نیرو («${sourceUnitName}») به واحد رسمی «تعمیرات» نگاشت شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - زیرواحد تعمیرات',
      };
    case 'bsp_line_maintenance_unit':
      return {
        reasonFa: `نگاشت محتوایی خطی: واحد تخصصی تعمیرات/برق/ابزاردقیق خط بسپاران به «${targetUnitName ?? ''}» نگاشت شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - تعمیرات خطی بسپاران',
      };
    case 'bsp_packaging_maint_unit':
      return {
        reasonFa: `نگاشت محتوایی: واحد تعمیرات بسته‌بندی خطی بسپاران به «${targetUnitName ?? ''}» نگاشت شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - تعمیرات بسته‌بندی',
      };
    case 'bsp_process_eng_unit':
      return {
        reasonFa: `نگاشت محتوایی: مهندسی فرآیند خطی بسپاران به «${targetUnitName ?? ''}» نگاشت شد`,
        isSemanticMapping: true,
        semanticTag: 'محتوایی - مهندسی فرآیند',
      };
    case 'spt_single_job_unit_map': {
      const isWarehouseRole = sourceUnitName.includes('انبار');
      return {
        reasonFa: `نگاشت محتوایی کارگاهی: عنوان کارگاه/شغل در پشتیبانی تعمیرات («${sourceUnitName}») به واحد رسمی «${targetUnitName ?? ''}» متصل شد`,
        isSemanticMapping: true,
        semanticTag: isWarehouseRole ? 'محتوایی - انبارها/پشتیبانی' : 'محتوایی - کارگاه تعمیرات',
      };
    }
    case 'normalized_unit_match':
      return {
        reasonFa: `تطبیق متنی نرمال‌شده (حذف زیرخط/فاصله/کلمه‌ی شناسنامه/خط تیره): معادل «${targetUnitName ?? ''}»`,
        isSemanticMapping: false,
        semanticTag: 'متنی - نرمال‌سازی',
      };
    case 'token_sorted_unit_match':
      return {
        reasonFa: `تطبیق متنی با جابه‌جایی ترتیب کلمات (مثل واحدهای بسپاران): معادل «${targetUnitName ?? ''}»`,
        isSemanticMapping: false,
        semanticTag: 'متنی - جابه‌جایی کلمات',
      };
    case 'contained_official_unit':
      return {
        reasonFa: `تطبیق ساختاری: نام دقیق واحد رسمی («${targetUnitName ?? ''}») در عنوان واحد شناسنامه درج شده است`,
        isSemanticMapping: false,
        semanticTag: 'ساختاری - شامل نام واحد رسمی',
      };
    default:
      return {
        reasonFa: method,
        isSemanticMapping: false,
        semanticTag: 'سایر',
      };
  }
}

export function buildPhase4Band0Preview(input: {
  complexes: ReadonlyArray<DedupeComplexRecord>;
  units: ReadonlyArray<DedupeUnitRecord>;
  jobs: ReadonlyArray<DedupeJobRecord>;
  officialTargetsByComplexId?: ReadonlyMap<string, number>;
  unmatchedOrgSummaryNote?: string;
  sampleSeed?: number;
}): Phase4Band0PreviewReport {
  const plan = buildJobDeduplicationPlan(input);

  const officialJobs = input.jobs.filter((j) => j.source === 'فهرست رسمی');
  const passportJobs = input.jobs.filter((j) => j.source === 'شناسنامه');
  const officialUnitIdSet = new Set(officialJobs.map((j) => j.unitId));
  const officialUnits = input.units.filter((u) => officialUnitIdSet.has(u.id));
  const unitById = new Map(input.units.map((u) => [u.id, u]));

  const categoryARows = plan.rows.filter((r) => r.category === 'الف');
  const sampleRows = pickDeterministicRandomSample(categoryARows, 30, input.sampleSeed ?? 20261214);

  const rfrByPassportId = new Map(plan.rows.map((r) => [r.passportJobId, r]));

  const mismatchRows: JobSampleAndHeadcountCsvRow[] = plan.headcountMismatches
    .map((m) => {
      const matched = rfrByPassportId.get(m.passportJobId);
      const diff = m.passportHeadcount - m.officialHeadcount;
      const cat: 'الف' | 'ب' = m.category === 'الف' ? 'الف' : 'ب';
      return {
        section: (cat === 'الف'
          ? 'اختلاف_headcount_الف'
          : 'اختلاف_headcount_ب') as JobSampleAndHeadcountCsvRow['section'],
        category: cat,
        complexName: m.complexName,
        unitName: matched?.unitName ?? m.unitName,
        officialJobId: m.officialJobId,
        officialTitle: m.officialTitle,
        officialHeadcount: m.officialHeadcount,
        passportJobId: m.passportJobId,
        passportTitle: m.passportTitle,
        passportHeadcount: m.passportHeadcount,
        headcountDiff: diff,
        headcountAbsDiff: Math.abs(diff),
        score: m.score,
        matchReason: matched?.matchReason ?? '',
        riskFactorCount: matched?.riskFactorCount ?? 0,
      };
    })
    .sort(
      (a, b) =>
        (a.category === 'الف' ? 0 : 1) - (b.category === 'الف' ? 0 : 1) ||
        b.headcountAbsDiff - a.headcountAbsDiff ||
        a.complexName.localeCompare(b.complexName, 'fa')
    );

  // Build CSV 1: 30 random Category A + all headcount mismatch pairs (127 in الف + 30 in ب = 157)
  const csv1Header = [
    'بخش_بررسی',
    'دسته',
    'مجتمع',
    'واحد',
    'شناسه_رسمی',
    'عنوان_رسمی',
    'headcount_رسمی',
    'شناسه_شناسنامه',
    'عنوان_شناسنامه',
    'headcount_شناسنامه',
    'اختلاف_headcount (شناسنامه - رسمی)',
    'قدر_مطلق_اختلاف',
    'امتیاز',
    'دلیل_تطبیق',
    'تعداد_ردیف_ریسک',
    'تصمیم_کارشناس',
  ].join(',');

  const csv1Lines: string[] = [];

  for (const r of sampleRows) {
    const offHead = r.officialHeadcount ?? 0;
    const diff = r.passportHeadcount - offHead;
    csv1Lines.push(
      [
        '۳۰_نمونه_تصادفی_الف',
        r.category,
        r.complexName,
        r.unitName,
        r.officialJobId ?? '',
        r.officialTitle ?? '',
        offHead,
        r.passportJobId,
        r.passportTitle,
        r.passportHeadcount,
        diff,
        Math.abs(diff),
        r.score.toFixed(2),
        r.matchReason,
        r.riskFactorCount,
        '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  for (const m of mismatchRows) {
    csv1Lines.push(
      [
        m.section,
        m.category,
        m.complexName,
        m.unitName,
        m.officialJobId,
        m.officialTitle,
        m.officialHeadcount,
        m.passportJobId,
        m.passportTitle,
        m.passportHeadcount,
        m.headcountDiff,
        m.headcountAbsDiff,
        m.score.toFixed(2),
        m.matchReason,
        m.riskFactorCount,
        '',
      ]
        .map(escapeCsvCell)
        .join(',')
    );
  }

  // Collect candidate alternative unit names per sourceUnitId for the 100 unit mappings
  const altCandidatesBySourceUnitId = new Map<string, string[]>();
  for (const pj of passportJobs) {
    const res = resolveUnitToOfficialUnits(pj, input.complexes, officialUnits);
    if (res.isDuplicateUnit && res.candidateUnitIds.length > 1) {
      const names = res.candidateUnitIds
        .map((uid) => unitById.get(uid)?.name)
        .filter((n): n is string => Boolean(n));
      altCandidatesBySourceUnitId.set(pj.unitId, names);
    }
  }

  const unitMappingRows: UnitMappingPreviewRow[] = plan.unitDeduplicationSummary.map((u, idx) => {
    const desc = describeUnitMethod(
      u.method,
      u.sourceComplexName,
      u.sourceUnitName,
      u.targetComplexName,
      u.targetUnitName
    );
    const alts = altCandidatesBySourceUnitId.get(u.sourceUnitId);
    const altText =
      alts && alts.length > 1
        ? alts.length > 6
          ? `${alts.slice(0, 5).join(' | ')} ... (${alts.length} واحد کاندید)`
          : alts.join(' | ')
        : '';

    return {
      index: idx + 1,
      sourceComplexName: u.sourceComplexName,
      sourceUnitId: u.sourceUnitId,
      sourceUnitName: u.sourceUnitName,
      targetComplexName: u.targetComplexName,
      targetUnitId: u.targetUnitId,
      targetUnitName: u.targetUnitName,
      method: u.method,
      reasonFa: desc.reasonFa,
      isSemanticMapping: desc.isSemanticMapping,
      semanticTag: desc.semanticTag,
      jobCount: u.jobCount,
      alternativeCandidates: altText,
    };
  });

  const csv2Header = [
    'ردیف',
    'مجتمع_شناسنامه',
    'واحد_شناسنامه',
    'مجتمع_رسمی',
    'واحد_رسمی',
    'دلیل',
    'نگاشت_محتوایی',
    'برچسب_نگاشت',
    'روش_فنی',
    'تعداد_شغل_در_واحد',
    'سایر_کاندیداهای_رسمی',
    'تصمیم_کارشناس',
  ].join(',');

  const csv2Lines = unitMappingRows.map((u) =>
    [
      u.index,
      u.sourceComplexName,
      u.sourceUnitName,
      u.targetComplexName,
      u.targetUnitName ?? '',
      u.reasonFa,
      u.isSemanticMapping ? 'بله (محتوایی)' : 'خیر (متنی/ساختاری)',
      u.semanticTag,
      u.method,
      u.jobCount,
      u.alternativeCandidates,
      '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  const warehouses = unitMappingRows.filter((u) => u.semanticTag.includes('انبار')).length;
  const contractorOffices = unitMappingRows.filter((u) =>
    u.semanticTag.includes('دفاتر پیمانکاران')
  ).length;
  const restaurant = unitMappingRows.filter((u) => u.semanticTag.includes('رستوران')).length;
  const semanticTotal = unitMappingRows.filter((u) => u.isSemanticMapping).length;
  const otherSemantic = semanticTotal - warehouses - contractorOffices - restaurant;
  const textualOrContained = unitMappingRows.length - semanticTotal;

  const headcountMismatchCategoryACount = mismatchRows.filter((m) => m.category === 'الف').length;
  const headcountMismatchCategoryBCount = mismatchRows.filter((m) => m.category === 'ب').length;

  return {
    totalCategoryA: categoryARows.length,
    randomSampleCount: sampleRows.length,
    headcountMismatchCategoryACount,
    headcountMismatchCategoryBCount,
    headcountMismatchTotalCount: mismatchRows.length,
    unitMappingCount: unitMappingRows.length,
    semanticUnitMappingCount: semanticTotal,
    featuredSemanticCount: {
      warehouses,
      contractorOffices,
      restaurant,
      otherSemantic,
      textualOrContained,
    },
    sampleRows,
    mismatchRows,
    unitMappingRows,
    sampleAndHeadcountCsv: '\uFEFF' + [csv1Header, ...csv1Lines].join('\n'),
    unitMappingCsv: '\uFEFF' + [csv2Header, ...csv2Lines].join('\n'),
  };
}
