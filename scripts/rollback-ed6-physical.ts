import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';
import { ED6_PHYSICAL_BATCH_ID } from './apply-ed6-physical.ts';

export interface RollbackEd6PhysicalReport {
  batchId: string;
  rollbackBatchId: string;
  oelOfficialRestored: number;
  heatStressLimitDeleted: number;
  aliasesDeleted: number;
  quarantineRowsRestored: number;
  riskFactorRowsRestored: number;
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

export async function rollbackEd6Physical(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<RollbackEd6PhysicalReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || ED6_PHYSICAL_BATCH_ID;
  const rollbackBatchId = `rollback-${batchId}`;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-rollback-ed6-physical',
  };

  const toStr = (v: unknown): string | null =>
    v === null || v === undefined ? null : String(v);

  const logs = await executeSql<{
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
    [batchId]
  );

  let oelOfficialRestored = 0;
  let heatStressLimitDeleted = 0;
  let aliasesDeleted = 0;
  let quarantineRowsRestored = 0;
  let riskFactorRowsRestored = 0;

  for (const log of logs) {
    if (log.entity === 'risk_factor_results' && log.action === 'update') {
      const beforeRows =
        (log.before_json?.rows as Array<{ id: number; oel_eval_status: string | null }>) || [];
      for (const r of beforeRows) {
        await executeSql(
          `UPDATE risk_factor_results SET oel_eval_status = $2 WHERE id = $1;`,
          [r.id, r.oel_eval_status ?? null]
        );
        riskFactorRowsRestored++;
      }
      await recordAuditEvent({
        entity: 'risk_factor_results',
        entityId: log.entity_id,
        action: 'rollback',
        actor,
        beforeJson: log.after_json,
        afterJson: { restoredCount: beforeRows.length },
        reason: `بازگردانی وضعیت ارزیابی batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    } else if (log.entity === 'profile_limit_quarantine' && log.action === 'update') {
      const beforeRows =
        (log.before_json?.rows as Array<{
          id: number;
          review_status: string;
          source_label: string | null;
          reviewer_note: string | null;
          reviewed_at: string | null;
        }>) || [];
      for (const r of beforeRows) {
        await executeSql(
          `
          UPDATE profile_limit_quarantine
          SET
            review_status = $2,
            source_label = $3,
            reviewer_note = $4,
            reviewed_at = $5
          WHERE id = $1;
          `,
          [
            r.id,
            r.review_status,
            r.source_label ?? null,
            r.reviewer_note ?? null,
            r.reviewed_at ?? null,
          ]
        );
        quarantineRowsRestored++;
      }
      await recordAuditEvent({
        entity: 'profile_limit_quarantine',
        entityId: log.entity_id,
        action: 'rollback',
        actor,
        beforeJson: log.after_json,
        afterJson: { restoredCount: beforeRows.length },
        reason: `بازگردانی صف بررسی چندحدی batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    } else if (log.entity === 'agent_alias' && log.action === 'insert') {
      const id = Number(log.entity_id);
      if (Number.isFinite(id)) {
        const deleted = await executeSql<{ id: number }>(
          `DELETE FROM agent_alias WHERE id = $1 AND batch_id = $2 RETURNING id;`,
          [id, batchId]
        );
        aliasesDeleted += deleted.length;
      }
      await recordAuditEvent({
        entity: 'agent_alias',
        entityId: log.entity_id,
        action: 'rollback',
        actor,
        beforeJson: log.after_json,
        afterJson: null,
        reason: `بازگردانی نگاشت نام هم‌معنی batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    } else if (log.entity === 'heat_stress_limit' && log.action === 'insert') {
      const id = Number(log.entity_id);
      if (Number.isFinite(id)) {
        const deleted = await executeSql<{ id: number }>(
          `DELETE FROM heat_stress_limit WHERE id = $1 AND batch_id = $2 RETURNING id;`,
          [id, batchId]
        );
        heatStressLimitDeleted += deleted.length;
      }
      await recordAuditEvent({
        entity: 'heat_stress_limit',
        entityId: log.entity_id,
        action: 'rollback',
        actor,
        beforeJson: log.after_json,
        afterJson: null,
        reason: `بازگردانی ردیف جدول ۵ تنش گرمایی batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    } else if (log.entity === 'oel_official' && log.action === 'update') {
      const id = Number(log.entity_id);
      const b = log.before_json;
      if (Number.isFinite(id) && b) {
        await executeSql(
          `
          UPDATE oel_official
          SET
            twa = $2,
            twa_8h_value = $3,
            twa_8h_unit = $4,
            unit = $5,
            action_limit_value = $6,
            action_limit_unit = $7,
            notations = $8,
            source_ref = $9,
            source_note = $10,
            notes = $11,
            source_status = $12,
            status = $13,
            import_batch_id = $14,
            verified_at = $15,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            id,
            toStr(b.twa),
            toStr(b.twa_8h_value),
            toStr(b.twa_8h_unit),
            toStr(b.unit),
            toStr(b.action_limit_value),
            toStr(b.action_limit_unit),
            toStr(b.notations),
            toStr(b.source_ref),
            toStr(b.source_note),
            toStr(b.notes),
            toStr(b.source_status),
            toStr(b.status) ?? 'draft',
            toStr(b.import_batch_id),
            toStr(b.verified_at),
          ]
        );
        oelOfficialRestored++;
      }
      await recordAuditEvent({
        entity: 'oel_official',
        entityId: log.entity_id,
        action: 'rollback',
        actor,
        beforeJson: log.after_json,
        afterJson: b,
        reason: `بازگردانی oel_official برای batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    }
  }

  return {
    batchId,
    rollbackBatchId,
    oelOfficialRestored,
    heatStressLimitDeleted,
    aliasesDeleted,
    quarantineRowsRestored,
    riskFactorRowsRestored,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'rollback-ed6-physical.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || ED6_PHYSICAL_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-rollback-ed6-physical';

  rollbackEd6Physical({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((result) => {
      console.log(JSON.stringify({ rollback: result }, null, 2));
    })
    .catch((err) => {
      console.error('[rollback-ed6-physical ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
