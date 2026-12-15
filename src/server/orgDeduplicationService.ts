import {
  checkpointDatabase,
  executeSql,
  type SqlRunner,
  withDbTransaction,
} from '../db/index.ts';
import { localDb } from '../db/localDb.ts';
import { waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { normalizeUnitKey } from '../services/jobDeduplicationMatcher.ts';
import { invalidateHomeSummaryCache } from './homeSummaryService.ts';
import type { ExposureComplexItem, ExposureJobItem, ExposureUnitItem } from '../types.ts';

export const ORG_DEDUP_STAGE0_BATCH_ID = 'org-dedup-stage0-complexes';
export const ORG_DEDUP_STAGE1_BATCH_ID = 'org-dedup-stage1-units';

export const STAGE0_SOURCE_COMPLEX_IDS = {
  hqDuplicate: 'CMP-MXBKB2ZU-ZT-8256',
  warehousesSupport: 'CMP-MXBKB31P-1P0-5851',
} as const;

export const STAGE0_TARGET_COMPLEX_IDS = {
  hq: 'CMP-HQ',
  serviceSupport: 'CMP-SRV',
  repairSupport: 'CMP-SPT',
} as const;

export const STAGE0_HQ_WAREHOUSE_UNIT_ID = 'UNT-HQ-013';
export const STAGE0_SRV_BLAST_UNIT_ID = 'UNT-SRV-BLAST-STAGE0';
export const STAGE0_SRV_BLAST_UNIT_NAME = 'رنگ و سند بلاست';
export const STAGE0_SPT_BLAST_UNIT_ID = 'UNT-SPT-017';

export const STAGE1_PAINT_JOB_MERGE_PAIRS: ReadonlyArray<{
  sourceJobId: string;
  sourceTitleExpected: string;
  targetJobId: string;
  targetTitleExpected: string;
}> = [
  {
    sourceJobId: 'EXP-JOB-MXBKB31P-1PF-3791',
    sourceTitleExpected: 'فورمن',
    targetJobId: 'EXP-JOB-0386',
    targetTitleExpected: 'فورمن نقاش',
  },
  {
    sourceJobId: 'EXP-JOB-MXBKB31S-1QA-4272',
    sourceTitleExpected: 'کارشناس ایمنی',
    targetJobId: 'EXP-JOB-0388',
    targetTitleExpected: 'ایمنی',
  },
  {
    sourceJobId: 'EXP-JOB-MXBKB31V-1RJ-1936',
    sourceTitleExpected: 'سنگ زن',
    targetJobId: 'EXP-JOB-0385',
    targetTitleExpected: 'سنگ زن',
  },
];

export type Stage1UnitCategory = 'الف' | 'ب' | 'ج';

export interface Stage1PaintJobMergeItem {
  sourceJobId: string;
  sourceJobTitle: string;
  targetJobId: string;
  targetJobTitle: string;
  activitiesMoved: number;
  exposuresMoved: number;
  assessmentsMoved: number;
  rfrMoved: number;
}

export interface Stage1UnitMergeItem {
  category: 'الف' | 'ب';
  complexId: string;
  complexName: string;
  sourceUnitId: string;
  sourceUnitName: string;
  targetUnitId: string;
  targetUnitName: string;
  method: string;
  jobsTransferred: number;
  rfrTransferred: number;
  activitiesTagged: number;
}

export interface Stage1ExecutionReport {
  batchId: string;
  executedAt: string;
  transactionAtomic: boolean;
  auditRowsWritten: number;
  beforeCounts: Stage0ActiveCountsSnapshot;
  afterCounts: Stage0ActiveCountsSnapshot;
  approvedWarehouseQueueRows: Array<{
    queueId: number;
    sourceUnitId: string;
    sourceUnitName: string;
    resolvedUnitId: string;
    jobsCount: number;
    rfrCount: number;
  }>;
  paintWorkshopMerge: {
    sourceUnitId: string;
    sourceUnitName: string;
    targetUnitId: string;
    targetUnitName: string;
    targetComplexId: string;
    targetComplexName: string;
    mergedJobs: Stage1PaintJobMergeItem[];
  };
  unitMerges: Stage1UnitMergeItem[];
  summaryByCategory: {
    alreadyResolvedCount: number;
    categoryACount: number;
    categoryBCount: number;
    categoryCMultiCandidateQueuedCount: number;
    categoryCCrossComplexQueuedCount: number;
    categoryCCrossComplexAlreadyQueuedCount: number;
  };
  pendingQueueRows: Stage0QueueRowSummary[];
}

export interface Stage0UnitDecisionItem {
  sourceComplexId: string;
  sourceComplexName: string;
  sourceUnitId: string;
  sourceUnitName: string;
  targetComplexId: string;
  targetComplexName: string;
  targetUnitId: string;
  targetUnitName: string;
  disposition:
    | 'merged_to_hq_official'
    | 'moved_unmatched_to_hq_queue'
    | 'moved_to_new_srv_unit'
    | 'merged_by_job_first'
    | 'defaulted_to_hq_warehouse_queue';
  jobsTransferred: number;
  rfrTransferred: number;
  activitiesTagged: number;
  matchedOfficialJobId?: string | null;
  matchedOfficialJobTitle?: string | null;
  queuedForReview: boolean;
  reviewTag?: string | null;
  reason: string;
}

export interface Stage0ActiveCountsSnapshot {
  complexes: number;
  units: number;
  jobs: number;
  riskFactorResults: number;
}

export interface Stage0QueueRowSummary {
  id: number;
  sourceComplexId: string | null;
  sourceComplexName: string | null;
  sourceUnitId: string;
  sourceUnitName: string;
  targetComplexId: string | null;
  targetComplexName: string | null;
  suggestedUnitId: string | null;
  suggestedUnitName: string | null;
  jobsCount: number;
  rfrCount: number;
  reviewTag: string;
  reason: string;
  status: string;
}

export interface Stage0OverlapJobPair {
  srvJobId: string;
  srvJobTitle: string;
  sptJobId: string;
  sptJobTitle: string;
}

export interface Stage0ExecutionReport {
  batchId: string;
  executedAt: string;
  transactionAtomic: boolean;
  auditRowsWritten: number;
  beforeCounts: Stage0ActiveCountsSnapshot;
  afterCounts: Stage0ActiveCountsSnapshot;
  unitDecisions: Stage0UnitDecisionItem[];
  createdUnits: Array<{
    id: string;
    complexId: string;
    complexName: string;
    name: string;
    isOfficial: boolean;
    source: string;
  }>;
  deactivatedComplexes: Array<{
    id: string;
    name: string;
    mergedIntoComplexId: string;
    mergedIntoComplexName: string;
  }>;
  blastOverlapWithRepairSupport: {
    newUnitId: string;
    newUnitName: string;
    newComplexId: string;
    newComplexName: string;
    existingSptUnitId: string;
    existingSptUnitName: string;
    existingSptComplexId: string;
    existingSptComplexName: string;
    newUnitJobs: Array<{ id: string; title: string }>;
    existingSptUnitJobs: Array<{ id: string; title: string }>;
    overlappingJobPairs: Stage0OverlapJobPair[];
  };
  unitMappingReviewQueue: Stage0QueueRowSummary[];
}

export interface OrgDedupRollbackReport {
  batchId: string;
  alreadyRolledBack: boolean;
  restoredAuditEntries: number;
  deletedQueueRows: number;
  deletedAliasRows: number;
  afterCounts: Stage0ActiveCountsSnapshot;
}

interface DbComplexRow {
  [key: string]: unknown;
  id: string;
  name: string;
  theme_color: string;
  is_active: boolean;
  merged_into_complex_id: string | null;
  is_official: boolean;
}

interface DbUnitRow {
  [key: string]: unknown;
  id: string;
  complex_id: string;
  name: string;
  is_active: boolean;
  merged_into_unit_id: string | null;
  is_official: boolean;
  source: string;
}

interface DbJobRow {
  [key: string]: unknown;
  id: string;
  complex_id: string;
  unit_id: string;
  title: string;
  is_active: boolean;
  merged_into_job_id: string | null;
  is_official: boolean;
  source: string;
}

interface DbActivityRow {
  [key: string]: unknown;
  id: string;
  job_id: string;
  source_unit_name: string | null;
}

export function normalizeOrgDeduplicationText(raw: string): string {
  return String(raw || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u064a\u0649\u06cc]/g, 'ی')
    .replace(/[\u0643\u06a9]/g, 'ک')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ی')
    .replace(/ة/g, 'ه')
    .replace(/[\u064b-\u065f\u0670\u0640]/g, '')
    .replace(/[\u200c\u200d\u200e\u200f\u00a0]/g, ' ')
    .replace(/[()\[\]{}«»"'`.,،؛:!?/\\|+_*~@#%^&=-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeJobTitleForMatch(raw: string): string {
  return normalizeOrgDeduplicationText(raw)
    .replace(/\bرئیس\b/g, 'رییس')
    .replace(/\bریئس\b/g, 'رییس')
    .replace(/\bمسوول\b/g, 'مسئول')
    .replace(/انبار\s+دار/g, 'انباردار')
    .replace(/\s+/g, ' ')
    .trim();
}

const HQ_UNIT_FALSE_MATCH_GUARDS: ReadonlyArray<(unitNorm: string, targetNorm: string) => boolean> = [
  // Do not match 'کارشناس ایمنی دفاتر پیمانکاران' to generic safety/HSE units
  (unitNorm) => unitNorm.includes('دفاتر پیمانکاران') || unitNorm.includes('پیمانکاران'),
  // Do not match nutrition unit to non-nutrition official units
  (unitNorm, targetNorm) => unitNorm.includes('تغذیه') && !targetNorm.includes('تغذیه'),
];

export function matchHqDuplicateUnitToOfficialUnit(
  sourceUnitName: string,
  officialHqUnits: ReadonlyArray<{ id: string; name: string }>
): { id: string; name: string } | null {
  const unitNorm = normalizeOrgDeduplicationText(sourceUnitName);
  if (!unitNorm) return null;

  const candidates = officialHqUnits.filter((target) => {
    const targetNorm = normalizeOrgDeduplicationText(target.name);
    if (!targetNorm || targetNorm.length < 2) return false;
    if (HQ_UNIT_FALSE_MATCH_GUARDS.some((guard) => guard(unitNorm, targetNorm))) {
      return false;
    }

    if (unitNorm === targetNorm) return true;

    // Match after stripping prefix segments separated by hyphens (e.g. 'شیمیست-شیمیست ارشد- مرکز پژوهش' -> 'مرکز پژوهش')
    const parts = sourceUnitName
      .split(/[-–—]/)
      .map((p) => normalizeOrgDeduplicationText(p))
      .filter(Boolean);
    if (parts.some((p) => p === targetNorm || p.endsWith(` ${targetNorm}`))) {
      return true;
    }

    // Safe suffix or whole-phrase containment (e.g. 'متصدی چهره پردازی انتظامات' -> 'انتظامات')
    const escapedTarget = targetNorm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tokenBoundaryRegex = new RegExp(`(?:^|\\s)${escapedTarget}(?:$|\\s)`);
    return tokenBoundaryRegex.test(unitNorm);
  });

  if (candidates.length === 1) {
    return candidates[0];
  }
  // Prefer longest target name match when multiple official names are present (e.g. 'آزمایشگاه مرکزی')
  if (candidates.length > 1) {
    const sorted = [...candidates].sort(
      (a, b) =>
        normalizeOrgDeduplicationText(b.name).length - normalizeOrgDeduplicationText(a.name).length
    );
    const topLen = normalizeOrgDeduplicationText(sorted[0].name).length;
    const secondLen = normalizeOrgDeduplicationText(sorted[1].name).length;
    if (topLen > secondLen) {
      return sorted[0];
    }
  }
  return null;
}

export function isPaintOrBlastSupportUnitName(unitName: string): boolean {
  const norm = normalizeOrgDeduplicationText(unitName);
  return norm.includes('کارگاه رنگ') || norm.includes('رنگ بلاست') || norm === 'سنگ زن';
}

async function writeAuditEntry(
  run: SqlRunner,
  params: {
    entity: string;
    entityId: string;
    action: string;
    fieldName: string;
    beforeJson: Record<string, unknown> | null;
    afterJson: Record<string, unknown> | null;
    reason: string;
    batchId: string;
  }
): Promise<void> {
  await run(
    `
    INSERT INTO audit_log (
      entity, entity_id, action, field_name, actor_role,
      before_json, after_json, reason, origin, batch_id
    )
    VALUES ($1, $2, $3, $4, 'system_expert_batch', $5::jsonb, $6::jsonb, $7, 'system', $8);
    `,
    [
      params.entity,
      params.entityId,
      params.action,
      params.fieldName,
      params.beforeJson ? JSON.stringify(params.beforeJson) : null,
      params.afterJson ? JSON.stringify(params.afterJson) : null,
      params.reason,
      params.batchId,
    ]
  );
}

async function loadActiveCountsSnapshot(run: SqlRunner): Promise<Stage0ActiveCountsSnapshot> {
  const rows = await run<{
    complexes: string | number;
    units: string | number;
    jobs: string | number;
    rfr: string | number;
  }>(`
    SELECT
      (SELECT COUNT(*) FROM exposure_complexes WHERE is_active = TRUE) AS complexes,
      (
        SELECT COUNT(*)
        FROM exposure_units u
        INNER JOIN exposure_complexes c ON c.id = u.complex_id
        WHERE u.is_active = TRUE AND c.is_active = TRUE
      ) AS units,
      (
        SELECT COUNT(*)
        FROM exposure_jobs j
        INNER JOIN exposure_units u ON u.id = j.unit_id
        INNER JOIN exposure_complexes c ON c.id = j.complex_id
        WHERE j.is_active = TRUE AND u.is_active = TRUE AND c.is_active = TRUE
      ) AS jobs,
      (SELECT COUNT(*) FROM risk_factor_results) AS rfr;
  `);

  const row = rows[0];
  return {
    complexes: Number(row?.complexes ?? 0),
    units: Number(row?.units ?? 0),
    jobs: Number(row?.jobs ?? 0),
    riskFactorResults: Number(row?.rfr ?? 0),
  };
}

async function countRfrForJobs(run: SqlRunner, jobIds: string[]): Promise<number> {
  if (jobIds.length === 0) return 0;
  const rows = await run<{ cnt: string | number }>(
    `
    SELECT COUNT(*) AS cnt
    FROM risk_factor_results rfr
    INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
    WHERE ra.job_id = ANY($1::text[]);
    `,
    [jobIds] as unknown as never[]
  );
  return Number(rows[0]?.cnt ?? 0);
}

async function syncPostgresHierarchySnapshotToLocalJson(): Promise<void> {
  if (!localDb.isInitialized()) return;

  const [complexRows, unitRows, jobRows] = await Promise.all([
    executeSql<{
      id: string;
      name: string;
      theme_color: string;
      is_active: boolean;
      merged_into_complex_id: string | null;
      is_official: boolean;
      created_at: string | Date;
    }>(`
      SELECT id, name, theme_color, is_active, merged_into_complex_id, is_official, created_at
      FROM exposure_complexes
      ORDER BY created_at ASC, id ASC;
    `),
    executeSql<{
      id: string;
      complex_id: string;
      name: string;
      is_active: boolean;
      merged_into_unit_id: string | null;
      is_official: boolean;
      source: string;
      created_at: string | Date;
    }>(`
      SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source, created_at
      FROM exposure_units
      ORDER BY created_at ASC, id ASC;
    `),
    executeSql<{
      id: string;
      complex_id: string;
      unit_id: string;
      is_active: boolean;
      merged_into_job_id: string | null;
      is_official: boolean;
      source: string;
      profile_headcount: number | null;
      headcount_source: string | null;
    }>(`
      SELECT id, complex_id, unit_id, is_active, merged_into_job_id, is_official, source, profile_headcount, headcount_source
      FROM exposure_jobs;
    `),
  ]);

  const actSourceRows = await executeSql<{
    id: string;
    job_id: string;
    source_unit_name: string | null;
  }>(`
    SELECT id, job_id, source_unit_name
    FROM exposure_job_activities;
  `);

  const actSourceById = new Map(actSourceRows.map((r) => [r.id, r.source_unit_name]));
  const actPgJobByActId = new Map(actSourceRows.map((r) => [r.id, r.job_id]));
  const pgComplexById = new Map(complexRows.map((c) => [c.id, c]));
  const pgUnitById = new Map(unitRows.map((u) => [u.id, u]));
  const pgJobById = new Map(jobRows.map((j) => [j.id, j]));

  const current = localDb.getExposureHierarchy({ includeInactive: true });
  const existingComplexIds = new Set(current.complexes.map((c) => c.id));
  const existingUnitIds = new Set(current.units.map((u) => u.id));

  // Index all existing activity payloads by activity id and assign to current Postgres job_id
  const activityPayloadsByPgJobId = new Map<string, NonNullable<ExposureJobItem['activities']>>();
  const mergedWorksheetByTargetJobId = new Map<string, ExposureJobItem['cohraWorksheet']>();

  for (const j of current.jobs) {
    const pg = pgJobById.get(j.id);
    if (pg && !pg.is_active && pg.merged_into_job_id && j.cohraWorksheet && !mergedWorksheetByTargetJobId.has(pg.merged_into_job_id)) {
      mergedWorksheetByTargetJobId.set(pg.merged_into_job_id, {
        ...j.cohraWorksheet,
        _copiedFromMergedJobId: j.id,
      } as ExposureJobItem['cohraWorksheet'] & { _copiedFromMergedJobId?: string });
    }
    if (!Array.isArray(j.activities)) continue;
    for (const a of j.activities) {
      const targetJobId = actPgJobByActId.get(a.id) ?? j.id;
      const sUnit = actSourceById.get(a.id);
      const list = activityPayloadsByPgJobId.get(targetJobId) ?? [];
      list.push({
        ...a,
        sourceUnitName: sUnit !== undefined ? sUnit : (a.sourceUnitName ?? null),
      });
      activityPayloadsByPgJobId.set(targetJobId, list);
    }
  }

  const nextComplexes: ExposureComplexItem[] = current.complexes.map((c) => {
    const pg = pgComplexById.get(c.id);
    if (!pg) return c;
    return {
      ...c,
      name: pg.name,
      themeColor: (pg.theme_color as ExposureComplexItem['themeColor']) || c.themeColor,
      isActive: pg.is_active,
      mergedIntoComplexId: pg.merged_into_complex_id,
      isOfficial: pg.is_official,
    };
  });
  for (const pg of complexRows) {
    if (!existingComplexIds.has(pg.id)) {
      nextComplexes.push({
        id: pg.id,
        name: pg.name,
        themeColor: (pg.theme_color as ExposureComplexItem['themeColor']) || 'teal',
        isActive: pg.is_active,
        mergedIntoComplexId: pg.merged_into_complex_id,
        isOfficial: pg.is_official,
        createdAt:
          pg.created_at instanceof Date ? pg.created_at.toISOString() : String(pg.created_at),
      });
    }
  }

  const nextUnits: ExposureUnitItem[] = current.units.map((u) => {
    const pg = pgUnitById.get(u.id);
    if (!pg) return u;
    return {
      ...u,
      complexId: pg.complex_id,
      name: pg.name,
      isActive: pg.is_active,
      mergedIntoUnitId: pg.merged_into_unit_id,
      isOfficial: pg.is_official,
      source: pg.source,
    };
  });
  for (const pg of unitRows) {
    if (!existingUnitIds.has(pg.id)) {
      nextUnits.push({
        id: pg.id,
        complexId: pg.complex_id,
        name: pg.name,
        isActive: pg.is_active,
        mergedIntoUnitId: pg.merged_into_unit_id,
        isOfficial: pg.is_official,
        source: pg.source,
        createdAt:
          pg.created_at instanceof Date ? pg.created_at.toISOString() : String(pg.created_at),
      });
    }
  }

  const nextJobs: ExposureJobItem[] = current.jobs.map((j) => {
    const pg = pgJobById.get(j.id);
    if (!pg) return j;
    const assignedActivities = activityPayloadsByPgJobId.get(j.id);
    const updatedActivities =
      assignedActivities && assignedActivities.length > 0
        ? assignedActivities
        : Array.isArray(j.activities)
          ? []
          : j.activities;
    let nextWorksheet = j.cohraWorksheet;
    if (!nextWorksheet && pg.is_active && mergedWorksheetByTargetJobId.has(j.id)) {
      nextWorksheet = mergedWorksheetByTargetJobId.get(j.id);
    } else if (
      nextWorksheet &&
      (nextWorksheet as ExposureJobItem['cohraWorksheet'] & { _copiedFromMergedJobId?: string })
        ._copiedFromMergedJobId &&
      (!assignedActivities || assignedActivities.length === 0)
    ) {
      nextWorksheet = undefined;
    }
    return {
      ...j,
      complexId: pg.complex_id,
      unitId: pg.unit_id,
      isActive: pg.is_active,
      mergedIntoJobId: pg.merged_into_job_id,
      isOfficial: pg.is_official,
      source: pg.source,
      profileHeadcount: pg.profile_headcount,
      headcountSource: pg.headcount_source,
      activities: updatedActivities,
      ...(nextWorksheet !== undefined ? { cohraWorksheet: nextWorksheet } : {}),
    };
  });

  localDb.replaceExposureHierarchyInJsonOnly({
    complexes: nextComplexes,
    units: nextUnits,
    jobs: nextJobs,
  });
}

export async function runOrgDeduplicationStage0(options?: {
  syncLocalDb?: boolean;
}): Promise<Stage0ExecutionReport> {
  const shouldSyncLocalDb = options?.syncLocalDb !== false;
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const batchId = ORG_DEDUP_STAGE0_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: Stage0ExecutionReport;

  await withDbTransaction(async (run) => {
    const beforeCounts = await loadActiveCountsSnapshot(run);

    // Prevent accidental double execution unless rolled back first
    const sourceComplexes = await run<DbComplexRow>(
      `
      SELECT id, name, theme_color, is_active, merged_into_complex_id, is_official
      FROM exposure_complexes
      WHERE id = ANY($1::text[]);
      `,
      [[STAGE0_SOURCE_COMPLEX_IDS.hqDuplicate, STAGE0_SOURCE_COMPLEX_IDS.warehousesSupport]] as unknown as never[]
    );
    const sourceComplexMap = new Map(sourceComplexes.map((c) => [c.id, c]));

    const hqDupComplex = sourceComplexMap.get(STAGE0_SOURCE_COMPLEX_IDS.hqDuplicate);
    const whComplex = sourceComplexMap.get(STAGE0_SOURCE_COMPLEX_IDS.warehousesSupport);

    if (!hqDupComplex || !whComplex) {
      throw new Error('یکی یا هر دو مجتمع مبدأ مرحله ۰ در پایگاه داده یافت نشد.');
    }
    if (!hqDupComplex.is_active || !whComplex.is_active) {
      throw new Error(
        `مرحله ۰ قبلاً اجرا شده است (مجتمع‌های مبدأ غیرفعال هستند). برای اجرای مجدد ابتدا batch_id «${batchId}» را بازگردانی کنید.`
      );
    }

    const targetComplexRows = await run<DbComplexRow>(
      `
      SELECT id, name, theme_color, is_active, merged_into_complex_id, is_official
      FROM exposure_complexes
      WHERE id = ANY($1::text[]) AND is_active = TRUE;
      `,
      [
        [
          STAGE0_TARGET_COMPLEX_IDS.hq,
          STAGE0_TARGET_COMPLEX_IDS.serviceSupport,
          STAGE0_TARGET_COMPLEX_IDS.repairSupport,
        ],
      ] as unknown as never[]
    );
    const targetComplexMap = new Map(targetComplexRows.map((c) => [c.id, c]));
    const hqComplex = targetComplexMap.get(STAGE0_TARGET_COMPLEX_IDS.hq);
    const srvComplex = targetComplexMap.get(STAGE0_TARGET_COMPLEX_IDS.serviceSupport);
    const sptComplex = targetComplexMap.get(STAGE0_TARGET_COMPLEX_IDS.repairSupport);

    if (!hqComplex || !srvComplex || !sptComplex) {
      throw new Error('یکی از مجتمع‌های مقصد (ادارات ستادی، پشتیبانی خدمات، پشتیبانی تعمیرات) فعال نیست.');
    }

    let auditRowsWritten = 0;
    const recordAudit = async (params: {
      entity: string;
      entityId: string;
      action: string;
      fieldName: string;
      beforeJson: Record<string, unknown> | null;
      afterJson: Record<string, unknown> | null;
      reason: string;
    }) => {
      await writeAuditEntry(run, { ...params, batchId });
      auditRowsWritten += 1;
    };

    // Helper: transfer all jobs + activities + unit-scoped corrective actions
    const transferUnitJobsAndActivities = async (params: {
      sourceUnit: DbUnitRow;
      targetComplexId: string;
      targetUnitId: string;
      reason: string;
    }): Promise<{ jobsTransferred: number; rfrTransferred: number; activitiesTagged: number }> => {
      const unitJobs = await run<DbJobRow>(
        `
        SELECT id, complex_id, unit_id, title, is_active, merged_into_job_id, is_official, source
        FROM exposure_jobs
        WHERE unit_id = $1 AND is_active = TRUE
        ORDER BY id ASC;
        `,
        [params.sourceUnit.id]
      );
      const jobIds = unitJobs.map((j) => j.id);
      const rfrCount = await countRfrForJobs(run, jobIds);
      let activitiesTagged = 0;

      for (const job of unitJobs) {
        const complexChanged = job.complex_id !== params.targetComplexId;
        const unitChanged = job.unit_id !== params.targetUnitId;
        if (complexChanged || unitChanged) {
          await run(
            `
            UPDATE exposure_jobs
            SET complex_id = $2, unit_id = $3, updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [job.id, params.targetComplexId, params.targetUnitId]
          );
          if (complexChanged) {
            await recordAudit({
              entity: 'exposure_jobs',
              entityId: job.id,
              action: 'transfer_complex',
              fieldName: 'complex_id',
              beforeJson: { value: job.complex_id },
              afterJson: { value: params.targetComplexId },
              reason: params.reason,
            });
          }
          if (unitChanged) {
            await recordAudit({
              entity: 'exposure_jobs',
              entityId: job.id,
              action: 'transfer_unit',
              fieldName: 'unit_id',
              beforeJson: { value: job.unit_id },
              afterJson: { value: params.targetUnitId },
              reason: params.reason,
            });
          }
        }

        const actRows = await run<DbActivityRow>(
          `
          SELECT id, job_id, source_unit_name
          FROM exposure_job_activities
          WHERE job_id = $1
          ORDER BY id ASC;
          `,
          [job.id]
        );
        for (const act of actRows) {
          const nextSourceUnitName = act.source_unit_name || params.sourceUnit.name;
          if (act.source_unit_name !== nextSourceUnitName) {
            await run(
              `
              UPDATE exposure_job_activities
              SET source_unit_name = $2, updated_at = CURRENT_TIMESTAMP
              WHERE id = $1;
              `,
              [act.id, nextSourceUnitName]
            );
            await recordAudit({
              entity: 'exposure_job_activities',
              entityId: act.id,
              action: 'record_source_unit_name',
              fieldName: 'source_unit_name',
              beforeJson: { value: act.source_unit_name },
              afterJson: { value: nextSourceUnitName },
              reason: params.reason,
            });
            activitiesTagged += 1;
          }
        }
      }

      // Transfer unit-scoped corrective actions if any exist for deactivated source unit
      if (params.sourceUnit.id !== params.targetUnitId) {
        const unitScopedActions = await run<{ id: string; scope_id: string | null }>(
          `
          SELECT id, scope_id
          FROM corrective_actions
          WHERE scope_type = 'unit' AND scope_id = $1;
          `,
          [params.sourceUnit.id]
        );
        for (const ca of unitScopedActions) {
          await run(
            `UPDATE corrective_actions SET scope_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [ca.id, params.targetUnitId]
          );
          await recordAudit({
            entity: 'corrective_actions',
            entityId: ca.id,
            action: 'transfer_unit_scope',
            fieldName: 'scope_id',
            beforeJson: { value: ca.scope_id },
            afterJson: { value: params.targetUnitId },
            reason: params.reason,
          });
        }
      }

      return {
        jobsTransferred: unitJobs.length,
        rfrTransferred: rfrCount,
        activitiesTagged,
      };
    };

    const deactivateUnitAndRecordAlias = async (params: {
      sourceUnit: DbUnitRow;
      targetUnitId: string;
      reason: string;
    }) => {
      await run(
        `
        UPDATE exposure_units
        SET is_active = FALSE, merged_into_unit_id = $2, is_official = FALSE
        WHERE id = $1;
        `,
        [params.sourceUnit.id, params.targetUnitId]
      );
      await recordAudit({
        entity: 'exposure_units',
        entityId: params.sourceUnit.id,
        action: 'deactivate_merged_unit',
        fieldName: 'is_active',
        beforeJson: { value: params.sourceUnit.is_active },
        afterJson: { value: false },
        reason: params.reason,
      });
      await recordAudit({
        entity: 'exposure_units',
        entityId: params.sourceUnit.id,
        action: 'set_merged_into_unit',
        fieldName: 'merged_into_unit_id',
        beforeJson: { value: params.sourceUnit.merged_into_unit_id },
        afterJson: { value: params.targetUnitId },
        reason: params.reason,
      });
      if (params.sourceUnit.is_official) {
        await recordAudit({
          entity: 'exposure_units',
          entityId: params.sourceUnit.id,
          action: 'mark_non_official',
          fieldName: 'is_official',
          beforeJson: { value: params.sourceUnit.is_official },
          afterJson: { value: false },
          reason: params.reason,
        });
      }

      await run(
        `
        INSERT INTO unit_alias (unit_id, alias_name, source_complex_id, source, batch_id)
        VALUES ($1, $2, $3, 'شناسنامه', $4)
        ON CONFLICT (unit_id, alias_name) DO NOTHING;
        `,
        [params.targetUnitId, params.sourceUnit.name, params.sourceUnit.complex_id, batchId]
      );
    };

    const deactivateComplexAndRecordAlias = async (params: {
      sourceComplex: DbComplexRow;
      targetComplexId: string;
      reason: string;
    }) => {
      await run(
        `
        UPDATE exposure_complexes
        SET is_active = FALSE, merged_into_complex_id = $2, is_official = FALSE
        WHERE id = $1;
        `,
        [params.sourceComplex.id, params.targetComplexId]
      );
      await recordAudit({
        entity: 'exposure_complexes',
        entityId: params.sourceComplex.id,
        action: 'deactivate_merged_complex',
        fieldName: 'is_active',
        beforeJson: { value: params.sourceComplex.is_active },
        afterJson: { value: false },
        reason: params.reason,
      });
      await recordAudit({
        entity: 'exposure_complexes',
        entityId: params.sourceComplex.id,
        action: 'set_merged_into_complex',
        fieldName: 'merged_into_complex_id',
        beforeJson: { value: params.sourceComplex.merged_into_complex_id },
        afterJson: { value: params.targetComplexId },
        reason: params.reason,
      });
      if (params.sourceComplex.is_official) {
        await recordAudit({
          entity: 'exposure_complexes',
          entityId: params.sourceComplex.id,
          action: 'mark_non_official',
          fieldName: 'is_official',
          beforeJson: { value: params.sourceComplex.is_official },
          afterJson: { value: false },
          reason: params.reason,
        });
      }

      const complexScopedActions = await run<{ id: string; scope_id: string | null }>(
        `
        SELECT id, scope_id
        FROM corrective_actions
        WHERE scope_type = 'complex' AND scope_id = $1;
        `,
        [params.sourceComplex.id]
      );
      for (const ca of complexScopedActions) {
        await run(
          `UPDATE corrective_actions SET scope_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [ca.id, params.targetComplexId]
        );
        await recordAudit({
          entity: 'corrective_actions',
          entityId: ca.id,
          action: 'transfer_complex_scope',
          fieldName: 'scope_id',
          beforeJson: { value: ca.scope_id },
          afterJson: { value: params.targetComplexId },
          reason: params.reason,
        });
      }

      await run(
        `
        INSERT INTO complex_alias (complex_id, alias_name, source, batch_id)
        VALUES ($1, $2, 'شناسنامه', $3)
        ON CONFLICT (complex_id, alias_name) DO NOTHING;
        `,
        [params.targetComplexId, params.sourceComplex.name, batchId]
      );
    };

    const unitDecisions: Stage0UnitDecisionItem[] = [];
    const createdUnits: Stage0ExecutionReport['createdUnits'] = [];
    const deactivatedComplexes: Stage0ExecutionReport['deactivatedComplexes'] = [];

    // =========================================================================
    // PART 1: CMP-MXBKB2ZU-ZT-8256 ("اداری ستادی بندرامام") -> CMP-HQ ("ادارات ستادی")
    // =========================================================================
    const hqAllUnits = await run<DbUnitRow>(
      `
      SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source
      FROM exposure_units
      WHERE complex_id = $1 AND is_active = TRUE
      ORDER BY id ASC;
      `,
      [hqComplex.id]
    );
    // Official HQ units (exclude certificate-imported UNT-MXB* units even if legacy is_official defaulted to TRUE)
    const hqOfficialUnits = hqAllUnits.filter(
      (u) => u.is_official && !u.id.startsWith('UNT-MXB')
    );

    const hqDupUnits = await run<DbUnitRow>(
      `
      SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source
      FROM exposure_units
      WHERE complex_id = $1 AND is_active = TRUE
      ORDER BY id ASC;
      `,
      [hqDupComplex.id]
    );

    for (const srcUnit of hqDupUnits) {
      const matchedOfficial = matchHqDuplicateUnitToOfficialUnit(srcUnit.name, hqOfficialUnits);
      if (matchedOfficial) {
        const reason = `ادغام مجتمع «${hqDupComplex.name}» در «${hqComplex.name}»: تطبیق واحد «${srcUnit.name}» با واحد رسمی «${matchedOfficial.name}»`;
        const stats = await transferUnitJobsAndActivities({
          sourceUnit: srcUnit,
          targetComplexId: hqComplex.id,
          targetUnitId: matchedOfficial.id,
          reason,
        });
        await deactivateUnitAndRecordAlias({
          sourceUnit: srcUnit,
          targetUnitId: matchedOfficial.id,
          reason,
        });
        unitDecisions.push({
          sourceComplexId: hqDupComplex.id,
          sourceComplexName: hqDupComplex.name,
          sourceUnitId: srcUnit.id,
          sourceUnitName: srcUnit.name,
          targetComplexId: hqComplex.id,
          targetComplexName: hqComplex.name,
          targetUnitId: matchedOfficial.id,
          targetUnitName: matchedOfficial.name,
          disposition: 'merged_to_hq_official',
          jobsTransferred: stats.jobsTransferred,
          rfrTransferred: stats.rfrTransferred,
          activitiesTagged: stats.activitiesTagged,
          queuedForReview: false,
          reason,
        });
      } else {
        const reason = `انتقال واحد بی‌تطبیق از «${hqDupComplex.name}» به «${hqComplex.name}» با وضعیت غیررسمی جهت بررسی در مرحله ۱`;
        await run(
          `
          UPDATE exposure_units
          SET complex_id = $2, is_official = FALSE, source = 'شناسنامه'
          WHERE id = $1;
          `,
          [srcUnit.id, hqComplex.id]
        );
        await recordAudit({
          entity: 'exposure_units',
          entityId: srcUnit.id,
          action: 'move_unmatched_unit_complex',
          fieldName: 'complex_id',
          beforeJson: { value: srcUnit.complex_id },
          afterJson: { value: hqComplex.id },
          reason,
        });
        if (srcUnit.is_official) {
          await recordAudit({
            entity: 'exposure_units',
            entityId: srcUnit.id,
            action: 'mark_non_official',
            fieldName: 'is_official',
            beforeJson: { value: srcUnit.is_official },
            afterJson: { value: false },
            reason,
          });
        }
        if (srcUnit.source !== 'شناسنامه') {
          await recordAudit({
            entity: 'exposure_units',
            entityId: srcUnit.id,
            action: 'set_unit_source',
            fieldName: 'source',
            beforeJson: { value: srcUnit.source },
            afterJson: { value: 'شناسنامه' },
            reason,
          });
        }

        const stats = await transferUnitJobsAndActivities({
          sourceUnit: srcUnit,
          targetComplexId: hqComplex.id,
          targetUnitId: srcUnit.id,
          reason,
        });

        await run(
          `
          INSERT INTO unit_mapping_review_queue (
            source_complex_id, source_complex_name, source_unit_id, source_unit_name,
            target_complex_id, target_complex_name, suggested_unit_id, suggested_unit_name,
            jobs_count, rfr_count, review_tag, reason, status, batch_id
          )
          VALUES ($1, $2, $3, $4, $5, $6, NULL, NULL, $7, $8, 'بی‌تطبیق_ستادی', $9, 'pending', $10);
          `,
          [
            hqDupComplex.id,
            hqDupComplex.name,
            srcUnit.id,
            srcUnit.name,
            hqComplex.id,
            hqComplex.name,
            stats.jobsTransferred,
            stats.rfrTransferred,
            reason,
            batchId,
          ]
        );

        unitDecisions.push({
          sourceComplexId: hqDupComplex.id,
          sourceComplexName: hqDupComplex.name,
          sourceUnitId: srcUnit.id,
          sourceUnitName: srcUnit.name,
          targetComplexId: hqComplex.id,
          targetComplexName: hqComplex.name,
          targetUnitId: srcUnit.id,
          targetUnitName: srcUnit.name,
          disposition: 'moved_unmatched_to_hq_queue',
          jobsTransferred: stats.jobsTransferred,
          rfrTransferred: stats.rfrTransferred,
          activitiesTagged: stats.activitiesTagged,
          queuedForReview: true,
          reviewTag: 'بی‌تطبیق_ستادی',
          reason,
        });
      }
    }

    await deactivateComplexAndRecordAlias({
      sourceComplex: hqDupComplex,
      targetComplexId: hqComplex.id,
      reason: `ادغام مجتمع تکراری «${hqDupComplex.name}» در مجتمع رسمی «${hqComplex.name}» (مرحله ۰)`,
    });
    deactivatedComplexes.push({
      id: hqDupComplex.id,
      name: hqDupComplex.name,
      mergedIntoComplexId: hqComplex.id,
      mergedIntoComplexName: hqComplex.name,
    });

    // =========================================================================
    // PART 2: CMP-MXBKB31P-1P0-5851 ("انبارها مدیریت پشتیبانی") -> Dissolve
    // =========================================================================
    const whUnits = await run<DbUnitRow>(
      `
      SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source
      FROM exposure_units
      WHERE complex_id = $1 AND is_active = TRUE
      ORDER BY id ASC;
      `,
      [whComplex.id]
    );

    const paintUnits = whUnits.filter((u) => isPaintOrBlastSupportUnitName(u.name));
    const remainingWhUnits = whUnits.filter((u) => !isPaintOrBlastSupportUnitName(u.name));

    // 2a) Paint/blast units -> CMP-SRV ("پشتیبانی خدمات") under new non-official unit "رنگ و سند بلاست"
    if (paintUnits.length > 0) {
      const existingBlastUnit = await run<DbUnitRow>(
        `
        SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source
        FROM exposure_units
        WHERE id = $1;
        `,
        [STAGE0_SRV_BLAST_UNIT_ID]
      );
      if (existingBlastUnit.length === 0) {
        await run(
          `
          INSERT INTO exposure_units (
            id, complex_id, name, is_active, merged_into_unit_id, is_official, source
          )
          VALUES ($1, $2, $3, TRUE, NULL, FALSE, 'شناسنامه');
          `,
          [STAGE0_SRV_BLAST_UNIT_ID, srvComplex.id, STAGE0_SRV_BLAST_UNIT_NAME]
        );
        await recordAudit({
          entity: 'exposure_units',
          entityId: STAGE0_SRV_BLAST_UNIT_ID,
          action: 'create',
          fieldName: '*',
          beforeJson: null,
          afterJson: {
            id: STAGE0_SRV_BLAST_UNIT_ID,
            complex_id: srvComplex.id,
            name: STAGE0_SRV_BLAST_UNIT_NAME,
            is_active: true,
            merged_into_unit_id: null,
            is_official: false,
            source: 'شناسنامه',
          },
          reason: `ایجاد واحد غیررسمی «${STAGE0_SRV_BLAST_UNIT_NAME}» زیر «${srvComplex.name}» برای تجمیع ۳ واحد رنگ/سنگ‌زنی (طبق نظر کارشناس؛ عدم ادغام در پشتیبانی تعمیرات در مرحله ۰)`,
        });
      }

      createdUnits.push({
        id: STAGE0_SRV_BLAST_UNIT_ID,
        complexId: srvComplex.id,
        complexName: srvComplex.name,
        name: STAGE0_SRV_BLAST_UNIT_NAME,
        isOfficial: false,
        source: 'شناسنامه',
      });

      for (const srcUnit of paintUnits) {
        const reason = `انتقال واحد کارگاه رنگ/سنگ‌زنی «${srcUnit.name}» از «${whComplex.name}» به واحد جدید «${STAGE0_SRV_BLAST_UNIT_NAME}» در «${srvComplex.name}»`;
        const stats = await transferUnitJobsAndActivities({
          sourceUnit: srcUnit,
          targetComplexId: srvComplex.id,
          targetUnitId: STAGE0_SRV_BLAST_UNIT_ID,
          reason,
        });
        await deactivateUnitAndRecordAlias({
          sourceUnit: srcUnit,
          targetUnitId: STAGE0_SRV_BLAST_UNIT_ID,
          reason,
        });
        unitDecisions.push({
          sourceComplexId: whComplex.id,
          sourceComplexName: whComplex.name,
          sourceUnitId: srcUnit.id,
          sourceUnitName: srcUnit.name,
          targetComplexId: srvComplex.id,
          targetComplexName: srvComplex.name,
          targetUnitId: STAGE0_SRV_BLAST_UNIT_ID,
          targetUnitName: STAGE0_SRV_BLAST_UNIT_NAME,
          disposition: 'moved_to_new_srv_unit',
          jobsTransferred: stats.jobsTransferred,
          rfrTransferred: stats.rfrTransferred,
          activitiesTagged: stats.activitiesTagged,
          queuedForReview: false,
          reason,
        });
      }
    }

    // 2b) Remaining 8 units -> CMP-HQ ("ادارات ستادی"): unit match -> job-first vs official HQ jobs -> default UNT-HQ-013 + queue('پیش‌فرض')
    const hqOfficialJobs = await run<DbJobRow>(
      `
      SELECT j.id, j.complex_id, j.unit_id, j.title, j.is_active, j.merged_into_job_id, j.is_official, j.source
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      WHERE j.complex_id = $1
        AND j.is_active = TRUE
        AND j.is_official = TRUE
        AND NOT (j.id LIKE 'EXP-JOB-MXB%')
        AND u.is_active = TRUE
        AND u.is_official = TRUE
        AND NOT (u.id LIKE 'UNT-MXB%')
      ORDER BY j.id ASC;
      `,
      [hqComplex.id]
    );
    const hqOfficialUnitById = new Map(hqOfficialUnits.map((u) => [u.id, u]));
    const hqWarehouseUnit = hqOfficialUnitById.get(STAGE0_HQ_WAREHOUSE_UNIT_ID);
    if (!hqWarehouseUnit) {
      throw new Error(`واحد مقصد پیش‌فرض «${STAGE0_HQ_WAREHOUSE_UNIT_ID}» در ادارات ستادی یافت نشد.`);
    }

    for (const srcUnit of remainingWhUnits) {
      // Step 1: exact/normalized unit match against HQ official units
      const unitMatch = matchHqDuplicateUnitToOfficialUnit(srcUnit.name, hqOfficialUnits);
      if (unitMatch) {
        const reason = `انحلال «${whComplex.name}»: تطبیق واحد «${srcUnit.name}» با «${unitMatch.name}» در «${hqComplex.name}»`;
        const stats = await transferUnitJobsAndActivities({
          sourceUnit: srcUnit,
          targetComplexId: hqComplex.id,
          targetUnitId: unitMatch.id,
          reason,
        });
        await deactivateUnitAndRecordAlias({
          sourceUnit: srcUnit,
          targetUnitId: unitMatch.id,
          reason,
        });
        unitDecisions.push({
          sourceComplexId: whComplex.id,
          sourceComplexName: whComplex.name,
          sourceUnitId: srcUnit.id,
          sourceUnitName: srcUnit.name,
          targetComplexId: hqComplex.id,
          targetComplexName: hqComplex.name,
          targetUnitId: unitMatch.id,
          targetUnitName: unitMatch.name,
          disposition: 'merged_to_hq_official',
          jobsTransferred: stats.jobsTransferred,
          rfrTransferred: stats.rfrTransferred,
          activitiesTagged: stats.activitiesTagged,
          queuedForReview: false,
          reason,
        });
        continue;
      }

      // Step 2: Job-first («شغل‌اول») against HQ official jobs
      const srcJobs = await run<DbJobRow>(
        `
        SELECT id, complex_id, unit_id, title, is_active, merged_into_job_id, is_official, source
        FROM exposure_jobs
        WHERE unit_id = $1 AND is_active = TRUE
        ORDER BY id ASC;
        `,
        [srcUnit.id]
      );
      const srcJobTitlesNorm = new Set(srcJobs.map((j) => normalizeJobTitleForMatch(j.title)));
      const matchedOfficialJobs = hqOfficialJobs.filter((oj) =>
        srcJobTitlesNorm.has(normalizeJobTitleForMatch(oj.title))
      );
      const distinctMatchedUnitIds = Array.from(new Set(matchedOfficialJobs.map((oj) => oj.unit_id)));

      if (distinctMatchedUnitIds.length === 1) {
        const matchedUnit = hqOfficialUnitById.get(distinctMatchedUnitIds[0])!;
        const matchedJob = matchedOfficialJobs[0];
        const reason = `تطبیق شغل‌اول در انحلال «${whComplex.name}»: شغل «${srcJobs.map((j) => j.title).join('، ')}» به‌طور یکتا با شغل رسمی «${matchedJob.title}» (${matchedJob.id}) در واحد «${matchedUnit.name}» مطابقت دارد`;
        const stats = await transferUnitJobsAndActivities({
          sourceUnit: srcUnit,
          targetComplexId: hqComplex.id,
          targetUnitId: matchedUnit.id,
          reason,
        });
        await deactivateUnitAndRecordAlias({
          sourceUnit: srcUnit,
          targetUnitId: matchedUnit.id,
          reason,
        });
        unitDecisions.push({
          sourceComplexId: whComplex.id,
          sourceComplexName: whComplex.name,
          sourceUnitId: srcUnit.id,
          sourceUnitName: srcUnit.name,
          targetComplexId: hqComplex.id,
          targetComplexName: hqComplex.name,
          targetUnitId: matchedUnit.id,
          targetUnitName: matchedUnit.name,
          disposition: 'merged_by_job_first',
          jobsTransferred: stats.jobsTransferred,
          rfrTransferred: stats.rfrTransferred,
          activitiesTagged: stats.activitiesTagged,
          matchedOfficialJobId: matchedJob.id,
          matchedOfficialJobTitle: matchedJob.title,
          queuedForReview: false,
          reason,
        });
      } else {
        // Step 3: Default to "عملیات کالا و انبار" (UNT-HQ-013) + queue with tag 'پیش‌فرض'
        const reason = `تطبیق یکتا در شغل‌اول برای «${srcUnit.name}» یافت نشد؛ انتقال پیش‌فرض به «${hqWarehouseUnit.name}» (${hqWarehouseUnit.id}) در «${hqComplex.name}» و ثبت در صف بررسی`;
        const stats = await transferUnitJobsAndActivities({
          sourceUnit: srcUnit,
          targetComplexId: hqComplex.id,
          targetUnitId: hqWarehouseUnit.id,
          reason,
        });
        await deactivateUnitAndRecordAlias({
          sourceUnit: srcUnit,
          targetUnitId: hqWarehouseUnit.id,
          reason,
        });

        await run(
          `
          INSERT INTO unit_mapping_review_queue (
            source_complex_id, source_complex_name, source_unit_id, source_unit_name,
            target_complex_id, target_complex_name, suggested_unit_id, suggested_unit_name,
            jobs_count, rfr_count, review_tag, reason, status, batch_id
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'پیش‌فرض', $11, 'pending', $12);
          `,
          [
            whComplex.id,
            whComplex.name,
            srcUnit.id,
            srcUnit.name,
            hqComplex.id,
            hqComplex.name,
            hqWarehouseUnit.id,
            hqWarehouseUnit.name,
            stats.jobsTransferred,
            stats.rfrTransferred,
            reason,
            batchId,
          ]
        );

        unitDecisions.push({
          sourceComplexId: whComplex.id,
          sourceComplexName: whComplex.name,
          sourceUnitId: srcUnit.id,
          sourceUnitName: srcUnit.name,
          targetComplexId: hqComplex.id,
          targetComplexName: hqComplex.name,
          targetUnitId: hqWarehouseUnit.id,
          targetUnitName: hqWarehouseUnit.name,
          disposition: 'defaulted_to_hq_warehouse_queue',
          jobsTransferred: stats.jobsTransferred,
          rfrTransferred: stats.rfrTransferred,
          activitiesTagged: stats.activitiesTagged,
          queuedForReview: true,
          reviewTag: 'پیش‌فرض',
          reason,
        });
      }
    }

    await deactivateComplexAndRecordAlias({
      sourceComplex: whComplex,
      targetComplexId: hqComplex.id,
      reason: `انحلال مجتمع «${whComplex.name}» (۳ واحد کارگاه رنگ به پشتیبانی خدمات و ۸ واحد به ادارات ستادی) - مرحله ۰`,
    });
    deactivatedComplexes.push({
      id: whComplex.id,
      name: whComplex.name,
      mergedIntoComplexId: hqComplex.id,
      mergedIntoComplexName: hqComplex.name,
    });

    // Compute blast overlap with CMP-SPT / UNT-SPT-017 ("رنگ و سند پلاست")
    const newBlastJobs = await run<{ id: string; title: string }>(
      `
      SELECT id, title
      FROM exposure_jobs
      WHERE unit_id = $1 AND is_active = TRUE
      ORDER BY id ASC;
      `,
      [STAGE0_SRV_BLAST_UNIT_ID]
    );
    const sptBlastRows = await run<{ id: string; name: string }>(
      `
      SELECT id, name
      FROM exposure_units
      WHERE id = $1
      LIMIT 1;
      `,
      [STAGE0_SPT_BLAST_UNIT_ID]
    );
    const sptBlastJobs = await run<{ id: string; title: string }>(
      `
      SELECT id, title
      FROM exposure_jobs
      WHERE unit_id = $1 AND is_active = TRUE
      ORDER BY id ASC;
      `,
      [STAGE0_SPT_BLAST_UNIT_ID]
    );

    const overlappingJobPairs: Stage0OverlapJobPair[] = [];
    for (const nj of newBlastJobs) {
      const njNorm = normalizeJobTitleForMatch(nj.title);
      for (const sj of sptBlastJobs) {
        const sjNorm = normalizeJobTitleForMatch(sj.title);
        if (
          njNorm === sjNorm ||
          sjNorm.includes(njNorm) ||
          njNorm.includes(sjNorm)
        ) {
          overlappingJobPairs.push({
            srvJobId: nj.id,
            srvJobTitle: nj.title,
            sptJobId: sj.id,
            sptJobTitle: sj.title,
          });
        }
      }
    }

    const afterCounts = await loadActiveCountsSnapshot(run);
    if (afterCounts.riskFactorResults !== beforeCounts.riskFactorResults) {
      throw new Error(
        `عدم تطابق تعداد risk_factor_results پس از مرحله ۰: قبل=${beforeCounts.riskFactorResults}, بعد=${afterCounts.riskFactorResults}`
      );
    }

    const queueRows = await run<{
      id: number;
      source_complex_id: string | null;
      source_complex_name: string | null;
      source_unit_id: string;
      source_unit_name: string;
      target_complex_id: string | null;
      target_complex_name: string | null;
      suggested_unit_id: string | null;
      suggested_unit_name: string | null;
      jobs_count: number;
      rfr_count: number;
      review_tag: string;
      reason: string;
      status: string;
    }>(
      `
      SELECT
        id, source_complex_id, source_complex_name, source_unit_id, source_unit_name,
        target_complex_id, target_complex_name, suggested_unit_id, suggested_unit_name,
        jobs_count, rfr_count, review_tag, reason, status
      FROM unit_mapping_review_queue
      WHERE batch_id = $1
      ORDER BY id ASC;
      `,
      [batchId]
    );

    report = {
      batchId,
      executedAt,
      transactionAtomic: true,
      auditRowsWritten,
      beforeCounts,
      afterCounts,
      unitDecisions,
      createdUnits,
      deactivatedComplexes,
      blastOverlapWithRepairSupport: {
        newUnitId: STAGE0_SRV_BLAST_UNIT_ID,
        newUnitName: STAGE0_SRV_BLAST_UNIT_NAME,
        newComplexId: srvComplex.id,
        newComplexName: srvComplex.name,
        existingSptUnitId: STAGE0_SPT_BLAST_UNIT_ID,
        existingSptUnitName: sptBlastRows[0]?.name || 'رنگ و سند پلاست',
        existingSptComplexId: sptComplex.id,
        existingSptComplexName: sptComplex.name,
        newUnitJobs: newBlastJobs,
        existingSptUnitJobs: sptBlastJobs,
        overlappingJobPairs,
      },
      unitMappingReviewQueue: queueRows.map((q) => ({
        id: Number(q.id),
        sourceComplexId: q.source_complex_id,
        sourceComplexName: q.source_complex_name,
        sourceUnitId: q.source_unit_id,
        sourceUnitName: q.source_unit_name,
        targetComplexId: q.target_complex_id,
        targetComplexName: q.target_complex_name,
        suggestedUnitId: q.suggested_unit_id,
        suggestedUnitName: q.suggested_unit_name,
        jobsCount: Number(q.jobs_count),
        rfrCount: Number(q.rfr_count),
        reviewTag: q.review_tag,
        reason: q.reason,
        status: q.status,
      })),
    };
  });

  if (shouldSyncLocalDb) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }
  await checkpointDatabase();
  invalidateHomeSummaryCache();
  return report;
}

const STAGE1_EXPLICIT_SEMANTIC_UNIT_RULES: ReadonlyArray<{
  complexId: string;
  unitName: string;
  targetUnitName: string;
  method: string;
}> = [
  // آب نیرو (9 single-target semantic units)
  { complexId: 'CMP-ABN', unitName: '( تعمیرات (برق', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },
  { complexId: 'CMP-ABN', unitName: '( تعمیرات(ابزاردقیق', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },
  { complexId: 'CMP-ABN', unitName: 'برنامه ریزی تعمیرات', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },
  { complexId: 'CMP-ABN', unitName: 'تعمیرات ابزار دقیق', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },
  { complexId: 'CMP-ABN', unitName: 'شناسنامه ساختمانی', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },
  { complexId: 'CMP-ABN', unitName: 'شناسنامه ساختمانی_', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },
  { complexId: 'CMP-ABN', unitName: 'ماشینری', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },
  { complexId: 'CMP-ABN', unitName: 'مکانیک', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },
  { complexId: 'CMP-ABN', unitName: 'ولوشاپ-جوشکاری', targetUnitName: 'تعمیرات', method: 'abn_maintenance_subunit' },

  // بسپاران — انبارها و بسته‌بندی (6)
  { complexId: 'CMP-BSP', unitName: 'انبار دار PVC', targetUnitName: 'انبارهای محصول و بسته بندی', method: 'bsp_warehouse_unit' },
  { complexId: 'CMP-BSP', unitName: 'انبار و بسته بندی BDSR', targetUnitName: 'انبارهای محصول و بسته بندی', method: 'bsp_warehouse_unit' },
  { complexId: 'CMP-BSP', unitName: 'انبار و بسته بندی HD', targetUnitName: 'انبارهای محصول و بسته بندی', method: 'bsp_warehouse_unit' },
  { complexId: 'CMP-BSP', unitName: 'انبار و بسته بندی LD', targetUnitName: 'انبارهای محصول و بسته بندی', method: 'bsp_warehouse_unit' },
  { complexId: 'CMP-BSP', unitName: 'انبار و بسته بندی PP', targetUnitName: 'انبارهای محصول و بسته بندی', method: 'bsp_warehouse_unit' },
  { complexId: 'CMP-BSP', unitName: 'انبار و بسته بندی PVC', targetUnitName: 'انبارهای محصول و بسته بندی', method: 'bsp_warehouse_unit' },

  // بسپاران — تعمیرات خطی (16: BD-SR / HD / LD / PP با کاندیدای یکتا)
  { complexId: 'CMP-BSP', unitName: 'برنامه ریزی BDSR', targetUnitName: 'تعمیرات BD-SR', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'برنامه ریزی HD', targetUnitName: 'تعمیرات HD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'برنامه ریزی LD', targetUnitName: 'تعمیرات LD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تراشکاری LD', targetUnitName: 'تعمیرات LD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمرات برق BDSR', targetUnitName: 'تعمیرات BD-SR', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمرات برق HD', targetUnitName: 'تعمیرات HD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمرات برق LD', targetUnitName: 'تعمیرات LD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمرات برقPP', targetUnitName: 'تعمیرات PP', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات ابزار دقیق BDSR', targetUnitName: 'تعمیرات BD-SR', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات ابزار دقیق HD', targetUnitName: 'تعمیرات HD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات ابزار دقیق LD', targetUnitName: 'تعمیرات LD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات ابزار دقیق PP', targetUnitName: 'تعمیرات PP', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات مکانیک و ماشینری BDSR', targetUnitName: 'تعمیرات BD-SR', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات مکانیک و ماشینری HD', targetUnitName: 'تعمیرات HD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات مکانیک و ماشینری LD', targetUnitName: 'تعمیرات LD', method: 'bsp_line_maintenance_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات مکانیک و ماشینری PP', targetUnitName: 'تعمیرات PP', method: 'bsp_line_maintenance_unit' },

  // بسپاران — تعمیرات بسته‌بندی (3)
  { complexId: 'CMP-BSP', unitName: 'تعمیرات بسته بندی HD', targetUnitName: 'تعمیرات بسته بندی', method: 'bsp_packaging_maint_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات بسته بندی LD', targetUnitName: 'تعمیرات بسته بندی', method: 'bsp_packaging_maint_unit' },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات بسته بندی PVC', targetUnitName: 'تعمیرات بسته بندی', method: 'bsp_packaging_maint_unit' },

  // بسپاران — مهندسی فرآیند (5)
  { complexId: 'CMP-BSP', unitName: 'مهندسی فرایند BDSR', targetUnitName: 'مهندسی فرایند', method: 'bsp_process_eng_unit' },
  { complexId: 'CMP-BSP', unitName: 'مهندسی فرایند HD', targetUnitName: 'مهندسی فرایند', method: 'bsp_process_eng_unit' },
  { complexId: 'CMP-BSP', unitName: 'مهندسی فرایند LD', targetUnitName: 'مهندسی فرایند', method: 'bsp_process_eng_unit' },
  { complexId: 'CMP-BSP', unitName: 'مهندسی فرایند PP', targetUnitName: 'مهندسی فرایند', method: 'bsp_process_eng_unit' },
  { complexId: 'CMP-BSP', unitName: 'مهندسی فرایند PVC', targetUnitName: 'مهندسی فرایند', method: 'bsp_process_eng_unit' },

  // پشتیبانی تعمیرات — کاندیدای یکتا (10)
  { complexId: 'CMP-SPT', unitName: 'پمپ وجت', targetUnitName: 'پمپ و جت', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'تعمیرکار الکتروموتور', targetUnitName: 'سیم پیچی', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'راننده جرثقیل', targetUnitName: 'حمل و نقل سنگین', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'سرپرست اداره', targetUnitName: 'اداری', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'سرپرست اداری', targetUnitName: 'اداری', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'سوپاپ ساز', targetUnitName: 'ولوشاپ', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'عایق و پلیت', targetUnitName: 'عایق و پلیت بندی', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'لیفتراک', targetUnitName: 'حمل و نقل سنگین', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'مبدل', targetUnitName: 'مبدل شاپ', method: 'spt_single_job_unit_map' },
  { complexId: 'CMP-SPT', unitName: 'نقاش', targetUnitName: 'رنگ و سند پلاست', method: 'spt_single_job_unit_map' },

  // پشتیبانی خدمات (1)
  { complexId: 'CMP-SRV', unitName: 'خدمات', targetUnitName: 'خدمات و پشتیبانی', method: 'srv_services_unit' },
];

const STAGE1_MULTI_CANDIDATE_RULES: ReadonlyArray<{
  complexId: string;
  unitName: string;
  suggestedTargetName: string;
  candidates: string[];
}> = [
  { complexId: 'CMP-ABN', unitName: 'تصفیه خانه مرکزی', suggestedTargetName: 'آب صنعتی', candidates: ['آب صنعتی', 'پساب صنعتی'] },
  { complexId: 'CMP-BSP', unitName: 'برنامه ریزی PVC', suggestedTargetName: 'تعمیرات PVC', candidates: ['تعمیرات PVC', 'سرویس های تعمیراتی PVC'] },
  { complexId: 'CMP-BSP', unitName: 'پلیت بندی PVC', suggestedTargetName: 'سرویس های تعمیراتی PVC', candidates: ['تعمیرات PVC', 'سرویس های تعمیراتی PVC'] },
  { complexId: 'CMP-BSP', unitName: 'تعمرات برق PVC', suggestedTargetName: 'تعمیرات PVC', candidates: ['تعمیرات PVC', 'سرویس های تعمیراتی PVC'] },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات ابزار دقیق PVC', suggestedTargetName: 'تعمیرات PVC', candidates: ['تعمیرات PVC', 'سرویس های تعمیراتی PVC'] },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات ساختمانی PVC', suggestedTargetName: 'سرویس های تعمیراتی PVC', candidates: ['تعمیرات PVC', 'سرویس های تعمیراتی PVC'] },
  { complexId: 'CMP-BSP', unitName: 'تعمیرات مکانیک و ماشینری PVC', suggestedTargetName: 'تعمیرات PVC', candidates: ['تعمیرات PVC', 'سرویس های تعمیراتی PVC'] },
  { complexId: 'CMP-BSP', unitName: 'تهویه PVC', suggestedTargetName: 'سرویس های تعمیراتی PVC', candidates: ['تعمیرات PVC', 'سرویس های تعمیراتی PVC'] },
  { complexId: 'CMP-BSP', unitName: 'جوشکاری PVC', suggestedTargetName: 'سرویس های تعمیراتی PVC', candidates: ['تعمیرات PVC', 'سرویس های تعمیراتی PVC'] },
  { complexId: 'CMP-SPT', unitName: 'آهنگر', suggestedTargetName: 'جوشکاری', candidates: ['جوشکاری', 'کارگاه متمرکز'] },
  { complexId: 'CMP-SPT', unitName: 'الکترونیک کار', suggestedTargetName: 'ابزار دقیق', candidates: ['ابزار دقیق', 'آنالایزر'] },
  { complexId: 'CMP-SPT', unitName: 'انبار دار', suggestedTargetName: 'حمل و نقل سنگین', candidates: ['۲۰ واحد رسمی پشتیبانی تعمیرات'] },
  { complexId: 'CMP-SPT', unitName: 'برق', suggestedTargetName: 'ابزار دقیق', candidates: ['ابزار دقیق', 'سیم پیچی', 'کارگاه متمرکز'] },
  { complexId: 'CMP-SPT', unitName: 'برنامه ریز', suggestedTargetName: 'حمل و نقل سنگین', candidates: ['۲۰ واحد رسمی پشتیبانی تعمیرات'] },
  { complexId: 'CMP-SPT', unitName: 'پنچر گیر', suggestedTargetName: 'حمل و نقل سنگین', candidates: ['حمل و نقل سنگین', 'تعمیرگاه سنگین'] },
  { complexId: 'CMP-SPT', unitName: 'ریگر', suggestedTargetName: 'حمل و نقل سنگین', candidates: ['حمل و نقل سنگین', 'داربست بندی'] },
  { complexId: 'CMP-SPT', unitName: 'سرویس کار', suggestedTargetName: 'حمل و نقل سنگین', candidates: ['حمل و نقل سنگین', 'تعمیرگاه سنگین'] },
  { complexId: 'CMP-SPT', unitName: 'صافکار', suggestedTargetName: 'حمل و نقل سنگین', candidates: ['حمل و نقل سنگین', 'تعمیرگاه سنگین'] },
  { complexId: 'CMP-SPT', unitName: 'کارواش', suggestedTargetName: 'حمل و نقل سنگین', candidates: ['حمل و نقل سنگین', 'تعمیرگاه سنگین'] },
  { complexId: 'CMP-SPT', unitName: 'مکانیک', suggestedTargetName: 'تعمیرگاه سنگین', candidates: ['تعمیرگاه سنگین', 'پمپ و جت', 'مبدل شاپ', 'کارگاه متمرکز'] },
  { complexId: 'CMP-SPT', unitName: 'هیدرولیک کار', suggestedTargetName: 'حمل و نقل سنگین', candidates: ['حمل و نقل سنگین', 'تعمیرگاه سنگین'] },
];

export async function runOrgDeduplicationStage1(options?: {
  syncLocalDb?: boolean;
}): Promise<Stage1ExecutionReport> {
  const shouldSyncLocalDb = options?.syncLocalDb !== false;
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const batchId = ORG_DEDUP_STAGE1_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: Stage1ExecutionReport;

  await withDbTransaction(async (run) => {
    const beforeCounts = await loadActiveCountsSnapshot(run);

    // Ensure Stage 0 has already completed cleanly
    const stage0ComplexRows = await run<{ id: string; is_active: boolean }>(
      `
      SELECT id, is_active
      FROM exposure_complexes
      WHERE id = ANY($1::text[]);
      `,
      [[STAGE0_SOURCE_COMPLEX_IDS.hqDuplicate, STAGE0_SOURCE_COMPLEX_IDS.warehousesSupport]] as unknown as never[]
    );
    if (stage0ComplexRows.some((c) => c.is_active)) {
      throw new Error('ابتدا باید مرحله ۰ اجرا شده باشد (مجتمع‌های تکراری مرحله ۰ هنوز فعال هستند).');
    }

    // Prevent accidental double execution of Stage 1 unless rolled back
    const stage1ApplyMaxRows = await run<{ max_id: string | number | null }>(
      `SELECT MAX(id) AS max_id FROM audit_log WHERE batch_id = $1;`,
      [batchId]
    );
    const stage1RollbackMaxRows = await run<{ max_id: string | number | null }>(
      `
      SELECT MAX(id) AS max_id
      FROM audit_log
      WHERE entity = 'org_dedup_batch' AND entity_id = $1 AND action = 'org_dedup_rollback';
      `,
      [batchId]
    );
    if (Number(stage1ApplyMaxRows[0]?.max_id ?? 0) > Number(stage1RollbackMaxRows[0]?.max_id ?? 0)) {
      throw new Error(
        `مرحله ۱ قبلاً اجرا شده است. برای اجرای مجدد ابتدا batch_id «${batchId}» را بازگردانی کنید.`
      );
    }

    let auditRowsWritten = 0;
    const recordAudit = async (params: {
      entity: string;
      entityId: string;
      action: string;
      fieldName: string;
      beforeJson: Record<string, unknown> | null;
      afterJson: Record<string, unknown> | null;
      reason: string;
    }) => {
      await writeAuditEntry(run, { ...params, batchId });
      auditRowsWritten += 1;
    };

    const transferUnitJobsAndActivities = async (params: {
      sourceUnit: DbUnitRow;
      targetComplexId: string;
      targetUnitId: string;
      reason: string;
    }): Promise<{ jobsTransferred: number; rfrTransferred: number; activitiesTagged: number }> => {
      const unitJobs = await run<DbJobRow>(
        `
        SELECT id, complex_id, unit_id, title, is_active, merged_into_job_id, is_official, source
        FROM exposure_jobs
        WHERE unit_id = $1 AND is_active = TRUE
        ORDER BY id ASC;
        `,
        [params.sourceUnit.id]
      );
      const jobIds = unitJobs.map((j) => j.id);
      const rfrCount = await countRfrForJobs(run, jobIds);
      let activitiesTagged = 0;

      for (const job of unitJobs) {
        const complexChanged = job.complex_id !== params.targetComplexId;
        const unitChanged = job.unit_id !== params.targetUnitId;
        if (complexChanged || unitChanged) {
          await run(
            `
            UPDATE exposure_jobs
            SET complex_id = $2, unit_id = $3, updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [job.id, params.targetComplexId, params.targetUnitId]
          );
          if (complexChanged) {
            await recordAudit({
              entity: 'exposure_jobs',
              entityId: job.id,
              action: 'transfer_complex',
              fieldName: 'complex_id',
              beforeJson: { value: job.complex_id },
              afterJson: { value: params.targetComplexId },
              reason: params.reason,
            });
          }
          if (unitChanged) {
            await recordAudit({
              entity: 'exposure_jobs',
              entityId: job.id,
              action: 'transfer_unit',
              fieldName: 'unit_id',
              beforeJson: { value: job.unit_id },
              afterJson: { value: params.targetUnitId },
              reason: params.reason,
            });
          }
        }

        const actRows = await run<DbActivityRow>(
          `
          SELECT id, job_id, source_unit_name
          FROM exposure_job_activities
          WHERE job_id = $1
          ORDER BY id ASC;
          `,
          [job.id]
        );
        for (const act of actRows) {
          const nextSourceUnitName = act.source_unit_name || params.sourceUnit.name;
          if (act.source_unit_name !== nextSourceUnitName) {
            await run(
              `
              UPDATE exposure_job_activities
              SET source_unit_name = $2, updated_at = CURRENT_TIMESTAMP
              WHERE id = $1;
              `,
              [act.id, nextSourceUnitName]
            );
            await recordAudit({
              entity: 'exposure_job_activities',
              entityId: act.id,
              action: 'record_source_unit_name',
              fieldName: 'source_unit_name',
              beforeJson: { value: act.source_unit_name },
              afterJson: { value: nextSourceUnitName },
              reason: params.reason,
            });
            activitiesTagged += 1;
          }
        }
      }

      if (params.sourceUnit.id !== params.targetUnitId) {
        const unitScopedActions = await run<{ id: string; scope_id: string | null }>(
          `
          SELECT id, scope_id
          FROM corrective_actions
          WHERE scope_type = 'unit' AND scope_id = $1;
          `,
          [params.sourceUnit.id]
        );
        for (const ca of unitScopedActions) {
          await run(
            `UPDATE corrective_actions SET scope_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [ca.id, params.targetUnitId]
          );
          await recordAudit({
            entity: 'corrective_actions',
            entityId: ca.id,
            action: 'transfer_unit_scope',
            fieldName: 'scope_id',
            beforeJson: { value: ca.scope_id },
            afterJson: { value: params.targetUnitId },
            reason: params.reason,
          });
        }
      }

      return {
        jobsTransferred: unitJobs.length,
        rfrTransferred: rfrCount,
        activitiesTagged,
      };
    };

    const deactivateUnitAndRecordAlias = async (params: {
      sourceUnit: DbUnitRow;
      targetUnitId: string;
      reason: string;
    }) => {
      await run(
        `
        UPDATE exposure_units
        SET is_active = FALSE, merged_into_unit_id = $2, is_official = FALSE
        WHERE id = $1;
        `,
        [params.sourceUnit.id, params.targetUnitId]
      );
      await recordAudit({
        entity: 'exposure_units',
        entityId: params.sourceUnit.id,
        action: 'deactivate_merged_unit',
        fieldName: 'is_active',
        beforeJson: { value: params.sourceUnit.is_active },
        afterJson: { value: false },
        reason: params.reason,
      });
      await recordAudit({
        entity: 'exposure_units',
        entityId: params.sourceUnit.id,
        action: 'set_merged_into_unit',
        fieldName: 'merged_into_unit_id',
        beforeJson: { value: params.sourceUnit.merged_into_unit_id },
        afterJson: { value: params.targetUnitId },
        reason: params.reason,
      });
      if (params.sourceUnit.is_official) {
        await recordAudit({
          entity: 'exposure_units',
          entityId: params.sourceUnit.id,
          action: 'mark_non_official',
          fieldName: 'is_official',
          beforeJson: { value: params.sourceUnit.is_official },
          afterJson: { value: false },
          reason: params.reason,
        });
      }

      await run(
        `
        INSERT INTO unit_alias (unit_id, alias_name, source_complex_id, source, batch_id)
        VALUES ($1, $2, $3, 'شناسنامه', $4)
        ON CONFLICT (unit_id, alias_name) DO NOTHING;
        `,
        [params.targetUnitId, params.sourceUnit.name, params.sourceUnit.complex_id, batchId]
      );
    };

    const mergeJobIntoTargetJob = async (params: {
      sourceJobId: string;
      targetJobId: string;
      sourceUnitNameFallback: string;
      reason: string;
    }): Promise<Stage1PaintJobMergeItem> => {
      const srcRows = await run<DbJobRow & { worker_count: number; profile_headcount: number | null; headcount_source: string | null }>(
        `
        SELECT id, complex_id, unit_id, title, is_active, merged_into_job_id, is_official, source, worker_count, profile_headcount, headcount_source
        FROM exposure_jobs
        WHERE id = $1;
        `,
        [params.sourceJobId]
      );
      const dstRows = await run<DbJobRow & { worker_count: number; profile_headcount: number | null; headcount_source: string | null }>(
        `
        SELECT id, complex_id, unit_id, title, is_active, merged_into_job_id, is_official, source, worker_count, profile_headcount, headcount_source
        FROM exposure_jobs
        WHERE id = $1;
        `,
        [params.targetJobId]
      );
      const srcJob = srcRows[0];
      const dstJob = dstRows[0];
      if (!srcJob || !dstJob) {
        throw new Error(`شغل مبدأ یا مقصد یافت نشد (${params.sourceJobId} -> ${params.targetJobId}).`);
      }
      if (!srcJob.is_active || !dstJob.is_active) {
        throw new Error(`شغل مبدأ یا مقصد فعال نیست (${params.sourceJobId} -> ${params.targetJobId}).`);
      }

      // 1. Move activities (keeping source_unit_name)
      const actRows = await run<DbActivityRow>(
        `
        SELECT id, job_id, source_unit_name
        FROM exposure_job_activities
        WHERE job_id = $1
        ORDER BY id ASC;
        `,
        [srcJob.id]
      );
      for (const act of actRows) {
        const nextSourceUnitName = act.source_unit_name || params.sourceUnitNameFallback;
        await run(
          `
          UPDATE exposure_job_activities
          SET job_id = $2, source_unit_name = $3, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [act.id, dstJob.id, nextSourceUnitName]
        );
        await recordAudit({
          entity: 'exposure_job_activities',
          entityId: act.id,
          action: 'transfer_job_activity',
          fieldName: 'job_id',
          beforeJson: { value: act.job_id },
          afterJson: { value: dstJob.id },
          reason: params.reason,
        });
        if (act.source_unit_name !== nextSourceUnitName) {
          await recordAudit({
            entity: 'exposure_job_activities',
            entityId: act.id,
            action: 'record_source_unit_name',
            fieldName: 'source_unit_name',
            beforeJson: { value: act.source_unit_name },
            afterJson: { value: nextSourceUnitName },
            reason: params.reason,
          });
        }
      }

      // 2. Move activity exposures
      const expRows = await run<{ id: string; job_id: string }>(
        `
        SELECT id, job_id
        FROM exposure_activity_exposures
        WHERE job_id = $1
        ORDER BY id ASC;
        `,
        [srcJob.id]
      );
      for (const exp of expRows) {
        await run(
          `
          UPDATE exposure_activity_exposures
          SET job_id = $2, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [exp.id, dstJob.id]
        );
        await recordAudit({
          entity: 'exposure_activity_exposures',
          entityId: exp.id,
          action: 'transfer_activity_exposure_job',
          fieldName: 'job_id',
          beforeJson: { value: exp.job_id },
          afterJson: { value: dstJob.id },
          reason: params.reason,
        });
      }

      // 3. Move risk_assessments (version-safe against uq_risk_assessments_job_version)
      const targetMaxVerRows = await run<{ max_ver: number | null }>(
        `SELECT MAX(version)::int AS max_ver FROM risk_assessments WHERE job_id = $1;`,
        [dstJob.id]
      );
      let nextVersion = Number(targetMaxVerRows[0]?.max_ver ?? 0);

      const raRows = await run<{ id: number; job_id: string; version: number }>(
        `
        SELECT id, job_id, version
        FROM risk_assessments
        WHERE job_id = $1
        ORDER BY version ASC, id ASC;
        `,
        [srcJob.id]
      );
      let rfrMoved = 0;
      for (const ra of raRows) {
        const rfrCntRows = await run<{ cnt: string | number }>(
          `SELECT COUNT(*) AS cnt FROM risk_factor_results WHERE assessment_id = $1;`,
          [ra.id]
        );
        rfrMoved += Number(rfrCntRows[0]?.cnt ?? 0);

        const targetVersion = nextVersion === 0 ? ra.version : nextVersion + 1;
        nextVersion = targetVersion;

        await run(
          `
          UPDATE risk_assessments
          SET job_id = $2, version = $3
          WHERE id = $1;
          `,
          [ra.id, dstJob.id, targetVersion]
        );
        // Log version change BEFORE job_id change so DESC rollback restores job_id first, then version
        if (targetVersion !== ra.version) {
          await recordAudit({
            entity: 'risk_assessments',
            entityId: String(ra.id),
            action: 'renumber_assessment_version_on_merge',
            fieldName: 'version',
            beforeJson: { value: ra.version },
            afterJson: { value: targetVersion },
            reason: params.reason,
          });
        }
        await recordAudit({
          entity: 'risk_assessments',
          entityId: String(ra.id),
          action: 'transfer_assessment_job',
          fieldName: 'job_id',
          beforeJson: { value: ra.job_id },
          afterJson: { value: dstJob.id },
          reason: params.reason,
        });
      }

      // 4. Move job-level corrective actions & action_risk_link references
      const jobCaRows = await run<{ id: string; job_id: string | null; scope_type: string; scope_id: string | null }>(
        `
        SELECT id, job_id, scope_type, scope_id
        FROM corrective_actions
        WHERE job_id = $1 OR (scope_type = 'job' AND scope_id = $1)
        ORDER BY id ASC;
        `,
        [srcJob.id]
      );
      for (const ca of jobCaRows) {
        if (ca.job_id === srcJob.id) {
          await run(
            `UPDATE corrective_actions SET job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [ca.id, dstJob.id]
          );
          await recordAudit({
            entity: 'corrective_actions',
            entityId: ca.id,
            action: 'transfer_action_job',
            fieldName: 'job_id',
            beforeJson: { value: ca.job_id },
            afterJson: { value: dstJob.id },
            reason: params.reason,
          });
        }
        if (ca.scope_type === 'job' && ca.scope_id === srcJob.id) {
          await run(
            `UPDATE corrective_actions SET scope_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [ca.id, dstJob.id]
          );
          await recordAudit({
            entity: 'corrective_actions',
            entityId: ca.id,
            action: 'transfer_action_job_scope',
            fieldName: 'scope_id',
            beforeJson: { value: ca.scope_id },
            afterJson: { value: dstJob.id },
            reason: params.reason,
          });
        }
      }

      const arlRows = await run<{ id: number; job_id: string | null }>(
        `SELECT id, job_id FROM action_risk_link WHERE job_id = $1 ORDER BY id ASC;`,
        [srcJob.id]
      );
      for (const arl of arlRows) {
        await run(`UPDATE action_risk_link SET job_id = $2 WHERE id = $1;`, [arl.id, dstJob.id]);
        await recordAudit({
          entity: 'action_risk_link',
          entityId: String(arl.id),
          action: 'transfer_action_link_job',
          fieldName: 'job_id',
          beforeJson: { value: arl.job_id },
          afterJson: { value: dstJob.id },
          reason: params.reason,
        });
      }

      // 5. Preserve source profile headcount on target job if empty
      if (dstJob.profile_headcount === null && srcJob.worker_count !== null) {
        await run(
          `
          UPDATE exposure_jobs
          SET profile_headcount = $2, headcount_source = COALESCE(headcount_source, 'شناسنامه'), updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [dstJob.id, Number(srcJob.worker_count)]
        );
        await recordAudit({
          entity: 'exposure_jobs',
          entityId: dstJob.id,
          action: 'record_profile_headcount',
          fieldName: 'profile_headcount',
          beforeJson: { value: dstJob.profile_headcount },
          afterJson: { value: Number(srcJob.worker_count) },
          reason: params.reason,
        });
        if (!dstJob.headcount_source) {
          await recordAudit({
            entity: 'exposure_jobs',
            entityId: dstJob.id,
            action: 'record_headcount_source',
            fieldName: 'headcount_source',
            beforeJson: { value: dstJob.headcount_source },
            afterJson: { value: 'شناسنامه' },
            reason: params.reason,
          });
        }
      }

      // 6. Soft-deactivate source job + write job_alias
      await run(
        `
        UPDATE exposure_jobs
        SET is_active = FALSE, merged_into_job_id = $2, is_official = FALSE, updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [srcJob.id, dstJob.id]
      );
      await recordAudit({
        entity: 'exposure_jobs',
        entityId: srcJob.id,
        action: 'deactivate_merged_job',
        fieldName: 'is_active',
        beforeJson: { value: srcJob.is_active },
        afterJson: { value: false },
        reason: params.reason,
      });
      await recordAudit({
        entity: 'exposure_jobs',
        entityId: srcJob.id,
        action: 'set_merged_into_job',
        fieldName: 'merged_into_job_id',
        beforeJson: { value: srcJob.merged_into_job_id },
        afterJson: { value: dstJob.id },
        reason: params.reason,
      });
      if (srcJob.is_official) {
        await recordAudit({
          entity: 'exposure_jobs',
          entityId: srcJob.id,
          action: 'mark_non_official',
          fieldName: 'is_official',
          beforeJson: { value: srcJob.is_official },
          afterJson: { value: false },
          reason: params.reason,
        });
      }

      await run(
        `
        INSERT INTO job_alias (job_id, alias_title, source_unit_id, source, batch_id)
        VALUES ($1, $2, $3, 'شناسنامه', $4)
        ON CONFLICT (job_id, alias_title) DO NOTHING;
        `,
        [dstJob.id, srcJob.title, srcJob.unit_id, batchId]
      );

      return {
        sourceJobId: srcJob.id,
        sourceJobTitle: srcJob.title,
        targetJobId: dstJob.id,
        targetJobTitle: dstJob.title,
        activitiesMoved: actRows.length,
        exposuresMoved: expRows.length,
        assessmentsMoved: raRows.length,
        rfrMoved,
      };
    };

    // =========================================================================
    // DECISION 1: Approve 7 'پیش‌فرض' warehouse rows in unit_mapping_review_queue
    // =========================================================================
    const defaultQueueRows = await run<{
      id: number;
      source_unit_id: string;
      source_unit_name: string;
      suggested_unit_id: string | null;
      jobs_count: number;
      rfr_count: number;
      status: string;
      resolved_unit_id: string | null;
      resolved_by: string | null;
      resolved_at: string | Date | null;
    }>(
      `
      SELECT id, source_unit_id, source_unit_name, suggested_unit_id, jobs_count, rfr_count,
             status, resolved_unit_id, resolved_by, resolved_at
      FROM unit_mapping_review_queue
      WHERE review_tag = 'پیش‌فرض' AND status = 'pending'
      ORDER BY id ASC;
      `
    );
    if (defaultQueueRows.length !== 7) {
      throw new Error(
        `انتظار می‌رفت ۷ ردیف «پیش‌فرض» در صف بررسی موجود باشد، اما ${defaultQueueRows.length} ردیف یافت شد.`
      );
    }

    const approvedWarehouseQueueRows: Stage1ExecutionReport['approvedWarehouseQueueRows'] = [];
    for (const q of defaultQueueRows) {
      const targetUnitId = q.suggested_unit_id || STAGE0_HQ_WAREHOUSE_UNIT_ID;
      await run(
        `
        UPDATE unit_mapping_review_queue
        SET status = 'approved',
            resolved_unit_id = $2,
            resolved_by = 'expert',
            resolved_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [q.id, targetUnitId]
      );
      await recordAudit({
        entity: 'unit_mapping_review_queue',
        entityId: String(q.id),
        action: 'approve_queue_mapping',
        fieldName: 'status',
        beforeJson: {
          status: q.status,
          resolved_unit_id: q.resolved_unit_id,
          resolved_by: q.resolved_by,
          resolved_at: q.resolved_at ? String(q.resolved_at) : null,
        },
        afterJson: {
          status: 'approved',
          resolved_unit_id: targetUnitId,
          resolved_by: 'expert',
        },
        reason: `تأیید کارشناس برای واحد انبارها «${q.source_unit_name}» به «ادارات ستادی / عملیات کالا و انبار» (${targetUnitId})؛ خروج از صف بررسی (ادغام مشاغل در مرحله ۲)`,
      });
      approvedWarehouseQueueRows.push({
        queueId: Number(q.id),
        sourceUnitId: q.source_unit_id,
        sourceUnitName: q.source_unit_name,
        resolvedUnitId: targetUnitId,
        jobsCount: Number(q.jobs_count),
        rfrCount: Number(q.rfr_count),
      });
    }

    // =========================================================================
    // DECISION 2: Paint Workshop Option A (گزینه‌ی الف)
    // Merge 3 jobs from UNT-SRV-BLAST-STAGE0 -> official jobs in CMP-SPT / UNT-SPT-017
    // =========================================================================
    const blastSrcUnitRows = await run<DbUnitRow>(
      `
      SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source
      FROM exposure_units
      WHERE id = $1;
      `,
      [STAGE0_SRV_BLAST_UNIT_ID]
    );
    const blastDstUnitRows = await run<DbUnitRow>(
      `
      SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source
      FROM exposure_units
      WHERE id = $1 AND is_active = TRUE;
      `,
      [STAGE0_SPT_BLAST_UNIT_ID]
    );
    const blastSrcUnit = blastSrcUnitRows[0];
    const blastDstUnit = blastDstUnitRows[0];
    if (!blastSrcUnit || !blastSrcUnit.is_active) {
      throw new Error(`واحد کارگاه رنگ «${STAGE0_SRV_BLAST_UNIT_ID}» یافت نشد یا فعال نیست.`);
    }
    if (!blastDstUnit) {
      throw new Error(`واحد رسمی مقصد «${STAGE0_SPT_BLAST_UNIT_ID}» (رنگ و سند پلاست) فعال نیست.`);
    }
    const sptComplexRows = await run<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE id = $1 AND is_active = TRUE;`,
      [blastDstUnit.complex_id]
    );

    const mergedPaintJobs: Stage1PaintJobMergeItem[] = [];
    for (const pair of STAGE1_PAINT_JOB_MERGE_PAIRS) {
      const mergedItem = await mergeJobIntoTargetJob({
        sourceJobId: pair.sourceJobId,
        targetJobId: pair.targetJobId,
        sourceUnitNameFallback: blastSrcUnit.name,
        reason: `تصمیم کارشناس (گزینه‌ی الف کارگاه رنگ): ادغام «${pair.sourceTitleExpected}» (${pair.sourceJobId}) از «${blastSrcUnit.name}» در شغل رسمی «${pair.targetTitleExpected}» (${pair.targetJobId}) در «پشتیبانی تعمیرات / رنگ و سند پلاست»`,
      });
      mergedPaintJobs.push(mergedItem);
    }

    await deactivateUnitAndRecordAlias({
      sourceUnit: blastSrcUnit,
      targetUnitId: blastDstUnit.id,
      reason: `تصمیم کارشناس (گزینه‌ی الف کارگاه رنگ): غیرفعال‌سازی واحد «${blastSrcUnit.name}» پس از انتقال هر ۳ شغل به «${blastDstUnit.name}» و حفظ source_unit_name روی فعالیت‌ها`,
    });

    // =========================================================================
    // DECISION 3: Stage 1 Unit Mapping (ONLY Categories الف and ب)
    // =========================================================================
    const activeComplexes = await run<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE is_active = TRUE ORDER BY id;`
    );
    const complexNameById = new Map(activeComplexes.map((c) => [c.id, c.name]));

    const activeUnits = await run<DbUnitRow>(
      `
      SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source
      FROM exposure_units
      WHERE is_active = TRUE
      ORDER BY complex_id, id;
      `
    );

    // Official units are units that hold at least one active official job (matched in org_summary_assessment)
    const officialUnitRows = await run<{ unit_id: string }>(
      `
      SELECT DISTINCT j.unit_id
      FROM exposure_jobs j
      INNER JOIN org_summary_assessment osa ON osa.matched_job_id = j.id
      WHERE j.is_active = TRUE;
      `
    );
    const officialUnitIdSet = new Set(officialUnitRows.map((r) => r.unit_id));

    const officialUnitsByComplex = new Map<string, DbUnitRow[]>();
    for (const u of activeUnits) {
      if (!officialUnitIdSet.has(u.id)) continue;
      const arr = officialUnitsByComplex.get(u.complex_id) ?? [];
      arr.push(u);
      officialUnitsByComplex.set(u.complex_id, arr);
    }

    const nonOfficialActiveUnits = activeUnits.filter((u) => !officialUnitIdSet.has(u.id));

    const unitMerges: Stage1UnitMergeItem[] = [];
    let categoryACount = 0;
    let categoryBCount = 0;
    let categoryCMultiCandidateQueuedCount = 0;
    let categoryCCrossComplexQueuedCount = 0;
    let categoryCCrossComplexAlreadyQueuedCount = 0;

    for (const srcUnit of nonOfficialActiveUnits) {
      const complexName = complexNameById.get(srcUnit.complex_id) ?? srcUnit.complex_id;
      const complexOfficials = officialUnitsByComplex.get(srcUnit.complex_id) ?? [];

      // 1) Category الف: Same-complex normalized/token-sorted exact textual match
      const srcNormKey = normalizeUnitKey(srcUnit.name);
      const srcCompact = srcNormKey.replace(/\s+/g, '');
      const srcSorted = srcNormKey.split(' ').filter(Boolean).sort().join('|');
      const textualTarget = complexOfficials.find((ou) => {
        const ouNorm = normalizeUnitKey(ou.name);
        if (ouNorm === srcNormKey || ouNorm.replace(/\s+/g, '') === srcCompact) return true;
        const ouSorted = ouNorm.split(' ').filter(Boolean).sort().join('|');
        return srcSorted.length > 0 && ouSorted === srcSorted;
      });

      if (textualTarget) {
        const reason = `مرحله ۱ (واحد دسته‌ی الف - متنی/نرمال‌شده): ادغام «${srcUnit.name}» در واحد رسمی «${textualTarget.name}» (${complexName}) بدون ادغام مشاغل`;
        const stats = await transferUnitJobsAndActivities({
          sourceUnit: srcUnit,
          targetComplexId: srcUnit.complex_id,
          targetUnitId: textualTarget.id,
          reason,
        });
        await deactivateUnitAndRecordAlias({
          sourceUnit: srcUnit,
          targetUnitId: textualTarget.id,
          reason,
        });
        unitMerges.push({
          category: 'الف',
          complexId: srcUnit.complex_id,
          complexName,
          sourceUnitId: srcUnit.id,
          sourceUnitName: srcUnit.name,
          targetUnitId: textualTarget.id,
          targetUnitName: textualTarget.name,
          method: 'normalized_unit_match',
          jobsTransferred: stats.jobsTransferred,
          rfrTransferred: stats.rfrTransferred,
          activitiesTagged: stats.activitiesTagged,
        });
        categoryACount += 1;
        continue;
      }

      // 2) Category ب: Same-complex single-target semantic match
      const semanticRule = STAGE1_EXPLICIT_SEMANTIC_UNIT_RULES.find(
        (r) => r.complexId === srcUnit.complex_id && r.unitName === srcUnit.name
      );
      if (semanticRule) {
        const semanticTarget = complexOfficials.find((ou) => ou.name === semanticRule.targetUnitName);
        if (!semanticTarget) {
          throw new Error(
            `واحد رسمی مقصد «${semanticRule.targetUnitName}» در مجتمع «${complexName}» یافت نشد.`
          );
        }
        const reason = `مرحله ۱ (واحد دسته‌ی ب - محتوایی هم‌مجتمع با مقصد یکتا): ادغام «${srcUnit.name}» در واحد رسمی «${semanticTarget.name}» (${complexName}) بدون ادغام مشاغل`;
        const stats = await transferUnitJobsAndActivities({
          sourceUnit: srcUnit,
          targetComplexId: srcUnit.complex_id,
          targetUnitId: semanticTarget.id,
          reason,
        });
        await deactivateUnitAndRecordAlias({
          sourceUnit: srcUnit,
          targetUnitId: semanticTarget.id,
          reason,
        });
        unitMerges.push({
          category: 'ب',
          complexId: srcUnit.complex_id,
          complexName,
          sourceUnitId: srcUnit.id,
          sourceUnitName: srcUnit.name,
          targetUnitId: semanticTarget.id,
          targetUnitName: semanticTarget.name,
          method: semanticRule.method,
          jobsTransferred: stats.jobsTransferred,
          rfrTransferred: stats.rfrTransferred,
          activitiesTagged: stats.activitiesTagged,
        });
        categoryBCount += 1;
        continue;
      }

      // 3) Category ج: Multi-candidate or cross-complex -> DO NOT MERGE, ensure queued for review
      const jobCountRows = await run<{ cnt: string | number }>(
        `SELECT COUNT(*) AS cnt FROM exposure_jobs WHERE unit_id = $1 AND is_active = TRUE;`,
        [srcUnit.id]
      );
      const jobsInUnit = await run<{ id: string }>(
        `SELECT id FROM exposure_jobs WHERE unit_id = $1 AND is_active = TRUE;`,
        [srcUnit.id]
      );
      const rfrInUnit = await countRfrForJobs(
        run,
        jobsInUnit.map((j) => j.id)
      );

      // Check if already pending in unit_mapping_review_queue (e.g. #98 & #100 from Stage 0)
      const existingPendingQueue = await run<{ id: number }>(
        `
        SELECT id
        FROM unit_mapping_review_queue
        WHERE source_unit_id = $1 AND status = 'pending'
        LIMIT 1;
        `,
        [srcUnit.id]
      );
      if (existingPendingQueue.length > 0) {
        categoryCCrossComplexAlreadyQueuedCount += 1;
        continue;
      }

      const multiRule = STAGE1_MULTI_CANDIDATE_RULES.find(
        (r) => r.complexId === srcUnit.complex_id && r.unitName === srcUnit.name
      );
      if (multiRule) {
        const suggestedUnit = complexOfficials.find((ou) => ou.name === multiRule.suggestedTargetName) ?? null;
        const reason = `دسته‌ی ج (چندکاندیدایی؛ در مرحله ۱ ادغام نشد): کاندیداهای رسمی = ${multiRule.candidates.join(' | ')}`;
        await run(
          `
          INSERT INTO unit_mapping_review_queue (
            source_complex_id, source_complex_name, source_unit_id, source_unit_name,
            target_complex_id, target_complex_name, suggested_unit_id, suggested_unit_name,
            jobs_count, rfr_count, review_tag, reason, status, batch_id
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'چندکاندیدایی', $11, 'pending', $12);
          `,
          [
            srcUnit.complex_id,
            complexName,
            srcUnit.id,
            srcUnit.name,
            srcUnit.complex_id,
            complexName,
            suggestedUnit?.id ?? null,
            suggestedUnit?.name ?? multiRule.suggestedTargetName,
            Number(jobCountRows[0]?.cnt ?? 0),
            rfrInUnit,
            reason,
            batchId,
          ]
        );
        categoryCMultiCandidateQueuedCount += 1;
        continue;
      }

      // Cross-complex unit not yet queued (e.g. #97 CMP-HQ / UNT-MXBK4TZZ-941 "برنامه ریزی- اداره تغذیه")
      const srvServicesRows = await run<{ id: string; complex_id: string; name: string }>(
        `
        SELECT id, complex_id, name
        FROM exposure_units
        WHERE complex_id = 'CMP-SRV' AND name = 'خدمات و پشتیبانی' AND is_active = TRUE
        LIMIT 1;
        `
      );
      const suggestedCross = srvServicesRows[0] ?? null;
      const reason = `دسته‌ی ج (بین‌مجتمعی؛ در مرحله ۱ ادغام نشد): واحد «${srcUnit.name}» در «${complexName}»؛ شغل‌های آن با «پشتیبانی خدمات / خدمات و پشتیبانی» (یا «رستوران») هم‌پوشانی دارند و نیازمند تأیید کارشناس است`;
      await run(
        `
        INSERT INTO unit_mapping_review_queue (
          source_complex_id, source_complex_name, source_unit_id, source_unit_name,
          target_complex_id, target_complex_name, suggested_unit_id, suggested_unit_name,
          jobs_count, rfr_count, review_tag, reason, status, batch_id
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'بین‌مجتمعی', $11, 'pending', $12);
        `,
        [
          srcUnit.complex_id,
          complexName,
          srcUnit.id,
          srcUnit.name,
          suggestedCross ? suggestedCross.complex_id : null,
          suggestedCross ? (complexNameById.get(suggestedCross.complex_id) ?? 'پشتیبانی خدمات') : null,
          suggestedCross?.id ?? null,
          suggestedCross?.name ?? null,
          Number(jobCountRows[0]?.cnt ?? 0),
          rfrInUnit,
          reason,
          batchId,
        ]
      );
      categoryCCrossComplexQueuedCount += 1;
    }

    const afterCounts = await loadActiveCountsSnapshot(run);
    if (afterCounts.riskFactorResults !== beforeCounts.riskFactorResults) {
      throw new Error(
        `عدم تطابق تعداد risk_factor_results پس از مرحله ۱: قبل=${beforeCounts.riskFactorResults}, بعد=${afterCounts.riskFactorResults}`
      );
    }

    const pendingQueueRows = await run<{
      id: number;
      source_complex_id: string | null;
      source_complex_name: string | null;
      source_unit_id: string;
      source_unit_name: string;
      target_complex_id: string | null;
      target_complex_name: string | null;
      suggested_unit_id: string | null;
      suggested_unit_name: string | null;
      jobs_count: number;
      rfr_count: number;
      review_tag: string;
      reason: string;
      status: string;
    }>(
      `
      SELECT
        id, source_complex_id, source_complex_name, source_unit_id, source_unit_name,
        target_complex_id, target_complex_name, suggested_unit_id, suggested_unit_name,
        jobs_count, rfr_count, review_tag, reason, status
      FROM unit_mapping_review_queue
      WHERE status = 'pending'
      ORDER BY id ASC;
      `
    );

    report = {
      batchId,
      executedAt,
      transactionAtomic: true,
      auditRowsWritten,
      beforeCounts,
      afterCounts,
      approvedWarehouseQueueRows,
      paintWorkshopMerge: {
        sourceUnitId: blastSrcUnit.id,
        sourceUnitName: blastSrcUnit.name,
        targetUnitId: blastDstUnit.id,
        targetUnitName: blastDstUnit.name,
        targetComplexId: blastDstUnit.complex_id,
        targetComplexName: sptComplexRows[0]?.name || 'پشتیبانی تعمیرات',
        mergedJobs: mergedPaintJobs,
      },
      unitMerges,
      summaryByCategory: {
        alreadyResolvedCount: 20, // #15,19,25..31 (9 Stage 0 HQ) + #16..18,20..24 (8 WH) + #84,88,89 (3 Paint)
        categoryACount,
        categoryBCount,
        categoryCMultiCandidateQueuedCount,
        categoryCCrossComplexQueuedCount,
        categoryCCrossComplexAlreadyQueuedCount,
      },
      pendingQueueRows: pendingQueueRows.map((q) => ({
        id: Number(q.id),
        sourceComplexId: q.source_complex_id,
        sourceComplexName: q.source_complex_name,
        sourceUnitId: q.source_unit_id,
        sourceUnitName: q.source_unit_name,
        targetComplexId: q.target_complex_id,
        targetComplexName: q.target_complex_name,
        suggestedUnitId: q.suggested_unit_id,
        suggestedUnitName: q.suggested_unit_name,
        jobsCount: Number(q.jobs_count),
        rfrCount: Number(q.rfr_count),
        reviewTag: q.review_tag,
        reason: q.reason,
        status: q.status,
      })),
    };
  });

  if (shouldSyncLocalDb) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }
  await checkpointDatabase();
  invalidateHomeSummaryCache();
  return report;
}

export async function rollbackOrgDeduplicationBatchById(
  batchId: string,
  options?: { syncLocalDb?: boolean }
): Promise<OrgDedupRollbackReport> {
  const cleanBatchId = String(batchId || '').trim();
  if (!cleanBatchId) {
    throw new Error('شناسه batch_id برای بازگردانی الزامی است.');
  }
  const shouldSyncLocalDb = options?.syncLocalDb !== false;

  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  let result!: OrgDedupRollbackReport;

  await withDbTransaction(async (run) => {
    const applyMaxRows = await run<{ max_id: string | number | null }>(
      `
      SELECT MAX(id) AS max_id
      FROM audit_log
      WHERE batch_id = $1;
      `,
      [cleanBatchId]
    );
    const applyMaxId = Number(applyMaxRows[0]?.max_id ?? 0);
    if (!applyMaxId) {
      throw new Error(`هیچ رکوردی برای batch_id «${cleanBatchId}» در audit_log یافت نشد.`);
    }

    const rollbackMarkerRows = await run<{ max_id: string | number | null }>(
      `
      SELECT MAX(id) AS max_id
      FROM audit_log
      WHERE entity = 'org_dedup_batch'
        AND entity_id = $1
        AND action = 'org_dedup_rollback';
      `,
      [cleanBatchId]
    );
    const rollbackMaxId = Number(rollbackMarkerRows[0]?.max_id ?? 0);

    if (rollbackMaxId > applyMaxId) {
      const afterCounts = await loadActiveCountsSnapshot(run);
      result = {
        batchId: cleanBatchId,
        alreadyRolledBack: true,
        restoredAuditEntries: 0,
        deletedQueueRows: 0,
        deletedAliasRows: 0,
        afterCounts,
      };
      return;
    }

    const auditRows = await run<{
      id: number;
      entity: string;
      entity_id: string;
      action: string;
      field_name: string | null;
      before_json: Record<string, unknown> | null;
      after_json: Record<string, unknown> | null;
    }>(
      `
      SELECT id, entity, entity_id, action, field_name, before_json, after_json
      FROM audit_log
      WHERE batch_id = $1
      ORDER BY id DESC;
      `,
      [cleanBatchId]
    );

    const createdUnitsToDelete: string[] = [];
    let restoredAuditEntries = 0;

    for (const entry of auditRows) {
      if (entry.action === 'create' && entry.entity === 'exposure_units') {
        createdUnitsToDelete.push(entry.entity_id);
        restoredAuditEntries += 1;
        continue;
      }

      if (!entry.before_json) continue;
      const prevValue = entry.before_json.value ?? null;
      const field = entry.field_name;

      if (entry.entity === 'exposure_complexes') {
        if (field === 'is_active') {
          await run(`UPDATE exposure_complexes SET is_active = $2 WHERE id = $1;`, [
            entry.entity_id,
            Boolean(prevValue),
          ]);
        } else if (field === 'merged_into_complex_id') {
          await run(`UPDATE exposure_complexes SET merged_into_complex_id = $2 WHERE id = $1;`, [
            entry.entity_id,
            prevValue as string | null,
          ]);
        } else if (field === 'is_official') {
          await run(`UPDATE exposure_complexes SET is_official = $2 WHERE id = $1;`, [
            entry.entity_id,
            Boolean(prevValue),
          ]);
        }
        restoredAuditEntries += 1;
      } else if (entry.entity === 'exposure_units') {
        if (field === 'is_active') {
          await run(`UPDATE exposure_units SET is_active = $2 WHERE id = $1;`, [
            entry.entity_id,
            Boolean(prevValue),
          ]);
        } else if (field === 'merged_into_unit_id') {
          await run(`UPDATE exposure_units SET merged_into_unit_id = $2 WHERE id = $1;`, [
            entry.entity_id,
            prevValue as string | null,
          ]);
        } else if (field === 'is_official') {
          await run(`UPDATE exposure_units SET is_official = $2 WHERE id = $1;`, [
            entry.entity_id,
            Boolean(prevValue),
          ]);
        } else if (field === 'complex_id') {
          await run(`UPDATE exposure_units SET complex_id = $2 WHERE id = $1;`, [
            entry.entity_id,
            String(prevValue),
          ]);
        } else if (field === 'source') {
          await run(`UPDATE exposure_units SET source = $2 WHERE id = $1;`, [
            entry.entity_id,
            String(prevValue),
          ]);
        }
        restoredAuditEntries += 1;
      } else if (entry.entity === 'exposure_jobs') {
        if (field === 'complex_id') {
          await run(`UPDATE exposure_jobs SET complex_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            String(prevValue),
          ]);
        } else if (field === 'unit_id') {
          await run(`UPDATE exposure_jobs SET unit_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            String(prevValue),
          ]);
        } else if (field === 'is_active') {
          await run(`UPDATE exposure_jobs SET is_active = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            Boolean(prevValue),
          ]);
        } else if (field === 'merged_into_job_id') {
          await run(`UPDATE exposure_jobs SET merged_into_job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            prevValue as string | null,
          ]);
        } else if (field === 'is_official') {
          await run(`UPDATE exposure_jobs SET is_official = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            Boolean(prevValue),
          ]);
        } else if (field === 'profile_headcount') {
          await run(`UPDATE exposure_jobs SET profile_headcount = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            prevValue === null ? null : Number(prevValue),
          ]);
        } else if (field === 'headcount_source') {
          await run(`UPDATE exposure_jobs SET headcount_source = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            prevValue as string | null,
          ]);
        }
        restoredAuditEntries += 1;
      } else if (entry.entity === 'exposure_job_activities') {
        if (field === 'job_id') {
          await run(
            `UPDATE exposure_job_activities SET job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [entry.entity_id, String(prevValue)]
          );
          restoredAuditEntries += 1;
        } else if (field === 'source_unit_name') {
          await run(
            `UPDATE exposure_job_activities SET source_unit_name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [entry.entity_id, prevValue as string | null]
          );
          restoredAuditEntries += 1;
        }
      } else if (entry.entity === 'exposure_activity_exposures' && field === 'job_id') {
        await run(
          `UPDATE exposure_activity_exposures SET job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [entry.entity_id, String(prevValue)]
        );
        restoredAuditEntries += 1;
      } else if (entry.entity === 'risk_assessments') {
        if (field === 'job_id') {
          await run(
            `UPDATE risk_assessments SET job_id = $2 WHERE id = $1;`,
            [Number(entry.entity_id), String(prevValue)]
          );
          restoredAuditEntries += 1;
        } else if (field === 'version') {
          await run(
            `UPDATE risk_assessments SET version = $2 WHERE id = $1;`,
            [Number(entry.entity_id), Number(prevValue)]
          );
          restoredAuditEntries += 1;
        }
      } else if (entry.entity === 'corrective_actions') {
        if (field === 'scope_id') {
          await run(
            `UPDATE corrective_actions SET scope_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [entry.entity_id, prevValue as string | null]
          );
          restoredAuditEntries += 1;
        } else if (field === 'job_id') {
          await run(
            `UPDATE corrective_actions SET job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [entry.entity_id, prevValue as string | null]
          );
          restoredAuditEntries += 1;
        }
      } else if (entry.entity === 'action_risk_link' && field === 'job_id') {
        await run(
          `UPDATE action_risk_link SET job_id = $2 WHERE id = $1;`,
          [Number(entry.entity_id), prevValue as string | null]
        );
        restoredAuditEntries += 1;
      } else if (entry.entity === 'unit_mapping_review_queue' && entry.action === 'approve_queue_mapping') {
        await run(
          `
          UPDATE unit_mapping_review_queue
          SET status = $2,
              resolved_unit_id = $3,
              resolved_by = $4,
              resolved_at = $5::timestamptz,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            Number(entry.entity_id),
            String(entry.before_json.status ?? 'pending'),
            (entry.before_json.resolved_unit_id as string | null) ?? null,
            (entry.before_json.resolved_by as string | null) ?? null,
            (entry.before_json.resolved_at as string | null) ?? null,
          ]
        );
        restoredAuditEntries += 1;
      }
    }

    const delUnitQ = await run<{ id: number }>(
      `DELETE FROM unit_mapping_review_queue WHERE batch_id = $1 RETURNING id;`,
      [cleanBatchId]
    );
    const delJobQ = await run<{ id: number }>(
      `DELETE FROM job_matching_review_queue WHERE batch_id = $1 RETURNING id;`,
      [cleanBatchId]
    );
    const delComplexAlias = await run<{ id: number }>(
      `DELETE FROM complex_alias WHERE batch_id = $1 RETURNING id;`,
      [cleanBatchId]
    );
    const delUnitAlias = await run<{ id: number }>(
      `DELETE FROM unit_alias WHERE batch_id = $1 RETURNING id;`,
      [cleanBatchId]
    );
    const delJobAlias = await run<{ id: number }>(
      `DELETE FROM job_alias WHERE batch_id = $1 RETURNING id;`,
      [cleanBatchId]
    );

    // Delete units created by this batch after jobs/aliases/queues referencing them were restored/deleted
    for (const unitId of createdUnitsToDelete) {
      await run(`DELETE FROM exposure_units WHERE id = $1;`, [unitId]);
    }

    await writeAuditEntry(run, {
      entity: 'org_dedup_batch',
      entityId: cleanBatchId,
      action: 'org_dedup_rollback',
      fieldName: '*',
      beforeJson: { rolled_back_batch_id: cleanBatchId },
      afterJson: {
        restoredAuditEntries,
        deletedQueueRows: delUnitQ.length + delJobQ.length,
        deletedAliasRows: delComplexAlias.length + delUnitAlias.length + delJobAlias.length,
      },
      reason: `بازگردانی کامل دسته‌ی ${cleanBatchId}`,
      batchId: `rollback:${cleanBatchId}`,
    });

    const afterCounts = await loadActiveCountsSnapshot(run);
    result = {
      batchId: cleanBatchId,
      alreadyRolledBack: false,
      restoredAuditEntries,
      deletedQueueRows: delUnitQ.length + delJobQ.length,
      deletedAliasRows: delComplexAlias.length + delUnitAlias.length + delJobAlias.length,
      afterCounts,
    };
  });

  if (shouldSyncLocalDb) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }
  await checkpointDatabase();
  invalidateHomeSummaryCache();
  return result;
}
