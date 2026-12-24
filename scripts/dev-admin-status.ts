import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { APP_ROOT_DIR, closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';

function readEnvFlagFromDotEnv(): string | null {
  const envPath = path.join(APP_ROOT_DIR, '.env');
  if (!fs.existsSync(envPath)) return null;
  const content = fs.readFileSync(envPath, 'utf-8');
  for (const line of content.split(/\r?\n/)) {
    const match = line.match(/^\s*PETROHRA_DEV_DEFAULT_ADMIN\s*=\s*(.*)\s*$/);
    if (match) return match[1].trim().replace(/^['"]|['"]$/g, '');
  }
  return null;
}

async function main() {
  const envValue = process.env.PETROHRA_DEV_DEFAULT_ADMIN ?? null;
  const dotEnvValue = readEnvFlagFromDotEnv();
  const flagEnabled =
    String(envValue ?? dotEnvValue ?? '').trim().toLowerCase() === 'true';

  await initLocalPostgresDatabase();
  const rows = await executeSql<{ cnt: number }>(`
    SELECT COUNT(*)::int AS cnt
    FROM users
    WHERE is_dev_account = TRUE AND is_active = TRUE;
  `).catch(() => [{ cnt: 0 }]);

  const devAccountActive = Number(rows[0]?.cnt ?? 0) > 0;
  console.log('[dev-admin:status]');
  console.log(`  NODE_ENV=${process.env.NODE_ENV || '(unset)'}`);
  console.log(`  PETROHRA_DEV_DEFAULT_ADMIN (process.env)=${envValue ?? '(unset)'}`);
  console.log(`  PETROHRA_DEV_DEFAULT_ADMIN (.env)=${dotEnvValue ?? '(unset)'}`);
  console.log(`  flag_enabled=${flagEnabled}`);
  console.log(`  active_dev_account_in_db=${devAccountActive}`);
  if (devAccountActive || flagEnabled) {
    console.log('  warning: حالت توسعه فعال است. پیش از استقرار واقعی `npm run dev-admin:disable` را اجرا کنید.');
  } else {
    console.log('  status: حساب توسعه غیرفعال است (امن برای استقرار).');
  }
  await closeDbConnections();
}

main().catch(async (err) => {
  console.error('[dev-admin:status ERROR]', err instanceof Error ? err.message : err);
  await closeDbConnections().catch(() => undefined);
  process.exitCode = 1;
});
