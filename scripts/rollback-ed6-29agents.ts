import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';
import { ED6_29AGENTS_BATCH_ID } from './apply-ed6-29agents.ts';

export interface RollbackEd629AgentsReport {
  batchId: string;
  rollbackBatchId: string;
  oelOfficialRestored: number;
  oelOfficialDeletedInserted: number;
  aliasesDeleted: number;
  quarantineRowsRestored: number;
  riskFactorRowsRestored: number;
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

export async function rollbackEd6TwentyNineAgents(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<RollbackEd629AgentsReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || ED6_29AGENTS_BATCH_ID;
  const rollbackBatchId = `rollback-${batchId}`;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-rollback-ed6-29agents',
  };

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
  let oelOfficialDeletedInserted = 0;
  let aliasesDeleted = 0;
  let quarantineRowsRestored = 0;
  let riskFactorRowsRestored = 0;

  for (const log of logs) {
    if (log.entity === 'risk_factor_results' && log.action === 'update') {
      const beforeRows = (log.before_json?.rows as Array<{ id: number; oel_eval_status: string | null }>) || [];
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
          review_status?: string;
          source_label?: string | null;
          reviewer_note?: string | null;
          reviewed_at?: string | null;
        }>) || [];
      for (const r of beforeRows) {
        if (r.review_status !== undefined) {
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
        } else {
          await executeSql(
            `UPDATE profile_limit_quarantine SET reviewer_note = $2 WHERE id = $1;`,
            [r.id, r.reviewer_note ?? null]
          );
        }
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
        reason: `بازگردانی نگاشت نام خام batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    } else if (log.entity === 'oel_official' && log.action === 'update') {
      const id = Number(log.entity_id);
      const b = log.before_json;
      const toStr = (v: unknown): string | null =>
        v === null || v === undefined ? null : String(v);
      if (Number.isFinite(id) && b) {
        await executeSql(
          `
          UPDATE oel_official
          SET
            cas = $2,
            cas_number = $3,
            twa = $4,
            twa_8h_value = $5,
            twa_8h_unit = $6,
            stel = $7,
            stel_value = $8,
            stel_unit = $9,
            ceiling = $10,
            ceiling_value = $11,
            ceiling_unit = $12,
            unit = $13,
            notations = $14,
            skin = $15,
            particulate_fraction = $16,
            source = $17,
            source_ref = $18,
            source_note = $19,
            notes = $20,
            source_status = $21,
            status = $22,
            edition_year = $23,
            import_batch_id = $24,
            verified_at = $25,
            updated_at = CURRENT_TIMESTAMP
          WHERE id = $1;
          `,
          [
            id,
            toStr(b.cas),
            toStr(b.cas_number),
            toStr(b.twa),
            toStr(b.twa_8h_value),
            toStr(b.twa_8h_unit),
            toStr(b.stel),
            toStr(b.stel_value),
            toStr(b.stel_unit),
            toStr(b.ceiling),
            toStr(b.ceiling_value),
            toStr(b.ceiling_unit),
            toStr(b.unit),
            toStr(b.notations),
            Boolean(b.skin),
            toStr(b.particulate_fraction),
            toStr(b.source) ?? 'وزارت بهداشت - ویرایش ششم (۱۴۰۵)',
            toStr(b.source_ref),
            toStr(b.source_note),
            toStr(b.notes),
            toStr(b.source_status),
            toStr(b.status) ?? 'draft',
            toStr(b.edition_year) ?? '1405',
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
        reason: `بازگردانی به‌روزرسانی oel_official برای batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    } else if (log.entity === 'oel_official' && log.action === 'insert') {
      const id = Number(log.entity_id);
      if (Number.isFinite(id)) {
        const deleted = await executeSql<{ id: number }>(
          `DELETE FROM oel_official WHERE id = $1 AND import_batch_id = $2 RETURNING id;`,
          [id, batchId]
        );
        oelOfficialDeletedInserted += deleted.length;
      }
      await recordAuditEvent({
        entity: 'oel_official',
        entityId: log.entity_id,
        action: 'rollback',
        actor,
        beforeJson: log.after_json,
        afterJson: null,
        reason: `حذف ردیف درج‌شده در batch_id=${batchId}`,
        origin: 'system',
        batchId: rollbackBatchId,
      });
    }
  }

  return {
    batchId,
    rollbackBatchId,
    oelOfficialRestored,
    oelOfficialDeletedInserted,
    aliasesDeleted,
    quarantineRowsRestored,
    riskFactorRowsRestored,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'rollback-ed6-29agents.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || ED6_29AGENTS_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-rollback-ed6-29agents';

  rollbackEd6TwentyNineAgents({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((result) => {
      console.log(JSON.stringify({ rollback: result }, null, 2));
    })
    .catch((err) => {
      console.error('[rollback-ed6-29agents ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
