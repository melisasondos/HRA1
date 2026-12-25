import { executeSql, withDbTransaction, type SqlParam, type SqlRow } from '../db/index.ts';
import { ensureRelationalCohraSchema } from '../db/relationalCohraSync.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../db/postgresLocal.ts';
import {
  classifyJobQueueReasonTags,
  formatJobQueueReasonLabel,
  JOB_QUEUE_REASON_LABELS,
  type JobQueueReasonLabel,
} from '../services/jobReviewQueueClassifier.ts';
import { syncPostgresHierarchySnapshotToLocalJson } from './orgDeduplicationService.ts';
import { recordJobChange } from './jobChangeHistoryService.ts';

export interface JobReviewQueueApiItem {
  id: number;
  complexId: string | null;
  complexName: string;
  unitId: string | null;
  unitName: string;
  profileJobId: string;
  profileJobTitle: string;
  profileHeadcount: number;
  candidateOfficialJobId: string | null;
  candidateOfficialJobTitle: string | null;
  candidateOfficialHeadcount: number | null;
  candidatesSummary: string;
  matchScore: number;
  matchReasonRaw: string;
  reasonTags: JobQueueReasonLabel[];
  reasonLabel: string;
  riskRowCount: number;
  status: string;
}

export interface JobReviewQueueApiResponse {
  items: JobReviewQueueApiItem[];
  totalPending: number;
  reasonCounts: Array<{ reason: JobQueueReasonLabel; count: number; approvableCount: number }>;
  complexCounts: Array<{ complexId: string; complexName: string; count: number }>;
}

type QueueDbRow = SqlRow & {
  id: number;
  complex_id: string | null;
  complex_name: string | null;
  unit_id: string | null;
  unit_name: string | null;
  profile_job_id: string;
  profile_job_title: string;
  profile_headcount: number | null;
  candidate_official_job_id: string | null;
  candidate_official_job_title: string | null;
  candidate_official_headcount: number | null;
  match_score: string | number | null;
  match_reason: string | null;
  status: string;
  risk_row_count: string | number;
};

export async function listPendingJobReviewQueue(): Promise<JobReviewQueueApiResponse> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const rows = await executeSql<QueueDbRow>(
    `
    SELECT
      q.id,
      q.complex_id,
      q.complex_name,
      q.unit_id,
      q.unit_name,
      q.profile_job_id,
      q.profile_job_title,
      q.profile_headcount,
      q.candidate_official_job_id,
      q.candidate_official_job_title,
      q.candidate_official_headcount,
      q.match_score,
      q.match_reason,
      q.status,
      (
        SELECT COUNT(*)::int
        FROM risk_factor_results rfr
        INNER JOIN risk_assessments ra ON ra.id = rfr.assessment_id
        WHERE ra.job_id = q.profile_job_id
      ) AS risk_row_count
    FROM job_matching_review_queue q
    WHERE q.status = 'pending'
    ORDER BY risk_row_count DESC, q.match_score DESC, q.id ASC;
    `
  );

  const reasonMap = new Map<JobQueueReasonLabel, { count: number; approvableCount: number }>();
  for (const label of JOB_QUEUE_REASON_LABELS) {
    reasonMap.set(label, { count: 0, approvableCount: 0 });
  }
  const complexMap = new Map<string, { complexId: string; complexName: string; count: number }>();

  const items: JobReviewQueueApiItem[] = rows.map((r) => {
    const rawReason = String(r.match_reason || '');
    const tags = classifyJobQueueReasonTags(
      rawReason,
      r.profile_job_title,
      r.candidate_official_job_title
    );
    const reasonLabel = formatJobQueueReasonLabel(
      rawReason,
      r.profile_job_title,
      r.candidate_official_job_title
    );
    const candSummary = rawReason.includes('— کاندیداها:')
      ? rawReason.split('— کاندیداها:')[1].trim()
      : `${r.candidate_official_job_title || '—'} [${r.candidate_official_headcount ?? '—'} نفر]`;

    const hasCandidate = Boolean(r.candidate_official_job_id);
    for (const tag of tags) {
      const entry = reasonMap.get(tag) || { count: 0, approvableCount: 0 };
      entry.count += 1;
      if (hasCandidate) entry.approvableCount += 1;
      reasonMap.set(tag, entry);
    }

    const cid = r.complex_id || 'unknown';
    const cname = r.complex_name || 'نامشخص';
    const cEntry = complexMap.get(cid) || { complexId: cid, complexName: cname, count: 0 };
    cEntry.count += 1;
    complexMap.set(cid, cEntry);

    return {
      id: Number(r.id),
      complexId: r.complex_id,
      complexName: cname,
      unitId: r.unit_id,
      unitName: r.unit_name || 'نامشخص',
      profileJobId: r.profile_job_id,
      profileJobTitle: r.profile_job_title,
      profileHeadcount: Number(r.profile_headcount ?? 0),
      candidateOfficialJobId: r.candidate_official_job_id,
      candidateOfficialJobTitle: r.candidate_official_job_title,
      candidateOfficialHeadcount:
        r.candidate_official_headcount === null ? null : Number(r.candidate_official_headcount),
      candidatesSummary: candSummary,
      matchScore: Number(r.match_score ?? 0),
      matchReasonRaw: rawReason,
      reasonTags: tags,
      reasonLabel,
      riskRowCount: Number(r.risk_row_count ?? 0),
      status: r.status,
    };
  });

  return {
    items,
    totalPending: items.length,
    reasonCounts: JOB_QUEUE_REASON_LABELS.map((reason) => ({
      reason,
      count: reasonMap.get(reason)?.count ?? 0,
      approvableCount: reasonMap.get(reason)?.approvableCount ?? 0,
    })).filter((r) => r.count > 0),
    complexCounts: Array.from(complexMap.values()).sort((a, b) => b.count - a.count),
  };
}

export interface BulkApproveJobQueueResult {
  batchId: string;
  approvedCount: number;
  mergedJobsCount: number;
  movedActivitiesCount: number;
  movedAssessmentsCount: number;
  skippedCount: number;
  auditRowsWritten: number;
}

export async function bulkApproveJobReviewQueueByReason(params: {
  reason: string;
  complexId?: string;
  approvedBy?: string;
  actorUserId?: number | null;
  actorUsername?: string | null;
  actorRole?: string | null;
  syncLocalDb?: boolean;
}): Promise<BulkApproveJobQueueResult> {
  const {
    reason,
    complexId,
    approvedBy = 'کارشناس بهداشت حرفه‌ای',
    actorUserId = null,
    actorUsername = null,
    actorRole = 'expert',
    syncLocalDb = true,
  } = params;
  if (!reason || !JOB_QUEUE_REASON_LABELS.includes(reason as JobQueueReasonLabel)) {
    throw new Error('دلیل انتخاب‌شده برای تأیید گروهی معتبر نیست.');
  }

  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const stamp = new Date().toISOString().replace(/[-:.TZ]/g, '').slice(0, 14);
  const batchId = `org-dedup-queue-bulk-${stamp}`;

  let approvedCount = 0;
  let mergedJobsCount = 0;
  let movedActivitiesCount = 0;
  let movedAssessmentsCount = 0;
  let skippedCount = 0;
  let auditRowsWritten = 0;

  await withDbTransaction(async (run) => {
    const queryParams: SqlParam[] = [];
    const whereClauses = [`q.status = 'pending'`];
    if (complexId && complexId !== 'all') {
      queryParams.push(complexId);
      whereClauses.push(`q.complex_id = $${queryParams.length}`);
    }

    const pendingRows = await run<QueueDbRow>(
      `
      SELECT
        q.id, q.complex_id, q.complex_name, q.unit_id, q.unit_name,
        q.profile_job_id, q.profile_job_title, q.profile_headcount,
        q.candidate_official_job_id, q.candidate_official_job_title, q.candidate_official_headcount,
        q.match_score, q.match_reason, q.status,
        0 AS risk_row_count
      FROM job_matching_review_queue q
      WHERE ${whereClauses.join(' AND ')}
      ORDER BY q.id ASC;
      `,
      queryParams
    );

    const matchingRows = pendingRows.filter((row) => {
      const tags = classifyJobQueueReasonTags(
        row.match_reason,
        row.profile_job_title,
        row.candidate_official_job_title
      );
      return tags.includes(reason as JobQueueReasonLabel);
    });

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
          entity, entity_id, action, field_name, actor_role, actor_user_id, actor_username, before_json, after_json, reason, origin, batch_id
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9::jsonb, $10, 'queue_bulk_approve', $11);
        `,
        [
          entry.entity,
          entry.entityId,
          entry.action,
          entry.fieldName ?? null,
          actorRole || 'expert',
          actorUserId,
          actorUsername,
          entry.beforeJson === undefined ? null : JSON.stringify(entry.beforeJson),
          entry.afterJson === undefined ? null : JSON.stringify(entry.afterJson),
          entry.reason,
          batchId,
        ]
      );
      auditRowsWritten += 1;
    };

    for (const row of matchingRows) {
      if (!row.candidate_official_job_id) {
        skippedCount += 1;
        continue;
      }

      const [profileJob] = await run<SqlRow & {
        id: string;
        unit_id: string;
        title: string;
        is_active: boolean;
        merged_into_job_id: string | null;
      }>(
        `SELECT id, unit_id, title, is_active, merged_into_job_id FROM exposure_jobs WHERE id = $1;`,
        [row.profile_job_id]
      );
      const [targetJob] = await run<SqlRow & {
        id: string;
        title: string;
        is_active: boolean;
        profile_headcount: number | null;
        headcount_source: string | null;
      }>(
        `SELECT id, title, is_active, profile_headcount, headcount_source FROM exposure_jobs WHERE id = $1;`,
        [row.candidate_official_job_id]
      );

      if (!profileJob || !targetJob || !targetJob.is_active) {
        skippedCount += 1;
        continue;
      }

      const mergeReason = `تأیید گروهی صف بررسی شغل برای دلیل «${reason}» (queue_id=${row.id}): ادغام «${profileJob.title}» در «${targetJob.title}»`;

      if (profileJob.is_active && profileJob.id !== targetJob.id) {
        // Move activities
        const movedActs = await run<SqlRow & { id: string }>(
          `
          UPDATE exposure_job_activities
          SET job_id = $2, updated_at = CURRENT_TIMESTAMP
          WHERE job_id = $1
          RETURNING id;
          `,
          [profileJob.id, targetJob.id]
        );
        movedActivitiesCount += movedActs.length;

        // Reconcile exposures moved from profile job into target job
        await run(
          `
          UPDATE exposure_activity_exposures
          SET job_id = $2, updated_at = CURRENT_TIMESTAMP
          WHERE job_id = $1;
          `,
          [profileJob.id, targetJob.id]
        );

        // Move risk assessments (keeping version unique)
        const srcAssessments = await run<SqlRow & { id: number }>(
          `SELECT id FROM risk_assessments WHERE job_id = $1 ORDER BY version ASC, id ASC;`,
          [profileJob.id]
        );
        const [maxVerRow] = await run<SqlRow & { max_ver: number }>(
          `SELECT COALESCE(MAX(version), 0)::int AS max_ver FROM risk_assessments WHERE job_id = $1;`,
          [targetJob.id]
        );
        let nextVer = Number(maxVerRow?.max_ver ?? 0) + 1;
        for (const sa of srcAssessments) {
          await run(
            `UPDATE risk_assessments SET job_id = $2, version = $3, merged_from_job_id = COALESCE(merged_from_job_id, $4) WHERE id = $1;`,
            [sa.id, targetJob.id, nextVer, profileJob.id]
          );
          await writeAudit({
            entity: 'risk_assessments',
            entityId: String(sa.id),
            action: 'move_assessment_on_job_merge',
            fieldName: 'job_id',
            beforeJson: { job_id: profileJob.id },
            afterJson: { job_id: targetJob.id, version: nextVer },
            reason: mergeReason,
          });
          nextVer += 1;
          movedAssessmentsCount += 1;
        }

        // Preserve original title in job_alias
        await run(
          `
          INSERT INTO job_alias (job_id, alias_title, source_unit_id, source, batch_id)
          SELECT $1, $2, $3, 'queue_bulk_approve', $4
          WHERE NOT EXISTS (
            SELECT 1 FROM job_alias WHERE job_id = $1 AND alias_title = $2
          );
          `,
          [targetJob.id, profileJob.title, profileJob.unit_id, batchId]
        );

        // Soft deactivate profile job (never delete physically)
        await run(
          `
          UPDATE exposure_jobs
          SET is_active = FALSE,
              merged_into_job_id = $2,
              updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [profileJob.id, targetJob.id]
        );

        await writeAudit({
          entity: 'exposure_jobs',
          entityId: profileJob.id,
          action: 'merge_job_deactivate',
          fieldName: 'merged_into_job_id',
          beforeJson: { is_active: true, merged_into_job_id: null },
          afterJson: { is_active: false, merged_into_job_id: targetJob.id },
          reason: mergeReason,
        });

        // Record profile headcount on target job without overwriting official worker_count
        const incomingHc = Number(row.profile_headcount ?? 0);
        const prevProfHc = targetJob.profile_headcount === null ? null : Number(targetJob.profile_headcount);
        const updatedProfHc = incomingHc > 0 ? (prevProfHc ?? 0) + incomingHc : prevProfHc;
        if (incomingHc > 0) {
          await run(
            `UPDATE exposure_jobs SET profile_headcount = $2, updated_at = CURRENT_TIMESTAMP WHERE id = $1;`,
            [targetJob.id, updatedProfHc]
          );
        }

        // Append-only job_change_history for source job
        await recordJobChange(run, {
          jobId: profileJob.id,
          source: 'review_queue',
          batchId,
          actorUserId,
          actorUsername,
          actorRole: actorRole || 'expert',
          reason: mergeReason,
          entries: [
            {
              eventType: 'job_merged',
              entityType: 'job',
              entityId: profileJob.id,
              fieldName: 'merged_into_job_id',
              oldValue: null,
              newValue: `${targetJob.id} (${targetJob.title})`,
              summaryFa: `شغل «${profileJob.title}» در شغل رسمی «${targetJob.title}» (${targetJob.id}) ادغام و غیرفعال شد.`,
              originJobId: profileJob.id,
              originJobTitle: profileJob.title,
              requireDiff: false,
            },
          ],
        });

        // Append-only job_change_history for target job (linking merged source + headcount)
        const targetEntries: Parameters<typeof recordJobChange>[1]['entries'] = [
          {
            eventType: 'job_merged',
            entityType: 'job',
            entityId: targetJob.id,
            fieldName: 'merged_from_job_id',
            oldValue: null,
            newValue: `${profileJob.id} (${profileJob.title})`,
            summaryFa: `ادغام شغل «${profileJob.title}» (واحد مبدأ: ${row.unit_name || profileJob.unit_id}) در این شغل — ${movedActs.length} فعالیت و ${srcAssessments.length} ارزیابی منتقل شد.`,
            originJobId: profileJob.id,
            originJobTitle: profileJob.title,
            requireDiff: false,
          },
        ];
        if (incomingHc > 0 && updatedProfHc !== prevProfHc) {
          targetEntries.push({
            eventType: 'job_headcount_changed',
            entityType: 'job',
            entityId: targetJob.id,
            fieldName: 'profile_headcount',
            oldValue: prevProfHc,
            newValue: updatedProfHc,
            summaryFa: `تعداد نفرات شناسنامه از «${prevProfHc ?? 'خالی'}» به «${updatedProfHc}» به‌روزرسانی شد (منبع: ادغام از «${profileJob.title}»).`,
            originJobId: profileJob.id,
            originJobTitle: profileJob.title,
          });
        }
        await recordJobChange(run, {
          jobId: targetJob.id,
          source: 'review_queue',
          batchId,
          actorUserId,
          actorUsername,
          actorRole: actorRole || 'expert',
          reason: mergeReason,
          entries: targetEntries,
        });

        mergedJobsCount += 1;
      }

      await run(
        `
        UPDATE job_matching_review_queue
        SET status = 'approved',
            resolved_job_id = $2,
            resolved_by = $3,
            resolved_at = CURRENT_TIMESTAMP,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [row.id, targetJob.id, approvedBy]
      );

      await writeAudit({
        entity: 'job_matching_review_queue',
        entityId: String(row.id),
        action: 'approve_job_queue_mapping',
        fieldName: 'status',
        beforeJson: { status: 'pending', resolved_job_id: null },
        afterJson: { status: 'approved', resolved_job_id: targetJob.id },
        reason: mergeReason,
      });

      approvedCount += 1;
    }
  });

  if (syncLocalDb && approvedCount > 0) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }

  return {
    batchId,
    approvedCount,
    mergedJobsCount,
    movedActivitiesCount,
    movedAssessmentsCount,
    skippedCount,
    auditRowsWritten,
  };
}
