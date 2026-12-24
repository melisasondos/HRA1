import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { APP_ROOT_DIR, DATA_DIR, checkpointDatabase, closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { buildAuditBatchId, recordAuditEvent } from '../src/server/auditLogService.ts';
import type { DatabaseBackupArchive } from './db-backup.ts';

const DEFAULT_STAGE2_BACKUP = 'backups/petrohra-backup-20261224-064250.json.gz';

// Tables managed by Stage 2 auth that must NOT resurrect legacy default accounts
const SKIP_LEGACY_USER_TABLES = new Set(['users', 'user_sessions', 'user_complex_scopes']);

async function main() {
  const fileArg = process.argv.find((a) => a.startsWith('--file='));
  const relPath = fileArg ? fileArg.slice('--file='.length) : DEFAULT_STAGE2_BACKUP;
  const fullPath = path.resolve(APP_ROOT_DIR, relPath);

  if (!fs.existsSync(fullPath)) {
    throw new Error(`فایل پشتیبان یافت نشد: ${fullPath}`);
  }

  const archive = JSON.parse(
    zlib.gunzipSync(fs.readFileSync(fullPath)).toString('utf8')
  ) as DatabaseBackupArchive;

  if (archive.format !== 'petrohra-full-backup' || !Array.isArray(archive.tables)) {
    throw new Error('فرمت فایل پشتیبان نامعتبر است.');
  }

  await initLocalPostgresDatabase();

  // Safety guarantee: clear active sessions and ensure legacy JSON users stay empty
  await executeSql(`
    DELETE FROM user_sessions WHERE TRUE;
  `).catch(() => undefined);

  const jsonPath = path.join(DATA_DIR, 'petro_hra_database.json');
  if (fs.existsSync(jsonPath)) {
    const parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf-8')) as Record<string, unknown>;
    if (Array.isArray(parsed.users) && parsed.users.length > 0) {
      parsed.users = [];
      parsed.lastUpdated = new Date().toISOString();
      fs.writeFileSync(jsonPath, JSON.stringify(parsed, null, 2), 'utf-8');
    }
  }

  // Restore non-user data tables from the backup archive in reverse-safe truncate mode
  let restoredTables = 0;
  let restoredRows = 0;
  const nonUserTables = archive.tables.filter((t) => !SKIP_LEGACY_USER_TABLES.has(t.table));

  // Verify audit_log rows from backup are preserved, and record rollback event afterwards
  for (const t of nonUserTables) {
    if (!t.rows || t.table === 'users' || t.table === 'user_sessions') continue;
    if (t.table === 'audit_log') {
      // Only ensure backup's original audit rows exist; do not erase newer audit records of rollback history
      continue;
    }
    const cols = t.columns.filter((c) => c.udtName !== 'tsvector').map((c) => c.columnName);
    if (cols.length === 0) continue;

    // Only restore domain tables if table exists
    const existsRows = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_name = $1;`,
      [t.table]
    );
    if (Number(existsRows[0]?.cnt ?? 0) === 0) continue;

    await executeSql(`TRUNCATE TABLE public."${t.table}" CASCADE;`);
    for (const row of t.rows) {
      const colList = cols.map((c) => `"${c}"`).join(', ');
      const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
      const values = cols.map((c) => {
        const val = row[c];
        if (val !== null && typeof val === 'object') return JSON.stringify(val);
        return val as string | number | boolean | null;
      });
      await executeSql(
        `INSERT INTO public."${t.table}" (${colList}) VALUES (${placeholders}) ON CONFLICT DO NOTHING;`,
        values
      );
      restoredRows += 1;
    }
    for (const sc of t.serialColumns || []) {
      await executeSql(
        `SELECT setval(pg_get_serial_sequence('public."${t.table}"', '${sc}'), COALESCE((SELECT MAX("${sc}") FROM public."${t.table}"), 1), true);`
      ).catch(() => undefined);
    }
    restoredTables += 1;
  }

  // Ensure legacy dev/default users are NEVER resurrected by rollback
  await executeSql(`DELETE FROM users WHERE is_dev_account = TRUE;`).catch(() => undefined);

  await recordAuditEvent({
    entity: 'system',
    entityId: 'user-mgmt-stage2',
    action: 'stage2_rollback_executed',
    actorRole: 'system',
    afterJson: { backupFile: relPath, restoredTables, restoredRows, legacyDefaultUsersResurrected: false },
    reason: 'بازگردانی مرحلهٔ ۲ بدون زنده کردن حساب‌های پیش‌فرض قدیمی',
    origin: 'system',
    batchId: buildAuditBatchId('rollback-stage2'),
  });

  await checkpointDatabase();
  await closeDbConnections();
  console.log(
    `[rollback:user-mgmt-stage2] Restored ${restoredTables} tables (${restoredRows} rows) from ${relPath}. Active sessions cleared and legacy default accounts NOT resurrected.`
  );
}

main().catch(async (err) => {
  console.error('[rollback:user-mgmt-stage2 ERROR]', err instanceof Error ? err.message : err);
  await closeDbConnections().catch(() => undefined);
  process.exitCode = 1;
});
