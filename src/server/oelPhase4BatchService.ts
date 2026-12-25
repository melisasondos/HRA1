import fs from 'fs';
import path from 'path';
import {
  checkpointDatabase,
  DATA_DIR,
  executeSql,
  type SqlParam,
  type SqlRunner,
  withDbTransaction,
} from '../db/index.ts';
import { waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { buildUnionKey, findCatalogItem } from '../db/cohraExposureCatalog.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import {
  calculateRealCohraFactorAssessment,
  parseMeasurementText,
} from '../services/cohraExposureCalculator.ts';
import { matchAgentToCatalog } from '../services/hseFormPdfImportService.ts';
import {
  buildOelAuditStage2And3Report,
  normalizeSubstanceIdentity,
} from '../services/oelAuditReportService.ts';
import { invalidateHomeSummaryCache } from './homeSummaryService.ts';
import {
  formatRiskRankFa,
  recordJobChange,
  type JobChangeActorContext,
  type JobChangeEntryInput,
  type JobChangeSource,
} from './jobChangeHistoryService.ts';
import type { ActivityExposureItem, FiveHazardCategory } from '../types.ts';

export const OEL_PHASE4_BATCH_IDS = {
  group1InferredUnits: 'oel-phase4-group-a-inferred-units',
  group2aEmfToWbgt: 'oel-phase4-reclass-emf-to-wbgt',
  group2bBenzeneStyreneCategory: 'oel-phase4-reclass-benzene-styrene',
  group2cWbgt30lxTypo: 'oel-phase4-fix-wbgt-30lx',
  group3ExpertUnits: 'oel-phase4-group-b-expert-units',
} as const;

export type OelPhase4BatchId =
  (typeof OEL_PHASE4_BATCH_IDS)[keyof typeof OEL_PHASE4_BATCH_IDS];

export interface LevelDistributionCounts {
  rank1: number;
  rank2: number;
  rank3: number;
  rank4: number;
  rank5: number;
  unassessed: number;
  total: number;
}

export interface EmfReclassificationItem {
  exposureId: string;
  jobId: string;
  activityId: string;
  complexName: string;
  unitName: string;
  jobTitle: string;
  oldAgentName: string;
  newAgentName: string;
  oldCatalogKey: string | null;
  newCatalogKey: string;
  exposureAmount: string | null;
  oelLimit: string | null;
}

export interface GroupExecutionSummary {
  groupKey: '1' | '2a' | '2b' | '2c' | '3';
  titleFa: string;
  batchId: OelPhase4BatchId;
  unitSource: 'inferred' | 'expert' | null;
  modifiedExposureRows: number;
  auditLogRows: number;
  recalculatedFactorRows: number;
  manualPreservedFactorRows: number;
  beforeLevels: LevelDistributionCounts;
  afterLevels: LevelDistributionCounts;
  details: string[];
}

export interface SuspiciousOelReportRow {
  substance: string;
  recordedOel: string;
  rowCount: number;
  expectedOel: string;
  ratioToExpected: string;
  note: string;
}

export interface OelPhase4ExecutionReport {
  executedAt: string;
  transactionAtomic: boolean;
  totalAuditRowsWritten: number;
  totalFactorResultsBefore: number;
  totalFactorResultsAfter: number;
  emfReclassificationList: EmfReclassificationItem[];
  emfReclassificationCsvPath: string;
  emfReclassificationCsv: string;
  suspiciousReportRows: SuspiciousOelReportRow[];
  suspiciousReportCsvPath: string;
  suspiciousReportCsv: string;
  groupCSummary: {
    totalRows: number;
    substanceCount: number;
    touchedRows: number;
  };
  groups: GroupExecutionSummary[];
  overallBeforeLevels: LevelDistributionCounts;
  overallAfterLevels: LevelDistributionCounts;
  unitSourceBreakdown: Array<{ unitSource: string; count: number }>;
}

export interface OelPhase4RollbackReport {
  batchId: string;
  alreadyRolledBack: boolean;
  rolledBackExposureRows: number;
  rolledBackFactorRows: number;
  recalculatedFactorRows: number;
  totalFactorResultsBefore: number;
  totalFactorResultsAfter: number;
}

interface DbExposureRow {
  [key: string]: unknown;
  id: string;
  job_id: string;
  activity_id: string;
  category: FiveHazardCategory;
  catalog_key: string | null;
  agent_name: string;
  normalized_agent_name: string;
  unit_of_measure: string | null;
  unit_source: string | null;
  source_or_details: string | null;
  consequence: string | null;
  exposure_duration_text: string | null;
  exposure_duration_hours: string | number | null;
  exposure_amount: string | null;
  oel_limit: string | null;
  evaluation_text: string | null;
  existing_controls: string | null;
  required_controls: string | null;
  needs_review: boolean;
  is_custom_agent: boolean;
  complex_name: string;
  unit_name: string;
  job_title: string;
}

interface DbFactorResultRow {
  [key: string]: unknown;
  id: number;
  assessment_id: number;
  job_id: string;
  category: FiveHazardCategory;
  factor_key: string;
  factor_name: string;
  level_source: string | null;
  level_basis: string | null;
  initial_er: number | null;
  initial_hr: number | null;
  initial_score: string | number | null;
  initial_level_rank: number | null;
  initial_er_default: number | null;
  initial_hr_default: number | null;
  initial_score_default: string | number | null;
  measured_value: string | number | null;
  measured_text: string | null;
  oel: string | number | null;
  al: string | number | null;
  unit_of_measure: string | null;
  residual_er: number | null;
  residual_hr: number | null;
  residual_score: string | number | null;
  residual_level_rank: number | null;
}

const GROUP_B_PPM_CHEMICALS = new Set<string>([
  'آمونیاک (NH3)',
  'کلر (Cl2)',
  'اسید کلریدریک (HCl)',
  'بنزن',
  '۱،۳-بوتادین (1,3-Butadiene)',
  'استایرن',
  'اتیلن',
  'سولفید هیدروژن (H2S)',
  'اتیلن دی کلراید (EDC)',
]);

const GROUP_B_MGM3_CHEMICALS = new Set<string>([
  'اسید سولفوریک (H2SO4)',
  'گرد و غبار کلی',
]);

function normalizeAgentKey(name: string): string {
  return String(name || '')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\u064a\u0649]/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[\u200c\u200d\u200e\u200f\u00a0]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function escapeCsvCell(v: string | number | null | undefined): string {
  const s = v === null || v === undefined ? '' : String(v);
  if (/[",\r\n]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

function emptyLevelCounts(): LevelDistributionCounts {
  return {
    rank1: 0,
    rank2: 0,
    rank3: 0,
    rank4: 0,
    rank5: 0,
    unassessed: 0,
    total: 0,
  };
}

function summarizeFactorRanks(rows: ReadonlyArray<{ initial_level_rank: number | null }>): LevelDistributionCounts {
  const counts = emptyLevelCounts();
  for (const r of rows) {
    counts.total += 1;
    if (r.initial_level_rank === 1) counts.rank1 += 1;
    else if (r.initial_level_rank === 2) counts.rank2 += 1;
    else if (r.initial_level_rank === 3) counts.rank3 += 1;
    else if (r.initial_level_rank === 4) counts.rank4 += 1;
    else if (r.initial_level_rank === 5) counts.rank5 += 1;
    else counts.unassessed += 1;
  }
  return counts;
}

function formatTrimmedDecimal(value: number): string {
  const rounded = Number(value.toFixed(6));
  if (Number.isInteger(rounded)) return String(rounded);
  return rounded.toFixed(6).replace(/\.?0+$/, '');
}

function replaceInlinePpmWithMgM3(rawText: string | null): string | null {
  if (!rawText) return rawText;
  // Preserve exact numeric digits/slashes (e.g. "./01PPM" -> "./01 mg/m³", "11/11 PPM" -> "11/11 mg/m³")
  if (!/ppm/i.test(rawText)) return rawText;
  return rawText
    .replace(/[\s\u200c]*ppm\b/gi, ' mg/m³')
    .replace(/([\d۰-۹٠-٩])\s*mg\/m³/g, '$1 mg/m³')
    .replace(/\s+/g, ' ')
    .trim();
}

function snapshotExposureForAudit(row: DbExposureRow): Record<string, unknown> {
  return {
    id: row.id,
    job_id: row.job_id,
    activity_id: row.activity_id,
    category: row.category,
    catalog_key: row.catalog_key,
    agent_name: row.agent_name,
    normalized_agent_name: row.normalized_agent_name,
    unit_of_measure: row.unit_of_measure,
    unit_source: row.unit_source,
    exposure_amount: row.exposure_amount,
    oel_limit: row.oel_limit,
    is_custom_agent: row.is_custom_agent,
  };
}

function snapshotFactorForAudit(row: DbFactorResultRow): Record<string, unknown> {
  return {
    id: row.id,
    assessment_id: row.assessment_id,
    job_id: row.job_id,
    category: row.category,
    factor_key: row.factor_key,
    factor_name: row.factor_name,
    measured_value: row.measured_value !== null ? Number(row.measured_value) : null,
    measured_text: row.measured_text,
    oel: row.oel !== null ? Number(row.oel) : null,
    al: row.al !== null ? Number(row.al) : null,
    unit_of_measure: row.unit_of_measure,
    initial_er: row.initial_er,
    initial_hr: row.initial_hr,
    initial_score: row.initial_score !== null ? Number(row.initial_score) : null,
    initial_level_rank: row.initial_level_rank,
    level_source: row.level_source,
    level_basis: row.level_basis,
  };
}

async function insertAuditRecord(
  run: SqlRunner,
  params: {
    entity: string;
    entityId: string;
    action: string;
    batchId: string;
    beforeJson: Record<string, unknown> | null;
    afterJson: Record<string, unknown> | null;
  }
): Promise<void> {
  await run(
    `
    INSERT INTO audit_log (
      entity, entity_id, action, actor_role, before_json, after_json, origin, batch_id
    )
    VALUES ($1, $2, $3, 'expert', $4::jsonb, $5::jsonb, 'human', $6);
    `,
    [
      params.entity,
      params.entityId,
      params.action,
      params.beforeJson ? JSON.stringify(params.beforeJson) : null,
      params.afterJson ? JSON.stringify(params.afterJson) : null,
      params.batchId,
    ]
  );
}

function toActivityExposureItem(row: DbExposureRow): ActivityExposureItem {
  return {
    id: row.id,
    category: row.category,
    catalogKey: row.catalog_key ?? undefined,
    agentName: row.agent_name,
    unit: row.unit_of_measure ?? undefined,
    sourceOrDetails: row.source_or_details ?? undefined,
    consequence: row.consequence ?? undefined,
    exposureDurationText: row.exposure_duration_text ?? undefined,
    exposureDurationHours:
      row.exposure_duration_hours !== null ? Number(row.exposure_duration_hours) : null,
    exposureAmount: row.exposure_amount ?? undefined,
    oelLimit: row.oel_limit ?? undefined,
    evaluation: row.evaluation_text ?? undefined,
    existingControls: row.existing_controls ?? undefined,
    requiredControls: row.required_controls ?? undefined,
    needsReview: row.needs_review,
    isCustomAgent: row.is_custom_agent,
  };
}

async function loadAllExposures(run: SqlRunner): Promise<DbExposureRow[]> {
  return run<DbExposureRow>(`
    SELECT
      e.id, e.job_id, e.activity_id, e.category::text AS category, e.catalog_key,
      e.agent_name, e.normalized_agent_name, e.unit_of_measure, e.unit_source,
      e.source_or_details, e.consequence, e.exposure_duration_text, e.exposure_duration_hours,
      e.exposure_amount, e.oel_limit, e.evaluation_text, e.existing_controls, e.required_controls,
      e.needs_review, e.is_custom_agent,
      c.name AS complex_name, u.name AS unit_name, j.title AS job_title
    FROM exposure_activity_exposures e
    JOIN exposure_jobs j ON j.id = e.job_id
    JOIN exposure_units u ON u.id = j.unit_id
    JOIN exposure_complexes c ON c.id = j.complex_id
    ORDER BY e.id ASC;
  `);
}

async function loadOverallLevelCounts(run: SqlRunner): Promise<LevelDistributionCounts> {
  const rows = await run<{
    rank1: string | number;
    rank2: string | number;
    rank3: string | number;
    rank4: string | number;
    rank5: string | number;
    unassessed: string | number;
    total: string | number;
  }>(`
    SELECT
      SUM(CASE WHEN initial_level_rank = 1 THEN 1 ELSE 0 END) AS rank1,
      SUM(CASE WHEN initial_level_rank = 2 THEN 1 ELSE 0 END) AS rank2,
      SUM(CASE WHEN initial_level_rank = 3 THEN 1 ELSE 0 END) AS rank3,
      SUM(CASE WHEN initial_level_rank = 4 THEN 1 ELSE 0 END) AS rank4,
      SUM(CASE WHEN initial_level_rank = 5 THEN 1 ELSE 0 END) AS rank5,
      SUM(CASE WHEN initial_level_rank IS NULL THEN 1 ELSE 0 END) AS unassessed,
      COUNT(*) AS total
    FROM risk_factor_results;
  `);
  const r = rows[0];
  return {
    rank1: Number(r?.rank1 ?? 0),
    rank2: Number(r?.rank2 ?? 0),
    rank3: Number(r?.rank3 ?? 0),
    rank4: Number(r?.rank4 ?? 0),
    rank5: Number(r?.rank5 ?? 0),
    unassessed: Number(r?.unassessed ?? 0),
    total: Number(r?.total ?? 0),
  };
}

export interface AffectedFactorSelector {
  jobId: string;
  unionKeys: Set<string>;
  categoryAgentKeys: Set<string>;
  explicitFactorIds: Set<number>;
}

function buildSelectorTracker() {
  const byJob = new Map<string, AffectedFactorSelector>();

  const ensureJob = (jobId: string): AffectedFactorSelector => {
    let entry = byJob.get(jobId);
    if (!entry) {
      entry = {
        jobId,
        unionKeys: new Set<string>(),
        categoryAgentKeys: new Set<string>(),
        explicitFactorIds: new Set<number>(),
      };
      byJob.set(jobId, entry);
    }
    return entry;
  };

  return {
    addExposureRow(row: Pick<DbExposureRow, 'job_id' | 'category' | 'catalog_key' | 'agent_name'>) {
      const entry = ensureJob(row.job_id);
      const uKey = buildUnionKey({
        category: row.category,
        catalogKey: row.catalog_key ?? undefined,
        agentName: row.agent_name,
      });
      entry.unionKeys.add(uKey);
      entry.categoryAgentKeys.add(`${row.category}::${normalizeAgentKey(row.agent_name)}`);
      if (row.catalog_key) {
        const catItem = findCatalogItem(row.catalog_key, row.category, row.agent_name);
        if (catItem) {
          entry.categoryAgentKeys.add(`${row.category}::${normalizeAgentKey(catItem.name)}`);
        }
      }
      const normSub = normalizeSubstanceIdentity({
        category: row.category,
        catalogKey: row.catalog_key,
        agentName: row.agent_name,
      });
      entry.categoryAgentKeys.add(`${normSub.category}::${normalizeAgentKey(normSub.substanceName)}`);
    },
    addExplicitFactorId(jobId: string, factorResultId: number) {
      ensureJob(jobId).explicitFactorIds.add(factorResultId);
    },
    getAllJobIds(): string[] {
      return Array.from(byJob.keys());
    },
    matchesFactor(rfr: DbFactorResultRow): boolean {
      const entry = byJob.get(rfr.job_id);
      if (!entry) return false;
      if (entry.explicitFactorIds.has(rfr.id)) return true;
      if (entry.unionKeys.has(rfr.factor_key)) return true;
      const nameKey = `${rfr.category}::${normalizeAgentKey(rfr.factor_name)}`;
      if (entry.categoryAgentKeys.has(nameKey)) return true;
      const inferredFromRfr = buildUnionKey({
        category: rfr.category,
        catalogKey: matchAgentToCatalog(rfr.category, rfr.factor_name, []).catalogKey,
        agentName: rfr.factor_name,
      });
      return entry.unionKeys.has(inferredFromRfr);
    },
  };
}

/**
 * Recalculates ONLY the risk_factor_results rows matching the given selector tracker
 * inside the active transaction, leaving untouched jobs/factors and manual rows unchanged
 * and preserving exact COUNT(risk_factor_results).
 */
async function recalculateTargetedFactorResults(
  run: SqlRunner,
  exposuresByJob: Map<string, DbExposureRow[]>,
  tracker: ReturnType<typeof buildSelectorTracker>,
  historyMeta?: {
    batchId: string;
    source: JobChangeSource;
    reason: string;
    actor?: JobChangeActorContext;
    extraByJob?: Map<string, JobChangeEntryInput[]>;
  }
): Promise<{
  recalculatedCount: number;
  manualPreservedCount: number;
  beforeLevels: LevelDistributionCounts;
  afterLevels: LevelDistributionCounts;
}> {
  const jobIds = tracker.getAllJobIds();
  if (jobIds.length === 0) {
    const empty = emptyLevelCounts();
    return {
      recalculatedCount: 0,
      manualPreservedCount: 0,
      beforeLevels: empty,
      afterLevels: empty,
    };
  }

  const candidateFactors = await run<DbFactorResultRow>(
    `
    SELECT
      rfr.id, rfr.assessment_id, ra.job_id, rfr.category::text AS category,
      rfr.factor_key, rfr.factor_name, rfr.level_source, rfr.level_basis,
      rfr.initial_er, rfr.initial_hr, rfr.initial_score, rfr.initial_level_rank,
      rfr.initial_er_default, rfr.initial_hr_default, rfr.initial_score_default,
      rfr.measured_value, rfr.measured_text, rfr.oel, rfr.al, rfr.unit_of_measure,
      rfr.residual_er, rfr.residual_hr, rfr.residual_score, rfr.residual_level_rank
    FROM risk_factor_results rfr
    JOIN risk_assessments ra ON ra.id = rfr.assessment_id
    WHERE ra.job_id = ANY($1::text[])
    ORDER BY rfr.id ASC;
    `,
    [jobIds]
  );

  const affectedFactors = candidateFactors.filter((rfr) => tracker.matchesFactor(rfr));
  const beforeLevels = summarizeFactorRanks(affectedFactors);

  let recalculatedCount = 0;
  let manualPreservedCount = 0;
  const afterRankList: Array<{ initial_level_rank: number | null }> = [];

  for (const rfr of affectedFactors) {
    if (rfr.level_source === 'manual') {
      manualPreservedCount += 1;
      afterRankList.push({ initial_level_rank: rfr.initial_level_rank });
      continue;
    }

    const jobExposures = exposuresByJob.get(rfr.job_id) ?? [];
    const matchedExposures: ActivityExposureItem[] = [];
    const seenExposureIds = new Set<string>();

    const rfrNormNameKey = `${rfr.category}::${normalizeAgentKey(rfr.factor_name)}`;
    for (const expRow of jobExposures) {
      const expItem = toActivityExposureItem(expRow);
      const expUnionKey = buildUnionKey(expItem);
      const expNormNameKey = `${expRow.category}::${normalizeAgentKey(expRow.agent_name)}`;
      if (expUnionKey === rfr.factor_key || expNormNameKey === rfrNormNameKey) {
        if (!seenExposureIds.has(expRow.id)) {
          seenExposureIds.add(expRow.id);
          matchedExposures.push(expItem);
        }
      }
    }

    const calculated = calculateRealCohraFactorAssessment({
      category: rfr.category,
      agentName: rfr.factor_name,
      catalogKey: rfr.factor_key.includes('::') && !rfr.factor_key.includes('::custom_')
        ? rfr.factor_key.split('::').slice(1).join('::')
        : undefined,
      exposures: matchedExposures,
      savedValues: undefined,
    });

    const unitFallback = matchedExposures.find((e) => e.unit)?.unit || rfr.unit_of_measure;
    const effectiveUnit = calculated.unitOfMeasure || unitFallback || null;

    await run(
      `
      UPDATE risk_factor_results
      SET
        measured_value = $2,
        measured_text = $3,
        oel = $4,
        al = $5,
        unit_of_measure = $6,
        initial_er = $7,
        initial_hr = $8,
        initial_score = $9,
        initial_level_rank = $10,
        level_source = $11,
        level_basis = $12,
        initial_er_default = $13,
        initial_hr_default = $14,
        initial_score_default = $15
      WHERE id = $1;
      `,
      [
        rfr.id,
        calculated.measuredValue,
        calculated.measuredText,
        calculated.oel,
        calculated.al,
        effectiveUnit,
        calculated.initialEr,
        calculated.initialHr,
        calculated.initialScore,
        calculated.initialLevelRank,
        calculated.levelSource,
        calculated.levelBasis,
        calculated.initialErDefault,
        calculated.initialHrDefault,
        calculated.initialScoreDefault,
      ]
    );

    recalculatedCount += 1;
    afterRankList.push({ initial_level_rank: calculated.initialLevelRank });

    if (historyMeta) {
      const oldRank = rfr.initial_level_rank === null ? null : Number(rfr.initial_level_rank);
      const newRank = calculated.initialLevelRank === null ? null : Number(calculated.initialLevelRank);
      const oldScore = rfr.initial_score === null ? null : Number(rfr.initial_score);
      const newScore = calculated.initialScore === null ? null : Number(calculated.initialScore);
      const oldOel = rfr.oel === null ? null : Number(rfr.oel);
      const newOel = calculated.oel === null ? null : Number(calculated.oel);
      if (oldRank !== newRank || oldScore !== newScore || oldOel !== newOel || (rfr.unit_of_measure ?? null) !== effectiveUnit) {
        const targetMap = historyMeta.extraByJob ?? new Map<string, JobChangeEntryInput[]>();
        historyMeta.extraByJob = targetMap;
        const list = targetMap.get(rfr.job_id) || [];
        list.push({
          eventType: 'risk_recalculated',
          entityType: 'risk_result',
          entityId: String(rfr.id),
          fieldName: oldRank !== newRank ? 'initial_level_rank' : 'oel',
          oldValue: oldRank !== newRank ? formatRiskRankFa(oldRank) : (rfr.unit_of_measure ?? oldScore),
          newValue: oldRank !== newRank ? formatRiskRankFa(newRank) : (effectiveUnit ?? newScore),
          summaryFa:
            oldRank !== newRank
              ? `بازمحاسبه ریسک «${rfr.factor_name}» پس از اصلاح OEL: ${formatRiskRankFa(oldRank)} → ${formatRiskRankFa(newRank)}`
              : `به‌روزرسانی محاسبه ریسک «${rfr.factor_name}» پس از اصلاح OEL/واحد`,
          requireDiff: false,
        });
        targetMap.set(rfr.job_id, list);
      }
    }
  }

  if (historyMeta?.extraByJob) {
    for (const [jobId, entries] of historyMeta.extraByJob.entries()) {
      await recordJobChange(run, {
        jobId,
        actorUserId: historyMeta.actor?.actorUserId ?? null,
        actorUsername: historyMeta.actor?.actorUsername ?? null,
        actorRole: historyMeta.actor?.actorRole || 'expert',
        source: historyMeta.source,
        batchId: historyMeta.batchId,
        reason: historyMeta.reason,
        entries,
      });
    }
  }

  return {
    recalculatedCount,
    manualPreservedCount,
    beforeLevels,
    afterLevels: summarizeFactorRanks(afterRankList),
  };
}

function buildExposuresByJobMap(rows: ReadonlyArray<DbExposureRow>): Map<string, DbExposureRow[]> {
  const map = new Map<string, DbExposureRow[]>();
  for (const r of rows) {
    const arr = map.get(r.job_id);
    if (arr) arr.push(r);
    else map.set(r.job_id, [r]);
  }
  return map;
}

function buildEmfReclassificationCsv(items: ReadonlyArray<EmfReclassificationItem>): string {
  const header = [
    'شناسه_مواجهه',
    'شناسه_شغل',
    'مجتمع',
    'واحد',
    'شغل',
    'agent قدیم',
    'agent جدید',
    'catalog_key قدیم',
    'catalog_key جدید',
    'مقدار_اندازه‌گیری',
    'OEL_ثبت‌شده',
  ].join(',');

  const lines = items.map((item) =>
    [
      item.exposureId,
      item.jobId,
      item.complexName,
      item.unitName,
      item.jobTitle,
      item.oldAgentName,
      item.newAgentName,
      item.oldCatalogKey ?? '',
      item.newCatalogKey,
      item.exposureAmount ?? '',
      item.oelLimit ?? '',
    ]
      .map(escapeCsvCell)
      .join(',')
  );

  return '\uFEFF' + [header, ...lines].join('\n');
}

function buildSuspiciousReportData(exposures: ReadonlyArray<DbExposureRow>): {
  rows: SuspiciousOelReportRow[];
  groupCSummary: { totalRows: number; substanceCount: number; touchedRows: number };
  csv: string;
} {
  const physChem = exposures.filter((r) => r.category === 'physical' || r.category === 'chemical');
  const wrapped = physChem.map((r) => ({
    row: r,
    identity: normalizeSubstanceIdentity({
      category: r.category,
      catalogKey: r.catalog_key,
      agentName: r.agent_name,
    }),
    meas: parseMeasurementText(r.exposure_amount, { catalogKey: r.catalog_key ?? undefined }),
    oel: parseMeasurementText(r.oel_limit, { catalogKey: r.catalog_key ?? undefined }),
  }));

  const countMatching = (pred: (w: (typeof wrapped)[number]) => boolean) => wrapped.filter(pred).length;

  const rows: SuspiciousOelReportRow[] = [
    {
      substance: 'آمونیاک (NH3)',
      recordedOel: '1187 ppm',
      rowCount: countMatching((w) => w.identity.substanceName === 'آمونیاک (NH3)' && w.oel.value === 1187),
      expectedOel: '25 ppm',
      ratioToExpected: '۴۷٫۴۸ (الگوی ضریب ۴۷٫۵)',
      note: 'نسبت مقدارها به هم الگوی ضریب ثابت دارد: ۴۷٫۵ و ۱۱٫۵ — دست‌نخورده (منتظر فهرست رسمی)',
    },
    {
      substance: 'آمونیاک (NH3)',
      recordedOel: '287 ppm',
      rowCount: countMatching((w) => w.identity.substanceName === 'آمونیاک (NH3)' && w.oel.value === 287),
      expectedOel: '25 ppm',
      ratioToExpected: '۱۱٫۴۸ (الگوی ضریب ۱۱٫۵)',
      note: 'نسبت مقدارها به هم الگوی ضریب ثابت دارد: ۴۷٫۵ و ۱۱٫۵ — دست‌نخورده (منتظر فهرست رسمی)',
    },
    {
      substance: 'آمونیاک (NH3)',
      recordedOel: '475 ppm',
      rowCount: countMatching((w) => w.identity.substanceName === 'آمونیاک (NH3)' && w.oel.value === 475),
      expectedOel: '25 ppm',
      ratioToExpected: '۱۹',
      note: 'مقدار مشکوک غیرهم‌خوان با ۲۵ ppm — دست‌نخورده (منتظر فهرست رسمی)',
    },
    {
      substance: 'آمونیاک (NH3)',
      recordedOel: '17 mg/m³',
      rowCount: countMatching(
        (w) =>
          w.identity.substanceName === 'آمونیاک (NH3)' &&
          w.oel.value === 17 &&
          w.oel.unit === 'mg_m3'
      ),
      expectedOel: '25 ppm (~17.4 mg/m³)',
      ratioToExpected: '۱ (واحد mg/m³ به‌جای ppm)',
      note: 'ثبت‌شده بر حسب mg/m³؛ بدون تبدیل به ppm و دست‌نخورده حفظ شد (منتظر فهرست رسمی)',
    },
    {
      substance: 'سیکلوهگزیل آمین',
      recordedOel: '475 ppm',
      rowCount: countMatching((w) => w.identity.substanceName === 'سیکلوهگزیل آمین' && w.oel.value === 475),
      expectedOel: '10 ppm',
      ratioToExpected: '۴۷٫۵',
      note: 'نسبت مقدارها به هم الگوی ضریب ثابت دارد: ۴۷٫۵ و ۱۱٫۵ — دست‌نخورده (منتظر فهرست رسمی)',
    },
    {
      substance: 'سیکلوهگزیل آمین',
      recordedOel: '115 ppm',
      rowCount: countMatching((w) => w.identity.substanceName === 'سیکلوهگزیل آمین' && w.oel.value === 115),
      expectedOel: '10 ppm',
      ratioToExpected: '۱۱٫۵',
      note: 'نسبت مقدارها به هم الگوی ضریب ثابت دارد: ۴۷٫۵ و ۱۱٫۵ — دست‌نخورده (منتظر فهرست رسمی)',
    },
    {
      substance: 'مورفولین',
      recordedOel: '950 ppm',
      rowCount: countMatching((w) => w.identity.substanceName === 'مورفولین' && w.oel.value === 950),
      expectedOel: '20 ppm',
      ratioToExpected: '۴۷٫۵',
      note: 'نسبت مقدارها به هم الگوی ضریب ثابت دارد: ۴۷٫۵ و ۱۱٫۵ — دست‌نخورده (منتظر فهرست رسمی)',
    },
    {
      substance: 'مورفولین',
      recordedOel: '230 ppm',
      rowCount: countMatching((w) => w.identity.substanceName === 'مورفولین' && w.oel.value === 230),
      expectedOel: '20 ppm',
      ratioToExpected: '۱۱٫۵',
      note: 'نسبت مقدارها به هم الگوی ضریب ثابت دارد: ۴۷٫۵ و ۱۱٫۵ — دست‌نخورده (منتظر فهرست رسمی)',
    },
    {
      substance: 'اسید کلریدریک (HCl)',
      recordedOel: '95 ppm',
      rowCount: countMatching((w) => w.identity.substanceName === 'اسید کلریدریک (HCl)' && w.oel.value === 95),
      expectedOel: '2 ppm',
      ratioToExpected: '۴۷٫۵',
      note: 'نسبت مقدارها به هم الگوی ضریب ثابت دارد: ۴۷٫۵ و ۱۱٫۵ — دست‌نخورده (منتظر فهرست رسمی)',
    },
    {
      substance: 'سولفید هیدروژن (H2S)',
      recordedOel: '0.1 µg (۵ ردیف) + meas=0.1 µg / oel=3 (۱ ردیف)',
      rowCount: countMatching(
        (w) =>
          w.identity.substanceName === 'سولفید هیدروژن (H2S)' &&
          (w.meas.unit === 'bare_ug' || w.oel.unit === 'bare_ug')
      ),
      expectedOel: '1 ppm (منتظر فهرست رسمی)',
      ratioToExpected: '۰٫۱ / ۱ = ۰٫۱ (واحد نامعتبر µg)',
      note: 'هر ۶ ردیف دارای µg بدون مخرج حجم دست‌نخورده نگه داشته شد (منتظر فهرست رسمی)',
    },
    {
      substance: 'بنزن',
      recordedOel: '0.5 (بدون واحد) در برابر 0.02 ppm',
      rowCount: countMatching(
        (w) =>
          w.identity.substanceName === 'بنزن' &&
          (w.oel.value === 0.5 || w.oel.value === 0.02)
      ),
      expectedOel: '۰٫۵ یا ۰٫۰۲ ppm (تعیین از فهرست رسمی)',
      ratioToExpected: '۲۵ (۰٫۵ در برابر ۰٫۰۲)',
      note: 'مقادیر عددی OEL تغییر نکرد؛ فقط واحد ppm روی ردیف‌های فاقد واحد اعمال شد',
    },
    {
      substance: 'کلر (Cl2)',
      recordedOel: '0.1 (بدون واحد/ppm) در برابر 0.5 ppm',
      rowCount: countMatching(
        (w) =>
          w.identity.substanceName === 'کلر (Cl2)' &&
          (w.oel.value === 0.1 || w.oel.value === 0.5)
      ),
      expectedOel: '۰٫۱ یا ۰٫۵ ppm (تعیین از فهرست رسمی)',
      ratioToExpected: '۰٫۲ (۰٫۱ در برابر ۰٫۵)',
      note: 'مقادیر عددی OEL تغییر نکرد؛ فقط واحد ppm روی ردیف‌های فاقد واحد اعمال شد',
    },
    {
      substance: 'استایرن',
      recordedOel: '10 در برابر 20 ppm',
      rowCount: countMatching(
        (w) =>
          w.identity.substanceName === 'استایرن' &&
          (w.oel.value === 10 || w.oel.value === 20)
      ),
      expectedOel: '۱۰ یا ۲۰ ppm (تعیین از فهرست رسمی)',
      ratioToExpected: '۲ (۲۰ در برابر ۱۰)',
      note: 'مقادیر عددی OEL تغییر نکرد؛ فقط واحد ppm روی ردیف‌های فاقد واحد اعمال شد',
    },
    {
      substance: 'اتیلن',
      recordedOel: '200 ppm (۱ ردیف) در برابر 1 ppm (۲۵ ردیف)',
      rowCount: countMatching(
        (w) =>
          w.identity.substanceName === 'اتیلن' &&
          (w.oel.value === 200 || w.oel.value === 1)
      ),
      expectedOel: '۱ یا ۲۰۰ ppm (تعیین از فهرست رسمی)',
      ratioToExpected: '۲۰۰ (۲۰۰ در برابر ۱)',
      note: 'تفاوت شدید ۱ در برابر ۲۰۰ ppm؛ مقادیر عددی OEL دست‌نخورده نگه داشته شد',
    },
    {
      substance: 'اتیلن دی کلراید (EDC)',
      recordedOel: '5 ppm (۱۲ ردیف) در برابر 10 ppm (۲ ردیف)',
      rowCount: countMatching(
        (w) =>
          w.identity.substanceName === 'اتیلن دی کلراید (EDC)' &&
          (w.oel.value === 5 || w.oel.value === 10)
      ),
      expectedOel: '۵ یا ۱۰ ppm (تعیین از فهرست رسمی)',
      ratioToExpected: '۲ (۱۰ در برابر ۵)',
      note: 'دو مقدار OEL در داده؛ مقادیر عددی دست‌نخورده و فقط واحد ppm ثبت شد',
    },
  ];

  const auditReport = buildOelAuditStage2And3Report({
    exposures: physChem.map((r) => ({
      id: r.id,
      category: r.category,
      catalogKey: r.catalog_key,
      agentName: r.agent_name,
      normalizedAgentName: r.normalized_agent_name,
      exposureAmount: r.exposure_amount,
      oelLimit: r.oel_limit,
      unitOfMeasure: r.unit_of_measure,
      exposureDurationText: r.exposure_duration_text,
      complexName: r.complex_name,
      unitName: r.unit_name,
      jobTitle: r.job_title,
    })),
    officialRows: [],
  });

  const groupCItems = auditReport.unitlessBySubstance.filter((u) => u.group === 'ج');
  for (const gc of groupCItems) {
    rows.push({
      substance: gc.substanceName,
      recordedOel: gc.observedOelValues.join(' | ') || 'بدون واحد',
      rowCount: gc.eitherMissingUnitRows,
      expectedOel: 'نامشخص (منتظر فهرست رسمی)',
      ratioToExpected: '—',
      note: 'گروه ج (۶۲ ردیف بدون واحد در کل دیتابیس) — کاملاً دست‌نخورده نگه داشته شد',
    });
  }

  const header = [
    'ماده',
    'OEL ثبت‌شده',
    'تعداد ردیف',
    'OEL مورد انتظار',
    'نسبت به OEL مورد انتظار',
    'یادداشت',
  ].join(',');

  const csvLines = rows.map((r) =>
    [r.substance, r.recordedOel, r.rowCount, r.expectedOel, r.ratioToExpected, r.note]
      .map(escapeCsvCell)
      .join(',')
  );

  return {
    rows,
    groupCSummary: {
      totalRows: auditReport.unitlessTotals.groupC,
      substanceCount: groupCItems.length,
      touchedRows: 0,
    },
    csv: '\uFEFF' + [header, ...csvLines].join('\n'),
  };
}

/**
 * Applies all approved OEL Phase 4 unit & category decisions in ONE atomic transaction
 * with distinct batch_id per group logged in audit_log, selective risk recalculation,
 * and report file generation.
 */
export async function applyOelPhase4ExpertDecisions(options?: {
  writeReportFiles?: boolean;
  historyContext?: JobChangeActorContext;
}): Promise<OelPhase4ExecutionReport> {
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();
  const historyActor = options?.historyContext;

  const shouldWriteFiles = options?.writeReportFiles ?? true;
  const reportsDir = path.join(DATA_DIR, 'reports');
  const emfCsvPath = path.join(reportsDir, 'phase4-oel-emf-reclassification-19rows.csv');
  const suspiciousCsvPath = path.join(reportsDir, 'مقدارهای مشکوک — منتظر فهرست رسمی.csv');

  let reportResult!: OelPhase4ExecutionReport;

  await withDbTransaction(async (run) => {
    const initialExposures = await loadAllExposures(run);
    const overallBeforeLevels = await loadOverallLevelCounts(run);
    const totalFactorResultsBefore = overallBeforeLevels.total;

    // Pre-compute Stage 3B classifications & suspicious report from untouched initial snapshot
    const physChemInitial = initialExposures.filter(
      (r) => r.category === 'physical' || r.category === 'chemical'
    );
    const stage3Audit = buildOelAuditStage2And3Report({
      exposures: physChemInitial.map((r) => ({
        id: r.id,
        category: r.category,
        catalogKey: r.catalog_key,
        agentName: r.agent_name,
        normalizedAgentName: r.normalized_agent_name,
        exposureAmount: r.exposure_amount,
        oelLimit: r.oel_limit,
        unitOfMeasure: r.unit_of_measure,
        exposureDurationText: r.exposure_duration_text,
        complexName: r.complex_name,
        unitName: r.unit_name,
        jobTitle: r.job_title,
      })),
      officialRows: [],
    });

    const suspiciousReport = buildSuspiciousReportData(initialExposures);

    // Pre-capture 19 EMF °C rows before any changes
    const emfDegCRowsInitial = initialExposures.filter((r) => {
      if (r.category !== 'physical' && r.category !== 'chemical') return false;
      const ident = normalizeSubstanceIdentity({
        category: r.category,
        catalogKey: r.catalog_key,
        agentName: r.agent_name,
      });
      const isEmf =
        ident.substanceName.includes('EMF') ||
        r.catalog_key === 'phy_magnetic' ||
        r.catalog_key === 'phy_electric';
      if (!isEmf) return false;
      const meas = parseMeasurementText(r.exposure_amount, { catalogKey: r.catalog_key ?? undefined });
      const oel = parseMeasurementText(r.oel_limit, { catalogKey: r.catalog_key ?? undefined });
      return meas.displayUnit === '°C' || oel.displayUnit === '°C';
    });

    const emfReclassificationList: EmfReclassificationItem[] = emfDegCRowsInitial.map((r) => ({
      exposureId: r.id,
      jobId: r.job_id,
      activityId: r.activity_id,
      complexName: r.complex_name,
      unitName: r.unit_name,
      jobTitle: r.job_title,
      oldAgentName: r.agent_name,
      newAgentName: 'استرس حرارتی (WBGT)',
      oldCatalogKey: r.catalog_key,
      newCatalogKey: 'phy_wbgt',
      exposureAmount: r.exposure_amount,
      oelLimit: r.oel_limit,
    }));

    const emfReclassificationCsv = buildEmfReclassificationCsv(emfReclassificationList);

    const groups: GroupExecutionSummary[] = [];
    let totalAuditRowsWritten = 0;

    // Track in-memory mirror of exposures so subsequent groups see exact updated categories/units
    const currentById = new Map<string, DbExposureRow>(
      initialExposures.map((r) => [r.id, { ...r }])
    );

    // Build Group A proposed unit lookup from Stage 3B
    const groupAProposedUnitBySubstance = new Map<string, string>();
    for (const item of stage3Audit.unitlessBySubstance) {
      if (item.group === 'الف' && item.proposedUnitForReview) {
        groupAProposedUnitBySubstance.set(item.substanceName, item.proposedUnitForReview);
      }
    }

    // Helper: check if row currently has missing numeric unit in either measured or OEL
    const isMissingUnitForGroupA = (r: DbExposureRow): boolean => {
      if (r.category !== 'physical' && r.category !== 'chemical') return false;
      const explicitCol = r.unit_of_measure?.trim() || null;
      const meas = parseMeasurementText(r.exposure_amount, { catalogKey: r.catalog_key ?? undefined });
      const oel = parseMeasurementText(r.oel_limit, { catalogKey: r.catalog_key ?? undefined });
      const measNum = meas.value !== null && !meas.isControlOrInvalidText && !meas.isDurationOnly;
      const oelNum = oel.value !== null && !oel.isControlOrInvalidText && !oel.isDurationOnly;
      const measNoUnit = measNum && !(meas.displayUnit || explicitCol);
      const oelNoUnit = oelNum && !(oel.displayUnit || explicitCol);
      return measNoUnit || oelNoUnit;
    };

    // =========================================================================
    // GROUP 1: گروه الف (۵۹۳ ردیف) — unit_source = 'inferred'
    // =========================================================================
    {
      const tracker = buildSelectorTracker();
      let modified = 0;
      let auditCount = 0;
      const substanceCounts = new Map<string, number>();

      const histByJob = new Map<string, JobChangeEntryInput[]>();
      for (const row of currentById.values()) {
        if (row.category !== 'physical' && row.category !== 'chemical') continue;
        const ident = normalizeSubstanceIdentity({
          category: row.category,
          catalogKey: row.catalog_key,
          agentName: row.agent_name,
        });
        const proposedUnit = groupAProposedUnitBySubstance.get(ident.substanceName);
        if (!proposedUnit) continue;
        if (!isMissingUnitForGroupA(row)) continue;

        const beforeJson = snapshotExposureForAudit(row);
        row.unit_of_measure = proposedUnit;
        row.unit_source = 'inferred';
        const afterJson = snapshotExposureForAudit(row);

        await run(
          `
          UPDATE exposure_activity_exposures
          SET unit_of_measure = $2, unit_source = 'inferred', updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [row.id, proposedUnit]
        );
        await insertAuditRecord(run, {
          entity: 'exposure_activity_exposures',
          entityId: row.id,
          action: 'oel_phase4_group_a_inferred_unit',
          batchId: OEL_PHASE4_BATCH_IDS.group1InferredUnits,
          beforeJson,
          afterJson,
        });

        const jHist = histByJob.get(row.job_id) || [];
        jHist.push({
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: row.id,
          fieldName: 'unit_of_measure',
          oldValue: beforeJson.unit_of_measure ?? null,
          newValue: proposedUnit,
          summaryFa: `اصلاح واحد اندازه‌گیری «${row.agent_name}»: ${String(beforeJson.unit_of_measure ?? '—')} → ${proposedUnit}`,
        });
        histByJob.set(row.job_id, jHist);

        tracker.addExposureRow(row);
        modified += 1;
        auditCount += 1;
        totalAuditRowsWritten += 1;
        substanceCounts.set(ident.substanceName, (substanceCounts.get(ident.substanceName) ?? 0) + 1);
      }

      const exposuresByJob = buildExposuresByJobMap(Array.from(currentById.values()));
      const recalc = await recalculateTargetedFactorResults(run, exposuresByJob, tracker, {
        batchId: OEL_PHASE4_BATCH_IDS.group1InferredUnits,
        source: 'oel_fix',
        reason: 'اصلاح OEL (گروه الف — واحد استنتاج‌شده)',
        actor: historyActor,
        extraByJob: histByJob,
      });

      groups.push({
        groupKey: '1',
        titleFa: 'گروه الف — اعمال واحد استنتاج‌شده روی ردیف‌های هم‌رأی',
        batchId: OEL_PHASE4_BATCH_IDS.group1InferredUnits,
        unitSource: 'inferred',
        modifiedExposureRows: modified,
        auditLogRows: auditCount,
        recalculatedFactorRows: recalc.recalculatedCount,
        manualPreservedFactorRows: recalc.manualPreservedCount,
        beforeLevels: recalc.beforeLevels,
        afterLevels: recalc.afterLevels,
        details: Array.from(substanceCounts.entries())
          .sort((a, b) => b[1] - a[1])
          .map(([sub, cnt]) => `${sub}: ${cnt} ردیف -> ${groupAProposedUnitBySubstance.get(sub)}`),
      });
    }

    // =========================================================================
    // GROUP 2a: ۱۹ ردیف EMF با واحد °C -> استرس حرارتی (WBGT)
    // =========================================================================
    const group2HandledIds = new Set<string>();
    {
      const tracker = buildSelectorTracker();
      let modified = 0;
      let auditCount = 0;

      // Track existing normalized_agent_names per (job_id, activity_id, category) to prevent unique index collision
      const existingActKeys = new Set<string>();
      for (const r of currentById.values()) {
        existingActKeys.add(`${r.job_id}::${r.activity_id}::${r.category}::${r.normalized_agent_name}`);
      }

      const histByJob = new Map<string, JobChangeEntryInput[]>();
      for (const item of emfReclassificationList) {
        const row = currentById.get(item.exposureId);
        if (!row) continue;

        const beforeJson = snapshotExposureForAudit(row);
        tracker.addExposureRow(row); // Also track old phy_electric factor!

        const candidateNorm = 'استرس حرارتی (wbgt)';
        const candidateKey = `${row.job_id}::${row.activity_id}::physical::${candidateNorm}`;
        const oldKey = `${row.job_id}::${row.activity_id}::${row.category}::${row.normalized_agent_name}`;
        existingActKeys.delete(oldKey);

        let targetAgentName = 'استرس حرارتی (WBGT)';
        let targetNormName = candidateNorm;
        if (existingActKeys.has(candidateKey)) {
          targetAgentName = `استرس حرارتی (WBGT - انتقال از EMF ${row.id.slice(-4)})`;
          targetNormName = normalizeAgentKey(targetAgentName);
        }
        existingActKeys.add(`${row.job_id}::${row.activity_id}::physical::${targetNormName}`);
        item.newAgentName = targetAgentName;

        row.agent_name = targetAgentName;
        row.normalized_agent_name = targetNormName;
        row.catalog_key = 'phy_wbgt';
        row.unit_of_measure = '°C';
        row.unit_source = 'expert';
        row.is_custom_agent = false;

        const afterJson = snapshotExposureForAudit(row);
        afterJson.reclassification_reason = 'مقدار و OEL دمایی (°C) اشتباهاً در ردیف EMF ثبت شده بود';

        await run(
          `
          UPDATE exposure_activity_exposures
          SET
            agent_name = $2,
            normalized_agent_name = $3,
            catalog_key = 'phy_wbgt',
            unit_of_measure = '°C',
            unit_source = 'expert',
            is_custom_agent = FALSE,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [row.id, targetAgentName, targetNormName]
        );
        await insertAuditRecord(run, {
          entity: 'exposure_activity_exposures',
          entityId: row.id,
          action: 'oel_phase4_reclassify_emf_to_wbgt',
          batchId: OEL_PHASE4_BATCH_IDS.group2aEmfToWbgt,
          beforeJson,
          afterJson,
        });

        const jHist = histByJob.get(row.job_id) || [];
        jHist.push({
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: row.id,
          fieldName: 'agent_name',
          oldValue: String(beforeJson.agent_name ?? ''),
          newValue: targetAgentName,
          summaryFa: `انتقال مواجهه از «${String(beforeJson.agent_name ?? '')}» به «${targetAgentName}» (اصلاح واحد °C)`,
        });
        histByJob.set(row.job_id, jHist);

        tracker.addExposureRow(row); // Also track phy_wbgt factor!
        group2HandledIds.add(row.id);
        modified += 1;
        auditCount += 1;
        totalAuditRowsWritten += 1;
      }

      const exposuresByJob = buildExposuresByJobMap(Array.from(currentById.values()));
      const recalc = await recalculateTargetedFactorResults(run, exposuresByJob, tracker, {
        batchId: OEL_PHASE4_BATCH_IDS.group2aEmfToWbgt,
        source: 'oel_fix',
        reason: 'اصلاح OEL (انتقال EMF با واحد °C به استرس حرارتی)',
        actor: historyActor,
        extraByJob: histByJob,
      });

      groups.push({
        groupKey: '2a',
        titleFa: 'گروه ۲الف — انتقال ۱۹ ردیف EMF دارای واحد °C به استرس حرارتی (WBGT)',
        batchId: OEL_PHASE4_BATCH_IDS.group2aEmfToWbgt,
        unitSource: 'expert',
        modifiedExposureRows: modified,
        auditLogRows: auditCount,
        recalculatedFactorRows: recalc.recalculatedCount,
        manualPreservedFactorRows: recalc.manualPreservedCount,
        beforeLevels: recalc.beforeLevels,
        afterLevels: recalc.afterLevels,
        details: [
          `${modified} ردیف از میدانهای الکتریکی (phy_electric) به استرس حرارتی (phy_wbgt) منتقل شد.`,
        ],
      });
    }

    // =========================================================================
    // GROUP 2b: ۲ ردیف بنزن + ۲ ردیف استایرن با دسته physical -> chemical
    // =========================================================================
    {
      const tracker = buildSelectorTracker();
      let modified = 0;
      let auditCount = 0;

      const targetRows = Array.from(currentById.values()).filter((r) => {
        if (r.category !== 'physical') return false;
        const ident = normalizeSubstanceIdentity({
          category: r.category,
          catalogKey: r.catalog_key,
          agentName: r.agent_name,
        });
        return ident.substanceName === 'بنزن' || ident.substanceName === 'استایرن';
      });

      const affectedJobIds = new Set<string>();
      const histByJob = new Map<string, JobChangeEntryInput[]>();
      for (const row of targetRows) {
        const beforeJson = snapshotExposureForAudit(row);
        const catMatch = matchAgentToCatalog('chemical', row.agent_name, []);
        const newCatalogKey = catMatch.catalogKey ?? null;
        const newIsCustom = Boolean(catMatch.isCustomAgent);

        row.category = 'chemical';
        row.catalog_key = newCatalogKey;
        row.is_custom_agent = newIsCustom;

        const afterJson = snapshotExposureForAudit(row);
        afterJson.reclassification_reason = 'ماده شیمیایی اشتباهاً در دسته physical ثبت شده بود';

        await run(
          `
          UPDATE exposure_activity_exposures
          SET
            category = 'chemical'::hazard_category,
            catalog_key = $2,
            is_custom_agent = $3,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [row.id, newCatalogKey, newIsCustom]
        );
        await insertAuditRecord(run, {
          entity: 'exposure_activity_exposures',
          entityId: row.id,
          action: 'oel_phase4_reclassify_physical_to_chemical',
          batchId: OEL_PHASE4_BATCH_IDS.group2bBenzeneStyreneCategory,
          beforeJson,
          afterJson,
        });

        const jHist = histByJob.get(row.job_id) || [];
        jHist.push({
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: row.id,
          fieldName: 'category',
          oldValue: 'فیزیکی',
          newValue: 'شیمیایی',
          summaryFa: `انتقال گروه مواجهه «${row.agent_name}» از فیزیکی به شیمیایی`,
        });
        histByJob.set(row.job_id, jHist);

        affectedJobIds.add(row.job_id);
        tracker.addExposureRow(row);
        modified += 1;
        auditCount += 1;
        totalAuditRowsWritten += 1;
      }

      // Move corresponding existing physical::custom_بنزن & physical::custom_استایرن RFR rows in-place to chemical
      if (affectedJobIds.size > 0) {
        const candidateRfrs = await run<DbFactorResultRow>(
          `
          SELECT
            rfr.id, rfr.assessment_id, ra.job_id, rfr.category::text AS category,
            rfr.factor_key, rfr.factor_name, rfr.level_source, rfr.level_basis,
            rfr.initial_er, rfr.initial_hr, rfr.initial_score, rfr.initial_level_rank,
            rfr.initial_er_default, rfr.initial_hr_default, rfr.initial_score_default,
            rfr.measured_value, rfr.measured_text, rfr.oel, rfr.al, rfr.unit_of_measure,
            rfr.residual_er, rfr.residual_hr, rfr.residual_score, rfr.residual_level_rank
          FROM risk_factor_results rfr
          JOIN risk_assessments ra ON ra.id = rfr.assessment_id
          WHERE ra.job_id = ANY($1::text[])
            AND rfr.category = 'physical'
            AND rfr.factor_key IN ('physical::custom_بنزن', 'physical::custom_استایرن')
          ORDER BY rfr.id ASC;
          `,
          [Array.from(affectedJobIds)]
        );

        for (const rfr of candidateRfrs) {
          const beforeFactorJson = snapshotFactorForAudit(rfr);
          const nextCatMatch = matchAgentToCatalog('chemical', rfr.factor_name, []);
          const nextFactorKey = buildUnionKey({
            category: 'chemical',
            catalogKey: nextCatMatch.catalogKey,
            agentName: rfr.factor_name,
          });

          await run(
            `
            UPDATE risk_factor_results
            SET category = 'chemical'::hazard_category, factor_key = $2
            WHERE id = $1;
            `,
            [rfr.id, nextFactorKey]
          );

          const afterFactorJson = {
            ...beforeFactorJson,
            category: 'chemical',
            factor_key: nextFactorKey,
          };
          await insertAuditRecord(run, {
            entity: 'risk_factor_results',
            entityId: String(rfr.id),
            action: 'oel_phase4_reclassify_factor_category',
            batchId: OEL_PHASE4_BATCH_IDS.group2bBenzeneStyreneCategory,
            beforeJson: beforeFactorJson,
            afterJson: afterFactorJson,
          });
          tracker.addExplicitFactorId(rfr.job_id, rfr.id);
          auditCount += 1;
          totalAuditRowsWritten += 1;
        }
      }

      const exposuresByJob = buildExposuresByJobMap(Array.from(currentById.values()));
      const recalc = await recalculateTargetedFactorResults(run, exposuresByJob, tracker, {
        batchId: OEL_PHASE4_BATCH_IDS.group2bBenzeneStyreneCategory,
        source: 'oel_fix',
        reason: 'اصلاح OEL (انتقال بنزن و استایرن به دسته شیمیایی)',
        actor: historyActor,
        extraByJob: histByJob,
      });

      groups.push({
        groupKey: '2b',
        titleFa: 'گروه ۲ب — انتقال ۲ ردیف بنزن و ۲ ردیف استایرن از دسته فیزیکی به شیمیایی',
        batchId: OEL_PHASE4_BATCH_IDS.group2bBenzeneStyreneCategory,
        unitSource: null,
        modifiedExposureRows: modified,
        auditLogRows: auditCount,
        recalculatedFactorRows: recalc.recalculatedCount,
        manualPreservedFactorRows: recalc.manualPreservedCount,
        beforeLevels: recalc.beforeLevels,
        afterLevels: recalc.afterLevels,
        details: [
          `${modified} ردیف (۲ بنزن + ۲ استایرن) به category='chemical' منتقل و ۴ ردیف ارزیابی متناظر درجا به‌روزرسانی شد.`,
        ],
      });
    }

    // =========================================================================
    // GROUP 2c: ردیف 30lx در استرس حرارتی -> 30 °C (دلیل: غلط تایپی)
    // =========================================================================
    {
      const tracker = buildSelectorTracker();
      let modified = 0;
      let auditCount = 0;

      const typoRows = Array.from(currentById.values()).filter((r) => {
        const ident = normalizeSubstanceIdentity({
          category: r.category,
          catalogKey: r.catalog_key,
          agentName: r.agent_name,
        });
        return (
          r.id === 'EXP-JSON-MXBKB31U-1R8-7636' ||
          (ident.substanceName === 'استرس حرارتی' && /30\s*(?:lx|lux)\b/i.test(r.exposure_amount ?? ''))
        );
      });

      const histByJob = new Map<string, JobChangeEntryInput[]>();
      for (const row of typoRows) {
        const beforeJson = snapshotExposureForAudit(row);
        row.exposure_amount = '30 °C';
        row.unit_of_measure = '°C';
        row.unit_source = 'expert';
        const afterJson = snapshotExposureForAudit(row);
        afterJson.reason = 'غلط تایپی 30lx در استرس حرارتی به 30 °C اصلاح شد';

        await run(
          `
          UPDATE exposure_activity_exposures
          SET
            exposure_amount = '30 °C',
            unit_of_measure = '°C',
            unit_source = 'expert',
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [row.id]
        );
        await insertAuditRecord(run, {
          entity: 'exposure_activity_exposures',
          entityId: row.id,
          action: 'oel_phase4_fix_wbgt_30lx_typo',
          batchId: OEL_PHASE4_BATCH_IDS.group2cWbgt30lxTypo,
          beforeJson,
          afterJson,
        });

        const jHist = histByJob.get(row.job_id) || [];
        jHist.push({
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: row.id,
          fieldName: 'exposure_amount',
          oldValue: beforeJson.exposure_amount ?? null,
          newValue: '30 °C',
          summaryFa: `اصلاح غلط تایپی مقدار مواجهه «${row.agent_name}»: ${String(beforeJson.exposure_amount ?? '—')} → 30 °C`,
        });
        histByJob.set(row.job_id, jHist);

        tracker.addExposureRow(row);
        group2HandledIds.add(row.id);
        modified += 1;
        auditCount += 1;
        totalAuditRowsWritten += 1;
      }

      const exposuresByJob = buildExposuresByJobMap(Array.from(currentById.values()));
      const recalc = await recalculateTargetedFactorResults(run, exposuresByJob, tracker, {
        batchId: OEL_PHASE4_BATCH_IDS.group2cWbgt30lxTypo,
        source: 'oel_fix',
        reason: 'اصلاح غلط تایپی 30lx به 30 °C',
        actor: historyActor,
        extraByJob: histByJob,
      });

      groups.push({
        groupKey: '2c',
        titleFa: 'گروه ۲ج — اصلاح غلط تایپی «30lx» در استرس حرارتی به «30 °C»',
        batchId: OEL_PHASE4_BATCH_IDS.group2cWbgt30lxTypo,
        unitSource: 'expert',
        modifiedExposureRows: modified,
        auditLogRows: auditCount,
        recalculatedFactorRows: recalc.recalculatedCount,
        manualPreservedFactorRows: recalc.manualPreservedCount,
        beforeLevels: recalc.beforeLevels,
        afterLevels: recalc.afterLevels,
        details: typoRows.map((r) => `${r.id}: 30lx -> 30 °C (غلط تایپی)`),
      });
    }

    // =========================================================================
    // GROUP 3: واحدهای گروه ب (unit_source = 'expert')
    // =========================================================================
    {
      const tracker = buildSelectorTracker();
      let modified = 0;
      let auditCount = 0;
      const subCounts = new Map<string, number>();
      let h2so4PpmReplacedCount = 0;
      let dustPpmReplacedCount = 0;
      let emfUtConvertedCount = 0;

      const group3HistByJob = new Map<string, JobChangeEntryInput[]>();
      const pushGroup3Hist = (row: DbExposureRow, oldUnit: unknown, newUnit: string, noteFa: string) => {
        const jHist = group3HistByJob.get(row.job_id) || [];
        jHist.push({
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: row.id,
          fieldName: 'unit_of_measure',
          oldValue: oldUnit,
          newValue: newUnit,
          summaryFa: noteFa,
        });
        group3HistByJob.set(row.job_id, jHist);
      };

      for (const row of currentById.values()) {
        if (row.category !== 'physical' && row.category !== 'chemical') continue;
        // Skip rows already handled by Group 2a (19 EMF->WBGT) or 2c (30lx typo)
        if (group2HandledIds.has(row.id)) continue;

        const ident = normalizeSubstanceIdentity({
          category: row.category,
          catalogKey: row.catalog_key,
          agentName: row.agent_name,
        });
        const meas = parseMeasurementText(row.exposure_amount, {
          catalogKey: row.catalog_key ?? undefined,
        });
        const oel = parseMeasurementText(row.oel_limit, {
          catalogKey: row.catalog_key ?? undefined,
        });
        const hasNumericMeas =
          meas.value !== null && !meas.isControlOrInvalidText && !meas.isDurationOnly;
        const hasNumericOel =
          oel.value !== null && !oel.isControlOrInvalidText && !oel.isDurationOnly;

        // Rule 3A: ppm chemicals
        if (GROUP_B_PPM_CHEMICALS.has(ident.substanceName)) {
          // NEVER touch H2S 0.1 µg / bare_ug rows (6 rows)
          if (meas.unit === 'bare_ug' || oel.unit === 'bare_ug') continue;
          // NEVER touch NH3 17 mg/m³ rows (2 rows)
          if (meas.unit === 'mg_m3' || oel.unit === 'mg_m3') continue;
          // NEVER touch suspicious OEL rows: NH3 1187/287/475 or HCl 95
          if (
            ident.substanceName === 'آمونیاک (NH3)' &&
            (oel.value === 1187 || oel.value === 287 || oel.value === 475)
          ) {
            continue;
          }
          if (ident.substanceName === 'اسید کلریدریک (HCl)' && oel.value === 95) {
            continue;
          }
          if (!hasNumericMeas && !hasNumericOel) continue;

          if (row.unit_of_measure === 'ppm' && row.unit_source === 'expert') continue;

          const beforeJson = snapshotExposureForAudit(row);
          row.unit_of_measure = 'ppm';
          row.unit_source = 'expert';
          const afterJson = snapshotExposureForAudit(row);

          await run(
            `
            UPDATE exposure_activity_exposures
            SET unit_of_measure = 'ppm', unit_source = 'expert', updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [row.id]
          );
          await insertAuditRecord(run, {
            entity: 'exposure_activity_exposures',
            entityId: row.id,
            action: 'oel_phase4_group_b_expert_unit_ppm',
            batchId: OEL_PHASE4_BATCH_IDS.group3ExpertUnits,
            beforeJson,
            afterJson,
          });

          pushGroup3Hist(row, beforeJson.unit_of_measure ?? null, 'ppm', `اصلاح واحد «${row.agent_name}»: ${String(beforeJson.unit_of_measure ?? '—')} → ppm`);
          tracker.addExposureRow(row);
          modified += 1;
          auditCount += 1;
          totalAuditRowsWritten += 1;
          subCounts.set(`${ident.substanceName} (ppm)`, (subCounts.get(`${ident.substanceName} (ppm)`) ?? 0) + 1);
          continue;
        }

        // Rule 3B: mg/m³ for H2SO4 (incl. 36 ppm rows) and Dust (incl. 6 ppm rows) — NO numeric conversion!
        if (GROUP_B_MGM3_CHEMICALS.has(ident.substanceName)) {
          if (!hasNumericMeas && !hasNumericOel) continue;

          const beforeJson = snapshotExposureForAudit(row);
          const nextMeas = replaceInlinePpmWithMgM3(row.exposure_amount);
          const nextOel = replaceInlinePpmWithMgM3(row.oel_limit);
          const hadInlinePpm =
            nextMeas !== row.exposure_amount || nextOel !== row.oel_limit;

          row.exposure_amount = nextMeas;
          row.oel_limit = nextOel;
          row.unit_of_measure = 'mg/m³';
          row.unit_source = 'expert';

          const afterJson = snapshotExposureForAudit(row);
          if (hadInlinePpm) {
            afterJson.note = 'جایگزینی برچسب ppm به mg/m³ بدون تغییر مقدار عددی و بدون تبدیل ppm↔mg/m³';
            if (ident.substanceName === 'اسید سولفوریک (H2SO4)') h2so4PpmReplacedCount += 1;
            else dustPpmReplacedCount += 1;
          }

          await run(
            `
            UPDATE exposure_activity_exposures
            SET
              exposure_amount = $2,
              oel_limit = $3,
              unit_of_measure = 'mg/m³',
              unit_source = 'expert',
              updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [row.id, nextMeas, nextOel]
          );
          await insertAuditRecord(run, {
            entity: 'exposure_activity_exposures',
            entityId: row.id,
            action: 'oel_phase4_group_b_expert_unit_mgm3',
            batchId: OEL_PHASE4_BATCH_IDS.group3ExpertUnits,
            beforeJson,
            afterJson,
          });

          pushGroup3Hist(row, beforeJson.unit_of_measure ?? null, 'mg/m³', `اصلاح واحد «${row.agent_name}»: ${String(beforeJson.unit_of_measure ?? '—')} → mg/m³`);
          tracker.addExposureRow(row);
          modified += 1;
          auditCount += 1;
          totalAuditRowsWritten += 1;
          subCounts.set(`${ident.substanceName} (mg/m³)`, (subCounts.get(`${ident.substanceName} (mg/m³)`) ?? 0) + 1);
          continue;
        }

        // Rule 3C: °C for استرس حرارتی (numeric rows only; prose rows skipped)
        if (ident.substanceName === 'استرس حرارتی') {
          if (!hasNumericMeas && !hasNumericOel) continue;
          if (row.unit_of_measure === '°C' && row.unit_source === 'expert') continue;

          const beforeJson = snapshotExposureForAudit(row);
          row.unit_of_measure = '°C';
          row.unit_source = 'expert';
          const afterJson = snapshotExposureForAudit(row);

          await run(
            `
            UPDATE exposure_activity_exposures
            SET unit_of_measure = '°C', unit_source = 'expert', updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [row.id]
          );
          await insertAuditRecord(run, {
            entity: 'exposure_activity_exposures',
            entityId: row.id,
            action: 'oel_phase4_group_b_expert_unit_degc',
            batchId: OEL_PHASE4_BATCH_IDS.group3ExpertUnits,
            beforeJson,
            afterJson,
          });

          pushGroup3Hist(row, beforeJson.unit_of_measure ?? null, '°C', `اصلاح واحد «${row.agent_name}»: ${String(beforeJson.unit_of_measure ?? '—')} → °C`);
          tracker.addExposureRow(row);
          modified += 1;
          auditCount += 1;
          totalAuditRowsWritten += 1;
          subCounts.set('استرس حرارتی (°C)', (subCounts.get('استرس حرارتی (°C)') ?? 0) + 1);
          continue;
        }

        // Rule 3D: mT for EMF magnetic / electric (excluding 19 °C rows already moved in Group 2a)
        if (
          ident.substanceName === 'میدانهای الکترومغناطیسی (EMF - مغناطیسی)' ||
          ident.substanceName === 'میدانهای الکترومغناطیسی (EMF - الکتریکی)'
        ) {
          if (!hasNumericMeas && !hasNumericOel) continue;

          const beforeJson = snapshotExposureForAudit(row);
          let nextAmount = row.exposure_amount;
          let convertedFromUt = false;

          if (meas.unit === 'ut' && meas.value !== null) {
            const mtValue = Number((meas.value / 1000).toFixed(6));
            nextAmount = `${formatTrimmedDecimal(mtValue)} mT`;
            convertedFromUt = true;
            beforeJson.original_unit = 'µT';
            beforeJson.original_numeric_value = meas.value;
          }

          row.exposure_amount = nextAmount;
          row.unit_of_measure = 'mT';
          row.unit_source = 'expert';

          const afterJson = snapshotExposureForAudit(row);
          if (convertedFromUt && meas.value !== null) {
            afterJson.converted_unit = 'mT';
            afterJson.converted_numeric_value = Number((meas.value / 1000).toFixed(6));
            afterJson.conversion_factor = 0.001;
            emfUtConvertedCount += 1;
          }

          await run(
            `
            UPDATE exposure_activity_exposures
            SET
              exposure_amount = $2,
              unit_of_measure = 'mT',
              unit_source = 'expert',
              updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [row.id, nextAmount]
          );
          await insertAuditRecord(run, {
            entity: 'exposure_activity_exposures',
            entityId: row.id,
            action: convertedFromUt
              ? 'oel_phase4_group_b_emf_ut_to_mt'
              : 'oel_phase4_group_b_expert_unit_mt',
            batchId: OEL_PHASE4_BATCH_IDS.group3ExpertUnits,
            beforeJson,
            afterJson,
          });

          pushGroup3Hist(row, beforeJson.unit_of_measure ?? null, 'mT', convertedFromUt ? `تبدیل واحد «${row.agent_name}» از µT به mT` : `اصلاح واحد «${row.agent_name}»: ${String(beforeJson.unit_of_measure ?? '—')} → mT`);
          tracker.addExposureRow(row);
          modified += 1;
          auditCount += 1;
          totalAuditRowsWritten += 1;
          subCounts.set(`${ident.substanceName} (mT)`, (subCounts.get(`${ident.substanceName} (mT)`) ?? 0) + 1);
        }
      }

      const exposuresByJob = buildExposuresByJobMap(Array.from(currentById.values()));
      const recalc = await recalculateTargetedFactorResults(run, exposuresByJob, tracker, {
        batchId: OEL_PHASE4_BATCH_IDS.group3ExpertUnits,
        source: 'oel_fix',
        reason: 'اصلاح OEL (گروه ب — واحدهای مصوب کارشناس)',
        actor: historyActor,
        extraByJob: group3HistByJob,
      });

      const details = Array.from(subCounts.entries())
        .sort((a, b) => b[1] - a[1])
        .map(([k, v]) => `${k}: ${v} ردیف`);
      details.push(`اسید سولفوریک دارای ppm اصلاح‌شده به mg/m³ (بدون تبدیل عددی): ${h2so4PpmReplacedCount} ردیف`);
      details.push(`گردوغبار دارای ppm اصلاح‌شده به mg/m³ (بدون تبدیل عددی): ${dustPpmReplacedCount} ردیف`);
      details.push(`EMF تبدیل دقیق µT به mT (÷۱۰۰۰): ${emfUtConvertedCount} ردیف`);

      groups.push({
        groupKey: '3',
        titleFa: 'گروه ب — اعمال واحدهای مصوب کارشناس (unit_source=expert) و تبدیل µT→mT',
        batchId: OEL_PHASE4_BATCH_IDS.group3ExpertUnits,
        unitSource: 'expert',
        modifiedExposureRows: modified,
        auditLogRows: auditCount,
        recalculatedFactorRows: recalc.recalculatedCount,
        manualPreservedFactorRows: recalc.manualPreservedCount,
        beforeLevels: recalc.beforeLevels,
        afterLevels: recalc.afterLevels,
        details,
      });
    }

    const overallAfterLevels = await loadOverallLevelCounts(run);
    const totalFactorResultsAfter = overallAfterLevels.total;
    if (totalFactorResultsAfter !== totalFactorResultsBefore) {
      throw new Error(
        `risk_factor_results invariant violated: before=${totalFactorResultsBefore}, after=${totalFactorResultsAfter}`
      );
    }

    const unitSourceRows = await run<{ unit_source: string; cnt: string | number }>(`
      SELECT COALESCE(unit_source, 'NULL') AS unit_source, COUNT(*) AS cnt
      FROM exposure_activity_exposures
      GROUP BY COALESCE(unit_source, 'NULL')
      ORDER BY cnt DESC;
    `);

    reportResult = {
      executedAt: new Date().toISOString(),
      transactionAtomic: true,
      totalAuditRowsWritten,
      totalFactorResultsBefore,
      totalFactorResultsAfter,
      emfReclassificationList,
      emfReclassificationCsvPath: emfCsvPath,
      emfReclassificationCsv,
      suspiciousReportRows: suspiciousReport.rows,
      suspiciousReportCsvPath: suspiciousCsvPath,
      suspiciousReportCsv: suspiciousReport.csv,
      groupCSummary: suspiciousReport.groupCSummary,
      groups,
      overallBeforeLevels,
      overallAfterLevels,
      unitSourceBreakdown: unitSourceRows.map((u) => ({
        unitSource: u.unit_source,
        count: Number(u.cnt ?? 0),
      })),
    };
  });

  if (shouldWriteFiles) {
    fs.mkdirSync(reportsDir, { recursive: true });
    fs.writeFileSync(emfCsvPath, reportResult.emfReclassificationCsv, 'utf8');
    fs.writeFileSync(suspiciousCsvPath, reportResult.suspiciousReportCsv, 'utf8');
  }

  try {
    await executeSql(`
      REINDEX TABLE exposure_activity_exposures;
      REINDEX TABLE risk_factor_results;
      REINDEX TABLE audit_log;
      ANALYZE exposure_activity_exposures;
      ANALYZE risk_factor_results;
      ANALYZE audit_log;
    `);
  } catch {
    // Non-critical post-transaction analyze failure ignored
  }
  await checkpointDatabase();
  invalidateHomeSummaryCache();

  return reportResult;
}

/**
 * Rolls back a single batch_id recorded by OEL Phase 4 in audit_log inside a transaction,
 * restoring exposure_activity_exposures (and any reclassified risk_factor_results metadata)
 * to before_json and selectively recalculating affected risk_factor_results.
 */
export async function rollbackOelBatchById(
  batchId: string,
  options?: { historyContext?: JobChangeActorContext }
): Promise<OelPhase4RollbackReport> {
  await waitForPendingPostgresSync();
  await ensureRelationalCohraSchema();
  const historyActor = options?.historyContext;

  const cleanBatchId = batchId.trim();
  if (!cleanBatchId) {
    throw new Error('batchId الزامی است.');
  }

  let rollbackResult!: OelPhase4RollbackReport;

  await withDbTransaction(async (run) => {
    const existingRollback = await run<{ id: number }>(
      `
      SELECT id FROM audit_log
      WHERE entity = 'oel_phase4_batch'
        AND entity_id = $1
        AND action = 'oel_phase4_rollback'
      LIMIT 1;
      `,
      [cleanBatchId]
    );

    const beforeTotal = (await loadOverallLevelCounts(run)).total;

    if (existingRollback.length > 0) {
      rollbackResult = {
        batchId: cleanBatchId,
        alreadyRolledBack: true,
        rolledBackExposureRows: 0,
        rolledBackFactorRows: 0,
        recalculatedFactorRows: 0,
        totalFactorResultsBefore: beforeTotal,
        totalFactorResultsAfter: beforeTotal,
      };
      return;
    }

    const auditRows = await run<{
      id: number;
      entity: string;
      entity_id: string;
      action: string;
      before_json: Record<string, unknown> | null;
      after_json: Record<string, unknown> | null;
    }>(
      `
      SELECT id, entity, entity_id, action, before_json, after_json
      FROM audit_log
      WHERE batch_id = $1
      ORDER BY id DESC;
      `,
      [cleanBatchId]
    );

    if (auditRows.length === 0) {
      throw new Error(`هیچ رکوردی برای batch_id «${cleanBatchId}» در audit_log یافت نشد.`);
    }

    const tracker = buildSelectorTracker();
    const rollbackHistByJob = new Map<string, JobChangeEntryInput[]>();
    let rolledBackExposureRows = 0;
    let rolledBackFactorRows = 0;

    for (const entry of auditRows) {
      if (entry.entity === 'exposure_activity_exposures' && entry.before_json) {
        const b = entry.before_json;
        // Track current state before rollback so any reclassified factor key is also recalculated
        const curRows = await run<DbExposureRow>(
          `
          SELECT
            e.id, e.job_id, e.activity_id, e.category::text AS category, e.catalog_key,
            e.agent_name, e.normalized_agent_name, e.unit_of_measure, e.unit_source,
            e.source_or_details, e.consequence, e.exposure_duration_text, e.exposure_duration_hours,
            e.exposure_amount, e.oel_limit, e.evaluation_text, e.existing_controls, e.required_controls,
            e.needs_review, e.is_custom_agent, '' AS complex_name, '' AS unit_name, '' AS job_title
          FROM exposure_activity_exposures e
          WHERE e.id = $1;
          `,
          [entry.entity_id]
        );
        if (curRows[0]) {
          tracker.addExposureRow(curRows[0]);
        }

        const prevCategory = String(b.category) as FiveHazardCategory;
        const prevCatalogKey = (b.catalog_key as string | null) ?? null;
        const prevAgentName = String(b.agent_name);
        const prevNormName = String(b.normalized_agent_name);
        const prevUnit = (b.unit_of_measure as string | null) ?? null;
        const prevUnitSource = (b.unit_source as string | null) ?? null;
        const prevAmount = (b.exposure_amount as string | null) ?? null;
        const prevOel = (b.oel_limit as string | null) ?? null;
        const prevCustom = Boolean(b.is_custom_agent);

        await run(
          `
          UPDATE exposure_activity_exposures
          SET
            category = $2::hazard_category,
            catalog_key = $3,
            agent_name = $4,
            normalized_agent_name = $5,
            unit_of_measure = $6,
            unit_source = $7,
            exposure_amount = $8,
            oel_limit = $9,
            is_custom_agent = $10,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            entry.entity_id,
            prevCategory,
            prevCatalogKey,
            prevAgentName,
            prevNormName,
            prevUnit,
            prevUnitSource,
            prevAmount,
            prevOel,
            prevCustom,
          ]
        );

        const jHist = rollbackHistByJob.get(String(b.job_id)) || [];
        jHist.push({
          eventType: 'exposure_updated',
          entityType: 'exposure',
          entityId: entry.entity_id,
          fieldName: 'unit_of_measure',
          oldValue: entry.after_json?.unit_of_measure ?? null,
          newValue: prevUnit,
          summaryFa: `بازگردانی مواجهه «${prevAgentName}» در پی rollback بسته ${cleanBatchId}`,
          requireDiff: false,
        });
        rollbackHistByJob.set(String(b.job_id), jHist);

        tracker.addExposureRow({
          job_id: String(b.job_id),
          category: prevCategory,
          catalog_key: prevCatalogKey,
          agent_name: prevAgentName,
        });
        rolledBackExposureRows += 1;
      } else if (entry.entity === 'risk_factor_results' && entry.before_json) {
        const b = entry.before_json;
        const factorId = Number(entry.entity_id);
        const prevCategory = String(b.category) as FiveHazardCategory;
        const prevFactorKey = String(b.factor_key);
        const prevFactorName = String(b.factor_name);
        await run(
          `
          UPDATE risk_factor_results
          SET
            category = $2::hazard_category,
            factor_key = $3,
            factor_name = $4
          WHERE id = $1;
          `,
          [factorId, prevCategory, prevFactorKey, prevFactorName]
        );
        const jHist = rollbackHistByJob.get(String(b.job_id)) || [];
        jHist.push({
          eventType: 'risk_recalculated',
          entityType: 'risk_result',
          entityId: String(factorId),
          fieldName: 'category',
          oldValue: entry.after_json?.category ?? null,
          newValue: prevCategory,
          summaryFa: `بازگردانی دسته‌بندی ردیف ریسک «${prevFactorName}» در پی rollback`,
          requireDiff: false,
        });
        rollbackHistByJob.set(String(b.job_id), jHist);
        tracker.addExplicitFactorId(String(b.job_id), factorId);
        rolledBackFactorRows += 1;
      }
    }

    const updatedExposures = await loadAllExposures(run);
    const exposuresByJob = buildExposuresByJobMap(updatedExposures);
    const recalc = await recalculateTargetedFactorResults(run, exposuresByJob, tracker, {
      batchId: `rollback:${cleanBatchId}`,
      source: 'rollback',
      reason: `بازگردانی بسته OEL (${cleanBatchId})`,
      actor: historyActor,
      extraByJob: rollbackHistByJob,
    });

    await insertAuditRecord(run, {
      entity: 'oel_phase4_batch',
      entityId: cleanBatchId,
      action: 'oel_phase4_rollback',
      batchId: `rollback:${cleanBatchId}`,
      beforeJson: { rolled_back_batch_id: cleanBatchId },
      afterJson: {
        rolledBackExposureRows,
        rolledBackFactorRows,
        recalculatedFactorRows: recalc.recalculatedCount,
      },
    });

    const afterTotal = (await loadOverallLevelCounts(run)).total;
    rollbackResult = {
      batchId: cleanBatchId,
      alreadyRolledBack: false,
      rolledBackExposureRows,
      rolledBackFactorRows,
      recalculatedFactorRows: recalc.recalculatedCount,
      totalFactorResultsBefore: beforeTotal,
      totalFactorResultsAfter: afterTotal,
    };
  });

  await checkpointDatabase();
  invalidateHomeSummaryCache();
  return rollbackResult;
}
