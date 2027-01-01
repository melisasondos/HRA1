import {
  checkpointDatabase,
  executeSql,
  type SqlRunner,
  withDbTransaction,
} from '../db/index.ts';
import { localDb } from '../db/localDb.ts';
import { waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import {
  hasConflictingSpecialtyDiscipline,
  hasSharedDomainToken,
  normalizeJobTitleForMatching,
  normalizeUnitKey,
  scoreJobPair,
} from '../services/jobDeduplicationMatcher.ts';
import { invalidateHomeSummaryCache } from './homeSummaryService.ts';
import type { ExposureComplexItem, ExposureJobItem, ExposureUnitItem } from '../types.ts';

export const ORG_DEDUP_STAGE0_BATCH_ID = 'org-dedup-stage0-complexes';
export const ORG_DEDUP_STAGE1_BATCH_ID = 'org-dedup-stage1-units';
export const ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID = 'org-dedup-stage1b-queue-resolutions';
export const ORG_DEDUP_STAGE2_BATCH_ID = 'org-dedup-stage2-jobs';
export const ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID = 'org-dedup-stage2b-hq-queue-resolutions';
export const ORG_DEDUP_STAGE3_HQ_CLEANUP_HC_BATCH_ID = 'org-dedup-stage3-hq-cleanup-and-headcount';

export const STAGE2B_HQ_EXPERT_UNIT_IDS: ReadonlyArray<string> = [
  'UNT-MXBKB30U-1BQ-6054', // id=1 کارشناس ایمنی دفاتر پیمانکاران
  'UNT-MXBK4TZZ-941',      // id=19 برنامه ریزی- اداره تغذیه
];
export const STAGE2B_HQ_EXPERT_QUEUE_IDS: ReadonlyArray<number> = [1, 19];
export const STAGE2B_HQ_QUEUE_STATUS = 'تصمیم کارشناس: ستاد';
export const STAGE3_NUTRITION_UNIT_ID = 'UNT-MXBK4TZZ-941';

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

export interface Stage1bCentralTreatmentJobMove {
  jobId: string;
  jobTitle: string;
  workerCount: number;
  rfrCount: number;
  targetUnitId: string;
  targetUnitName: string;
  matchedOfficialJobId: string | null;
  matchedOfficialJobTitle: string | null;
  method: string;
}

export interface Stage1bExecutionReport {
  batchId: string;
  executedAt: string;
  transactionAtomic: boolean;
  auditRowsWritten: number;
  beforeCounts: Stage0ActiveCountsSnapshot;
  afterCounts: Stage0ActiveCountsSnapshot;
  approvedUnitMerges: Array<{
    queueId: number;
    complexId: string;
    complexName: string;
    sourceUnitId: string;
    sourceUnitName: string;
    targetUnitId: string;
    targetUnitName: string;
    overrodeSuggestion: boolean;
    jobsTransferred: number;
    rfrTransferred: number;
    activitiesTagged: number;
  }>;
  centralTreatmentSplit: {
    queueId: number;
    sourceUnitId: string;
    sourceUnitName: string;
    jobs: Stage1bCentralTreatmentJobMove[];
  };
  nutritionMerge: {
    mergedQueueId: number;
    sourceUnitId: string;
    targetQueueId: number;
    targetUnitId: string;
    unitName: string;
    jobsTransferred: number;
    totalJobsInRemainingUnit: number;
    totalRfrInRemainingUnit: number;
    reviewTag: string;
  };
  pendingQueueRows: Stage0QueueRowSummary[];
}

export interface Stage2MergedJobItem {
  category: 'انبارها' | 'الف' | 'ب';
  matchType: 'exact_1to1' | 'many_to_1' | 'confident_category_b' | 'expert_warehouse';
  complexId: string;
  complexName: string;
  unitId: string;
  unitName: string;
  sourceJobId: string;
  sourceJobTitle: string;
  sourceWorkerCount: number;
  targetJobId: string;
  targetJobTitle: string;
  targetOfficialWorkerCount: number;
  targetProfileHeadcountAfter: number | null;
  score: number;
  activitiesMoved: number;
  exposuresMoved: number;
  assessmentsMoved: number;
  rfrMoved: number;
}

export interface Stage2QueuedJobItem {
  queueId: number;
  complexId: string;
  complexName: string;
  unitId: string;
  unitName: string;
  profileJobId: string;
  profileJobTitle: string;
  profileHeadcount: number;
  candidateOfficialJobId: string | null;
  candidateOfficialJobTitle: string | null;
  candidateOfficialHeadcount: number | null;
  matchScore: number;
  matchReason: string;
}

export interface Stage2ExecutionReport {
  batchId: string;
  executedAt: string;
  transactionAtomic: boolean;
  auditRowsWritten: number;
  beforeCounts: Stage0ActiveCountsSnapshot;
  afterCounts: Stage0ActiveCountsSnapshot;
  vwFactRiskCount: number;
  vwDimOrgCount: number;
  authoritativeOfficialJobsCount: number;
  pendingUnitsExcludedCount: number;
  pendingUnitJobsExcludedCount: number;
  summary: {
    warehouseExpertMergedCount: number;
    categoryAMergedJobsCount: number;
    categoryAUniqueTargetsCount: number;
    categoryAManyToOneGroupsCount: number;
    categoryBAutoMergedCount: number;
    categoryBQueuedForReviewCount: number;
    categoryCUnmatchedNonPendingCount: number;
    pendingUnitJobsPreservedCount: number;
    totalJobsMergedOut: number;
    jobAliasesCreatedCount: number;
    headcountMismatchTargetsCount: number;
  };
  manyToOneGroups: Array<{
    unitName: string;
    targetJobId: string;
    targetJobTitle: string;
    officialWorkerCount: number;
    accumulatedProfileHeadcount: number;
    mergedSources: Array<{ id: string; title: string; workerCount: number; rfrMoved: number }>;
  }>;
  mergedJobs: Stage2MergedJobItem[];
  queuedReviewJobs: Stage2QueuedJobItem[];
  remainingNonOfficialJobs: Array<{
    id: string;
    complexName: string;
    unitId: string;
    unitName: string;
    title: string;
    workerCount: number;
    isPendingUnit: boolean;
  }>;
}

export interface Stage2bClosedQueueItem {
  queueId: number;
  unitId: string;
  unitName: string;
  complexId: string;
  complexName: string;
  previousStatus: string;
  newStatus: string;
  previousTargetComplexId: string | null;
  previousSuggestedUnitId: string | null;
  jobsCount: number;
  rfrCount: number;
}

export interface Stage2bJobEvaluationItem {
  jobId: string;
  unitId: string;
  unitName: string;
  jobTitle: string;
  workerCount: number;
  rfrCount: number;
  disposition:
    | 'merged_to_hq_official'
    | 'queued_cross_unit_or_ambiguous'
    | 'unmatched_non_official';
  isOfficial: boolean;
  source: string;
  matchedOfficialJobId: string | null;
  matchedOfficialJobTitle: string | null;
  matchedOfficialUnitName: string | null;
  matchedOfficialWorkerCount: number | null;
  matchScore: number | null;
  queueId: number | null;
  reason: string;
}

export interface Stage2bExecutionReport {
  batchId: string;
  executedAt: string;
  transactionAtomic: boolean;
  auditRowsWritten: number;
  stage2AlreadyApplied: boolean;
  beforeCounts: Stage0ActiveCountsSnapshot;
  afterCounts: Stage0ActiveCountsSnapshot;
  vwFactRiskCount: number;
  vwDimOrgCount: number;
  authoritativeOfficialJobsCount: number;
  nonOfficialJobsTotalCount: number;
  rejectedCrossComplexProposal: {
    complexId: string;
    complexName: string;
    suggestedUnitId: string;
    suggestedUnitName: string;
  };
  closedQueueRows: Stage2bClosedQueueItem[];
  jobFirstEvaluations: Stage2bJobEvaluationItem[];
  queuedReviewJobs: Stage2QueuedJobItem[];
  nonOfficialJobsOutsideOfficialList: Array<{
    id: string;
    unitId: string;
    unitName: string;
    title: string;
    workerCount: number;
    rfrCount: number;
    isOfficial: boolean;
    source: string;
    hasPendingCandidateInQueue: boolean;
    candidateSummary: string | null;
  }>;
  remainingPendingUnitQueueRows: Stage0QueueRowSummary[];
}

export interface Stage3NutritionDuplicateMergeItem {
  normalizedTitle: string;
  sourceJobId: string;
  sourceJobTitle: string;
  sourceWorkerCount: number;
  targetJobId: string;
  targetJobTitle: string;
  targetWorkerCountBefore: number;
  logicalWorkerCountAfter: number;
  profileHeadcountAfter: number;
  headcountSourceAfter: string;
  sourceActivitiesBefore: number;
  activitiesMoved: number;
  exactDuplicateActivitiesRemoved: number;
  exactDuplicateExposuresRemoved: number;
  exposuresMoved: number;
  exactDuplicateAssessmentsRemoved: number;
  distinctAssessmentsMoved: number;
  sourceRfrBefore: number;
  exactDuplicateRfrRemoved: number;
  distinctRfrMoved: number;
  targetRfrAfter: number;
  closedDuplicateQueueIds: number[];
}

export interface Stage3HqReevalItem {
  jobId: string;
  unitId: string;
  unitName: string;
  rawTitle: string;
  normalizedTitle: string;
  workerCount: number;
  rfrCount: number;
  disposition: 'merged_to_hq_official' | 'queued_for_review' | 'unmatched_non_official';
  queueId: number | null;
  newlyQueued: boolean;
  matchedOfficialJobId: string | null;
  matchedOfficialJobTitle: string | null;
  matchedOfficialUnitName: string | null;
  matchedOfficialWorkerCount: number | null;
  matchScore: number | null;
  reason: string;
}

export interface Stage3HeadcountBackfillItem {
  jobId: string;
  complexId: string;
  complexName: string;
  unitId: string;
  unitName: string;
  title: string;
  officialOsaHeadcount: number;
  previousWorkerCount: number;
  newWorkerCount: number;
  profileHeadcount: number;
  previousHeadcountSource: string | null;
  newHeadcountSource: string;
}

export interface Stage3ExecutionReport {
  batchId: string;
  executedAt: string;
  transactionAtomic: boolean;
  auditRowsWritten: number;
  beforeCounts: Stage0ActiveCountsSnapshot;
  afterCounts: Stage0ActiveCountsSnapshot;
  vwFactRiskCount: number;
  vwDimOrgCount: number;
  authoritativeOfficialJobsCount: number;
  nonOfficialJobsTotalCount: number;
  nutritionUnitCleanup: {
    unitId: string;
    unitName: string;
    activeJobsBefore: number;
    activeJobsAfter: number;
    totalRfrBefore: number;
    totalRfrAfter: number;
    merges: Stage3NutritionDuplicateMergeItem[];
  };
  hqReevaluation: {
    evaluatedNonOfficialCount: number;
    newlyMergedCount: number;
    newlyQueuedCount: number;
    totalPendingHqJobQueueCount: number;
    totalPendingJobQueueCount: number;
    highlightedItems: Stage3HqReevalItem[];
    allPendingHqQueueItems: Array<{
      queueId: number;
      unitName: string;
      profileJobId: string;
      profileJobTitle: string;
      normalizedTitle: string;
      profileHeadcount: number;
      candidateOfficialJobId: string | null;
      candidateOfficialJobTitle: string | null;
      candidateOfficialHeadcount: number | null;
      matchScore: number;
    }>;
  };
  preservedPendingUnitQueueRows: Stage0QueueRowSummary[];
  officialHeadcountBackfill: {
    updatedJobsCount: number;
    alreadyMatchingZeroOfficialCount: number;
    updatedJobs: Stage3HeadcountBackfillItem[];
  };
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

export async function syncPostgresHierarchySnapshotToLocalJson(): Promise<void> {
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
      title: string;
      role_type: string;
      work_type: string;
      worker_count: number;
      official_workers: number | null;
      contractor_workers: number | null;
      subcontractor_workers: number | null;
      daily_work_hours: number | null;
      seg_group: string;
      exposure_duration_hours: string;
      existing_controls: string;
      exposure_notes: string;
      is_active: boolean;
      merged_into_job_id: string | null;
      is_official: boolean;
      source: string;
      profile_headcount: number | null;
      headcount_source: string | null;
      created_at: string | Date;
      updated_at: string | Date;
    }>(`
      SELECT
        id, complex_id, unit_id, title, role_type, work_type,
        worker_count, official_workers, contractor_workers, subcontractor_workers,
        daily_work_hours, seg_group, exposure_duration_hours, existing_controls, exposure_notes,
        is_active, merged_into_job_id, is_official, source, profile_headcount, headcount_source,
        created_at, updated_at
      FROM exposure_jobs
      ORDER BY created_at ASC, id ASC;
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
  const existingJobIds = new Set(current.jobs.map((j) => j.id));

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
      if (actPgJobByActId.size > 0 && !actPgJobByActId.has(a.id)) {
        continue;
      }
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

  const nextComplexes: ExposureComplexItem[] = current.complexes
    .filter((c) => pgComplexById.has(c.id))
    .map((c) => {
      const pg = pgComplexById.get(c.id)!;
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

  const nextUnits: ExposureUnitItem[] = current.units
    .filter((u) => pgUnitById.has(u.id))
    .map((u) => {
      const pg = pgUnitById.get(u.id)!;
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

  const nextJobs: ExposureJobItem[] = current.jobs
    .filter((j) => pgJobById.has(j.id))
    .map((j) => {
      const pg = pgJobById.get(j.id)!;
      const assignedActivities = activityPayloadsByPgJobId.get(j.id);
      const updatedActivities =
        assignedActivities && assignedActivities.length > 0
          ? assignedActivities
          : Array.isArray(j.activities)
            ? []
            : j.activities;
      let nextWorksheet = j.cohraWorksheet;
      const copiedFromId = (
        nextWorksheet as (ExposureJobItem['cohraWorksheet'] & { _copiedFromMergedJobId?: string }) | undefined
      )?._copiedFromMergedJobId;
      if (!nextWorksheet && pg.is_active && mergedWorksheetByTargetJobId.has(j.id)) {
        nextWorksheet = mergedWorksheetByTargetJobId.get(j.id);
      } else if (
        copiedFromId &&
        pgJobById.get(copiedFromId)?.merged_into_job_id !== j.id
      ) {
        nextWorksheet = undefined;
      }
      const nextJob: ExposureJobItem = {
        ...j,
        complexId: pg.complex_id,
        unitId: pg.unit_id,
        workerCount: Number(pg.worker_count ?? j.workerCount ?? 1),
        isActive: pg.is_active,
        mergedIntoJobId: pg.merged_into_job_id,
        isOfficial: pg.is_official,
        source: pg.source,
        profileHeadcount: pg.profile_headcount,
        headcountSource: pg.headcount_source,
        activities: updatedActivities,
      };
      if (nextWorksheet !== undefined) {
        nextJob.cohraWorksheet = nextWorksheet;
      } else {
        delete nextJob.cohraWorksheet;
      }
      return nextJob;
    });

  for (const pg of jobRows) {
    if (!existingJobIds.has(pg.id)) {
      const assignedActivities = activityPayloadsByPgJobId.get(pg.id) ?? [];
      const createdAtIso =
        pg.created_at instanceof Date ? pg.created_at.toISOString() : String(pg.created_at);
      const updatedAtIso =
        pg.updated_at instanceof Date ? pg.updated_at.toISOString() : String(pg.updated_at);
      const newJob: ExposureJobItem = {
        id: pg.id,
        complexId: pg.complex_id,
        unitId: pg.unit_id,
        title: pg.title,
        roleType: pg.role_type || 'سایر',
        workType: pg.work_type || 'عملیاتی',
        workerCount: Number(pg.worker_count ?? 1),
        segGroup: pg.seg_group ?? '',
        exposureDurationHours: pg.exposure_duration_hours ?? '',
        existingControls: pg.existing_controls ?? '',
        exposureNotes: pg.exposure_notes ?? '',
        activities: assignedActivities,
        isActive: pg.is_active,
        mergedIntoJobId: pg.merged_into_job_id,
        isOfficial: pg.is_official,
        source: pg.source,
        profileHeadcount: pg.profile_headcount,
        headcountSource: pg.headcount_source,
        createdAt: createdAtIso,
        updatedAt: updatedAtIso,
      };
      if (pg.official_workers !== null && pg.official_workers !== undefined) {
        newJob.officialWorkerCount = Number(pg.official_workers);
      }
      if (pg.contractor_workers !== null && pg.contractor_workers !== undefined) {
        newJob.contractorWorkerCount = Number(pg.contractor_workers);
      }
      if (pg.subcontractor_workers !== null && pg.subcontractor_workers !== undefined) {
        newJob.subcontractorWorkerCount = Number(pg.subcontractor_workers);
      }
      if (pg.daily_work_hours !== null && pg.daily_work_hours !== undefined) {
        newJob.dailyWorkHours = Number(pg.daily_work_hours);
      }
      nextJobs.push(newJob);
    }
  }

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

function buildExposureContentSignature(exp: {
  category: string;
  normalized_agent_name: string;
  agent_name: string;
  unit_of_measure: string | null;
  exposure_amount: string | null;
  oel_limit: string | null;
}): string {
  const normAgent = normalizeOrgDeduplicationText(exp.normalized_agent_name || exp.agent_name);
  const normUnit = String(exp.unit_of_measure ?? '').trim().toLowerCase();
  const normAmount = String(exp.exposure_amount ?? '').trim().toLowerCase();
  const normOel = String(exp.oel_limit ?? '').trim().toLowerCase();
  return `${exp.category}|${normAgent}|${normAmount}|${normOel}|${normUnit}`;
}

function buildRfrContentSignature(rfr: {
  category: string;
  factor_key: string;
  factor_name: string;
  measured_value: string | number | null;
  measured_text: string | null;
  oel: string | number | null;
  unit_of_measure: string | null;
  initial_score: string | number | null;
  initial_level_rank: number | null;
}): string {
  const numPart = (v: string | number | null): string => {
    if (v === null || v === undefined || v === '') return '';
    const n = Number(v);
    return Number.isFinite(n) ? n.toFixed(4) : String(v).trim();
  };
  return [
    rfr.category,
    rfr.factor_key.trim(),
    normalizeOrgDeduplicationText(rfr.factor_name),
    numPart(rfr.measured_value),
    String(rfr.measured_text ?? '').trim().toLowerCase(),
    numPart(rfr.oel),
    String(rfr.unit_of_measure ?? '').trim().toLowerCase(),
    numPart(rfr.initial_score),
    rfr.initial_level_rank === null ? '' : String(rfr.initial_level_rank),
  ].join('|');
}

function hasPunctuationOrPrefixAnomaly(rawTitle: string): boolean {
  const trimmed = String(rawTitle ?? '').trim();
  if (!trimmed) return false;
  if (/^[;؛:：،\-_.|/()[\]«»"']|[;؛:：،\-_.|/()[\]«»"']$/u.test(trimmed)) return true;
  if (/^(?:عنوان|نام)[\s\u200c]+شغل\b/u.test(trimmed)) return true;
  if (/([\u0600-\u06FF][A-Za-z0-9]|[A-Za-z0-9][\u0600-\u06FF])/.test(trimmed)) return true;
  if (/ریئس/.test(trimmed)) return true;
  return false;
}

export async function runOrgDeduplicationStage3HqCleanupAndHeadcount(options?: {
  syncLocalDb?: boolean;
}): Promise<Stage3ExecutionReport> {
  const shouldSyncLocalDb = options?.syncLocalDb !== false;
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const batchId = ORG_DEDUP_STAGE3_HQ_CLEANUP_HC_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: Stage3ExecutionReport;

  await withDbTransaction(async (run) => {
    const beforeCounts = await loadActiveCountsSnapshot(run);

    if (!(await isOrgDedupBatchCurrentlyApplied(run, ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID))) {
      throw new Error('ابتدا باید تصمیم‌های صف بررسی واحد (مرحله ۱ب) اعمال شده باشند.');
    }
    if (!(await isOrgDedupBatchCurrentlyApplied(run, ORG_DEDUP_STAGE2_BATCH_ID))) {
      throw new Error('ابتدا باید مرحله ۲ (ادغام مشاغل) اجرا شده باشد.');
    }
    if (!(await isOrgDedupBatchCurrentlyApplied(run, ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID))) {
      throw new Error('ابتدا باید مرحله ۲ب (تصمیم کارشناس ستاد برای id=1 و id=19) اجرا شده باشد.');
    }
    if (await isOrgDedupBatchCurrentlyApplied(run, batchId)) {
      throw new Error(
        `بسته‌ی پاک‌سازی ستاد و جایگزینی headcount قبلاً اجرا شده است. برای اجرای مجدد ابتدا batch_id «${batchId}» را بازگردانی کنید.`
      );
    }

    let auditRowsWritten = 0;
    const recordAudit: AuditRecorder = async (params) => {
      await writeAuditEntry(run, { ...params, batchId });
      auditRowsWritten += 1;
    };

    const activeComplexRows = await run<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE is_active = TRUE;`
    );
    const compNames = activeComplexRows.map((c) => c.name);

    // =========================================================================
    // PART 1A: Deduplicate same-normalized-title jobs inside UNT-MXBK4TZZ-941
    // =========================================================================
    const nutritionUnitRows = await run<{ id: string; name: string; complex_id: string }>(
      `SELECT id, name, complex_id FROM exposure_units WHERE id = $1 AND is_active = TRUE;`,
      [STAGE3_NUTRITION_UNIT_ID]
    );
    const nutritionUnit = nutritionUnitRows[0];
    if (!nutritionUnit) {
      throw new Error(`واحد تغذیه (${STAGE3_NUTRITION_UNIT_ID}) یافت نشد یا فعال نیست.`);
    }

    type NutritionJobRow = DbJobRow & {
      worker_count: number;
      profile_headcount: number | null;
      headcount_source: string | null;
      created_at: string | Date;
      rfr_count: string | number;
      act_count: string | number;
    };

    const nutritionJobsBefore = await run<NutritionJobRow>(
      `
      SELECT j.id, j.complex_id, j.unit_id, j.title, j.is_active, j.merged_into_job_id,
             j.is_official, j.source, j.worker_count, j.profile_headcount, j.headcount_source, j.created_at,
             (
               SELECT COUNT(*)
               FROM risk_factor_results rfr
               INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
               WHERE ra.job_id = j.id
             ) AS rfr_count,
             (
               SELECT COUNT(*)
               FROM exposure_job_activities a
               WHERE a.job_id = j.id
             ) AS act_count
      FROM exposure_jobs j
      WHERE j.unit_id = $1 AND j.is_active = TRUE
      ORDER BY rfr_count DESC, j.created_at ASC, j.id ASC;
      `,
      [STAGE3_NUTRITION_UNIT_ID]
    );

    const totalNutritionRfrBefore = nutritionJobsBefore.reduce(
      (sum, j) => sum + Number(j.rfr_count ?? 0),
      0
    );

    const nutritionGroups = new Map<string, NutritionJobRow[]>();
    for (const j of nutritionJobsBefore) {
      const norm = normalizeJobTitleForMatching(j.title, {
        unitNames: [nutritionUnit.name],
        companyNames: compNames,
      });
      const list = nutritionGroups.get(norm) ?? [];
      list.push(j);
      nutritionGroups.set(norm, list);
    }

    const nutritionMerges: Stage3NutritionDuplicateMergeItem[] = [];

    for (const [normTitle, group] of nutritionGroups.entries()) {
      if (group.length < 2) continue;
      // Richer job (highest RFR count, earliest ACT-PDF / created_at, lexicographically smaller id) stays target
      const sortedGroup = [...group].sort(
        (a, b) =>
          Number(b.rfr_count ?? 0) - Number(a.rfr_count ?? 0) ||
          a.id.localeCompare(b.id)
      );
      const targetJob = sortedGroup[0];
      const targetWorkerBefore = Number(targetJob.worker_count ?? 1);

      for (const sourceJob of sortedGroup.slice(1)) {
        const mergeReason = `یکپارچه‌سازی شغل هم‌عنوان در واحد «${nutritionUnit.name}» (${STAGE3_NUTRITION_UNIT_ID}): ادغام «${sourceJob.title}» (${sourceJob.id}) در «${targetJob.title}» (${targetJob.id}) با حفظ ردیف‌های متفاوت، حذف تکراری‌های دقیق و محاسبه‌ی یک‌باره‌ی نفرات`;

        // 1. Load source & target Risk Factor Results first (child-before-parent delete for FK-safe DESC rollback!)
        const targetRfrRows = await run<{
          id: number;
          category: string;
          factor_key: string;
          factor_name: string;
          measured_value: string | number | null;
          measured_text: string | null;
          oel: string | number | null;
          unit_of_measure: string | null;
          initial_score: string | number | null;
          initial_level_rank: number | null;
        }>(
          `
          SELECT rfr.id, rfr.category::text AS category, rfr.factor_key, rfr.factor_name,
                 rfr.measured_value, rfr.measured_text, rfr.oel, rfr.unit_of_measure,
                 rfr.initial_score, rfr.initial_level_rank
          FROM risk_factor_results rfr
          INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
          WHERE ra.job_id = $1
          ORDER BY rfr.id ASC;
          `,
          [targetJob.id]
        );
        const targetRfrBySig = new Map<string, number>();
        for (const r of targetRfrRows) {
          targetRfrBySig.set(buildRfrContentSignature(r), Number(r.id));
        }

        const srcAssessments = await run<Record<string, unknown> & { id: number; job_id: string; version: number; merged_from_job_id: string | null }>(
          `SELECT * FROM risk_assessments WHERE job_id = $1 ORDER BY version ASC, id ASC;`,
          [sourceJob.id]
        );

        let sourceRfrBefore = 0;
        let exactDuplicateRfrRemoved = 0;
        let distinctRfrMoved = 0;
        const assessmentsToDelete: Array<Record<string, unknown> & { id: number }> = [];
        const assessmentsToMove: Array<Record<string, unknown> & { id: number; job_id: string; version: number; merged_from_job_id: string | null }> = [];

        for (const srcRa of srcAssessments) {
          const srcRfrRows = await run<
            Record<string, unknown> & {
              id: number;
              assessment_id: number;
              category: string;
              factor_key: string;
              factor_name: string;
              measured_value: string | number | null;
              measured_text: string | null;
              oel: string | number | null;
              unit_of_measure: string | null;
              initial_score: string | number | null;
              initial_level_rank: number | null;
            }
          >(`SELECT * FROM risk_factor_results WHERE assessment_id = $1 ORDER BY id ASC;`, [
            srcRa.id,
          ]);
          sourceRfrBefore += srcRfrRows.length;

          let keptOnSrcRa = 0;
          for (const rfr of srcRfrRows) {
            const sig = buildRfrContentSignature(rfr);
            const matchingTargetRfrId = targetRfrBySig.get(sig);
            if (matchingTargetRfrId !== undefined) {
              // Ensure no linked tables orphan before removing exact duplicate RFR
              await run(
                `UPDATE action_risk_link SET factor_result_id = $2 WHERE factor_result_id = $1;`,
                [rfr.id, matchingTargetRfrId]
              );
              await run(
                `UPDATE corrective_actions SET factor_result_id = $2 WHERE factor_result_id = $1;`,
                [rfr.id, matchingTargetRfrId]
              );
              await run(
                `UPDATE action_suggestion SET factor_result_id = $2 WHERE factor_result_id = $1;`,
                [rfr.id, matchingTargetRfrId]
              );
              await run(`DELETE FROM risk_factor_results WHERE id = $1;`, [rfr.id]);
              await recordAudit({
                entity: 'risk_factor_results',
                entityId: String(rfr.id),
                action: 'delete_exact_duplicate_rfr',
                fieldName: '*',
                beforeJson: { row: rfr },
                afterJson: { deduplicatedIntoRfrId: matchingTargetRfrId, targetJobId: targetJob.id },
                reason: `${mergeReason} — حذف ردیف ریسک کاملاً تکراری (${rfr.factor_name})`,
              });
              exactDuplicateRfrRemoved += 1;
            } else {
              keptOnSrcRa += 1;
              distinctRfrMoved += 1;
              targetRfrBySig.set(sig, Number(rfr.id));
            }
          }

          if (keptOnSrcRa === 0) {
            assessmentsToDelete.push(srcRa);
          } else {
            assessmentsToMove.push(srcRa);
          }
        }

        // 2. Deduplicate exact duplicate exposures & keep/move distinct ones (child before activity delete!)
        const targetExposures = await run<{
          id: string;
          activity_id: string;
          category: string;
          agent_name: string;
          normalized_agent_name: string;
          unit_of_measure: string | null;
          exposure_amount: string | null;
          oel_limit: string | null;
        }>(
          `
          SELECT id, activity_id, category::text AS category, agent_name, normalized_agent_name,
                 unit_of_measure, exposure_amount, oel_limit
          FROM exposure_activity_exposures
          WHERE job_id = $1
          ORDER BY id ASC;
          `,
          [targetJob.id]
        );
        const targetExpBySig = new Map<string, string>();
        for (const te of targetExposures) {
          targetExpBySig.set(buildExposureContentSignature(te), te.id);
        }

        const targetActs = await run<{
          id: string;
          job_id: string;
          title: string;
          source_unit_name: string | null;
        }>(
          `SELECT id, job_id, title, source_unit_name FROM exposure_job_activities WHERE job_id = $1 ORDER BY id ASC;`,
          [targetJob.id]
        );

        const srcActs = await run<Record<string, unknown> & { id: string; job_id: string; title: string; source_unit_name: string | null }>(
          `SELECT * FROM exposure_job_activities WHERE job_id = $1 ORDER BY id ASC;`,
          [sourceJob.id]
        );

        let activitiesMoved = 0;
        let exactDuplicateActivitiesRemoved = 0;
        let exactDuplicateExposuresRemoved = 0;
        let exposuresMoved = 0;

        for (const srcAct of srcActs) {
          const srcExps = await run<
            Record<string, unknown> & {
              id: string;
              job_id: string;
              activity_id: string;
              category: string;
              agent_name: string;
              normalized_agent_name: string;
              unit_of_measure: string | null;
              exposure_amount: string | null;
              oel_limit: string | null;
            }
          >(`SELECT * FROM exposure_activity_exposures WHERE activity_id = $1 ORDER BY id ASC;`, [
            srcAct.id,
          ]);

          const srcActNorm = normalizeJobTitleForMatching(srcAct.title);
          const matchingTargetAct = targetActs.find(
            (ta) => normalizeJobTitleForMatching(ta.title) === srcActNorm
          );

          // Preserve source_unit_name onto matching surviving activity
          if (matchingTargetAct && !matchingTargetAct.source_unit_name) {
            const preservedSourceUnit = srcAct.source_unit_name || nutritionUnit.name;
            await run(
              `UPDATE exposure_job_activities SET source_unit_name = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
              [matchingTargetAct.id, preservedSourceUnit]
            );
            await recordAudit({
              entity: 'exposure_job_activities',
              entityId: matchingTargetAct.id,
              action: 'record_source_unit_name',
              fieldName: 'source_unit_name',
              beforeJson: { value: matchingTargetAct.source_unit_name },
              afterJson: { value: preservedSourceUnit },
              reason: mergeReason,
            });
            matchingTargetAct.source_unit_name = preservedSourceUnit;
          }

          let remainingExpsOnSrcAct = 0;
          for (const srcExp of srcExps) {
            const sig = buildExposureContentSignature(srcExp);
            const matchingTargetExpId = targetExpBySig.get(sig);
            if (matchingTargetExpId !== undefined) {
              await run(`DELETE FROM exposure_activity_exposures WHERE id = $1;`, [srcExp.id]);
              await recordAudit({
                entity: 'exposure_activity_exposures',
                entityId: srcExp.id,
                action: 'delete_exact_duplicate_exposure',
                fieldName: '*',
                beforeJson: { row: srcExp },
                afterJson: { deduplicatedIntoExposureId: matchingTargetExpId, targetJobId: targetJob.id },
                reason: `${mergeReason} — حذف مواجهه کاملاً تکراری (${srcExp.agent_name})`,
              });
              exactDuplicateExposuresRemoved += 1;
            } else {
              remainingExpsOnSrcAct += 1;
              targetExpBySig.set(sig, srcExp.id);
              await run(
                `UPDATE exposure_activity_exposures SET job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
                [srcExp.id, targetJob.id]
              );
              await recordAudit({
                entity: 'exposure_activity_exposures',
                entityId: srcExp.id,
                action: 'transfer_activity_exposure_job',
                fieldName: 'job_id',
                beforeJson: { value: srcExp.job_id },
                afterJson: { value: targetJob.id },
                reason: mergeReason,
              });
              exposuresMoved += 1;
            }
          }

          if (remainingExpsOnSrcAct === 0 && matchingTargetAct) {
            await run(`DELETE FROM exposure_job_activities WHERE id = $1;`, [srcAct.id]);
            await recordAudit({
              entity: 'exposure_job_activities',
              entityId: srcAct.id,
              action: 'delete_exact_duplicate_activity',
              fieldName: '*',
              beforeJson: { row: srcAct },
              afterJson: { deduplicatedIntoActivityId: matchingTargetAct.id, targetJobId: targetJob.id },
              reason: `${mergeReason} — حذف فعالیت هم‌عنوان فاقد ردیف جدید پس از انتقال برچسب واحد`,
            });
            exactDuplicateActivitiesRemoved += 1;
          } else {
            const nextSourceUnitName = srcAct.source_unit_name || nutritionUnit.name;
            await run(
              `UPDATE exposure_job_activities SET job_id = $2, source_unit_name = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
              [srcAct.id, targetJob.id, nextSourceUnitName]
            );
            await recordAudit({
              entity: 'exposure_job_activities',
              entityId: srcAct.id,
              action: 'transfer_job_activity',
              fieldName: 'job_id',
              beforeJson: { value: srcAct.job_id },
              afterJson: { value: targetJob.id },
              reason: mergeReason,
            });
            if (srcAct.source_unit_name !== nextSourceUnitName) {
              await recordAudit({
                entity: 'exposure_job_activities',
                entityId: srcAct.id,
                action: 'record_source_unit_name',
                fieldName: 'source_unit_name',
                beforeJson: { value: srcAct.source_unit_name },
                afterJson: { value: nextSourceUnitName },
                reason: mergeReason,
              });
            }
            activitiesMoved += 1;
          }
        }

        // 3. Delete empty duplicate assessments or move assessments with distinct RFRs
        let exactDuplicateAssessmentsRemoved = 0;
        let distinctAssessmentsMoved = 0;
        for (const ra of assessmentsToDelete) {
          await run(`DELETE FROM risk_assessments WHERE id = $1;`, [ra.id]);
          await recordAudit({
            entity: 'risk_assessments',
            entityId: String(ra.id),
            action: 'delete_empty_duplicate_assessment',
            fieldName: '*',
            beforeJson: { row: ra },
            afterJson: { targetJobId: targetJob.id },
            reason: `${mergeReason} — حذف ارزیابی خالی پس از حذف تکراری‌های دقیق`,
          });
          exactDuplicateAssessmentsRemoved += 1;
        }

        if (assessmentsToMove.length > 0) {
          const maxVerRows = await run<{ max_ver: number | null }>(
            `SELECT MAX(version)::int AS max_ver FROM risk_assessments WHERE job_id = $1;`,
            [targetJob.id]
          );
          let nextVer = Number(maxVerRows[0]?.max_ver ?? 0);
          for (const ra of assessmentsToMove) {
            const targetVer = nextVer === 0 ? ra.version : nextVer + 1;
            nextVer = targetVer;
            const nextMergedFrom = ra.merged_from_job_id ?? sourceJob.id;
            await run(
              `UPDATE risk_assessments SET job_id = $2, version = $3, merged_from_job_id = $4 WHERE id = $1;`,
              [ra.id, targetJob.id, targetVer, nextMergedFrom]
            );
            if (targetVer !== ra.version) {
              await recordAudit({
                entity: 'risk_assessments',
                entityId: String(ra.id),
                action: 'renumber_assessment_version_on_merge',
                fieldName: 'version',
                beforeJson: { value: ra.version },
                afterJson: { value: targetVer },
                reason: mergeReason,
              });
            }
            if (nextMergedFrom !== ra.merged_from_job_id) {
              await recordAudit({
                entity: 'risk_assessments',
                entityId: String(ra.id),
                action: 'record_merged_assessment_source_job',
                fieldName: 'merged_from_job_id',
                beforeJson: { value: ra.merged_from_job_id },
                afterJson: { value: nextMergedFrom },
                reason: mergeReason,
              });
            }
            await recordAudit({
              entity: 'risk_assessments',
              entityId: String(ra.id),
              action: 'transfer_assessment_job',
              fieldName: 'job_id',
              beforeJson: { value: ra.job_id },
              afterJson: { value: targetJob.id },
              reason: mergeReason,
            });
            distinctAssessmentsMoved += 1;
          }
        }

        // 4. Move any job-level corrective actions / links
        const jobCaRows = await run<{ id: string; job_id: string | null; scope_type: string; scope_id: string | null }>(
          `
          SELECT id, job_id, scope_type, scope_id
          FROM corrective_actions
          WHERE job_id = $1 OR (scope_type = 'job' AND scope_id = $1)
          ORDER BY id ASC;
          `,
          [sourceJob.id]
        );
        for (const ca of jobCaRows) {
          if (ca.job_id === sourceJob.id) {
            await run(`UPDATE corrective_actions SET job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
              ca.id,
              targetJob.id,
            ]);
            await recordAudit({
              entity: 'corrective_actions',
              entityId: ca.id,
              action: 'transfer_action_job',
              fieldName: 'job_id',
              beforeJson: { value: ca.job_id },
              afterJson: { value: targetJob.id },
              reason: mergeReason,
            });
          }
          if (ca.scope_type === 'job' && ca.scope_id === sourceJob.id) {
            await run(`UPDATE corrective_actions SET scope_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
              ca.id,
              targetJob.id,
            ]);
            await recordAudit({
              entity: 'corrective_actions',
              entityId: ca.id,
              action: 'transfer_action_job_scope',
              fieldName: 'scope_id',
              beforeJson: { value: ca.scope_id },
              afterJson: { value: targetJob.id },
              reason: mergeReason,
            });
          }
        }
        const arlRows = await run<{ id: number; job_id: string | null }>(
          `SELECT id, job_id FROM action_risk_link WHERE job_id = $1 ORDER BY id ASC;`,
          [sourceJob.id]
        );
        for (const arl of arlRows) {
          await run(`UPDATE action_risk_link SET job_id = $2 WHERE id = $1;`, [arl.id, targetJob.id]);
          await recordAudit({
            entity: 'action_risk_link',
            entityId: String(arl.id),
            action: 'transfer_action_link_job',
            fieldName: 'job_id',
            beforeJson: { value: arl.job_id },
            afterJson: { value: targetJob.id },
            reason: mergeReason,
          });
        }

        // 5. Headcount: count ONCE (MAX, not summed!) and store in profile_headcount + headcount_source = 'شناسنامه'
        const logicalHc = Math.max(
          Number(targetJob.worker_count ?? 1),
          Number(sourceJob.worker_count ?? 1),
          Number(targetJob.profile_headcount ?? 0),
          Number(sourceJob.profile_headcount ?? 0)
        );
        if (
          Number(targetJob.worker_count ?? 0) !== logicalHc ||
          targetJob.profile_headcount !== logicalHc ||
          targetJob.headcount_source !== 'شناسنامه'
        ) {
          await run(
            `
            UPDATE exposure_jobs
            SET worker_count = $2,
                profile_headcount = $2,
                headcount_source = 'شناسنامه',
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [targetJob.id, logicalHc]
          );
          if (Number(targetJob.worker_count ?? 0) !== logicalHc) {
            await recordAudit({
              entity: 'exposure_jobs',
              entityId: targetJob.id,
              action: 'deduplicate_logical_headcount',
              fieldName: 'worker_count',
              beforeJson: { value: targetJob.worker_count },
              afterJson: { value: logicalHc },
              reason: mergeReason,
            });
            targetJob.worker_count = logicalHc;
          }
          if (targetJob.profile_headcount !== logicalHc) {
            await recordAudit({
              entity: 'exposure_jobs',
              entityId: targetJob.id,
              action: 'record_profile_headcount',
              fieldName: 'profile_headcount',
              beforeJson: { value: targetJob.profile_headcount },
              afterJson: { value: logicalHc },
              reason: mergeReason,
            });
            targetJob.profile_headcount = logicalHc;
          }
          if (targetJob.headcount_source !== 'شناسنامه') {
            await recordAudit({
              entity: 'exposure_jobs',
              entityId: targetJob.id,
              action: 'record_headcount_source',
              fieldName: 'headcount_source',
              beforeJson: { value: targetJob.headcount_source },
              afterJson: { value: 'شناسنامه' },
              reason: mergeReason,
            });
            targetJob.headcount_source = 'شناسنامه';
          }
        }

        // 6. Soft-deactivate duplicate source job + write job_alias (preserving exact raw title)
        await run(
          `
          UPDATE exposure_jobs
          SET is_active = FALSE, merged_into_job_id = $2, is_official = FALSE, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [sourceJob.id, targetJob.id]
        );
        await recordAudit({
          entity: 'exposure_jobs',
          entityId: sourceJob.id,
          action: 'deactivate_merged_job',
          fieldName: 'is_active',
          beforeJson: { value: sourceJob.is_active },
          afterJson: { value: false },
          reason: mergeReason,
        });
        await recordAudit({
          entity: 'exposure_jobs',
          entityId: sourceJob.id,
          action: 'set_merged_into_job',
          fieldName: 'merged_into_job_id',
          beforeJson: { value: sourceJob.merged_into_job_id },
          afterJson: { value: targetJob.id },
          reason: mergeReason,
        });
        await run(
          `
          INSERT INTO job_alias (job_id, alias_title, source_unit_id, source, batch_id)
          VALUES ($1, $2, $3, 'شناسنامه', $4)
          ON CONFLICT (job_id, alias_title) DO NOTHING;
          `,
          [targetJob.id, sourceJob.title, sourceJob.unit_id, batchId]
        );

        // 7. Close stale pending job_matching_review_queue row(s) on deactivated duplicate job
        const staleQueueRows = await run<{
          id: number;
          status: string;
          resolved_job_id: string | null;
          resolved_by: string | null;
          resolved_at: string | null;
          match_reason: string;
        }>(
          `
          SELECT id, status, resolved_job_id, resolved_by, resolved_at, match_reason
          FROM job_matching_review_queue
          WHERE profile_job_id = $1 AND status = 'pending'
          ORDER BY id ASC;
          `,
          [sourceJob.id]
        );
        const closedDuplicateQueueIds: number[] = [];
        for (const sq of staleQueueRows) {
          const nextQReason = `${sq.match_reason} — [بسته‌شده در پاک‌سازی ستاد: این شغل نسخه‌ی تکراری بود و در «${targetJob.title}» (${targetJob.id}) ادغام شد]`;
          await run(
            `
            UPDATE job_matching_review_queue
            SET status = 'merged_duplicate',
                resolved_job_id = $2,
                resolved_by = 'system',
                resolved_at = CURRENT_TIMESTAMP,
                match_reason = $3,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [sq.id, targetJob.id, nextQReason]
          );
          await recordAudit({
            entity: 'job_matching_review_queue',
            entityId: String(sq.id),
            action: 'close_job_queue_resolution',
            fieldName: 'status',
            beforeJson: {
              status: sq.status,
              resolved_job_id: sq.resolved_job_id,
              resolved_by: sq.resolved_by,
              resolved_at: sq.resolved_at ? String(sq.resolved_at) : null,
              match_reason: sq.match_reason,
            },
            afterJson: {
              status: 'merged_duplicate',
              resolved_job_id: targetJob.id,
              resolved_by: 'system',
              match_reason: nextQReason,
            },
            reason: mergeReason,
          });
          closedDuplicateQueueIds.push(Number(sq.id));
        }

        const targetRfrAfter = await countRfrForJobs(run, [targetJob.id]);
        nutritionMerges.push({
          normalizedTitle: normTitle,
          sourceJobId: sourceJob.id,
          sourceJobTitle: sourceJob.title,
          sourceWorkerCount: Number(sourceJob.worker_count ?? 0),
          targetJobId: targetJob.id,
          targetJobTitle: targetJob.title,
          targetWorkerCountBefore: targetWorkerBefore,
          logicalWorkerCountAfter: logicalHc,
          profileHeadcountAfter: logicalHc,
          headcountSourceAfter: 'شناسنامه',
          sourceActivitiesBefore: srcActs.length,
          activitiesMoved,
          exactDuplicateActivitiesRemoved,
          exactDuplicateExposuresRemoved,
          exposuresMoved,
          exactDuplicateAssessmentsRemoved,
          distinctAssessmentsMoved,
          sourceRfrBefore,
          exactDuplicateRfrRemoved,
          distinctRfrMoved,
          targetRfrAfter,
          closedDuplicateQueueIds,
        });
      }
    }

    const nutritionAfterRows = await run<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM exposure_jobs WHERE unit_id = $1 AND is_active = TRUE;`,
      [STAGE3_NUTRITION_UNIT_ID]
    );
    const totalNutritionRfrAfterRows = await run<{ cnt: string | number }>(
      `
      SELECT COUNT(*) AS cnt
      FROM risk_factor_results rfr
      INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      INNER JOIN exposure_jobs j ON j.id = ra.job_id
      WHERE j.unit_id = $1 AND j.is_active = TRUE;
      `,
      [STAGE3_NUTRITION_UNIT_ID]
    );

    // =========================================================================
    // PART 1B: Re-evaluate non-official CMP-HQ jobs with updated normalization
    // =========================================================================
    type HqEvalJobRow = DbJobRow & {
      worker_count: number;
      profile_headcount: number | null;
      headcount_source: string | null;
      unit_name: string;
      rfr_count: string | number;
    };

    const hqNonOfficialJobs = await run<HqEvalJobRow>(
      `
      SELECT j.id, j.complex_id, j.unit_id, j.title, j.is_active, j.merged_into_job_id,
             j.is_official, j.source, j.worker_count, j.profile_headcount, j.headcount_source,
             u.name AS unit_name,
             (
               SELECT COUNT(*)
               FROM risk_factor_results rfr
               INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
               WHERE ra.job_id = j.id
             ) AS rfr_count
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      WHERE j.complex_id = $1 AND j.is_active = TRUE AND j.is_official = FALSE AND u.is_active = TRUE
      ORDER BY u.name ASC, j.title ASC, j.id ASC;
      `,
      [STAGE0_TARGET_COMPLEX_IDS.hq]
    );

    const hqOfficialJobs = await run<
      DbJobRow & {
        worker_count: number;
        profile_headcount: number | null;
        headcount_source: string | null;
        unit_name: string;
        already_claimed: boolean;
      }
    >(
      `
      SELECT DISTINCT j.id, j.complex_id, j.unit_id, j.title, j.is_active, j.merged_into_job_id,
             j.is_official, j.source, j.worker_count, j.profile_headcount, j.headcount_source,
             u.name AS unit_name,
             EXISTS (
               SELECT 1 FROM exposure_jobs s WHERE s.merged_into_job_id = j.id
             ) AS already_claimed
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN org_summary_assessment osa ON osa.matched_job_id = j.id
      WHERE j.complex_id = $1 AND j.is_active = TRUE AND u.is_active = TRUE
      ORDER BY j.unit_id ASC, j.id ASC;
      `,
      [STAGE0_TARGET_COMPLEX_IDS.hq]
    );

    const claimedOfficialIds = new Set(
      hqOfficialJobs.filter((oj) => Boolean(oj.already_claimed)).map((oj) => oj.id)
    );
    const hqComplexRows = await run<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE id = $1;`,
      [STAGE0_TARGET_COMPLEX_IDS.hq]
    );
    const hqComplexName = hqComplexRows[0]?.name ?? 'ادارات ستادی';

    const highlightedJobIds = new Set<string>();
    let newlyMergedCount = 0;
    let newlyQueuedCount = 0;
    const highlightedItems: Stage3HqReevalItem[] = [];

    for (const pj of hqNonOfficialJobs) {
      const pNorm = normalizeJobTitleForMatching(pj.title, {
        unitNames: [pj.unit_name],
        companyNames: compNames,
      });

      const scoreAgainstPool = (pool: typeof hqOfficialJobs) =>
        pool
          .map((oj) => {
            const oNorm = normalizeJobTitleForMatching(oj.title, {
              unitNames: [oj.unit_name],
              companyNames: compNames,
            });
            const s = scoreJobPair({
              officialTitleNormalized: oNorm,
              passportTitleNormalized: pNorm,
              officialHeadcount: oj.worker_count,
              passportHeadcount: pj.worker_count,
            });
            const conflict = hasConflictingSpecialtyDiscipline(pNorm, oNorm);
            const sharedDomain = hasSharedDomainToken(pNorm, oNorm);
            const identical = pNorm.length > 0 && pNorm === oNorm;
            return {
              oj,
              oNorm,
              score: s.score,
              headcountMatches: s.headcountMatches,
              roleCompatibility: s.roleCompatibility,
              conflict,
              sharedDomain,
              identical,
              isClaimed: claimedOfficialIds.has(oj.id),
            };
          })
          .filter(
            (c) =>
              !c.conflict &&
              c.roleCompatibility !== 'incompatible' &&
              (c.identical || (c.sharedDomain && c.score >= 0.55))
          )
          .sort(
            (a, b) =>
              Number(b.identical) - Number(a.identical) ||
              Number(!b.isClaimed) - Number(!a.isClaimed) ||
              Number(b.headcountMatches === true) - Number(a.headcountMatches === true) ||
              b.score - a.score
          );

      // Same-unit strict check first
      const sameUnitOfficial = hqOfficialJobs.filter((oj) => oj.unit_id === pj.unit_id);
      const sameUnitScored = scoreAgainstPool(sameUnitOfficial);
      const sameUnitSafeWinner =
        sameUnitScored.length === 1 &&
        !sameUnitScored[0].isClaimed &&
        sameUnitScored[0].headcountMatches === true &&
        sameUnitScored[0].roleCompatibility === 'compatible' &&
        (sameUnitScored[0].identical || sameUnitScored[0].score >= 0.90)
          ? sameUnitScored[0]
          : null;

      if (sameUnitSafeWinner) {
        const mergeReason = `تطبیق مجدد ستاد با نرمال‌سازی اصلاح‌شده: ادغام «${pj.title}» (${pj.id}) در «${sameUnitSafeWinner.oj.title}» (${sameUnitSafeWinner.oj.id})`;
        await mergeJobIntoTargetJobWithAudit({
          run,
          recordAudit,
          batchId,
          sourceJobId: pj.id,
          targetJobId: sameUnitSafeWinner.oj.id,
          sourceUnitNameFallback: pj.unit_name,
          reason: mergeReason,
          accumulateProfileHeadcount: true,
        });
        claimedOfficialIds.add(sameUnitSafeWinner.oj.id);
        newlyMergedCount += 1;
        highlightedItems.push({
          jobId: pj.id,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          rawTitle: pj.title,
          normalizedTitle: pNorm,
          workerCount: Number(pj.worker_count ?? 0),
          rfrCount: Number(pj.rfr_count ?? 0),
          disposition: 'merged_to_hq_official',
          queueId: null,
          newlyQueued: false,
          matchedOfficialJobId: sameUnitSafeWinner.oj.id,
          matchedOfficialJobTitle: sameUnitSafeWinner.oj.title,
          matchedOfficialUnitName: sameUnitSafeWinner.oj.unit_name,
          matchedOfficialWorkerCount: Number(sameUnitSafeWinner.oj.worker_count ?? 0),
          matchScore: Number(sameUnitSafeWinner.score.toFixed(3)),
          reason: mergeReason,
        });
        continue;
      }

      // Cross-unit HQ check for Stage 2b units & punctuation/prefix/script-cleaned titles
      const isTargetForCrossUnitCheck =
        STAGE2B_HQ_EXPERT_UNIT_IDS.includes(pj.unit_id) ||
        hasPunctuationOrPrefixAnomaly(pj.title);

      if (!isTargetForCrossUnitCheck) continue;

      highlightedJobIds.add(pj.id);
      const hqScored = scoreAgainstPool(hqOfficialJobs);
      const existingQueue = await run<{ id: number }>(
        `
        SELECT id
        FROM job_matching_review_queue
        WHERE profile_job_id = $1 AND status = 'pending'
        ORDER BY id ASC
        LIMIT 1;
        `,
        [pj.id]
      );
      let queueId = existingQueue[0]?.id ? Number(existingQueue[0].id) : null;
      let newlyQueued = false;

      if (hqScored.length > 0) {
        const top = hqScored[0];
        const candSummary = hqScored
          .slice(0, 4)
          .map(
            (c) =>
              `${c.oj.title} [${c.oj.unit_name}، ${c.oj.worker_count} نفر، امتیاز ${c.score.toFixed(2)}${c.isClaimed ? '، قبلاً تطبیق‌خورده' : ''}]`
          )
          .join(' | ');
        const matchReason =
          `ارزیابی مجدد ستاد با نرمال‌سازی اصلاح‌شده (خارج از فهرست رسمی واحد): ${hqScored.length} کاندیدا در ستاد` +
          (top.isClaimed ? '؛ کاندیدا قبلاً تطبیق خورده' : '') +
          (top.headcountMatches === false
            ? `؛ اختلاف تعداد (${pj.worker_count} در برابر ${top.oj.worker_count}) و عدم هم‌خوانی واحد (${pj.unit_name} ≠ ${top.oj.unit_name})`
            : '') +
          ` — کاندیداها: ${candSummary}`;

        if (!queueId) {
          const insertedQ = await run<{ id: number }>(
            `
            INSERT INTO job_matching_review_queue (
              complex_id, complex_name, unit_id, unit_name,
              profile_job_id, profile_job_title, profile_headcount,
              candidate_official_job_id, candidate_official_job_title, candidate_official_headcount,
              match_score, match_reason, status, batch_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', $13)
            RETURNING id;
            `,
            [
              STAGE0_TARGET_COMPLEX_IDS.hq,
              hqComplexName,
              pj.unit_id,
              pj.unit_name,
              pj.id,
              pj.title,
              Number(pj.worker_count ?? 0),
              top.oj.id,
              `${top.oj.title} (${top.oj.unit_name})`,
              Number(top.oj.worker_count ?? 0),
              Number(top.score.toFixed(3)),
              matchReason,
              batchId,
            ]
          );
          queueId = Number(insertedQ[0]?.id ?? 0);
          newlyQueued = true;
          newlyQueuedCount += 1;
        }

        highlightedItems.push({
          jobId: pj.id,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          rawTitle: pj.title,
          normalizedTitle: pNorm,
          workerCount: Number(pj.worker_count ?? 0),
          rfrCount: Number(pj.rfr_count ?? 0),
          disposition: 'queued_for_review',
          queueId,
          newlyQueued,
          matchedOfficialJobId: top.oj.id,
          matchedOfficialJobTitle: top.oj.title,
          matchedOfficialUnitName: top.oj.unit_name,
          matchedOfficialWorkerCount: Number(top.oj.worker_count ?? 0),
          matchScore: Number(top.score.toFixed(3)),
          reason: matchReason,
        });
      } else {
        highlightedItems.push({
          jobId: pj.id,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          rawTitle: pj.title,
          normalizedTitle: pNorm,
          workerCount: Number(pj.worker_count ?? 0),
          rfrCount: Number(pj.rfr_count ?? 0),
          disposition: 'unmatched_non_official',
          queueId,
          newlyQueued: false,
          matchedOfficialJobId: null,
          matchedOfficialJobTitle: null,
          matchedOfficialUnitName: null,
          matchedOfficialWorkerCount: null,
          matchScore: null,
          reason: `با عنوان نرمال‌شده «${pNorm}» هیچ معادل رسمی هم‌معنا در فهرست رسمی ستاد ندارد؛ با is_official=false باقی ماند.`,
        });
      }
    }

    const pendingHqQueueRows = await run<{
      id: number;
      unit_name: string;
      profile_job_id: string;
      profile_job_title: string;
      profile_headcount: number;
      candidate_official_job_id: string | null;
      candidate_official_job_title: string | null;
      candidate_official_headcount: number | null;
      match_score: string | number;
    }>(
      `
      SELECT id, unit_name, profile_job_id, profile_job_title, profile_headcount,
             candidate_official_job_id, candidate_official_job_title, candidate_official_headcount, match_score
      FROM job_matching_review_queue
      WHERE complex_id = $1 AND status = 'pending'
      ORDER BY id ASC;
      `,
      [STAGE0_TARGET_COMPLEX_IDS.hq]
    );
    const totalPendingJobQueueRows = await run<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM job_matching_review_queue WHERE status = 'pending';`
    );

    // =========================================================================
    // PART 1C: Verify CMP-SPT pending unit_mapping_review_queue rows (23, 26, 29) are untouched
    // =========================================================================
    const pendingUnitQueueRows = await run<{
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
      SELECT id, source_complex_id, source_complex_name, source_unit_id, source_unit_name,
             target_complex_id, target_complex_name, suggested_unit_id, suggested_unit_name,
             jobs_count, rfr_count, review_tag, reason, status
      FROM unit_mapping_review_queue
      WHERE status = 'pending'
      ORDER BY id ASC;
      `
    );

    // =========================================================================
    // PART 2: Official Zero-Headcount Backfill (worker_count <= 0 / OSA = 0 -> profile_headcount)
    // =========================================================================
    const officialZeroCandidates = await run<{
      id: string;
      complex_id: string;
      complex_name: string;
      unit_id: string;
      unit_name: string;
      title: string;
      worker_count: number | null;
      profile_headcount: number | null;
      headcount_source: string | null;
      osa_total: number;
    }>(
      `
      SELECT j.id, j.complex_id, c.name AS complex_name, j.unit_id, u.name AS unit_name, j.title,
             j.worker_count, j.profile_headcount, j.headcount_source,
             COALESCE(MAX(COALESCE(osa.employees_official, 0) + COALESCE(osa.employees_contract, 0)), 0)::int AS osa_total
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      LEFT JOIN org_summary_assessment osa ON osa.matched_job_id = j.id
      WHERE j.is_active = TRUE
        AND u.is_active = TRUE
        AND c.is_active = TRUE
        AND j.is_official = TRUE
      GROUP BY j.id, j.complex_id, c.name, j.unit_id, u.name, j.title,
               j.worker_count, j.profile_headcount, j.headcount_source
      HAVING (
        (j.worker_count IS NULL OR j.worker_count <= 0)
        OR COALESCE(MAX(COALESCE(osa.employees_official, 0) + COALESCE(osa.employees_contract, 0)), 0) = 0
      )
      AND j.profile_headcount IS NOT NULL
      AND j.profile_headcount > 0
      ORDER BY j.profile_headcount DESC, c.name ASC, u.name ASC, j.id ASC;
      `
    );

    const updatedHeadcountJobs: Stage3HeadcountBackfillItem[] = [];
    let alreadyMatchingZeroOfficialCount = 0;

    for (const oj of officialZeroCandidates) {
      const prevWc = oj.worker_count === null ? 0 : Number(oj.worker_count);
      const nextWc = Number(oj.profile_headcount);
      const prevHcSource = oj.headcount_source;

      if (prevWc === nextWc && prevHcSource === 'شناسنامه') {
        alreadyMatchingZeroOfficialCount += 1;
        continue;
      }

      const hcReason = `جایگزینی تعداد نفرات رسمی صفر (جدول فهرست رسمی = ${oj.osa_total}) با مقدار تجمیع‌شده‌ی شناسنامه (profile_headcount = ${nextWc}) و ثبت headcount_source = 'شناسنامه'`;
      await run(
        `
        UPDATE exposure_jobs
        SET worker_count = $2,
            headcount_source = 'شناسنامه',
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [oj.id, nextWc]
      );

      if (prevWc !== nextWc) {
        await recordAudit({
          entity: 'exposure_jobs',
          entityId: oj.id,
          action: 'backfill_zero_official_worker_count',
          fieldName: 'worker_count',
          beforeJson: { value: oj.worker_count },
          afterJson: { value: nextWc },
          reason: hcReason,
        });
      }
      if (prevHcSource !== 'شناسنامه') {
        await recordAudit({
          entity: 'exposure_jobs',
          entityId: oj.id,
          action: 'set_headcount_source_passport',
          fieldName: 'headcount_source',
          beforeJson: { value: prevHcSource },
          afterJson: { value: 'شناسنامه' },
          reason: hcReason,
        });
      }

      updatedHeadcountJobs.push({
        jobId: oj.id,
        complexId: oj.complex_id,
        complexName: oj.complex_name,
        unitId: oj.unit_id,
        unitName: oj.unit_name,
        title: oj.title,
        officialOsaHeadcount: Number(oj.osa_total),
        previousWorkerCount: prevWc,
        newWorkerCount: nextWc,
        profileHeadcount: nextWc,
        previousHeadcountSource: prevHcSource,
        newHeadcountSource: 'شناسنامه',
      });
    }

    const afterCounts = await loadActiveCountsSnapshot(run);
    const totalDedupedRfr = nutritionMerges.reduce((s, m) => s + m.exactDuplicateRfrRemoved, 0);
    if (afterCounts.riskFactorResults !== beforeCounts.riskFactorResults - totalDedupedRfr) {
      throw new Error(
        `عدم تطابق تعداد risk_factor_results در مرحله ۳: قبل=${beforeCounts.riskFactorResults}, کسر تکراری دقیق=${totalDedupedRfr}, بعد=${afterCounts.riskFactorResults}`
      );
    }

    const viewCheckRows = await run<{ fact_risk_cnt: string | number; dim_org_cnt: string | number }>(
      `
      SELECT
        (SELECT COUNT(*) FROM vw_fact_risk) AS fact_risk_cnt,
        (SELECT COUNT(*) FROM vw_dim_org) AS dim_org_cnt;
      `
    );
    const vwFactRiskCount = Number(viewCheckRows[0]?.fact_risk_cnt ?? 0);
    const vwDimOrgCount = Number(viewCheckRows[0]?.dim_org_cnt ?? 0);
    if (vwFactRiskCount !== afterCounts.riskFactorResults) {
      throw new Error(
        `عدم تطابق vw_fact_risk (${vwFactRiskCount}) با risk_factor_results (${afterCounts.riskFactorResults}).`
      );
    }

    const officialCountRows = await run<{ official_cnt: string | number; non_official_cnt: string | number }>(
      `
      SELECT
        COUNT(*) FILTER (WHERE j.is_official = TRUE) AS official_cnt,
        COUNT(*) FILTER (WHERE j.is_official = FALSE) AS non_official_cnt
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      WHERE j.is_active = TRUE AND u.is_active = TRUE AND c.is_active = TRUE;
      `
    );

    report = {
      batchId,
      executedAt,
      transactionAtomic: true,
      auditRowsWritten,
      beforeCounts,
      afterCounts,
      vwFactRiskCount,
      vwDimOrgCount,
      authoritativeOfficialJobsCount: Number(officialCountRows[0]?.official_cnt ?? 0),
      nonOfficialJobsTotalCount: Number(officialCountRows[0]?.non_official_cnt ?? 0),
      nutritionUnitCleanup: {
        unitId: nutritionUnit.id,
        unitName: nutritionUnit.name,
        activeJobsBefore: nutritionJobsBefore.length,
        activeJobsAfter: Number(nutritionAfterRows[0]?.cnt ?? 0),
        totalRfrBefore: totalNutritionRfrBefore,
        totalRfrAfter: Number(totalNutritionRfrAfterRows[0]?.cnt ?? 0),
        merges: nutritionMerges,
      },
      hqReevaluation: {
        evaluatedNonOfficialCount: hqNonOfficialJobs.length,
        newlyMergedCount,
        newlyQueuedCount,
        totalPendingHqJobQueueCount: pendingHqQueueRows.length,
        totalPendingJobQueueCount: Number(totalPendingJobQueueRows[0]?.cnt ?? 0),
        highlightedItems,
        allPendingHqQueueItems: pendingHqQueueRows.map((q) => ({
          queueId: Number(q.id),
          unitName: q.unit_name,
          profileJobId: q.profile_job_id,
          profileJobTitle: q.profile_job_title,
          normalizedTitle: normalizeJobTitleForMatching(q.profile_job_title, {
            unitNames: [q.unit_name],
            companyNames: compNames,
          }),
          profileHeadcount: Number(q.profile_headcount ?? 0),
          candidateOfficialJobId: q.candidate_official_job_id,
          candidateOfficialJobTitle: q.candidate_official_job_title,
          candidateOfficialHeadcount: q.candidate_official_headcount === null ? null : Number(q.candidate_official_headcount),
          matchScore: Number(q.match_score ?? 0),
        })),
      },
      preservedPendingUnitQueueRows: pendingUnitQueueRows.map((q) => ({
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
      officialHeadcountBackfill: {
        updatedJobsCount: updatedHeadcountJobs.length,
        alreadyMatchingZeroOfficialCount,
        updatedJobs: updatedHeadcountJobs,
      },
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
      return mergeJobIntoTargetJobWithAudit({
        run,
        recordAudit,
        batchId,
        accumulateProfileHeadcount: false,
        ...params,
      });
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

      if (
        entry.entity === 'exposure_job_activities' &&
        entry.action === 'delete_exact_duplicate_activity'
      ) {
        const rowPayload = (entry.before_json.row ?? entry.before_json) as Record<string, unknown>;
        await run(
          `
          INSERT INTO exposure_job_activities
          SELECT * FROM jsonb_populate_record(NULL::exposure_job_activities, $1::jsonb)
          ON CONFLICT (id) DO NOTHING;
          `,
          [JSON.stringify(rowPayload)]
        );
        restoredAuditEntries += 1;
        continue;
      } else if (
        entry.entity === 'risk_assessments' &&
        entry.action === 'delete_empty_duplicate_assessment'
      ) {
        const rowPayload = (entry.before_json.row ?? entry.before_json) as Record<string, unknown>;
        await run(
          `
          INSERT INTO risk_assessments
          SELECT * FROM jsonb_populate_record(NULL::risk_assessments, $1::jsonb)
          ON CONFLICT (id) DO NOTHING;
          `,
          [JSON.stringify(rowPayload)]
        );
        await run(
          `SELECT setval(pg_get_serial_sequence('risk_assessments', 'id'), COALESCE((SELECT MAX(id) FROM risk_assessments), 1), true);`
        );
        restoredAuditEntries += 1;
        continue;
      } else if (
        entry.entity === 'exposure_activity_exposures' &&
        entry.action === 'delete_exact_duplicate_exposure'
      ) {
        const rowPayload = (entry.before_json.row ?? entry.before_json) as Record<string, unknown>;
        await run(
          `
          INSERT INTO exposure_activity_exposures
          SELECT * FROM jsonb_populate_record(NULL::exposure_activity_exposures, $1::jsonb)
          ON CONFLICT (id) DO NOTHING;
          `,
          [JSON.stringify(rowPayload)]
        );
        restoredAuditEntries += 1;
        continue;
      } else if (
        entry.entity === 'risk_factor_results' &&
        entry.action === 'delete_exact_duplicate_rfr'
      ) {
        const rowPayload = (entry.before_json.row ?? entry.before_json) as Record<string, unknown>;
        await run(
          `
          INSERT INTO risk_factor_results
          SELECT * FROM jsonb_populate_record(NULL::risk_factor_results, $1::jsonb)
          ON CONFLICT (id) DO NOTHING;
          `,
          [JSON.stringify(rowPayload)]
        );
        await run(
          `SELECT setval(pg_get_serial_sequence('risk_factor_results', 'id'), COALESCE((SELECT MAX(id) FROM risk_factor_results), 1), true);`
        );
        restoredAuditEntries += 1;
        continue;
      } else if (
        entry.entity === 'job_matching_review_queue' &&
        entry.action === 'close_job_queue_resolution'
      ) {
        await run(
          `
          UPDATE job_matching_review_queue
          SET status = $2,
              resolved_job_id = $3,
              resolved_by = $4,
              resolved_at = $5::timestamptz,
              match_reason = $6,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            Number(entry.entity_id),
            String(entry.before_json.status ?? 'pending'),
            (entry.before_json.resolved_job_id as string | null) ?? null,
            (entry.before_json.resolved_by as string | null) ?? null,
            (entry.before_json.resolved_at as string | null) ?? null,
            String(entry.before_json.match_reason ?? ''),
          ]
        );
        restoredAuditEntries += 1;
        continue;
      }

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
        } else if (field === 'source') {
          await run(`UPDATE exposure_jobs SET source = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            String(prevValue),
          ]);
        } else if (field === 'worker_count') {
          await run(`UPDATE exposure_jobs SET worker_count = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`, [
            entry.entity_id,
            Number(prevValue),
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
        } else if (field === 'merged_from_job_id') {
          await run(
            `UPDATE risk_assessments SET merged_from_job_id = $2 WHERE id = $1;`,
            [Number(entry.entity_id), prevValue as string | null]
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
      } else if (entry.entity === 'unit_mapping_review_queue' && entry.action === 'update_queue_metadata') {
        await run(
          `
          UPDATE unit_mapping_review_queue
          SET review_tag = $2,
              jobs_count = $3,
              rfr_count = $4,
              reason = $5,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            Number(entry.entity_id),
            String(entry.before_json.review_tag ?? ''),
            Number(entry.before_json.jobs_count ?? 0),
            Number(entry.before_json.rfr_count ?? 0),
            String(entry.before_json.reason ?? ''),
          ]
        );
        restoredAuditEntries += 1;
      } else if (
        entry.entity === 'unit_mapping_review_queue' &&
        entry.action === 'close_hq_expert_decision'
      ) {
        await run(
          `
          UPDATE unit_mapping_review_queue
          SET status = $2,
              target_complex_id = $3,
              target_complex_name = $4,
              suggested_unit_id = $5,
              suggested_unit_name = $6,
              review_tag = $7,
              reason = $8,
              resolved_unit_id = $9,
              resolved_by = $10,
              resolved_at = $11::timestamptz,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            Number(entry.entity_id),
            String(entry.before_json.status ?? 'pending'),
            (entry.before_json.target_complex_id as string | null) ?? null,
            (entry.before_json.target_complex_name as string | null) ?? null,
            (entry.before_json.suggested_unit_id as string | null) ?? null,
            (entry.before_json.suggested_unit_name as string | null) ?? null,
            String(entry.before_json.review_tag ?? 'نیاز به بررسی'),
            String(entry.before_json.reason ?? ''),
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

type AuditRecorder = (params: {
  entity: string;
  entityId: string;
  action: string;
  fieldName: string;
  beforeJson: Record<string, unknown> | null;
  afterJson: Record<string, unknown> | null;
  reason: string;
}) => Promise<void>;

async function isOrgDedupBatchCurrentlyApplied(run: SqlRunner, batchId: string): Promise<boolean> {
  const applyMaxRows = await run<{ max_id: string | number | null }>(
    `SELECT MAX(id) AS max_id FROM audit_log WHERE batch_id = $1;`,
    [batchId]
  );
  const rollbackMaxRows = await run<{ max_id: string | number | null }>(
    `
    SELECT MAX(id) AS max_id
    FROM audit_log
    WHERE entity = 'org_dedup_batch' AND entity_id = $1 AND action = 'org_dedup_rollback';
    `,
    [batchId]
  );
  return Number(applyMaxRows[0]?.max_id ?? 0) > Number(rollbackMaxRows[0]?.max_id ?? 0);
}

async function mergeJobIntoTargetJobWithAudit(params: {
  run: SqlRunner;
  recordAudit: AuditRecorder;
  batchId: string;
  sourceJobId: string;
  targetJobId: string;
  sourceUnitNameFallback: string;
  reason: string;
  accumulateProfileHeadcount?: boolean;
}): Promise<
  Stage1PaintJobMergeItem & {
    sourceWorkerCount: number;
    targetOfficialWorkerCount: number;
    targetProfileHeadcountAfter: number | null;
  }
> {
  const { run, recordAudit, batchId } = params;
  const srcRows = await run<
    DbJobRow & { worker_count: number; profile_headcount: number | null; headcount_source: string | null }
  >(
    `
    SELECT id, complex_id, unit_id, title, is_active, merged_into_job_id, is_official, source, worker_count, profile_headcount, headcount_source
    FROM exposure_jobs
    WHERE id = $1;
    `,
    [params.sourceJobId]
  );
  const dstRows = await run<
    DbJobRow & { worker_count: number; profile_headcount: number | null; headcount_source: string | null }
  >(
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

  // 3. Move risk_assessments (preserving merged_from_job_id so BI views keep every assessment stream!)
  const targetMaxVerRows = await run<{ max_ver: number | null }>(
    `SELECT MAX(version)::int AS max_ver FROM risk_assessments WHERE job_id = $1;`,
    [dstJob.id]
  );
  let nextVersion = Number(targetMaxVerRows[0]?.max_ver ?? 0);

  const raRows = await run<{
    id: number;
    job_id: string;
    version: number;
    merged_from_job_id: string | null;
  }>(
    `
    SELECT id, job_id, version, merged_from_job_id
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
    const nextMergedFromJobId = ra.merged_from_job_id ?? srcJob.id;

    await run(
      `
      UPDATE risk_assessments
      SET job_id = $2, version = $3, merged_from_job_id = $4
      WHERE id = $1;
      `,
      [ra.id, dstJob.id, targetVersion, nextMergedFromJobId]
    );
    // Log version & merged_from_job_id BEFORE job_id so DESC rollback restores job_id first (avoiding unique index conflicts)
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
    if (nextMergedFromJobId !== ra.merged_from_job_id) {
      await recordAudit({
        entity: 'risk_assessments',
        entityId: String(ra.id),
        action: 'record_merged_assessment_source_job',
        fieldName: 'merged_from_job_id',
        beforeJson: { value: ra.merged_from_job_id },
        afterJson: { value: nextMergedFromJobId },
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

  // 5. Preserve/accumulate source passport headcount on target job without touching official worker_count
  let nextProfileHeadcount = dstJob.profile_headcount;
  if (srcJob.worker_count !== null) {
    const srcHc = Number(srcJob.worker_count);
    const candidateProfileHc = params.accumulateProfileHeadcount
      ? Number(dstJob.profile_headcount ?? 0) + srcHc
      : dstJob.profile_headcount === null
        ? srcHc
        : dstJob.profile_headcount;

    if (candidateProfileHc !== dstJob.profile_headcount) {
      nextProfileHeadcount = candidateProfileHc;
      await run(
        `
        UPDATE exposure_jobs
        SET profile_headcount = $2, headcount_source = 'شناسنامه', updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [dstJob.id, candidateProfileHc]
      );
      await recordAudit({
        entity: 'exposure_jobs',
        entityId: dstJob.id,
        action: 'record_profile_headcount',
        fieldName: 'profile_headcount',
        beforeJson: { value: dstJob.profile_headcount },
        afterJson: { value: candidateProfileHc },
        reason: params.reason,
      });
      if (dstJob.headcount_source !== 'شناسنامه') {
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
    sourceWorkerCount: Number(srcJob.worker_count ?? 0),
    targetOfficialWorkerCount: Number(dstJob.worker_count ?? 0),
    targetProfileHeadcountAfter: nextProfileHeadcount,
  };
}

export const STAGE1B_EXPLICIT_QUEUE_TARGETS: Readonly<Record<number, { targetUnitId: string; targetUnitName: string }>> = {
  11: { targetUnitId: 'UNT-BSP-011', targetUnitName: 'تعمیرات PVC' },
  12: { targetUnitId: 'UNT-BSP-011', targetUnitName: 'تعمیرات PVC' },
  15: { targetUnitId: 'UNT-BSP-011', targetUnitName: 'تعمیرات PVC' },
  16: { targetUnitId: 'UNT-BSP-011', targetUnitName: 'تعمیرات PVC' },
  13: { targetUnitId: 'UNT-BSP-012', targetUnitName: 'سرویس های تعمیراتی PVC' },
  14: { targetUnitId: 'UNT-BSP-012', targetUnitName: 'سرویس های تعمیراتی PVC' },
  17: { targetUnitId: 'UNT-BSP-012', targetUnitName: 'سرویس های تعمیراتی PVC' },
  18: { targetUnitId: 'UNT-BSP-012', targetUnitName: 'سرویس های تعمیراتی PVC' },
  21: { targetUnitId: 'UNT-SPT-001', targetUnitName: 'حمل و نقل سنگین' },
  22: { targetUnitId: 'UNT-SPT-004', targetUnitName: 'ابزار دقیق' },
  25: { targetUnitId: 'UNT-SPT-002', targetUnitName: 'تعمیرگاه سنگین' },
  27: { targetUnitId: 'UNT-SPT-011', targetUnitName: 'جوشکاری' },
  28: { targetUnitId: 'UNT-SPT-001', targetUnitName: 'حمل و نقل سنگین' },
  30: { targetUnitId: 'UNT-SPT-001', targetUnitName: 'حمل و نقل سنگین' },
  // Overridden by expert from حمل و نقل سنگین -> تعمیرگاه سنگین:
  20: { targetUnitId: 'UNT-SPT-002', targetUnitName: 'تعمیرگاه سنگین' },
  24: { targetUnitId: 'UNT-SPT-002', targetUnitName: 'تعمیرگاه سنگین' },
  31: { targetUnitId: 'UNT-SPT-002', targetUnitName: 'تعمیرگاه سنگین' },
};

export const STAGE1B_CENTRAL_TREATMENT_UNIT_ID = 'UNT-MXB6IR9G-593';
export const STAGE1B_INDUSTRIAL_WATER_UNIT_ID = 'UNT-ABN-002';
export const STAGE1B_INDUSTRIAL_WASTE_UNIT_ID = 'UNT-ABN-003';

export const STAGE1B_NUTRITION_SOURCE_UNIT_ID = 'UNT-MXBKB31I-1MV-9437';
export const STAGE1B_NUTRITION_TARGET_UNIT_ID = 'UNT-MXBK4TZZ-941';

export const STAGE1B_PENDING_UNIT_IDS: ReadonlyArray<string> = [
  'UNT-MXBKB30U-1BQ-6054', // id=1 کارشناس ایمنی دفاتر پیمانکاران
  'UNT-MXBK4TZZ-941',      // id=19 برنامه ریزی- اداره تغذیه
  'UNT-MXBKB37R-424-5506', // id=23 برق
  'UNT-MXBKB37S-43E-1066', // id=26 انبار دار
  'UNT-MXBKB37V-45Z-5006', // id=29 برنامه ریز
];

export const STAGE2_WAREHOUSE_EXPLICIT_MERGES: ReadonlyArray<{
  sourceJobId: string;
  targetJobId: string;
}> = [
  { sourceJobId: 'EXP-JOB-MXBKB31U-1QV-8542', targetJobId: 'EXP-JOB-0619' }, // انبار دار 1 -> انبار دار
  { sourceJobId: 'EXP-JOB-MXBKB31U-1R5-7422', targetJobId: 'EXP-JOB-0619' }, // انبار دار 2 -> انبار دار
];

export async function runOrgDeduplicationStage1bQueueResolutions(options?: {
  syncLocalDb?: boolean;
}): Promise<Stage1bExecutionReport> {
  const shouldSyncLocalDb = options?.syncLocalDb !== false;
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const batchId = ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: Stage1bExecutionReport;

  await withDbTransaction(async (run) => {
    const beforeCounts = await loadActiveCountsSnapshot(run);

    if (!(await isOrgDedupBatchCurrentlyApplied(run, ORG_DEDUP_STAGE1_BATCH_ID))) {
      throw new Error('ابتدا باید مرحله ۱ اجرا شده باشد (batch مرحله ۱ فعال نیست).');
    }
    if (await isOrgDedupBatchCurrentlyApplied(run, batchId)) {
      throw new Error(
        `تصمیم‌های صف بررسی مرحله ۱ب قبلاً اعمال شده‌اند. برای اجرای مجدد ابتدا batch_id «${batchId}» را بازگردانی کنید.`
      );
    }

    let auditRowsWritten = 0;
    const recordAudit: AuditRecorder = async (params) => {
      await writeAuditEntry(run, { ...params, batchId });
      auditRowsWritten += 1;
    };

    const complexRows = await run<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE is_active = TRUE;`
    );
    const complexNameById = new Map(complexRows.map((c) => [c.id, c.name]));

    const transferJobAndActivitiesToUnit = async (params: {
      job: DbJobRow;
      sourceUnitName: string;
      targetComplexId: string;
      targetUnitId: string;
      reason: string;
    }): Promise<{ rfrTransferred: number; activitiesTagged: number }> => {
      const rfrTransferred = await countRfrForJobs(run, [params.job.id]);
      const complexChanged = params.job.complex_id !== params.targetComplexId;
      const unitChanged = params.job.unit_id !== params.targetUnitId;
      if (complexChanged || unitChanged) {
        await run(
          `
          UPDATE exposure_jobs
          SET complex_id = $2, unit_id = $3, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [params.job.id, params.targetComplexId, params.targetUnitId]
        );
        if (complexChanged) {
          await recordAudit({
            entity: 'exposure_jobs',
            entityId: params.job.id,
            action: 'transfer_complex',
            fieldName: 'complex_id',
            beforeJson: { value: params.job.complex_id },
            afterJson: { value: params.targetComplexId },
            reason: params.reason,
          });
        }
        if (unitChanged) {
          await recordAudit({
            entity: 'exposure_jobs',
            entityId: params.job.id,
            action: 'transfer_unit',
            fieldName: 'unit_id',
            beforeJson: { value: params.job.unit_id },
            afterJson: { value: params.targetUnitId },
            reason: params.reason,
          });
        }
      }

      const actRows = await run<DbActivityRow>(
        `SELECT id, job_id, source_unit_name FROM exposure_job_activities WHERE job_id = $1 ORDER BY id ASC;`,
        [params.job.id]
      );
      let activitiesTagged = 0;
      for (const act of actRows) {
        const nextSourceUnitName = act.source_unit_name || params.sourceUnitName;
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
      return { rfrTransferred, activitiesTagged };
    };

    const transferUnitAllToTarget = async (params: {
      sourceUnit: DbUnitRow;
      targetUnit: DbUnitRow;
      reason: string;
    }) => {
      const unitJobs = await run<DbJobRow>(
        `
        SELECT id, complex_id, unit_id, title, is_active, merged_into_job_id, is_official, source
        FROM exposure_jobs
        WHERE unit_id = $1 AND is_active = TRUE
        ORDER BY id ASC;
        `,
        [params.sourceUnit.id]
      );
      let rfrTransferred = 0;
      let activitiesTagged = 0;
      for (const job of unitJobs) {
        const stats = await transferJobAndActivitiesToUnit({
          job,
          sourceUnitName: params.sourceUnit.name,
          targetComplexId: params.targetUnit.complex_id,
          targetUnitId: params.targetUnit.id,
          reason: params.reason,
        });
        rfrTransferred += stats.rfrTransferred;
        activitiesTagged += stats.activitiesTagged;
      }

      if (params.sourceUnit.id !== params.targetUnit.id) {
        const unitScopedActions = await run<{ id: string; scope_id: string | null }>(
          `SELECT id, scope_id FROM corrective_actions WHERE scope_type = 'unit' AND scope_id = $1;`,
          [params.sourceUnit.id]
        );
        for (const ca of unitScopedActions) {
          await run(
            `UPDATE corrective_actions SET scope_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [ca.id, params.targetUnit.id]
          );
          await recordAudit({
            entity: 'corrective_actions',
            entityId: ca.id,
            action: 'transfer_unit_scope',
            fieldName: 'scope_id',
            beforeJson: { value: ca.scope_id },
            afterJson: { value: params.targetUnit.id },
            reason: params.reason,
          });
        }
      }

      await run(
        `
        UPDATE exposure_units
        SET is_active = FALSE, merged_into_unit_id = $2, is_official = FALSE
        WHERE id = $1;
        `,
        [params.sourceUnit.id, params.targetUnit.id]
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
        afterJson: { value: params.targetUnit.id },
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
        [params.targetUnit.id, params.sourceUnit.name, params.sourceUnit.complex_id, batchId]
      );

      return {
        jobsTransferred: unitJobs.length,
        rfrTransferred,
        activitiesTagged,
      };
    };

    const queueRows = await run<{
      id: number;
      source_complex_id: string | null;
      source_complex_name: string | null;
      source_unit_id: string;
      source_unit_name: string;
      target_complex_id: string | null;
      suggested_unit_id: string | null;
      suggested_unit_name: string | null;
      jobs_count: number;
      rfr_count: number;
      review_tag: string;
      reason: string;
      status: string;
      resolved_unit_id: string | null;
      resolved_by: string | null;
      resolved_at: string | Date | null;
    }>(
      `
      SELECT id, source_complex_id, source_complex_name, source_unit_id, source_unit_name,
             target_complex_id, suggested_unit_id, suggested_unit_name, jobs_count, rfr_count,
             review_tag, reason, status, resolved_unit_id, resolved_by, resolved_at
      FROM unit_mapping_review_queue
      WHERE status = 'pending'
      ORDER BY id ASC;
      `
    );

    const queueById = new Map(queueRows.map((q) => [Number(q.id), q]));

    // 1. Apply 17 explicit unit queue approvals (11..18, 20..22, 24, 25, 27, 28, 30, 31)
    const approvedUnitMerges: Stage1bExecutionReport['approvedUnitMerges'] = [];
    for (const [qIdStr, rule] of Object.entries(STAGE1B_EXPLICIT_QUEUE_TARGETS)) {
      const qId = Number(qIdStr);
      const q = queueById.get(qId);
      if (!q) {
        throw new Error(`ردیف صف بررسی واحد id=${qId} با وضعیت pending یافت نشد.`);
      }

      const srcUnitRows = await run<DbUnitRow>(
        `SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source FROM exposure_units WHERE id = $1 AND is_active = TRUE;`,
        [q.source_unit_id]
      );
      const dstUnitRows = await run<DbUnitRow>(
        `SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source FROM exposure_units WHERE id = $1 AND is_active = TRUE;`,
        [rule.targetUnitId]
      );
      const srcUnit = srcUnitRows[0];
      const dstUnit = dstUnitRows[0];
      if (!srcUnit || !dstUnit) {
        throw new Error(`واحد مبدأ (${q.source_unit_id}) یا مقصد (${rule.targetUnitId}) برای صف id=${qId} فعال نیست.`);
      }

      const overrodeSuggestion = Boolean(q.suggested_unit_id && q.suggested_unit_id !== dstUnit.id);
      const reason = `تصمیم کارشناس روی صف بررسی واحد (id=${qId}): ادغام «${srcUnit.name}» در واحد رسمی «${dstUnit.name}» (${overrodeSuggestion ? 'اصلاح پیشنهاد به تعمیرگاه سنگین' : 'تأیید پیشنهاد'})`;

      const stats = await transferUnitAllToTarget({
        sourceUnit: srcUnit,
        targetUnit: dstUnit,
        reason,
      });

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
        [qId, dstUnit.id]
      );
      await recordAudit({
        entity: 'unit_mapping_review_queue',
        entityId: String(qId),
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
          resolved_unit_id: dstUnit.id,
          resolved_by: 'expert',
        },
        reason,
      });

      approvedUnitMerges.push({
        queueId: qId,
        complexId: dstUnit.complex_id,
        complexName: complexNameById.get(dstUnit.complex_id) ?? dstUnit.complex_id,
        sourceUnitId: srcUnit.id,
        sourceUnitName: srcUnit.name,
        targetUnitId: dstUnit.id,
        targetUnitName: dstUnit.name,
        overrodeSuggestion,
        jobsTransferred: stats.jobsTransferred,
        rfrTransferred: stats.rfrTransferred,
        activitiesTagged: stats.activitiesTagged,
      });
    }

    // 2. Queue id=10 (تصفیه خانه مرکزی) -> Per-job "شغل‌اول" split between آب صنعتی & پساب صنعتی
    const tphQueue = queueById.get(10);
    if (!tphQueue) {
      throw new Error('ردیف صف id=10 (تصفیه خانه مرکزی) با وضعیت pending یافت نشد.');
    }
    const tphUnitRows = await run<DbUnitRow>(
      `SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source FROM exposure_units WHERE id = $1 AND is_active = TRUE;`,
      [STAGE1B_CENTRAL_TREATMENT_UNIT_ID]
    );
    const waterUnitRows = await run<DbUnitRow>(
      `SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source FROM exposure_units WHERE id = $1 AND is_active = TRUE;`,
      [STAGE1B_INDUSTRIAL_WATER_UNIT_ID]
    );
    const wasteUnitRows = await run<DbUnitRow>(
      `SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source FROM exposure_units WHERE id = $1 AND is_active = TRUE;`,
      [STAGE1B_INDUSTRIAL_WASTE_UNIT_ID]
    );
    const tphUnit = tphUnitRows[0];
    const waterUnit = waterUnitRows[0];
    const wasteUnit = wasteUnitRows[0];
    if (!tphUnit || !waterUnit || !wasteUnit) {
      throw new Error('واحدهای تصفیه خانه مرکزی، آب صنعتی یا پساب صنعتی در آب‌نیرو یافت نشدند.');
    }

    // Load official jobs & existing passport occupation in both target units for true شغل‌اول matching
    const abnTargetUnitIds = [waterUnit.id, wasteUnit.id];
    const abnUnitJobs = await run<DbJobRow & { worker_count: number; is_osa_official: boolean }>(
      `
      SELECT j.id, j.complex_id, j.unit_id, j.title, j.is_active, j.merged_into_job_id,
             j.is_official, j.source, j.worker_count,
             EXISTS (
               SELECT 1 FROM org_summary_assessment osa WHERE osa.matched_job_id = j.id
             ) AS is_osa_official
      FROM exposure_jobs j
      WHERE j.unit_id = ANY($1::text[]) AND j.is_active = TRUE
      ORDER BY j.unit_id, j.id;
      `,
      [abnTargetUnitIds] as unknown as never[]
    );
    const abnUnitNames = [tphUnit.name, waterUnit.name, wasteUnit.name, 'تصفیه خانه'];
    const compNames = complexRows.map((c) => c.name);
    const officialByTargetUnit = new Map<string, Array<(typeof abnUnitJobs)[number]>>([
      [waterUnit.id, abnUnitJobs.filter((j) => j.unit_id === waterUnit.id && j.is_osa_official)],
      [wasteUnit.id, abnUnitJobs.filter((j) => j.unit_id === wasteUnit.id && j.is_osa_official)],
    ]);
    // Track which official jobs already have at least one same-unit passport job attached
    const occupiedOfficialJobIds = new Set<string>();
    for (const targetUnitId of abnTargetUnitIds) {
      const offs = officialByTargetUnit.get(targetUnitId) ?? [];
      const pass = abnUnitJobs.filter((j) => j.unit_id === targetUnitId && !j.is_osa_official);
      for (const pj of pass) {
        const pNorm = normalizeJobTitleForMatching(pj.title, { unitNames: abnUnitNames, companyNames: compNames });
        for (const oj of offs) {
          const oNorm = normalizeJobTitleForMatching(oj.title, { unitNames: abnUnitNames, companyNames: compNames });
          const sc = scoreJobPair({
            officialTitleNormalized: oNorm,
            passportTitleNormalized: pNorm,
            officialHeadcount: oj.worker_count,
            passportHeadcount: pj.worker_count,
          });
          if (pNorm === oNorm || (sc.score >= 0.9 && sc.roleCompatibility === 'compatible')) {
            occupiedOfficialJobIds.add(oj.id);
          }
        }
      }
    }

    const tphJobs = await run<DbJobRow & { worker_count: number }>(
      `
      SELECT id, complex_id, unit_id, title, is_active, merged_into_job_id, is_official, source, worker_count
      FROM exposure_jobs
      WHERE unit_id = $1 AND is_active = TRUE
      ORDER BY id ASC;
      `,
      [tphUnit.id]
    );

    const centralTreatmentMoves: Stage1bCentralTreatmentJobMove[] = [];
    for (const job of tphJobs) {
      const pNorm = normalizeJobTitleForMatching(job.title, {
        unitNames: abnUnitNames,
        companyNames: compNames,
      });

      const scoreUnit = (unitObj: DbUnitRow) => {
        const offs = officialByTargetUnit.get(unitObj.id) ?? [];
        let best: {
          oj: (typeof offs)[number];
          score: number;
          identical: boolean;
          unoccupied: boolean;
          headcountMatches: boolean;
        } | null = null;
        for (const oj of offs) {
          const oNorm = normalizeJobTitleForMatching(oj.title, {
            unitNames: abnUnitNames,
            companyNames: compNames,
          });
          const sc = scoreJobPair({
            officialTitleNormalized: oNorm,
            passportTitleNormalized: pNorm,
            officialHeadcount: oj.worker_count,
            passportHeadcount: job.worker_count,
          });
          if (sc.roleCompatibility === 'incompatible') continue;
          const identical = pNorm.length > 0 && pNorm === oNorm;
          if (!identical && sc.score < 0.78) continue;
          const cand = {
            oj,
            score: sc.score,
            identical,
            unoccupied: !occupiedOfficialJobIds.has(oj.id),
            headcountMatches: sc.headcountMatches === true,
          };
          if (
            !best ||
            Number(cand.identical) > Number(best.identical) ||
            (cand.identical === best.identical && cand.score > best.score) ||
            (cand.identical === best.identical && cand.score === best.score && Number(cand.unoccupied) > Number(best.unoccupied))
          ) {
            best = cand;
          }
        }
        return best;
      };

      const waterMatch = scoreUnit(waterUnit);
      const wasteMatch = scoreUnit(wasteUnit);

      let chosenUnit = waterUnit;
      let chosenMatch = waterMatch;
      let method = 'شغل‌اول: بی‌معادل -> پیش‌فرض آب صنعتی';

      if (waterMatch && !wasteMatch) {
        chosenUnit = waterUnit;
        chosenMatch = waterMatch;
        method = 'شغل‌اول: معادل یکتا در آب صنعتی';
      } else if (wasteMatch && !waterMatch) {
        chosenUnit = wasteUnit;
        chosenMatch = wasteMatch;
        method = 'شغل‌اول: معادل یکتا در پساب صنعتی';
      } else if (waterMatch && wasteMatch) {
        if (wasteMatch.score > waterMatch.score) {
          chosenUnit = wasteUnit;
          chosenMatch = wasteMatch;
          method = 'شغل‌اول: امتیاز بالاتر در پساب صنعتی';
        } else if (waterMatch.score > wasteMatch.score) {
          chosenUnit = waterUnit;
          chosenMatch = waterMatch;
          method = 'شغل‌اول: امتیاز بالاتر در آب صنعتی';
        } else if (wasteMatch.unoccupied && !waterMatch.unoccupied) {
          chosenUnit = wasteUnit;
          chosenMatch = wasteMatch;
          method = 'شغل‌اول: معادل بدون پرسنلِ همتا در پساب صنعتی';
        } else if (waterMatch.unoccupied && !wasteMatch.unoccupied) {
          chosenUnit = waterUnit;
          chosenMatch = waterMatch;
          method = 'شغل‌اول: معادل بدون پرسنلِ همتا در آب صنعتی';
        } else {
          chosenUnit = waterUnit;
          chosenMatch = waterMatch;
          method = 'شغل‌اول: تساوی در هر دو واحد -> پیش‌فرض آب صنعتی';
        }
      }

      const reason = `تصمیم کارشناس برای «تصفیه خانه مرکزی» (id=10، ${method}): انتقال «${job.title}» به «${chosenUnit.name}» با حفظ source_unit_name`;
      const moveStats = await transferJobAndActivitiesToUnit({
        job,
        sourceUnitName: tphUnit.name,
        targetComplexId: chosenUnit.complex_id,
        targetUnitId: chosenUnit.id,
        reason,
      });
      centralTreatmentMoves.push({
        jobId: job.id,
        jobTitle: job.title,
        workerCount: Number(job.worker_count ?? 0),
        rfrCount: moveStats.rfrTransferred,
        targetUnitId: chosenUnit.id,
        targetUnitName: chosenUnit.name,
        matchedOfficialJobId: chosenMatch?.oj.id ?? null,
        matchedOfficialJobTitle: chosenMatch?.oj.title ?? null,
        method,
      });
    }

    const tphDeactReason = `تصمیم کارشناس (id=10): غیرفعال‌سازی «تصفیه خانه مرکزی» پس از انتقال شغل‌اول ۷ شغل به آب صنعتی و پساب صنعتی`;
    await run(
      `
      UPDATE exposure_units
      SET is_active = FALSE, merged_into_unit_id = $2, is_official = FALSE
      WHERE id = $1;
      `,
      [tphUnit.id, waterUnit.id]
    );
    await recordAudit({
      entity: 'exposure_units',
      entityId: tphUnit.id,
      action: 'deactivate_merged_unit',
      fieldName: 'is_active',
      beforeJson: { value: tphUnit.is_active },
      afterJson: { value: false },
      reason: tphDeactReason,
    });
    await recordAudit({
      entity: 'exposure_units',
      entityId: tphUnit.id,
      action: 'set_merged_into_unit',
      fieldName: 'merged_into_unit_id',
      beforeJson: { value: tphUnit.merged_into_unit_id },
      afterJson: { value: waterUnit.id },
      reason: tphDeactReason,
    });
    if (tphUnit.is_official) {
      await recordAudit({
        entity: 'exposure_units',
        entityId: tphUnit.id,
        action: 'mark_non_official',
        fieldName: 'is_official',
        beforeJson: { value: tphUnit.is_official },
        afterJson: { value: false },
        reason: tphDeactReason,
      });
    }
    for (const targetU of [waterUnit, wasteUnit]) {
      await run(
        `
        INSERT INTO unit_alias (unit_id, alias_name, source_complex_id, source, batch_id)
        VALUES ($1, $2, $3, 'شناسنامه', $4)
        ON CONFLICT (unit_id, alias_name) DO NOTHING;
        `,
        [targetU.id, tphUnit.name, tphUnit.complex_id, batchId]
      );
    }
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
      [tphQueue.id, waterUnit.id]
    );
    await recordAudit({
      entity: 'unit_mapping_review_queue',
      entityId: String(tphQueue.id),
      action: 'approve_queue_mapping',
      fieldName: 'status',
      beforeJson: {
        status: tphQueue.status,
        resolved_unit_id: tphQueue.resolved_unit_id,
        resolved_by: tphQueue.resolved_by,
        resolved_at: tphQueue.resolved_at ? String(tphQueue.resolved_at) : null,
      },
      afterJson: {
        status: 'approved',
        resolved_unit_id: waterUnit.id,
        resolved_by: 'expert',
      },
      reason: tphDeactReason,
    });

    // 3. Queue id=2 -> id=19 («برنامه ریزی- اداره تغذیه» in CMP-HQ; keep is_official=false & tag «تعیین مجتمع اداره تغذیه»)
    const nutSrcQ = queueById.get(2);
    const nutDstQ = queueById.get(19);
    if (!nutSrcQ || !nutDstQ) {
      throw new Error('ردیف‌های صف id=2 یا id=19 (برنامه ریزی- اداره تغذیه) با وضعیت pending یافت نشدند.');
    }
    const nutSrcUnitRows = await run<DbUnitRow>(
      `SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source FROM exposure_units WHERE id = $1 AND is_active = TRUE;`,
      [nutSrcQ.source_unit_id]
    );
    const nutDstUnitRows = await run<DbUnitRow>(
      `SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source FROM exposure_units WHERE id = $1 AND is_active = TRUE;`,
      [nutDstQ.source_unit_id]
    );
    const nutSrcUnit = nutSrcUnitRows[0];
    const nutDstUnit = nutDstUnitRows[0];
    if (!nutSrcUnit || !nutDstUnit) {
      throw new Error('واحدهای مبدأ یا مقصد «برنامه ریزی- اداره تغذیه» فعال نیستند.');
    }

    const nutReason = `تصمیم کارشناس (اداره تغذیه): ادغام واحد همنام id=2 (${nutSrcUnit.id}) در id=19 (${nutDstUnit.id}) در ادارات ستادی با حفظ is_official=false`;
    const nutStats = await transferUnitAllToTarget({
      sourceUnit: nutSrcUnit,
      targetUnit: nutDstUnit,
      reason: nutReason,
    });

    // Ensure surviving UNT-MXBK4TZZ-941 has is_official = FALSE and source = 'شناسنامه'
    if (nutDstUnit.is_official || nutDstUnit.source !== 'شناسنامه') {
      await run(
        `UPDATE exposure_units SET is_official = FALSE, source = 'شناسنامه' WHERE id = $1;`,
        [nutDstUnit.id]
      );
      if (nutDstUnit.is_official) {
        await recordAudit({
          entity: 'exposure_units',
          entityId: nutDstUnit.id,
          action: 'mark_non_official',
          fieldName: 'is_official',
          beforeJson: { value: nutDstUnit.is_official },
          afterJson: { value: false },
          reason: nutReason,
        });
      }
      if (nutDstUnit.source !== 'شناسنامه') {
        await recordAudit({
          entity: 'exposure_units',
          entityId: nutDstUnit.id,
          action: 'set_unit_source',
          fieldName: 'source',
          beforeJson: { value: nutDstUnit.source },
          afterJson: { value: 'شناسنامه' },
          reason: nutReason,
        });
      }
    }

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
      [nutSrcQ.id, nutDstUnit.id]
    );
    await recordAudit({
      entity: 'unit_mapping_review_queue',
      entityId: String(nutSrcQ.id),
      action: 'approve_queue_mapping',
      fieldName: 'status',
      beforeJson: {
        status: nutSrcQ.status,
        resolved_unit_id: nutSrcQ.resolved_unit_id,
        resolved_by: nutSrcQ.resolved_by,
        resolved_at: nutSrcQ.resolved_at ? String(nutSrcQ.resolved_at) : null,
      },
      afterJson: {
        status: 'approved',
        resolved_unit_id: nutDstUnit.id,
        resolved_by: 'expert',
      },
      reason: nutReason,
    });

    const totalNutJobsRows = await run<{ id: string }>(
      `SELECT id FROM exposure_jobs WHERE unit_id = $1 AND is_active = TRUE;`,
      [nutDstUnit.id]
    );
    const totalNutRfr = await countRfrForJobs(
      run,
      totalNutJobsRows.map((j) => j.id)
    );
    const nextNutTag = 'تعیین مجتمع اداره تغذیه';
    const nextNutReason = `واحد ادغام‌شده از صف id=2 + id=19 با وضعیت غیررسمی؛ تعیین مجتمع مقصد (ادارات ستادی vs خدمات و پشتیبانی / رستوران) نیازمند تصمیم کارشناس است`;
    await run(
      `
      UPDATE unit_mapping_review_queue
      SET review_tag = $2,
          jobs_count = $3,
          rfr_count = $4,
          reason = $5,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [nutDstQ.id, nextNutTag, totalNutJobsRows.length, totalNutRfr, nextNutReason]
    );
    await recordAudit({
      entity: 'unit_mapping_review_queue',
      entityId: String(nutDstQ.id),
      action: 'update_queue_metadata',
      fieldName: 'review_tag',
      beforeJson: {
        review_tag: nutDstQ.review_tag,
        jobs_count: Number(nutDstQ.jobs_count),
        rfr_count: Number(nutDstQ.rfr_count),
        reason: nutDstQ.reason,
      },
      afterJson: {
        review_tag: nextNutTag,
        jobs_count: totalNutJobsRows.length,
        rfr_count: totalNutRfr,
        reason: nextNutReason,
      },
      reason: nutReason,
    });

    const afterCounts = await loadActiveCountsSnapshot(run);
    if (afterCounts.riskFactorResults !== beforeCounts.riskFactorResults) {
      throw new Error(
        `عدم تطابق تعداد risk_factor_results در مرحله ۱ب: قبل=${beforeCounts.riskFactorResults}, بعد=${afterCounts.riskFactorResults}`
      );
    }
    if (beforeCounts.units - afterCounts.units !== 19) {
      throw new Error(
        `انتظار می‌رفت ۱۹ واحد غیرفعال شود (${beforeCounts.units} -> ${beforeCounts.units - 19})، اما تعداد بعد=${afterCounts.units} شد.`
      );
    }

    const pendingAfter = await run<{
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
      SELECT id, source_complex_id, source_complex_name, source_unit_id, source_unit_name,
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
      approvedUnitMerges,
      centralTreatmentSplit: {
        queueId: tphQueue.id,
        sourceUnitId: tphUnit.id,
        sourceUnitName: tphUnit.name,
        jobs: centralTreatmentMoves,
      },
      nutritionMerge: {
        mergedQueueId: nutSrcQ.id,
        sourceUnitId: nutSrcUnit.id,
        targetQueueId: nutDstQ.id,
        targetUnitId: nutDstUnit.id,
        unitName: nutDstUnit.name,
        jobsTransferred: nutStats.jobsTransferred,
        totalJobsInRemainingUnit: totalNutJobsRows.length,
        totalRfrInRemainingUnit: totalNutRfr,
        reviewTag: nextNutTag,
      },
      pendingQueueRows: pendingAfter.map((q) => ({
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

export async function runOrgDeduplicationStage2(options?: {
  syncLocalDb?: boolean;
}): Promise<Stage2ExecutionReport> {
  const shouldSyncLocalDb = options?.syncLocalDb !== false;
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const batchId = ORG_DEDUP_STAGE2_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: Stage2ExecutionReport;

  await withDbTransaction(async (run) => {
    const beforeCounts = await loadActiveCountsSnapshot(run);

    if (!(await isOrgDedupBatchCurrentlyApplied(run, ORG_DEDUP_STAGE1_BATCH_ID))) {
      throw new Error('ابتدا باید مرحله ۱ اجرا شده باشد.');
    }
    if (!(await isOrgDedupBatchCurrentlyApplied(run, ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID))) {
      throw new Error('ابتدا باید تصمیم‌های صف بررسی واحد (مرحله ۱ب) اعمال شده باشند.');
    }
    if (await isOrgDedupBatchCurrentlyApplied(run, batchId)) {
      throw new Error(
        `مرحله ۲ (ادغام مشاغل) قبلاً اجرا شده است. برای اجرای مجدد ابتدا batch_id «${batchId}» را بازگردانی کنید.`
      );
    }

    let auditRowsWritten = 0;
    const recordAudit: AuditRecorder = async (params) => {
      await writeAuditEntry(run, { ...params, batchId });
      auditRowsWritten += 1;
    };

    // 1. Determine authoritative official job IDs from org_summary_assessment.matched_job_id (806 active jobs)
    const officialIdRows = await run<{ matched_job_id: string }>(
      `
      SELECT DISTINCT matched_job_id
      FROM org_summary_assessment
      WHERE matched_job_id IS NOT NULL;
      `
    );
    const officialIdSet = new Set(officialIdRows.map((r) => r.matched_job_id));

    const allActiveJobs = await run<
      DbJobRow & {
        worker_count: number;
        profile_headcount: number | null;
        headcount_source: string | null;
        complex_name: string;
        unit_name: string;
      }
    >(
      `
      SELECT j.id, j.complex_id, j.unit_id, j.title, j.is_active, j.merged_into_job_id,
             j.is_official, j.source, j.worker_count, j.profile_headcount, j.headcount_source,
             c.name AS complex_name, u.name AS unit_name
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      WHERE j.is_active = TRUE AND u.is_active = TRUE AND c.is_active = TRUE
      ORDER BY j.complex_id ASC, j.unit_id ASC, j.id ASC;
      `
    );

    // Synchronize authoritative is_official & source flags on every active job (audited for rollback)
    for (const job of allActiveJobs) {
      const shouldBeOfficial = officialIdSet.has(job.id);
      const nextSource = shouldBeOfficial ? 'فهرست رسمی' : 'شناسنامه';
      if (job.is_official !== shouldBeOfficial || job.source !== nextSource) {
        await run(
          `
          UPDATE exposure_jobs
          SET is_official = $2, source = $3, updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [job.id, shouldBeOfficial, nextSource]
        );
        if (job.is_official !== shouldBeOfficial) {
          await recordAudit({
            entity: 'exposure_jobs',
            entityId: job.id,
            action: shouldBeOfficial ? 'mark_official_job' : 'mark_passport_job',
            fieldName: 'is_official',
            beforeJson: { value: job.is_official },
            afterJson: { value: shouldBeOfficial },
            reason: `همگام‌سازی برچسب شغل رسمی/شناسنامه براساس فهرست رسمی (org_summary_assessment) پیش از ادغام مرحله ۲`,
          });
          job.is_official = shouldBeOfficial;
        }
        if (job.source !== nextSource) {
          await recordAudit({
            entity: 'exposure_jobs',
            entityId: job.id,
            action: 'sync_job_source',
            fieldName: 'source',
            beforeJson: { value: job.source },
            afterJson: { value: nextSource },
            reason: `همگام‌سازی فیلد source پیش از ادغام مرحله ۲`,
          });
          job.source = nextSource;
        }
      }
    }

    const stage2bAlreadyApplied = await isOrgDedupBatchCurrentlyApplied(
      run,
      ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID
    );
    const pendingUnitIdSet = stage2bAlreadyApplied
      ? new Set([...STAGE1B_PENDING_UNIT_IDS, ...STAGE2B_HQ_EXPERT_UNIT_IDS])
      : new Set(STAGE1B_PENDING_UNIT_IDS);
    const activeComplexRows = await run<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE is_active = TRUE;`
    );
    const compNames = activeComplexRows.map((c) => c.name);

    const officialJobsByUnit = new Map<string, Array<(typeof allActiveJobs)[number]>>();
    const allJobsById = new Map(allActiveJobs.map((j) => [j.id, j]));
    for (const j of allActiveJobs) {
      if (!officialIdSet.has(j.id)) continue;
      const arr = officialJobsByUnit.get(j.unit_id) ?? [];
      arr.push(j);
      officialJobsByUnit.set(j.unit_id, arr);
    }

    const pendingUnitJobs = allActiveJobs.filter(
      (j) => !officialIdSet.has(j.id) && pendingUnitIdSet.has(j.unit_id)
    );
    const nonPendingPassportJobs = allActiveJobs.filter(
      (j) => !officialIdSet.has(j.id) && !pendingUnitIdSet.has(j.unit_id)
    );

    const mergedJobs: Stage2MergedJobItem[] = [];
    const mergedSourceIds = new Set<string>();
    const claimedOfficialIds = new Set<string>();
    const catATargetCounts = new Map<string, number>();

    // Helper to execute a merge and push detailed telemetry
    const executeStage2Merge = async (params: {
      category: Stage2MergedJobItem['category'];
      matchType: Stage2MergedJobItem['matchType'];
      sourceJob: (typeof allActiveJobs)[number];
      targetJob: (typeof allActiveJobs)[number];
      score: number;
      reason: string;
    }) => {
      const m = await mergeJobIntoTargetJobWithAudit({
        run,
        recordAudit,
        batchId,
        sourceJobId: params.sourceJob.id,
        targetJobId: params.targetJob.id,
        sourceUnitNameFallback: params.sourceJob.unit_name,
        reason: params.reason,
        accumulateProfileHeadcount: true,
      });
      mergedSourceIds.add(params.sourceJob.id);
      claimedOfficialIds.add(params.targetJob.id);
      // Keep in-memory target profile_headcount up to date if needed
      params.targetJob.profile_headcount = m.targetProfileHeadcountAfter;
      mergedJobs.push({
        category: params.category,
        matchType: params.matchType,
        complexId: params.targetJob.complex_id,
        complexName: params.targetJob.complex_name,
        unitId: params.targetJob.unit_id,
        unitName: params.targetJob.unit_name,
        sourceJobId: params.sourceJob.id,
        sourceJobTitle: params.sourceJob.title,
        sourceWorkerCount: Number(params.sourceJob.worker_count ?? 0),
        targetJobId: params.targetJob.id,
        targetJobTitle: params.targetJob.title,
        targetOfficialWorkerCount: Number(params.targetJob.worker_count ?? 0),
        targetProfileHeadcountAfter: m.targetProfileHeadcountAfter,
        score: params.score,
        activitiesMoved: m.activitiesMoved,
        exposuresMoved: m.exposuresMoved,
        assessmentsMoved: m.assessmentsMoved,
        rfrMoved: m.rfrMoved,
      });
    };

    // 2. Expert-approved warehouse merges (انبار دار 1 & انبار دار 2 -> انبار دار EXP-JOB-0619)
    let warehouseExpertMergedCount = 0;
    for (const pair of STAGE2_WAREHOUSE_EXPLICIT_MERGES) {
      const src = allJobsById.get(pair.sourceJobId);
      const dst = allJobsById.get(pair.targetJobId);
      if (!src || !dst) {
        throw new Error(`شغل انبار مبدأ یا مقصد (${pair.sourceJobId} -> ${pair.targetJobId}) فعال نیست.`);
      }
      await executeStage2Merge({
        category: 'انبارها',
        matchType: 'expert_warehouse',
        sourceJob: src,
        targetJob: dst,
        score: 1,
        reason: `تصمیم تأییدشده‌ی کارشناس برای انبارها: ادغام «${src.title}» (${src.id}) در شغل رسمی «${dst.title}» (${dst.id}) با حفظ تعداد رسمی و تجمیع سرشمار شناسنامه`,
      });
      warehouseExpertMergedCount += 1;
    }

    // 3. Classify remaining non-pending passport jobs: Category الف vs Category ب vs Category ج
    type ScoredCand = {
      oj: (typeof allActiveJobs)[number];
      oNorm: string;
      score: number;
      headcountMatches: boolean | null;
      roleCompatibility: 'compatible' | 'review_only' | 'incompatible';
      conflict: boolean;
      identical: boolean;
    };

    const scoreAgainstUnitOfficials = (pj: (typeof allActiveJobs)[number]) => {
      const offs = officialJobsByUnit.get(pj.unit_id) ?? [];
      const uNames = [pj.unit_name, ...offs.map((o) => o.unit_name)];
      const pNorm = normalizeJobTitleForMatching(pj.title, {
        unitNames: uNames,
        companyNames: compNames,
      });
      const scored: ScoredCand[] = offs
        .map((oj) => {
          const oNorm = normalizeJobTitleForMatching(oj.title, {
            unitNames: uNames,
            companyNames: compNames,
          });
          const s = scoreJobPair({
            officialTitleNormalized: oNorm,
            passportTitleNormalized: pNorm,
            officialHeadcount: oj.worker_count,
            passportHeadcount: pj.worker_count,
          });
          const conflict = hasConflictingSpecialtyDiscipline(pNorm, oNorm);
          const identical = pNorm.length > 0 && pNorm === oNorm;
          return {
            oj,
            oNorm,
            score: s.score,
            headcountMatches: s.headcountMatches,
            roleCompatibility: s.roleCompatibility,
            conflict,
            identical,
          };
        })
        .sort(
          (a, b) =>
            Number(b.identical) - Number(a.identical) ||
            b.score - a.score ||
            Number(b.headcountMatches === true) - Number(a.headcountMatches === true)
        );
      return { pNorm, scored };
    };

    interface PlannedCatAMerge {
      pj: (typeof allActiveJobs)[number];
      best: ScoredCand;
    }
    const plannedCatAMerges: PlannedCatAMerge[] = [];
    const remainingAfterCatA: Array<{
      pj: (typeof allActiveJobs)[number];
      pNorm: string;
      scored: ScoredCand[];
    }> = [];

    for (const pj of nonPendingPassportJobs) {
      if (mergedSourceIds.has(pj.id)) continue;
      const { pNorm, scored } = scoreAgainstUnitOfficials(pj);
      const compat = scored.filter(
        (c) => !c.conflict && (c.identical || (c.score >= 0.9 && c.roleCompatibility === 'compatible'))
      );
      const hasClearWinner =
        compat.length === 1 ||
        (compat.length > 1 && compat[0].identical && !compat[1].identical) ||
        (compat.length > 1 && compat[0].score - compat[1].score >= 0.05);

      if (hasClearWinner) {
        const target = compat[0].oj;
        catATargetCounts.set(target.id, (catATargetCounts.get(target.id) ?? 0) + 1);
        plannedCatAMerges.push({ pj, best: compat[0] });
      } else {
        remainingAfterCatA.push({ pj, pNorm, scored });
      }
    }

    // Execute Category الف merges (1-to-1 and valid چند‌به‌یک replicate groups)
    let categoryAMergedJobsCount = 0;
    for (const item of plannedCatAMerges) {
      const target = item.best.oj;
      const isManyToOne = (catATargetCounts.get(target.id) ?? 0) > 1;
      const matchType: Stage2MergedJobItem['matchType'] = isManyToOne ? 'many_to_1' : 'exact_1to1';
      await executeStage2Merge({
        category: 'الف',
        matchType,
        sourceJob: item.pj,
        targetJob: target,
        score: item.best.score,
        reason: `مرحله ۲ (دسته‌ی الف - ${isManyToOne ? 'چند‌به‌یک' : 'یک‌به‌یک'}، امتیاز ${item.best.score.toFixed(2)}): ادغام «${item.pj.title}» (${item.pj.id}) در شغل رسمی «${target.title}» (${target.id}) در واحد «${target.unit_name}»`,
      });
      categoryAMergedJobsCount += 1;
    }

    // 4. Category ب classification: confident equal-headcount unique pairs vs review queue
    interface CatBEntry {
      pj: (typeof allActiveJobs)[number];
      pNorm: string;
      bCands: ScoredCand[];
    }
    const catBEntries: CatBEntry[] = [];
    const remainingNonOfficialJobs: Stage2ExecutionReport['remainingNonOfficialJobs'] = [];

    for (const item of remainingAfterCatA) {
      const bCands = item.scored.filter(
        (c) =>
          !c.conflict &&
          c.roleCompatibility !== 'incompatible' &&
          (c.score >= 0.50 || (hasSharedDomainToken(item.pNorm, c.oNorm) && c.score >= 0.35))
      );
      if (bCands.length > 0) {
        catBEntries.push({ pj: item.pj, pNorm: item.pNorm, bCands });
      } else {
        remainingNonOfficialJobs.push({
          id: item.pj.id,
          complexName: item.pj.complex_name,
          unitId: item.pj.unit_id,
          unitName: item.pj.unit_name,
          title: item.pj.title,
          workerCount: Number(item.pj.worker_count ?? 0),
          isPendingUnit: false,
        });
      }
    }

    // Count how many Cat B items point uniquely to each official target so we never blindly 2->1 merge in Cat B
    const catBTargetClaimantCounts = new Map<string, number>();
    for (const b of catBEntries) {
      if (
        b.bCands.length === 1 &&
        b.bCands[0].score >= 0.55 &&
        b.bCands[0].roleCompatibility === 'compatible' &&
        b.bCands[0].headcountMatches === true &&
        !claimedOfficialIds.has(b.bCands[0].oj.id)
      ) {
        const tid = b.bCands[0].oj.id;
        catBTargetClaimantCounts.set(tid, (catBTargetClaimantCounts.get(tid) ?? 0) + 1);
      }
    }

    let categoryBAutoMergedCount = 0;
    const queuedReviewJobs: Stage2QueuedJobItem[] = [];

    for (const b of catBEntries) {
      const top = b.bCands[0];
      const isSafeAutoMerge =
        b.bCands.length === 1 &&
        top.score >= 0.55 &&
        top.roleCompatibility === 'compatible' &&
        top.headcountMatches === true &&
        !claimedOfficialIds.has(top.oj.id) &&
        (catBTargetClaimantCounts.get(top.oj.id) ?? 0) === 1;

      if (isSafeAutoMerge) {
        await executeStage2Merge({
          category: 'ب',
          matchType: 'confident_category_b',
          sourceJob: b.pj,
          targetJob: top.oj,
          score: top.score,
          reason: `مرحله ۲ (دسته‌ی ب - تعداد نفرات برابر ${b.pj.worker_count}=${top.oj.worker_count} و کاندیدای یکتا، امتیاز ${top.score.toFixed(2)}): ادغام «${b.pj.title}» (${b.pj.id}) در «${top.oj.title}» (${top.oj.id})`,
        });
        categoryBAutoMergedCount += 1;
      } else {
        const candSummary = b.bCands
          .slice(0, 4)
          .map((c) => `${c.oj.title} [${c.oj.worker_count} نفر، امتیاز ${c.score.toFixed(2)}، ${c.roleCompatibility}]`)
          .join(' | ');
        const matchReason =
          `دسته‌ی ب (نیازمند بررسی کارشناس): ${b.bCands.length} کاندیدا` +
          (claimedOfficialIds.has(top.oj.id) ? '؛ مقصدِ پیشنهادی قبلاً در دسته‌ی الف تطبیق خورده' : '') +
          (top.headcountMatches === false ? `؛ اختلاف تعداد (${b.pj.worker_count} در برابر ${top.oj.worker_count})` : '') +
          (top.roleCompatibility === 'review_only' ? '؛ تفاوت رده‌ی شغلی' : '') +
          ` — کاندیداها: ${candSummary}`;

        const insertedQ = await run<{ id: number }>(
          `
          INSERT INTO job_matching_review_queue (
            complex_id, complex_name, unit_id, unit_name,
            profile_job_id, profile_job_title, profile_headcount,
            candidate_official_job_id, candidate_official_job_title, candidate_official_headcount,
            match_score, match_reason, status, batch_id
          )
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', $13)
          RETURNING id;
          `,
          [
            b.pj.complex_id,
            b.pj.complex_name,
            b.pj.unit_id,
            b.pj.unit_name,
            b.pj.id,
            b.pj.title,
            Number(b.pj.worker_count ?? 0),
            top.oj.id,
            top.oj.title,
            Number(top.oj.worker_count ?? 0),
            Number(top.score.toFixed(3)),
            matchReason,
            batchId,
          ]
        );
        queuedReviewJobs.push({
          queueId: Number(insertedQ[0]?.id ?? 0),
          complexId: b.pj.complex_id,
          complexName: b.pj.complex_name,
          unitId: b.pj.unit_id,
          unitName: b.pj.unit_name,
          profileJobId: b.pj.id,
          profileJobTitle: b.pj.title,
          profileHeadcount: Number(b.pj.worker_count ?? 0),
          candidateOfficialJobId: top.oj.id,
          candidateOfficialJobTitle: top.oj.title,
          candidateOfficialHeadcount: Number(top.oj.worker_count ?? 0),
          matchScore: Number(top.score.toFixed(3)),
          matchReason,
        });
        remainingNonOfficialJobs.push({
          id: b.pj.id,
          complexName: b.pj.complex_name,
          unitId: b.pj.unit_id,
          unitName: b.pj.unit_name,
          title: b.pj.title,
          workerCount: Number(b.pj.worker_count ?? 0),
          isPendingUnit: false,
        });
      }
    }

    // Also include the 14 jobs in the 5 pending units in remainingNonOfficialJobs list (preserved untouched)
    for (const pj of pendingUnitJobs) {
      remainingNonOfficialJobs.push({
        id: pj.id,
        complexName: pj.complex_name,
        unitId: pj.unit_id,
        unitName: pj.unit_name,
        title: pj.title,
        workerCount: Number(pj.worker_count ?? 0),
        isPendingUnit: true,
      });
    }

    const afterCounts = await loadActiveCountsSnapshot(run);
    if (afterCounts.riskFactorResults !== beforeCounts.riskFactorResults) {
      throw new Error(
        `عدم تطابق تعداد risk_factor_results در مرحله ۲: قبل=${beforeCounts.riskFactorResults}, بعد=${afterCounts.riskFactorResults}`
      );
    }

    // Assert zero RFR lost in BI views as well!
    const viewCheckRows = await run<{ fact_risk_cnt: string | number; dim_org_cnt: string | number }>(
      `
      SELECT
        (SELECT COUNT(*) FROM vw_fact_risk) AS fact_risk_cnt,
        (SELECT COUNT(*) FROM vw_dim_org) AS dim_org_cnt;
      `
    );
    const vwFactRiskCount = Number(viewCheckRows[0]?.fact_risk_cnt ?? 0);
    const vwDimOrgCount = Number(viewCheckRows[0]?.dim_org_cnt ?? 0);
    if (vwFactRiskCount !== afterCounts.riskFactorResults) {
      throw new Error(
        `عدم تطابق تعداد ردیف‌های vw_fact_risk با risk_factor_results پس از مرحله ۲: view=${vwFactRiskCount}, table=${afterCounts.riskFactorResults}`
      );
    }

    const activeOfficialCountRows = await run<{ cnt: string | number }>(
      `
      SELECT COUNT(*) AS cnt
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      WHERE j.is_active = TRUE AND u.is_active = TRUE AND c.is_active = TRUE AND j.is_official = TRUE;
      `
    );
    const authoritativeOfficialJobsCount = Number(activeOfficialCountRows[0]?.cnt ?? 0);

    const aliasCountRows = await run<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM job_alias WHERE batch_id = $1;`,
      [batchId]
    );

    // Build many-to-one groups summary
    const groupedByTarget = new Map<string, Stage2MergedJobItem[]>();
    for (const m of mergedJobs) {
      const arr = groupedByTarget.get(m.targetJobId) ?? [];
      arr.push(m);
      groupedByTarget.set(m.targetJobId, arr);
    }
    const manyToOneGroups: Stage2ExecutionReport['manyToOneGroups'] = [];
    for (const [targetJobId, items] of groupedByTarget.entries()) {
      if (items.length <= 1) continue;
      const last = items[items.length - 1];
      manyToOneGroups.push({
        unitName: last.unitName,
        targetJobId,
        targetJobTitle: last.targetJobTitle,
        officialWorkerCount: last.targetOfficialWorkerCount,
        accumulatedProfileHeadcount: Number(last.targetProfileHeadcountAfter ?? 0),
        mergedSources: items.map((x) => ({
          id: x.sourceJobId,
          title: x.sourceJobTitle,
          workerCount: x.sourceWorkerCount,
          rfrMoved: x.rfrMoved,
        })),
      });
    }

    const headcountMismatchTargetsCount = Array.from(groupedByTarget.values()).filter((items) => {
      const last = items[items.length - 1];
      return (
        last.targetProfileHeadcountAfter !== null &&
        last.targetProfileHeadcountAfter !== last.targetOfficialWorkerCount
      );
    }).length;

    const categoryCUnmatchedNonPendingCount =
      remainingNonOfficialJobs.filter((j) => !j.isPendingUnit).length - queuedReviewJobs.length;

    report = {
      batchId,
      executedAt,
      transactionAtomic: true,
      auditRowsWritten,
      beforeCounts,
      afterCounts,
      vwFactRiskCount,
      vwDimOrgCount,
      authoritativeOfficialJobsCount,
      pendingUnitsExcludedCount: pendingUnitIdSet.size,
      pendingUnitJobsExcludedCount: pendingUnitJobs.length,
      summary: {
        warehouseExpertMergedCount,
        categoryAMergedJobsCount,
        categoryAUniqueTargetsCount: catATargetCounts.size,
        categoryAManyToOneGroupsCount: Array.from(catATargetCounts.values()).filter((n) => n > 1).length,
        categoryBAutoMergedCount,
        categoryBQueuedForReviewCount: queuedReviewJobs.length,
        categoryCUnmatchedNonPendingCount,
        pendingUnitJobsPreservedCount: pendingUnitJobs.length,
        totalJobsMergedOut: mergedJobs.length,
        jobAliasesCreatedCount: Number(aliasCountRows[0]?.cnt ?? 0),
        headcountMismatchTargetsCount,
      },
      manyToOneGroups,
      mergedJobs,
      queuedReviewJobs,
      remainingNonOfficialJobs,
    };
  });

  if (shouldSyncLocalDb) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }
  await checkpointDatabase();
  invalidateHomeSummaryCache();
  return report;
}

export async function runOrgDeduplicationStage2bHqQueueResolutions(options?: {
  syncLocalDb?: boolean;
}): Promise<Stage2bExecutionReport> {
  const shouldSyncLocalDb = options?.syncLocalDb !== false;
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();

  const batchId = ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: Stage2bExecutionReport;

  await withDbTransaction(async (run) => {
    const beforeCounts = await loadActiveCountsSnapshot(run);

    if (!(await isOrgDedupBatchCurrentlyApplied(run, ORG_DEDUP_STAGE1_BATCH_ID))) {
      throw new Error('ابتدا باید مرحله ۱ اجرا شده باشد.');
    }
    if (!(await isOrgDedupBatchCurrentlyApplied(run, ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID))) {
      throw new Error('ابتدا باید تصمیم‌های صف بررسی واحد (مرحله ۱ب) اعمال شده باشند.');
    }
    if (await isOrgDedupBatchCurrentlyApplied(run, batchId)) {
      throw new Error(
        `بستن صف واحدهای ستادی (id=1 و id=19) قبلاً اجرا شده است. برای اجرای مجدد ابتدا batch_id «${batchId}» را بازگردانی کنید.`
      );
    }

    const stage2AlreadyApplied = await isOrgDedupBatchCurrentlyApplied(
      run,
      ORG_DEDUP_STAGE2_BATCH_ID
    );

    let auditRowsWritten = 0;
    const recordAudit: AuditRecorder = async (params) => {
      await writeAuditEntry(run, { ...params, batchId });
      auditRowsWritten += 1;
    };

    const hqComplexRows = await run<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE id = $1 AND is_active = TRUE;`,
      [STAGE0_TARGET_COMPLEX_IDS.hq]
    );
    const hqComplex = hqComplexRows[0];
    if (!hqComplex) {
      throw new Error(`مجتمع مقصد ${STAGE0_TARGET_COMPLEX_IDS.hq} (ادارات ستادی) فعال نیست.`);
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
      resolved_unit_id: string | null;
      resolved_by: string | null;
      resolved_at: string | null;
    }>(
      `
      SELECT id, source_complex_id, source_complex_name, source_unit_id, source_unit_name,
             target_complex_id, target_complex_name, suggested_unit_id, suggested_unit_name,
             jobs_count, rfr_count, review_tag, reason, status,
             resolved_unit_id, resolved_by, resolved_at
      FROM unit_mapping_review_queue
      WHERE id = ANY($1::int[])
      ORDER BY id ASC;
      `,
      [[...STAGE2B_HQ_EXPERT_QUEUE_IDS]] as unknown as never[]
    );

    if (queueRows.length !== 2) {
      throw new Error(
        `هر دو ردیف صف id=1 و id=19 باید وجود داشته باشند (یافت‌شده: ${queueRows.map((q) => q.id).join(', ')}).`
      );
    }
    for (const q of queueRows) {
      if (q.status !== 'pending') {
        throw new Error(
          `ردیف صف id=${q.id} (${q.source_unit_name}) در وضعیت pending نیست (وضعیت فعلی: ${q.status}).`
        );
      }
    }

    const targetUnitIds = queueRows.map((q) => q.source_unit_id);
    const unitRows = await run<DbUnitRow>(
      `
      SELECT id, complex_id, name, is_active, merged_into_unit_id, is_official, source
      FROM exposure_units
      WHERE id = ANY($1::text[])
      ORDER BY id ASC;
      `,
      [targetUnitIds] as unknown as never[]
    );
    const unitById = new Map(unitRows.map((u) => [u.id, u]));

    const closedQueueRows: Stage2bClosedQueueItem[] = [];
    for (const q of queueRows) {
      const unit = unitById.get(q.source_unit_id);
      if (!unit || !unit.is_active) {
        throw new Error(`واحد ${q.source_unit_id} (${q.source_unit_name}) فعال نیست.`);
      }
      const decisionReason = `تصمیم کارشناس: نگه‌داری واحد «${unit.name}» (${unit.id}) در ادارات ستادی (${hqComplex.id}) و رد پیشنهاد انتقال به پشتیبانی خدمات (${STAGE0_TARGET_COMPLEX_IDS.serviceSupport})؛ تطبیق شغل‌اول با فهرست رسمی ستاد`;

      // Ensure unit remains active inside CMP-HQ with is_official = FALSE and source = 'شناسنامه'
      if (
        unit.complex_id !== hqComplex.id ||
        unit.is_official !== false ||
        unit.source !== 'شناسنامه'
      ) {
        await run(
          `
          UPDATE exposure_units
          SET complex_id = $2,
              is_official = FALSE,
              source = 'شناسنامه'
          WHERE id = $1;
          `,
          [unit.id, hqComplex.id]
        );
        if (unit.complex_id !== hqComplex.id) {
          await recordAudit({
            entity: 'exposure_units',
            entityId: unit.id,
            action: 'set_unit_complex',
            fieldName: 'complex_id',
            beforeJson: { value: unit.complex_id },
            afterJson: { value: hqComplex.id },
            reason: decisionReason,
          });
          unit.complex_id = hqComplex.id;
        }
        if (unit.is_official !== false) {
          await recordAudit({
            entity: 'exposure_units',
            entityId: unit.id,
            action: 'mark_non_official',
            fieldName: 'is_official',
            beforeJson: { value: unit.is_official },
            afterJson: { value: false },
            reason: decisionReason,
          });
          unit.is_official = false;
        }
        if (unit.source !== 'شناسنامه') {
          await recordAudit({
            entity: 'exposure_units',
            entityId: unit.id,
            action: 'set_unit_source',
            fieldName: 'source',
            beforeJson: { value: unit.source },
            afterJson: { value: 'شناسنامه' },
            reason: decisionReason,
          });
          unit.source = 'شناسنامه';
        }
      }

      const activeUnitJobs = await run<{ id: string }>(
        `SELECT id FROM exposure_jobs WHERE unit_id = $1 AND is_active = TRUE;`,
        [unit.id]
      );
      const unitRfrCount = await countRfrForJobs(
        run,
        activeUnitJobs.map((j) => j.id)
      );

      const nextReason =
        `تصمیم کارشناس: ابقا در ادارات ستادی (${hqComplex.name}) و رد پیشنهاد انتقال به پشتیبانی خدمات؛ ` +
        `شغل‌ها با روش شغل‌اول با فهرست رسمی ستاد سنجیده شدند (${activeUnitJobs.length} شغل غیررسمی در فهرست مشاغل شناسنامه‌ای خارج از فهرست رسمی).`;

      await run(
        `
        UPDATE unit_mapping_review_queue
        SET status = $2,
            target_complex_id = $3,
            target_complex_name = $4,
            suggested_unit_id = NULL,
            suggested_unit_name = NULL,
            review_tag = $2,
            reason = $5,
            resolved_unit_id = $6,
            resolved_by = 'expert',
            resolved_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [
          q.id,
          STAGE2B_HQ_QUEUE_STATUS,
          hqComplex.id,
          hqComplex.name,
          nextReason,
          unit.id,
        ]
      );

      await recordAudit({
        entity: 'unit_mapping_review_queue',
        entityId: String(q.id),
        action: 'close_hq_expert_decision',
        fieldName: 'status',
        beforeJson: {
          status: q.status,
          target_complex_id: q.target_complex_id,
          target_complex_name: q.target_complex_name,
          suggested_unit_id: q.suggested_unit_id,
          suggested_unit_name: q.suggested_unit_name,
          review_tag: q.review_tag,
          reason: q.reason,
          resolved_unit_id: q.resolved_unit_id,
          resolved_by: q.resolved_by,
          resolved_at: q.resolved_at ? String(q.resolved_at) : null,
        },
        afterJson: {
          status: STAGE2B_HQ_QUEUE_STATUS,
          target_complex_id: hqComplex.id,
          target_complex_name: hqComplex.name,
          suggested_unit_id: null,
          suggested_unit_name: null,
          review_tag: STAGE2B_HQ_QUEUE_STATUS,
          reason: nextReason,
          resolved_unit_id: unit.id,
          resolved_by: 'expert',
        },
        reason: decisionReason,
      });

      closedQueueRows.push({
        queueId: Number(q.id),
        unitId: unit.id,
        unitName: unit.name,
        complexId: hqComplex.id,
        complexName: hqComplex.name,
        previousStatus: q.status,
        newStatus: STAGE2B_HQ_QUEUE_STATUS,
        previousTargetComplexId: q.target_complex_id,
        previousSuggestedUnitId: q.suggested_unit_id,
        jobsCount: activeUnitJobs.length,
        rfrCount: unitRfrCount,
      });
    }

    // Load all 11 active jobs across the two HQ expert-kept units
    type HqTargetJobRow = DbJobRow & {
      worker_count: number;
      profile_headcount: number | null;
      headcount_source: string | null;
      complex_name: string;
      unit_name: string;
      rfr_count: string | number;
    };

    const targetJobs = await run<HqTargetJobRow>(
      `
      SELECT j.id, j.complex_id, j.unit_id, j.title, j.is_active, j.merged_into_job_id,
             j.is_official, j.source, j.worker_count, j.profile_headcount, j.headcount_source,
             c.name AS complex_name, u.name AS unit_name,
             (
               SELECT COUNT(*)
               FROM risk_factor_results rfr
               INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
               WHERE ra.job_id = j.id
             ) AS rfr_count
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      WHERE j.unit_id = ANY($1::text[])
        AND j.is_active = TRUE
        AND u.is_active = TRUE
      ORDER BY j.unit_id ASC, j.id ASC;
      `,
      [targetUnitIds] as unknown as never[]
    );

    // Load authoritative CMP-HQ official jobs from org_summary_assessment.matched_job_id
    const hqOfficialJobs = await run<
      DbJobRow & {
        worker_count: number;
        profile_headcount: number | null;
        headcount_source: string | null;
        complex_name: string;
        unit_name: string;
        already_claimed: boolean;
      }
    >(
      `
      SELECT DISTINCT j.id, j.complex_id, j.unit_id, j.title, j.is_active, j.merged_into_job_id,
             j.is_official, j.source, j.worker_count, j.profile_headcount, j.headcount_source,
             c.name AS complex_name, u.name AS unit_name,
             EXISTS (
               SELECT 1
               FROM exposure_jobs s
               WHERE s.merged_into_job_id = j.id
             ) AS already_claimed
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      INNER JOIN (
        SELECT DISTINCT matched_job_id
        FROM org_summary_assessment
        WHERE matched_job_id IS NOT NULL
      ) osa ON osa.matched_job_id = j.id
      WHERE j.complex_id = $1
        AND j.is_active = TRUE
        AND u.is_active = TRUE
        AND c.is_active = TRUE
      ORDER BY j.unit_id ASC, j.id ASC;
      `,
      [hqComplex.id]
    );

    const activeComplexRows = await run<{ id: string; name: string }>(
      `SELECT id, name FROM exposure_complexes WHERE is_active = TRUE;`
    );
    const compNames = activeComplexRows.map((c) => c.name);
    const claimedOfficialIds = new Set(
      hqOfficialJobs.filter((oj) => Boolean(oj.already_claimed)).map((oj) => oj.id)
    );

    const jobFirstEvaluations: Stage2bJobEvaluationItem[] = [];
    const queuedReviewJobs: Stage2QueuedJobItem[] = [];
    const nonOfficialJobsOutsideOfficialList: Stage2bExecutionReport['nonOfficialJobsOutsideOfficialList'] = [];

    for (const pj of targetJobs) {
      const rfrCount = Number(pj.rfr_count ?? 0);
      const pNorm = normalizeJobTitleForMatching(pj.title, {
        unitNames: [pj.unit_name],
        companyNames: compNames,
      });

      const scored = hqOfficialJobs
        .map((oj) => {
          const oNorm = normalizeJobTitleForMatching(oj.title, {
            unitNames: [oj.unit_name],
            companyNames: compNames,
          });
          const s = scoreJobPair({
            officialTitleNormalized: oNorm,
            passportTitleNormalized: pNorm,
            officialHeadcount: oj.worker_count,
            passportHeadcount: pj.worker_count,
          });
          const conflict = hasConflictingSpecialtyDiscipline(pNorm, oNorm);
          const sharedDomain = hasSharedDomainToken(pNorm, oNorm);
          const identical = pNorm.length > 0 && pNorm === oNorm;
          return {
            oj,
            oNorm,
            score: s.score,
            headcountMatches: s.headcountMatches,
            roleCompatibility: s.roleCompatibility,
            conflict,
            sharedDomain,
            identical,
            isClaimed: claimedOfficialIds.has(oj.id),
          };
        })
        .filter(
          (c) =>
            !c.conflict &&
            c.roleCompatibility !== 'incompatible' &&
            (c.identical || (c.sharedDomain && c.score >= 0.55))
        )
        .sort(
          (a, b) =>
            Number(b.identical) - Number(a.identical) ||
            Number(!b.isClaimed) - Number(!a.isClaimed) ||
            Number(b.headcountMatches === true) - Number(a.headcountMatches === true) ||
            b.score - a.score
        );

      // Safe unambiguous job-first match across CMP-HQ requires:
      // single unique unclaimed official candidate with exact headcount and high title match
      const isUnambiguousSafeMerge =
        scored.length === 1 &&
        !scored[0].isClaimed &&
        scored[0].headcountMatches === true &&
        scored[0].roleCompatibility === 'compatible' &&
        (scored[0].identical || scored[0].score >= 0.85);

      if (isUnambiguousSafeMerge) {
        const winner = scored[0];
        const mergeReason = `تطبیق شغل‌اول در ادارات ستادی (تصمیم کارشناس برای id=1/id=19): ادغام «${pj.title}» (${pj.id}) در شغل رسمی ستادی «${winner.oj.title}» (${winner.oj.id} - ${winner.oj.unit_name})`;
        await mergeJobIntoTargetJobWithAudit({
          run,
          recordAudit,
          batchId,
          sourceJobId: pj.id,
          targetJobId: winner.oj.id,
          sourceUnitNameFallback: pj.unit_name,
          reason: mergeReason,
          accumulateProfileHeadcount: true,
        });
        claimedOfficialIds.add(winner.oj.id);
        jobFirstEvaluations.push({
          jobId: pj.id,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          jobTitle: pj.title,
          workerCount: Number(pj.worker_count ?? 0),
          rfrCount,
          disposition: 'merged_to_hq_official',
          isOfficial: true,
          source: 'فهرست رسمی',
          matchedOfficialJobId: winner.oj.id,
          matchedOfficialJobTitle: winner.oj.title,
          matchedOfficialUnitName: winner.oj.unit_name,
          matchedOfficialWorkerCount: Number(winner.oj.worker_count ?? 0),
          matchScore: Number(winner.score.toFixed(3)),
          queueId: null,
          reason: mergeReason,
        });
        continue;
      }

      // Ensure unmatched / cross-unit jobs explicitly stay is_official = FALSE and source = 'شناسنامه'
      if (pj.complex_id !== hqComplex.id || pj.is_official !== false || pj.source !== 'شناسنامه') {
        await run(
          `
          UPDATE exposure_jobs
          SET complex_id = $2,
              is_official = FALSE,
              source = 'شناسنامه',
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [pj.id, hqComplex.id]
        );
        if (pj.complex_id !== hqComplex.id) {
          await recordAudit({
            entity: 'exposure_jobs',
            entityId: pj.id,
            action: 'set_job_complex',
            fieldName: 'complex_id',
            beforeJson: { value: pj.complex_id },
            afterJson: { value: hqComplex.id },
            reason: `حفظ شغل در ادارات ستادی پس از رد پیشنهاد پشتیبانی خدمات`,
          });
        }
        if (pj.is_official !== false) {
          await recordAudit({
            entity: 'exposure_jobs',
            entityId: pj.id,
            action: 'mark_passport_job',
            fieldName: 'is_official',
            beforeJson: { value: pj.is_official },
            afterJson: { value: false },
            reason: `ابقاء در فهرست مشاغل شناسنامه‌ای خارج از فهرست رسمی`,
          });
        }
        if (pj.source !== 'شناسنامه') {
          await recordAudit({
            entity: 'exposure_jobs',
            entityId: pj.id,
            action: 'sync_job_source',
            fieldName: 'source',
            beforeJson: { value: pj.source },
            afterJson: { value: 'شناسنامه' },
            reason: `ابقاء برچسب منبع شناسنامه برای شغل غیررسمی ستادی`,
          });
        }
      }

      if (scored.length > 0) {
        const top = scored[0];
        const candSummary = scored
          .slice(0, 4)
          .map(
            (c) =>
              `${c.oj.title} [${c.oj.unit_name}، ${c.oj.worker_count} نفر، امتیاز ${c.score.toFixed(2)}${c.isClaimed ? '، قبلاً تطبیق‌خورده' : ''}]`
          )
          .join(' | ');
        const matchReason =
          `شغل‌اول در ستاد (خارج از فهرست رسمی واحد — نیازمند بررسی اختیاری کارشناس): ${scored.length} کاندیدای هم‌عنوان در سایر واحدهای ستاد` +
          (top.isClaimed ? '؛ کاندیداهای هم‌عنوان قبلاً در واحد خود تطبیق خورده‌اند' : '') +
          (top.headcountMatches === false
            ? `؛ اختلاف تعداد (${pj.worker_count} در برابر ${top.oj.worker_count}) و عدم هم‌خوانی واحد (${pj.unit_name} ≠ ${top.oj.unit_name})`
            : '') +
          ` — کاندیداها: ${candSummary}`;

        const existingQ = await run<{ id: number }>(
          `
          SELECT id
          FROM job_matching_review_queue
          WHERE profile_job_id = $1 AND status = 'pending'
          ORDER BY id ASC
          LIMIT 1;
          `,
          [pj.id]
        );
        let queueId = existingQ[0]?.id ? Number(existingQ[0].id) : null;
        if (!queueId) {
          const insertedQ = await run<{ id: number }>(
            `
            INSERT INTO job_matching_review_queue (
              complex_id, complex_name, unit_id, unit_name,
              profile_job_id, profile_job_title, profile_headcount,
              candidate_official_job_id, candidate_official_job_title, candidate_official_headcount,
              match_score, match_reason, status, batch_id
            )
            VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'pending', $13)
            RETURNING id;
            `,
            [
              hqComplex.id,
              hqComplex.name,
              pj.unit_id,
              pj.unit_name,
              pj.id,
              pj.title,
              Number(pj.worker_count ?? 0),
              top.oj.id,
              `${top.oj.title} (${top.oj.unit_name})`,
              Number(top.oj.worker_count ?? 0),
              Number(top.score.toFixed(3)),
              matchReason,
              batchId,
            ]
          );
          queueId = Number(insertedQ[0]?.id ?? 0);
        }

        queuedReviewJobs.push({
          queueId,
          complexId: hqComplex.id,
          complexName: hqComplex.name,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          profileJobId: pj.id,
          profileJobTitle: pj.title,
          profileHeadcount: Number(pj.worker_count ?? 0),
          candidateOfficialJobId: top.oj.id,
          candidateOfficialJobTitle: `${top.oj.title} (${top.oj.unit_name})`,
          candidateOfficialHeadcount: Number(top.oj.worker_count ?? 0),
          matchScore: Number(top.score.toFixed(3)),
          matchReason,
        });

        jobFirstEvaluations.push({
          jobId: pj.id,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          jobTitle: pj.title,
          workerCount: Number(pj.worker_count ?? 0),
          rfrCount,
          disposition: 'queued_cross_unit_or_ambiguous',
          isOfficial: false,
          source: 'شناسنامه',
          matchedOfficialJobId: top.oj.id,
          matchedOfficialJobTitle: top.oj.title,
          matchedOfficialUnitName: top.oj.unit_name,
          matchedOfficialWorkerCount: Number(top.oj.worker_count ?? 0),
          matchScore: Number(top.score.toFixed(3)),
          queueId,
          reason: matchReason,
        });

        nonOfficialJobsOutsideOfficialList.push({
          id: pj.id,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          title: pj.title,
          workerCount: Number(pj.worker_count ?? 0),
          rfrCount,
          isOfficial: false,
          source: 'شناسنامه',
          hasPendingCandidateInQueue: true,
          candidateSummary: candSummary,
        });
      } else {
        const unmatchedReason = `معادل رسمی هم‌معنا در فهرست رسمی ادارات ستادی (org_summary_assessment) وجود ندارد؛ در فهرست «مشاغل شناسنامه‌ای خارج از فهرست رسمی» باقی می‌ماند.`;
        jobFirstEvaluations.push({
          jobId: pj.id,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          jobTitle: pj.title,
          workerCount: Number(pj.worker_count ?? 0),
          rfrCount,
          disposition: 'unmatched_non_official',
          isOfficial: false,
          source: 'شناسنامه',
          matchedOfficialJobId: null,
          matchedOfficialJobTitle: null,
          matchedOfficialUnitName: null,
          matchedOfficialWorkerCount: null,
          matchScore: null,
          queueId: null,
          reason: unmatchedReason,
        });

        nonOfficialJobsOutsideOfficialList.push({
          id: pj.id,
          unitId: pj.unit_id,
          unitName: pj.unit_name,
          title: pj.title,
          workerCount: Number(pj.worker_count ?? 0),
          rfrCount,
          isOfficial: false,
          source: 'شناسنامه',
          hasPendingCandidateInQueue: false,
          candidateSummary: null,
        });
      }
    }

    const afterCounts = await loadActiveCountsSnapshot(run);
    if (afterCounts.riskFactorResults !== beforeCounts.riskFactorResults) {
      throw new Error(
        `عدم تطابق تعداد risk_factor_results در مرحله ۲ب: قبل=${beforeCounts.riskFactorResults}, بعد=${afterCounts.riskFactorResults}`
      );
    }

    const viewCheckRows = await run<{ fact_risk_cnt: string | number; dim_org_cnt: string | number }>(
      `
      SELECT
        (SELECT COUNT(*) FROM vw_fact_risk) AS fact_risk_cnt,
        (SELECT COUNT(*) FROM vw_dim_org) AS dim_org_cnt;
      `
    );
    const vwFactRiskCount = Number(viewCheckRows[0]?.fact_risk_cnt ?? 0);
    const vwDimOrgCount = Number(viewCheckRows[0]?.dim_org_cnt ?? 0);
    if (vwFactRiskCount !== afterCounts.riskFactorResults) {
      throw new Error(
        `عدم تطابق تعداد ردیف‌های vw_fact_risk با risk_factor_results: view=${vwFactRiskCount}, table=${afterCounts.riskFactorResults}`
      );
    }

    const officialCountRows = await run<{ official_cnt: string | number; non_official_cnt: string | number }>(
      `
      SELECT
        COUNT(*) FILTER (WHERE j.is_official = TRUE) AS official_cnt,
        COUNT(*) FILTER (WHERE j.is_official = FALSE) AS non_official_cnt
      FROM exposure_jobs j
      INNER JOIN exposure_units u ON u.id = j.unit_id
      INNER JOIN exposure_complexes c ON c.id = j.complex_id
      WHERE j.is_active = TRUE AND u.is_active = TRUE AND c.is_active = TRUE;
      `
    );

    const pendingAfter = await run<{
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
      SELECT id, source_complex_id, source_complex_name, source_unit_id, source_unit_name,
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
      stage2AlreadyApplied,
      beforeCounts,
      afterCounts,
      vwFactRiskCount,
      vwDimOrgCount,
      authoritativeOfficialJobsCount: Number(officialCountRows[0]?.official_cnt ?? 0),
      nonOfficialJobsTotalCount: Number(officialCountRows[0]?.non_official_cnt ?? 0),
      rejectedCrossComplexProposal: {
        complexId: STAGE0_TARGET_COMPLEX_IDS.serviceSupport,
        complexName: 'پشتیبانی خدمات',
        suggestedUnitId: 'UNT-SRV-003',
        suggestedUnitName: 'رستوران',
      },
      closedQueueRows,
      jobFirstEvaluations,
      queuedReviewJobs,
      nonOfficialJobsOutsideOfficialList,
      remainingPendingUnitQueueRows: pendingAfter.map((q) => ({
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
