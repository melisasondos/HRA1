import 'dotenv/config';
import { closeDbConnections, withDbTransaction } from '../src/db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../src/db/postgresLocal.ts';

const REMOVE_PETROCHEM_COHRA_BATCH_ID = 'remove-petrochem-cohra-20261225-221700';

/**
 * Restores roles.allowed_tabs back to the exact pre-migration JSONB arrays recorded in audit_log.
 */
async function main(): Promise<void> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();

  const restoredRoles: string[] = [];

  await withDbTransaction(async (run) => {
    const logs = await run<{ entity_id: string; before_json: { allowed_tabs?: string[] } | string }>(
      `SELECT entity_id, before_json
       FROM audit_log
       WHERE batch_id = $1 AND entity = 'roles' AND action = 'remove_legacy_petrochem_cohra_tab'
       ORDER BY id DESC;`,
      [REMOVE_PETROCHEM_COHRA_BATCH_ID]
    );

    const seen = new Set<string>();
    for (const row of logs) {
      const roleKey = String(row.entity_id);
      if (seen.has(roleKey)) continue;
      seen.add(roleKey);
      const parsed =
        typeof row.before_json === 'string' ? JSON.parse(row.before_json) : row.before_json;
      if (Array.isArray(parsed?.allowed_tabs)) {
        await run(`UPDATE roles SET allowed_tabs = $2::jsonb WHERE key = $1;`, [
          roleKey,
          JSON.stringify(parsed.allowed_tabs),
        ]);
        restoredRoles.push(roleKey);
      }
    }

    await run(
      `DELETE FROM audit_log WHERE batch_id = $1 AND action = 'remove_legacy_petrochem_cohra_tab';`,
      [REMOVE_PETROCHEM_COHRA_BATCH_ID]
    );
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        batchId: REMOVE_PETROCHEM_COHRA_BATCH_ID,
        restoredRolesCount: restoredRoles.length,
        restoredRoles,
      },
      null,
      2
    )
  );
  await closeDbConnections();
}

main().catch(async (err) => {
  console.error('[rollback-remove-petrochem-cohra ERROR]', err);
  await closeDbConnections();
  process.exitCode = 1;
});
