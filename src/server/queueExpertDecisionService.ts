import fs from 'node:fs';
import path from 'node:path';
import { executeSql, withDbTransaction, type SqlParam, type SqlRow } from '../db/index.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import { syncPostgresHierarchySnapshotToLocalJson } from './orgDeduplicationService.ts';
import {
  recordJobChange,
  type JobChangeActorContext,
  type JobChangeEntryInput,
} from './jobChangeHistoryService.ts';

export const QUEUE_APPROVE_BATCH_ID = 'org-dedup-queue-approve-a';
export const QUEUE_REJECT_BATCH_ID = 'org-dedup-queue-reject-b';

export const QUEUE_APPROVE_STATUS = 'تصمیم کارشناس: تأیید ادغام با کاندیدای اول';
export const QUEUE_REJECT_STATUS = 'تصمیم کارشناس: رد پیشنهاد (غیررسمی)';

export const QUEUE_APPROVE_IDS: ReadonlyArray<number> = [
  1, 3, 4, 5, 6, 8, 9, 10, 12, 13, 20, 23, 24, 26, 27, 29, 30, 31, 33, 35, 37,
  40, 41, 42, 43, 45, 46, 47, 49, 50, 52, 53, 55, 56, 67, 68, 74, 75, 76, 77,
  78, 79, 80, 83, 86, 87, 89, 92, 93, 96, 98, 101, 103, 105, 107, 108, 110, 112,
  113, 114, 115, 116,
];

export const QUEUE_REJECT_IDS: ReadonlyArray<number> = [
  14, 17, 19, 22, 25, 32, 34, 36, 38, 39, 44, 48, 51, 54, 57, 58, 59, 60, 61,
  62, 63, 64, 65, 66, 69, 70, 71, 72, 73, 81, 85, 88, 90, 91, 94, 95, 97, 102,
  109, 111, 117, 119, 120, 121,
];

export const QUEUE_KEEP_PENDING_IDS: ReadonlyArray<number> = [
  2, 7, 11, 15, 16, 18, 21, 28, 82, 84, 99, 100, 104, 106,
];

function csvEscape(v: unknown): string {
  const s = String(v ?? '');
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

export interface QueueApproveAReport {
  batchId: string;
  executedAt: string;
  requestedCount: number;
  approvedCount: number;
  alreadyClosed: Array<{ id: number; status: string; resolvedJobId: string | null }>;
  skippedMissing: Array<{ id: number; reason: string }>;
  movedActivitiesCount: number;
  movedExposuresCount: number;
  movedAssessmentsCount: number;
  movedRfrCount: number;
  totalRfrBefore: number;
  totalRfrAfter: number;
  manyToOneTargets: Array<{ targetJobId: string; targetTitle: string; mergedCount: number }>;
  auditRowsWritten: number;
}

export interface QueueRejectBReport {
  batchId: string;
  executedAt: string;
  requestedCount: number;
  rejectedCount: number;
  alreadyClosed: Array<{ id: number; status: string; resolvedJobId: string | null }>;
  updatedJobsToNonOfficial: number;
  totalRfrBefore: number;
  totalRfrAfter: number;
  auditRowsWritten: number;
}

export interface DuplicateRiskProposalReport {
  csvPath: string;
  duplicateGroupCount: number;
  crossAssessmentDuplicateGroupCount: number;
  totalDuplicateRowsInGroups: number;
  proposedKeepCount: number;
  proposedDropCount: number;
  orphanEmfCount: number;
  orphanEmfIds: number[];
  otherUnrankedElectricKvCount: number;
  otherUnrankedElectricKvIds: number[];
  totalRfrBefore: number;
  totalRfrAfterDedup: number;
  totalRfrAfterDedupAndOrphanEmf: number;
  level4Before: number;
  level4AfterDedup: number;
  level4Dropped: number;
  level5Before: number;
  level5AfterDedup: number;
  level5Dropped: number;
  levelCountsBefore: Record<string, number>;
  levelCountsAfterDedup: Record<string, number>;
}

export interface QueueSummarySnapshot {
  activeJobsTotal: number;
  activeJobsOfficial: number;
  activeJobsNonOfficial: number;
  pendingQueueCount: number;
  pendingQueueIds: number[];
  totalRfr: number;
}

export async function getQueueAndJobSummarySnapshot(): Promise<QueueSummarySnapshot> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const [jobRow] = await executeSql<SqlRow & {
    total: number;
    official: number;
    non_official: number;
  }>(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE is_official = TRUE)::int AS official,
      COUNT(*) FILTER (WHERE is_official = FALSE)::int AS non_official
    FROM exposure_jobs
    WHERE is_active = TRUE;
  `);

  const pendingRows = await executeSql<SqlRow & { id: number }>(`
    SELECT id FROM job_matching_review_queue WHERE status = 'pending' ORDER BY id ASC;
  `);

  const [rfrRow] = await executeSql<SqlRow & { cnt: number }>(`
    SELECT COUNT(*)::int AS cnt FROM risk_factor_results;
  `);

  return {
    activeJobsTotal: Number(jobRow?.total ?? 0),
    activeJobsOfficial: Number(jobRow?.official ?? 0),
    activeJobsNonOfficial: Number(jobRow?.non_official ?? 0),
    pendingQueueCount: pendingRows.length,
    pendingQueueIds: pendingRows.map((r) => Number(r.id)),
    totalRfr: Number(rfrRow?.cnt ?? 0),
  };
}

export async function runQueueExpertApproveA(options?: {
  syncLocalDb?: boolean;
  historyContext?: JobChangeActorContext;
}): Promise<QueueApproveAReport> {
  const syncLocalDb = options?.syncLocalDb !== false;
  const historyCtx = options?.historyContext;
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const batchId = QUEUE_APPROVE_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: QueueApproveAReport;

  await withDbTransaction(async (run) => {
    const existingBatch = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_log WHERE batch_id = $1;`,
      [batchId]
    );
    if (Number(existingBatch[0]?.cnt ?? 0) > 0) {
      throw new Error(
        `بسته‌ی تأیید گروه الف (${batchId}) قبلاً اجرا شده است. برای اجرای مجدد ابتدا rollback کنید.`
      );
    }

    const [rfrBeforeRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const totalRfrBefore = Number(rfrBeforeRow?.cnt ?? 0);

    let auditRowsWritten = 0;
    const writeAudit = async (entry: {
      entity: string;
      entityId: string;
      action: string;
      fieldName?: string | null;
      beforeJson?: unknown;
      afterJson?: unknown;
      reason: string;
    }) => {
      await run(
        `
        INSERT INTO audit_log (
          entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id
        ) VALUES ($1, $2, $3, $4, 'expert', $5::jsonb, $6::jsonb, $7, 'queue_expert_approve_a', $8);
        `,
        [
          entry.entity,
          entry.entityId,
          entry.action,
          entry.fieldName ?? null,
          entry.beforeJson === undefined ? null : JSON.stringify(entry.beforeJson),
          entry.afterJson === undefined ? null : JSON.stringify(entry.afterJson),
          entry.reason,
          batchId,
        ]
      );
      auditRowsWritten += 1;
    };

    const queueRows = await run<SqlRow & {
      id: number;
      complex_id: string | null;
      unit_id: string | null;
      unit_name: string | null;
      profile_job_id: string;
      profile_job_title: string;
      profile_headcount: number | null;
      candidate_official_job_id: string | null;
      candidate_official_job_title: string | null;
      status: string;
      resolved_job_id: string | null;
    }>(
      `
      SELECT
        id, complex_id, unit_id, unit_name,
        profile_job_id, profile_job_title, profile_headcount,
        candidate_official_job_id, candidate_official_job_title,
        status, resolved_job_id
      FROM job_matching_review_queue
      WHERE id = ANY($1::int[])
      ORDER BY id ASC;
      `,
      [Array.from(QUEUE_APPROVE_IDS)] as unknown as SqlParam[]
    );

    const queueMap = new Map(queueRows.map((r) => [Number(r.id), r]));
    const alreadyClosed: QueueApproveAReport['alreadyClosed'] = [];
    const skippedMissing: QueueApproveAReport['skippedMissing'] = [];
    const targetMergeCounts = new Map<string, { title: string; count: number }>();

    let approvedCount = 0;
    let movedActivitiesCount = 0;
    let movedExposuresCount = 0;
    let movedAssessmentsCount = 0;
    let movedRfrCount = 0;

    for (const qId of QUEUE_APPROVE_IDS) {
      const qRow = queueMap.get(qId);
      if (!qRow) {
        skippedMissing.push({ id: qId, reason: 'ردیف در جدول صف یافت نشد' });
        continue;
      }
      if (qRow.status !== 'pending') {
        alreadyClosed.push({
          id: qId,
          status: qRow.status,
          resolvedJobId: qRow.resolved_job_id,
        });
        continue;
      }
      if (!qRow.candidate_official_job_id) {
        throw new Error(`ردیف صف id=${qId} کاندیدای اول ندارد.`);
      }

      const [srcJob] = await run<SqlRow & {
        id: string;
        unit_id: string;
        unit_name: string;
        title: string;
        worker_count: number;
        is_active: boolean;
        merged_into_job_id: string | null;
      }>(
        `
        SELECT j.id, j.unit_id, u.name AS unit_name, j.title, j.worker_count, j.is_active, j.merged_into_job_id
        FROM exposure_jobs j
        LEFT JOIN exposure_units u ON u.id = j.unit_id
        WHERE j.id = $1;
        `,
        [qRow.profile_job_id]
      );
      const [tgtJob] = await run<SqlRow & {
        id: string;
        title: string;
        worker_count: number;
        profile_headcount: number | null;
        headcount_source: string | null;
        is_active: boolean;
      }>(
        `
        SELECT id, title, worker_count, profile_headcount, headcount_source, is_active
        FROM exposure_jobs
        WHERE id = $1;
        `,
        [qRow.candidate_official_job_id]
      );

      if (!srcJob) {
        skippedMissing.push({ id: qId, reason: `شغل مبدأ ${qRow.profile_job_id} یافت نشد` });
        continue;
      }
      if (!tgtJob || !tgtJob.is_active) {
        throw new Error(`شغل رسمی مقصد ${qRow.candidate_official_job_id} برای صف id=${qId} فعال نیست.`);
      }

      const reason = `تصمیم کارشناس (دسته الف، queue_id=${qId}): تأیید ادغام «${srcJob.title}» (${srcJob.id}) در شغل رسمی «${tgtJob.title}» (${tgtJob.id}).`;
      const sourceUnitLabel = srcJob.unit_name || qRow.unit_name || '';

      if (srcJob.is_active && srcJob.id !== tgtJob.id) {
        // Capture previous source_unit_name for exact rollback before moving activities
        const prevActs = await run<SqlRow & { id: string; source_unit_name: string | null }>(
          `SELECT id, source_unit_name FROM exposure_job_activities WHERE job_id = $1;`,
          [srcJob.id]
        );
        const prevActUnitMap: Record<string, string | null> = {};
        for (const a of prevActs) {
          prevActUnitMap[String(a.id)] = a.source_unit_name;
        }

        const movedActs = await run<SqlRow & { id: string }>(
          `
          UPDATE exposure_job_activities
          SET job_id = $2,
              source_unit_name = COALESCE(NULLIF(BTRIM(source_unit_name), ''), NULLIF(BTRIM($3), '')),
              updated_at = CURRENT_TIMESTAMP
          WHERE job_id = $1
          RETURNING id;
          `,
          [srcJob.id, tgtJob.id, sourceUnitLabel]
        );
        const movedActivityIds = movedActs.map((r) => String(r.id));
        movedActivitiesCount += movedActivityIds.length;

        const movedExps = await run<SqlRow & { id: string }>(
          `
          UPDATE exposure_activity_exposures
          SET job_id = $2, updated_at = CURRENT_TIMESTAMP
          WHERE job_id = $1
          RETURNING id;
          `,
          [srcJob.id, tgtJob.id]
        );
        const movedExposureIds = movedExps.map((r) => String(r.id));
        movedExposuresCount += movedExposureIds.length;

        // Move risk assessments (never lose any RFR row; sequential version numbers)
        const srcAssessments = await run<SqlRow & {
          id: number;
          version: number;
          merged_from_job_id: string | null;
        }>(
          `SELECT id, version, merged_from_job_id FROM risk_assessments WHERE job_id = $1 ORDER BY version ASC, id ASC;`,
          [srcJob.id]
        );
        const [maxVerRow] = await run<SqlRow & { max_ver: number }>(
          `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM risk_assessments WHERE job_id = $1;`,
          [tgtJob.id]
        );
        let nextVer = Number(maxVerRow?.max_ver ?? 0) + 1;

        for (let idx = 0; idx < srcAssessments.length; idx += 1) {
          const sa = srcAssessments[idx];
          const [cntRow] = await run<SqlRow & { cnt: number }>(
            `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE assessment_id = $1;`,
            [sa.id]
          );
          movedRfrCount += Number(cntRow?.cnt ?? 0);

          await run(
            `
            UPDATE risk_assessments
            SET job_id = $2,
                version = $3,
                merged_from_job_id = COALESCE(merged_from_job_id, $4)
            WHERE id = $1;
            `,
            [sa.id, tgtJob.id, nextVer, srcJob.id]
          );
          await writeAudit({
            entity: 'risk_assessments',
            entityId: String(sa.id),
            action: 'move_assessment_queue_a',
            fieldName: 'job_id',
            beforeJson: {
              job_id: srcJob.id,
              version: Number(sa.version),
              merged_from_job_id: sa.merged_from_job_id,
              prev_activity_source_units: idx === 0 ? prevActUnitMap : undefined,
            },
            afterJson: {
              job_id: tgtJob.id,
              version: nextVer,
              moved_from: srcJob.id,
              moved_activity_ids: idx === 0 ? movedActivityIds : [],
              moved_exposure_ids: idx === 0 ? movedExposureIds : [],
            },
            reason,
          });
          nextVer += 1;
          movedAssessmentsCount += 1;
        }

        if (srcAssessments.length === 0 && (movedActivityIds.length > 0 || movedExposureIds.length > 0)) {
          await writeAudit({
            entity: 'exposure_job_activities',
            entityId: srcJob.id,
            action: 'move_activities_queue_a',
            fieldName: 'job_id',
            beforeJson: {
              job_id: srcJob.id,
              prev_activity_source_units: prevActUnitMap,
            },
            afterJson: {
              job_id: tgtJob.id,
              moved_activity_ids: movedActivityIds,
              moved_exposure_ids: movedExposureIds,
            },
            reason,
          });
        }

        // Preserve original title in job_alias
        const [aliasRow] = await run<SqlRow & { id: number }>(
          `
          INSERT INTO job_alias (job_id, alias_title, source_unit_id, source, batch_id)
          SELECT $1, $2, $3, 'queue_expert_approve_a', $4
          WHERE NOT EXISTS (
            SELECT 1 FROM job_alias WHERE job_id = $1 AND alias_title = $2
          )
          RETURNING id;
          `,
          [tgtJob.id, srcJob.title, srcJob.unit_id, batchId]
        );
        if (aliasRow) {
          await writeAudit({
            entity: 'job_alias',
            entityId: String(aliasRow.id),
            action: 'insert_job_alias_queue_a',
            afterJson: { job_id: tgtJob.id, alias_title: srcJob.title },
            reason,
          });
        }

        // Record profile_headcount on target official job; keep official worker_count unless 0/null
        const incomingHc = Number(qRow.profile_headcount ?? srcJob.worker_count ?? 0);
        const prevTargetWc = Number(tgtJob.worker_count ?? 0);
        const prevTargetProfHc = tgtJob.profile_headcount === null ? null : Number(tgtJob.profile_headcount);
        const prevTargetHcSource = tgtJob.headcount_source;
        const nextProfHc = (prevTargetProfHc ?? 0) + (incomingHc > 0 ? incomingHc : 0);
        const shouldBackfillOfficialWc = prevTargetWc <= 0 && nextProfHc > 0;

        if (incomingHc > 0) {
          await run(
            `
            UPDATE exposure_jobs
            SET profile_headcount = $2,
                worker_count = CASE WHEN COALESCE(worker_count, 0) <= 0 THEN $2 ELSE worker_count END,
                headcount_source = CASE WHEN COALESCE(worker_count, 0) <= 0 THEN 'شناسنامه' ELSE headcount_source END,
                updated_at = CURRENT_TIMESTAMP
            WHERE id = $1;
            `,
            [tgtJob.id, nextProfHc]
          );
          await writeAudit({
            entity: 'exposure_jobs',
            entityId: tgtJob.id,
            action: 'update_profile_headcount_queue_a',
            fieldName: 'profile_headcount',
            beforeJson: {
              worker_count: prevTargetWc,
              profile_headcount: prevTargetProfHc,
              headcount_source: prevTargetHcSource,
            },
            afterJson: {
              worker_count: shouldBackfillOfficialWc ? nextProfHc : prevTargetWc,
              profile_headcount: nextProfHc,
              headcount_source: shouldBackfillOfficialWc ? 'شناسنامه' : prevTargetHcSource,
            },
            reason,
          });
        }

        // Soft-deactivate source profile job (never delete physically)
        await run(
          `
          UPDATE exposure_jobs
          SET is_active = FALSE,
              merged_into_job_id = $2,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [srcJob.id, tgtJob.id]
        );
        await writeAudit({
          entity: 'exposure_jobs',
          entityId: srcJob.id,
          action: 'merge_job_deactivate_queue_a',
          fieldName: 'merged_into_job_id',
          beforeJson: { is_active: true, merged_into_job_id: srcJob.merged_into_job_id },
          afterJson: { is_active: false, merged_into_job_id: tgtJob.id },
          reason,
        });

        // Record immutable job_change_history for both source and target jobs inside same transaction
        const histActorBase: JobChangeActorContext = {
          actorUserId: historyCtx?.actorUserId ?? null,
          actorUsername: historyCtx?.actorUsername ?? null,
          actorRole: historyCtx?.actorRole || 'expert',
          source: historyCtx?.source || 'review_queue',
          batchId,
          reason,
        };
        await recordJobChange(run, {
          ...histActorBase,
          jobId: srcJob.id,
          entries: [
            {
              eventType: 'job_merged',
              entityType: 'job',
              entityId: srcJob.id,
              fieldName: 'merged_into_job_id',
              oldValue: srcJob.merged_into_job_id ?? 'فعال',
              newValue: `${tgtJob.title} (${tgtJob.id})`,
              summaryFa: `ادغام شغل «${srcJob.title}» در شغل رسمی «${tgtJob.title}» و غیرفعال‌سازی نسخه مبدأ`,
              requireDiff: false,
            },
          ],
        });
        const tgtEntries: JobChangeEntryInput[] = [
          {
            eventType: 'job_merged',
            entityType: 'job',
            entityId: tgtJob.id,
            fieldName: 'merged_from_job_id',
            oldValue: null,
            newValue: `${srcJob.title} (${srcJob.id})`,
            originJobId: srcJob.id,
            originJobTitle: srcJob.title,
            summaryFa: `ادغام شغل «${srcJob.title}» در این شغل (${movedActivityIds.length} فعالیت، ${movedExposureIds.length} مواجهه)`,
            requireDiff: false,
          },
        ];
        if (incomingHc > 0) {
          tgtEntries.push({
            eventType: 'job_headcount_changed',
            entityType: 'job',
            entityId: tgtJob.id,
            fieldName: 'profile_headcount',
            oldValue: prevTargetProfHc,
            newValue: nextProfHc,
            originJobId: srcJob.id,
            originJobTitle: srcJob.title,
            summaryFa: `به‌روزرسانی تعداد نفرات شناسنامه پس از ادغام «${srcJob.title}»: ${prevTargetProfHc ?? '—'} → ${nextProfHc}`,
          });
          if (shouldBackfillOfficialWc) {
            tgtEntries.push({
              eventType: 'job_headcount_changed',
              entityType: 'job',
              entityId: tgtJob.id,
              fieldName: 'worker_count',
              oldValue: prevTargetWc,
              newValue: nextProfHc,
              originJobId: srcJob.id,
              originJobTitle: srcJob.title,
              summaryFa: `تکمیل تعداد نفرات کل از شناسنامه پس از ادغام: ${prevTargetWc} → ${nextProfHc}`,
            });
          }
        }
        await recordJobChange(run, {
          ...histActorBase,
          jobId: tgtJob.id,
          entries: tgtEntries,
        });

        const curCnt = targetMergeCounts.get(tgtJob.id) || { title: tgtJob.title, count: 0 };
        curCnt.count += 1;
        targetMergeCounts.set(tgtJob.id, curCnt);
      }

      await run(
        `
        UPDATE job_matching_review_queue
        SET status = $2,
            resolved_job_id = $3,
            resolved_by = 'expert',
            resolved_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [qId, QUEUE_APPROVE_STATUS, tgtJob.id]
      );
      await writeAudit({
        entity: 'job_matching_review_queue',
        entityId: String(qId),
        action: 'close_queue_approve_a',
        fieldName: 'status',
        beforeJson: { status: qRow.status, resolved_job_id: qRow.resolved_job_id },
        afterJson: { status: QUEUE_APPROVE_STATUS, resolved_job_id: tgtJob.id },
        reason,
      });

      approvedCount += 1;
    }

    const [rfrAfterRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const totalRfrAfter = Number(rfrAfterRow?.cnt ?? 0);

    if (totalRfrAfter !== totalRfrBefore) {
      throw new Error(
        `عدم تطابق تعداد ردیف‌های risk_factor_results در دسته الف: ${totalRfrBefore} -> ${totalRfrAfter}`
      );
    }

    const manyToOneTargets = Array.from(targetMergeCounts.entries())
      .filter(([, v]) => v.count > 1)
      .map(([targetJobId, v]) => ({
        targetJobId,
        targetTitle: v.title,
        mergedCount: v.count,
      }))
      .sort((a, b) => b.mergedCount - a.mergedCount);

    report = {
      batchId,
      executedAt,
      requestedCount: QUEUE_APPROVE_IDS.length,
      approvedCount,
      alreadyClosed,
      skippedMissing,
      movedActivitiesCount,
      movedExposuresCount,
      movedAssessmentsCount,
      movedRfrCount,
      totalRfrBefore,
      totalRfrAfter,
      manyToOneTargets,
      auditRowsWritten,
    };
  });

  if (syncLocalDb) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }

  return report;
}

export async function runQueueExpertRejectB(options?: {
  syncLocalDb?: boolean;
  historyContext?: JobChangeActorContext;
}): Promise<QueueRejectBReport> {
  const syncLocalDb = options?.syncLocalDb !== false;
  const historyCtx = options?.historyContext;
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const batchId = QUEUE_REJECT_BATCH_ID;
  const executedAt = new Date().toISOString();
  let report!: QueueRejectBReport;

  await withDbTransaction(async (run) => {
    const existingBatch = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_log WHERE batch_id = $1;`,
      [batchId]
    );
    if (Number(existingBatch[0]?.cnt ?? 0) > 0) {
      throw new Error(
        `بسته‌ی رد پیشنهاد گروه ب (${batchId}) قبلاً اجرا شده است. برای اجرای مجدد ابتدا rollback کنید.`
      );
    }

    const [rfrBeforeRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const totalRfrBefore = Number(rfrBeforeRow?.cnt ?? 0);

    let auditRowsWritten = 0;
    const writeAudit = async (entry: {
      entity: string;
      entityId: string;
      action: string;
      fieldName?: string | null;
      beforeJson?: unknown;
      afterJson?: unknown;
      reason: string;
    }) => {
      await run(
        `
        INSERT INTO audit_log (
          entity, entity_id, action, field_name, actor_role, before_json, after_json, reason, origin, batch_id
        ) VALUES ($1, $2, $3, $4, 'expert', $5::jsonb, $6::jsonb, $7, 'queue_expert_reject_b', $8);
        `,
        [
          entry.entity,
          entry.entityId,
          entry.action,
          entry.fieldName ?? null,
          entry.beforeJson === undefined ? null : JSON.stringify(entry.beforeJson),
          entry.afterJson === undefined ? null : JSON.stringify(entry.afterJson),
          entry.reason,
          batchId,
        ]
      );
      auditRowsWritten += 1;
    };

    const queueRows = await run<SqlRow & {
      id: number;
      profile_job_id: string;
      profile_job_title: string;
      status: string;
      resolved_job_id: string | null;
    }>(
      `
      SELECT id, profile_job_id, profile_job_title, status, resolved_job_id
      FROM job_matching_review_queue
      WHERE id = ANY($1::int[])
      ORDER BY id ASC;
      `,
      [Array.from(QUEUE_REJECT_IDS)] as unknown as SqlParam[]
    );
    const queueMap = new Map(queueRows.map((r) => [Number(r.id), r]));

    const alreadyClosed: QueueRejectBReport['alreadyClosed'] = [];
    let rejectedCount = 0;
    let updatedJobsToNonOfficial = 0;

    for (const qId of QUEUE_REJECT_IDS) {
      const qRow = queueMap.get(qId);
      if (!qRow) continue;

      if (qRow.status !== 'pending') {
        alreadyClosed.push({
          id: qId,
          status: qRow.status,
          resolvedJobId: qRow.resolved_job_id,
        });
        continue;
      }

      const [job] = await run<SqlRow & {
        id: string;
        title: string;
        is_active: boolean;
        is_official: boolean;
        source: string | null;
      }>(
        `SELECT id, title, is_active, is_official, source FROM exposure_jobs WHERE id = $1;`,
        [qRow.profile_job_id]
      );

      const reason = `تصمیم کارشناس (دسته ب، queue_id=${qId}): رد پیشنهاد ادغام؛ شغل «${qRow.profile_job_title}» (${qRow.profile_job_id}) به عنوان شغل غیررسمی خارج از فهرست رسمی حفظ می‌شود.`;

      if (job && (!job.is_active || job.is_official || !job.source)) {
        const nextSource = job.source && job.source.trim() ? job.source : 'شناسنامه';
        await run(
          `
          UPDATE exposure_jobs
          SET is_active = TRUE,
              is_official = FALSE,
              source = $2,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [job.id, nextSource]
        );
        await writeAudit({
          entity: 'exposure_jobs',
          entityId: job.id,
          action: 'mark_non_official_queue_b',
          fieldName: 'is_official',
          beforeJson: {
            is_active: job.is_active,
            is_official: job.is_official,
            source: job.source,
          },
          afterJson: {
            is_active: true,
            is_official: false,
            source: nextSource,
          },
          reason,
        });
        await recordJobChange(run, {
          jobId: job.id,
          actorUserId: historyCtx?.actorUserId ?? null,
          actorUsername: historyCtx?.actorUsername ?? null,
          actorRole: historyCtx?.actorRole || 'expert',
          source: historyCtx?.source || 'review_queue',
          batchId,
          reason,
          entries: [
            {
              eventType: 'job_status_changed',
              entityType: 'job',
              entityId: job.id,
              fieldName: 'is_official',
              oldValue: job.is_official,
              newValue: false,
              summaryFa: `رد پیشنهاد ادغام و ثبت وضعیت «غیررسمی» برای شغل «${job.title}»`,
            },
          ],
        });
        updatedJobsToNonOfficial += 1;
      }

      await run(
        `
        UPDATE job_matching_review_queue
        SET status = $2,
            resolved_job_id = $3,
            resolved_by = 'expert',
            resolved_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [qId, QUEUE_REJECT_STATUS, qRow.profile_job_id]
      );
      await writeAudit({
        entity: 'job_matching_review_queue',
        entityId: String(qId),
        action: 'close_queue_reject_b',
        fieldName: 'status',
        beforeJson: { status: qRow.status, resolved_job_id: qRow.resolved_job_id },
        afterJson: { status: QUEUE_REJECT_STATUS, resolved_job_id: qRow.profile_job_id },
        reason,
      });

      rejectedCount += 1;
    }

    const [rfrAfterRow] = await run<SqlRow & { cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const totalRfrAfter = Number(rfrAfterRow?.cnt ?? 0);

    if (totalRfrAfter !== totalRfrBefore) {
      throw new Error(
        `عدم تطابق تعداد ردیف‌های risk_factor_results در دسته ب: ${totalRfrBefore} -> ${totalRfrAfter}`
      );
    }

    report = {
      batchId,
      executedAt,
      requestedCount: QUEUE_REJECT_IDS.length,
      rejectedCount,
      alreadyClosed,
      updatedJobsToNonOfficial,
      totalRfrBefore,
      totalRfrAfter,
      auditRowsWritten,
    };
  });

  if (syncLocalDb) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }

  return report;
}

export async function rollbackQueueExpertBatch(
  batchId: string,
  options?: { syncLocalDb?: boolean; historyContext?: JobChangeActorContext }
): Promise<{ batchId: string; revertedRows: number }> {
  if (batchId !== QUEUE_APPROVE_BATCH_ID && batchId !== QUEUE_REJECT_BATCH_ID) {
    throw new Error(`شناسه‌ی دسته نامعتبر است: ${batchId}`);
  }
  const syncLocalDb = options?.syncLocalDb !== false;
  const historyCtx = options?.historyContext;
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
      after_json: Record<string, unknown> | null;
    }>(
      `SELECT id, entity, entity_id, action, before_json, after_json FROM audit_log WHERE batch_id = $1 ORDER BY id DESC;`,
      [batchId]
    );

    for (const e of entries) {
      if (e.entity === 'job_matching_review_queue' && (e.action === 'close_queue_approve_a' || e.action === 'close_queue_reject_b')) {
        await run(
          `UPDATE job_matching_review_queue SET status = $2, resolved_job_id = $3, resolved_by = NULL, resolved_at = NULL, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [
            Number(e.entity_id),
            String(e.before_json?.status ?? 'pending'),
            (e.before_json?.resolved_job_id as string | null) ?? null,
          ]
        );
      } else if (e.entity === 'exposure_jobs' && e.action === 'merge_job_deactivate_queue_a') {
        const prevActive = Boolean(e.before_json?.is_active ?? true);
        const prevMergedInto = (e.before_json?.merged_into_job_id as string | null) ?? null;
        await run(
          `UPDATE exposure_jobs SET is_active = $2, merged_into_job_id = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [e.entity_id, prevActive, prevMergedInto]
        );
        await recordJobChange(run, {
          jobId: e.entity_id,
          actorUserId: historyCtx?.actorUserId ?? null,
          actorUsername: historyCtx?.actorUsername ?? null,
          actorRole: historyCtx?.actorRole || 'expert',
          source: 'rollback',
          batchId: `rollback:${batchId}`,
          reason: `بازگردانی بسته ${batchId}`,
          entries: [
            {
              eventType: 'job_status_changed',
              entityType: 'job',
              entityId: e.entity_id,
              fieldName: 'merged_into_job_id',
              oldValue: e.after_json?.merged_into_job_id ?? null,
              newValue: prevMergedInto ?? 'لغو ادغام (فعال)',
              summaryFa: 'بازگردانی وضعیت ادغام شغل در پی rollback صف بازبینی',
              requireDiff: false,
            },
          ],
        });
      } else if (e.entity === 'exposure_jobs' && e.action === 'update_profile_headcount_queue_a') {
        const prevWc = Number(e.before_json?.worker_count ?? 1);
        const prevProfHc =
          e.before_json?.profile_headcount === null || e.before_json?.profile_headcount === undefined
            ? null
            : Number(e.before_json?.profile_headcount);
        const prevSource = (e.before_json?.headcount_source as string | null) ?? null;
        await run(
          `UPDATE exposure_jobs SET worker_count = $2, profile_headcount = $3, headcount_source = $4, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [e.entity_id, prevWc, prevProfHc, prevSource]
        );
        await recordJobChange(run, {
          jobId: e.entity_id,
          actorUserId: historyCtx?.actorUserId ?? null,
          actorUsername: historyCtx?.actorUsername ?? null,
          actorRole: historyCtx?.actorRole || 'expert',
          source: 'rollback',
          batchId: `rollback:${batchId}`,
          reason: `بازگردانی بسته ${batchId}`,
          entries: [
            {
              eventType: 'job_headcount_changed',
              entityType: 'job',
              entityId: e.entity_id,
              fieldName: 'profile_headcount',
              oldValue: e.after_json?.profile_headcount ?? null,
              newValue: prevProfHc,
              summaryFa: `بازگردانی تعداد نفرات شناسنامه: ${e.after_json?.profile_headcount ?? '—'} → ${prevProfHc ?? '—'}`,
            },
          ],
        });
      } else if (e.entity === 'exposure_jobs' && e.action === 'mark_non_official_queue_b') {
        const prevActive = Boolean(e.before_json?.is_active ?? true);
        const prevOfficial = Boolean(e.before_json?.is_official ?? false);
        const prevSource = (e.before_json?.source as string | null) ?? null;
        await run(
          `UPDATE exposure_jobs SET is_active = $2, is_official = $3, source = $4, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
          [e.entity_id, prevActive, prevOfficial, prevSource]
        );
        await recordJobChange(run, {
          jobId: e.entity_id,
          actorUserId: historyCtx?.actorUserId ?? null,
          actorUsername: historyCtx?.actorUsername ?? null,
          actorRole: historyCtx?.actorRole || 'expert',
          source: 'rollback',
          batchId: `rollback:${batchId}`,
          reason: `بازگردانی بسته ${batchId}`,
          entries: [
            {
              eventType: 'job_status_changed',
              entityType: 'job',
              entityId: e.entity_id,
              fieldName: 'is_official',
              oldValue: e.after_json?.is_official ?? false,
              newValue: prevOfficial,
              summaryFa: 'بازگردانی وضعیت رسمی/غیررسمی شغل در پی rollback',
            },
          ],
        });
      } else if (e.entity === 'risk_assessments' && e.action === 'move_assessment_queue_a') {
        const prevJobId = String(e.before_json?.job_id ?? '');
        const prevVer = Number(e.before_json?.version ?? 1);
        const prevMergedFrom = (e.before_json?.merged_from_job_id as string | null) ?? null;
        await run(
          `UPDATE risk_assessments SET job_id = $2, version = $3, merged_from_job_id = $4 WHERE id = $1;`,
          [Number(e.entity_id), prevJobId, prevVer, prevMergedFrom]
        );

        const movedActivityIds = Array.isArray(e.after_json?.moved_activity_ids)
          ? (e.after_json?.moved_activity_ids as string[])
          : [];
        const prevUnits = (e.before_json?.prev_activity_source_units as Record<string, string | null> | undefined) || {};
        for (const actId of movedActivityIds) {
          const prevUnit = Object.prototype.hasOwnProperty.call(prevUnits, actId) ? prevUnits[actId] : null;
          await run(
            `UPDATE exposure_job_activities SET job_id = $2, source_unit_name = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [actId, prevJobId, prevUnit]
          );
        }

        const movedExposureIds = Array.isArray(e.after_json?.moved_exposure_ids)
          ? (e.after_json?.moved_exposure_ids as string[])
          : [];
        if (movedExposureIds.length > 0) {
          await run(
            `UPDATE exposure_activity_exposures SET job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::text[]);`,
            [movedExposureIds, prevJobId] as unknown as SqlParam[]
          );
        }
      } else if (e.entity === 'exposure_job_activities' && e.action === 'move_activities_queue_a') {
        const prevJobId = String(e.before_json?.job_id ?? '');
        const movedActivityIds = Array.isArray(e.after_json?.moved_activity_ids)
          ? (e.after_json?.moved_activity_ids as string[])
          : [];
        const prevUnits = (e.before_json?.prev_activity_source_units as Record<string, string | null> | undefined) || {};
        for (const actId of movedActivityIds) {
          const prevUnit = Object.prototype.hasOwnProperty.call(prevUnits, actId) ? prevUnits[actId] : null;
          await run(
            `UPDATE exposure_job_activities SET job_id = $2, source_unit_name = $3, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [actId, prevJobId, prevUnit]
          );
        }
        const movedExposureIds = Array.isArray(e.after_json?.moved_exposure_ids)
          ? (e.after_json?.moved_exposure_ids as string[])
          : [];
        if (movedExposureIds.length > 0) {
          await run(
            `UPDATE exposure_activity_exposures SET job_id = $2, updated_at = CURRENT_TIMESTAMP WHERE id = ANY($1::text[]);`,
            [movedExposureIds, prevJobId] as unknown as SqlParam[]
          );
        }
      } else if (e.entity === 'job_alias' && e.action === 'insert_job_alias_queue_a') {
        await run(`DELETE FROM job_alias WHERE id = $1;`, [Number(e.entity_id)]);
      }
      revertedRows += 1;
    }

    await run(`DELETE FROM audit_log WHERE batch_id = $1;`, [batchId]);
  });

  if (syncLocalDb) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }

  return { batchId, revertedRows };
}

type RfrProposalDbRow = SqlRow & {
  rfr_id: number;
  assessment_id: number;
  assessment_version: number;
  merged_from_job_id: string | null;
  job_id: string;
  job_title: string;
  unit_name: string | null;
  complex_name: string | null;
  category: string;
  factor_name: string;
  measured_value: string | number | null;
  measured_text: string | null;
  oel: string | null;
  unit_of_measure: string | null;
  initial_score: string | number | null;
  initial_level_rank: number | null;
  level_source: string | null;
  created_at: string | Date;
};

function hasMeasurement(r: RfrProposalDbRow): boolean {
  if (r.measured_value !== null && r.measured_value !== undefined && String(r.measured_value).trim() !== '') {
    return true;
  }
  if (r.measured_text !== null && r.measured_text !== undefined && String(r.measured_text).trim() !== '') {
    return true;
  }
  return false;
}

function hasCalculatedLevel(r: RfrProposalDbRow): boolean {
  return r.initial_level_rank !== null && r.initial_level_rank !== undefined;
}

function priorityTier(r: RfrProposalDbRow): number {
  const m = hasMeasurement(r);
  const l = hasCalculatedLevel(r);
  if (m && l) return 3;
  if (l) return 2;
  if (m) return 1;
  return 0;
}

function priorityReasonLabel(r: RfrProposalDbRow): string {
  const tier = priorityTier(r);
  if (tier === 3) return 'دارای اندازه‌گیری و سطح محاسبه‌شده';
  if (tier === 2) return 'دارای سطح محاسبه‌شده (بدون مقدار عددی)';
  if (tier === 1) return 'دارای اندازه‌گیری (بدون سطح محاسبه‌شده)';
  return 'بدون اندازه‌گیری و بدون سطح';
}

export async function generateDuplicateRiskMergeProposalCsv(options?: {
  reportPath?: string;
}): Promise<DuplicateRiskProposalReport> {
  const reportPath =
    options?.reportPath || path.join(process.cwd(), 'data', 'reports', 'duplicate-risk-merge-proposal.csv');

  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const allRows = await executeSql<RfrProposalDbRow>(`
    SELECT
      rfr.id AS rfr_id,
      rfr.assessment_id,
      ra.version AS assessment_version,
      ra.merged_from_job_id,
      ra.job_id,
      j.title AS job_title,
      u.name AS unit_name,
      c.name AS complex_name,
      rfr.category,
      rfr.factor_name,
      rfr.measured_value,
      rfr.measured_text,
      rfr.oel,
      rfr.unit_of_measure,
      rfr.initial_score,
      rfr.initial_level_rank,
      rfr.level_source,
      rfr.created_at
    FROM risk_factor_results rfr
    INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
    INNER JOIN exposure_jobs j ON j.id = ra.job_id
    LEFT JOIN exposure_units u ON u.id = j.unit_id
    LEFT JOIN exposure_complexes c ON c.id = j.complex_id
    ORDER BY ra.job_id ASC, rfr.category ASC, rfr.factor_name ASC, rfr.id ASC;
  `);

  // Find exact 19 orphan EMF rows originating from oel-phase4-reclass-emf-to-wbgt
  const reclassAuditRows = await executeSql<SqlRow & {
    entity_id: string;
    before_json: Record<string, unknown> | null;
    current_job_id: string | null;
  }>(`
    SELECT
      a.entity_id,
      a.before_json,
      e.job_id AS current_job_id
    FROM audit_log a
    LEFT JOIN exposure_activity_exposures e ON e.id = a.entity_id
    WHERE a.batch_id = 'oel-phase4-reclass-emf-to-wbgt'
    ORDER BY a.id ASC;
  `);

  const orphanEmfIdsSet = new Set<number>();
  const orphanEmfNoteById = new Map<number, string>();
  for (const a of reclassAuditRows) {
    const srcJobId = String(a.before_json?.job_id ?? '');
    const curJobId = a.current_job_id ? String(a.current_job_id) : srcJobId;
    const match = allRows.find(
      (r) =>
        (r.job_id === curJobId || r.merged_from_job_id === srcJobId || r.job_id === srcJobId) &&
        /میدانهای الکتریکی/.test(r.factor_name) &&
        r.initial_level_rank === null &&
        !orphanEmfIdsSet.has(Number(r.rfr_id))
    );
    if (match) {
      orphanEmfIdsSet.add(Number(match.rfr_id));
      orphanEmfNoteById.set(
        Number(match.rfr_id),
        `ردیف یتیم EMF: مواجهه ${a.entity_id} در بسته‌ی oel-phase4-reclass-emf-to-wbgt به «استرس حرارتی (WBGT)» منتقل شده و این ردیف با سطح NULL باقی مانده است.`
      );
    }
  }

  const otherUnrankedElectricKvIds = allRows
    .filter(
      (r) =>
        r.factor_name === 'میدانهای الکتریکی' &&
        r.unit_of_measure === 'kV/m' &&
        r.initial_level_rank === null &&
        !orphanEmfIdsSet.has(Number(r.rfr_id))
    )
    .map((r) => Number(r.rfr_id));

  // Group by job_id + category + factor_name
  const groupMap = new Map<string, RfrProposalDbRow[]>();
  for (const r of allRows) {
    const key = `${r.job_id}||${r.category}||${r.factor_name}`;
    const list = groupMap.get(key) || [];
    list.push(r);
    groupMap.set(key, list);
  }

  const levelCountsBefore: Record<string, number> = {};
  for (const r of allRows) {
    const k = r.initial_level_rank === null || r.initial_level_rank === undefined ? 'null' : String(r.initial_level_rank);
    levelCountsBefore[k] = (levelCountsBefore[k] ?? 0) + 1;
  }

  const dupDropIds = new Set<number>();
  const csvRows: string[][] = [];

  let duplicateGroupCount = 0;
  let crossAssessmentDuplicateGroupCount = 0;
  let totalDuplicateRowsInGroups = 0;
  let proposedKeepCount = 0;
  let proposedDropCount = 0;

  for (const [key, items] of groupMap.entries()) {
    if (items.length <= 1) continue;
    duplicateGroupCount += 1;
    const distinctAssessments = new Set(items.map((x) => Number(x.assessment_id)));
    if (distinctAssessments.size > 1) crossAssessmentDuplicateGroupCount += 1;
    totalDuplicateRowsInGroups += items.length;

    const sorted = [...items].sort((a, b) => {
      const ta = priorityTier(a);
      const tb = priorityTier(b);
      if (tb !== ta) return tb - ta;
      const ca = new Date(a.created_at).getTime();
      const cb = new Date(b.created_at).getTime();
      if (cb !== ca) return cb - ca;
      if (Number(b.assessment_version) !== Number(a.assessment_version)) {
        return Number(b.assessment_version) - Number(a.assessment_version);
      }
      if (Number(b.assessment_id) !== Number(a.assessment_id)) {
        return Number(b.assessment_id) - Number(a.assessment_id);
      }
      return Number(b.rfr_id) - Number(a.rfr_id);
    });

    const keeper = sorted[0];
    const groupId = `DUP-${duplicateGroupCount}`;

    for (let i = 0; i < sorted.length; i += 1) {
      const r = sorted[i];
      const isKeep = i === 0;
      if (isKeep) {
        proposedKeepCount += 1;
      } else {
        proposedDropCount += 1;
        dupDropIds.add(Number(r.rfr_id));
      }
      const meas = r.measured_text && r.measured_text.trim()
        ? r.measured_text.trim()
        : (r.measured_value !== null && r.measured_value !== undefined ? String(r.measured_value) : '');
      const reason = isKeep
        ? `نگه‌داشتن: اولویت بالاتر (${priorityReasonLabel(r)}؛ جدیدتر/نسخه بالاتر)`
        : `کنارگذاشتن: تکراری نسبت به ردیف #${keeper.rfr_id} (${priorityReasonLabel(keeper)})`;
      const createdStr = r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at);
      csvRows.push([
        distinctAssessments.size > 1 ? 'DUPLICATE_MERGED' : 'DUPLICATE_SAME_ASSESSMENT',
        groupId,
        r.complex_name || '',
        r.unit_name || '',
        r.job_id,
        r.job_title,
        r.category,
        r.factor_name,
        String(r.rfr_id),
        String(r.assessment_id),
        String(r.assessment_version),
        r.merged_from_job_id || '',
        meas,
        r.oel || '',
        r.unit_of_measure || '',
        r.initial_score === null ? '' : String(r.initial_score),
        r.initial_level_rank === null ? '' : String(r.initial_level_rank),
        r.level_source || '',
        createdStr,
        isKeep ? 'KEEP' : 'DROP',
        reason,
        orphanEmfNoteById.get(Number(r.rfr_id)) || '',
      ]);
    }
    void key;
  }

  // Append the 19 orphan EMF rows as proposal rows (separate type: ORPHAN_EMF_PROPOSAL)
  const orphanEmfIds = Array.from(orphanEmfIdsSet).sort((a, b) => a - b);
  for (const emfId of orphanEmfIds) {
    const r = allRows.find((x) => Number(x.rfr_id) === emfId);
    if (!r) continue;
    const meas = r.measured_text && r.measured_text.trim()
      ? r.measured_text.trim()
      : (r.measured_value !== null && r.measured_value !== undefined ? String(r.measured_value) : '');
    const createdStr = r.created_at instanceof Date ? r.created_at.toISOString() : String(r.created_at);
    csvRows.push([
      'ORPHAN_EMF_PROPOSAL',
      `EMF-ORPHAN-${emfId}`,
      r.complex_name || '',
      r.unit_name || '',
      r.job_id,
      r.job_title,
      r.category,
      r.factor_name,
      String(r.rfr_id),
      String(r.assessment_id),
      String(r.assessment_version),
      r.merged_from_job_id || '',
      meas,
      r.oel || '',
      r.unit_of_measure || '',
      r.initial_score === null ? '' : String(r.initial_score),
      r.initial_level_rank === null ? '' : String(r.initial_level_rank),
      r.level_source || '',
      createdStr,
      'PROPOSE_DELETE_ORPHAN_EMF',
      'پیشنهاد حذف ردیف یتیم EMF (rank=null)',
      orphanEmfNoteById.get(emfId) || '',
    ]);
  }

  const levelCountsAfterDedup: Record<string, number> = {};
  for (const r of allRows) {
    if (dupDropIds.has(Number(r.rfr_id))) continue;
    const k = r.initial_level_rank === null || r.initial_level_rank === undefined ? 'null' : String(r.initial_level_rank);
    levelCountsAfterDedup[k] = (levelCountsAfterDedup[k] ?? 0) + 1;
  }

  const dropUnion = new Set<number>([...dupDropIds, ...orphanEmfIds]);
  const totalRfrBefore = allRows.length;
  const totalRfrAfterDedup = totalRfrBefore - dupDropIds.size;
  const totalRfrAfterDedupAndOrphanEmf = totalRfrBefore - dropUnion.size;

  const level4Before = levelCountsBefore['4'] ?? 0;
  const level4AfterDedup = levelCountsAfterDedup['4'] ?? 0;
  const level5Before = levelCountsBefore['5'] ?? 0;
  const level5AfterDedup = levelCountsAfterDedup['5'] ?? 0;

  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  const header = [
    'نوع',
    'شناسه گروه',
    'مجتمع',
    'واحد',
    'شناسه شغل',
    'نام شغل',
    'دسته',
    'عامل',
    'شناسه ردیف ریسک',
    'شناسه ارزیابی',
    'نسخه ارزیابی',
    'ارزیابی ادغام‌شده از',
    'مقدار اندازه‌گیری',
    'OEL',
    'واحد',
    'امتیاز اولیه',
    'سطح اولیه',
    'منبع سطح',
    'تاریخ ایجاد',
    'پیشنهاد',
    'دلیل پیشنهاد',
    'یادداشت EMF یتیم',
  ];
  const csvContent =
    '\uFEFF' +
    [header, ...csvRows].map((row) => row.map(csvEscape).join(',')).join('\r\n');
  fs.writeFileSync(reportPath, csvContent, 'utf8');

  return {
    csvPath: reportPath,
    duplicateGroupCount,
    crossAssessmentDuplicateGroupCount,
    totalDuplicateRowsInGroups,
    proposedKeepCount,
    proposedDropCount,
    orphanEmfCount: orphanEmfIds.length,
    orphanEmfIds,
    otherUnrankedElectricKvCount: otherUnrankedElectricKvIds.length,
    otherUnrankedElectricKvIds,
    totalRfrBefore,
    totalRfrAfterDedup,
    totalRfrAfterDedupAndOrphanEmf,
    level4Before,
    level4AfterDedup,
    level4Dropped: level4Before - level4AfterDedup,
    level5Before,
    level5AfterDedup,
    level5Dropped: level5Before - level5AfterDedup,
    levelCountsBefore,
    levelCountsAfterDedup,
  };
}
