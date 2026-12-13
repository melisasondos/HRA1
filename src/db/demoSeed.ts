import {
  COHRA_EXPOSURE_CATALOG,
  FIVE_CATEGORIES_ORDER,
  buildUnionKey,
  calcBiologicalRiskScoreAndLevel,
  calcCohraRiskScoreAndLevel,
  scoreToRiskLevel,
  type CohraCatalogItem,
} from './cohraExposureCatalog.ts';
import { gregorianToJalaliInfo } from './jalaliDate.ts';
import { checkpointDatabase, executeSql, withDbTransaction } from './index.ts';
import { localDb } from './localDb.ts';
import { initLocalPostgresDatabase } from './postgresLocal.ts';
import {
  syncCorrectiveActionsToPostgres,
  syncJobCohraWorksheetToRelational,
  upsertExposureHierarchyToPostgres,
  type CorrectiveActionSyncInput,
} from './relationalCohraSync.ts';
import type {
  ActivityExposureItem,
  CohraAssessmentStatus,
  CohraRiskLevel,
  CohraWorksheetRowValues,
  ControlHierarchyType,
  ExposureJobActivity,
  ExposureJobItem,
  FiveHazardCategory,
  HazardCategory,
  JobCohraWorksheetData,
} from '../types.ts';

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function addDays(base: Date, deltaDays: number): Date {
  const copy = new Date(base.getTime());
  copy.setUTCDate(copy.getUTCDate() + deltaDays);
  return copy;
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function pickRandom<T>(arr: ReadonlyArray<T>, rng: () => number): T {
  return arr[Math.floor(rng() * arr.length)];
}

function shuffleDeterministic<T>(items: ReadonlyArray<T>, rng: () => number): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const CHEMICAL_OEL_REFERENCES: Record<
  string,
  { unit: string; oel: number; al: number }
> = {
  chem_benzene: { unit: 'ppm', oel: 0.5, al: 0.25 },
  chem_h2s: { unit: 'ppm', oel: 1.0, al: 0.5 },
  chem_cl2: { unit: 'ppm', oel: 0.5, al: 0.25 },
  chem_ammonia: { unit: 'ppm', oel: 25, al: 12.5 },
  chem_methanol: { unit: 'ppm', oel: 200, al: 100 },
  chem_co: { unit: 'ppm', oel: 25, al: 12.5 },
  chem_hcl: { unit: 'ppm', oel: 2.0, al: 1.0 },
  chem_h2so4: { unit: 'mg/m³', oel: 0.2, al: 0.1 },
  chem_naoh: { unit: 'mg/m³', oel: 2.0, al: 1.0 },
  chem_n2h4: { unit: 'ppm', oel: 0.01, al: 0.005 },
  chem_sandblast: { unit: 'mg/m³', oel: 0.025, al: 0.012 },
  chem_gasoline: { unit: 'ppm', oel: 300, al: 150 },
  chem_thinner: { unit: 'ppm', oel: 100, al: 50 },
  chem_epoxy: { unit: 'mg/m³', oel: 1.0, al: 0.5 },
  chem_morpholine: { unit: 'ppm', oel: 20, al: 10 },
  chem_cyclohexylamine: { unit: 'ppm', oel: 10, al: 5 },
};

const DEMO_TRAINING_CATALOG: ReadonlyArray<string> = [
  'دوره تخصصی ارزیابی و کنترل مواجهه با عوامل زیان‌آور محیط کار (COHRA)',
  'دوره ایمنی کار با مواد شیمیایی، مطالعه SDS و استفاده از ماسک‌های تنفسی',
  'دوره حفاظت شنوایی و پیشگیری از افت شنوایی شغلی (NIHL)',
  'دوره پیشگیری از گرمازدگی و پایش تنش حرارتی WBGT در واحدهای عملیاتی',
  'دوره اصول ارگونومی، حمل ایمن بار و پیشگیری از اختلالات اسکلتی-عضلانی',
  'دوره واکنش اضطراری در برابر نشت گازهای سمی (H2S / Cl2 / CO) و استفاده از SCBA',
  'دوره مدیریت استرس شغلی و تاب‌آوری کارکنان نوبت‌کار',
  'دوره ایمنی کار با سیستم‌های نمونه‌گیری مداربسته و پمپ‌های فرآیندی',
];

const DEMO_ACTIVITY_TEMPLATES: ReadonlyArray<{
  title: string;
  taskType: ExposureJobActivity['taskType'];
  frequency: ExposureJobActivity['frequency'];
  durationMinutes: number;
  description: string;
}> = [
  {
    title: 'بازرسی دوره‌ای تجهیزات فرآیندی و پایش خطوط در محوطه عملیاتی',
    taskType: 'روتین',
    frequency: 'روزانه',
    durationMinutes: 180,
    description: 'گشت‌زنی در سایت، بررسی گیج‌ها، شیرآلات و نشتی احتمالی خطوط',
  },
  {
    title: 'نمونه‌گیری دوره‌ای و کار با مواد شیمیایی یا سیالات صنعتی',
    taskType: 'روتین',
    frequency: 'روزانه',
    durationMinutes: 120,
    description: 'اخذ نمونه فرآیندی، انتقال به آزمایشگاه و شست‌وشوی ظروف نمونه',
  },
  {
    title: 'تعمیرات پیشگیرانه، آچارکشی و جابجایی قطعات و تجهیزات',
    taskType: 'غیرروتین',
    frequency: 'هفتگی',
    durationMinutes: 150,
    description: 'باز و بسته کردن فلنج‌ها، بالانس قطعات دوار و حمل دستی ابزار',
  },
  {
    title: 'مانیتورینگ اتاق کنترل، ثبت گزارش شیفت و هماهنگی عملیاتی',
    taskType: 'روتین',
    frequency: 'مداوم',
    durationMinutes: 180,
    description: 'کار با کنسول مانیتورینگ، پاسخ به آلارم‌ها و تحویل شیفت',
  },
];

const DEMO_RESPONSIBLE_PARTIES: ReadonlyArray<string> = [
  'واحد مهندسی و تعمیرات',
  'اداره HSE مجتمع',
  'واحد بهره‌برداری فرآورش',
  'واحد ایمنی فرآیند و آتش‌نشانی',
  'اداره طب کار و بهداشت حرفه‌ای',
];

const DEMO_PREPARERS: ReadonlyArray<string> = [
  'مهندس رضا حسینی (کارشناس بهداشت حرفه‌ای)',
  'مهندس مریم صادقی (ارزیاب ارشد COHRA)',
  'مهندس علیرضا کاظمی (کارشناس پایش آلاینده‌ها)',
  'دکتر سارا بهمنی (متخصص طب کار و بهداشت)',
];

const DEMO_REVIEWERS: ReadonlyArray<string> = [
  'مهندس مسعود علیزاده (رئیس اداره HSE)',
  'مهندس امیرحسین رضایی (سرپرست ارزیابی ریسک)',
];

const DEMO_APPROVERS: ReadonlyArray<string> = [
  'دکتر محمدرضا کریمی (مدیر HSE مجتمع)',
  'مهندس حسین مرادی (معاون بهره‌برداری و ایمنی)',
];

const CATEGORY_CHAPTER_META: Record<
  FiveHazardCategory,
  { chapterNumber: number; chapterTitle: string; hazardCategory: HazardCategory; standard: string }
> = {
  physical: {
    chapterNumber: 5,
    chapterTitle: 'فصل ۵: ارزیابی عوامل زیان‌آور فیزیکی (صدا، گرما و ارتعاش)',
    hazardCategory: 'physical',
    standard: 'ACGIH TLV / استاندارد ملی ایران (OEL)',
  },
  chemical: {
    chapterNumber: 3,
    chapterTitle: 'فصل ۳: ارزیابی ریسک مواد شیمیایی به روش Control Banding',
    hazardCategory: 'chemical',
    standard: 'COSHH Essentials / ACGIH / NIOSH',
  },
  ergonomic: {
    chapterNumber: 7,
    chapterTitle: 'فصل ۷: ارزیابی ریسک اختلالات اسکلتی-عضلانی (WISHA/NIOSH/REBA)',
    hazardCategory: 'ergonomic',
    standard: 'ISO 11228 / NIOSH Lifting Equation',
  },
  biological: {
    chapterNumber: 12,
    chapterTitle: 'فصل ۱۲: شناسایی و کنترل مخاطرات بیولوژیکی در صنایع',
    hazardCategory: 'biological',
    standard: 'CDC / ASHRAE 188 (Legionella Control)',
  },
  psychosocial: {
    chapterNumber: 13,
    chapterTitle: 'فصل ۱۳: ارزیابی و کنترل استرس شغلی ۷ بعدی HSE',
    hazardCategory: 'psychosocial',
    standard: 'UK HSE Management Standards (7 Dimensions)',
  },
};

export interface DemoSeedSummary {
  seededJobs: number;
  multiVersionJobs: number;
  overdueReviewJobs: number;
  totalAssessmentsInserted: number;
  totalFactorsInserted: number;
  minFactorsPerJob: number;
  maxFactorsPerJob: number;
  seededCorrectiveActions: number;
  riskDistribution: {
    veryHigh: number;
    high?: number;
    moderate: number;
    low: number;
    negligible: number;
  };
  preservedRealAssessments: number;
  preservedRealCorrectiveActions: number;
}

export interface ClearDemoSummary {
  deletedAssessments: number;
  deletedFactors: number;
  deletedActions: number;
  clearedJobWorksheets: number;
  remainingRealAssessments: number;
  remainingRealCorrectiveActions: number;
}

function rollTargetRank(rng: () => number, versionBias: 'v1' | 'v2' | 'single'): 1 | 2 | 3 | 4 | 5 {
  const r = rng();
  if (versionBias === 'v1') {
    if (r < 0.08) return 5;
    if (r < 0.24) return 4;
    if (r < 0.57) return 3;
    if (r < 0.86) return 2;
    return 1;
  }
  if (r < 0.05) return 5;
  if (r < 0.17) return 4;
  if (r < 0.45) return 3;
  if (r < 0.80) return 2;
  return 1;
}

function formatNumMetric(value: number): string {
  if (value >= 100) return String(Math.round(value));
  if (value >= 10) return value.toFixed(1);
  if (value >= 1) return value.toFixed(2);
  return value.toFixed(3);
}

function buildFactorValuesForTarget(
  item: CohraCatalogItem,
  targetRank: 1 | 2 | 3 | 4 | 5,
  rng: () => number,
  isVersionOne: boolean
): CohraWorksheetRowValues {
  const base: CohraWorksheetRowValues = {
    ...item.defaults,
    isManualAssessment: true,
    levelSource: 'imported',
    levelBasis: 'داده نمونه (Demo Seed)',
  };

  if (item.category === 'physical' || item.category === 'ergonomic') {
    let initialER = 2;
    let initialHR = 2;
    if (targetRank === 5) {
      initialHR = 5;
      initialER = rng() < 0.5 ? 5 : 4;
    } else if (targetRank === 4) {
      initialHR = 4;
      initialER = rng() < 0.5 ? 4 : 3;
    } else if (targetRank === 3) {
      initialHR = 3;
      initialER = rng() < 0.5 ? 3 : 2;
    } else if (targetRank === 2) {
      initialHR = 2;
      initialER = rng() < 0.5 ? 2 : 1;
    } else {
      initialHR = 1;
      initialER = 1;
    }

    const initCalc = calcCohraRiskScoreAndLevel(initialER, initialHR);
    const maxResTarget = isVersionOne
      ? targetRank
      : Math.max(1, targetRank - (targetRank >= 3 ? (rng() < 0.7 ? 2 : 1) : rng() < 0.6 ? 1 : 0));

    let resER = clamp(initialER - (isVersionOne ? 0 : 1), 1, initialER);
    let resHR = clamp(maxResTarget, 1, initialHR);
    if (resHR >= 5) resHR = 4;
    let resCalc = calcCohraRiskScoreAndLevel(resER, resHR);
    while (resCalc.score > initCalc.score && (resER > 1 || resHR > 1)) {
      if (resHR > 1) resHR -= 1;
      else resER -= 1;
      resCalc = calcCohraRiskScoreAndLevel(resER, resHR);
    }

    // Physical & Ergonomic numeric metrics + deliberate >OEL exceedances on some Rank 4 physical items
    const oelNum = Number((base.oelTwa || '').replace(/[^\d.]/g, ''));
    if (item.category === 'physical' && Number.isFinite(oelNum) && oelNum > 0) {
      let measuredVal: number;
      if (item.catalogKey === 'phy_lighting') {
        measuredVal =
          targetRank >= 4 ? oelNum * 0.55 : targetRank === 3 ? oelNum * 0.78 : oelNum * 0.95;
      } else if (targetRank >= 4 && rng() < 0.55) {
        measuredVal = oelNum * (targetRank === 5 ? 1.35 + rng() * 0.4 : 1.06 + rng() * 0.28);
      } else if (targetRank >= 4) {
        measuredVal = oelNum * (0.9 + rng() * 0.08);
      } else if (targetRank === 3) {
        measuredVal = oelNum * (0.65 + rng() * 0.25);
      } else if (targetRank === 2) {
        measuredVal = oelNum * (0.35 + rng() * 0.25);
      } else {
        measuredVal = oelNum * (0.12 + rng() * 0.18);
      }
      base.measuredExposure = formatNumMetric(measuredVal);
    } else if (item.category === 'ergonomic') {
      if (item.catalogKey === 'erg_niosh') {
        const li = targetRank >= 4 ? 1.55 : targetRank === 3 ? 1.15 : targetRank === 2 ? 0.82 : 0.48;
        base.measuredExposure = `LI = ${li.toFixed(2)}`;
      } else if (item.catalogKey === 'erg_reba') {
        const sc = targetRank >= 4 ? 9 : targetRank === 3 ? 6 : targetRank === 2 ? 3 : 2;
        base.measuredExposure = `REBA = ${sc}`;
      } else if (item.catalogKey === 'erg_rosa') {
        const sc = targetRank >= 4 ? 7 : targetRank === 3 ? 5 : targetRank === 2 ? 3 : 2;
        base.measuredExposure = `ROSA = ${sc}`;
      } else {
        const sc = targetRank >= 4 ? 6 : targetRank === 3 ? 4 : targetRank === 2 ? 2 : 1;
        base.measuredExposure = `RULA = ${sc}`;
      }
    }

    base.initialER = initialER;
    base.initialHR = initialHR;
    base.initialRR = initCalc.score;
    base.initialRL = initCalc.level;
    base.residualER = resER;
    base.residualHR = resHR;
    base.residualRR = resCalc.score;
    base.residualRL = resCalc.level;
    return base;
  }

  if (item.category === 'chemical') {
    let hr = 2;
    let er = 2;
    if (targetRank === 5) {
      hr = 5;
      er = rng() < 0.55 ? 5 : 4;
    } else if (targetRank === 4) {
      hr = 4;
      er = rng() < 0.55 ? 4 : 3;
    } else if (targetRank === 3) {
      hr = 3;
      er = rng() < 0.5 ? 3 : 2;
    } else if (targetRank === 2) {
      hr = 2;
      er = rng() < 0.5 ? 2 : 1;
    } else {
      hr = 1;
      er = 1;
    }

    const initCalc = calcCohraRiskScoreAndLevel(er, hr);
    let resScore = isVersionOne
      ? Math.max(1, initCalc.score - (initCalc.score >= 4 ? 1 : 0))
      : Math.max(1, initCalc.score - (initCalc.score >= 4 ? 2 : initCalc.score === 3 ? 1 : rng() < 0.65 ? 1 : 0));
    resScore = Math.min(resScore, initCalc.score);
    const resLevel: CohraRiskLevel = scoreToRiskLevel(resScore);

    const ref = CHEMICAL_OEL_REFERENCES[item.catalogKey];
    if (ref) {
      base.unit = ref.unit;
      base.oelTwa = formatNumMetric(ref.oel);
      base.alTwa = formatNumMetric(ref.al);
      let measured: number;
      if (targetRank >= 4 && rng() < 0.5) {
        measured = ref.oel * (targetRank === 5 ? 1.4 + rng() * 0.5 : 1.12 + rng() * 0.3);
      } else if (targetRank >= 4) {
        measured = ref.oel * (0.82 + rng() * 0.16);
      } else if (targetRank === 3) {
        measured = ref.oel * (0.5 + rng() * 0.3);
      } else if (targetRank === 2) {
        measured = ref.oel * (0.2 + rng() * 0.25);
      } else {
        measured = ref.oel * (0.05 + rng() * 0.12);
      }
      base.measuredExposure = formatNumMetric(measured);
    }

    base.hr = hr;
    base.er = er;
    base.initialScore = initCalc.score;
    base.initialLevel = initCalc.level;
    base.residualScore = resScore;
    base.residualLevel = resLevel;
    return base;
  }

  if (item.category === 'biological') {
    let sev = 2;
    let prob = 2;
    if (targetRank === 5) {
      sev = 5;
      prob = 5;
    } else if (targetRank === 4) {
      sev = 4;
      prob = rng() < 0.5 ? 4 : 3;
    } else if (targetRank === 3) {
      sev = 3;
      prob = 3;
    } else if (targetRank === 2) {
      sev = 2;
      prob = 2;
    } else {
      sev = 1;
      prob = 1;
    }

    const initCalc = calcBiologicalRiskScoreAndLevel(sev, prob);
    const resSev = clamp(sev - (isVersionOne ? 1 : 2), 1, sev);
    const resProb = clamp(prob - 1, 1, prob);
    const resCalc = calcBiologicalRiskScoreAndLevel(resSev, resProb);
    const safeResScore = Math.min(resCalc.score, initCalc.score);

    base.severity = sev;
    base.probability = prob;
    base.bioInitialScore = initCalc.score;
    base.bioInitialRL = initCalc.level;
    base.residualSeverity = resSev;
    base.residualProbability = resProb;
    base.bioResidualScore = safeResScore;
    base.bioResidualRL = scoreToRiskLevel(safeResScore);
    return base;
  }

  // Psychosocial
  const initScore = targetRank;
  const resScore = isVersionOne
    ? Math.max(1, initScore - (initScore >= 4 ? 1 : 0))
    : Math.max(1, initScore - (initScore >= 3 ? 2 : initScore === 2 ? 1 : 0));
  const safeRes = Math.min(resScore, initScore);

  base.stressRiskRank = initScore;
  base.stressUnfavorableScore = initScore;
  base.stressInitialRL = scoreToRiskLevel(initScore);
  base.stressResidualScore = safeRes;
  base.stressResidualRL = scoreToRiskLevel(safeRes);
  return base;
}

function selectTargetJobs(
  jobs: ReadonlyArray<ExposureJobItem>,
  realAssessedJobIds: ReadonlySet<string>,
  targetCount: number,
  rng: () => number
): ExposureJobItem[] {
  const candidates = jobs.filter(
    (j) =>
      !realAssessedJobIds.has(j.id) &&
      !j.cohraWorksheet &&
      (!j.activities || j.activities.length === 0)
  );

  // Group candidates by complexId -> unitId -> jobs
  const byComplex = new Map<string, Map<string, ExposureJobItem[]>>();
  for (const job of candidates) {
    let unitMap = byComplex.get(job.complexId);
    if (!unitMap) {
      unitMap = new Map();
      byComplex.set(job.complexId, unitMap);
    }
    const list = unitMap.get(job.unitId) || [];
    list.push(job);
    unitMap.set(job.unitId, list);
  }

  // Shuffle units and prefer higher workerCount/operational jobs within each unit
  const complexQueues: Array<{
    complexId: string;
    unitQueues: Array<{ unitId: string; jobs: ExposureJobItem[] }>;
    unitCursor: number;
  }> = [];

  for (const [complexId, unitMap] of byComplex.entries()) {
    const unitQueues: Array<{ unitId: string; jobs: ExposureJobItem[] }> = [];
    for (const [unitId, unitJobs] of unitMap.entries()) {
      const sorted = [...unitJobs].sort((a, b) => (b.workerCount || 1) - (a.workerCount || 1));
      const shuffled = shuffleDeterministic(sorted.slice(0, 6), rng);
      unitQueues.push({ unitId, jobs: shuffled });
    }
    complexQueues.push({
      complexId,
      unitQueues: shuffleDeterministic(unitQueues, rng),
      unitCursor: 0,
    });
  }

  const picked: ExposureJobItem[] = [];
  const pickedIds = new Set<string>();
  let progress = true;

  while (picked.length < targetCount && progress) {
    progress = false;
    for (const cq of complexQueues) {
      if (picked.length >= targetCount) break;
      if (cq.unitQueues.length === 0) continue;

      for (let attempt = 0; attempt < cq.unitQueues.length; attempt += 1) {
        const uq = cq.unitQueues[cq.unitCursor % cq.unitQueues.length];
        cq.unitCursor += 1;
        const nextJob = uq.jobs.find((j) => !pickedIds.has(j.id));
        if (nextJob) {
          picked.push(nextJob);
          pickedIds.add(nextJob.id);
          progress = true;
          break;
        }
      }
    }
  }

  return picked;
}

function selectCatalogFactorsForJob(
  targetCount: number,
  rng: () => number
): CohraCatalogItem[] {
  const safeCount = clamp(targetCount, 8, Math.min(42, COHRA_EXPOSURE_CATALOG.length));
  const byCat = new Map<FiveHazardCategory, CohraCatalogItem[]>();
  for (const cat of FIVE_CATEGORIES_ORDER) {
    byCat.set(
      cat,
      shuffleDeterministic(
        COHRA_EXPOSURE_CATALOG.filter((item) => item.category === cat),
        rng
      )
    );
  }

  const chosen: CohraCatalogItem[] = [];
  const chosenKeys = new Set<string>();

  const pushUnique = (item: CohraCatalogItem | undefined) => {
    if (!item || chosenKeys.has(item.catalogKey)) return false;
    chosenKeys.add(item.catalogKey);
    chosen.push(item);
    return true;
  };

  // Guarantee multi-category representation including key physical & psychosocial dimensions
  pushUnique(COHRA_EXPOSURE_CATALOG.find((c) => c.catalogKey === 'phy_noise'));
  pushUnique(COHRA_EXPOSURE_CATALOG.find((c) => c.catalogKey === 'phy_wbgt'));
  for (const cat of FIVE_CATEGORIES_ORDER) {
    const pool = byCat.get(cat) || [];
    for (const item of pool.slice(0, cat === 'psychosocial' ? 3 : 2)) {
      if (chosen.length >= safeCount) break;
      pushUnique(item);
    }
  }

  // Fill remaining slots proportionally from shuffled full catalog
  const remainingPool = shuffleDeterministic(COHRA_EXPOSURE_CATALOG, rng);
  for (const item of remainingPool) {
    if (chosen.length >= safeCount) break;
    pushUnique(item);
  }

  return chosen;
}

function buildActivitiesFromFactors(
  jobId: string,
  factors: ReadonlyArray<CohraCatalogItem>,
  isoTimestamp: string
): ExposureJobActivity[] {
  const activityCount = factors.length <= 12 ? 2 : factors.length <= 24 ? 3 : 4;
  const buckets: ActivityExposureItem[][] = Array.from({ length: activityCount }, () => []);

  factors.forEach((item, idx) => {
    let bucketIdx = idx % activityCount;
    if (activityCount >= 3 && item.category === 'psychosocial') {
      bucketIdx = activityCount - 1;
    } else if (activityCount >= 3 && item.category === 'chemical') {
      bucketIdx = 1;
    }
    buckets[bucketIdx].push({
      id: `DEMO-EXP-${jobId}-${idx + 1}`,
      category: item.category,
      catalogKey: item.catalogKey,
      agentName: item.name,
      unit: item.unit,
      consequence: item.defaultConsequence,
    });
  });

  const result: ExposureJobActivity[] = [];
  for (let idx = 0; idx < buckets.length; idx += 1) {
    const exposures = buckets[idx];
    if (exposures.length === 0) continue;
    const tpl = DEMO_ACTIVITY_TEMPLATES[idx % DEMO_ACTIVITY_TEMPLATES.length];
    result.push({
      id: `DEMO-ACT-${jobId}-${idx + 1}`,
      title: tpl.title,
      taskType: tpl.taskType,
      frequency: tpl.frequency,
      durationMinutes: tpl.durationMinutes,
      description: tpl.description,
      exposures,
      createdAt: isoTimestamp,
      updatedAt: isoTimestamp,
      isDemo: true,
    });
  }
  return result;
}

export async function clearDemoSeed(): Promise<ClearDemoSummary> {
  if (!localDb.isInitialized()) {
    await localDb.init({ skipBackgroundPostgresSync: true });
  }
  await initLocalPostgresDatabase();

  const dbCounts = await withDbTransaction(async (run) => {
    const deletedActions = await run<{ id: string }>(
      `DELETE FROM corrective_actions WHERE is_demo = TRUE RETURNING id;`
    );
    const deletedFactors = await run<{ id: number }>(
      `DELETE FROM risk_factor_results WHERE is_demo = TRUE RETURNING id;`
    );
    const deletedAssessments = await run<{ id: number }>(
      `DELETE FROM risk_assessments WHERE is_demo = TRUE RETURNING id;`
    );
    const remAssessments = await run<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM risk_assessments;`
    );
    const remActions = await run<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM corrective_actions;`
    );

    return {
      deletedActions: deletedActions.length,
      deletedFactors: deletedFactors.length,
      deletedAssessments: deletedAssessments.length,
      remainingRealAssessments: Number(remAssessments[0]?.cnt ?? 0),
      remainingRealCorrectiveActions: Number(remActions[0]?.cnt ?? 0),
    };
  });

  const db = localDb.getDb();
  let clearedJobWorksheets = 0;

  for (const job of db.exposureJobs || []) {
    let modified = false;
    if (job.cohraWorksheet?.isDemo === true) {
      delete job.cohraWorksheet;
      clearedJobWorksheets += 1;
      modified = true;
    }
    if (Array.isArray(job.activities) && job.activities.some((a) => a.isDemo === true)) {
      job.activities = job.activities.filter((a) => a.isDemo !== true);
      if (job.activities.length === 0) {
        job.exposureAgents = [];
      } else {
        job.exposureAgents = Array.from(
          new Set(
            job.activities.flatMap((a) =>
              (a.exposures || []).map((e) => e.agentName?.trim()).filter(Boolean)
            )
          )
        );
      }
      modified = true;
    }
    if (modified) {
      job.updatedAt = new Date().toISOString();
    }
  }

  const beforeActionsCount = db.correctiveActions.length;
  db.correctiveActions = db.correctiveActions.filter((a) => a.isDemo !== true);
  const removedJsonActions = beforeActionsCount - db.correctiveActions.length;

  localDb.saveJsonOnlySync();
  await checkpointDatabase();

  return {
    deletedAssessments: dbCounts.deletedAssessments,
    deletedFactors: dbCounts.deletedFactors,
    deletedActions: Math.max(dbCounts.deletedActions, removedJsonActions),
    clearedJobWorksheets,
    remainingRealAssessments: dbCounts.remainingRealAssessments,
    remainingRealCorrectiveActions: dbCounts.remainingRealCorrectiveActions,
  };
}

export async function runDemoSeed(): Promise<DemoSeedSummary> {
  const rng = createSeededRng(20261121);

  if (!localDb.isInitialized()) {
    await localDb.init({ skipBackgroundPostgresSync: true });
  }
  await initLocalPostgresDatabase();

  // Idempotent reset of prior demo data only (never touches real non-demo records)
  await clearDemoSeed();

  const hierarchy = localDb.getExposureHierarchy();
  await upsertExposureHierarchyToPostgres({
    complexes: hierarchy.complexes,
    units: hierarchy.units,
    jobs: hierarchy.jobs,
  });

  const realAssessmentRows = await executeSql<{ job_id: string }>(
    `SELECT DISTINCT job_id FROM risk_assessments WHERE is_demo = FALSE;`
  );
  const realAssessedJobIds = new Set(realAssessmentRows.map((r) => r.job_id));

  const targetJobs = selectTargetJobs(hierarchy.jobs, realAssessedJobIds, 40, rng);
  const complexNameMap = new Map(hierarchy.complexes.map((c) => [c.id, c.name]));
  const unitNameMap = new Map(hierarchy.units.map((u) => [u.id, u.name]));

  const now = new Date();
  let multiVersionJobs = 0;
  let overdueReviewJobs = 0;
  let totalAssessmentsInserted = 0;
  let totalFactorsInserted = 0;
  let minFactorsPerJob = Number.POSITIVE_INFINITY;
  let maxFactorsPerJob = 0;

  const riskDist = { veryHigh: 0, high: 0, moderate: 0, low: 0, negligible: 0 };

  // Predefined complexity profile spread across [8 .. 42] factors
  const factorCountBands: number[] = [];
  for (let i = 0; i < targetJobs.length; i += 1) {
    if (i < 10) factorCountBands.push(8 + Math.floor(rng() * 7)); // 8..14
    else if (i < 24) factorCountBands.push(15 + Math.floor(rng() * 12)); // 15..26
    else factorCountBands.push(27 + Math.floor(rng() * 16)); // 27..42
  }
  const shuffledFactorCounts = shuffleDeterministic(factorCountBands, rng);

  // Assign indices for >12 months overdue (10 jobs) and 2-version jobs (12 jobs)
  const indices = targetJobs.map((_, idx) => idx);
  const overdueIndexSet = new Set(indices.slice(0, 10));
  const twoVersionIndexSet = new Set([...indices.slice(0, 2), ...indices.slice(10, 20)]);

  for (let i = 0; i < targetJobs.length; i += 1) {
    const job = targetJobs[i];
    const desiredFactorCount = shuffledFactorCounts[i] ?? 16;
    const isOverdueReview = overdueIndexSet.has(i);
    const hasTwoVersions = twoVersionIndexSet.has(i);

    if (isOverdueReview) overdueReviewJobs += 1;
    if (hasTwoVersions) multiVersionJobs += 1;

    const latestDaysAgo = isOverdueReview
      ? 395 + Math.floor(rng() * 210) // ~13 to 20 months ago
      : 14 + Math.floor(rng() * 300); // ~0.5 to 10.5 months ago

    const latestDateObj = addDays(now, -latestDaysAgo);
    const latestJalali = gregorianToJalaliInfo(latestDateObj).jalaliDate;

    const selectedFactors = selectCatalogFactorsForJob(desiredFactorCount, rng);
    minFactorsPerJob = Math.min(minFactorsPerJob, selectedFactors.length);
    maxFactorsPerJob = Math.max(maxFactorsPerJob, selectedFactors.length);

    const activities = buildActivitiesFromFactors(job.id, selectedFactors, latestDateObj.toISOString());

    const trainingCount = 2 + Math.floor(rng() * 3);
    const trainingCourses = shuffleDeterministic(DEMO_TRAINING_CATALOG, rng).slice(0, trainingCount);

    const preparer = pickRandom(DEMO_PREPARERS, rng);
    const reviewer = pickRandom(DEMO_REVIEWERS, rng);
    const approver = pickRandom(DEMO_APPROVERS, rng);

    const targetRanks = selectedFactors.map(() => rollTargetRank(rng, hasTwoVersions ? 'v1' : 'single'));

    if (hasTwoVersions) {
      const v1DateObj = addDays(latestDateObj, -(210 + Math.floor(rng() * 180)));
      const v1Jalali = gregorianToJalaliInfo(v1DateObj).jalaliDate;
      const v1RowsByKey: Record<string, CohraWorksheetRowValues> = {};
      selectedFactors.forEach((factor, fIdx) => {
        const key = buildUnionKey({
          category: factor.category,
          catalogKey: factor.catalogKey,
          agentName: factor.name,
        });
        v1RowsByKey[key] = buildFactorValuesForTarget(factor, targetRanks[fIdx], rng, true);
      });

      const v1Worksheet: JobCohraWorksheetData = {
        shiftHours: job.exposureDurationHours || '۸ ساعت (روزکار / نوبت‌کاری)',
        workNature: job.workType || 'عملیاتی',
        workerCountOverride: job.workerCount || 1,
        segCode: job.segGroup || `SEG-${String(i + 1).padStart(2, '0')}`,
        assessmentDate: v1Jalali,
        status: 'reviewed',
        rowsByKey: v1RowsByKey,
        trainingCourses,
        preparedByName: preparer,
        preparedByDate: v1Jalali,
        reviewedByName: reviewer,
        reviewedByDate: v1Jalali,
        approvedByName: 'مدیرعامل / نماینده مدیریت مجتمع',
        approvedByDate: v1Jalali,
        updatedAt: v1DateObj.toISOString(),
        isDemo: true,
      };

      const v1JobSnapshot: ExposureJobItem = {
        ...job,
        activities,
        cohraWorksheet: v1Worksheet,
      };

      const v1Sync = await syncJobCohraWorksheetToRelational(v1JobSnapshot, {
        idempotent: false,
        complexName: complexNameMap.get(job.complexId),
        unitName: unitNameMap.get(job.unitId),
      });
      if (!v1Sync.skipped) {
        totalAssessmentsInserted += 1;
        totalFactorsInserted += v1Sync.factorCount;
      }
    }

    // Build latest version (v2 or single v1)
    const latestRowsByKey: Record<string, CohraWorksheetRowValues> = {};
    selectedFactors.forEach((factor, fIdx) => {
      const baseRank = targetRanks[fIdx];
      const latestRank: 1 | 2 | 3 | 4 | 5 =
        hasTwoVersions && baseRank >= 3 && rng() < 0.35
          ? ((baseRank - 1) as 1 | 2 | 3 | 4 | 5)
          : baseRank;

      if (latestRank === 5) riskDist.veryHigh += 1;
      else if (latestRank === 4) riskDist.high += 1;
      else if (latestRank === 3) riskDist.moderate += 1;
      else if (latestRank === 2) riskDist.low += 1;
      else riskDist.negligible += 1;

      const key = buildUnionKey({
        category: factor.category,
        catalogKey: factor.catalogKey,
        agentName: factor.name,
      });
      latestRowsByKey[key] = buildFactorValuesForTarget(factor, latestRank, rng, false);
    });

    const latestStatus: CohraAssessmentStatus =
      isOverdueReview ? (rng() < 0.5 ? 'reviewed' : 'approved') : rng() < 0.72 ? 'approved' : rng() < 0.9 ? 'reviewed' : 'draft';

    const latestWorksheet: JobCohraWorksheetData = {
      shiftHours: job.exposureDurationHours || '۸ ساعت (روزکار / نوبت‌کاری)',
      workNature: job.workType || 'عملیاتی',
      workerCountOverride: job.workerCount || 1,
      segCode: job.segGroup || `SEG-${String(i + 1).padStart(2, '0')}`,
      assessmentDate: latestJalali,
      status: latestStatus,
      rowsByKey: latestRowsByKey,
      trainingCourses,
      preparedByName: preparer,
      preparedByDate: latestJalali,
      reviewedByName: reviewer,
      reviewedByDate: latestJalali,
      approvedByName: latestStatus === 'approved' ? approver : 'مدیرعامل / نماینده مدیریت مجتمع',
      approvedByDate: latestJalali,
      updatedAt: latestDateObj.toISOString(),
      isDemo: true,
    };

    job.activities = activities;
    job.exposureAgents = Array.from(new Set(selectedFactors.map((f) => f.name)));
    job.cohraWorksheet = latestWorksheet;
    job.updatedAt = latestDateObj.toISOString();

    const latestSync = await syncJobCohraWorksheetToRelational(job, {
      idempotent: false,
      complexName: complexNameMap.get(job.complexId),
      unitName: unitNameMap.get(job.unitId),
    });
    if (!latestSync.skipped) {
      totalAssessmentsInserted += 1;
      totalFactorsInserted += latestSync.factorCount;
    }
  }

  // Create ~18 linked Demo Corrective Actions across open / in_progress / overdue / done
  const highRiskDemoFactorRows = await executeSql<{
    factor_result_id: number;
    job_id: string;
    job_title: string;
    complex_name: string;
    unit_name: string;
    category: FiveHazardCategory;
    factor_name: string;
    initial_level_rank: number;
    initial_score: string | number | null;
    residual_score: string | number | null;
    recommended_controls: string | null;
  }>(`
    WITH latest_demo AS (
      SELECT DISTINCT ON (job_id) id, job_id
      FROM risk_assessments
      WHERE is_demo = TRUE
      ORDER BY job_id, version DESC, id DESC
    )
    SELECT
      rfr.id AS factor_result_id,
      ld.job_id,
      j.title AS job_title,
      c.name AS complex_name,
      u.name AS unit_name,
      rfr.category::text AS category,
      rfr.factor_name,
      rfr.initial_level_rank,
      rfr.initial_score,
      rfr.residual_score,
      rfr.recommended_controls
    FROM risk_factor_results rfr
    INNER JOIN latest_demo ld ON ld.id = rfr.assessment_id
    INNER JOIN exposure_jobs j ON j.id = ld.job_id
    INNER JOIN exposure_units u ON u.id = j.unit_id
    INNER JOIN exposure_complexes c ON c.id = j.complex_id
    WHERE rfr.is_demo = TRUE AND rfr.initial_level_rank >= 3
    ORDER BY rfr.initial_level_rank DESC, rfr.initial_score DESC NULLS LAST, rfr.id ASC
    LIMIT 18;
  `);

  const actionPlanStatuses: ReadonlyArray<{
    uiStatus: 'برنامه‌ریزی‌شده' | 'در حال اجرا' | 'تکمیل‌شده' | 'نیاز به تأیید بودجه';
    dueOffsetDays: number;
    completedOffsetDays?: number;
    controlLevel: ControlHierarchyType;
    estimatedCost: 'پایین (OPEX)' | 'متوسط (سرمایه‌ای محدود)' | 'بالا (CAPEX)';
  }> = [
    { uiStatus: 'در حال اجرا', dueOffsetDays: -45, controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)', estimatedCost: 'بالا (CAPEX)' },
    { uiStatus: 'برنامه‌ریزی‌شده', dueOffsetDays: -28, controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)', estimatedCost: 'متوسط (سرمایه‌ای محدود)' },
    { uiStatus: 'در حال اجرا', dueOffsetDays: 35, controlLevel: 'تجهیزات حفاظت فردی (PPE)', estimatedCost: 'پایین (OPEX)' },
    { uiStatus: 'تکمیل‌شده', dueOffsetDays: -20, completedOffsetDays: -25, controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)', estimatedCost: 'متوسط (سرمایه‌ای محدود)' },
    { uiStatus: 'نیاز به تأیید بودجه', dueOffsetDays: -75, controlLevel: 'جایگزینی (Substitution)', estimatedCost: 'بالا (CAPEX)' },
    { uiStatus: 'برنامه‌ریزی‌شده', dueOffsetDays: 60, controlLevel: 'کنترل‌های مدیریتی و اجرایی (Administrative)', estimatedCost: 'پایین (OPEX)' },
    { uiStatus: 'در حال اجرا', dueOffsetDays: -18, controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)', estimatedCost: 'متوسط (سرمایه‌ای محدود)' },
    { uiStatus: 'تکمیل‌شده', dueOffsetDays: -40, completedOffsetDays: -42, controlLevel: 'تجهیزات حفاظت فردی (PPE)', estimatedCost: 'پایین (OPEX)' },
    { uiStatus: 'در حال اجرا', dueOffsetDays: 45, controlLevel: 'کنترل‌های مدیریتی و اجرایی (Administrative)', estimatedCost: 'پایین (OPEX)' },
    { uiStatus: 'نیاز به تأیید بودجه', dueOffsetDays: -95, controlLevel: 'حذف خطر (Elimination)', estimatedCost: 'بالا (CAPEX)' },
    { uiStatus: 'برنامه‌ریزی‌شده', dueOffsetDays: 90, controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)', estimatedCost: 'بالا (CAPEX)' },
    { uiStatus: 'تکمیل‌شده', dueOffsetDays: -10, completedOffsetDays: -14, controlLevel: 'کنترل‌های مدیریتی و اجرایی (Administrative)', estimatedCost: 'پایین (OPEX)' },
    { uiStatus: 'در حال اجرا', dueOffsetDays: -62, controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)', estimatedCost: 'متوسط (سرمایه‌ای محدود)' },
    { uiStatus: 'برنامه‌ریزی‌شده', dueOffsetDays: 25, controlLevel: 'تجهیزات حفاظت فردی (PPE)', estimatedCost: 'پایین (OPEX)' },
    { uiStatus: 'در حال اجرا', dueOffsetDays: 55, controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)', estimatedCost: 'متوسط (سرمایه‌ای محدود)' },
    { uiStatus: 'تکمیل‌شده', dueOffsetDays: -5, completedOffsetDays: -9, controlLevel: 'کنترل‌های مهندسی و فنی (Engineering)', estimatedCost: 'متوسط (سرمایه‌ای محدود)' },
    { uiStatus: 'برنامه‌ریزی‌شده', dueOffsetDays: -34, controlLevel: 'کنترل‌های مدیریتی و اجرایی (Administrative)', estimatedCost: 'پایین (OPEX)' },
    { uiStatus: 'برنامه‌ریزی‌شده', dueOffsetDays: 75, controlLevel: 'جایگزینی (Substitution)', estimatedCost: 'بالا (CAPEX)' },
  ];

  const db = localDb.getDb();
  const actionsForSync: CorrectiveActionSyncInput[] = [];

  highRiskDemoFactorRows.forEach((row, idx) => {
    const plan = actionPlanStatuses[idx % actionPlanStatuses.length];
    const meta = CATEGORY_CHAPTER_META[row.category] || CATEGORY_CHAPTER_META.physical;
    const dueDateObj = addDays(now, plan.dueOffsetDays);
    const dueInfo = gregorianToJalaliInfo(dueDateObj);
    const createdObj = addDays(now, Math.min(-120, plan.dueOffsetDays - 60));
    const completedObj =
      plan.completedOffsetDays !== undefined ? addDays(now, plan.completedOffsetDays) : null;
    const responsible = DEMO_RESPONSIBLE_PARTIES[idx % DEMO_RESPONSIBLE_PARTIES.length];
    const reduction = 55 + Math.floor(rng() * 35);
    const id = `DEMO-CAP-${String(idx + 1).padStart(3, '0')}`;
    const title = `کنترل ${row.factor_name} — ${row.job_title}`;
    const description =
      row.recommended_controls ||
      `اجرای اقدامات کنترلی مهندسی و اجرایی برای کاهش مواجهه ${row.factor_name} در واحد ${row.unit_name} (${row.complex_name})`;

    actionsForSync.push({
      id,
      companyId: 'ORG-BIPC',
      chapterNumber: meta.chapterNumber,
      chapterTitle: meta.chapterTitle,
      hazardCategory: meta.hazardCategory,
      hazardSource: `${row.factor_name} (${row.complex_name} / ${row.unit_name})`,
      controlLevel: plan.controlLevel,
      title,
      description,
      responsibleParty: responsible,
      targetTimeline: dueInfo.jalaliDate,
      estimatedCost: plan.estimatedCost,
      riskReductionPercent: reduction,
      alarpImpact: `کاهش ${reduction}٪ بار مواجهه شغلی به سطح قابل تحمل ALARP`,
      status: plan.uiStatus,
      referenceStandard: meta.standard,
      initialRiskScore: row.initial_score !== null ? `نمره ${row.initial_score}` : 'سطح بالا',
      residualRiskScore: row.residual_score !== null ? `نمره ${row.residual_score}` : 'سطح کنترل‌شده',
      disproportionFactor: plan.estimatedCost === 'بالا (CAPEX)' ? '3.4 : 1' : '1.8 : 1',
      aiRationale: 'اقدام پیشنهادی بر اساس اولویت‌بندی ریسک کاربرگ COHRA و ارزیابی ALARP',
      jobId: row.job_id,
      factorResultId: Number(row.factor_result_id),
      dueDate: dueInfo.gregorianDate,
      completedAt: completedObj ? completedObj.toISOString() : null,
      createdAt: createdObj.toISOString(),
      isDemo: true,
    });

    db.correctiveActions.push({
      id,
      chapterNumber: meta.chapterNumber,
      chapterTitle: meta.chapterTitle,
      hazardCategory: meta.hazardCategory,
      hazardSource: `${row.factor_name} (${row.complex_name} / ${row.unit_name})`,
      controlLevel: plan.controlLevel,
      title,
      description,
      responsibleParty: responsible,
      targetTimeline: dueInfo.jalaliDate,
      estimatedCost: plan.estimatedCost,
      riskReductionPercent: reduction,
      alarpImpact: `کاهش ${reduction}٪ بار مواجهه شغلی به سطح قابل تحمل ALARP`,
      status: plan.uiStatus,
      referenceStandard: meta.standard,
      initialRiskScore: row.initial_score !== null ? `نمره ${row.initial_score}` : 'سطح بالا',
      residualRiskScore: row.residual_score !== null ? `نمره ${row.residual_score}` : 'سطح کنترل‌شده',
      disproportionFactor: plan.estimatedCost === 'بالا (CAPEX)' ? '3.4 : 1' : '1.8 : 1',
      aiRationale: 'اقدام پیشنهادی بر اساس اولویت‌بندی ریسک کاربرگ COHRA و ارزیابی ALARP',
      sourceAssessmentId: null,
      jobId: row.job_id,
      factorResultId: Number(row.factor_result_id),
      dueDate: dueInfo.gregorianDate,
      completedAt: completedObj ? completedObj.toISOString() : null,
      isDemo: true,
      createdAt: createdObj.toISOString(),
    });
  });

  await syncCorrectiveActionsToPostgres(actionsForSync);

  localDb.saveJsonOnlySync();
  await checkpointDatabase();

  const preservedCounts = await executeSql<{
    real_assessments: string | number;
    real_actions: string | number;
  }>(`
    SELECT
      (SELECT COUNT(*) FROM risk_assessments WHERE is_demo = FALSE) AS real_assessments,
      (SELECT COUNT(*) FROM corrective_actions WHERE is_demo = FALSE) AS real_actions;
  `);

  return {
    seededJobs: targetJobs.length,
    multiVersionJobs,
    overdueReviewJobs,
    totalAssessmentsInserted,
    totalFactorsInserted,
    minFactorsPerJob: Number.isFinite(minFactorsPerJob) ? minFactorsPerJob : 0,
    maxFactorsPerJob,
    seededCorrectiveActions: actionsForSync.length,
    riskDistribution: riskDist,
    preservedRealAssessments: Number(preservedCounts[0]?.real_assessments ?? 0),
    preservedRealCorrectiveActions: Number(preservedCounts[0]?.real_actions ?? 0),
  };
}
