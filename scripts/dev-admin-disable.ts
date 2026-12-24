import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { APP_ROOT_DIR, checkpointDatabase, closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { buildAuditBatchId, recordAuditEvent } from '../src/server/auditLogService.ts';
import { ensureUserManagementSchema } from '../src/server/userSchemaAndMigration.ts';

function setFlagFalseInDotEnv(): boolean {
  const envPath = path.join(APP_ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return false;
  const content = fs.readFileSync(envPath, 'utf-8');
  const lines = content.split(/\r?\n/);
  let found = false;
  const updated = lines.map((line) => {
    if (/^\s*PETROHRA_DEV_DEFAULT_ADMIN\s*=/.test(line)) {
      found = true;
      return 'PETROHRA_DEV_DEFAULT_ADMIN=false';
    }
    return line;
  });
  if (!found) {
    updated.push('PETROHRA_DEV_DEFAULT_ADMIN=false');
  }
  fs.writeFileSync(envPath, updated.join('\n'), 'utf-8');
  return true;
}

async function main() {
  // Temporarily clear flag so schema init doesn't trigger bootstrap during disable
  process.env.PETROHRA_DEV_DEFAULT_ADMIN = 'false';

  await initLocalPostgresDatabase();
  await ensureUserManagementSchema();

  const devAccounts = await executeSql<{ id: number }>(
    `SELECT id FROM users WHERE is_dev_account = TRUE AND is_active = TRUE;`
  );

  for (const row of devAccounts) {
    await executeSql(
      `
      UPDATE users
      SET is_active = FALSE,
          updated_at = CURRENT_TIMESTAMP,
          updated_by = 'dev-admin:disable'
      WHERE id = $1;
      `,
      [row.id]
    );
    await executeSql(
      `
      UPDATE user_sessions
      SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
          revoked_reason = 'dev_admin_disabled'
      WHERE user_id = $1 AND revoked_at IS NULL;
      `,
      [row.id]
    );
    await recordAuditEvent({
      entity: 'users',
      entityId: String(row.id),
      action: 'dev_admin_disabled',
      actorRole: 'system',
      reason: 'غیرفعال‌سازی حساب پیش‌فرض توسعه توسط اسکریپت dev-admin:disable',
      origin: 'system',
      batchId: buildAuditBatchId('dev-admin-disable'),
    });
  }

  const updatedDotEnv = setFlagFalseInDotEnv();
  await checkpointDatabase();
  await closeDbConnections();

  console.log(`[dev-admin:disable] Disabled ${devAccounts.length} active dev account(s) and revoked their sessions.`);
  console.log(`[dev-admin:disable] .env flag updated to false: ${updatedDotEnv}`);
  console.log('[dev-admin:disable] نکته: در صورت تنظیم در محیط سرور، متغیر PETROHRA_DEV_DEFAULT_ADMIN=false را نیز تنظیم کنید.');
}

main().catch(async (err) => {
  console.error('[dev-admin:disable ERROR]', err instanceof Error ? err.message : err);
  await closeDbConnections().catch(() => undefined);
  process.exitCode = 1;
});
