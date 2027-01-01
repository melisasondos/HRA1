import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  ActivityExposureItem,
  CorrectiveActionItem,
  ExposureComplexItem,
  ExposureJobItem,
  ExposureUnitItem,
  FiveHazardCategory,
  JobCohraWorksheetData,
  NormalizedActionStatus,
  RiskLevelSource,
} from '../types.ts';
import {
  buildUnionKey,
  COHRA_EXPOSURE_CATALOG,
  computeJobUnionExposures,
  findCatalogItem,
} from './cohraExposureCatalog.ts';
import { calculateRealCohraFactorAssessment } from '../services/cohraExposureCalculator.ts';
import {
  DATA_DIR,
  executeSql,
  isExternalPostgresConfigured,
  SqlParam,
  SqlRow,
  SqlRunner,
  withDbTransaction,
} from './index.ts';
import {
  gregorianToJalaliInfo,
  normalizeDigitsToAscii,
  parseFlexibleDateToGregorianAndJalali,
} from './jalaliDate.ts';
import {
  DEFAULT_CONTROL_RULES_SEED,
  mapStatusCodeToLegacyPgStatus,
  normalizeActionStatusCode,
  normalizeControlLevelCode,
  resolveResponsibleRole,
} from '../services/correctiveActionRulesEngine.ts';
import {
  formatRiskRankFa,
  loadJobFullSnapshotWithRunner,
  recordJobChange,
  recordJobSnapshotDiff,
  type JobChangeActorContext,
  type JobChangeEntryInput,
} from '../server/jobChangeHistoryService.ts';

export interface RiskLevelSeed {
  rank: 1 | 2 | 3 | 4 | 5;
  code: 'negligible' | 'low' | 'moderate' | 'high' | 'very_high';
  labelFa: string;
  labelEn: string;
  colorHex: string;
  sortOrder: number;
}

export const RISK_LEVEL_REFERENCE: readonly RiskLevelSeed[] = [
  {
    rank: 5,
    code: 'very_high',
    labelFa: 'خیلی بالا',
    labelEn: 'Very High',
    colorHex: '#8B1E2E',
    sortOrder: 5,
  },
  {
    rank: 4,
    code: 'high',
    labelFa: 'بالا',
    labelEn: 'High',
    colorHex: '#D1495B',
    sortOrder: 4,
  },
  {
    rank: 3,
    code: 'moderate',
    labelFa: 'متوسط',
    labelEn: 'Moderate',
    colorHex: '#E9A23B',
    sortOrder: 3,
  },
  {
    rank: 2,
    code: 'low',
    labelFa: 'پایین',
    labelEn: 'Low',
    colorHex: '#68A84F',
    sortOrder: 2,
  },
  {
    rank: 1,
    code: 'negligible',
    labelFa: 'ناچیز',
    labelEn: 'Negligible',
    colorHex: '#4CA66B',
    sortOrder: 1,
  },
];

export interface NormalizedFactorRow {
  category: FiveHazardCategory;
  factorKey: string;
  factorName: string;
  measuredValue: number | null;
  measuredText: string | null;
  oel: number | null;
  al: number | null;
  unitOfMeasure: string | null;
  initialEr: number | null;
  initialHr: number | null;
  initialScore: number | null;
  initialLevelRank: 1 | 2 | 3 | 4 | 5 | null;
  levelSource: RiskLevelSource;
  levelBasis: string | null;
  initialErDefault: number | null;
  initialHrDefault: number | null;
  initialScoreDefault: number | null;
  residualEr: number | null;
  residualHr: number | null;
  residualScore: number | null;
  residualLevelRank: 1 | 2 | 3 | 4 | 5 | null;
  hazardCode: string | null;
  hazardGroup: string | null;
  consequence: string | null;
  recommendedControls: string | null;
}

let relationalSchemaReadyPromise: Promise<void> | null = null;

/**
 * Normalizes disparate risk level strings/scores across physical, chemical,
 * ergonomic, biological, and psychosocial categories into rank 1..5 (or null if unassessed).
 */
export function mapRiskLevelToRank(
  rawLevel?: string | null,
  fallbackScore?: number | null
): 1 | 2 | 3 | 4 | 5 | null {
  const clean = (rawLevel || '').trim().toLowerCase();
  if (
    clean.includes('خیلی بالا') ||
    clean.includes('بسیار بالا') ||
    clean === 'very high' ||
    clean === 'very_high'
  ) {
    return 5;
  }
  if (clean === 'بالا' || clean === 'high') {
    return 4;
  }
  if (clean.includes('متوسط') || clean === 'moderate' || clean === 'medium') {
    return 3;
  }
  if (clean.includes('پایین') || clean === 'کم' || clean === 'low') {
    return 2;
  }
  if (clean.includes('ناچیز') || clean === 'negligible' || clean === 'trivial') {
    return 1;
  }

  if (typeof fallbackScore === 'number' && Number.isFinite(fallbackScore) && fallbackScore > 0) {
    if (fallbackScore >= 5) return 5;
    if (fallbackScore >= 4) return 4;
    if (fallbackScore >= 3) return 3;
    if (fallbackScore >= 2) return 2;
    return 1;
  }
  return null;
}

export function deriveChemicalHazardGroup(
  hr?: number | null,
  hazardCode?: string | null
): string | null {
  const codeUpper = (hazardCode || '').toUpperCase();
  if (
    hr === 5 ||
    codeUpper.includes('H350') ||
    codeUpper.includes('H340') ||
    codeUpper.includes('H330') ||
    codeUpper.includes('H300')
  ) {
    return 'Group E';
  }
  if (hr === 4 || codeUpper.includes('H314') || codeUpper.includes('H372')) {
    return 'Group D';
  }
  if (hr === 3 || codeUpper.includes('H335') || codeUpper.includes('H317')) {
    return 'Group C';
  }
  if (hr === 2) return 'Group B';
  if (hr === 1) return 'Group A';
  return null;
}

export function parseNumericMetric(raw?: string | number | null): number | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : null;
  }
  const normalized = normalizeDigitsToAscii(raw).trim();
  if (!normalized) return null;
  if (normalized.includes('%') || normalized.includes('٪')) return null;

  const match = normalized.match(/-?\d+(?:\.\d+)?/);
  if (!match) return null;
  const num = Number(match[0]);
  return Number.isFinite(num) ? num : null;
}

export function mapActionStatusToNormalized(
  rawStatus?: string | null,
  dueDateIso?: string | null
): NormalizedActionStatus {
  const clean = (rawStatus || '').trim().toLowerCase();
  if (clean === 'done' || clean.includes('تکمیل') || clean.includes('خاتمه')) {
    return 'done';
  }
  if (clean === 'in_progress' || clean.includes('در حال اجرا')) {
    return 'in_progress';
  }
  if (clean === 'overdue' || clean.includes('تاخیر') || clean.includes('عقب')) {
    return 'overdue';
  }
  if (dueDateIso) {
    const todayIso = new Date().toISOString().slice(0, 10);
    if (dueDateIso < todayIso) {
      return 'overdue';
    }
  }
  return 'open';
}

function inferAssessmentStatus(
  worksheet: JobCohraWorksheetData
): 'draft' | 'reviewed' | 'approved' {
  if (
    worksheet.status === 'draft' ||
    worksheet.status === 'reviewed' ||
    worksheet.status === 'approved'
  ) {
    return worksheet.status;
  }
  const hasCustomApproved =
    Boolean(worksheet.approvedByDate?.trim()) &&
    Boolean(worksheet.approvedByName?.trim()) &&
    worksheet.approvedByName.trim() !== 'مدیرعامل / نماینده مدیریت مجتمع';
  if (hasCustomApproved) return 'approved';

  const hasCustomReviewed =
    Boolean(worksheet.reviewedByDate?.trim()) &&
    Boolean(worksheet.reviewedByName?.trim()) &&
    worksheet.reviewedByName.trim() !== 'رئیس / مدیر HSE';
  if (hasCustomReviewed) return 'reviewed';

  return 'draft';
}

function inferCategoryFromKey(key: string): FiveHazardCategory {
  if (key.startsWith('chemical::') || key.startsWith('chem_')) return 'chemical';
  if (key.startsWith('ergonomic::') || key.startsWith('erg_')) return 'ergonomic';
  if (key.startsWith('biological::') || key.startsWith('bio_')) return 'biological';
  if (key.startsWith('psychosocial::') || key.startsWith('psy_')) return 'psychosocial';
  return 'physical';
}

function inferFactorNameFromKey(key: string, category: FiveHazardCategory): string {
  const rawSlug = key.includes('::') ? key.split('::').slice(1).join('::') : key;
  const catalogMatch = findCatalogItem(rawSlug, category);
  if (catalogMatch) return catalogMatch.name;

  const byKeyOnly = COHRA_EXPOSURE_CATALOG.find((c) => c.catalogKey === rawSlug);
  if (byKeyOnly) return byKeyOnly.name;

  if (rawSlug.startsWith('custom_')) {
    return rawSlug.slice('custom_'.length).replace(/_/g, ' ').trim() || key;
  }
  return rawSlug.replace(/_/g, ' ').trim() || key;
}

/**
 * Extracts normalized factor rows from both job activity exposures (union)
 * and any extra keys directly saved in `cohraWorksheet.rowsByKey`.
 */
export function extractNormalizedFactorsForJob(
  job: ExposureJobItem,
  worksheet: JobCohraWorksheetData
): NormalizedFactorRow[] {
  const rowsByKey = worksheet.rowsByKey || {};
  const grouped = computeJobUnionExposures(job.activities || [], rowsByKey);
  const exposuresByUnionKey = new Map<string, ActivityExposureItem[]>();

  for (const act of job.activities || []) {
    for (const exp of act.exposures || []) {
      if (!exp.agentName?.trim()) continue;
      const uKey = buildUnionKey(exp);
      const list = exposuresByUnionKey.get(uKey) || [];
      list.push(exp);
      exposuresByUnionKey.set(uKey, list);
    }
  }

  const seenKeys = new Set<string>();
  const result: NormalizedFactorRow[] = [];

  const pushRow = (
    category: FiveHazardCategory,
    factorKey: string,
    factorName: string,
    catalogKey: string | undefined,
    unitFallback: string | undefined,
    values: (typeof rowsByKey)[string],
    savedValues: (typeof rowsByKey)[string] | undefined,
    exposures: ActivityExposureItem[]
  ) => {
    const calculated = calculateRealCohraFactorAssessment({
      category,
      catalogKey,
      agentName: factorName,
      exposures,
      savedValues,
    });

    const unitOfMeasure = calculated.unitOfMeasure || values.unit || unitFallback || null;
    const measuredText = calculated.measuredText;
    const measuredValue = calculated.measuredValue;
    const oel = calculated.oel;
    const al = calculated.al;

    const initialEr = calculated.initialEr;
    const initialHr = calculated.initialHr;
    const initialScore = calculated.initialScore;
    const initialLevelRank = calculated.initialLevelRank;

    let residualEr: number | null = calculated.residualEr;
    let residualHr: number | null = calculated.residualHr;
    let residualScore: number | null = calculated.residualScore;
    let residualLevelRank: 1 | 2 | 3 | 4 | 5 | null = calculated.residualLevelRank;

    if (savedValues?.isManualAssessment && residualLevelRank === null) {
      if (category === 'physical' || category === 'ergonomic') {
        residualEr = values.residualER ?? null;
        residualHr = values.residualHR ?? null;
        residualScore = values.residualRR ?? null;
        residualLevelRank =
          values.residualRL || residualScore !== null
            ? mapRiskLevelToRank(values.residualRL, residualScore)
            : null;
      } else if (category === 'chemical') {
        residualScore = values.residualScore ?? null;
        residualLevelRank =
          values.residualLevel || residualScore !== null
            ? mapRiskLevelToRank(values.residualLevel, residualScore)
            : null;
      } else if (category === 'biological') {
        residualEr = values.residualProbability ?? null;
        residualHr = values.residualSeverity ?? null;
        residualScore = values.bioResidualScore ?? null;
        residualLevelRank =
          values.bioResidualRL || residualScore !== null
            ? mapRiskLevelToRank(values.bioResidualRL, residualScore)
            : null;
      } else {
        residualScore = values.stressResidualScore ?? null;
        residualLevelRank =
          values.stressResidualRL || residualScore !== null
            ? mapRiskLevelToRank(values.stressResidualRL, residualScore)
            : null;
      }
    }

    const hazardCode = category === 'chemical' ? values.hazardCode?.trim() || null : null;
    const hazardGroup =
      category === 'chemical' ? deriveChemicalHazardGroup(initialHr, hazardCode) : null;

    const rawConsequence =
      values.consequence?.trim() ||
      exposures.map((e) => e.consequence?.trim()).filter(Boolean)[0] ||
      null;
    const rawControls =
      values.recommendedControls?.trim() ||
      exposures
        .map((e) => e.requiredControls?.trim() || e.existingControls?.trim())
        .filter(Boolean)
        .join('؛ ') ||
      null;

    result.push({
      category,
      factorKey,
      factorName,
      measuredValue,
      measuredText,
      oel,
      al,
      unitOfMeasure,
      initialEr,
      initialHr,
      initialScore,
      initialLevelRank,
      levelSource: calculated.levelSource,
      levelBasis: calculated.levelBasis,
      initialErDefault: calculated.initialErDefault,
      initialHrDefault: calculated.initialHrDefault,
      initialScoreDefault: calculated.initialScoreDefault,
      residualEr,
      residualHr,
      residualScore,
      residualLevelRank,
      hazardCode,
      hazardGroup,
      consequence: rawConsequence,
      recommendedControls: rawControls,
    });
  };

  const categories: readonly FiveHazardCategory[] = [
    'physical',
    'chemical',
    'ergonomic',
    'biological',
    'psychosocial',
  ];

  for (const cat of categories) {
    for (const row of grouped[cat]) {
      seenKeys.add(row.unionKey);
      pushRow(
        cat,
        row.unionKey,
        row.agentName,
        row.catalogKey,
        row.unit,
        row.values,
        rowsByKey[row.unionKey],
        exposuresByUnionKey.get(row.unionKey) || []
      );
    }
  }

  for (const [key, values] of Object.entries(rowsByKey)) {
    if (seenKeys.has(key) || !values) continue;
    const cat = inferCategoryFromKey(key);
    const factorName = inferFactorNameFromKey(key, cat);
    const rawSlug = key.includes('::') ? key.split('::').slice(1).join('::') : key;
    const matchedCatalog = findCatalogItem(rawSlug, cat, factorName);
    pushRow(
      cat,
      key,
      factorName,
      matchedCatalog?.catalogKey,
      values.unit,
      values,
      values,
      []
    );
  }

  return result;
}

export function computeAssessmentSourceHash(
  job: ExposureJobItem,
  worksheet: JobCohraWorksheetData,
  factors: NormalizedFactorRow[]
): string {
  const payload = {
    jobId: job.id,
    shiftHours: worksheet.shiftHours || '',
    workNature: worksheet.workNature || '',
    workerCount: worksheet.workerCountOverride ?? job.workerCount ?? 1,
    segCode: worksheet.segCode || job.segGroup || '',
    assessmentDate: worksheet.assessmentDate || '',
    status: inferAssessmentStatus(worksheet),
    preparedBy: worksheet.preparedByName || '',
    reviewedBy: worksheet.reviewedByName || '',
    approvedBy: worksheet.approvedByName || '',
    trainingCourses: (worksheet.trainingCourses || []).map((t) => t.trim()).filter(Boolean),
    factors,
  };
  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

async function seedDimDateIfNeeded(): Promise<void> {
  const countRows = await executeSql<{ cnt: string | number }>(
    `SELECT COUNT(*) AS cnt FROM dim_date;`
  );
  const existingCount = Number(countRows[0]?.cnt ?? 0);
  if (existingCount >= 3650) return;

  const start = new Date(Date.UTC(2022, 0, 1));
  const end = new Date(Date.UTC(2031, 11, 31));
  const batchValues: Array<{
    dateKey: string;
    gy: number;
    gm: number;
    gd: number;
    jalaliDate: string;
    jy: number;
    jm: number;
    jd: number;
    monthNameFa: string;
    seasonNum: number;
    seasonFa: string;
    yearMonth: string;
  }> = [];

  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const info = gregorianToJalaliInfo(d);
    batchValues.push({
      dateKey: info.gregorianDate,
      gy: d.getUTCFullYear(),
      gm: d.getUTCMonth() + 1,
      gd: d.getUTCDate(),
      jalaliDate: info.jalaliDate,
      jy: info.jalaliYear,
      jm: info.jalaliMonth,
      jd: info.jalaliDay,
      monthNameFa: info.jalaliMonthNameFa,
      seasonNum: info.jalaliSeasonNumber,
      seasonFa: info.jalaliSeasonFa,
      yearMonth: info.jalaliYearMonth,
    });
  }

  const chunkSize = 400;
  for (let i = 0; i < batchValues.length; i += chunkSize) {
    const chunk = batchValues.slice(i, i + chunkSize);
    const placeholders: string[] = [];
    const params: SqlParam[] = [];
    let idx = 1;
    for (const row of chunk) {
      placeholders.push(
        `($${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++}, $${idx++})`
      );
      params.push(
        row.dateKey,
        row.gy,
        row.gm,
        row.gd,
        row.jalaliDate,
        row.jy,
        row.jm,
        row.jd,
        row.monthNameFa,
        row.seasonNum,
        row.seasonFa,
        row.yearMonth
      );
    }
    await executeSql(
      `
      INSERT INTO dim_date (
        date_key, gregorian_year, gregorian_month, gregorian_day,
        jalali_date, jalali_year, jalali_month, jalali_day,
        jalali_month_name_fa, jalali_season_number, jalali_season_fa, jalali_year_month
      ) VALUES ${placeholders.join(', ')}
      ON CONFLICT (date_key) DO NOTHING;
      `,
      params
    );
  }
}

export async function ensureRelationalCohraSchema(): Promise<void> {
  if (relationalSchemaReadyPromise) {
    return relationalSchemaReadyPromise;
  }

  relationalSchemaReadyPromise = (async () => {
    // 1. Enums
    await executeSql(`
      DO $$ BEGIN
        CREATE TYPE assessment_status AS ENUM ('draft', 'reviewed', 'approved');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await executeSql(`
      DO $$ BEGIN
        CREATE TYPE hazard_category AS ENUM ('physical', 'chemical', 'ergonomic', 'biological', 'psychosocial');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);
    await executeSql(`
      DO $$ BEGIN
        CREATE TYPE corrective_action_status AS ENUM ('open', 'in_progress', 'done', 'overdue');
      EXCEPTION WHEN duplicate_object THEN NULL;
      END $$;
    `);

    // 2. Exposure Organizational Hierarchy
    await executeSql(`
      CREATE TABLE IF NOT EXISTS exposure_complexes (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        theme_color TEXT NOT NULL DEFAULT 'teal',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        merged_into_complex_id TEXT,
        is_official BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE exposure_complexes ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE exposure_complexes ADD COLUMN IF NOT EXISTS merged_into_complex_id TEXT;
      ALTER TABLE exposure_complexes ADD COLUMN IF NOT EXISTS is_official BOOLEAN NOT NULL DEFAULT TRUE;
      CREATE INDEX IF NOT EXISTS idx_exposure_complexes_active ON exposure_complexes(is_active);
    `);

    await executeSql(`
      CREATE TABLE IF NOT EXISTS exposure_units (
        id TEXT PRIMARY KEY,
        complex_id TEXT NOT NULL REFERENCES exposure_complexes(id) ON DELETE CASCADE,
        name TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        merged_into_unit_id TEXT,
        is_official BOOLEAN NOT NULL DEFAULT TRUE,
        source TEXT NOT NULL DEFAULT 'رسمی',
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE exposure_units ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE exposure_units ADD COLUMN IF NOT EXISTS merged_into_unit_id TEXT;
      ALTER TABLE exposure_units ADD COLUMN IF NOT EXISTS is_official BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE exposure_units ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'رسمی';
      CREATE INDEX IF NOT EXISTS idx_exposure_units_complex_id ON exposure_units(complex_id);
      CREATE INDEX IF NOT EXISTS idx_exposure_units_active ON exposure_units(is_active);
    `);

    await executeSql(`
      CREATE TABLE IF NOT EXISTS exposure_jobs (
        id TEXT PRIMARY KEY,
        complex_id TEXT NOT NULL REFERENCES exposure_complexes(id) ON DELETE CASCADE,
        unit_id TEXT NOT NULL REFERENCES exposure_units(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        role_type TEXT NOT NULL DEFAULT 'سایر',
        work_type TEXT DEFAULT '',
        worker_count INT NOT NULL DEFAULT 1,
        official_workers INT,
        contractor_workers INT,
        subcontractor_workers INT,
        daily_work_hours NUMERIC(6, 2),
        seg_group TEXT DEFAULT '',
        exposure_duration_hours TEXT DEFAULT '',
        existing_controls TEXT DEFAULT '',
        exposure_notes TEXT DEFAULT '',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        merged_into_job_id TEXT,
        is_official BOOLEAN NOT NULL DEFAULT TRUE,
        source TEXT NOT NULL DEFAULT 'رسمی',
        profile_headcount INT,
        headcount_source TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS official_workers INT;
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS contractor_workers INT;
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS subcontractor_workers INT;
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS daily_work_hours NUMERIC(6, 2);
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS merged_into_job_id TEXT;
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS is_official BOOLEAN NOT NULL DEFAULT TRUE;
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'رسمی';
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS profile_headcount INT;
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS headcount_source TEXT;
      CREATE INDEX IF NOT EXISTS idx_exposure_jobs_complex_id ON exposure_jobs(complex_id);
      CREATE INDEX IF NOT EXISTS idx_exposure_jobs_unit_id ON exposure_jobs(unit_id);
      CREATE INDEX IF NOT EXISTS idx_exposure_jobs_active ON exposure_jobs(is_active);
    `);

    await executeSql(`
      CREATE TABLE IF NOT EXISTS exposure_job_activities (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES exposure_jobs(id) ON DELETE CASCADE,
        title TEXT NOT NULL,
        task_type TEXT NOT NULL DEFAULT 'روتین',
        frequency TEXT NOT NULL DEFAULT 'روزانه',
        duration_minutes INT NOT NULL DEFAULT 60,
        description TEXT DEFAULT '',
        source_tag TEXT DEFAULT '',
        source_unit_name TEXT,
        import_flags JSONB NOT NULL DEFAULT '[]'::jsonb,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE exposure_job_activities ADD COLUMN IF NOT EXISTS source_unit_name TEXT;
      CREATE INDEX IF NOT EXISTS idx_exposure_job_activities_job_id ON exposure_job_activities(job_id);
      CREATE INDEX IF NOT EXISTS idx_exposure_job_activities_source_tag ON exposure_job_activities(source_tag);
    `);

    await executeSql(`
      CREATE TABLE IF NOT EXISTS exposure_activity_exposures (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES exposure_jobs(id) ON DELETE CASCADE,
        activity_id TEXT NOT NULL REFERENCES exposure_job_activities(id) ON DELETE CASCADE,
        category hazard_category NOT NULL,
        catalog_key TEXT,
        agent_name TEXT NOT NULL,
        normalized_agent_name TEXT NOT NULL,
        unit_of_measure TEXT,
        unit_source TEXT,
        source_or_details TEXT,
        consequence TEXT,
        exposure_duration_text TEXT,
        exposure_duration_hours NUMERIC(8, 3),
        exposure_amount TEXT,
        oel_limit TEXT,
        evaluation_text TEXT,
        existing_controls TEXT,
        required_controls TEXT,
        needs_review BOOLEAN NOT NULL DEFAULT FALSE,
        is_custom_agent BOOLEAN NOT NULL DEFAULT FALSE,
        metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE exposure_activity_exposures ADD COLUMN IF NOT EXISTS unit_source TEXT;
      CREATE INDEX IF NOT EXISTS idx_exposure_act_exp_job_id ON exposure_activity_exposures(job_id);
      CREATE INDEX IF NOT EXISTS idx_exposure_act_exp_activity_id ON exposure_activity_exposures(activity_id);
      CREATE INDEX IF NOT EXISTS idx_exposure_act_exp_unit_source ON exposure_activity_exposures(unit_source);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_exposure_act_exp_upsert
        ON exposure_activity_exposures(job_id, activity_id, category, normalized_agent_name);
    `);

    // 3. Risk Levels Lookup
    await executeSql(`
      CREATE TABLE IF NOT EXISTS risk_levels (
        rank INT PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        label_fa TEXT NOT NULL,
        label_en TEXT NOT NULL,
        color_hex TEXT NOT NULL,
        sort_order INT NOT NULL
      );
    `);

    // Avoid UNIQUE(code) collision when upgrading 4-level (rank 4='very_high') to 5-level (rank 4='high', rank 5='very_high')
    await executeSql(
      `UPDATE risk_levels SET code = 'high_pending' WHERE rank = 4 AND code = 'very_high';`
    );

    const sortedRiskLevels = [...RISK_LEVEL_REFERENCE].sort((a, b) => a.rank - b.rank);
    for (const rl of sortedRiskLevels) {
      await executeSql(
        `
        INSERT INTO risk_levels (rank, code, label_fa, label_en, color_hex, sort_order)
        VALUES ($1, $2, $3, $4, $5, $6)
        ON CONFLICT (rank) DO NOTHING;
        `,
        [rl.rank, rl.code, rl.labelFa, rl.labelEn, rl.colorHex, rl.sortOrder]
      );
      await executeSql(
        `
        UPDATE risk_levels
        SET code = $2, label_fa = $3, label_en = $4, color_hex = $5, sort_order = $6
        WHERE rank = $1
          AND (
            code IS DISTINCT FROM $2
            OR label_fa IS DISTINCT FROM $3
            OR label_en IS DISTINCT FROM $4
            OR color_hex IS DISTINCT FROM $5
            OR sort_order IS DISTINCT FROM $6
          );
        `,
        [rl.rank, rl.code, rl.labelFa, rl.labelEn, rl.colorHex, rl.sortOrder]
      );
    }

    // 4. Normalized Risk Assessments (versioned)
    await executeSql(`
      CREATE TABLE IF NOT EXISTS risk_assessments (
        id SERIAL PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES exposure_jobs(id) ON DELETE CASCADE,
        version INT NOT NULL,
        assessment_date DATE,
        assessment_date_jalali TEXT,
        shift_hours TEXT,
        seg_code TEXT,
        worker_count INT NOT NULL DEFAULT 1,
        status assessment_status NOT NULL DEFAULT 'draft',
        prepared_by TEXT,
        reviewed_by TEXT,
        approved_by TEXT,
        training_courses JSONB NOT NULL DEFAULT '[]'::jsonb,
        source_hash TEXT,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE risk_assessments ADD COLUMN IF NOT EXISTS training_courses JSONB NOT NULL DEFAULT '[]'::jsonb;
      ALTER TABLE risk_assessments ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE risk_assessments ADD COLUMN IF NOT EXISTS merged_from_job_id TEXT;
      CREATE UNIQUE INDEX IF NOT EXISTS uq_risk_assessments_job_version
        ON risk_assessments(job_id, version);
      CREATE INDEX IF NOT EXISTS idx_risk_assessments_job_id
        ON risk_assessments(job_id);
      CREATE INDEX IF NOT EXISTS idx_risk_assessments_date
        ON risk_assessments(assessment_date);
      CREATE INDEX IF NOT EXISTS idx_risk_assessments_is_demo
        ON risk_assessments(is_demo);
    `);

    // 5. Normalized Risk Factor Results
    await executeSql(`
      CREATE TABLE IF NOT EXISTS risk_factor_results (
        id SERIAL PRIMARY KEY,
        assessment_id INT NOT NULL REFERENCES risk_assessments(id) ON DELETE CASCADE,
        category hazard_category NOT NULL,
        factor_key TEXT NOT NULL,
        factor_name TEXT NOT NULL,
        measured_value NUMERIC(14, 4),
        measured_text TEXT,
        oel NUMERIC(14, 4),
        al NUMERIC(14, 4),
        unit_of_measure TEXT,
        initial_er INT,
        initial_hr INT,
        initial_score NUMERIC(10, 2),
        initial_level_rank INT REFERENCES risk_levels(rank),
        level_source TEXT NOT NULL DEFAULT 'catalog_default',
        level_basis TEXT,
        initial_er_default INT,
        initial_hr_default INT,
        initial_score_default NUMERIC(10, 2),
        residual_er INT,
        residual_hr INT,
        residual_score NUMERIC(10, 2),
        residual_level_rank INT REFERENCES risk_levels(rank),
        hazard_code TEXT,
        hazard_group TEXT,
        consequence TEXT,
        recommended_controls TEXT,
        source_unit_name TEXT,
        is_superseded BOOLEAN NOT NULL DEFAULT FALSE,
        superseded_by INT REFERENCES risk_factor_results(id) ON DELETE SET NULL,
        is_demo BOOLEAN NOT NULL DEFAULT FALSE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS level_source TEXT NOT NULL DEFAULT 'catalog_default';
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS level_basis TEXT;
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS initial_er_default INT;
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS initial_hr_default INT;
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS initial_score_default NUMERIC(10, 2);
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS source_unit_name TEXT;
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS is_superseded BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS superseded_by INT REFERENCES risk_factor_results(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_assessment_id
        ON risk_factor_results(assessment_id);
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_category
        ON risk_factor_results(category);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_risk_factor_results_assessment_key
        ON risk_factor_results(assessment_id, factor_key);
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_is_demo
        ON risk_factor_results(is_demo);
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_level_rank
        ON risk_factor_results(initial_level_rank);
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_level_source
        ON risk_factor_results(level_source);
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_factor_name
        ON risk_factor_results(factor_name);
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_is_superseded
        ON risk_factor_results(is_superseded);
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_superseded_by
        ON risk_factor_results(superseded_by);
    `);

    const nullableCheckRows = await executeSql<{ is_nullable: string }>(`
      SELECT is_nullable
      FROM information_schema.columns
      WHERE table_schema = 'public'
        AND table_name = 'risk_factor_results'
        AND column_name = 'initial_level_rank'
      LIMIT 1;
    `);
    if (nullableCheckRows[0]?.is_nullable === 'NO') {
      await executeSql(`ALTER TABLE risk_factor_results ALTER COLUMN initial_level_rank DROP NOT NULL;`);
    }

    // 6. Extended Corrective Actions (preserving all existing columns)
    await executeSql(`
      CREATE TABLE IF NOT EXISTS corrective_actions (
        id TEXT PRIMARY KEY,
        company_id TEXT NOT NULL DEFAULT 'ORG-BIPC',
        chapter_number INT NOT NULL,
        chapter_title TEXT NOT NULL,
        hazard_category TEXT NOT NULL,
        hazard_source TEXT NOT NULL,
        control_level TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        responsible_party TEXT NOT NULL,
        target_timeline TEXT NOT NULL,
        estimated_cost TEXT NOT NULL,
        risk_reduction_percent INT NOT NULL,
        alarp_impact TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'open',
        reference_standard TEXT NOT NULL,
        initial_risk_score TEXT,
        residual_risk_score TEXT,
        disproportion_factor TEXT,
        ai_rationale TEXT,
        source_assessment_id TEXT,
        created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await executeSql(`
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS company_id TEXT NOT NULL DEFAULT 'ORG-BIPC';
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS job_id TEXT REFERENCES exposure_jobs(id) ON DELETE SET NULL;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS factor_result_id INT REFERENCES risk_factor_results(id) ON DELETE SET NULL;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS due_date DATE;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS completed_at TIMESTAMPTZ;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS status_label TEXT;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS scope_type TEXT NOT NULL DEFAULT 'job';
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS scope_id TEXT;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS control_level_code TEXT NOT NULL DEFAULT 'engineering';
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS responsible_role TEXT NOT NULL DEFAULT 'hse_expert';
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS status_code TEXT NOT NULL DEFAULT 'proposed';
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS due_date_auto DATE;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS approved_by_role TEXT;
      ALTER TABLE corrective_actions ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
      CREATE INDEX IF NOT EXISTS idx_corrective_actions_job_id ON corrective_actions(job_id);
      CREATE INDEX IF NOT EXISTS idx_corrective_actions_factor_result_id ON corrective_actions(factor_result_id);
      CREATE INDEX IF NOT EXISTS idx_corrective_actions_status ON corrective_actions(status);
      CREATE INDEX IF NOT EXISTS idx_corrective_actions_status_code ON corrective_actions(status_code);
      CREATE INDEX IF NOT EXISTS idx_corrective_actions_scope ON corrective_actions(scope_type, scope_id);
      CREATE INDEX IF NOT EXISTS idx_corrective_actions_is_demo ON corrective_actions(is_demo);
    `);

    // One-time backup & removal of the 11 legacy demo corrective actions ONLY (never touches any other table)
    const LEGACY_DEMO_ACTION_IDS = [
      'CAP-01',
      'CAP-02',
      'CAP-03',
      'CAP-04',
      'CAP-05',
      'DEMO-CAP-001',
      'DEMO-CAP-002',
      'DEMO-CAP-003',
      'DEMO-CAP-004',
      'DEMO-CAP-011',
      'DEMO-CAP-018',
    ];
    const backupDir = path.join(DATA_DIR, 'backups');
    const pgBackupPath = path.join(backupDir, 'corrective_actions_pg_backup.json');
    const legacyRows = await executeSql<Record<string, unknown>>(
      `SELECT * FROM corrective_actions WHERE id = ANY($1::text[]);`,
      [LEGACY_DEMO_ACTION_IDS]
    );
    if (legacyRows.length > 0) {
      if (!fs.existsSync(pgBackupPath)) {
        fs.mkdirSync(backupDir, { recursive: true });
        fs.writeFileSync(
          pgBackupPath,
          JSON.stringify(
            {
              backedUpAt: new Date().toISOString(),
              table: 'corrective_actions',
              count: legacyRows.length,
              records: legacyRows,
            },
            null,
            2
          ),
          'utf8'
        );
      }
      await executeSql(
        `DELETE FROM corrective_actions WHERE id = ANY($1::text[]);`,
        [LEGACY_DEMO_ACTION_IDS]
      );
    }

    // 6b. Control Rules Table + Initial Rules Seed
    await executeSql(`
      CREATE TABLE IF NOT EXISTS control_rule (
        id SERIAL PRIMARY KEY,
        code TEXT NOT NULL UNIQUE,
        title TEXT NOT NULL,
        condition_json JSONB NOT NULL DEFAULT '{}'::jsonb,
        message_fa TEXT NOT NULL,
        kind TEXT NOT NULL DEFAULT 'requirement',
        applies_to TEXT NOT NULL DEFAULT 'all',
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_control_rule_applies_active ON control_rule(applies_to, is_active);
    `);

    for (const rule of DEFAULT_CONTROL_RULES_SEED) {
      await executeSql(
        `
        INSERT INTO control_rule (code, title, condition_json, message_fa, kind, applies_to, is_active)
        VALUES ($1, $2, $3::jsonb, $4, $5, $6, $7)
        ON CONFLICT (code) DO NOTHING;
        `,
        [
          rule.code,
          rule.title,
          JSON.stringify(rule.conditionJson),
          rule.messageFa,
          rule.kind,
          rule.appliesTo,
          rule.isActive,
        ]
      );
    }

    // 6c. Action <-> Risk Factor Many-to-Many Links
    await executeSql(`
      CREATE TABLE IF NOT EXISTS action_risk_link (
        id SERIAL PRIMARY KEY,
        action_id TEXT NOT NULL REFERENCES corrective_actions(id) ON DELETE CASCADE,
        factor_result_id INT REFERENCES risk_factor_results(id) ON DELETE CASCADE,
        job_id TEXT REFERENCES exposure_jobs(id) ON DELETE CASCADE,
        note TEXT DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_action_risk_link_action_id ON action_risk_link(action_id);
      CREATE INDEX IF NOT EXISTS idx_action_risk_link_factor_result_id ON action_risk_link(factor_result_id);
      CREATE INDEX IF NOT EXISTS idx_action_risk_link_job_id ON action_risk_link(job_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_action_risk_link_action_factor
        ON action_risk_link(action_id, factor_result_id)
        WHERE factor_result_id IS NOT NULL;
    `);

    // 6d. Residual Risk Table
    await executeSql(`
      CREATE TABLE IF NOT EXISTS residual_risk (
        id SERIAL PRIMARY KEY,
        action_id TEXT NOT NULL REFERENCES corrective_actions(id) ON DELETE CASCADE,
        factor_result_id INT REFERENCES risk_factor_results(id) ON DELETE SET NULL,
        er INT NOT NULL,
        hr INT NOT NULL,
        score NUMERIC(10, 2) NOT NULL,
        level_rank INT NOT NULL REFERENCES risk_levels(rank),
        alarp_warning BOOLEAN NOT NULL DEFAULT FALSE,
        measured_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        source TEXT NOT NULL DEFAULT 'expert',
        notes TEXT DEFAULT '',
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_residual_risk_action_id ON residual_risk(action_id);
      CREATE INDEX IF NOT EXISTS idx_residual_risk_factor_result_id ON residual_risk(factor_result_id);
    `);

    // 6e. Audit Log Table
    await executeSql(`
      CREATE TABLE IF NOT EXISTS audit_log (
        id SERIAL PRIMARY KEY,
        entity TEXT NOT NULL,
        entity_id TEXT NOT NULL,
        action TEXT NOT NULL,
        field_name TEXT,
        actor_role TEXT NOT NULL,
        actor_user_id INT,
        actor_username TEXT,
        before_json JSONB,
        after_json JSONB,
        reason TEXT,
        origin TEXT NOT NULL DEFAULT 'human',
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS field_name TEXT;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS reason TEXT;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS batch_id TEXT;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_user_id INT;
      ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_username TEXT;
      CREATE INDEX IF NOT EXISTS idx_audit_log_entity ON audit_log(entity, entity_id);
      CREATE INDEX IF NOT EXISTS idx_audit_log_batch_id ON audit_log(batch_id);
      CREATE INDEX IF NOT EXISTS idx_audit_log_created_at ON audit_log(created_at);
    `);

    // 6e-2. Append-Only Job Profile Change History Table
    await executeSql(`
      CREATE TABLE IF NOT EXISTS job_change_history (
        id SERIAL PRIMARY KEY,
        job_id TEXT NOT NULL,
        version_no INT NOT NULL DEFAULT 1,
        batch_id TEXT,
        event_type TEXT NOT NULL,
        entity_type TEXT NOT NULL CHECK (entity_type IN ('job', 'activity', 'exposure', 'risk_result')),
        entity_id TEXT,
        field_name TEXT,
        old_value TEXT,
        new_value TEXT,
        summary_fa TEXT NOT NULL,
        reason TEXT,
        source TEXT NOT NULL,
        origin_job_id TEXT,
        origin_job_title TEXT,
        actor_user_id INT,
        actor_username TEXT,
        actor_role TEXT NOT NULL DEFAULT 'system',
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_job_change_history_job_created ON job_change_history(job_id, created_at DESC, id DESC);
      CREATE INDEX IF NOT EXISTS idx_job_change_history_batch_id ON job_change_history(batch_id);
      CREATE INDEX IF NOT EXISTS idx_job_change_history_origin_job ON job_change_history(origin_job_id);
    `);

    await executeSql(`
      CREATE OR REPLACE FUNCTION prevent_job_change_history_mutation()
      RETURNS TRIGGER AS $$
      BEGIN
        RAISE EXCEPTION 'جدول job_change_history فقط‌افزودنی (append-only) است؛ ویرایش یا حذف سوابق مجاز نیست.';
      END;
      $$ LANGUAGE plpgsql;
    `);
    await executeSql(`
      DROP TRIGGER IF EXISTS trg_job_change_history_no_update_delete ON job_change_history;
      CREATE TRIGGER trg_job_change_history_no_update_delete
      BEFORE UPDATE OR DELETE ON job_change_history
      FOR EACH ROW EXECUTE FUNCTION prevent_job_change_history_mutation();
    `);

    // 6f. Phase C: AI & Rule-Based Action Suggestions Cache / Persistence
    await executeSql(`
      CREATE TABLE IF NOT EXISTS action_suggestion (
        id SERIAL PRIMARY KEY,
        run_id TEXT NOT NULL,
        target_type TEXT NOT NULL,
        factor_result_id INT REFERENCES risk_factor_results(id) ON DELETE CASCADE,
        target_key TEXT NOT NULL,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        control_level_code TEXT NOT NULL,
        suggested_scope_type TEXT NOT NULL DEFAULT 'job',
        source_type TEXT NOT NULL,
        chunk_id INT,
        chapter_number INT,
        reference_status TEXT NOT NULL DEFAULT 'verified',
        er_reduction NUMERIC(4, 2) NOT NULL DEFAULT 1,
        hr_reduction NUMERIC(4, 2) NOT NULL DEFAULT 0,
        feasibility INT NOT NULL DEFAULT 3,
        speed INT NOT NULL DEFAULT 3,
        relative_cost INT NOT NULL DEFAULT 3,
        rationale TEXT NOT NULL DEFAULT '',
        rule_warnings_json JSONB NOT NULL DEFAULT '[]'::jsonb,
        forbidden_by_rules BOOLEAN NOT NULL DEFAULT FALSE,
        model_version TEXT,
        llm_status TEXT NOT NULL DEFAULT 'offline',
        rag_query TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE action_suggestion ALTER COLUMN llm_status SET DEFAULT 'offline';
      CREATE INDEX IF NOT EXISTS idx_action_suggestion_target_key
        ON action_suggestion(target_key, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_action_suggestion_factor_id
        ON action_suggestion(factor_result_id);
    `);

    // 6g. Phase C: Persisted Editable MCDM Criteria Weights
    await executeSql(`
      CREATE TABLE IF NOT EXISTS mcdm_weight (
        criterion_key TEXT PRIMARY KEY,
        label_fa TEXT NOT NULL,
        direction TEXT NOT NULL,
        weight NUMERIC(6, 4) NOT NULL,
        sort_order INT NOT NULL DEFAULT 1,
        updated_by_role TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 6h-pre. Offline Curated Control Action Agents & Aliases (incremental migration)
    await executeSql(`
      CREATE TABLE IF NOT EXISTS control_action_agent (
        key TEXT PRIMARY KEY,
        category TEXT NOT NULL,
        canonical_name TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_control_action_agent_category
        ON control_action_agent(category);

      CREATE TABLE IF NOT EXISTS control_action_alias (
        id SERIAL PRIMARY KEY,
        alias_raw TEXT NOT NULL,
        alias_norm TEXT NOT NULL,
        agent_key TEXT NOT NULL REFERENCES control_action_agent(key) ON DELETE CASCADE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_control_action_alias_agent_raw UNIQUE (agent_key, alias_raw)
      );
      CREATE INDEX IF NOT EXISTS idx_control_action_alias_norm
        ON control_action_alias(alias_norm);
      CREATE INDEX IF NOT EXISTS idx_control_action_alias_agent_key
        ON control_action_alias(agent_key);
    `);

    // 6h. Offline Curated Control Action Library
    await executeSql(`
      CREATE TABLE IF NOT EXISTS control_action_library (
        id SERIAL PRIMARY KEY,
        category TEXT NOT NULL,
        agent_key TEXT REFERENCES control_action_agent(key) ON DELETE SET NULL,
        factor_key TEXT,
        factor_name TEXT,
        title TEXT NOT NULL,
        description TEXT NOT NULL,
        control_level_code TEXT NOT NULL,
        suggested_scope_type TEXT NOT NULL DEFAULT 'job',
        er_reduction NUMERIC(4, 2) NOT NULL DEFAULT 1,
        hr_reduction NUMERIC(4, 2) NOT NULL DEFAULT 0,
        feasibility INT NOT NULL DEFAULT 3,
        speed INT NOT NULL DEFAULT 3,
        relative_cost INT NOT NULL DEFAULT 3,
        reference_chapter INT,
        reference_chunk_id INT,
        status TEXT NOT NULL DEFAULT 'active',
        updated_by_role TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE control_action_library
        ADD COLUMN IF NOT EXISTS agent_key TEXT REFERENCES control_action_agent(key) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_control_action_library_cat_status
        ON control_action_library(category, status);
      CREATE INDEX IF NOT EXISTS idx_control_action_library_factor
        ON control_action_library(factor_key, factor_name);
      CREATE INDEX IF NOT EXISTS idx_control_action_library_agent_key
        ON control_action_library(agent_key);
    `);

    // 6i. Editable Default Risk Reduction & Criteria Table per Control Hierarchy Level
    await executeSql(`
      CREATE TABLE IF NOT EXISTS control_level_reduction_defaults (
        control_level_code TEXT PRIMARY KEY,
        label_fa TEXT NOT NULL,
        sort_order INT NOT NULL,
        er_reduction NUMERIC(4, 2) NOT NULL,
        hr_reduction NUMERIC(4, 2) NOT NULL,
        feasibility INT NOT NULL,
        speed INT NOT NULL,
        relative_cost INT NOT NULL,
        updated_by_role TEXT,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // 6j. Organizational Summary Import Tables ("برگه خلاصه فایل مجتمع‌ها")
    await executeSql(`
      CREATE TABLE IF NOT EXISTS org_summary_complex (
        id SERIAL PRIMARY KEY,
        complex TEXT NOT NULL,
        matched_complex_id TEXT REFERENCES exposure_complexes(id) ON DELETE SET NULL,
        jobs_updated INT NOT NULL DEFAULT 0,
        risks_total INT NOT NULL DEFAULT 0,
        acceptable INT NOT NULL DEFAULT 0,
        low INT NOT NULL DEFAULT 0,
        medium INT NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'برگه‌ی خلاصه (آرشیو)',
        normalized_key TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_org_summary_complex_norm_key UNIQUE (normalized_key)
      );
      CREATE INDEX IF NOT EXISTS idx_org_summary_complex_matched_id
        ON org_summary_complex(matched_complex_id);

      CREATE TABLE IF NOT EXISTS org_summary_assessment (
        id SERIAL PRIMARY KEY,
        complex TEXT NOT NULL,
        unit TEXT,
        job TEXT NOT NULL,
        employees_official INT NOT NULL DEFAULT 0,
        employees_contract INT NOT NULL DEFAULT 0,
        risks_total INT NOT NULL DEFAULT 0,
        acceptable INT NOT NULL DEFAULT 0,
        low INT NOT NULL DEFAULT 0,
        medium INT NOT NULL DEFAULT 0,
        source TEXT NOT NULL DEFAULT 'برگه خلاصه فایل مجتمع‌ها',
        matched_complex_id TEXT REFERENCES exposure_complexes(id) ON DELETE SET NULL,
        matched_unit_id TEXT REFERENCES exposure_units(id) ON DELETE SET NULL,
        matched_job_id TEXT REFERENCES exposure_jobs(id) ON DELETE SET NULL,
        match_status TEXT NOT NULL DEFAULT 'unmatched',
        match_reason TEXT NOT NULL DEFAULT '',
        normalized_key TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_org_summary_assessment_norm_key UNIQUE (normalized_key)
      );
      CREATE INDEX IF NOT EXISTS idx_org_summary_assessment_status
        ON org_summary_assessment(match_status);
      CREATE INDEX IF NOT EXISTS idx_org_summary_assessment_job_id
        ON org_summary_assessment(matched_job_id);
      CREATE INDEX IF NOT EXISTS idx_org_summary_assessment_complex_id
        ON org_summary_assessment(matched_complex_id);
    `);

    // 6k. Proposed OEL Reference Table (Review-only suggestions, no mutations to risk_factor_results)
    await executeSql(`
      CREATE TABLE IF NOT EXISTS oel_reference (
        id SERIAL PRIMARY KEY,
        agent_key TEXT NOT NULL,
        matched_control_agent_key TEXT REFERENCES control_action_agent(key) ON DELETE SET NULL,
        category TEXT NOT NULL,
        canonical_name TEXT NOT NULL,
        oel_value NUMERIC(14, 4),
        unit TEXT,
        basis TEXT NOT NULL DEFAULT 'نامشخص',
        source_row_count INT NOT NULL DEFAULT 0,
        total_exposure_rows INT NOT NULL DEFAULT 0,
        top_oel_count INT NOT NULL DEFAULT 0,
        conflict BOOLEAN NOT NULL DEFAULT FALSE,
        conflict_candidates TEXT,
        distinct_oels JSONB NOT NULL DEFAULT '[]'::jsonb,
        distinct_oels_text TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'proposed',
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_oel_reference_agent_key UNIQUE (agent_key)
      );
      CREATE INDEX IF NOT EXISTS idx_oel_reference_category
        ON oel_reference(category);
      CREATE INDEX IF NOT EXISTS idx_oel_reference_conflict
        ON oel_reference(conflict);
    `);

    // 6l. Official OEL Reference Table — کتاب جهانگیری (COHRA)
    await executeSql(`
      CREATE TABLE IF NOT EXISTS oel_official (
        id SERIAL PRIMARY KEY,
        substance_name TEXT NOT NULL,
        original_name TEXT,
        aliases JSONB NOT NULL DEFAULT '[]'::jsonb,
        cas_number TEXT,
        twa NUMERIC(14, 4),
        stel NUMERIC(14, 4),
        ceiling NUMERIC(14, 4),
        unit TEXT,
        edition_year TEXT,
        source TEXT NOT NULL DEFAULT 'کتاب جهانگیری',
        book_page TEXT,
        book_table TEXT,
        notes TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_oel_official_substance_name UNIQUE (substance_name)
      );
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source TEXT NOT NULL DEFAULT 'کتاب جهانگیری';
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS book_page TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS book_table TEXT;
      CREATE INDEX IF NOT EXISTS idx_oel_official_cas_number
        ON oel_official(cas_number);
      COMMENT ON TABLE oel_official IS 'مرجع OEL رسمی: کتاب جهانگیری (COHRA)';
    `);

    // 6m. Organizational Deduplication Aliases & Review Queues
    await executeSql(`
      CREATE TABLE IF NOT EXISTS complex_alias (
        id SERIAL PRIMARY KEY,
        complex_id TEXT NOT NULL REFERENCES exposure_complexes(id) ON DELETE CASCADE,
        alias_name TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT 'شناسنامه',
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_complex_alias_pair UNIQUE (complex_id, alias_name)
      );
      CREATE INDEX IF NOT EXISTS idx_complex_alias_batch_id ON complex_alias(batch_id);

      CREATE TABLE IF NOT EXISTS unit_alias (
        id SERIAL PRIMARY KEY,
        unit_id TEXT NOT NULL REFERENCES exposure_units(id) ON DELETE CASCADE,
        alias_name TEXT NOT NULL,
        source_complex_id TEXT,
        source TEXT NOT NULL DEFAULT 'شناسنامه',
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_unit_alias_pair UNIQUE (unit_id, alias_name)
      );
      CREATE INDEX IF NOT EXISTS idx_unit_alias_batch_id ON unit_alias(batch_id);

      CREATE TABLE IF NOT EXISTS job_alias (
        id SERIAL PRIMARY KEY,
        job_id TEXT NOT NULL REFERENCES exposure_jobs(id) ON DELETE CASCADE,
        alias_title TEXT NOT NULL,
        source_unit_id TEXT,
        source TEXT NOT NULL DEFAULT 'شناسنامه',
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_job_alias_pair UNIQUE (job_id, alias_title)
      );
      CREATE INDEX IF NOT EXISTS idx_job_alias_batch_id ON job_alias(batch_id);

      CREATE TABLE IF NOT EXISTS unit_mapping_review_queue (
        id SERIAL PRIMARY KEY,
        source_complex_id TEXT,
        source_complex_name TEXT,
        source_unit_id TEXT NOT NULL REFERENCES exposure_units(id) ON DELETE CASCADE,
        source_unit_name TEXT NOT NULL,
        target_complex_id TEXT,
        target_complex_name TEXT,
        suggested_unit_id TEXT,
        suggested_unit_name TEXT,
        jobs_count INT NOT NULL DEFAULT 0,
        rfr_count INT NOT NULL DEFAULT 0,
        review_tag TEXT NOT NULL DEFAULT 'نیاز به بررسی',
        reason TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        resolved_unit_id TEXT,
        resolved_by TEXT,
        resolved_at TIMESTAMPTZ,
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_unit_mapping_queue_status ON unit_mapping_review_queue(status);
      CREATE INDEX IF NOT EXISTS idx_unit_mapping_queue_source_unit ON unit_mapping_review_queue(source_unit_id);
      CREATE INDEX IF NOT EXISTS idx_unit_mapping_queue_batch ON unit_mapping_review_queue(batch_id);

      CREATE TABLE IF NOT EXISTS job_matching_review_queue (
        id SERIAL PRIMARY KEY,
        complex_id TEXT,
        complex_name TEXT,
        unit_id TEXT,
        unit_name TEXT,
        profile_job_id TEXT NOT NULL REFERENCES exposure_jobs(id) ON DELETE CASCADE,
        profile_job_title TEXT NOT NULL,
        profile_headcount INT,
        candidate_official_job_id TEXT,
        candidate_official_job_title TEXT,
        candidate_official_headcount INT,
        match_score NUMERIC(6, 3),
        match_reason TEXT NOT NULL DEFAULT '',
        status TEXT NOT NULL DEFAULT 'pending',
        resolved_job_id TEXT,
        resolved_by TEXT,
        resolved_at TIMESTAMPTZ,
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_job_matching_queue_status ON job_matching_review_queue(status);
      CREATE INDEX IF NOT EXISTS idx_job_matching_queue_profile_job ON job_matching_review_queue(profile_job_id);
      CREATE INDEX IF NOT EXISTS idx_job_matching_queue_batch ON job_matching_review_queue(batch_id);
    `);

    // 6n. Unified Agent Catalog (Stage 3 — Single Source of Truth)
    await executeSql(`
      CREATE TABLE IF NOT EXISTS agent_catalog (
        id TEXT PRIMARY KEY,
        category TEXT NOT NULL CHECK (category IN ('chemical', 'physical', 'ergonomic', 'biological', 'psychosocial')),
        subcategory TEXT,
        name_fa TEXT NOT NULL,
        name_en TEXT,
        cas_no TEXT,
        standard_unit TEXT,
        oel_twa NUMERIC(14, 4),
        oel_stel NUMERIC(14, 4),
        oel_c NUMERIC(14, 4),
        oel_source_ref TEXT,
        oel_status TEXT NOT NULL DEFAULT 'none' CHECK (oel_status IN ('verified', 'provisional', 'conflict', 'none')),
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        in_use BOOLEAN NOT NULL DEFAULT FALSE,
        source TEXT NOT NULL DEFAULT 'data' CHECK (source IN ('data', 'book', 'legacy', 'manual')),
        legacy_harmful_agent_id TEXT,
        control_agent_key TEXT,
        needs_expert_review BOOLEAN NOT NULL DEFAULT FALSE,
        review_note TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_agent_catalog_category ON agent_catalog(category);
      CREATE INDEX IF NOT EXISTS idx_agent_catalog_in_use ON agent_catalog(in_use);
      CREATE INDEX IF NOT EXISTS idx_agent_catalog_active ON agent_catalog(is_active);
      CREATE INDEX IF NOT EXISTS idx_agent_catalog_source ON agent_catalog(source);
      CREATE INDEX IF NOT EXISTS idx_agent_catalog_oel_status ON agent_catalog(oel_status);
      CREATE INDEX IF NOT EXISTS idx_agent_catalog_review ON agent_catalog(needs_expert_review);

      CREATE TABLE IF NOT EXISTS agent_catalog_alias (
        id SERIAL PRIMARY KEY,
        alias_raw TEXT NOT NULL,
        alias_norm TEXT NOT NULL,
        agent_id TEXT NOT NULL REFERENCES agent_catalog(id) ON DELETE RESTRICT,
        source TEXT NOT NULL DEFAULT 'data',
        confidence NUMERIC(4, 3) NOT NULL DEFAULT 1.000,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_agent_catalog_alias_norm UNIQUE (alias_norm)
      );
      CREATE INDEX IF NOT EXISTS idx_agent_catalog_alias_agent_id ON agent_catalog_alias(agent_id);

      CREATE TABLE IF NOT EXISTS agent_alias (
        id SERIAL PRIMARY KEY,
        raw_name TEXT NOT NULL,
        raw_name_norm TEXT NOT NULL,
        agent_id TEXT NOT NULL REFERENCES agent_catalog(id) ON DELETE RESTRICT,
        note TEXT,
        is_assumption BOOLEAN NOT NULL DEFAULT FALSE,
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_agent_alias_raw_norm UNIQUE (raw_name_norm)
      );
      CREATE INDEX IF NOT EXISTS idx_agent_alias_agent_id ON agent_alias(agent_id);

      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS agent_id TEXT REFERENCES agent_catalog(id) ON DELETE SET NULL;
      ALTER TABLE risk_factor_results ADD COLUMN IF NOT EXISTS oel_eval_status TEXT;
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_agent_id ON risk_factor_results(agent_id);

      ALTER TABLE exposure_activity_exposures ADD COLUMN IF NOT EXISTS agent_id TEXT REFERENCES agent_catalog(id) ON DELETE SET NULL;
      CREATE INDEX IF NOT EXISTS idx_exposure_act_exp_agent_id ON exposure_activity_exposures(agent_id);
    `);

    // 6o. OEL Edition 6 (1405) Additive Schema — Comparison Ed.5, Shift Rules, Measurements, Quarantine, Mapping
    await executeSql(`
      ALTER TABLE exposure_jobs ADD COLUMN IF NOT EXISTS daily_hours_source TEXT
        CHECK (daily_hours_source IS NULL OR daily_hours_source IN ('profile', 'weekly_only', 'missing'));

      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS agent_id TEXT REFERENCES agent_catalog(id) ON DELETE SET NULL;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS edition INTEGER NOT NULL DEFAULT 6;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS cas TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS name_fa TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS name_en TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS twa_8h_value NUMERIC(14, 4);
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS twa_8h_unit TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS stel_value NUMERIC(14, 4);
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS stel_unit TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS ceiling_value NUMERIC(14, 4);
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS ceiling_unit TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS action_limit_value NUMERIC(14, 4);
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS action_limit_unit TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS notations TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS skin BOOLEAN NOT NULL DEFAULT FALSE;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS particulate_fraction TEXT
        CHECK (particulate_fraction IS NULL OR particulate_fraction IN ('total', 'respirable', 'inhalable', 'thoracic'));
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS mw NUMERIC(10, 4);
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS twa_12h_value NUMERIC(14, 4);
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS twa_12h_unit TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS twa_12h_method TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source_page TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source_ref TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source_note TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source_status TEXT;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'expert_verified', 'rejected'));
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS verified_by_user_id INTEGER;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS verified_at TIMESTAMPTZ;
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS import_batch_id TEXT;

      CREATE INDEX IF NOT EXISTS idx_oel_official_agent_id ON oel_official(agent_id);
      CREATE INDEX IF NOT EXISTS idx_oel_official_status ON oel_official(status);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_oel_official_agent_edition_active
        ON oel_official(agent_id, edition)
        WHERE agent_id IS NOT NULL AND status <> 'rejected';

      CREATE TABLE IF NOT EXISTS oel_official_ed5 (
        id SERIAL PRIMARY KEY,
        agent_id TEXT REFERENCES agent_catalog(id) ON DELETE SET NULL,
        edition INTEGER NOT NULL DEFAULT 5 CHECK (edition = 5),
        edition_year TEXT NOT NULL DEFAULT '1400',
        cas TEXT,
        name_fa TEXT NOT NULL,
        name_en TEXT,
        twa_8h_value NUMERIC(14, 4),
        twa_8h_unit TEXT,
        stel_value NUMERIC(14, 4),
        stel_unit TEXT,
        ceiling_value NUMERIC(14, 4),
        ceiling_unit TEXT,
        notations TEXT,
        skin BOOLEAN NOT NULL DEFAULT FALSE,
        particulate_fraction TEXT CHECK (particulate_fraction IS NULL OR particulate_fraction IN ('total', 'respirable', 'inhalable', 'thoracic')),
        mw NUMERIC(10, 4),
        twa_12h_value NUMERIC(14, 4),
        twa_12h_unit TEXT,
        twa_12h_method TEXT,
        source_page TEXT,
        source_note TEXT,
        source_status TEXT,
        status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'expert_verified', 'rejected')),
        import_batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE oel_official_ed5 ADD COLUMN IF NOT EXISTS source_status TEXT;
      ALTER TABLE oel_official_ed5 ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'expert_verified', 'rejected'));
      CREATE INDEX IF NOT EXISTS idx_oel_official_ed5_agent_id ON oel_official_ed5(agent_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_oel_official_ed5_agent_name
        ON oel_official_ed5(COALESCE(agent_id, ''), name_fa);

      CREATE TABLE IF NOT EXISTS oel_shift_rule (
        id SERIAL PRIMARY KEY,
        source_year INTEGER NOT NULL CHECK (source_year IN (1403, 1401, 1396)),
        agent_class TEXT NOT NULL CHECK (agent_class IN ('chemical', 'noise', 'other', 'any')),
        shift_hours TEXT NOT NULL,
        method TEXT NOT NULL CHECK (method IN ('half_of_8h', 'exchange_rate_3db', 'none', 'as_reported')),
        multiplier NUMERIC(10, 6),
        evidence_ref TEXT,
        expert_confirmed BOOLEAN NOT NULL DEFAULT FALSE,
        confirmed_at TIMESTAMPTZ,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_oel_shift_rule_key UNIQUE (source_year, agent_class, shift_hours)
      );

      CREATE TABLE IF NOT EXISTS heat_stress_limit (
        id SERIAL PRIMARY KEY,
        agent_code TEXT NOT NULL DEFAULT 'phys_heat' REFERENCES agent_catalog(id) ON DELETE RESTRICT,
        workload_class TEXT NOT NULL,
        work_rest_pattern TEXT NOT NULL,
        action_limit_c NUMERIC(6, 2),
        oel_c NUMERIC(6, 2),
        unit TEXT NOT NULL DEFAULT '°C WBGT مؤثر',
        source_ref TEXT NOT NULL,
        note TEXT,
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_heat_stress_limit_key UNIQUE (agent_code, workload_class, work_rest_pattern)
      );
      CREATE INDEX IF NOT EXISTS idx_heat_stress_limit_agent_code ON heat_stress_limit(agent_code);

      CREATE TABLE IF NOT EXISTS exposure_measurement (
        id SERIAL PRIMARY KEY,
        agent_id TEXT NOT NULL REFERENCES agent_catalog(id) ON DELETE RESTRICT,
        complex_id TEXT NOT NULL REFERENCES exposure_complexes(id) ON DELETE RESTRICT,
        unit_id TEXT REFERENCES exposure_units(id) ON DELETE SET NULL,
        job_group TEXT NOT NULL DEFAULT '',
        measurement_year INTEGER NOT NULL CHECK (measurement_year IN (1403, 1401, 1396)),
        metric TEXT NOT NULL CHECK (metric IN ('TWA', 'STEL', 'ceiling', 'Leq', 'WBGT', 'other')),
        value NUMERIC(16, 6),
        censored_flag BOOLEAN NOT NULL DEFAULT FALSE,
        censored_below NUMERIC(16, 6),
        value_unit TEXT,
        shift_hours NUMERIC(6, 2),
        limit_used_in_report NUMERIC(16, 6),
        limit_unit_in_report TEXT,
        evaluation_in_report TEXT,
        source_file TEXT NOT NULL DEFAULT '',
        source_ref TEXT NOT NULL DEFAULT '',
        notes TEXT,
        import_batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      CREATE INDEX IF NOT EXISTS idx_exp_meas_agent_complex_year
        ON exposure_measurement(agent_id, complex_id, measurement_year);
      CREATE INDEX IF NOT EXISTS idx_exp_meas_unit ON exposure_measurement(unit_id);
      CREATE UNIQUE INDEX IF NOT EXISTS uq_exposure_measurement_natural
        ON exposure_measurement(source_file, source_ref, agent_id, metric, job_group, measurement_year, complex_id);

      CREATE TABLE IF NOT EXISTS profile_limit_quarantine (
        id SERIAL PRIMARY KEY,
        exposure_row_id TEXT NOT NULL REFERENCES exposure_activity_exposures(id) ON DELETE CASCADE,
        agent_id TEXT REFERENCES agent_catalog(id) ON DELETE SET NULL,
        value TEXT,
        unit TEXT,
        issue TEXT NOT NULL CHECK (issue IN ('multi_limit', 'ppm_ge_100', 'non_numeric', 'no_limit', 'unitless')),
        review_status TEXT NOT NULL DEFAULT 'needs_review' CHECK (review_status IN ('needs_review', 'accepted_as_note', 'ignored', 'resolved')),
        source_label TEXT,
        reviewer_note TEXT,
        reviewed_by_user_id INTEGER,
        reviewed_at TIMESTAMPTZ,
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_profile_limit_quarantine_row UNIQUE (exposure_row_id)
      );
      ALTER TABLE profile_limit_quarantine ADD COLUMN IF NOT EXISTS source_label TEXT;
      DO $$
      DECLARE
        cname TEXT;
      BEGIN
        FOR cname IN
          SELECT con.conname
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
          WHERE nsp.nspname = 'public'
            AND rel.relname = 'profile_limit_quarantine'
            AND con.contype = 'c'
            AND pg_get_constraintdef(con.oid) LIKE '%review_status%'
            AND pg_get_constraintdef(con.oid) NOT LIKE '%resolved%'
        LOOP
          EXECUTE format('ALTER TABLE public.profile_limit_quarantine DROP CONSTRAINT %I', cname);
        END LOOP;
        IF NOT EXISTS (
          SELECT 1
          FROM pg_constraint con
          JOIN pg_class rel ON rel.oid = con.conrelid
          JOIN pg_namespace nsp ON nsp.oid = rel.relnamespace
          WHERE nsp.nspname = 'public'
            AND rel.relname = 'profile_limit_quarantine'
            AND con.contype = 'c'
            AND pg_get_constraintdef(con.oid) LIKE '%review_status%'
            AND pg_get_constraintdef(con.oid) LIKE '%resolved%'
        ) THEN
          ALTER TABLE public.profile_limit_quarantine
            ADD CONSTRAINT chk_profile_limit_quarantine_review_status
            CHECK (review_status IN ('needs_review', 'accepted_as_note', 'ignored', 'resolved'));
        END IF;
      END $$;
      CREATE INDEX IF NOT EXISTS idx_profile_limit_quarantine_agent ON profile_limit_quarantine(agent_id);
      CREATE INDEX IF NOT EXISTS idx_profile_limit_quarantine_issue ON profile_limit_quarantine(issue);
      CREATE INDEX IF NOT EXISTS idx_profile_limit_quarantine_status ON profile_limit_quarantine(review_status);

      CREATE TABLE IF NOT EXISTS agent_oel_mapping (
        id SERIAL PRIMARY KEY,
        agent_id TEXT NOT NULL REFERENCES agent_catalog(id) ON DELETE RESTRICT,
        oel_official_id INTEGER REFERENCES oel_official(id) ON DELETE SET NULL,
        mapping_type TEXT NOT NULL CHECK (mapping_type IN ('exact', 'group', 'particulate_nos', 'none')),
        note TEXT,
        confirmed_by_expert BOOLEAN NOT NULL DEFAULT FALSE,
        confirmed_by_user_id INTEGER,
        confirmed_at TIMESTAMPTZ,
        batch_id TEXT,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT uq_agent_oel_mapping_agent UNIQUE (agent_id)
      );
      CREATE INDEX IF NOT EXISTS idx_agent_oel_mapping_type ON agent_oel_mapping(mapping_type);
    `);

    // Self-heal PGlite catalog metadata if snapshot lost pg_attrdef / pg_index / pg_constraint rows or catalog indexes
    if (!isExternalPostgresConfigured()) {
      let seqCacheBroken = false;
      try {
        await executeSql(`
          SELECT setval(
            'action_suggestion_id_seq',
            GREATEST(COALESCE((SELECT MAX(id) FROM action_suggestion), 1), 1),
            TRUE
          );
        `);
      } catch {
        seqCacheBroken = true;
      }

      const orphanIndexRows = await executeSql<{ oid: number; relname: string }>(`
        SELECT c.oid, c.relname
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_index i ON i.indexrelid = c.oid
        WHERE n.nspname = 'public'
          AND c.relkind = 'i'
          AND i.indexrelid IS NULL;
      `);

      const danglingDependRows = await executeSql<{ cnt: string | number }>(`
        SELECT COUNT(*) AS cnt
        FROM pg_depend
        WHERE (classid = 'pg_attrdef'::regclass AND NOT EXISTS (SELECT 1 FROM pg_attrdef d WHERE d.oid = pg_depend.objid))
           OR (refclassid = 'pg_constraint'::regclass AND NOT EXISTS (SELECT 1 FROM pg_constraint pc WHERE pc.oid = pg_depend.refobjid));
      `);

      const brokenPkConstraintRows = await executeSql<{ cnt: string | number }>(`
        SELECT COUNT(*) AS cnt
        FROM pg_constraint
        WHERE contype IN ('p', 'u')
          AND conindid <> 0
          AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = conindid);
      `);

      const missingRequiredDefaultsPre = await executeSql<{ relname: string }>(`
        SELECT c.relname
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname = 'public'
          AND (
            (c.relname = 'action_suggestion' AND a.attname IN ('id', 'suggested_scope_type', 'created_at'))
            OR (c.relname = 'mcdm_weight' AND a.attname IN ('sort_order', 'updated_at'))
          )
          AND d.oid IS NULL;
      `);

      const hasAnyCatalogAnomaly =
        seqCacheBroken ||
        orphanIndexRows.length > 0 ||
        Number(danglingDependRows[0]?.cnt ?? 0) > 0 ||
        Number(brokenPkConstraintRows[0]?.cnt ?? 0) > 0 ||
        missingRequiredDefaultsPre.length > 0;

      if (hasAnyCatalogAnomaly) {
        await executeSql(`REINDEX SCHEMA pg_catalog;`);
      }

      if (
        orphanIndexRows.length > 0 ||
        Number(danglingDependRows[0]?.cnt ?? 0) > 0 ||
        Number(brokenPkConstraintRows[0]?.cnt ?? 0) > 0
      ) {
        await executeSql(`
          DELETE FROM pg_depend
          WHERE (classid = 'pg_attrdef'::regclass AND NOT EXISTS (SELECT 1 FROM pg_attrdef d WHERE d.oid = pg_depend.objid))
             OR (refclassid = 'pg_constraint'::regclass AND NOT EXISTS (SELECT 1 FROM pg_constraint pc WHERE pc.oid = pg_depend.refobjid));

          DELETE FROM pg_constraint
          WHERE contype IN ('p', 'u')
            AND conindid <> 0
            AND NOT EXISTS (SELECT 1 FROM pg_index i WHERE i.indexrelid = conindid);

          DELETE FROM pg_depend
          WHERE (
            classid = 'pg_class'::regclass
            AND objid IN (
              SELECT c.oid
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              LEFT JOIN pg_index i ON i.indexrelid = c.oid
              WHERE n.nspname = 'public' AND c.relkind = 'i' AND i.indexrelid IS NULL
            )
          ) OR (
            refclassid = 'pg_class'::regclass
            AND refobjid IN (
              SELECT c.oid
              FROM pg_class c
              JOIN pg_namespace n ON n.oid = c.relnamespace
              LEFT JOIN pg_index i ON i.indexrelid = c.oid
              WHERE n.nspname = 'public' AND c.relkind = 'i' AND i.indexrelid IS NULL
            )
          );

          DELETE FROM pg_attribute
          WHERE attrelid IN (
            SELECT c.oid
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            LEFT JOIN pg_index i ON i.indexrelid = c.oid
            WHERE n.nspname = 'public' AND c.relkind = 'i' AND i.indexrelid IS NULL
          );

          DELETE FROM pg_statistic
          WHERE starelid IN (
            SELECT c.oid
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            LEFT JOIN pg_index i ON i.indexrelid = c.oid
            WHERE n.nspname = 'public' AND c.relkind = 'i' AND i.indexrelid IS NULL
          );

          DELETE FROM pg_class
          WHERE oid IN (
            SELECT c.oid
            FROM pg_class c
            JOIN pg_namespace n ON n.oid = c.relnamespace
            LEFT JOIN pg_index i ON i.indexrelid = c.oid
            WHERE n.nspname = 'public' AND c.relkind = 'i' AND i.indexrelid IS NULL
          );
        `);
      }

      const brokenAttrFlagRows = await executeSql<{ relname: string; attname: string }>(`
        SELECT c.relname, a.attname
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname = 'public'
          AND c.relname IN ('action_suggestion', 'mcdm_weight')
          AND a.attnum > 0
          AND NOT a.attisdropped
          AND a.atthasdef
          AND d.oid IS NULL;
      `);
      if (brokenAttrFlagRows.length > 0) {
        await executeSql(`
          UPDATE pg_attribute a
          SET atthasdef = FALSE
          FROM pg_class c
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE a.attrelid = c.oid
            AND n.nspname = 'public'
            AND c.relname IN ('action_suggestion', 'mcdm_weight')
            AND a.attnum > 0
            AND NOT a.attisdropped
            AND a.atthasdef
            AND NOT EXISTS (
              SELECT 1 FROM pg_attrdef d WHERE d.adrelid = a.attrelid AND d.adnum = a.attnum
            );
        `);
      }

      const missingRequiredDefaults = await executeSql<{ relname: string }>(`
        SELECT c.relname
        FROM pg_attribute a
        JOIN pg_class c ON c.oid = a.attrelid
        JOIN pg_namespace n ON n.oid = c.relnamespace
        LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
        WHERE n.nspname = 'public'
          AND (
            (c.relname = 'action_suggestion' AND a.attname IN ('id', 'suggested_scope_type', 'created_at'))
            OR (c.relname = 'mcdm_weight' AND a.attname IN ('sort_order', 'updated_at'))
          )
          AND d.oid IS NULL;
      `);

      if (missingRequiredDefaults.some((r) => r.relname === 'action_suggestion')) {
        await executeSql(`
          ALTER TABLE action_suggestion
            ALTER COLUMN id SET DEFAULT nextval('action_suggestion_id_seq'::regclass),
            ALTER COLUMN suggested_scope_type SET DEFAULT 'job',
            ALTER COLUMN reference_status SET DEFAULT 'verified',
            ALTER COLUMN er_reduction SET DEFAULT 1,
            ALTER COLUMN hr_reduction SET DEFAULT 0,
            ALTER COLUMN feasibility SET DEFAULT 3,
            ALTER COLUMN speed SET DEFAULT 3,
            ALTER COLUMN relative_cost SET DEFAULT 3,
            ALTER COLUMN rationale SET DEFAULT '',
            ALTER COLUMN rule_warnings_json SET DEFAULT '[]'::jsonb,
            ALTER COLUMN forbidden_by_rules SET DEFAULT FALSE,
            ALTER COLUMN llm_status SET DEFAULT 'offline',
            ALTER COLUMN created_at SET DEFAULT CURRENT_TIMESTAMP;
          SELECT setval(
            'action_suggestion_id_seq',
            GREATEST(COALESCE((SELECT MAX(id) FROM action_suggestion), 1), 1),
            TRUE
          );
        `);
      } else if (seqCacheBroken) {
        await executeSql(`
          SELECT setval(
            'action_suggestion_id_seq',
            GREATEST(COALESCE((SELECT MAX(id) FROM action_suggestion), 1), 1),
            TRUE
          );
        `);
      }

      if (missingRequiredDefaults.some((r) => r.relname === 'mcdm_weight')) {
        await executeSql(`
          ALTER TABLE mcdm_weight
            ALTER COLUMN sort_order SET DEFAULT 1,
            ALTER COLUMN updated_at SET DEFAULT CURRENT_TIMESTAMP;
        `);
      }
    }

    // Ensure indexes, PKs, and FKs exist cleanly even after catalog recovery
    await executeSql(`
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_level_rank
        ON risk_factor_results(initial_level_rank);
      CREATE INDEX IF NOT EXISTS idx_risk_factor_results_factor_name
        ON risk_factor_results(factor_name);
      CREATE INDEX IF NOT EXISTS idx_action_suggestion_target_key
        ON action_suggestion(target_key, created_at DESC);
      CREATE INDEX IF NOT EXISTS idx_action_suggestion_factor_id
        ON action_suggestion(factor_result_id);
    `);

    const actionSuggestionPk = await executeSql<{ exists: boolean }>(`
      SELECT EXISTS (
        SELECT 1
        FROM pg_index i
        WHERE i.indrelid = 'action_suggestion'::regclass
          AND i.indisprimary
      ) AS exists;
    `);
    if (!actionSuggestionPk[0]?.exists) {
      await executeSql(`
        ALTER TABLE action_suggestion
          ADD CONSTRAINT action_suggestion_pkey PRIMARY KEY (id);
      `);
    }

    const actionSuggestionFk = await executeSql<{ exists: boolean }>(`
      SELECT EXISTS (
        SELECT 1
        FROM pg_constraint c
        WHERE c.conrelid = 'action_suggestion'::regclass
          AND c.contype = 'f'
      ) AS exists;
    `);
    if (!actionSuggestionFk[0]?.exists) {
      await executeSql(`
        ALTER TABLE action_suggestion
          ADD CONSTRAINT action_suggestion_factor_result_id_fkey
          FOREIGN KEY (factor_result_id) REFERENCES risk_factor_results(id) ON DELETE CASCADE;
      `);
    }

    const mcdmWeightPk = await executeSql<{ exists: boolean }>(`
      SELECT EXISTS (
        SELECT 1
        FROM pg_index i
        WHERE i.indrelid = 'mcdm_weight'::regclass
          AND i.indisprimary
      ) AS exists;
    `);
    if (!mcdmWeightPk[0]?.exists) {
      await executeSql(`
        ALTER TABLE mcdm_weight
          ADD CONSTRAINT mcdm_weight_pkey PRIMARY KEY (criterion_key);
      `);
    }

    const DEFAULT_MCDM_WEIGHT_SEED: ReadonlyArray<{
      key: string;
      labelFa: string;
      direction: 'benefit' | 'cost';
      weight: number;
      sortOrder: number;
    }> = [
      { key: 'riskReduction', labelFa: 'کاهش ریسک مورد انتظار', direction: 'benefit', weight: 0.30, sortOrder: 1 },
      { key: 'hierarchy', labelFa: 'سطح سلسله‌مراتب کنترل', direction: 'benefit', weight: 0.20, sortOrder: 2 },
      { key: 'coverage', labelFa: 'تعداد مشاغل/ردیف‌های تحت پوشش', direction: 'benefit', weight: 0.15, sortOrder: 3 },
      { key: 'feasibility', labelFa: 'امکان‌پذیری اجرا', direction: 'benefit', weight: 0.10, sortOrder: 4 },
      { key: 'speed', labelFa: 'سرعت اجرا', direction: 'benefit', weight: 0.10, sortOrder: 5 },
      { key: 'cost', labelFa: 'هزینه نسبی', direction: 'cost', weight: 0.15, sortOrder: 6 },
    ];

    const existingWeightKeys = new Set(
      (await executeSql<{ criterion_key: string }>(`SELECT criterion_key FROM mcdm_weight;`)).map(
        (r) => r.criterion_key
      )
    );
    for (const mw of DEFAULT_MCDM_WEIGHT_SEED) {
      if (existingWeightKeys.has(mw.key)) continue;
      await executeSql(
        `
        INSERT INTO mcdm_weight (criterion_key, label_fa, direction, weight, sort_order, updated_by_role, updated_at)
        VALUES ($1, $2, $3, $4, $5, NULL, CURRENT_TIMESTAMP)
        ON CONFLICT (criterion_key) DO NOTHING;
        `,
        [mw.key, mw.labelFa, mw.direction, mw.weight, mw.sortOrder]
      );
    }

    // Seed monotonic default reduction & criteria defaults per hierarchy level
    const DEFAULT_CONTROL_LEVEL_REDUCTIONS: ReadonlyArray<{
      code: string;
      labelFa: string;
      sortOrder: number;
      erReduction: number;
      hrReduction: number;
      feasibility: number;
      speed: number;
      relativeCost: number;
    }> = [
      { code: 'eliminate', labelFa: 'حذف خطر', sortOrder: 1, erReduction: 4, hrReduction: 2, feasibility: 1, speed: 1, relativeCost: 5 },
      { code: 'substitute', labelFa: 'جایگزینی', sortOrder: 2, erReduction: 3, hrReduction: 2, feasibility: 2, speed: 2, relativeCost: 4 },
      { code: 'engineering', labelFa: 'کنترل مهندسی', sortOrder: 3, erReduction: 2, hrReduction: 1, feasibility: 3, speed: 3, relativeCost: 3 },
      { code: 'administrative', labelFa: 'کنترل مدیریتی', sortOrder: 4, erReduction: 1, hrReduction: 0, feasibility: 4, speed: 4, relativeCost: 2 },
      { code: 'ppe', labelFa: 'تجهیزات حفاظت فردی (PPE)', sortOrder: 5, erReduction: 1, hrReduction: 0, feasibility: 5, speed: 5, relativeCost: 1 },
      { code: 'monitoring', labelFa: 'پایش و معاینات دوره‌ای', sortOrder: 6, erReduction: 1, hrReduction: 0, feasibility: 5, speed: 5, relativeCost: 1 },
    ];

    for (const row of DEFAULT_CONTROL_LEVEL_REDUCTIONS) {
      await executeSql(
        `
        INSERT INTO control_level_reduction_defaults (
          control_level_code, label_fa, sort_order, er_reduction, hr_reduction,
          feasibility, speed, relative_cost, updated_by_role, updated_at
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, CURRENT_TIMESTAMP)
        ON CONFLICT (control_level_code) DO NOTHING;
        `,
        [
          row.code,
          row.labelFa,
          row.sortOrder,
          row.erReduction,
          row.hrReduction,
          row.feasibility,
          row.speed,
          row.relativeCost,
        ]
      );
    }

    // Seed curated offline control_action_library once when empty
    const libCountRows = await executeSql<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM control_action_library;`
    );
    if (Number(libCountRows[0]?.cnt ?? 0) === 0) {
      const INITIAL_LIBRARY_SEED: ReadonlyArray<{
        category: FiveHazardCategory;
        factorKey: string | null;
        factorName: string | null;
        title: string;
        description: string;
        controlLevelCode: string;
        suggestedScopeType: 'job' | 'unit' | 'complex';
        erReduction: number;
        hrReduction: number;
        feasibility: number;
        speed: number;
        relativeCost: number;
        referenceChapter: number | null;
      }> = [
        // PHYSICAL
        {
          category: 'physical',
          factorKey: 'physical::phy_noise',
          factorName: 'صدا',
          title: 'ساخت اتاقک کنترل آکوستیک و محصورسازی کمپرسورها و پمپ‌های پرصدا',
          description: 'طراحی و نصب محفظه آکوستیک یا کابین اپراتوری عایق صدا برای تجهیزات با تراز فشار صوت بالای ۸۵ دسی‌بل جهت کاهش مواجهه در منبع و مسیر انتقال.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 3,
          speed: 2,
          relativeCost: 4,
          referenceChapter: 4,
        },
        {
          category: 'physical',
          factorKey: 'physical::phy_noise',
          factorName: 'صدا',
          title: 'نصب صداخفه‌کن (Silencer) و لرزه‌گیر روی اگزاست‌ها و شیرهای فشارشکن',
          description: 'نصب سایلنسر جذب صوت و پدهای ایزوله‌کننده مکانیکی بر روی خروجی هوا، شیرهای کنترل فشار و بوسترها برای حذف پیک‌های صوتی.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 0,
          feasibility: 4,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 4,
        },
        {
          category: 'physical',
          factorKey: 'physical::phy_noise',
          factorName: 'صدا',
          title: 'استقرار برنامه حفاظت شنوایی، نوبت‌بندی تردد و پایش ادیومتری',
          description: 'الزام تردد زمان‌بندی‌شده در نواحی بالای ۸۵ dBA، علامت‌گذاری مناطق پرصدا، پایش سالانه ادیومتری و استفاده از گوشی حفاظتی با NRR متناسب.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 5,
          relativeCost: 1,
          referenceChapter: 4,
        },
        {
          category: 'physical',
          factorKey: 'physical::phy_wbgt',
          factorName: 'استرس حرارتی',
          title: 'نصب سایه‌بان عایق حرارتی، تهویه خنک‌کننده موضعی و ایستگاه خنک کارگاهی',
          description: 'ایجاد اتاقک استراحت خنک دارای سیستم سرمایش و نصب عایق حرارتی روی سطوح داغ خطوط و راکتورها برای کاهش بار گرمایی محیط.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 3,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 4,
        },
        {
          category: 'physical',
          factorKey: 'physical::phy_wbgt',
          factorName: 'استرس حرارتی',
          title: 'اجرای رژیم کار-استراحت منطبق با شاخص WBGT و تأمین مایعات الکترولیت',
          description: 'زمان‌بندی فعالیت‌های سنگین در ساعات خنک‌تر شیفت، پایش مستمر WBGT و تأمین آب خنک و محلول الکترولیت در دسترس اپراتورها.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 5,
          relativeCost: 1,
          referenceChapter: 4,
        },
        {
          category: 'physical',
          factorKey: 'physical::phy_lighting',
          factorName: 'روشنایی نامناسب',
          title: 'بازطراحی و ارتقای چراغ‌های LED ضدانفجار و رفع خیرگی در تابلوهای کنترل',
          description: 'تنظیم سطح روشنایی مطابق استاندارد لوکس مورد نیاز محل کار، تعویض چراغ‌های معیوب با مدل‌های ضدانفجار پربازده و حذف بازتاب نور روی نمایشگرها.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 0,
          feasibility: 4,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 4,
        },
        {
          category: 'physical',
          factorKey: 'physical::phy_wbv',
          factorName: 'ارتعاش',
          title: 'نصب دمپرهای میراگر ارتعاش و صندلی پنوماتیک جاذب در تجهیزات متحرک',
          description: 'تجهیز ماشین‌آلات و بالابرها به سیستم تعلیق جاذب ارتعاش و تنظیم بالانس دینامیکی تجهیزات دوار جهت کاهش انتقال ارتعاش به بدن.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'job',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 3,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 4,
        },
        {
          category: 'physical',
          factorKey: null,
          factorName: null,
          title: 'ایزولاسیون مهندسی منبع انرژی فیزیکی و نصب حفاظ و شیلد ایمن',
          description: 'کاهش شدت عامل فیزیکی از طریق محصورسازی منبع، فاصله‌گذاری مهندسی و نصب موانع جاذب در مسیر انتشار.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 3,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 4,
        },
        {
          category: 'physical',
          factorKey: null,
          factorName: null,
          title: 'محدودسازی زمان مواجهه و پایش دوره‌ای عوامل زیان‌آور فیزیکی',
          description: 'اجرای برنامه چرخش شغلی جهت کاهش مدت مواجهه روزانه همراه با اندازه‌گیری ادواری سطوح عامل فیزیکی.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 4,
        },

        // CHEMICAL
        {
          category: 'chemical',
          factorKey: 'chemical::chem_benzene',
          factorName: 'بنزن',
          title: 'استقرار سیستم نمونه‌گیری مداربسته (Closed-Loop) و حذف تخلیه باز بنزن',
          description: 'جایگزینی شیرهای نمونه‌گیری باز با سامانه نمونه‌گیری بسته دارای خط برگشت بخار به فلر/سیستم بازیابی جهت حذف تماس تنفسی و پوستی با بنزن.',
          controlLevelCode: 'eliminate',
          suggestedScopeType: 'unit',
          erReduction: 4,
          hrReduction: 2,
          feasibility: 2,
          speed: 2,
          relativeCost: 5,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: 'chemical::chem_benzene',
          factorName: 'بنزن',
          title: 'جایگزینی حلال‌ها و شوینده‌های حاوی بنزن با ترکیبات غیرسرطان‌زای ایمن‌تر',
          description: 'حذف مصرف شوینده‌ها و برش‌های بنزنی در عملیات غیرفرآیندی و جایگزینی با حلال‌های آلی فاقد کد خطر H350/H340.',
          controlLevelCode: 'substitute',
          suggestedScopeType: 'complex',
          erReduction: 3,
          hrReduction: 2,
          feasibility: 2,
          speed: 2,
          relativeCost: 4,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: 'chemical::chem_benzene',
          factorName: 'بنزن',
          title: 'ارتقاء آب‌بندی پمپ‌ها (Double Mechanical Seal) و نصب تهویه موضعی (LEV)',
          description: 'تعویض پکینگ و سیل‌های فرسوده با مکانیکال سیل دوبل مجهز به پایش فشار و نصب هود مکنده موضعی در نقاط بارگیری و آزمایشگاه.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 3,
          hrReduction: 1,
          feasibility: 3,
          speed: 2,
          relativeCost: 4,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: 'chemical::chem_h2so4',
          factorName: 'اسید سولفوریک',
          title: 'مکانیزه‌سازی تزریق اسید سولفوریک با پمپ دوزینگ بسته و گارد ضدپاشش فلنج‌ها',
          description: 'تجهیز خطوط انتقال اسید سولفوریک به پمپ دوزینگ اتوماتیک، لوله‌کشی دوجداره و حفاظ پلاستیکی ضداسید (Flange Guard) برای جلوگیری از پاشش و میست اسیدی.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 3,
          hrReduction: 1,
          feasibility: 3,
          speed: 3,
          relativeCost: 4,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: 'chemical::chem_h2so4',
          factorName: 'اسید سولفوریک',
          title: 'نصب و تست هفتگی دوش و چشم‌شوی اضطراری در مجاورت ایستگاه تزریق اسید',
          description: 'تأمین دوش و چشم‌شوی استاندارد ANSI Z358.1 با آب ولرم در فاصله حداکثر ۱۰ ثانیه از نقاط بارگیری و نمونه‌گیری اسید سولفوریک.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 4,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: 'chemical::chem_h2so4',
          factorName: 'اسید سولفوریک',
          title: 'دستورالعمل کار ایمن با اسیدهای خورنده، آموزش واکنش اضطراری و شیلد ضداسید',
          description: 'بازنگری SOP تخلیه و نمونه‌گیری اسید سولفوریک همراه با الزام شیلد تمام‌صورت، دستکش و چکمه مقاوم اسیدی و کیت خنثی‌سازی نشت.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 5,
          relativeCost: 1,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: 'chemical::chem_ammonia',
          factorName: 'آمونیاک',
          title: 'نصب آشکارساز نشت آمونیاک و شیر قطع اضطراری خودکار روی خطوط سردخانه',
          description: 'تجهیز سالن کمپرسورها و مخازن آمونیاک به سنسور الکتروشیمیایی پیوسته، فن تهویه اضطراری و شیر قطع سریع از راه دور.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 3,
          hrReduction: 1,
          feasibility: 3,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: 'chemical::custom_گردوغبار_کلی',
          factorName: 'گردوغبار کلی',
          title: 'نصب سیستم غبارگیر بگ‌فیلتر و هود مکش موضعی در ایستگاه کیسه‌گیری و انتقال پودر',
          description: 'کنترل گردوغبار در نقطه تولید از طریق محصورسازی نقاله و نصب بگ‌فیلتر با راندمان بالای ۹۹٪.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 3,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: null,
          factorName: null,
          title: 'نصب تهویه موضعی (LEV) و محصورسازی منبع انتشار آلاینده شیمیایی',
          description: 'طراحی و اجرای سیستم تهویه مکنده موضعی و آب‌بندی اتصالات در نقطه انتشار بخارات، گازها یا ذرات شیمیایی مطابق استاندارد ACGIH.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 3,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: null,
          factorName: null,
          title: 'جایگزینی مواد شیمیایی پرخطر با ترکیبات کم‌سمیت و فراریت پایین‌تر',
          description: 'بازنگری فهرست مواد مصرفی بر مبنای SDS و جایگزینی مواد دارای جملات خطر شدید با گزینه‌های ایمن‌تر در فرآیند و نگهداری.',
          controlLevelCode: 'substitute',
          suggestedScopeType: 'unit',
          erReduction: 3,
          hrReduction: 2,
          feasibility: 2,
          speed: 2,
          relativeCost: 4,
          referenceChapter: 5,
        },
        {
          category: 'chemical',
          factorKey: null,
          factorName: null,
          title: 'پایش دوره‌ای هوای تنفسی، مدیریت SDS و آموزش کار ایمن با مواد شیمیایی',
          description: 'انجام نمونه‌برداری شخصی محیط کار، دسترس‌پذیرسازی SDS فارسی در محل مصرف و آموزش الزامات ایمنی شیمیایی.',
          controlLevelCode: 'monitoring',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 5,
          relativeCost: 1,
          referenceChapter: 5,
        },

        // ERGONOMIC
        {
          category: 'ergonomic',
          factorKey: 'ergonomic::erg_niosh',
          factorName: 'برداشتن/حمل بار',
          title: 'مکانیزه‌سازی جابجایی تجهیزات سنگین با جرثقیل بازویی، تیفور و ترولی هیدرولیک',
          description: 'حذف نیاز به بلند کردن دستی قطعات، بشکه‌ها و شیرآلات سنگین از طریق نصب بالابر برقی، جک پالت و گاری‌های چندچرخ ارگونومیک.',
          controlLevelCode: 'eliminate',
          suggestedScopeType: 'unit',
          erReduction: 3,
          hrReduction: 2,
          feasibility: 3,
          speed: 3,
          relativeCost: 4,
          referenceChapter: 14,
        },
        {
          category: 'ergonomic',
          factorKey: 'ergonomic::erg_niosh',
          factorName: 'برداشتن/حمل بار',
          title: 'تنظیم ارتفاع بارگیری در محدوده آرنج تا زانو و محدودسازی وزن بسته‌ها به زیر ۲۰ کیلوگرم',
          description: 'استفاده از میز جک‌دار هم‌ترازکننده پالت و بسته‌بندی در واحدهای سبک‌تر جهت کاهش شاخص بار NIOSH (LI <= 1.0).',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'job',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 4,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 14,
        },
        {
          category: 'ergonomic',
          factorKey: 'ergonomic::erg_niosh',
          factorName: 'برداشتن/حمل بار',
          title: 'اجرای چرخش شغلی، حمل دونفره بارهای حجیم و کارگاه عملی اصول حمل دستی بار',
          description: 'تقسیم وظایف حمل بار بین اعضای تیم، الزام حمل دونفره اقلام بالای ۲۳ کیلوگرم در نبود تجهیزات مکانیکی و آموزش تکنیک صحیح لیفتینگ.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 5,
          relativeCost: 1,
          referenceChapter: 14,
        },
        {
          category: 'ergonomic',
          factorKey: 'ergonomic::erg_rosa',
          factorName: 'کار با کامپیوتر',
          title: 'تجهیز اتاق کنترل به صندلی ارگونومیک ۲۴ ساعته، بازوی تنظیم مانیتور و زیرپایی',
          description: 'تأمین تجهیزات قابل تنظیم مطابق چک‌لیست ROSA جهت قرارگیری سر، مچ دست و کمر اپراتورها در وضعیت خنثی و کاهش فشار گردنی.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'job',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 5,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 14,
        },
        {
          category: 'ergonomic',
          factorKey: 'ergonomic::custom_نشستن_طولانی',
          factorName: 'نشستن طولانی',
          title: 'استقرار برنامه میکرو-استراحت حرکتی و میزهای قابل تنظیم نشسته-ایستاده',
          description: 'الزام تغییر وضعیت بدنی و حرکات کششی ۵ دقیقه‌ای در هر ساعت کاری و تجهیز ایستگاه‌ها به میز با قابلیت تنظیم ارتفاع.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 5,
          relativeCost: 1,
          referenceChapter: 14,
        },
        {
          category: 'ergonomic',
          factorKey: null,
          factorName: null,
          title: 'بازطراحی مهندسی ایستگاه کار و استفاده از ابزارآلات کمکی ارگونومیک',
          description: 'تنظیم ارتفاع دسترسی به شیرآلات و تابلوها و بکارگیری اهرم‌ها و ابزارهای دسته‌ارگونومیک جهت حذف خمش و چرخش‌های شدید تنه.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'job',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 4,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 14,
        },
        {
          category: 'ergonomic',
          factorKey: null,
          factorName: null,
          title: 'برنامه‌ریزی چرخش وظایف، استراحت‌های کوتاه و آموزش ارگونومی محیط کار',
          description: 'جلوگیری از کارهای تکراری طولانی‌مدت با جابجایی نوبتی بین ایستگاه‌های مختلف و آموزش پیشگیری از اختلالات اسکلتی-عضلانی.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 5,
          relativeCost: 1,
          referenceChapter: 14,
        },

        // BIOLOGICAL
        {
          category: 'biological',
          factorKey: 'biological::bio_cooling_water',
          factorName: 'آب غیرشرب (صنعتی، خنک‌کننده)',
          title: 'کنترل خودکار تزریق بایوساید، رسوب‌زدایی و شست‌وشوی برج‌های خنک‌کننده',
          description: 'اجرای برنامه مهندسی تصفیه آب صنعتی و نصب قطره‌گیر (Drift Eliminator) جهت جلوگیری از انتشار آئروسل حاوی لژیونلا.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 3,
          hrReduction: 1,
          feasibility: 3,
          speed: 3,
          relativeCost: 3,
          referenceChapter: 7,
        },
        {
          category: 'biological',
          factorKey: 'biological::custom_ویروس',
          factorName: 'ویروس',
          title: 'افزایش نرخ تعویض هوای تازه و نصب فیلتراسیون مناسب در سیستم تهویه مطبوع',
          description: 'بهینه‌سازی جریان هوای تازه (ACH) در فضاهای بسته، اتاق‌های کنترل و رختکن‌ها همراه با ضدعفونی سطوح پرکاربرد.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 4,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 7,
        },
        {
          category: 'biological',
          factorKey: null,
          factorName: null,
          title: 'بهسازی بهداشتی و ایزولاسیون منابع پساب، لجن صنعتی و مسیرهای انتقال زیستی',
          description: 'پوشش و محصورسازی کانال‌های پساب، گندزدایی دوره‌ای محوطه و جلوگیری از تجمع آب‌های راکد و ناقلین زیستی.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 4,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 7,
        },
        {
          category: 'biological',
          factorKey: null,
          factorName: null,
          title: 'پایش میکروبی دوره‌ای آب و محیط، واکسیناسیون شغلی و بهداشت فردی',
          description: 'نمونه‌برداری مستمر شاخص‌های میکروبی، اجرای برنامه ایمن‌سازی شغلی و نظارت بر رعایت پروتکل‌های شست‌وشو و پسماند.',
          controlLevelCode: 'monitoring',
          suggestedScopeType: 'job',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 5,
          relativeCost: 1,
          referenceChapter: 7,
        },

        // PSYCHOSOCIAL
        {
          category: 'psychosocial',
          factorKey: 'psychosocial::custom_نوبتکاری',
          factorName: 'نوبتکاری',
          title: 'اصلاح الگوی چرخش شیفت رو به جلو (صبح-عصر-شب) و سقف ساعات اضافه‌کاری',
          description: 'تنظیم برنامه شیفت منطبق با ریتم شبانه‌روزی بدن، تضمین زمان استراحت کافی بین نوبت‌ها و جلوگیری از اضافه‌کاری‌های پی‌درپی.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'complex',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 4,
          speed: 3,
          relativeCost: 2,
          referenceChapter: 8,
        },
        {
          category: 'psychosocial',
          factorKey: 'psychosocial::custom_کار_انفرادی',
          factorName: 'کار انفرادی',
          title: 'استقرار سامانه هشدار نفر افتاده (Man-Down) و پروتکل بازرسی دوره‌ای نقاط دورافتاده',
          description: 'تجهیز اپراتورهای کار انفرادی به بی‌سیم دارای سنسور سقوط و چک‌این دوره‌ای با اتاق کنترل جهت کاهش تنش انزوای شغلی و ارتقای ایمنی.',
          controlLevelCode: 'engineering',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 4,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 8,
        },
        {
          category: 'psychosocial',
          factorKey: null,
          factorName: null,
          title: 'تعدیل بار کاری، شفاف‌سازی ماتریس مسئولیت‌ها (RACI) و اجرای مدیریت تغییرات (MOC)',
          description: 'بازنگری تقسیم وظایف در دوره‌های تعمیرات اساسی، ابلاغ شفاف شرح شغل و برگزاری جلسات توجیهی پیش از تغییرات فرآیندی.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'unit',
          erReduction: 2,
          hrReduction: 1,
          feasibility: 4,
          speed: 4,
          relativeCost: 2,
          referenceChapter: 8,
        },
        {
          category: 'psychosocial',
          factorKey: null,
          factorName: null,
          title: 'برنامه حمایت سرپرستی، کارگاه مدیریت استرس و دسترسی محرمانه به مشاوره شغلی',
          description: 'برگزاری نشست‌های منظم حل مسئله با حضور سرپرستان و ارائه خدمات مشاوره روانشناسی صنعتی به کارکنان شیفت.',
          controlLevelCode: 'administrative',
          suggestedScopeType: 'complex',
          erReduction: 1,
          hrReduction: 0,
          feasibility: 5,
          speed: 4,
          relativeCost: 1,
          referenceChapter: 8,
        },
      ];

      for (const item of INITIAL_LIBRARY_SEED) {
        await executeSql(
          `
          INSERT INTO control_action_library (
            category, factor_key, factor_name, title, description,
            control_level_code, suggested_scope_type, er_reduction, hr_reduction,
            feasibility, speed, relative_cost, reference_chapter, reference_chunk_id,
            status, updated_by_role, created_at, updated_at
          )
          VALUES (
            $1, $2, $3, $4, $5,
            $6, $7, $8, $9,
            $10, $11, $12, $13, NULL,
            'active', NULL, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
          );
          `,
          [
            item.category,
            item.factorKey,
            item.factorName,
            item.title,
            item.description,
            item.controlLevelCode,
            item.suggestedScopeType,
            item.erReduction,
            item.hrReduction,
            item.feasibility,
            item.speed,
            item.relativeCost,
            item.referenceChapter,
          ]
        );
      }
    }

    // 7. Date Dimension Table & Jalali Seed
    await executeSql(`
      CREATE TABLE IF NOT EXISTS dim_date (
        date_key DATE PRIMARY KEY,
        gregorian_year INT NOT NULL,
        gregorian_month INT NOT NULL,
        gregorian_day INT NOT NULL,
        jalali_date TEXT NOT NULL,
        jalali_year INT NOT NULL,
        jalali_month INT NOT NULL,
        jalali_day INT NOT NULL,
        jalali_month_name_fa TEXT NOT NULL,
        jalali_season_number INT NOT NULL,
        jalali_season_fa TEXT NOT NULL,
        jalali_year_month TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      );
      ALTER TABLE dim_date ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
    `);
    await seedDimDateIfNeeded();

    // 7b. Power BI Read-Only API Tokens (Hashed, Revocable)
    await executeSql(`
      CREATE TABLE IF NOT EXISTS bi_api_tokens (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        token_prefix TEXT NOT NULL,
        token_hash TEXT NOT NULL UNIQUE,
        created_by TEXT NOT NULL,
        is_active BOOLEAN NOT NULL DEFAULT TRUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
        last_used_at TIMESTAMPTZ,
        revoked_at TIMESTAMPTZ
      );
      CREATE INDEX IF NOT EXISTS idx_bi_api_tokens_hash ON bi_api_tokens(token_hash);
    `);

    // 8. Read-Only BI SQL Views
    await executeSql(`
      DROP VIEW IF EXISTS vw_factor_action_links;
      DROP VIEW IF EXISTS vw_fact_training_courses;
      DROP VIEW IF EXISTS vw_fact_actions;
      DROP VIEW IF EXISTS vw_fact_risk;
      DROP VIEW IF EXISTS vw_dim_org;
      DROP VIEW IF EXISTS vw_dim_date;
    `);
    await executeSql(`
      CREATE OR REPLACE VIEW vw_dim_org AS
      WITH latest_ra AS (
        SELECT DISTINCT ON (job_id)
          job_id,
          seg_code,
          worker_count,
          shift_hours,
          created_at
        FROM risk_assessments
        ORDER BY job_id, (merged_from_job_id IS NULL) DESC, version DESC, id DESC
      )
      SELECT
        j.id AS job_id,
        c.id AS complex_id,
        c.name AS complex_name,
        c.theme_color AS complex_theme_color,
        u.id AS unit_id,
        u.name AS unit_name,
        j.title AS job_title,
        j.role_type,
        j.work_type,
        COALESCE(NULLIF(lra.seg_code, ''), NULLIF(j.seg_group, ''), 'SEG-01') AS seg_code,
        COALESCE(lra.worker_count, j.worker_count, 1) AS worker_count,
        COALESCE(NULLIF(lra.shift_hours, ''), NULLIF(j.exposure_duration_hours, ''), NULLIF(j.work_type, ''), 'نوبت‌کاری / روزکار') AS shift_pattern,
        j.exposure_duration_hours,
        j.existing_controls,
        j.exposure_notes,
        GREATEST(j.updated_at, COALESCE(lra.created_at, j.updated_at)) AS updated_at
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      LEFT JOIN latest_ra lra ON lra.job_id = j.id
      WHERE c.is_active = TRUE
        AND u.is_active = TRUE
        AND j.is_active = TRUE;
    `);

    await executeSql(`
      CREATE OR REPLACE VIEW vw_fact_risk AS
      WITH latest_assessments AS (
        SELECT DISTINCT ON (ra.job_id, COALESCE(ra.merged_from_job_id, ''))
          ra.id,
          ra.job_id,
          ra.version,
          ra.assessment_date,
          ra.assessment_date_jalali,
          ra.shift_hours,
          ra.seg_code,
          ra.worker_count,
          ra.status,
          ra.prepared_by,
          ra.reviewed_by,
          ra.approved_by,
          ra.is_demo,
          ra.created_at
        FROM risk_assessments ra
        ORDER BY ra.job_id, COALESCE(ra.merged_from_job_id, ''), ra.version DESC, ra.id DESC
      )
      SELECT
        rfr.id AS factor_result_id,
        la.id AS assessment_id,
        la.job_id,
        c.id AS complex_id,
        c.name AS complex_name,
        c.theme_color AS complex_theme_color,
        u.id AS unit_id,
        u.name AS unit_name,
        j.title AS job_title,
        la.version AS assessment_version,
        la.assessment_date,
        la.assessment_date_jalali,
        la.shift_hours,
        COALESCE(NULLIF(la.seg_code, ''), NULLIF(j.seg_group, ''), 'SEG-01') AS seg_code,
        la.worker_count,
        la.status::text AS assessment_status,
        la.prepared_by,
        la.reviewed_by,
        la.approved_by,
        la.is_demo,
        rfr.category::text AS category,
        rfr.factor_key,
        rfr.factor_name,
        rfr.measured_value,
        rfr.measured_text,
        rfr.oel,
        rfr.al,
        rfr.unit_of_measure,
        rfr.initial_er,
        rfr.initial_hr,
        rfr.initial_score,
        rfr.initial_level_rank,
        COALESCE(rl_init.label_fa, 'ارزیابی‌نشده') AS initial_level_fa,
        COALESCE(rl_init.label_en, 'Unassessed') AS initial_level_en,
        COALESCE(rl_init.color_hex, '#94A3B8') AS initial_color_hex,
        rfr.level_source,
        rfr.level_basis,
        rfr.initial_er_default,
        rfr.initial_hr_default,
        rfr.initial_score_default,
        rfr.residual_er,
        rfr.residual_hr,
        rfr.residual_score,
        rfr.residual_level_rank,
        rl_res.label_fa AS residual_level_fa,
        rl_res.label_en AS residual_level_en,
        rl_res.color_hex AS residual_color_hex,
        rfr.hazard_code,
        rfr.hazard_group,
        rfr.consequence,
        rfr.recommended_controls,
        CASE
          WHEN rfr.oel IS NOT NULL AND rfr.oel > 0 AND rfr.measured_value IS NOT NULL
            THEN ROUND(rfr.measured_value / rfr.oel, 4)
          ELSE NULL
        END AS exposure_to_oel_ratio,
        CASE
          WHEN rfr.initial_score IS NOT NULL AND rfr.initial_score > 0 AND rfr.residual_score IS NOT NULL
            THEN ROUND(((rfr.initial_score - rfr.residual_score) / rfr.initial_score) * 100.0, 2)
          ELSE NULL
        END AS risk_reduction_percent,
        CASE
          WHEN rfr.residual_level_rank IS NOT NULL AND rfr.initial_level_rank IS NOT NULL
            THEN (rfr.initial_level_rank - rfr.residual_level_rank)
          ELSE NULL
        END AS level_rank_reduction,
        rfr.created_at,
        GREATEST(rfr.created_at, la.created_at) AS updated_at
      FROM risk_factor_results rfr
      INNER JOIN latest_assessments la ON la.id = rfr.assessment_id
      INNER JOIN exposure_jobs j ON j.id = la.job_id
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      LEFT JOIN risk_levels rl_init ON rl_init.rank = rfr.initial_level_rank
      LEFT JOIN risk_levels rl_res ON rl_res.rank = rfr.residual_level_rank
      WHERE c.is_active = TRUE
        AND u.is_active = TRUE
        AND j.is_active = TRUE
        AND COALESCE(rfr.is_superseded, FALSE) = FALSE;
    `);

    await executeSql(`
      CREATE OR REPLACE VIEW vw_fact_actions AS
      SELECT
        ca.id AS action_id,
        ca.company_id,
        c.id AS complex_id,
        c.name AS complex_name,
        c.theme_color AS complex_theme_color,
        u.id AS unit_id,
        u.name AS unit_name,
        ca.job_id,
        j.title AS job_title,
        ca.factor_result_id,
        rfr.factor_key,
        rfr.factor_name,
        ca.chapter_number,
        ca.chapter_title,
        ca.hazard_category,
        ca.hazard_source,
        ca.control_level,
        ca.title,
        ca.description,
        ca.responsible_party,
        ca.target_timeline,
        ca.due_date,
        ca.completed_at,
        ca.estimated_cost,
        ca.risk_reduction_percent,
        ca.alarp_impact,
        CASE
          WHEN ca.status::text = 'done' THEN 'done'
          WHEN ca.due_date IS NOT NULL AND ca.due_date < CURRENT_DATE THEN 'overdue'
          WHEN ca.status::text IN ('open', 'in_progress', 'done', 'overdue') THEN ca.status::text
          ELSE 'open'
        END AS status,
        ca.status_label,
        CASE
          WHEN ca.due_date IS NULL THEN 0
          WHEN ca.status::text = 'done' AND ca.completed_at IS NOT NULL
            THEN GREATEST(0, (ca.completed_at::date - ca.due_date))
          WHEN ca.status::text <> 'done'
            THEN GREATEST(0, (CURRENT_DATE - ca.due_date))
          ELSE 0
        END AS overdue_days,
        (
          ca.status::text <> 'done'
          AND ca.due_date IS NOT NULL
          AND ca.due_date < CURRENT_DATE
        ) AS is_overdue,
        ca.reference_standard,
        ca.initial_risk_score,
        ca.residual_risk_score,
        ca.disproportion_factor,
        ca.source_assessment_id,
        ca.scope_type,
        ca.scope_id,
        ca.control_level_code,
        ca.responsible_role,
        ca.status_code,
        ca.due_date_auto,
        ca.approved_by_role,
        ca.approved_at,
        ca.is_demo,
        ca.created_at,
        COALESCE(ca.updated_at, ca.completed_at, ca.created_at) AS updated_at
      FROM corrective_actions ca
      LEFT JOIN exposure_jobs j ON j.id = ca.job_id
      LEFT JOIN exposure_units u ON u.id = j.unit_id
      LEFT JOIN exposure_complexes c ON c.id = j.complex_id
      LEFT JOIN risk_factor_results rfr ON rfr.id = ca.factor_result_id
      WHERE (ca.job_id IS NULL OR (c.id IS NOT NULL AND c.is_active = TRUE AND u.is_active = TRUE AND j.is_active = TRUE))
        AND (
          ca.scope_type <> 'unit' OR ca.scope_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM exposure_units eu
            LEFT JOIN exposure_complexes ec ON ec.id = eu.complex_id
            WHERE eu.id = ca.scope_id AND (eu.is_active = FALSE OR ec.is_active = FALSE)
          )
        )
        AND (
          ca.scope_type <> 'complex' OR ca.scope_id IS NULL OR NOT EXISTS (
            SELECT 1 FROM exposure_complexes ec
            WHERE ec.id = ca.scope_id AND ec.is_active = FALSE
          )
        );
    `);

    await executeSql(`
      CREATE OR REPLACE VIEW vw_factor_action_links AS
      SELECT DISTINCT
        ca.id AS action_id,
        COALESCE(arl.factor_result_id, ca.factor_result_id) AS factor_result_id,
        COALESCE(ca.status_code, 'proposed') AS status_code,
        COALESCE(ca.control_level_code, 'engineering') AS control_level_code
      FROM corrective_actions ca
      LEFT JOIN action_risk_link arl ON arl.action_id = ca.id
      WHERE COALESCE(arl.factor_result_id, ca.factor_result_id) IS NOT NULL;
    `);

    await executeSql(`
      CREATE OR REPLACE VIEW vw_fact_training_courses AS
      WITH latest_assessments AS (
        SELECT DISTINCT ON (ra.job_id, COALESCE(ra.merged_from_job_id, ''))
          ra.id,
          ra.job_id,
          ra.version,
          ra.assessment_date,
          ra.assessment_date_jalali,
          ra.worker_count,
          ra.training_courses
        FROM risk_assessments ra
        ORDER BY ra.job_id, COALESCE(ra.merged_from_job_id, ''), ra.version DESC, ra.id DESC
      )
      SELECT
        la.id AS assessment_id,
        la.job_id,
        c.id AS complex_id,
        c.name AS complex_name,
        c.theme_color AS complex_theme_color,
        u.id AS unit_id,
        u.name AS unit_name,
        j.title AS job_title,
        la.worker_count,
        la.assessment_date,
        la.assessment_date_jalali,
        BTRIM(tc.course_name) AS course_name
      FROM latest_assessments la
      INNER JOIN exposure_jobs j ON j.id = la.job_id
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(la.training_courses, '[]'::jsonb)) AS tc(course_name)
      WHERE BTRIM(tc.course_name) <> ''
        AND c.is_active = TRUE
        AND u.is_active = TRUE
        AND j.is_active = TRUE;
    `);

    await executeSql(`
      CREATE OR REPLACE VIEW vw_dim_date AS
      SELECT
        date_key,
        gregorian_year,
        gregorian_month,
        gregorian_day,
        jalali_date,
        jalali_year,
        jalali_month,
        jalali_day,
        jalali_month_name_fa,
        jalali_season_number,
        jalali_season_fa,
        jalali_year_month,
        updated_at
      FROM dim_date;
    `);

    try {
      await executeSql(`CHECKPOINT;`);
    } catch {
      // Ignore checkpoint errors on non-superuser external connections
    }
  })().catch((err) => {
    relationalSchemaReadyPromise = null;
    throw err;
  });

  return relationalSchemaReadyPromise;
}

export function resetRelationalSchemaReadyForTest(): void {
  relationalSchemaReadyPromise = null;
}

export async function upsertExposureHierarchyToPostgres(payload: {
  complexes: ExposureComplexItem[];
  units: ExposureUnitItem[];
  jobs: ExposureJobItem[];
  pruneMissing?: boolean;
}): Promise<void> {
  await ensureRelationalCohraSchema();

  const [existingComplexRows, existingUnitRows, existingJobRows] = await Promise.all([
    executeSql<{
      id: string;
      is_active: boolean;
      merged_into_complex_id: string | null;
      is_official: boolean;
    }>(`SELECT id, is_active, merged_into_complex_id, is_official FROM exposure_complexes;`),
    executeSql<{
      id: string;
      is_active: boolean;
      merged_into_unit_id: string | null;
      is_official: boolean;
      source: string;
    }>(`SELECT id, is_active, merged_into_unit_id, is_official, source FROM exposure_units;`),
    executeSql<{
      id: string;
      is_active: boolean;
      merged_into_job_id: string | null;
      is_official: boolean;
      source: string;
      profile_headcount: number | null;
      headcount_source: string | null;
    }>(`SELECT id, is_active, merged_into_job_id, is_official, source, profile_headcount, headcount_source FROM exposure_jobs;`),
  ]);

  const existingComplexMap = new Map(existingComplexRows.map((r) => [r.id, r]));
  const existingUnitMap = new Map(existingUnitRows.map((r) => [r.id, r]));
  const existingJobMap = new Map(existingJobRows.map((r) => [r.id, r]));

  for (const c of payload.complexes) {
    const prev = existingComplexMap.get(c.id);
    const isActive = c.isActive !== undefined ? c.isActive : (prev?.is_active ?? true);
    const mergedIntoComplexId =
      c.mergedIntoComplexId !== undefined
        ? c.mergedIntoComplexId
        : (prev?.merged_into_complex_id ?? null);
    const isOfficial = c.isOfficial !== undefined ? c.isOfficial : (prev?.is_official ?? true);

    await executeSql(
      `
      INSERT INTO exposure_complexes (id, name, theme_color, is_active, merged_into_complex_id, is_official, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (id) DO UPDATE SET
        name = EXCLUDED.name,
        theme_color = EXCLUDED.theme_color,
        is_active = EXCLUDED.is_active,
        merged_into_complex_id = EXCLUDED.merged_into_complex_id,
        is_official = EXCLUDED.is_official;
      `,
      [
        c.id,
        c.name,
        c.themeColor || 'teal',
        isActive,
        mergedIntoComplexId,
        isOfficial,
        c.createdAt || new Date().toISOString(),
      ]
    );
  }

  for (const u of payload.units) {
    const prev = existingUnitMap.get(u.id);
    const isActive = u.isActive !== undefined ? u.isActive : (prev?.is_active ?? true);
    const mergedIntoUnitId =
      u.mergedIntoUnitId !== undefined
        ? u.mergedIntoUnitId
        : (prev?.merged_into_unit_id ?? null);
    const isOfficial = u.isOfficial !== undefined ? u.isOfficial : (prev?.is_official ?? true);
    const source = u.source !== undefined ? u.source : (prev?.source ?? 'رسمی');

    await executeSql(
      `
      INSERT INTO exposure_units (id, complex_id, name, is_active, merged_into_unit_id, is_official, source, created_at)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
      ON CONFLICT (id) DO UPDATE SET
        complex_id = EXCLUDED.complex_id,
        name = EXCLUDED.name,
        is_active = EXCLUDED.is_active,
        merged_into_unit_id = EXCLUDED.merged_into_unit_id,
        is_official = EXCLUDED.is_official,
        source = EXCLUDED.source;
      `,
      [
        u.id,
        u.complexId,
        u.name,
        isActive,
        mergedIntoUnitId,
        isOfficial,
        source,
        u.createdAt || new Date().toISOString(),
      ]
    );
  }

  const jobChunkSize = 150;
  for (let i = 0; i < payload.jobs.length; i += jobChunkSize) {
    const chunk = payload.jobs.slice(i, i + jobChunkSize);
    const placeholders: string[] = [];
    const params: SqlParam[] = [];
    let p = 1;
    for (const j of chunk) {
      const prev = existingJobMap.get(j.id);
      const isActive = j.isActive !== undefined ? j.isActive : (prev?.is_active ?? true);
      const mergedIntoJobId =
        j.mergedIntoJobId !== undefined ? j.mergedIntoJobId : (prev?.merged_into_job_id ?? null);
      const isOfficial = j.isOfficial !== undefined ? j.isOfficial : (prev?.is_official ?? true);
      const source = j.source !== undefined ? j.source : (prev?.source ?? 'رسمی');
      const profileHeadcount =
        j.profileHeadcount !== undefined ? j.profileHeadcount : (prev?.profile_headcount ?? null);
      const headcountSource =
        j.headcountSource !== undefined ? j.headcountSource : (prev?.headcount_source ?? null);

      placeholders.push(
        `($${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++}, $${p++})`
      );
      params.push(
        j.id,
        j.complexId,
        j.unitId,
        j.title,
        j.roleType || 'سایر',
        j.workType || '',
        Math.max(1, Number(j.workerCount) || 1),
        j.officialWorkerCount ?? null,
        j.contractorWorkerCount ?? null,
        j.subcontractorWorkerCount ?? null,
        j.dailyWorkHours ?? null,
        j.segGroup || '',
        j.exposureDurationHours || '',
        j.existingControls || '',
        j.exposureNotes || '',
        isActive,
        mergedIntoJobId,
        isOfficial,
        source,
        profileHeadcount,
        headcountSource,
        j.createdAt || new Date().toISOString(),
        j.updatedAt || j.createdAt || new Date().toISOString()
      );
    }

    await executeSql(
      `
      INSERT INTO exposure_jobs (
        id, complex_id, unit_id, title, role_type, work_type, worker_count,
        official_workers, contractor_workers, subcontractor_workers, daily_work_hours,
        seg_group, exposure_duration_hours, existing_controls, exposure_notes,
        is_active, merged_into_job_id, is_official, source, profile_headcount, headcount_source,
        created_at, updated_at
      ) VALUES ${placeholders.join(', ')}
      ON CONFLICT (id) DO UPDATE SET
        complex_id = EXCLUDED.complex_id,
        unit_id = EXCLUDED.unit_id,
        title = EXCLUDED.title,
        role_type = EXCLUDED.role_type,
        work_type = EXCLUDED.work_type,
        worker_count = EXCLUDED.worker_count,
        official_workers = COALESCE(EXCLUDED.official_workers, exposure_jobs.official_workers),
        contractor_workers = COALESCE(EXCLUDED.contractor_workers, exposure_jobs.contractor_workers),
        subcontractor_workers = COALESCE(EXCLUDED.subcontractor_workers, exposure_jobs.subcontractor_workers),
        daily_work_hours = COALESCE(EXCLUDED.daily_work_hours, exposure_jobs.daily_work_hours),
        seg_group = EXCLUDED.seg_group,
        exposure_duration_hours = EXCLUDED.exposure_duration_hours,
        existing_controls = EXCLUDED.existing_controls,
        exposure_notes = EXCLUDED.exposure_notes,
        is_active = EXCLUDED.is_active,
        merged_into_job_id = EXCLUDED.merged_into_job_id,
        is_official = EXCLUDED.is_official,
        source = EXCLUDED.source,
        profile_headcount = COALESCE(EXCLUDED.profile_headcount, exposure_jobs.profile_headcount),
        headcount_source = COALESCE(EXCLUDED.headcount_source, exposure_jobs.headcount_source),
        updated_at = EXCLUDED.updated_at;
      `,
      params
    );
  }

  const jobsWithActivities = payload.jobs.filter(
    (j) => Array.isArray(j.activities) && j.activities.length > 0
  );
  for (const j of jobsWithActivities) {
    await syncJobActivitiesWithRunner(executeSql, j, { skipActivityPrune: true });
  }
  for (const j of jobsWithActivities) {
    const activeActivityIds = (j.activities || []).map((a) => a.id);
    await executeSql(
      `DELETE FROM exposure_job_activities WHERE job_id = $1 AND NOT (id = ANY($2::text[]));`,
      [j.id, activeActivityIds] as unknown as SqlParam[]
    );
  }

  if (payload.pruneMissing && payload.complexes.length > 0) {
    const jobIds = payload.jobs.map((j) => j.id);
    const unitIds = payload.units.map((u) => u.id);
    const complexIds = payload.complexes.map((c) => c.id);

    if (jobIds.length > 0) {
      const jobIdsJson = JSON.stringify(jobIds);
      await executeSql(
        `DELETE FROM corrective_actions ca WHERE ca.is_demo = TRUE AND ca.job_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text($1::jsonb) AS keep(id) WHERE keep.id = ca.job_id);`,
        [jobIdsJson]
      );
      await executeSql(
        `DELETE FROM exposure_jobs ej WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text($1::jsonb) AS keep(id) WHERE keep.id = ej.id);`,
        [jobIdsJson]
      );
    } else {
      await executeSql(`DELETE FROM exposure_jobs;`);
    }

    if (unitIds.length > 0) {
      await executeSql(
        `DELETE FROM exposure_units eu WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text($1::jsonb) AS keep(id) WHERE keep.id = eu.id);`,
        [JSON.stringify(unitIds)]
      );
    } else {
      await executeSql(`DELETE FROM exposure_units;`);
    }

    await executeSql(
      `DELETE FROM exposure_complexes ec WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements_text($1::jsonb) AS keep(id) WHERE keep.id = ec.id);`,
      [JSON.stringify(complexIds)]
    );
  }
}

async function ensureSingleJobInPostgres(
  run: SqlRunner,
  job: ExposureJobItem,
  complexName?: string,
  unitName?: string
): Promise<void> {
  await run(
    `
    INSERT INTO exposure_complexes (id, name, theme_color)
    VALUES ($1, $2, 'teal')
    ON CONFLICT (id) DO NOTHING;
    `,
    [job.complexId, complexName || job.complexId]
  );

  await run(
    `
    INSERT INTO exposure_units (id, complex_id, name)
    VALUES ($1, $2, $3)
    ON CONFLICT (id) DO NOTHING;
    `,
    [job.unitId, job.complexId, unitName || job.unitId]
  );

  await run(
    `
    INSERT INTO exposure_jobs (
      id, complex_id, unit_id, title, role_type, work_type, worker_count,
      official_workers, contractor_workers, subcontractor_workers, daily_work_hours,
      seg_group, exposure_duration_hours, existing_controls, exposure_notes,
      created_at, updated_at
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
    ON CONFLICT (id) DO UPDATE SET
      complex_id = EXCLUDED.complex_id,
      unit_id = EXCLUDED.unit_id,
      title = EXCLUDED.title,
      role_type = EXCLUDED.role_type,
      work_type = EXCLUDED.work_type,
      worker_count = EXCLUDED.worker_count,
      official_workers = COALESCE(EXCLUDED.official_workers, exposure_jobs.official_workers),
      contractor_workers = COALESCE(EXCLUDED.contractor_workers, exposure_jobs.contractor_workers),
      subcontractor_workers = COALESCE(EXCLUDED.subcontractor_workers, exposure_jobs.subcontractor_workers),
      daily_work_hours = COALESCE(EXCLUDED.daily_work_hours, exposure_jobs.daily_work_hours),
      seg_group = EXCLUDED.seg_group,
      exposure_duration_hours = EXCLUDED.exposure_duration_hours,
      existing_controls = EXCLUDED.existing_controls,
      exposure_notes = EXCLUDED.exposure_notes,
      updated_at = EXCLUDED.updated_at;
    `,
    [
      job.id,
      job.complexId,
      job.unitId,
      job.title,
      job.roleType || 'سایر',
      job.workType || '',
      Math.max(1, Number(job.workerCount) || 1),
      job.officialWorkerCount ?? null,
      job.contractorWorkerCount ?? null,
      job.subcontractorWorkerCount ?? null,
      job.dailyWorkHours ?? null,
      job.segGroup || '',
      job.exposureDurationHours || '',
      job.existingControls || '',
      job.exposureNotes || '',
      job.createdAt || new Date().toISOString(),
      job.updatedAt || new Date().toISOString(),
    ]
  );
}

function normalizeExposureAgentKey(name: string): string {
  return normalizeDigitsToAscii(name)
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

type ExistingExposureRow = SqlRow & {
  id: string;
  job_id: string;
  activity_id: string;
  category: string;
  agent_name: string;
  normalized_agent_name: string;
  unit_of_measure: string | null;
  unit_source: string | null;
  exposure_amount: string | null;
  oel_limit: string | null;
};

export async function syncJobActivitiesWithRunner(
  run: SqlRunner,
  job: ExposureJobItem,
  options: { skipActivityPrune?: boolean } = {}
): Promise<void> {
  const activities = Array.isArray(job.activities) ? job.activities : [];
  const activeActivityIds = activities.map((a) => a.id);

  if (activeActivityIds.length === 0) {
    if (!options.skipActivityPrune) {
      await run(`DELETE FROM exposure_job_activities WHERE job_id = $1;`, [job.id]);
    }
    return;
  }

  if (!options.skipActivityPrune) {
    await run(
      `DELETE FROM exposure_job_activities WHERE job_id = $1 AND NOT (id = ANY($2::text[]));`,
      [job.id, activeActivityIds] as unknown as SqlParam[]
    );
  }

  for (const act of activities) {
    await run(
      `
      INSERT INTO exposure_job_activities (
        id, job_id, title, task_type, frequency, duration_minutes,
        description, source_tag, source_unit_name, import_flags, metadata, created_at, updated_at
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10::jsonb, $11::jsonb, $12, $13)
      ON CONFLICT (id) DO UPDATE SET
        job_id = EXCLUDED.job_id,
        title = EXCLUDED.title,
        task_type = EXCLUDED.task_type,
        frequency = EXCLUDED.frequency,
        duration_minutes = EXCLUDED.duration_minutes,
        description = EXCLUDED.description,
        source_tag = EXCLUDED.source_tag,
        source_unit_name = COALESCE(EXCLUDED.source_unit_name, exposure_job_activities.source_unit_name),
        import_flags = EXCLUDED.import_flags,
        metadata = EXCLUDED.metadata,
        updated_at = EXCLUDED.updated_at;
      `,
      [
        act.id,
        job.id,
        act.title,
        act.taskType || 'روتین',
        act.frequency || 'روزانه',
        Math.max(1, Number(act.durationMinutes) || 60),
        act.description || '',
        act.sourceTag || '',
        act.sourceUnitName ?? null,
        JSON.stringify(Array.isArray(act.importFlags) ? act.importFlags : []),
        JSON.stringify(act.metadata || {}),
        act.createdAt || new Date().toISOString(),
        act.updatedAt || new Date().toISOString(),
      ]
    );

    const exps = Array.isArray(act.exposures) ? act.exposures : [];
    const activeExpIds: string[] = exps.map((e) => e.id);

    const existingById = new Map<string, ExistingExposureRow>();
    const existingByComposite = new Map<string, ExistingExposureRow>();

    if (activeExpIds.length > 0) {
      const existingRows = await run<ExistingExposureRow>(
        `
        SELECT id, job_id, activity_id, category::text AS category, agent_name,
               normalized_agent_name, unit_of_measure, unit_source,
               exposure_amount, oel_limit
        FROM exposure_activity_exposures
        WHERE id = ANY($1::text[]) OR (job_id = $2 AND activity_id = $3);
        `,
        [activeExpIds, job.id, act.id] as unknown as SqlParam[]
      );

      for (const row of existingRows) {
        existingById.set(row.id, row);
        if (row.job_id === job.id && row.activity_id === act.id) {
          existingByComposite.set(
            `${row.category}::${row.normalized_agent_name}`,
            row
          );
        }
      }
    }

    for (const exp of exps) {
      const normalizedAgentName = normalizeExposureAgentKey(exp.agentName || '') || exp.id;
      const existing = existingById.get(exp.id);
      const isExistingCurated = Boolean(existing?.unit_source);

      let effectiveCategory = isExistingCurated ? existing!.category : exp.category;
      let effectiveAgentName = isExistingCurated ? existing!.agent_name : exp.agentName;
      let effectiveNormalizedAgentName = isExistingCurated
        ? existing!.normalized_agent_name
        : normalizedAgentName;
      let effectiveUnit = isExistingCurated
        ? existing!.unit_of_measure ?? exp.unit ?? null
        : exp.unit || null;
      let effectiveUnitSource = existing?.unit_source ?? null;
      let effectiveExposureAmount = isExistingCurated
        ? existing!.exposure_amount ?? exp.exposureAmount ?? null
        : exp.exposureAmount || null;
      let effectiveOelLimit = isExistingCurated
        ? existing!.oel_limit ?? exp.oelLimit ?? null
        : exp.oelLimit || null;

      let compositeKey = `${effectiveCategory}::${effectiveNormalizedAgentName}`;
      const conflict = existingByComposite.get(compositeKey);
      if (conflict && conflict.id !== exp.id) {
        // Inherit curated OEL Phase 4 fields before removing a colliding duplicate row
        if (!effectiveUnitSource && conflict.unit_source) {
          effectiveUnitSource = conflict.unit_source;
          effectiveCategory = conflict.category;
          effectiveAgentName = conflict.agent_name;
          effectiveNormalizedAgentName = conflict.normalized_agent_name;
          effectiveUnit = conflict.unit_of_measure ?? effectiveUnit;
          effectiveExposureAmount = conflict.exposure_amount ?? effectiveExposureAmount;
          effectiveOelLimit = conflict.oel_limit ?? effectiveOelLimit;
          compositeKey = `${effectiveCategory}::${effectiveNormalizedAgentName}`;
        }
        await run(`DELETE FROM exposure_activity_exposures WHERE id = $1;`, [conflict.id]);
        existingByComposite.delete(`${conflict.category}::${conflict.normalized_agent_name}`);
        existingById.delete(conflict.id);
      }

      if (existing && existing.job_id === job.id && existing.activity_id === act.id) {
        const prevKey = `${existing.category}::${existing.normalized_agent_name}`;
        if (prevKey !== compositeKey && existingByComposite.get(prevKey)?.id === existing.id) {
          existingByComposite.delete(prevKey);
        }
      }

      await run(
        `
        INSERT INTO exposure_activity_exposures (
          id, job_id, activity_id, category, catalog_key,
          agent_name, normalized_agent_name, unit_of_measure, unit_source,
          source_or_details, consequence,
          exposure_duration_text, exposure_duration_hours,
          exposure_amount, oel_limit, evaluation_text,
          existing_controls, required_controls,
          needs_review, is_custom_agent, metadata, created_at, updated_at
        )
        VALUES (
          $1, $2, $3, $4::hazard_category, $5,
          $6, $7, $8, $9,
          $10, $11,
          $12, $13,
          $14, $15, $16,
          $17, $18,
          $19, $20, $21::jsonb, $22, $23
        )
        ON CONFLICT (id) DO UPDATE SET
          job_id = EXCLUDED.job_id,
          activity_id = EXCLUDED.activity_id,
          category = CASE WHEN exposure_activity_exposures.unit_source IS NOT NULL THEN exposure_activity_exposures.category ELSE EXCLUDED.category END,
          catalog_key = EXCLUDED.catalog_key,
          agent_name = CASE WHEN exposure_activity_exposures.unit_source IS NOT NULL THEN exposure_activity_exposures.agent_name ELSE EXCLUDED.agent_name END,
          normalized_agent_name = CASE WHEN exposure_activity_exposures.unit_source IS NOT NULL THEN exposure_activity_exposures.normalized_agent_name ELSE EXCLUDED.normalized_agent_name END,
          unit_of_measure = CASE WHEN exposure_activity_exposures.unit_source IS NOT NULL THEN COALESCE(exposure_activity_exposures.unit_of_measure, EXCLUDED.unit_of_measure) ELSE EXCLUDED.unit_of_measure END,
          unit_source = COALESCE(exposure_activity_exposures.unit_source, EXCLUDED.unit_source),
          source_or_details = EXCLUDED.source_or_details,
          consequence = EXCLUDED.consequence,
          exposure_duration_text = EXCLUDED.exposure_duration_text,
          exposure_duration_hours = EXCLUDED.exposure_duration_hours,
          exposure_amount = CASE WHEN exposure_activity_exposures.unit_source IS NOT NULL THEN COALESCE(exposure_activity_exposures.exposure_amount, EXCLUDED.exposure_amount) ELSE EXCLUDED.exposure_amount END,
          oel_limit = CASE WHEN exposure_activity_exposures.unit_source IS NOT NULL THEN COALESCE(exposure_activity_exposures.oel_limit, EXCLUDED.oel_limit) ELSE EXCLUDED.oel_limit END,
          evaluation_text = EXCLUDED.evaluation_text,
          existing_controls = EXCLUDED.existing_controls,
          required_controls = EXCLUDED.required_controls,
          needs_review = EXCLUDED.needs_review,
          is_custom_agent = EXCLUDED.is_custom_agent,
          metadata = EXCLUDED.metadata,
          updated_at = EXCLUDED.updated_at;
        `,
        [
          exp.id,
          job.id,
          act.id,
          effectiveCategory,
          exp.catalogKey || null,
          effectiveAgentName,
          effectiveNormalizedAgentName,
          effectiveUnit,
          effectiveUnitSource,
          exp.sourceOrDetails || null,
          exp.consequence || null,
          exp.exposureDurationText || null,
          exp.exposureDurationHours ?? null,
          effectiveExposureAmount,
          effectiveOelLimit,
          exp.evaluation || null,
          exp.existingControls || null,
          exp.requiredControls || null,
          Boolean(exp.needsReview),
          Boolean(exp.isCustomAgent),
          JSON.stringify(exp.metadata || {}),
          act.createdAt || new Date().toISOString(),
          act.updatedAt || new Date().toISOString(),
        ]
      );

      const updatedRow: ExistingExposureRow = {
        id: exp.id,
        job_id: job.id,
        activity_id: act.id,
        category: effectiveCategory,
        agent_name: effectiveAgentName,
        normalized_agent_name: effectiveNormalizedAgentName,
        unit_of_measure: effectiveUnit,
        unit_source: effectiveUnitSource,
        exposure_amount: effectiveExposureAmount,
        oel_limit: effectiveOelLimit,
      };
      existingById.set(exp.id, updatedRow);
      existingByComposite.set(compositeKey, updatedRow);
    }

    if (activeExpIds.length === 0) {
      await run(
        `DELETE FROM exposure_activity_exposures WHERE job_id = $1 AND activity_id = $2;`,
        [job.id, act.id]
      );
    } else {
      await run(
        `
        DELETE FROM exposure_activity_exposures
        WHERE job_id = $1 AND activity_id = $2
          AND NOT (id = ANY($3::text[]));
        `,
        [job.id, act.id, activeExpIds] as unknown as SqlParam[]
      );
    }
  }
}

export async function syncSingleJobWithActivitiesToPostgres(
  job: ExposureJobItem,
  options: {
    complexName?: string;
    unitName?: string;
    unitCreated?: boolean;
    historyContext?: JobChangeActorContext;
  } = {}
): Promise<void> {
  await ensureRelationalCohraSchema();
  await withDbTransaction(async (run) => {
    const beforeSnapshot = options.historyContext
      ? await loadJobFullSnapshotWithRunner(run, job.id)
      : null;

    if (options.unitCreated) {
      await run(
        `
        INSERT INTO exposure_units (id, complex_id, name)
        VALUES ($1, $2, $3)
        ON CONFLICT (id) DO NOTHING;
        `,
        [job.unitId, job.complexId, options.unitName || job.unitId]
      );
    }
    await ensureSingleJobInPostgres(run, job, options.complexName, options.unitName);
    await syncJobActivitiesWithRunner(run, job);

    if (options.historyContext && beforeSnapshot) {
      const afterSnapshot = await loadJobFullSnapshotWithRunner(run, job.id);
      await recordJobSnapshotDiff(run, job.id, beforeSnapshot, afterSnapshot, options.historyContext);
    }
  });
}

export interface SaveAssessmentVersionResult {
  jobId: string;
  assessmentId: number | null;
  version: number | null;
  factorCount: number;
  skipped: boolean;
}

/**
 * Persists a COHRA job worksheet into normalized `risk_assessments` + `risk_factor_results`.
 * - When `idempotent = false` (default on server save): ALWAYS appends `version = MAX(version) + 1`,
 *   never overwriting previous versions.
 * - When `idempotent = true` (migration mode): checks `source_hash` and skips inserting if the
 *   latest/existing version for this `job_id` already matches.
 */
export async function syncJobCohraWorksheetToRelational(
  job: ExposureJobItem,
  options: {
    idempotent?: boolean;
    complexName?: string;
    unitName?: string;
    historyContext?: JobChangeActorContext;
  } = {}
): Promise<SaveAssessmentVersionResult> {
  if (!job.cohraWorksheet) {
    return {
      jobId: job.id,
      assessmentId: null,
      version: null,
      factorCount: 0,
      skipped: true,
    };
  }

  await ensureRelationalCohraSchema();
  const worksheet = job.cohraWorksheet;
  const factors = extractNormalizedFactorsForJob(job, worksheet);
  const sourceHash = computeAssessmentSourceHash(job, worksheet, factors);
  const parsedDates = parseFlexibleDateToGregorianAndJalali(worksheet.assessmentDate);
  const fallbackToday = gregorianToJalaliInfo(new Date());
  const assessmentDate = parsedDates.gregorianDate ?? fallbackToday.gregorianDate;
  const assessmentDateJalali = parsedDates.jalaliDate ?? fallbackToday.jalaliDate;
  const status = inferAssessmentStatus(worksheet);

  return withDbTransaction<SaveAssessmentVersionResult>(async (run) => {
    await ensureSingleJobInPostgres(run, job, options.complexName, options.unitName);

    if (options.idempotent) {
      const existing = await run<{ id: number; version: number; source_hash: string | null }>(
        `
        SELECT id, version, source_hash
        FROM risk_assessments
        WHERE job_id = $1
        ORDER BY version DESC, id DESC
        LIMIT 1;
        `,
        [job.id]
      );
      if (existing.length > 0 && existing[0].source_hash === sourceHash) {
        const countRes = await run<{ cnt: string | number }>(
          `SELECT COUNT(*) AS cnt FROM risk_factor_results WHERE assessment_id = $1;`,
          [existing[0].id]
        );
        return {
          jobId: job.id,
          assessmentId: existing[0].id,
          version: existing[0].version,
          factorCount: Number(countRes[0]?.cnt ?? 0),
          skipped: true,
        };
      }
    }

    const maxVerRows = await run<{ next_ver: string | number }>(
      `SELECT COALESCE(MAX(version), 0) + 1 AS next_ver FROM risk_assessments WHERE job_id = $1;`,
      [job.id]
    );
    const nextVersion = Number(maxVerRows[0]?.next_ver ?? 1);

    const cleanTrainingCourses = (worksheet.trainingCourses || [])
      .map((c) => c.trim())
      .filter(Boolean);
    const isDemo = Boolean(worksheet.isDemo);

    const inserted = await run<{ id: number }>(
      `
      INSERT INTO risk_assessments (
        job_id, version, assessment_date, assessment_date_jalali, shift_hours,
        seg_code, worker_count, status, prepared_by, reviewed_by, approved_by,
        training_courses, source_hash, is_demo
      )
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8::assessment_status, $9, $10, $11, $12::jsonb, $13, $14)
      RETURNING id;
      `,
      [
        job.id,
        nextVersion,
        assessmentDate,
        assessmentDateJalali,
        worksheet.shiftHours || job.exposureDurationHours || null,
        worksheet.segCode || job.segGroup || null,
        Math.max(1, Number(worksheet.workerCountOverride ?? job.workerCount) || 1),
        status,
        worksheet.preparedByName || null,
        worksheet.reviewedByName || null,
        worksheet.approvedByName || null,
        JSON.stringify(cleanTrainingCourses),
        sourceHash,
        isDemo,
      ]
    );

    const assessmentId = inserted[0].id;

    for (const f of factors) {
      await run(
        `
        INSERT INTO risk_factor_results (
          assessment_id, category, factor_key, factor_name,
          measured_value, measured_text, oel, al, unit_of_measure,
          initial_er, initial_hr, initial_score, initial_level_rank,
          level_source, level_basis, initial_er_default, initial_hr_default, initial_score_default,
          residual_er, residual_hr, residual_score, residual_level_rank,
          hazard_code, hazard_group, consequence, recommended_controls, is_demo
        )
        VALUES (
          $1, $2::hazard_category, $3, $4,
          $5, $6, $7, $8, $9,
          $10, $11, $12, $13,
          $14, $15, $16, $17, $18,
          $19, $20, $21, $22,
          $23, $24, $25, $26, $27
        );
        `,
        [
          assessmentId,
          f.category,
          f.factorKey,
          f.factorName,
          f.measuredValue,
          f.measuredText,
          f.oel,
          f.al,
          f.unitOfMeasure,
          f.initialEr,
          f.initialHr,
          f.initialScore,
          f.initialLevelRank,
          f.levelSource,
          f.levelBasis,
          f.initialErDefault,
          f.initialHrDefault,
          f.initialScoreDefault,
          f.residualEr,
          f.residualHr,
          f.residualScore,
          f.residualLevelRank,
          f.hazardCode,
          f.hazardGroup,
          f.consequence,
          f.recommendedControls,
          isDemo,
        ]
      );
    }

    if (options.historyContext) {
      const prevAssessmentRows = await run<{ id: number }>(
        `
        SELECT id FROM risk_assessments
        WHERE job_id = $1 AND id <> $2
        ORDER BY version DESC, id DESC
        LIMIT 1;
        `,
        [job.id, assessmentId]
      );
      const prevRankByKey = new Map<string, number | null>();
      if (prevAssessmentRows.length > 0) {
        const prevFactors = await run<{ factor_key: string; initial_level_rank: number | null }>(
          `SELECT factor_key, initial_level_rank FROM risk_factor_results WHERE assessment_id = $1;`,
          [prevAssessmentRows[0].id]
        );
        for (const pf of prevFactors) {
          prevRankByKey.set(
            pf.factor_key,
            pf.initial_level_rank === null ? null : Number(pf.initial_level_rank)
          );
        }
      }

      const riskEntries: JobChangeEntryInput[] = [];
      for (const f of factors) {
        const prevRank = prevRankByKey.has(f.factorKey) ? prevRankByKey.get(f.factorKey)! : null;
        const nextRank =
          f.initialLevelRank === null || f.initialLevelRank === undefined
            ? null
            : Number(f.initialLevelRank);
        if (!prevRankByKey.has(f.factorKey) || prevRank !== nextRank) {
          const prevLabel = prevRankByKey.has(f.factorKey) ? formatRiskRankFa(prevRank) : 'ثبت‌نشده';
          const nextLabel = formatRiskRankFa(nextRank);
          riskEntries.push({
            eventType: 'risk_recalculated',
            entityType: 'risk_result',
            entityId: `${assessmentId}:${f.factorKey}`,
            fieldName: 'initial_level_rank',
            oldValue: prevLabel,
            newValue: nextLabel,
            summaryFa: `نتیجهٔ ریسک «${f.factorName}» از «${prevLabel}» به «${nextLabel}» بازمحاسبه شد.`,
            reason: options.historyContext.reason || 'ثبت/بروزرسانی کاربرگ COHRA',
            requireDiff: false,
          });
        }
      }
      if (riskEntries.length > 0) {
        await recordJobChange(run, {
          jobId: job.id,
          entries: riskEntries,
          ...options.historyContext,
        });
      }
    }

    return {
      jobId: job.id,
      assessmentId,
      version: nextVersion,
      factorCount: factors.length,
      skipped: false,
    };
  });
}

export interface CorrectiveActionSyncInput {
  id: string;
  companyId?: string;
  chapterNumber: number;
  chapterTitle: string;
  hazardCategory: string;
  hazardSource: string;
  controlLevel: string;
  title: string;
  description: string;
  responsibleParty: string;
  targetTimeline: string;
  estimatedCost: string;
  riskReductionPercent: number;
  alarpImpact: string;
  status: string;
  referenceStandard: string;
  initialRiskScore?: string | null;
  residualRiskScore?: string | null;
  disproportionFactor?: string | null;
  aiRationale?: string | null;
  sourceAssessmentId?: string | null;
  jobId?: string | null;
  factorResultId?: number | null;
  dueDate?: string | null;
  completedAt?: string | null;
  createdAt?: string | null;
  isDemo?: boolean;
}

export async function syncCorrectiveActionsToPostgres(
  actions: ReadonlyArray<CorrectiveActionSyncInput | CorrectiveActionItem>
): Promise<number> {
  await ensureRelationalCohraSchema();
  let syncedCount = 0;

  const candidateJobIds = Array.from(
    new Set(
      actions
        .map((a) => ('jobId' in a && typeof a.jobId === 'string' ? a.jobId.trim() : ''))
        .filter(Boolean)
    )
  );
  const validJobIds = new Set<string>();
  if (candidateJobIds.length > 0) {
    const placeholders = candidateJobIds.map((_, i) => `$${i + 1}`).join(', ');
    const rows = await executeSql<{ id: string }>(
      `SELECT id FROM exposure_jobs WHERE id IN (${placeholders});`,
      candidateJobIds
    );
    for (const row of rows) {
      if (row.id) validJobIds.add(String(row.id));
    }
  }

  const candidateFactorIds = Array.from(
    new Set(
      actions
        .map((a) =>
          'factorResultId' in a && a.factorResultId !== undefined && a.factorResultId !== null
            ? Number(a.factorResultId)
            : NaN
        )
        .filter((n) => Number.isInteger(n) && n > 0)
    )
  );
  const validFactorResultIds = new Set<number>();
  if (candidateFactorIds.length > 0) {
    const placeholders = candidateFactorIds.map((_, i) => `$${i + 1}`).join(', ');
    const rows = await executeSql<{ id: number | string }>(
      `SELECT id FROM risk_factor_results WHERE id IN (${placeholders});`,
      candidateFactorIds
    );
    for (const row of rows) {
      const num = Number(row.id);
      if (Number.isInteger(num) && num > 0) validFactorResultIds.add(num);
    }
  }

  for (const a of actions) {
    const parsedDue = parseFlexibleDateToGregorianAndJalali(
      ('dueDate' in a && a.dueDate) ? a.dueDate : a.targetTimeline
    );
    const dueDateIso = parsedDue.gregorianDate;
    const statusCode = normalizeActionStatusCode(
      'statusCode' in a ? a.statusCode : undefined,
      a.status
    );
    const normalizedStatus = mapStatusCodeToLegacyPgStatus(statusCode);
    const controlLevelCode = normalizeControlLevelCode(
      'controlLevelCode' in a ? a.controlLevelCode : undefined,
      a.controlLevel
    );
    const roleResolution = resolveResponsibleRole(
      ('responsibleRole' in a && a.responsibleRole) ? a.responsibleRole : a.responsibleParty
    );
    const responsibleRole = roleResolution.valid ? roleResolution.code : 'hse_expert';
    const scopeType =
      'scopeType' in a && (a.scopeType === 'job' || a.scopeType === 'unit' || a.scopeType === 'complex')
        ? a.scopeType
        : 'job';
    const scopeId =
      'scopeId' in a && a.scopeId
        ? a.scopeId
        : 'jobId' in a && a.jobId
          ? a.jobId
          : null;
    const dueDateAuto =
      'dueDateAuto' in a && a.dueDateAuto
        ? parseFlexibleDateToGregorianAndJalali(a.dueDateAuto).gregorianDate
        : dueDateIso;
    const approvedByRole = 'approvedByRole' in a ? a.approvedByRole || null : null;
    const approvedAt = 'approvedAt' in a ? a.approvedAt || null : null;
    const completedAtValue =
      'completedAt' in a && a.completedAt
        ? a.completedAt
        : normalizedStatus === 'done'
          ? ('createdAt' in a && a.createdAt ? a.createdAt : new Date().toISOString())
          : null;
    const isDemo = 'isDemo' in a && Boolean(a.isDemo);

    const rawJobId = 'jobId' in a && typeof a.jobId === 'string' ? a.jobId.trim() : '';
    const resolvedJobId = rawJobId && validJobIds.has(rawJobId) ? rawJobId : null;

    const rawFactorId =
      'factorResultId' in a && a.factorResultId !== undefined && a.factorResultId !== null
        ? Number(a.factorResultId)
        : NaN;
    const resolvedFactorResultId =
      Number.isInteger(rawFactorId) && validFactorResultIds.has(rawFactorId)
        ? rawFactorId
        : null;

    await executeSql(
      `
      INSERT INTO corrective_actions (
        id, company_id, chapter_number, chapter_title, hazard_category, hazard_source,
        control_level, control_level_code, scope_type, scope_id,
        title, description, responsible_party, responsible_role, target_timeline,
        estimated_cost, risk_reduction_percent, alarp_impact, status, status_code, status_label,
        reference_standard, initial_risk_score, residual_risk_score, disproportion_factor,
        ai_rationale, source_assessment_id, job_id, factor_result_id,
        due_date, due_date_auto, approved_by_role, approved_at, completed_at,
        created_at, is_demo
      )
      VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10,
        $11, $12, $13, $14, $15,
        $16, $17, $18, $19, $20, $21,
        $22, $23, $24, $25,
        $26, $27, $28, $29,
        $30, $31, $32, $33, $34,
        $35, $36
      )
      ON CONFLICT (id) DO UPDATE SET
        chapter_number = EXCLUDED.chapter_number,
        chapter_title = EXCLUDED.chapter_title,
        hazard_category = EXCLUDED.hazard_category,
        hazard_source = EXCLUDED.hazard_source,
        control_level = EXCLUDED.control_level,
        control_level_code = EXCLUDED.control_level_code,
        scope_type = EXCLUDED.scope_type,
        scope_id = EXCLUDED.scope_id,
        title = EXCLUDED.title,
        description = EXCLUDED.description,
        responsible_party = EXCLUDED.responsible_party,
        responsible_role = EXCLUDED.responsible_role,
        target_timeline = EXCLUDED.target_timeline,
        estimated_cost = EXCLUDED.estimated_cost,
        risk_reduction_percent = EXCLUDED.risk_reduction_percent,
        alarp_impact = EXCLUDED.alarp_impact,
        status = EXCLUDED.status,
        status_code = EXCLUDED.status_code,
        status_label = EXCLUDED.status_label,
        reference_standard = EXCLUDED.reference_standard,
        initial_risk_score = EXCLUDED.initial_risk_score,
        residual_risk_score = EXCLUDED.residual_risk_score,
        disproportion_factor = EXCLUDED.disproportion_factor,
        ai_rationale = EXCLUDED.ai_rationale,
        source_assessment_id = EXCLUDED.source_assessment_id,
        job_id = COALESCE(EXCLUDED.job_id, corrective_actions.job_id),
        factor_result_id = COALESCE(EXCLUDED.factor_result_id, corrective_actions.factor_result_id),
        due_date = EXCLUDED.due_date,
        due_date_auto = COALESCE(EXCLUDED.due_date_auto, corrective_actions.due_date_auto),
        approved_by_role = COALESCE(EXCLUDED.approved_by_role, corrective_actions.approved_by_role),
        approved_at = COALESCE(EXCLUDED.approved_at, corrective_actions.approved_at),
        completed_at = COALESCE(EXCLUDED.completed_at, corrective_actions.completed_at),
        is_demo = EXCLUDED.is_demo,
        updated_at = CASE
          WHEN corrective_actions.status IS DISTINCT FROM EXCLUDED.status
            OR corrective_actions.status_code IS DISTINCT FROM EXCLUDED.status_code
            OR corrective_actions.title IS DISTINCT FROM EXCLUDED.title
            OR corrective_actions.description IS DISTINCT FROM EXCLUDED.description
            OR corrective_actions.responsible_role IS DISTINCT FROM EXCLUDED.responsible_role
            OR corrective_actions.due_date IS DISTINCT FROM EXCLUDED.due_date
          THEN CURRENT_TIMESTAMP
          ELSE COALESCE(corrective_actions.updated_at, corrective_actions.created_at, CURRENT_TIMESTAMP)
        END;
      `,
      [
        a.id,
        'companyId' in a && a.companyId ? a.companyId : 'ORG-BIPC',
        a.chapterNumber !== undefined && Number.isFinite(Number(a.chapterNumber)) ? Number(a.chapterNumber) : 1,
        a.chapterTitle || 'فصل ۱',
        a.hazardCategory || 'chemical',
        a.hazardSource || '',
        a.controlLevel || '',
        controlLevelCode,
        scopeType,
        scopeId,
        a.title || '',
        a.description || '',
        a.responsibleParty || '',
        responsibleRole,
        a.targetTimeline || '',
        a.estimatedCost || '',
        Number(a.riskReductionPercent) || 0,
        a.alarpImpact || '',
        normalizedStatus,
        statusCode,
        a.status || normalizedStatus,
        a.referenceStandard || '',
        a.initialRiskScore || null,
        a.residualRiskScore || null,
        a.disproportionFactor || null,
        a.aiRationale || null,
        a.sourceAssessmentId || null,
        resolvedJobId,
        resolvedFactorResultId,
        dueDateIso,
        dueDateAuto,
        approvedByRole,
        approvedAt,
        completedAtValue,
        'createdAt' in a && a.createdAt ? a.createdAt : new Date().toISOString(),
        isDemo,
      ]
    );
    syncedCount += 1;
  }

  return syncedCount;
}

export interface MigrationReport {
  totalJobs: number;
  worksheetsFound: number;
  migratedNewVersions: number;
  skippedAlreadyMigrated: number;
  migratedFactorRows: number;
  syncedCorrectiveActions: number;
  dbDistinctJobsWithAssessments: number;
  dbTotalAssessments: number;
  dbTotalFactorResults: number;
  countsMatch: boolean;
}

export interface BatchCohraSyncSummary {
  worksheetsFound: number;
  migratedNewVersions: number;
  skippedAlreadyMigrated: number;
  migratedFactorRows: number;
}

/**
 * Fast idempotent batch sync of all jobs that have a `cohraWorksheet` into
 * `risk_assessments` and `risk_factor_results`. Pre-loads latest `source_hash`
 * per job in a single SQL query so already-synced jobs are skipped in memory.
 */
export async function syncExposureJobCohraWorksheetsBatchToPostgres(input: {
  complexes: ExposureComplexItem[];
  units: ExposureUnitItem[];
  jobs: ExposureJobItem[];
  skipExistingJobs?: boolean;
}): Promise<BatchCohraSyncSummary> {
  await ensureRelationalCohraSchema();

  const complexNameMap = new Map(input.complexes.map((c) => [c.id, c.name]));
  const unitNameMap = new Map(input.units.map((u) => [u.id, u.name]));
  const jobsWithWorksheet = input.jobs.filter((j) => Boolean(j.cohraWorksheet));

  const latestRows = await executeSql<{
    job_id: string;
    source_hash: string | null;
  }>(`
    SELECT DISTINCT ON (job_id) job_id, source_hash
    FROM risk_assessments
    ORDER BY job_id, version DESC, id DESC;
  `);
  const latestHashByJob = new Map(latestRows.map((r) => [r.job_id, r.source_hash]));

  let migratedNewVersions = 0;
  let skippedAlreadyMigrated = 0;
  let migratedFactorRows = 0;

  for (const job of jobsWithWorksheet) {
    if (
      input.skipExistingJobs &&
      (latestHashByJob.has(job.id) || job.isActive === false || Boolean(job.mergedIntoJobId))
    ) {
      skippedAlreadyMigrated += 1;
      continue;
    }
    const worksheet = job.cohraWorksheet!;
    const factors = extractNormalizedFactorsForJob(job, worksheet);
    const sourceHash = computeAssessmentSourceHash(job, worksheet, factors);
    if (latestHashByJob.has(job.id) && latestHashByJob.get(job.id) === sourceHash) {
      skippedAlreadyMigrated += 1;
      continue;
    }

    const res = await syncJobCohraWorksheetToRelational(job, {
      idempotent: true,
      complexName: complexNameMap.get(job.complexId),
      unitName: unitNameMap.get(job.unitId),
    });
    if (res.skipped) {
      skippedAlreadyMigrated += 1;
    } else {
      migratedNewVersions += 1;
      migratedFactorRows += res.factorCount;
    }
  }

  return {
    worksheetsFound: jobsWithWorksheet.length,
    migratedNewVersions,
    skippedAlreadyMigrated,
    migratedFactorRows,
  };
}

/**
 * Idempotent batch migration of all existing exposure jobs, COHRA worksheets,
 * and corrective actions into normalized PostgreSQL/PGlite tables.
 */
export async function runIdempotentCohraMigration(input: {
  complexes: ExposureComplexItem[];
  units: ExposureUnitItem[];
  jobs: ExposureJobItem[];
  correctiveActions: CorrectiveActionSyncInput[];
}): Promise<MigrationReport> {
  await ensureRelationalCohraSchema();
  await upsertExposureHierarchyToPostgres({
    complexes: input.complexes,
    units: input.units,
    jobs: input.jobs,
  });

  const batchSummary = await syncExposureJobCohraWorksheetsBatchToPostgres({
    complexes: input.complexes,
    units: input.units,
    jobs: input.jobs,
  });

  const syncedCorrectiveActions = await syncCorrectiveActionsToPostgres(input.correctiveActions);

  const statsRows = await executeSql<{
    distinct_jobs: string | number;
    total_assessments: string | number;
    total_factors: string | number;
  }>(`
    SELECT
      (SELECT COUNT(DISTINCT job_id) FROM risk_assessments) AS distinct_jobs,
      (SELECT COUNT(*) FROM risk_assessments) AS total_assessments,
      (SELECT COUNT(*) FROM risk_factor_results) AS total_factors;
  `);

  const dbDistinctJobsWithAssessments = Number(statsRows[0]?.distinct_jobs ?? 0);
  const dbTotalAssessments = Number(statsRows[0]?.total_assessments ?? 0);
  const dbTotalFactorResults = Number(statsRows[0]?.total_factors ?? 0);

  return {
    totalJobs: input.jobs.length,
    worksheetsFound: batchSummary.worksheetsFound,
    migratedNewVersions: batchSummary.migratedNewVersions,
    skippedAlreadyMigrated: batchSummary.skippedAlreadyMigrated,
    migratedFactorRows: batchSummary.migratedFactorRows,
    syncedCorrectiveActions,
    dbDistinctJobsWithAssessments,
    dbTotalAssessments,
    dbTotalFactorResults,
    countsMatch: dbDistinctJobsWithAssessments >= batchSummary.worksheetsFound,
  };
}

export async function deleteExposureJobFromPostgres(
  jobId: string,
  historyContext?: JobChangeActorContext
): Promise<void> {
  await ensureRelationalCohraSchema();
  await withDbTransaction(async (run) => {
    const [existing] = await run<{ id: string; title: string; unit_id: string }>(
      `SELECT id, title, unit_id FROM exposure_jobs WHERE id = $1 LIMIT 1;`,
      [jobId]
    );
    await run(`DELETE FROM exposure_jobs WHERE id = $1;`, [jobId]);
    if (existing) {
      await recordJobChange(run, {
        jobId: existing.id,
        entries: [
          {
            eventType: 'job_deleted',
            entityType: 'job',
            entityId: existing.id,
            fieldName: 'title',
            oldValue: existing.title,
            newValue: null,
            summaryFa: `شغل «${existing.title}» حذف شد.`,
            requireDiff: false,
          },
        ],
        source: historyContext?.source || 'manual',
        actorUserId: historyContext?.actorUserId ?? null,
        actorUsername: historyContext?.actorUsername ?? null,
        actorRole: historyContext?.actorRole || 'system',
        reason: historyContext?.reason || 'حذف دستی شغل',
        batchId: historyContext?.batchId ?? null,
      });
    }
  });
}

