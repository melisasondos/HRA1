import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';
import { ADD_UNIT_BARGH_TAHVIE_BATCH_ID } from './add-unit-bargh-tahvie.ts';

export interface RollbackAddUnitReport {
  batchId: string;
  rollbackBatchId: string;
  osaDeleted: number;
  osaRestored: number;
  jobsDeleted: number;
  jobsRestored: number;
  unitsDeleted: number;
  unitsRestored: number;
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

export async function rollbackAddUnitBarghTahvie(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<RollbackAddUnitReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || ADD_UNIT_BARGH_TAHVIE_BATCH_ID;
  const rollbackBatchId = `rollback-${batchId}`;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-rollback-add-unit-bargh-tahvie',
  };

  // Reverse strictly the rows inserted or updated in THIS batch_id, child-to-parent order.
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
      AND action IN ('insert', 'update')
      AND entity IN ('org_summary_assessment', 'exposure_jobs', 'exposure_units')
    ORDER BY id DESC;
    `,
    [batchId]
  );

  let osaDeleted = 0;
  let osaRestored = 0;
  let jobsDeleted = 0;
  let jobsRestored = 0;
  let unitsDeleted = 0;
  let unitsRestored = 0;

  // 1) org_summary_assessment
  for (const row of auditRows.filter((r) => r.entity === 'org_summary_assessment')) {
    const id = Number(row.entity_id);
    if (!Number.isFinite(id)) continue;
    if (row.action === 'insert') {
      const del = await executeSql<{ id: number }>(
        `DELETE FROM org_summary_assessment WHERE id = $1 RETURNING id;`,
        [id]
      );
      if (del.length > 0) {
        osaDeleted++;
        await recordAuditEvent({
          entity: 'org_summary_assessment',
          entityId: String(id),
          action: 'rollback_delete',
          actor,
          beforeJson: row.after_json,
          afterJson: null,
          reason: `بازگردانی حذف ردیف درج‌شده در batch_id=${batchId}`,
          origin: 'system',
          batchId: rollbackBatchId,
        });
      }
    } else if (row.action === 'update' && row.before_json) {
      const b = row.before_json;
      await executeSql(
        `
        UPDATE org_summary_assessment
        SET
          employees_official = $2,
          employees_contract = $3,
          risks_total = $4,
          acceptable = $5,
          low = $6,
          medium = $7,
          source = $8,
          matched_complex_id = $9,
          matched_unit_id = $10,
          matched_job_id = $11,
          match_status = $12,
          match_reason = $13,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [
          id,
          Number(b.employees_official ?? 0),
          Number(b.employees_contract ?? 0),
          Number(b.risks_total ?? 0),
          Number(b.acceptable ?? 0),
          Number(b.low ?? 0),
          Number(b.medium ?? 0),
          String(b.source ?? 'برگه خلاصه فایل مجتمع‌ها'),
          (b.matched_complex_id as string | null) ?? null,
          (b.matched_unit_id as string | null) ?? null,
          (b.matched_job_id as string | null) ?? null,
          String(b.match_status ?? 'unmatched'),
          String(b.match_reason ?? ''),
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
        reason: `بازگردانی ردیف ویرایش‌شده در batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    }
  }

  // 2) exposure_jobs
  for (const row of auditRows.filter((r) => r.entity === 'exposure_jobs')) {
    const jobId = row.entity_id;
    if (row.action === 'insert') {
      const del = await executeSql<{ id: string }>(
        `DELETE FROM exposure_jobs WHERE id = $1 RETURNING id;`,
        [jobId]
      );
      if (del.length > 0) {
        jobsDeleted++;
        await recordAuditEvent({
          entity: 'exposure_jobs',
          entityId: jobId,
          action: 'rollback_delete',
          actor,
          beforeJson: row.after_json,
          afterJson: null,
          reason: `بازگردانی حذف شغل درج‌شده در batch_id=${batchId}`,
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
          title = $2,
          role_type = $3,
          work_type = $4,
          worker_count = $5,
          official_workers = $6,
          contractor_workers = $7,
          is_active = $8,
          is_official = $9,
          merged_into_job_id = $10,
          source = $11,
          exposure_notes = $12,
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [
          jobId,
          String(b.title ?? ''),
          String(b.role_type ?? 'سایر'),
          String(b.work_type ?? 'عملیاتی'),
          Number(b.worker_count ?? 0),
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
          String(b.exposure_notes ?? ''),
        ]
      );
      jobsRestored++;
      await recordAuditEvent({
        entity: 'exposure_jobs',
        entityId: jobId,
        action: 'rollback_restore',
        actor,
        beforeJson: row.after_json,
        afterJson: b,
        reason: `بازگردانی شغل ویرایش‌شده در batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    }
  }

  // 3) exposure_units
  for (const row of auditRows.filter((r) => r.entity === 'exposure_units')) {
    const unitId = row.entity_id;
    if (row.action === 'insert') {
      const remaining = await executeSql<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM exposure_jobs WHERE unit_id = $1;`,
        [unitId]
      );
      if (Number(remaining[0]?.cnt || 0) === 0) {
        const del = await executeSql<{ id: string }>(
          `DELETE FROM exposure_units WHERE id = $1 RETURNING id;`,
          [unitId]
        );
        if (del.length > 0) {
          unitsDeleted++;
          await recordAuditEvent({
            entity: 'exposure_units',
            entityId: unitId,
            action: 'rollback_delete',
            actor,
            beforeJson: row.after_json,
            afterJson: null,
            reason: `بازگردانی حذف واحد درج‌شده در batch_id=${batchId}`,
            origin: 'system',
            batchId: rollbackBatchId,
          });
        }
      }
    } else if (row.action === 'update' && row.before_json) {
      const b = row.before_json;
      await executeSql(
        `
        UPDATE exposure_units
        SET is_active = $2, is_official = $3, merged_into_unit_id = $4
        WHERE id = $1;
        `,
        [
          unitId,
          Boolean(b.is_active),
          Boolean(b.is_official),
          (b.merged_into_unit_id as string | null) ?? null,
        ]
      );
      unitsRestored++;
      await recordAuditEvent({
        entity: 'exposure_units',
        entityId: unitId,
        action: 'rollback_restore',
        actor,
        beforeJson: row.after_json,
        afterJson: b,
        reason: `بازگردانی واحد تغییریافته در batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    }
  }

  return {
    batchId,
    rollbackBatchId,
    osaDeleted,
    osaRestored,
    jobsDeleted,
    jobsRestored,
    unitsDeleted,
    unitsRestored,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'rollback-add-unit-bargh-tahvie.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || ADD_UNIT_BARGH_TAHVIE_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-rollback-add-unit-bargh-tahvie';
  rollbackAddUnitBarghTahvie({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((rollback) => {
      console.log(JSON.stringify({ rollback }, null, 2));
    })
    .catch((err) => {
      console.error('[rollback-add-unit-bargh-tahvie ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
