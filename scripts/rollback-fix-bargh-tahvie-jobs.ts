import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { localDb } from '../src/db/localDb.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';
import { syncPostgresHierarchySnapshotToLocalJson } from '../src/server/orgDeduplicationService.ts';
import { FIX_BARGH_TAHVIE_BATCH_ID } from './fix-bargh-tahvie-jobs.ts';

export interface RollbackFixBarghTahvieReport {
  batchId: string;
  rollbackBatchId: string;
  osaRestored: number;
  jobsDeleted: number;
  jobsRestored: number;
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

export async function rollbackFixBarghTahvieJobs(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<RollbackFixBarghTahvieReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || FIX_BARGH_TAHVIE_BATCH_ID;
  const rollbackBatchId = `rollback-${batchId}`;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-rollback-fix-bargh-tahvie-jobs',
  };

  const auditRows = await executeSql<{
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
      AND action IN ('insert_restore', 'update', 'relink_job')
      AND entity IN ('org_summary_assessment', 'exposure_jobs')
    ORDER BY id DESC;
    `,
    [batchId]
  );

  let osaRestored = 0;
  let jobsDeleted = 0;
  let jobsRestored = 0;

  for (const row of auditRows.filter((r) => r.entity === 'org_summary_assessment')) {
    if (!row.before_json) continue;
    const b = row.before_json;
    const id = Number(row.entity_id);
    if (!Number.isFinite(id)) continue;
    await executeSql(
      `
      UPDATE org_summary_assessment
      SET
        matched_complex_id = $2,
        matched_unit_id = $3,
        matched_job_id = $4,
        match_status = $5,
        updated_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [
        id,
        (b.matched_complex_id as string | null) ?? null,
        (b.matched_unit_id as string | null) ?? null,
        (b.matched_job_id as string | null) ?? null,
        String(b.match_status ?? 'exact'),
      ]
    );
    osaRestored++;
    await recordAuditEvent({
      entity: 'org_summary_assessment',
      entityId: String(id),
      action: 'rollback_restore',
      actor,
      beforeJson: row.after_json,
      afterJson: b,
      reason: `بازگردانی پیوند org_summary_assessment برای batch_id=${batchId}`,
      origin: 'system',
      batchId: rollbackBatchId,
    });
  }

  for (const row of auditRows.filter((r) => r.entity === 'exposure_jobs')) {
    if (row.action === 'insert_restore') {
      const del = await executeSql<{ id: string }>(
        `DELETE FROM exposure_jobs WHERE id = $1 RETURNING id;`,
        [row.entity_id]
      );
      if (del.length > 0) {
        jobsDeleted++;
        await recordAuditEvent({
          entity: 'exposure_jobs',
          entityId: row.entity_id,
          action: 'rollback_delete',
          actor,
          beforeJson: row.after_json,
          afterJson: null,
          reason: `بازگردانی حذف شغل بازیابی‌شده در batch_id=${batchId}`,
          origin: 'system',
          batchId: rollbackBatchId,
        });
      }
    } else if (row.action === 'update' && row.before_json) {
      const b = row.before_json;
      await executeSql(
        `
        UPDATE exposure_jobs
        SET
          complex_id = $2,
          unit_id = $3,
          title = $4,
          worker_count = $5,
          official_workers = $6,
          contractor_workers = $7,
          is_active = $8,
          is_official = $9,
          merged_into_job_id = $10,
          source = $11,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [
          row.entity_id,
          String(b.complex_id),
          String(b.unit_id),
          String(b.title),
          Number(b.worker_count ?? 1),
          b.official_workers === null || b.official_workers === undefined
            ? null
            : Number(b.official_workers),
          b.contractor_workers === null || b.contractor_workers === undefined
            ? null
            : Number(b.contractor_workers),
          Boolean(b.is_active),
          Boolean(b.is_official),
          (b.merged_into_job_id as string | null) ?? null,
          String(b.source ?? 'فهرست رسمی'),
        ]
      );
      jobsRestored++;
      await recordAuditEvent({
        entity: 'exposure_jobs',
        entityId: row.entity_id,
        action: 'rollback_restore',
        actor,
        beforeJson: row.after_json,
        afterJson: b,
        reason: `بازگردانی شغل اصلاح‌شده در batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    }
  }

  if (localDb.isInitialized()) {
    await syncPostgresHierarchySnapshotToLocalJson();
  }

  return {
    batchId,
    rollbackBatchId,
    osaRestored,
    jobsDeleted,
    jobsRestored,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'rollback-fix-bargh-tahvie-jobs.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || FIX_BARGH_TAHVIE_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-rollback-fix-bargh-tahvie-jobs';
  rollbackFixBarghTahvieJobs({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((rollback) => {
      console.log(JSON.stringify({ rollback }, null, 2));
    })
    .catch((err) => {
      console.error('[rollback-fix-bargh-tahvie-jobs ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
