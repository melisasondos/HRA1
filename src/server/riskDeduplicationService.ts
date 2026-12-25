import { withDbTransaction, type SqlParam, type SqlRow } from '../db/index.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import {
  formatRiskRankFa,
  recordJobChange,
  type JobChangeActorContext,
  type JobChangeEntryInput,
} from './jobChangeHistoryService.ts';

export const RFR_DELETE_ORPHAN_EMF_BATCH_ID = 'rfr-delete-orphan-emf-19';
export const RFR_SOFT_SUPERSEDE_BATCH_ID = 'rfr-dedup-soft-supersede-v1';

export const PROTECTED_UNRANKED_ELECTRIC_KV_IDS: ReadonlyArray<number> = [2421, 2638];

export interface RfrPriorityCandidate {
  rfrId: number;
  assessmentId: number;
  assessmentVersion: number;
  initialLevelRank: number | null;
  measuredValue: string | number | null;
  measuredText: string | null;
  createdAt: string | Date;
}

export function hasRfrMeasurement(r: {
  measuredValue: string | number | null;
  measuredText: string | null;
}): boolean {
  if (r.measuredValue !== null && r.measuredValue !== undefined && String(r.measuredValue).trim() !== '') {
    return true;
  }
  if (r.measuredText !== null && r.measuredText !== undefined && String(r.measuredText).trim() !== '') {
    return true;
  }
  return false;
}

/**
 * Comparator matching expert priority order (returns < 0 if `a` beats `b`):
 * (a) Assessed (initial_level_rank IS NOT NULL) > Unassessed
 * (b) Highest risk level (worst-case: 5 > 4 > 3 > 2 > 1)
 * (c) Has measurement value > No measurement value
 * (d) Newer (created_at DESC, assessmentVersion DESC, assessmentId DESC, rfrId DESC)
 */
export function compareRfrRepresentativePriority(
  a: RfrPriorityCandidate,
  b: RfrPriorityCandidate
): number {
  const aAssessed = a.initialLevelRank !== null && a.initialLevelRank !== undefined;
  const bAssessed = b.initialLevelRank !== null && b.initialLevelRank !== undefined;
  if (aAssessed !== bAssessed) return aAssessed ? -1 : 1;

  if (aAssessed && bAssessed) {
    const rankDiff = Number(b.initialLevelRank) - Number(a.initialLevelRank);
    if (rankDiff !== 0) return rankDiff;
  }

  const aMeas = hasRfrMeasurement(a);
  const bMeas = hasRfrMeasurement(b);
  if (aMeas !== bMeas) return aMeas ? -1 : 1;

  const ta = new Date(a.createdAt).getTime();
  const tb = new Date(b.createdAt).getTime();
  if (Number.isFinite(ta) && Number.isFinite(tb) && tb !== ta) return tb - ta;

  if (b.assessmentVersion !== a.assessmentVersion) return b.assessmentVersion - a.assessmentVersion;
  if (b.assessmentId !== a.assessmentId) return b.assessmentId - a.assessmentId;
  return b.rfrId - a.rfrId;
}

export interface OrphanEmfDeleteReport {
  batchId: string;
  deletedCount: number;
  deletedIds: number[];
  totalRfrBefore: number;
  totalRfrAfter: number;
  protectedRows: Array<{
    rfrId: number;
    jobId: string;
    jobTitle: string;
    complexName: string;
    unitName: string;
    factorName: string;
    unitOfMeasure: string | null;
    measuredValue: string | number | null;
    oel: string | number | null;
    initialLevelRank: number | null;
    levelBasis: string | null;
    whyUnranked: string;
  }>;
  auditRowsWritten: number;
}

export interface SoftSupersedeSampleGroup {
  jobId: string;
  jobTitle: string;
  unitName: string;
  complexName: string;
  category: string;
  factorName: string;
  distinctRanks: Array<number | null>;
  representative: {
    rfrId: number;
    rank: number | null;
    score: number | null;
    measured: string;
    sourceUnitName: string;
    assessmentVersion: number;
  };
  superseded: Array<{
    rfrId: number;
    rank: number | null;
    score: number | null;
    measured: string;
    sourceUnitName: string;
    assessmentVersion: number;
  }>;
}

export interface SoftSupersedeReport {
  batchId: string;
  totalRowsAll: number;
  representativeCount: number;
  supersededCount: number;
  duplicateGroupCount: number;
  sourceUnitBackfilledCount: number;
  distributionBefore: Record<string, number>;
  distributionAfter: Record<string, number>;
  vwFactRiskCountAfter: number;
  diffRankGroupCount: number;
  sampleDiffRankGroups: SoftSupersedeSampleGroup[];
  auditRowsWritten: number;
}

export async function runHardDeleteOrphanEmf19(): Promise<OrphanEmfDeleteReport> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const batchId = RFR_DELETE_ORPHAN_EMF_BATCH_ID;
  let report!: OrphanEmfDeleteReport;

  await withDbTransaction(async (run) => {
    const existing = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_log WHERE batch_id = $1;`,
      [batchId]
    );
    if (Number(existing[0]?.cnt ?? 0) > 0) {
      throw new Error(`بسته‌ی حذف ۱۹ ردیف یتیم EMF (${batchId}) قبلاً اجرا شده است.`);
    }

    const [beforeRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const totalRfrBefore = Number(beforeRow?.cnt ?? 0);

    const reclassAudit = await run<SqlRow & {
      entity_id: string;
      before_json: Record<string, unknown> | null;
      current_job_id: string | null;
    }>(`
      SELECT a.entity_id, a.before_json, e.job_id AS current_job_id
      FROM audit_log a
      LEFT JOIN exposure_activity_exposures e ON e.id = a.entity_id
      WHERE a.batch_id = 'oel-phase4-reclass-emf-to-wbgt'
      ORDER BY a.id ASC;
    `);

    const allEmfCandidates = await run<SqlRow & {
      id: number;
      assessment_id: number;
      job_id: string;
      merged_from_job_id: string | null;
      factor_name: string;
      initial_level_rank: number | null;
    }>(`
      SELECT rfr.id, rfr.assessment_id, ra.job_id, ra.merged_from_job_id, rfr.factor_name, rfr.initial_level_rank
      FROM risk_factor_results rfr
      INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      WHERE rfr.factor_name LIKE '%میدانهای الکتریکی%'
        AND rfr.initial_level_rank IS NULL
      ORDER BY rfr.id ASC;
    `);

    const matchedIds: number[] = [];
    const matchedReasons = new Map<number, string>();
    const usedSet = new Set<number>();

    for (const a of reclassAudit) {
      const srcJobId = String(a.before_json?.job_id ?? '');
      const curJobId = a.current_job_id ? String(a.current_job_id) : srcJobId;
      const found = allEmfCandidates.find(
        (c) =>
          !usedSet.has(Number(c.id)) &&
          (c.job_id === curJobId || c.merged_from_job_id === srcJobId || c.job_id === srcJobId)
      );
      if (found) {
        const fid = Number(found.id);
        usedSet.add(fid);
        matchedIds.push(fid);
        matchedReasons.set(
          fid,
          `حذف قطعی ردیف یتیم EMF (rank=null): مواجهه‌ی مرتبط ${a.entity_id} در بسته‌ی oel-phase4-reclass-emf-to-wbgt به استرس حرارتی (WBGT) منتقل شده بود.`
        );
      }
    }

    if (matchedIds.length !== 19) {
      throw new Error(
        `انتظار دقیقاً ۱۹ ردیف یتیم EMF بود اما ${matchedIds.length} ردیف یافت شد.`
      );
    }

    for (const protId of PROTECTED_UNRANKED_ELECTRIC_KV_IDS) {
      if (usedSet.has(protId)) {
        throw new Error(`ردیف محافظت‌شده ${protId} نباید حذف شود!`);
      }
    }

    // Store complete before_json snapshots and delete each row
    let auditRowsWritten = 0;
    for (const fid of matchedIds.sort((a, b) => a - b)) {
      const [snapshot] = await run<SqlRow & { row_json: Record<string, unknown> }>(
        `SELECT to_jsonb(rfr.*) AS row_json FROM risk_factor_results rfr WHERE rfr.id = $1;`,
        [fid]
      );
      if (!snapshot) continue;

      await run(
        `
        INSERT INTO audit_log (
          entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id
        ) VALUES ('risk_factor_results', $1, 'hard_delete_orphan_emf', NULL, 'expert', $2::jsonb, NULL, $3, 'risk_dedup_expert_decision', $4);
        `,
        [String(fid), JSON.stringify(snapshot.row_json), matchedReasons.get(fid) || '', batchId]
      );
      auditRowsWritten += 1;

      await run(`DELETE FROM risk_factor_results WHERE id = $1;`, [fid]);
    }

    const [afterRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const totalRfrAfter = Number(afterRow?.cnt ?? 0);

    if (totalRfrBefore - totalRfrAfter !== 19) {
      throw new Error(
        `تغییر غیرمنتظره‌ی تعداد ردیف‌ها: ${totalRfrBefore} -> ${totalRfrAfter}`
      );
    }

    const protectedDbRows = await run<SqlRow & {
      rfr_id: number;
      job_id: string;
      job_title: string;
      complex_name: string;
      unit_name: string;
      factor_name: string;
      unit_of_measure: string | null;
      measured_value: string | number | null;
      oel: string | number | null;
      initial_level_rank: number | null;
      level_basis: string | null;
    }>(
      `
      SELECT
        rfr.id AS rfr_id,
        ra.job_id,
        j.title AS job_title,
        c.name AS complex_name,
        u.name AS unit_name,
        rfr.factor_name,
        rfr.unit_of_measure,
        rfr.measured_value,
        rfr.oel,
        rfr.initial_level_rank,
        rfr.level_basis
      FROM risk_factor_results rfr
      INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      INNER JOIN exposure_jobs j ON j.id = ra.job_id
      LEFT JOIN exposure_units u ON u.id = j.unit_id
      LEFT JOIN exposure_complexes c ON c.id = j.complex_id
      WHERE rfr.id = ANY($1::int[])
      ORDER BY rfr.id ASC;
      `,
      [Array.from(PROTECTED_UNRANKED_ELECTRIC_KV_IDS)] as unknown as SqlParam[]
    );

    report = {
      batchId,
      deletedCount: matchedIds.length,
      deletedIds: matchedIds.sort((a, b) => a - b),
      totalRfrBefore,
      totalRfrAfter,
      protectedRows: protectedDbRows.map((p) => ({
        rfrId: Number(p.rfr_id),
        jobId: p.job_id,
        jobTitle: p.job_title,
        complexName: p.complex_name || '',
        unitName: p.unit_name || '',
        factorName: p.factor_name,
        unitOfMeasure: p.unit_of_measure,
        measuredValue: p.measured_value,
        oel: p.oel,
        initialLevelRank: p.initial_level_rank === null ? null : Number(p.initial_level_rank),
        levelBasis: p.level_basis,
        whyUnranked:
          p.level_basis || 'فاقد مقدار اندازه‌گیری معتبر و OEL در منبع شناسنامه',
      })),
      auditRowsWritten,
    };
  });

  return report;
}

type RfrGroupDbRow = SqlRow & {
  rfr_id: number;
  assessment_id: number;
  assessment_version: number;
  job_id: string;
  job_title: string;
  unit_name: string | null;
  complex_name: string | null;
  merged_from_job_id: string | null;
  category: string;
  factor_name: string;
  measured_value: string | number | null;
  measured_text: string | null;
  initial_score: string | number | null;
  initial_level_rank: number | null;
  source_unit_name: string | null;
  derived_source_unit_name: string | null;
  is_superseded: boolean;
  superseded_by: number | null;
  created_at: string | Date;
};

function computeDistribution(rows: Array<{ initial_level_rank: number | null }>): Record<string, number> {
  const dist: Record<string, number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0, unassessed: 0 };
  for (const r of rows) {
    if (r.initial_level_rank === null || r.initial_level_rank === undefined) {
      dist.unassessed += 1;
    } else {
      const k = String(r.initial_level_rank);
      dist[k] = (dist[k] ?? 0) + 1;
    }
  }
  return dist;
}

export async function runSoftSupersedeDuplicateRisks(options?: {
  historyContext?: JobChangeActorContext;
}): Promise<SoftSupersedeReport> {
  const historyCtx = options?.historyContext;
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const batchId = RFR_SOFT_SUPERSEDE_BATCH_ID;
  let report!: SoftSupersedeReport;

  await withDbTransaction(async (run) => {
    const existing = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_log WHERE batch_id = $1;`,
      [batchId]
    );
    if (Number(existing[0]?.cnt ?? 0) > 0) {
      throw new Error(`بسته‌ی نرم کنارگذاشتن تکراری‌ها (${batchId}) قبلاً اجرا شده است.`);
    }

    const [beforeCntRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const totalBefore = Number(beforeCntRow?.cnt ?? 0);

    // 1. Backfill source_unit_name on every risk_factor_results row that lacks it
    const backfilled = await run<SqlRow & { id: number; source_unit_name: string | null }>(`
      UPDATE risk_factor_results rfr
      SET source_unit_name = COALESCE(su.name, u.name)
      FROM risk_assessments ra
      INNER JOIN exposure_jobs j ON j.id = ra.job_id
      INNER JOIN exposure_units u ON u.id = j.unit_id
      LEFT JOIN exposure_jobs sj ON sj.id = ra.merged_from_job_id
      LEFT JOIN exposure_units su ON su.id = sj.unit_id
      WHERE rfr.assessment_id = ra.id
        AND (rfr.source_unit_name IS NULL OR BTRIM(rfr.source_unit_name) = '')
      RETURNING rfr.id, rfr.source_unit_name;
    `);
    const sourceUnitBackfilledCount = backfilled.length;

    let auditRowsWritten = 0;
    if (sourceUnitBackfilledCount > 0) {
      await run(
        `
        INSERT INTO audit_log (
          entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id
        ) VALUES ('risk_factor_results', 'ALL_BACKFILLED', 'backfill_source_unit_name', 'source_unit_name', 'expert', $1::jsonb, $2::jsonb, $3, 'risk_dedup_expert_decision', $4);
        `,
        [
          JSON.stringify({ ids: backfilled.map((b) => Number(b.id)) }),
          JSON.stringify({ count: sourceUnitBackfilledCount }),
          `تکمیل source_unit_name روی ${sourceUnitBackfilledCount} ردیف از risk_factor_results پیش از نرم‌کنارگذاشتن تکراری‌ها.`,
          batchId,
        ]
      );
      auditRowsWritten += 1;
    }

    // 2. Load all rows with assessment + unit metadata
    const allRows = await run<RfrGroupDbRow>(`
      SELECT
        rfr.id AS rfr_id,
        rfr.assessment_id,
        ra.version AS assessment_version,
        ra.job_id,
        j.title AS job_title,
        u.name AS unit_name,
        c.name AS complex_name,
        ra.merged_from_job_id,
        rfr.category::text AS category,
        rfr.factor_name,
        rfr.measured_value,
        rfr.measured_text,
        rfr.initial_score,
        rfr.initial_level_rank,
        rfr.source_unit_name,
        COALESCE(NULLIF(BTRIM(rfr.source_unit_name), ''), su.name, u.name) AS derived_source_unit_name,
        COALESCE(rfr.is_superseded, FALSE) AS is_superseded,
        rfr.superseded_by,
        rfr.created_at
      FROM risk_factor_results rfr
      INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
      INNER JOIN exposure_jobs j ON j.id = ra.job_id
      LEFT JOIN exposure_units u ON u.id = j.unit_id
      LEFT JOIN exposure_complexes c ON c.id = j.complex_id
      LEFT JOIN exposure_jobs sj ON sj.id = ra.merged_from_job_id
      LEFT JOIN exposure_units su ON su.id = sj.unit_id
      ORDER BY ra.job_id ASC, rfr.category ASC, rfr.factor_name ASC, rfr.id ASC;
    `);

    const distributionBefore = computeDistribution(allRows);

    // 3. Group by (job_id, category, factor_name)
    const groups = new Map<string, RfrGroupDbRow[]>();
    for (const row of allRows) {
      const k = `${row.job_id}||${row.category}||${row.factor_name}`;
      const list = groups.get(k) || [];
      list.push(row);
      groups.set(k, list);
    }

    let duplicateGroupCount = 0;
    let supersededCount = 0;
    const supersededIdSet = new Set<number>();
    const diffRankGroups: Array<{ spread: number; group: SoftSupersedeSampleGroup }> = [];
    const historyEntriesByJob = new Map<string, JobChangeEntryInput[]>();

    for (const items of groups.values()) {
      if (items.length <= 1) continue;
      duplicateGroupCount += 1;

      const sorted = [...items].sort((a, b) =>
        compareRfrRepresentativePriority(
          {
            rfrId: Number(a.rfr_id),
            assessmentId: Number(a.assessment_id),
            assessmentVersion: Number(a.assessment_version),
            initialLevelRank: a.initial_level_rank === null ? null : Number(a.initial_level_rank),
            measuredValue: a.measured_value,
            measuredText: a.measured_text,
            createdAt: a.created_at,
          },
          {
            rfrId: Number(b.rfr_id),
            assessmentId: Number(b.assessment_id),
            assessmentVersion: Number(b.assessment_version),
            initialLevelRank: b.initial_level_rank === null ? null : Number(b.initial_level_rank),
            measuredValue: b.measured_value,
            measuredText: b.measured_text,
            createdAt: b.created_at,
          }
        )
      );

      const rep = sorted[0];
      const others = sorted.slice(1);

      for (const other of others) {
        const oid = Number(other.rfr_id);
        await run(
          `
          UPDATE risk_factor_results
          SET is_superseded = TRUE,
              superseded_by = $2
          WHERE id = $1;
          `,
          [oid, Number(rep.rfr_id)]
        );
        await run(
          `
          INSERT INTO audit_log (
            entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id
          ) VALUES ('risk_factor_results', $1, 'soft_supersede_duplicate_rfr', 'is_superseded', 'expert', $2::jsonb, $3::jsonb, $4, 'risk_dedup_expert_decision', $5);
          `,
          [
            String(oid),
            JSON.stringify({
              is_superseded: other.is_superseded,
              superseded_by: other.superseded_by,
            }),
            JSON.stringify({
              is_superseded: true,
              superseded_by: Number(rep.rfr_id),
            }),
            `نرم‌کنارگذاشتن تکراری برای (${other.job_id} / ${other.category} / ${other.factor_name})؛ نماینده #${rep.rfr_id} (سطح ${rep.initial_level_rank ?? 'ارزیابی‌نشده'}) بر اساس اولویت: ارزیابی‌شده > بدترین سطح > اندازه‌گیری > جدیدتر.`,
            batchId,
          ]
        );
        auditRowsWritten += 1;
        supersededCount += 1;
        supersededIdSet.add(oid);

        const jobHist = historyEntriesByJob.get(other.job_id) || [];
        jobHist.push({
          eventType: 'risk_superseded',
          entityType: 'risk_result',
          entityId: String(oid),
          fieldName: 'is_superseded',
          oldValue: 'فعال',
          newValue: `جایگزین‌شده با #${rep.rfr_id}`,
          summaryFa: `جایگزینی ردیف تکراری عامل «${other.factor_name}» (${formatRiskRankFa(other.initial_level_rank)}) با نماینده #${rep.rfr_id} (${formatRiskRankFa(rep.initial_level_rank)})`,
          reason: `حذف تکرار نتایج ریسک (${batchId})`,
        });
        historyEntriesByJob.set(other.job_id, jobHist);
      }

      const distinctRankVals = Array.from(
        new Set(items.map((x) => (x.initial_level_rank === null ? null : Number(x.initial_level_rank))))
      );
      if (distinctRankVals.length > 1) {
        const numericRanks = distinctRankVals.filter((v): v is number => v !== null);
        const maxR = numericRanks.length > 0 ? Math.max(...numericRanks) : 0;
        const minR = numericRanks.length > 0 ? Math.min(...numericRanks) : 0;
        const hasNull = distinctRankVals.includes(null);
        const spread = (hasNull ? 10 : 0) + (maxR - minR);

        const fmtMeas = (r: RfrGroupDbRow) =>
          r.measured_text && r.measured_text.trim()
            ? r.measured_text.trim()
            : (r.measured_value !== null && r.measured_value !== undefined ? String(r.measured_value) : '—');

        diffRankGroups.push({
          spread,
          group: {
            jobId: rep.job_id,
            jobTitle: rep.job_title,
            unitName: rep.unit_name || '',
            complexName: rep.complex_name || '',
            category: rep.category,
            factorName: rep.factor_name,
            distinctRanks: distinctRankVals,
            representative: {
              rfrId: Number(rep.rfr_id),
              rank: rep.initial_level_rank === null ? null : Number(rep.initial_level_rank),
              score: rep.initial_score === null ? null : Number(rep.initial_score),
              measured: fmtMeas(rep),
              sourceUnitName: rep.derived_source_unit_name || rep.unit_name || '',
              assessmentVersion: Number(rep.assessment_version),
            },
            superseded: others.map((o) => ({
              rfrId: Number(o.rfr_id),
              rank: o.initial_level_rank === null ? null : Number(o.initial_level_rank),
              score: o.initial_score === null ? null : Number(o.initial_score),
              measured: fmtMeas(o),
              sourceUnitName: o.derived_source_unit_name || o.unit_name || '',
              assessmentVersion: Number(o.assessment_version),
            })),
          },
        });
      }
    }

    const [afterCntRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const totalAfter = Number(afterCntRow?.cnt ?? 0);
    if (totalAfter !== totalBefore) {
      throw new Error(
        `در نرم‌کنارگذاشتن نباید هیچ ردیفی حذف شود! ${totalBefore} -> ${totalAfter}`
      );
    }

    for (const [jobId, entries] of historyEntriesByJob.entries()) {
      await recordJobChange(run, {
        jobId,
        actorUserId: historyCtx?.actorUserId ?? null,
        actorUsername: historyCtx?.actorUsername ?? null,
        actorRole: historyCtx?.actorRole || 'expert',
        source: historyCtx?.source || 'risk_dedup',
        batchId,
        reason: 'نرم‌کنارگذاشتن ردیف‌های تکراری ریسک',
        entries,
      });
    }

    const activeReps = allRows.filter((r) => !supersededIdSet.has(Number(r.rfr_id)));
    const distributionAfter = computeDistribution(activeReps);

    const [vwRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM vw_fact_risk;`
    );

    // Prioritize groups where BOTH rows are assessed with different numeric levels first, then assessed vs unassessed
    diffRankGroups.sort((a, b) => {
      const aBothNum = a.group.distinctRanks.every((v) => v !== null) ? 1 : 0;
      const bBothNum = b.group.distinctRanks.every((v) => v !== null) ? 1 : 0;
      if (bBothNum !== aBothNum) return bBothNum - aBothNum;
      return b.spread - a.spread;
    });

    report = {
      batchId,
      totalRowsAll: totalAfter,
      representativeCount: activeReps.length,
      supersededCount,
      duplicateGroupCount,
      sourceUnitBackfilledCount,
      distributionBefore,
      distributionAfter,
      vwFactRiskCountAfter: Number(vwRow?.cnt ?? 0),
      diffRankGroupCount: diffRankGroups.length,
      sampleDiffRankGroups: diffRankGroups.slice(0, 20).map((d) => d.group),
      auditRowsWritten,
    };
  });

  return report;
}

export async function rollbackRiskDedupBatch(
  batchId: string,
  options?: { historyContext?: JobChangeActorContext }
): Promise<{ batchId: string; revertedRows: number }> {
  const historyCtx = options?.historyContext;
  if (
    batchId !== RFR_DELETE_ORPHAN_EMF_BATCH_ID &&
    batchId !== RFR_SOFT_SUPERSEDE_BATCH_ID
  ) {
    throw new Error(`شناسه‌ی دسته نامعتبر است: ${batchId}`);
  }

  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  let revertedRows = 0;

  await withDbTransaction(async (run) => {
    const entries = await run<SqlRow & {
      id: number;
      entity: string;
      entity_id: string;
      action: string;
      before_json: Record<string, unknown> | null;
    }>(
      `SELECT id, entity, entity_id, action, before_json FROM audit_log WHERE batch_id = $1 ORDER BY id DESC;`,
      [batchId]
    );

    const rollbackHistoryByJob = new Map<string, JobChangeEntryInput[]>();

    for (const e of entries) {
      if (e.action === 'soft_supersede_duplicate_rfr') {
        const prevSuperseded = Boolean(e.before_json?.is_superseded ?? false);
        const prevSupersededBy =
          e.before_json?.superseded_by === null || e.before_json?.superseded_by === undefined
            ? null
            : Number(e.before_json?.superseded_by);
        await run(
          `UPDATE risk_factor_results SET is_superseded = $2, superseded_by = $3 WHERE id = $1;`,
          [Number(e.entity_id), prevSuperseded, prevSupersededBy]
        );
        const [rfrMeta] = await run<SqlRow & { job_id: string; factor_name: string }>(
          `
          SELECT ra.job_id, rfr.factor_name
          FROM risk_factor_results rfr
          JOIN risk_assessments ra ON ra.id = rfr.assessment_id
          WHERE rfr.id = $1;
          `,
          [Number(e.entity_id)]
        );
        if (rfrMeta?.job_id) {
          const list = rollbackHistoryByJob.get(rfrMeta.job_id) || [];
          list.push({
            eventType: 'risk_superseded',
            entityType: 'risk_result',
            entityId: String(e.entity_id),
            fieldName: 'is_superseded',
            oldValue: 'جایگزین‌شده',
            newValue: prevSuperseded ? 'جایگزین‌شده' : 'فعال',
            summaryFa: `بازگردانی وضعیت ردیف ریسک «${rfrMeta.factor_name}» (#${e.entity_id})`,
          });
          rollbackHistoryByJob.set(rfrMeta.job_id, list);
        }
      } else if (e.action === 'backfill_source_unit_name') {
        const ids = Array.isArray(e.before_json?.ids) ? (e.before_json.ids as number[]) : [];
        if (ids.length > 0) {
          await run(
            `UPDATE risk_factor_results SET source_unit_name = NULL WHERE id = ANY($1::int[]);`,
            [ids] as unknown as SqlParam[]
          );
        }
      } else if (e.action === 'hard_delete_orphan_emf' && e.before_json) {
        const b = e.before_json as Record<string, SqlParam | undefined>;
        const p = (k: string): SqlParam => (b[k] === undefined ? null : (b[k] as SqlParam));
        await run(
          `
          INSERT INTO risk_factor_results (
            id, assessment_id, category, factor_key, factor_name,
            measured_value, measured_text, oel, al, unit_of_measure,
            initial_er, initial_hr, initial_score, initial_level_rank,
            level_source, level_basis, initial_er_default, initial_hr_default, initial_score_default,
            residual_er, residual_hr, residual_score, residual_level_rank,
            hazard_code, hazard_group, consequence, recommended_controls,
            source_unit_name, is_superseded, superseded_by,
            is_demo, created_at
          ) VALUES (
            $1, $2, $3::hazard_category, $4, $5,
            $6, $7, $8, $9, $10,
            $11, $12, $13, $14,
            $15, $16, $17, $18, $19,
            $20, $21, $22, $23,
            $24, $25, $26, $27,
            $28, $29, $30,
            $31, COALESCE($32::timestamptz, CURRENT_TIMESTAMP)
          )
          ON CONFLICT (id) DO NOTHING;
          `,
          [
            Number(b.id),
            Number(b.assessment_id),
            String(b.category),
            String(b.factor_key),
            String(b.factor_name),
            p('measured_value'),
            p('measured_text'),
            p('oel'),
            p('al'),
            p('unit_of_measure'),
            p('initial_er'),
            p('initial_hr'),
            p('initial_score'),
            p('initial_level_rank'),
            String(b.level_source ?? 'catalog_default'),
            p('level_basis'),
            p('initial_er_default'),
            p('initial_hr_default'),
            p('initial_score_default'),
            p('residual_er'),
            p('residual_hr'),
            p('residual_score'),
            p('residual_level_rank'),
            p('hazard_code'),
            p('hazard_group'),
            p('consequence'),
            p('recommended_controls'),
            p('source_unit_name'),
            Boolean(b.is_superseded ?? false),
            p('superseded_by'),
            Boolean(b.is_demo ?? false),
            p('created_at'),
          ]
        );
      }
      revertedRows += 1;
    }

    if (batchId === RFR_DELETE_ORPHAN_EMF_BATCH_ID) {
      await run(
        `SELECT setval(pg_get_serial_sequence('risk_factor_results', 'id'), COALESCE((SELECT MAX(id) FROM risk_factor_results), 1));`
      );
    }

    for (const [jobId, histEntries] of rollbackHistoryByJob.entries()) {
      await recordJobChange(run, {
        jobId,
        actorUserId: historyCtx?.actorUserId ?? null,
        actorUsername: historyCtx?.actorUsername ?? null,
        actorRole: historyCtx?.actorRole || 'expert',
        source: 'rollback',
        batchId: `rollback:${batchId}`,
        reason: `بازگردانی بسته ${batchId}`,
        entries: histEntries,
      });
    }

    await run(`DELETE FROM audit_log WHERE batch_id = $1;`, [batchId]);
  });

  return { batchId, revertedRows };
}
