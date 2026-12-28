import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { recordAuditEvent, type AuditActor } from '../src/server/auditLogService.ts';
import { OEL_SRC_FIX_BATCH_ID } from './fix-oel-source-notes.ts';

export interface OelSourceRollbackReport {
  batchId: string;
  rollbackBatchId: string;
  oelOfficialRestored: number;
  oelOfficialEd5Restored: number;
}

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

export async function rollbackOelSourceFix(options?: {
  batchId?: string;
  actor?: AuditActor;
}): Promise<OelSourceRollbackReport> {
  await initLocalPostgresDatabase();
  const batchId = options?.batchId || OEL_SRC_FIX_BATCH_ID;
  const rollbackBatchId = `rollback-${batchId}`;
  const actor: AuditActor = options?.actor || {
    roleKey: 'system',
    username: 'cli-rollback-oel-source-fix',
  };

  const rows = await executeSql<{
    id: number;
    entity: string;
    entity_id: string;
    before_json: Record<string, unknown> | null;
    after_json: Record<string, unknown> | null;
  }>(
    `
    SELECT DISTINCT ON (entity, entity_id)
      id, entity, entity_id, before_json, after_json
    FROM audit_log
    WHERE batch_id = $1
      AND action = 'update'
      AND entity IN ('oel_official', 'oel_official_ed5')
    ORDER BY entity ASC, entity_id ASC, id ASC;
    `,
    [batchId]
  );

  let oelOfficialRestored = 0;
  let oelOfficialEd5Restored = 0;

  for (const row of rows) {
    const before = row.before_json;
    if (!before) continue;
    const targetId = Number(row.entity_id);
    if (!Number.isFinite(targetId)) continue;

    if (row.entity === 'oel_official') {
      await executeSql(
        `
        UPDATE oel_official
        SET
          source_note = $2,
          notes = $3,
          source_status = $4,
          status = COALESCE($5, 'draft'),
          updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [
          targetId,
          before.source_note === undefined ? null : (before.source_note as string | null),
          before.notes === undefined ? null : (before.notes as string | null),
          before.source_status === undefined ? null : (before.source_status as string | null),
          before.status === undefined ? 'draft' : (before.status as string | null),
        ]
      );
      oelOfficialRestored++;
    } else if (row.entity === 'oel_official_ed5') {
      await executeSql(
        `
        UPDATE oel_official_ed5
        SET
          source_note = $2,
          source_status = $3,
          status = COALESCE($4, 'draft')
        WHERE id = $1;
        `,
        [
          targetId,
          before.source_note === undefined ? null : (before.source_note as string | null),
          before.source_status === undefined ? null : (before.source_status as string | null),
          before.status === undefined ? 'draft' : (before.status as string | null),
        ]
      );
      oelOfficialEd5Restored++;
    }

    await recordAuditEvent({
      entity: row.entity,
      entityId: row.entity_id,
      action: 'rollback',
      actor,
      beforeJson: row.after_json,
      afterJson: before,
      reason: `بازگردانی اصلاح منبع batch_id=${batchId}`,
      origin: 'system',
      batchId: rollbackBatchId,
    });
  }

  return {
    batchId,
    rollbackBatchId,
    oelOfficialRestored,
    oelOfficialEd5Restored,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'rollback-oel-source-fix.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const batchId = getArg('batch-id') || OEL_SRC_FIX_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-rollback-oel-source-fix';
  rollbackOelSourceFix({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  })
    .then((result) => {
      console.log(JSON.stringify({ rollback: result }, null, 2));
    })
    .catch((err) => {
      console.error('[rollback-oel-source-fix ERROR]:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(async () => {
      await closeDbConnections();
    });
}
