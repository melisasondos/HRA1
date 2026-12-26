import 'dotenv/config';
import { closeDbConnections, withDbTransaction } from '../src/db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../src/db/postgresLocal.ts';

export const REMOVE_PETROCHEM_COHRA_BATCH_ID = 'remove-petrochem-cohra-20261225-221700';

/**
 * Safe, idempotent cleanup removing legacy 'petrochem-cohra' from roles.allowed_tabs JSONB arrays ONLY.
 * Leaves role_module_permissions and ALL domain tables completely untouched.
 * Logs before/after per-role snapshot into audit_log under REMOVE_PETROCHEM_COHRA_BATCH_ID for rollback.
 */
async function main(): Promise<void> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();

  const updatedRoles: Array<{ key: string; beforeCount: number; afterCount: number }> = [];

  await withDbTransaction(async (run) => {
    const roles = await run<{ key: string; allowed_tabs: string[] | null }>(
      `SELECT key, allowed_tabs FROM roles ORDER BY key ASC;`
    );

    for (const role of roles) {
      const current = Array.isArray(role.allowed_tabs) ? role.allowed_tabs.map(String) : [];
      if (!current.includes('petrochem-cohra')) continue;

      const next = current.filter((t) => t !== 'petrochem-cohra');
      await run(`UPDATE roles SET allowed_tabs = $2::jsonb WHERE key = $1;`, [
        role.key,
        JSON.stringify(next),
      ]);
      await run(
        `INSERT INTO audit_log (entity, entity_id, action, field_name, before_json, after_json, reason, origin, batch_id, actor_role)
         VALUES ('roles', $1, 'remove_legacy_petrochem_cohra_tab', 'allowed_tabs', $2::jsonb, $3::jsonb, $4, 'migration', $5, 'migration');`,
        [
          role.key,
          JSON.stringify({ allowed_tabs: current }),
          JSON.stringify({ allowed_tabs: next }),
          'حذف شناسه قدیمی petrochem-cohra از roles.allowed_tabs بدون تغییر در role_module_permissions',
          REMOVE_PETROCHEM_COHRA_BATCH_ID,
        ]
      );
      updatedRoles.push({ key: role.key, beforeCount: current.length, afterCount: next.length });
    }
  });

  console.log(
    JSON.stringify(
      {
        ok: true,
        batchId: REMOVE_PETROCHEM_COHRA_BATCH_ID,
        updatedRolesCount: updatedRoles.length,
        updatedRoles,
      },
      null,
      2
    )
  );
  await closeDbConnections();
}

main().catch(async (err) => {
  console.error('[migrate-remove-petrochem-cohra ERROR]', err);
  await closeDbConnections();
  process.exitCode = 1;
});
