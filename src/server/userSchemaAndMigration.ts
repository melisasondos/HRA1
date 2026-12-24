import fs from 'fs';
import path from 'path';
import {
  INITIAL_ROLE_MATRIX,
  MODULE_KEYS,
  SYSTEM_ROLE_DEFINITIONS,
  computeAllowedTabsFromMatrix,
  type RoleKey,
} from '../auth/rbacCatalog.ts';
import { DATA_DIR, executeSql } from '../db/index.ts';
import { recordAuditEvent } from './auditLogService.ts';
import { hashPasswordScrypt } from './passwordPolicy.ts';

export const STAGE2_MIGRATION_BATCH_ID = 'user-mgmt-stage2-20261224-064250';
export const DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES = 30;

// Dedicated dev-mode bootstrap flag (MUST default to false; forbidden in production)
export function isDevDefaultAdminFlagEnabled(): boolean {
  return String(process.env.PETROHRA_DEV_DEFAULT_ADMIN || '').trim().toLowerCase() === 'true';
}

export function assertDevDefaultAdminSafeForEnvironment(): void {
  if (process.env.NODE_ENV === 'production' && isDevDefaultAdminFlagEnabled()) {
    const err = new Error(
      'خطای امنیتی راه‌اندازی: متغیر محیطی PETROHRA_DEV_DEFAULT_ADMIN=true در محیط production مجاز نیست. پیش از استقرار واقعی آن را خاموش کنید.'
    );
    console.error(`[FATAL SECURITY CHECK] ${err.message}`);
    throw err;
  }
}

export async function ensureUserManagementSchema(): Promise<{
  seededRoles: number;
  seededPermissions: number;
  purgedLegacyJsonUsers: number;
  bootstrappedDevAdmin: boolean;
}> {
  // 1. Ensure roles, users, role_module_permissions, user_complex_scopes, user_sessions, system_settings, audit_log columns
  await executeSql(`
    CREATE TABLE IF NOT EXISTS roles (
      id SERIAL PRIMARY KEY,
      key TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      description TEXT,
      allowed_tabs JSONB NOT NULL DEFAULT '[]'::jsonb,
      permissions JSONB NOT NULL DEFAULT '[]'::jsonb,
      is_system BOOLEAN DEFAULT FALSE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS users (
      id SERIAL PRIMARY KEY,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      full_name TEXT NOT NULL,
      email TEXT,
      phone TEXT,
      department TEXT,
      role_key TEXT NOT NULL,
      is_active BOOLEAN DEFAULT TRUE,
      created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP
    );

    ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INT NOT NULL DEFAULT 0;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS last_login_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS all_complexes BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS is_dev_account BOOLEAN NOT NULL DEFAULT FALSE;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;
    ALTER TABLE users ADD COLUMN IF NOT EXISTS updated_by TEXT;

    CREATE TABLE IF NOT EXISTS role_module_permissions (
      role_key TEXT NOT NULL REFERENCES roles(key) ON DELETE CASCADE,
      module_key TEXT NOT NULL,
      access_level INT NOT NULL CHECK (access_level BETWEEN 0 AND 4),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_by TEXT,
      PRIMARY KEY (role_key, module_key)
    );

    CREATE TABLE IF NOT EXISTS user_complex_scopes (
      user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      complex_id TEXT NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (user_id, complex_id)
    );
    CREATE INDEX IF NOT EXISTS idx_user_complex_scopes_user ON user_complex_scopes(user_id);

    CREATE TABLE IF NOT EXISTS user_sessions (
      id TEXT PRIMARY KEY,
      token_hash TEXT NOT NULL UNIQUE,
      user_id INT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      last_activity_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      expires_at TIMESTAMPTZ NOT NULL,
      revoked_at TIMESTAMPTZ,
      revoked_reason TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_user_sessions_token_hash ON user_sessions(token_hash);
    CREATE INDEX IF NOT EXISTS idx_user_sessions_user_id ON user_sessions(user_id);

    CREATE TABLE IF NOT EXISTS system_settings (
      key TEXT PRIMARY KEY,
      value_json JSONB NOT NULL,
      description TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
      updated_by TEXT
    );

    CREATE TABLE IF NOT EXISTS audit_log (
      id SERIAL PRIMARY KEY,
      entity TEXT NOT NULL,
      entity_id TEXT NOT NULL,
      action TEXT NOT NULL,
      field_name TEXT,
      actor_role TEXT NOT NULL,
      before_json JSONB,
      after_json JSONB,
      reason TEXT,
      origin TEXT NOT NULL DEFAULT 'human',
      batch_id TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS field_name TEXT;
    ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS reason TEXT;
    ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS batch_id TEXT;
    ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_user_id INT;
    ALTER TABLE audit_log ADD COLUMN IF NOT EXISTS actor_username TEXT;
    CREATE INDEX IF NOT EXISTS idx_audit_log_actor_user_id ON audit_log(actor_user_id);
    CREATE INDEX IF NOT EXISTS idx_audit_log_actor_username ON audit_log(actor_username);
    CREATE INDEX IF NOT EXISTS idx_audit_log_action ON audit_log(action);
  `);

  // 2. Seed default system setting: session_idle_timeout_minutes = 30
  await executeSql(
    `
    INSERT INTO system_settings (key, value_json, description, updated_by)
    VALUES ('session_idle_timeout_minutes', $1::jsonb, 'مهلت بی‌فعالیتی نشست کاربری به دقیقه', 'system')
    ON CONFLICT (key) DO NOTHING;
    `,
    [JSON.stringify(DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES)]
  );

  // 3. Seed exact 6 system roles (no new roles)
  let seededRoles = 0;
  for (const roleDef of SYSTEM_ROLE_DEFINITIONS) {
    const matrix = INITIAL_ROLE_MATRIX[roleDef.key];
    const allowedTabs = computeAllowedTabsFromMatrix(matrix);
    const res = await executeSql<{ key: string }>(
      `
      INSERT INTO roles (key, title, description, allowed_tabs, permissions, is_system)
      VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6)
      ON CONFLICT (key) DO NOTHING
      RETURNING key;
      `,
      [
        roleDef.key,
        roleDef.title,
        roleDef.description,
        JSON.stringify(allowedTabs),
        JSON.stringify([]),
        roleDef.isSystem,
      ]
    );
    if (res.length > 0) seededRoles += 1;
  }

  // 4. Seed initial 11x5 role_module_permissions matrix (preserving any admin edits)
  let seededPermissions = 0;
  for (const roleDef of SYSTEM_ROLE_DEFINITIONS) {
    const roleMatrix = INITIAL_ROLE_MATRIX[roleDef.key as RoleKey];
    for (const moduleKey of MODULE_KEYS) {
      const level = roleMatrix[moduleKey];
      const res = await executeSql<{ role_key: string }>(
        `
        INSERT INTO role_module_permissions (role_key, module_key, access_level, updated_by)
        VALUES ($1, $2, $3, 'system')
        ON CONFLICT (role_key, module_key) DO NOTHING
        RETURNING role_key;
        `,
        [roleDef.key, moduleKey, level]
      );
      if (res.length > 0) seededPermissions += 1;
    }
  }

  // 5. Purge legacy default accounts from data/petro_hra_database.json WITHOUT migrating or copying hashes
  const purgedLegacyJsonUsers = await purgeLegacyJsonDefaultAccounts();

  // 6. Enforce environment guard & optional dev default admin bootstrap (Section 2-b)
  assertDevDefaultAdminSafeForEnvironment();
  const bootstrappedDevAdmin = await bootstrapDevDefaultAdminIfNeeded();

  return {
    seededRoles,
    seededPermissions,
    purgedLegacyJsonUsers,
    bootstrappedDevAdmin,
  };
}

/**
 * Removes legacy default accounts from data/petro_hra_database.json without migrating
 * them or copying their hashes/usernames into PostgreSQL or audit_log.
 */
export async function purgeLegacyJsonDefaultAccounts(): Promise<number> {
  const jsonPath = path.join(DATA_DIR, 'petro_hra_database.json');
  if (!fs.existsSync(jsonPath)) return 0;

  try {
    const raw = fs.readFileSync(jsonPath, 'utf-8');
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const legacyUsers = Array.isArray(parsed.users) ? parsed.users : [];
    if (legacyUsers.length === 0) return 0;

    const removedCount = legacyUsers.length;
    parsed.users = [];
    parsed.lastUpdated = new Date().toISOString();

    const tmpPath = `${jsonPath}.tmp.${Date.now()}`;
    fs.writeFileSync(tmpPath, JSON.stringify(parsed, null, 2), 'utf-8');
    fs.renameSync(tmpPath, jsonPath);

    for (let i = 0; i < removedCount; i++) {
      await recordAuditEvent({
        entity: 'users',
        entityId: `legacy-json-user-${i + 1}`,
        action: 'legacy_default_removed',
        actorRole: 'system',
        reason: 'حساب پیش‌فرض قدیمی حذف شد',
        origin: 'system',
        batchId: STAGE2_MIGRATION_BATCH_ID,
      });
    }
    return removedCount;
  } catch (err) {
    console.warn('[UserMigration] Could not sanitize legacy JSON users:', err instanceof Error ? err.message : err);
    return 0;
  }
}

/**
 * Section 2-b: Dev-mode bootstrap account (ONLY when PETROHRA_DEV_DEFAULT_ADMIN=true and NODE_ENV !== 'production').
 * Immediately hashes password using scrypt and marks is_dev_account=true.
 * Never stores plaintext anywhere else, never runs in production, never exported to seed.
 */
export async function bootstrapDevDefaultAdminIfNeeded(): Promise<boolean> {
  assertDevDefaultAdminSafeForEnvironment();
  if (!isDevDefaultAdminFlagEnabled()) return false;

  const activeAdmins = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM users WHERE role_key = 'admin' AND is_active = TRUE;`
  );
  if (Number(activeAdmins[0]?.cnt ?? 0) > 0) return false;

  // Single allowed dev-only credential point per explicit Section 2-b requirement
  const devUser = 'admin';
  const devPass = 'admin';
  const passwordHash = await hashPasswordScrypt(devPass);

  const existing = await executeSql<{ id: number }>(
    `SELECT id FROM users WHERE username = $1 LIMIT 1;`,
    [devUser]
  );

  if (existing.length > 0) {
    // Do NOT silently re-enable if an operator explicitly disabled the dev account
    return false;
  }

  await executeSql(
    `
    INSERT INTO users (
      username, password_hash, full_name, email, phone, department,
      role_key, is_active, all_complexes, must_change_password,
      is_dev_account, password_changed_at, updated_by
    )
    VALUES ($1, $2, $3, '', '', 'مدیریت ارشد سیستم', 'admin', TRUE, TRUE, FALSE, TRUE, CURRENT_TIMESTAMP, 'dev-bootstrap');
    `,
    [devUser, passwordHash, 'مدیر توسعهٔ سامانه']
  );

  await recordAuditEvent({
    entity: 'users',
    entityId: 'dev-bootstrap',
    action: 'dev_admin_bootstrapped',
    actorRole: 'system',
    reason: 'حساب پیش‌فرض توسعه (فقط در حالت DEV)',
    origin: 'system',
    batchId: STAGE2_MIGRATION_BATCH_ID,
  });

  return true;
}

export async function isDevDefaultAdminActive(): Promise<boolean> {
  if (!isDevDefaultAdminFlagEnabled()) return false;
  const rows = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM users WHERE is_dev_account = TRUE AND is_active = TRUE;`
  );
  return Number(rows[0]?.cnt ?? 0) > 0;
}
