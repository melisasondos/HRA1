import crypto from 'crypto';
import {
  MODULE_KEYS,
  SYSTEM_ROLE_DEFINITIONS,
  computeAllowedTabsFromMatrix,
  createEmptyMatrix,
  type AccessLevel,
  type ModuleKey,
  type RolePermissionMatrix,
} from '../auth/rbacCatalog.ts';
import { executeSql } from '../db/index.ts';
import { buildAuditBatchId, recordAuditEvent, type AuditActor } from './auditLogService.ts';
import {
  generateOpaqueSessionToken,
  hashPasswordScrypt,
  hashSessionToken,
  normalizeUsername,
  validatePasswordPolicy,
  validateUsername,
  verifyPasswordScrypt,
} from './passwordPolicy.ts';
import {
  DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES,
  isDevDefaultAdminActive,
  isDevDefaultAdminFlagEnabled,
} from './userSchemaAndMigration.ts';

export const LOCKOUT_MAX_ATTEMPTS = 5;
export const LOCKOUT_DURATION_MINUTES = 15;
const LOGIN_RATE_WINDOW_MS = 60 * 1000;
const LOGIN_RATE_MAX_PER_WINDOW = 20;

export class AuthHttpError extends Error {
  statusCode: number;
  code: string;
  extra?: Record<string, unknown>;

  constructor(statusCode: number, code: string, message: string, extra?: Record<string, unknown>) {
    super(message);
    this.name = 'AuthHttpError';
    this.statusCode = statusCode;
    this.code = code;
    this.extra = extra;
  }
}

export class ForbiddenScopeError extends Error {
  statusCode = 403;
  code = 'COMPLEX_SCOPE_FORBIDDEN';

  constructor(message = 'شما مجوز دسترسی به داده‌های این مجتمع را ندارید.') {
    super(message);
    this.name = 'ForbiddenScopeError';
  }
}

export interface AuthSessionContext {
  sessionId: string;
  tokenHash: string;
  userId: number;
  username: string;
  fullName: string;
  email: string;
  phone: string;
  department: string;
  roleKey: string;
  roleTitle: string;
  isAdmin: boolean;
  allComplexes: boolean;
  complexIds: string[];
  mustChangePassword: boolean;
  isDevAccount: boolean;
  modulePermissions: RolePermissionMatrix;
  allowedTabs: string[];
  sessionExpiresAt: string;
  idleTimeoutMinutes: number;
  devDefaultAdminActive: boolean;
}

// Simple in-memory IP rate limiter for login attempts (offline, zero deps)
const loginRateMap = new Map<string, number[]>();

export function checkLoginRateLimit(clientKey: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const key = String(clientKey || 'local').trim() || 'local';
  const prev = loginRateMap.get(key) || [];
  const recent = prev.filter((ts) => now - ts < LOGIN_RATE_WINDOW_MS);
  if (recent.length >= LOGIN_RATE_MAX_PER_WINDOW) {
    const oldest = recent[0];
    const retryAfterSec = Math.max(1, Math.ceil((LOGIN_RATE_WINDOW_MS - (now - oldest)) / 1000));
    loginRateMap.set(key, recent);
    return { allowed: false, retryAfterSec };
  }
  recent.push(now);
  loginRateMap.set(key, recent);
  return { allowed: true, retryAfterSec: 0 };
}

export function clearLoginRateLimitForTests(): void {
  loginRateMap.clear();
}

function toIsoOrNull(v: string | Date | null | undefined): string | null {
  if (!v) return null;
  if (v instanceof Date) return v.toISOString();
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toISOString();
}

export async function getSessionIdleTimeoutMinutes(): Promise<number> {
  try {
    const rows = await executeSql<{ value_json: unknown }>(
      `SELECT value_json FROM system_settings WHERE key = 'session_idle_timeout_minutes' LIMIT 1;`
    );
    const raw = Number(rows[0]?.value_json);
    if (Number.isFinite(raw) && raw >= 5 && raw <= 480) {
      return Math.round(raw);
    }
  } catch {
    // Fallback to default
  }
  return DEFAULT_SESSION_IDLE_TIMEOUT_MINUTES;
}

export async function updateSessionIdleTimeoutMinutes(
  minutes: number,
  actor: AuditActor
): Promise<number> {
  const val = Math.round(Number(minutes));
  if (!Number.isFinite(val) || val < 5 || val > 480) {
    throw new AuthHttpError(400, 'INVALID_TIMEOUT', 'مهلت بی‌فعالیتی نشست باید بین ۵ تا ۴۸۰ دقیقه باشد.');
  }
  const before = await getSessionIdleTimeoutMinutes();
  await executeSql(
    `
    INSERT INTO system_settings (key, value_json, description, updated_at, updated_by)
    VALUES ('session_idle_timeout_minutes', $1::jsonb, 'مهلت بی‌فعالیتی نشست کاربری به دقیقه', CURRENT_TIMESTAMP, $2)
    ON CONFLICT (key) DO UPDATE
      SET value_json = EXCLUDED.value_json,
          updated_at = CURRENT_TIMESTAMP,
          updated_by = EXCLUDED.updated_by;
    `,
    [JSON.stringify(val), actor.username || actor.roleKey || 'admin']
  );
  await recordAuditEvent({
    entity: 'system_settings',
    entityId: 'session_idle_timeout_minutes',
    action: 'setting_updated',
    fieldName: 'value_json',
    actor,
    beforeJson: { session_idle_timeout_minutes: before },
    afterJson: { session_idle_timeout_minutes: val },
    origin: 'human',
    batchId: buildAuditBatchId('settings'),
  });
  return val;
}

export async function getRoleMatrixMap(roleKey: string): Promise<RolePermissionMatrix> {
  const matrix = createEmptyMatrix();
  const rows = await executeSql<{ module_key: string; access_level: number }>(
    `SELECT module_key, access_level FROM role_module_permissions WHERE role_key = $1;`,
    [roleKey]
  );
  for (const row of rows) {
    if (MODULE_KEYS.includes(row.module_key as ModuleKey)) {
      const lvl = Math.max(0, Math.min(4, Number(row.access_level))) as AccessLevel;
      matrix[row.module_key as ModuleKey] = lvl;
    }
  }
  return matrix;
}

export async function getUserComplexIds(userId: number): Promise<string[]> {
  const rows = await executeSql<{ complex_id: string }>(
    `SELECT complex_id FROM user_complex_scopes WHERE user_id = $1 ORDER BY complex_id ASC;`,
    [userId]
  );
  return rows.map((r) => String(r.complex_id));
}

export async function buildAuthUserPayload(userRow: {
  id: number;
  username: string;
  full_name: string;
  email: string | null;
  phone: string | null;
  department: string | null;
  role_key: string;
  all_complexes: boolean;
  must_change_password: boolean;
  is_dev_account: boolean;
  last_login_at: string | Date | null;
  role_title?: string | null;
}) {
  const modulePermissions = await getRoleMatrixMap(userRow.role_key);
  const complexIds = userRow.all_complexes ? [] : await getUserComplexIds(userRow.id);
  // isAdmin strictly derives from role_key === 'admin' (NEVER hardcoded username)
  const isAdmin = userRow.role_key === 'admin';
  const allowedTabs = computeAllowedTabsFromMatrix(modulePermissions);
  const devDefaultAdminActive = await isDevDefaultAdminActive();
  const idleTimeoutMinutes = await getSessionIdleTimeoutMinutes();

  return {
    id: userRow.id,
    username: userRow.username,
    fullName: userRow.full_name,
    email: userRow.email || '',
    phone: userRow.phone || '',
    department: userRow.department || '',
    roleKey: userRow.role_key,
    roleTitle: userRow.role_title || userRow.role_key,
    allowedTabs,
    permissions: [],
    modulePermissions,
    allComplexes: Boolean(userRow.all_complexes),
    complexIds,
    mustChangePassword: Boolean(userRow.must_change_password),
    isDevAccount: Boolean(userRow.is_dev_account),
    devDefaultAdminActive,
    idleTimeoutMinutes,
    lastLoginAt: toIsoOrNull(userRow.last_login_at),
    isAdmin,
  };
}

export async function countActiveAdmins(): Promise<number> {
  const rows = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM users WHERE role_key = 'admin' AND is_active = TRUE;`
  );
  return Number(rows[0]?.cnt ?? 0);
}

export async function getSetupStatus() {
  const activeAdmins = await countActiveAdmins();
  const devDefaultAdminActive = await isDevDefaultAdminActive();
  const sessionIdleTimeoutMinutes = await getSessionIdleTimeoutMinutes();
  return {
    needsBootstrap: activeAdmins === 0,
    devDefaultAdminActive,
    devFlagEnabled: isDevDefaultAdminFlagEnabled(),
    sessionIdleTimeoutMinutes,
  };
}

export async function createUserSession(userId: number): Promise<{
  token: string;
  tokenHash: string;
  sessionId: string;
  expiresAt: string;
  idleTimeoutMinutes: number;
}> {
  const idleTimeoutMinutes = await getSessionIdleTimeoutMinutes();
  const token = generateOpaqueSessionToken();
  const tokenHash = hashSessionToken(token);
  const sessionId = `SES-${crypto.randomBytes(8).toString('hex').toUpperCase()}`;
  const expiresAtDate = new Date(Date.now() + idleTimeoutMinutes * 60 * 1000);

  await executeSql(
    `
    INSERT INTO user_sessions (id, token_hash, user_id, last_activity_at, expires_at)
    VALUES ($1, $2, $3, CURRENT_TIMESTAMP, $4::timestamptz);
    `,
    [sessionId, tokenHash, userId, expiresAtDate.toISOString()]
  );

  return {
    token,
    tokenHash,
    sessionId,
    expiresAt: expiresAtDate.toISOString(),
    idleTimeoutMinutes,
  };
}

export async function validateAndTouchSession(rawToken: string): Promise<AuthSessionContext | null> {
  if (!rawToken || typeof rawToken !== 'string' || rawToken.length < 20) return null;
  const tokenHash = hashSessionToken(rawToken);
  const idleTimeoutMinutes = await getSessionIdleTimeoutMinutes();

  const rows = await executeSql<{
    session_id: string;
    token_hash: string;
    user_id: number;
    last_activity_at: string | Date;
    expires_at: string | Date;
    revoked_at: string | Date | null;
    username: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    department: string | null;
    role_key: string;
    role_title: string | null;
    is_active: boolean;
    all_complexes: boolean;
    must_change_password: boolean;
    is_dev_account: boolean;
  }>(
    `
    SELECT
      s.id AS session_id,
      s.token_hash,
      s.user_id,
      s.last_activity_at,
      s.expires_at,
      s.revoked_at,
      u.username,
      u.full_name,
      u.email,
      u.phone,
      u.department,
      u.role_key,
      r.title AS role_title,
      u.is_active,
      u.all_complexes,
      u.must_change_password,
      u.is_dev_account
    FROM user_sessions s
    JOIN users u ON u.id = s.user_id
    LEFT JOIN roles r ON r.key = u.role_key
    WHERE s.token_hash = $1
    LIMIT 1;
    `,
    [tokenHash]
  );

  if (rows.length === 0) return null;
  const row = rows[0];

  if (row.revoked_at) return null;
  if (!row.is_active) {
    await executeSql(
      `UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP, revoked_reason = 'user_inactive' WHERE id = $1;`,
      [row.session_id]
    );
    return null;
  }

  const nowMs = Date.now();
  const expiresMs = new Date(row.expires_at).getTime();
  const lastActivityMs = new Date(row.last_activity_at).getTime();
  const idleLimitMs = idleTimeoutMinutes * 60 * 1000;

  if (
    Number.isNaN(expiresMs) ||
    nowMs > expiresMs ||
    Number.isNaN(lastActivityMs) ||
    nowMs - lastActivityMs > idleLimitMs
  ) {
    await executeSql(
      `UPDATE user_sessions SET revoked_at = CURRENT_TIMESTAMP, revoked_reason = 'idle_timeout' WHERE id = $1;`,
      [row.session_id]
    );
    return null;
  }

  // Sliding expiration window update
  const newExpiresIso = new Date(nowMs + idleLimitMs).toISOString();
  await executeSql(
    `UPDATE user_sessions SET last_activity_at = CURRENT_TIMESTAMP, expires_at = $2::timestamptz WHERE id = $1;`,
    [row.session_id, newExpiresIso]
  );

  const modulePermissions = await getRoleMatrixMap(row.role_key);
  const complexIds = row.all_complexes ? [] : await getUserComplexIds(row.user_id);
  const isAdmin = row.role_key === 'admin';
  const allowedTabs = computeAllowedTabsFromMatrix(modulePermissions);
  const devDefaultAdminActive = await isDevDefaultAdminActive();

  return {
    sessionId: row.session_id,
    tokenHash: row.token_hash,
    userId: row.user_id,
    username: row.username,
    fullName: row.full_name,
    email: row.email || '',
    phone: row.phone || '',
    department: row.department || '',
    roleKey: row.role_key,
    roleTitle: row.role_title || row.role_key,
    isAdmin,
    allComplexes: Boolean(row.all_complexes),
    complexIds,
    mustChangePassword: Boolean(row.must_change_password),
    isDevAccount: Boolean(row.is_dev_account),
    modulePermissions,
    allowedTabs,
    sessionExpiresAt: newExpiresIso,
    idleTimeoutMinutes,
    devDefaultAdminActive,
  };
}

export async function revokeSessionByToken(rawToken: string, reason = 'logout'): Promise<boolean> {
  if (!rawToken) return false;
  const tokenHash = hashSessionToken(rawToken);
  const rows = await executeSql<{ id: string }>(
    `
    UPDATE user_sessions
    SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
        revoked_reason = COALESCE(revoked_reason, $2)
    WHERE token_hash = $1 AND revoked_at IS NULL
    RETURNING id;
    `,
    [tokenHash, reason]
  );
  return rows.length > 0;
}

export async function revokeAllUserSessions(userId: number, reason = 'admin_action'): Promise<void> {
  await executeSql(
    `
    UPDATE user_sessions
    SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
        revoked_reason = COALESCE(revoked_reason, $2)
    WHERE user_id = $1 AND revoked_at IS NULL;
    `,
    [userId, reason]
  );
}

export async function revokeOtherUserSessions(
  userId: number,
  keepTokenHash: string,
  reason = 'password_changed'
): Promise<void> {
  await executeSql(
    `
    UPDATE user_sessions
    SET revoked_at = COALESCE(revoked_at, CURRENT_TIMESTAMP),
        revoked_reason = COALESCE(revoked_reason, $3)
    WHERE user_id = $1 AND token_hash <> $2 AND revoked_at IS NULL;
    `,
    [userId, keepTokenHash, reason]
  );
}

export async function bootstrapInitialAdmin(input: {
  username: string;
  password: string;
  fullName: string;
  email?: string;
  phone?: string;
  department?: string;
}) {
  const activeAdmins = await countActiveAdmins();
  if (activeAdmins > 0) {
    throw new AuthHttpError(
      409,
      'BOOTSTRAP_ALREADY_COMPLETED',
      'راه‌اندازی اولیه قبلاً انجام شده است؛ مدیر فعال در سامانه وجود دارد.'
    );
  }

  const userCheck = validateUsername(input.username);
  if (!userCheck.valid) {
    throw new AuthHttpError(400, 'INVALID_USERNAME', userCheck.error || 'نام کاربری نامعتبر است.');
  }

  const fullName = String(input.fullName || '').trim();
  if (fullName.length < 2) {
    throw new AuthHttpError(400, 'INVALID_FULL_NAME', 'نام و نام خانوادگی مدیر الزامی است.');
  }

  const pwdCheck = validatePasswordPolicy(input.password, userCheck.normalized);
  if (!pwdCheck.valid) {
    throw new AuthHttpError(400, 'WEAK_PASSWORD', pwdCheck.errors.join(' '));
  }

  const exists = await executeSql<{ id: number }>(
    `SELECT id FROM users WHERE username = $1 LIMIT 1;`,
    [userCheck.normalized]
  );
  if (exists.length > 0) {
    throw new AuthHttpError(409, 'USERNAME_EXISTS', 'این نام کاربری قبلاً ثبت شده است.');
  }

  const passwordHash = await hashPasswordScrypt(input.password);
  const inserted = await executeSql<{
    id: number;
    username: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    department: string | null;
    role_key: string;
    all_complexes: boolean;
    must_change_password: boolean;
    is_dev_account: boolean;
    last_login_at: string | Date | null;
  }>(
    `
    INSERT INTO users (
      username, password_hash, full_name, email, phone, department,
      role_key, is_active, all_complexes, must_change_password,
      is_dev_account, password_changed_at, updated_by
    )
    VALUES ($1, $2, $3, $4, $5, $6, 'admin', TRUE, TRUE, FALSE, FALSE, CURRENT_TIMESTAMP, 'bootstrap')
    RETURNING
      id, username, full_name, email, phone, department,
      role_key, all_complexes, must_change_password, is_dev_account, last_login_at;
    `,
    [
      userCheck.normalized,
      passwordHash,
      fullName,
      String(input.email || '').trim(),
      String(input.phone || '').trim(),
      String(input.department || 'مدیریت ارشد سیستم').trim(),
    ]
  );

  const userRow = inserted[0];
  await recordAuditEvent({
    entity: 'users',
    entityId: String(userRow.id),
    action: 'bootstrap_admin_created',
    actor: { userId: userRow.id, username: userRow.username, roleKey: 'admin' },
    afterJson: { username: userRow.username, roleKey: 'admin', allComplexes: true },
    reason: 'ایجاد حساب مدیر اولیه در راه‌اندازی سامانه',
    origin: 'human',
    batchId: buildAuditBatchId('bootstrap'),
  });

  const session = await createUserSession(userRow.id);
  const userPayload = await buildAuthUserPayload({
    ...userRow,
    role_title: 'مدیر ارشد سیستم',
  });

  return {
    token: session.token,
    expiresAt: session.expiresAt,
    user: userPayload,
  };
}

export async function authenticateWithLockout(input: {
  username: string;
  password: string;
  clientKey?: string;
}) {
  const rate = checkLoginRateLimit(input.clientKey || 'local');
  if (!rate.allowed) {
    throw new AuthHttpError(
      429,
      'RATE_LIMITED',
      `تعداد تلاش‌های ورود بیش از حد مجاز است. لطفاً ${rate.retryAfterSec} ثانیه دیگر دوباره تلاش کنید.`,
      { retryAfterSec: rate.retryAfterSec }
    );
  }

  const genericInvalidMsg = 'نام کاربری یا کلمه عبور نادرست است.';
  const cleanUser = normalizeUsername(input.username);
  const rawPass = String(input.password ?? '');
  if (!cleanUser || !rawPass) {
    throw new AuthHttpError(400, 'MISSING_CREDENTIALS', 'لطفاً نام کاربری و کلمه عبور را وارد نمایید.');
  }

  const rows = await executeSql<{
    id: number;
    username: string;
    password_hash: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    department: string | null;
    role_key: string;
    role_title: string | null;
    is_active: boolean;
    all_complexes: boolean;
    must_change_password: boolean;
    is_dev_account: boolean;
    failed_login_attempts: number;
    locked_until: string | Date | null;
    last_login_at: string | Date | null;
  }>(
    `
    SELECT
      u.id, u.username, u.password_hash, u.full_name, u.email, u.phone, u.department,
      u.role_key, r.title AS role_title, u.is_active, u.all_complexes,
      u.must_change_password, u.is_dev_account, u.failed_login_attempts,
      u.locked_until, u.last_login_at
    FROM users u
    LEFT JOIN roles r ON r.key = u.role_key
    WHERE u.username = $1
    LIMIT 1;
    `,
    [cleanUser]
  );

  if (rows.length === 0) {
    await recordAuditEvent({
      entity: 'auth',
      entityId: cleanUser,
      action: 'login_failed',
      actor: { username: cleanUser, roleKey: 'anonymous' },
      reason: 'ورود ناموفق',
      origin: 'human',
    });
    throw new AuthHttpError(401, 'INVALID_CREDENTIALS', genericInvalidMsg);
  }

  const user = rows[0];

  // Check inactive account (generic error so account status isn't leaked)
  if (!user.is_active) {
    await recordAuditEvent({
      entity: 'auth',
      entityId: String(user.id),
      action: 'login_failed_inactive',
      actor: { userId: user.id, username: user.username, roleKey: user.role_key },
      reason: 'تلاش ورود به حساب غیرفعال',
      origin: 'human',
    });
    throw new AuthHttpError(401, 'INVALID_CREDENTIALS', genericInvalidMsg);
  }

  // Check if dev account login is attempted when flag is disabled
  if (user.is_dev_account && !isDevDefaultAdminFlagEnabled()) {
    await recordAuditEvent({
      entity: 'auth',
      entityId: String(user.id),
      action: 'login_blocked_dev_flag_off',
      actor: { userId: user.id, username: user.username, roleKey: user.role_key },
      reason: 'حساب پیش‌فرض توسعه غیرفعال است',
      origin: 'human',
    });
    throw new AuthHttpError(401, 'INVALID_CREDENTIALS', genericInvalidMsg);
  }

  // Check active lockout
  const nowMs = Date.now();
  if (user.locked_until) {
    const lockedUntilMs = new Date(user.locked_until).getTime();
    if (!Number.isNaN(lockedUntilMs) && lockedUntilMs > nowMs) {
      const remainingMinutes = Math.max(1, Math.ceil((lockedUntilMs - nowMs) / 60000));
      await recordAuditEvent({
        entity: 'auth',
        entityId: String(user.id),
        action: 'login_blocked_locked',
        actor: { userId: user.id, username: user.username, roleKey: user.role_key },
        reason: `حساب به مدت ${remainingMinutes} دقیقه قفل است`,
        origin: 'human',
      });
      throw new AuthHttpError(
        423,
        'ACCOUNT_LOCKED',
        `به دلیل تلاش‌های ناموفق متوالی، دسترسی موقتاً قفل شده است. لطفاً ${remainingMinutes} دقیقه دیگر دوباره تلاش کنید.`,
        { remainingMinutes, lockedUntil: new Date(lockedUntilMs).toISOString() }
      );
    }
  }

  const matched = await verifyPasswordScrypt(rawPass, user.password_hash);
  if (!matched) {
    // Reset counter first if previous lock already expired
    const lockExpired =
      Boolean(user.locked_until) && new Date(user.locked_until as string | Date).getTime() <= nowMs;
    const nextAttempts = (lockExpired ? 0 : Number(user.failed_login_attempts || 0)) + 1;
    if (nextAttempts >= LOCKOUT_MAX_ATTEMPTS) {
      const lockUntilIso = new Date(nowMs + LOCKOUT_DURATION_MINUTES * 60 * 1000).toISOString();
      await executeSql(
        `
        UPDATE users
        SET failed_login_attempts = $2,
            locked_until = $3::timestamptz,
            updated_at = CURRENT_TIMESTAMP
        WHERE id = $1;
        `,
        [user.id, nextAttempts, lockUntilIso]
      );
      await recordAuditEvent({
        entity: 'auth',
        entityId: String(user.id),
        action: 'account_locked',
        actor: { userId: user.id, username: user.username, roleKey: user.role_key },
        reason: `قفل شدن حساب به مدت ${LOCKOUT_DURATION_MINUTES} دقیقه پس از ${LOCKOUT_MAX_ATTEMPTS} تلاش ناموفق`,
        origin: 'system',
      });
      throw new AuthHttpError(
        423,
        'ACCOUNT_LOCKED',
        `به دلیل تلاش‌های ناموفق متوالی، دسترسی به مدت ${LOCKOUT_DURATION_MINUTES} دقیقه قفل شد.`,
        { remainingMinutes: LOCKOUT_DURATION_MINUTES, lockedUntil: lockUntilIso }
      );
    }

    await executeSql(
      `
      UPDATE users
      SET failed_login_attempts = $2,
          locked_until = NULL,
          updated_at = CURRENT_TIMESTAMP
      WHERE id = $1;
      `,
      [user.id, nextAttempts]
    );
    await recordAuditEvent({
      entity: 'auth',
      entityId: String(user.id),
      action: 'login_failed',
      actor: { userId: user.id, username: user.username, roleKey: user.role_key },
      reason: `ورود ناموفق (${nextAttempts} از ${LOCKOUT_MAX_ATTEMPTS})`,
      origin: 'human',
    });
    throw new AuthHttpError(401, 'INVALID_CREDENTIALS', genericInvalidMsg);
  }

  // Successful login: clear lockout, update last_login_at, issue opaque session
  await executeSql(
    `
    UPDATE users
    SET failed_login_attempts = 0,
        locked_until = NULL,
        last_login_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP
    WHERE id = $1;
    `,
    [user.id]
  );

  const session = await createUserSession(user.id);
  const userPayload = await buildAuthUserPayload({
    ...user,
    last_login_at: new Date(),
  });

  await recordAuditEvent({
    entity: 'auth',
    entityId: String(user.id),
    action: 'login_success',
    actor: { userId: user.id, username: user.username, roleKey: user.role_key },
    afterJson: user.is_dev_account ? { devDefaultAdmin: true } : { sessionId: session.sessionId },
    reason: user.is_dev_account ? 'حساب پیش‌فرض توسعه' : 'ورود موفق به سامانه',
    origin: 'human',
  });

  return {
    token: session.token,
    expiresAt: session.expiresAt,
    user: userPayload,
  };
}

export async function listUsersSafe() {
  const rows = await executeSql<{
    id: number;
    username: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    department: string | null;
    role_key: string;
    role_title: string | null;
    is_active: boolean;
    all_complexes: boolean;
    must_change_password: boolean;
    is_dev_account: boolean;
    failed_login_attempts: number;
    locked_until: string | Date | null;
    last_login_at: string | Date | null;
    password_changed_at: string | Date | null;
    created_at: string | Date;
    updated_at: string | Date | null;
    updated_by: string | null;
  }>(
    `
    SELECT
      u.id, u.username, u.full_name, u.email, u.phone, u.department,
      u.role_key, r.title AS role_title, u.is_active, u.all_complexes,
      u.must_change_password, u.is_dev_account, u.failed_login_attempts,
      u.locked_until, u.last_login_at, u.password_changed_at,
      u.created_at, u.updated_at, u.updated_by
    FROM users u
    LEFT JOIN roles r ON r.key = u.role_key
    ORDER BY u.is_active DESC, u.id ASC;
    `
  );

  const scopes = await executeSql<{ user_id: number; complex_id: string }>(
    `SELECT user_id, complex_id FROM user_complex_scopes ORDER BY user_id ASC, complex_id ASC;`
  );
  const scopeMap = new Map<number, string[]>();
  for (const s of scopes) {
    const arr = scopeMap.get(s.user_id) || [];
    arr.push(s.complex_id);
    scopeMap.set(s.user_id, arr);
  }

  const nowMs = Date.now();
  return rows.map((u) => {
    const lockedUntilIso = toIsoOrNull(u.locked_until);
    const isLocked = Boolean(u.locked_until && new Date(u.locked_until).getTime() > nowMs);
    return {
      id: u.id,
      username: u.username,
      fullName: u.full_name,
      email: u.email || '',
      phone: u.phone || '',
      department: u.department || '',
      roleKey: u.role_key,
      roleTitle: u.role_title || u.role_key,
      isActive: Boolean(u.is_active),
      allComplexes: Boolean(u.all_complexes),
      complexIds: u.all_complexes ? [] : scopeMap.get(u.id) || [],
      mustChangePassword: Boolean(u.must_change_password),
      isDevAccount: Boolean(u.is_dev_account),
      failedLoginAttempts: Number(u.failed_login_attempts || 0),
      lockedUntil: lockedUntilIso,
      isLocked,
      lastLoginAt: toIsoOrNull(u.last_login_at),
      passwordChangedAt: toIsoOrNull(u.password_changed_at),
      createdAt: toIsoOrNull(u.created_at) || new Date().toISOString(),
      updatedAt: toIsoOrNull(u.updated_at),
      updatedBy: u.updated_by,
    };
  });
}

export interface ActiveComplexOption {
  id: string;
  code: string;
  name: string;
  sortOrder: number;
}

/**
 * Returns ONLY active, non-merged complexes for user-scoping selection in User Management.
 * Deliberately independent of the calling admin's own complex scope and contains no job/risk data.
 */
export async function listActiveComplexOptionsForUserScoping(): Promise<ActiveComplexOption[]> {
  const rows = await executeSql<{ id: string; name: string }>(
    `
    SELECT id, name
    FROM exposure_complexes
    WHERE is_active = TRUE AND merged_into_complex_id IS NULL
    ORDER BY name ASC, id ASC;
    `
  );
  return rows.map((row, idx) => ({
    id: String(row.id),
    code: String(row.id),
    name: String(row.name),
    sortOrder: idx + 1,
  }));
}

function deduplicateComplexIds(rawIds: unknown[]): string[] {
  return Array.from(
    new Set(rawIds.map((c) => String(c ?? '').trim()).filter(Boolean))
  );
}

async function getComplexNameLookup(ids: string[]): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const uniqueIds = deduplicateComplexIds(ids);
  if (uniqueIds.length === 0) return map;
  const rows = await executeSql<{ id: string; name: string }>(
    `SELECT id, name FROM exposure_complexes WHERE id = ANY($1::text[]);`,
    [uniqueIds]
  );
  for (const r of rows) {
    map.set(String(r.id), String(r.name));
  }
  return map;
}

async function validateAndDeduplicateActiveComplexIds(
  rawIds: unknown[]
): Promise<{ ids: string[]; names: string[] }> {
  const uniqueIds = deduplicateComplexIds(rawIds);
  if (uniqueIds.length === 0) {
    return { ids: [], names: [] };
  }
  const activeOptions = await listActiveComplexOptionsForUserScoping();
  const activeMap = new Map<string, string>(activeOptions.map((c) => [c.id, c.name]));
  const invalidIds = uniqueIds.filter((id) => !activeMap.has(id));
  if (invalidIds.length > 0) {
    throw new AuthHttpError(
      400,
      'INVALID_COMPLEX_ID',
      `مجتمع‌های انتخاب‌شده معتبر، فعال یا ادغام‌نشده نیستند: ${invalidIds.join('، ')}`
    );
  }
  return {
    ids: uniqueIds,
    names: uniqueIds.map((id) => activeMap.get(id) || id),
  };
}

async function replaceUserComplexScopes(userId: number, complexIds: string[], allComplexes: boolean) {
  await executeSql(`DELETE FROM user_complex_scopes WHERE user_id = $1;`, [userId]);
  if (allComplexes) return;
  const uniqueIds = deduplicateComplexIds(complexIds);
  for (const cid of uniqueIds) {
    await executeSql(
      `INSERT INTO user_complex_scopes (user_id, complex_id) VALUES ($1, $2) ON CONFLICT DO NOTHING;`,
      [userId, cid]
    );
  }
}

export async function createUserAccount(
  input: {
    username: string;
    password: string;
    fullName: string;
    email?: string;
    phone?: string;
    department?: string;
    roleKey: string;
    allComplexes?: boolean;
    complexIds?: string[];
  },
  actor: AuditActor
) {
  const userCheck = validateUsername(input.username);
  if (!userCheck.valid) {
    throw new AuthHttpError(400, 'INVALID_USERNAME', userCheck.error || 'نام کاربری نامعتبر است.');
  }
  const fullName = String(input.fullName || '').trim();
  if (fullName.length < 2) {
    throw new AuthHttpError(400, 'INVALID_FULL_NAME', 'نام و نام خانوادگی الزامی است.');
  }

  const roleRows = await executeSql<{ key: string }>(
    `SELECT key FROM roles WHERE key = $1 LIMIT 1;`,
    [String(input.roleKey || '').trim()]
  );
  if (roleRows.length === 0) {
    throw new AuthHttpError(400, 'INVALID_ROLE', 'نقش انتخاب‌شده معتبر نیست.');
  }
  const roleKey = roleRows[0].key;

  const pwdCheck = validatePasswordPolicy(input.password, userCheck.normalized);
  if (!pwdCheck.valid) {
    throw new AuthHttpError(400, 'WEAK_PASSWORD', pwdCheck.errors.join(' '));
  }

  const exists = await executeSql<{ id: number }>(
    `SELECT id FROM users WHERE username = $1 LIMIT 1;`,
    [userCheck.normalized]
  );
  if (exists.length > 0) {
    throw new AuthHttpError(409, 'USERNAME_EXISTS', 'این نام کاربری قبلاً ثبت شده است.');
  }

  const roleDef = SYSTEM_ROLE_DEFINITIONS.find((r) => r.key === roleKey);
  const allComplexes =
    typeof input.allComplexes === 'boolean'
      ? input.allComplexes
      : Boolean(roleDef?.defaultAllComplexes);
  const rawComplexIds = Array.isArray(input.complexIds) ? input.complexIds : [];
  const dedupedRawIds = deduplicateComplexIds(rawComplexIds);
  if (!allComplexes && dedupedRawIds.length === 0) {
    throw new AuthHttpError(
      400,
      'COMPLEX_SCOPE_REQUIRED',
      'برای کاربرانی که دسترسی «همهٔ مجتمع‌ها» ندارند، انتخاب حداقل یک مجتمع الزامی است.'
    );
  }
  const validatedScope = allComplexes
    ? { ids: [] as string[], names: [] as string[] }
    : await validateAndDeduplicateActiveComplexIds(dedupedRawIds);

  const passwordHash = await hashPasswordScrypt(input.password);
  const inserted = await executeSql<{ id: number }>(
    `
    INSERT INTO users (
      username, password_hash, full_name, email, phone, department,
      role_key, is_active, all_complexes, must_change_password,
      is_dev_account, password_changed_at, updated_by
    )
    VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, $8, TRUE, FALSE, CURRENT_TIMESTAMP, $9)
    RETURNING id;
    `,
    [
      userCheck.normalized,
      passwordHash,
      fullName,
      String(input.email || '').trim(),
      String(input.phone || '').trim(),
      String(input.department || 'عملیات').trim(),
      roleKey,
      allComplexes,
      actor.username || actor.roleKey || 'admin',
    ]
  );

  const newUserId = inserted[0].id;
  await replaceUserComplexScopes(newUserId, validatedScope.ids, allComplexes);

  const scopeLabel = allComplexes ? 'همهٔ مجتمع‌ها' : validatedScope.names.join('، ');
  await recordAuditEvent({
    entity: 'users',
    entityId: String(newUserId),
    action: 'user_created',
    actor,
    afterJson: {
      username: userCheck.normalized,
      fullName,
      roleKey,
      allComplexes,
      complexIds: validatedScope.ids,
      complexNames: validatedScope.names,
      mustChangePassword: true,
    },
    reason: `ایجاد کاربر «${userCheck.normalized}» با دامنهٔ مجتمع [${scopeLabel}]`,
    origin: 'human',
    batchId: buildAuditBatchId('user-create'),
  });

  const allUsers = await listUsersSafe();
  return allUsers.find((u) => u.id === newUserId)!;
}

export async function updateUserAccount(
  targetId: number,
  updates: {
    fullName?: string;
    email?: string;
    phone?: string;
    department?: string;
    roleKey?: string;
    allComplexes?: boolean;
    complexIds?: string[];
  },
  actor: AuditActor
) {
  const existingRows = await executeSql<{
    id: number;
    username: string;
    full_name: string;
    email: string | null;
    phone: string | null;
    department: string | null;
    role_key: string;
    is_active: boolean;
    all_complexes: boolean;
  }>(
    `
    SELECT id, username, full_name, email, phone, department, role_key, is_active, all_complexes
    FROM users WHERE id = $1 LIMIT 1;
    `,
    [targetId]
  );
  if (existingRows.length === 0) {
    throw new AuthHttpError(404, 'USER_NOT_FOUND', 'کاربر مورد نظر یافت نشد.');
  }
  const existing = existingRows[0];
  const oldComplexIds = existing.all_complexes
    ? []
    : deduplicateComplexIds(await getUserComplexIds(targetId));

  const isSelf = actor.userId === targetId;
  const nextRoleKey =
    updates.roleKey !== undefined ? String(updates.roleKey).trim() : existing.role_key;
  const nextAllComplexes =
    typeof updates.allComplexes === 'boolean' ? updates.allComplexes : Boolean(existing.all_complexes);
  const rawNextComplexIds =
    updates.complexIds !== undefined ? deduplicateComplexIds(updates.complexIds) : oldComplexIds;

  const scopeChanged =
    nextAllComplexes !== Boolean(existing.all_complexes) ||
    JSON.stringify([...oldComplexIds].sort()) !== JSON.stringify([...rawNextComplexIds].sort());

  // Guard: user CANNOT change their own role or complex scope
  if (isSelf) {
    if (nextRoleKey !== existing.role_key) {
      throw new AuthHttpError(403, 'SELF_ROLE_CHANGE_FORBIDDEN', 'کاربر مجاز به تغییر نقش خود نیست.');
    }
    if (scopeChanged) {
      throw new AuthHttpError(
        403,
        'SELF_SCOPE_CHANGE_FORBIDDEN',
        'کاربر مجاز به تغییر دامنهٔ مجتمع‌های خود نیست.'
      );
    }
  }

  // Validate role exists
  const roleExists = await executeSql<{ key: string }>(
    `SELECT key FROM roles WHERE key = $1 LIMIT 1;`,
    [nextRoleKey]
  );
  if (roleExists.length === 0) {
    throw new AuthHttpError(400, 'INVALID_ROLE', 'نقش انتخاب‌شده معتبر نیست.');
  }

  // Guard: prevent demoting last active admin
  if (existing.role_key === 'admin' && existing.is_active && nextRoleKey !== 'admin') {
    const adminCount = await countActiveAdmins();
    if (adminCount <= 1) {
      throw new AuthHttpError(
        409,
        'LAST_ADMIN_PROTECTED',
        'امکان تنزل نقش آخرین مدیر فعال سامانه وجود ندارد.'
      );
    }
  }

  if (!nextAllComplexes && rawNextComplexIds.length === 0) {
    throw new AuthHttpError(
      400,
      'COMPLEX_SCOPE_REQUIRED',
      'برای کاربرانی که دسترسی «همهٔ مجتمع‌ها» ندارند، انتخاب حداقل یک مجتمع الزامی است.'
    );
  }

  const validatedNextScope = nextAllComplexes
    ? { ids: [] as string[], names: [] as string[] }
    : await validateAndDeduplicateActiveComplexIds(rawNextComplexIds);

  const oldNameMap = await getComplexNameLookup(oldComplexIds);
  const oldComplexNames = oldComplexIds.map((id) => oldNameMap.get(id) || id);

  const nextFullName =
    updates.fullName !== undefined ? String(updates.fullName).trim() : existing.full_name;
  const nextEmail =
    updates.email !== undefined ? String(updates.email).trim() : existing.email || '';
  const nextPhone =
    updates.phone !== undefined ? String(updates.phone).trim() : existing.phone || '';
  const nextDept =
    updates.department !== undefined ? String(updates.department).trim() : existing.department || '';

  await executeSql(
    `
    UPDATE users
    SET full_name = $2,
        email = $3,
        phone = $4,
        department = $5,
        role_key = $6,
        all_complexes = $7,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = $8
    WHERE id = $1;
    `,
    [
      targetId,
      nextFullName,
      nextEmail,
      nextPhone,
      nextDept,
      nextRoleKey,
      nextAllComplexes,
      actor.username || actor.roleKey || 'admin',
    ]
  );
  await replaceUserComplexScopes(targetId, validatedNextScope.ids, nextAllComplexes);

  const oldScopeLabel = existing.all_complexes ? 'همهٔ مجتمع‌ها' : oldComplexNames.join('، ') || 'بدون مجتمع';
  const newScopeLabel = nextAllComplexes
    ? 'همهٔ مجتمع‌ها'
    : validatedNextScope.names.join('، ') || 'بدون مجتمع';
  const actorLabel = actor.username || actor.roleKey || 'system';
  const batchId = buildAuditBatchId('user-update');

  const roleChanged = nextRoleKey !== existing.role_key;
  const primaryAction = roleChanged
    ? 'user_role_changed'
    : scopeChanged
      ? 'user_scope_changed'
      : 'user_updated';

  await recordAuditEvent({
    entity: 'users',
    entityId: String(targetId),
    action: primaryAction,
    actor,
    beforeJson: {
      username: existing.username,
      fullName: existing.full_name,
      roleKey: existing.role_key,
      allComplexes: Boolean(existing.all_complexes),
      complexIds: oldComplexIds,
      complexNames: oldComplexNames,
    },
    afterJson: {
      username: existing.username,
      fullName: nextFullName,
      roleKey: nextRoleKey,
      allComplexes: nextAllComplexes,
      complexIds: validatedNextScope.ids,
      complexNames: validatedNextScope.names,
    },
    reason: scopeChanged
      ? `تغییر دامنهٔ مجتمع‌های کاربر «${existing.username}» توسط «${actorLabel}» از [${oldScopeLabel}] به [${newScopeLabel}]`
      : null,
    origin: 'human',
    batchId,
  });

  if (roleChanged && scopeChanged) {
    await recordAuditEvent({
      entity: 'users',
      entityId: String(targetId),
      action: 'user_scope_changed',
      actor,
      beforeJson: {
        username: existing.username,
        allComplexes: Boolean(existing.all_complexes),
        complexIds: oldComplexIds,
        complexNames: oldComplexNames,
      },
      afterJson: {
        username: existing.username,
        allComplexes: nextAllComplexes,
        complexIds: validatedNextScope.ids,
        complexNames: validatedNextScope.names,
      },
      reason: `تغییر دامنهٔ مجتمع‌های کاربر «${existing.username}» توسط «${actorLabel}» از [${oldScopeLabel}] به [${newScopeLabel}]`,
      origin: 'human',
      batchId,
    });
  }

  const allUsers = await listUsersSafe();
  return allUsers.find((u) => u.id === targetId)!;
}

export async function setUserActiveStatus(
  targetId: number,
  isActive: boolean,
  actor: AuditActor
) {
  const rows = await executeSql<{
    id: number;
    username: string;
    role_key: string;
    is_active: boolean;
  }>(`SELECT id, username, role_key, is_active FROM users WHERE id = $1 LIMIT 1;`, [targetId]);
  if (rows.length === 0) {
    throw new AuthHttpError(404, 'USER_NOT_FOUND', 'کاربر مورد نظر یافت نشد.');
  }
  const target = rows[0];

  if (!isActive) {
    if (actor.userId === targetId) {
      throw new AuthHttpError(403, 'SELF_DEACTIVATE_FORBIDDEN', 'کاربر مجاز به غیرفعال‌کردن حساب خود نیست.');
    }
    if (target.role_key === 'admin' && target.is_active) {
      const adminCount = await countActiveAdmins();
      if (adminCount <= 1) {
        throw new AuthHttpError(
          409,
          'LAST_ADMIN_PROTECTED',
          'امکان غیرفعال‌سازی آخرین مدیر فعال سامانه وجود ندارد.'
        );
      }
    }
  }

  await executeSql(
    `
    UPDATE users
    SET is_active = $2,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = $3,
        failed_login_attempts = CASE WHEN $2 THEN 0 ELSE failed_login_attempts END,
        locked_until = CASE WHEN $2 THEN NULL ELSE locked_until END
    WHERE id = $1;
    `,
    [targetId, isActive, actor.username || actor.roleKey || 'admin']
  );

  if (!isActive) {
    await revokeAllUserSessions(targetId, 'user_deactivated');
  }

  await recordAuditEvent({
    entity: 'users',
    entityId: String(targetId),
    action: isActive ? 'user_activated' : 'user_deactivated',
    actor,
    beforeJson: { isActive: target.is_active },
    afterJson: { isActive },
    origin: 'human',
    batchId: buildAuditBatchId('user-status'),
  });

  const allUsers = await listUsersSafe();
  return allUsers.find((u) => u.id === targetId)!;
}

export async function resetUserPasswordByAdmin(
  targetId: number,
  newPassword: string,
  actor: AuditActor
) {
  const rows = await executeSql<{ id: number; username: string }>(
    `SELECT id, username FROM users WHERE id = $1 LIMIT 1;`,
    [targetId]
  );
  if (rows.length === 0) {
    throw new AuthHttpError(404, 'USER_NOT_FOUND', 'کاربر مورد نظر یافت نشد.');
  }
  const target = rows[0];

  const pwdCheck = validatePasswordPolicy(newPassword, target.username);
  if (!pwdCheck.valid) {
    throw new AuthHttpError(400, 'WEAK_PASSWORD', pwdCheck.errors.join(' '));
  }

  const passwordHash = await hashPasswordScrypt(newPassword);
  await executeSql(
    `
    UPDATE users
    SET password_hash = $2,
        must_change_password = TRUE,
        password_changed_at = CURRENT_TIMESTAMP,
        failed_login_attempts = 0,
        locked_until = NULL,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = $3
    WHERE id = $1;
    `,
    [targetId, passwordHash, actor.username || actor.roleKey || 'admin']
  );

  await revokeAllUserSessions(targetId, 'admin_password_reset');

  await recordAuditEvent({
    entity: 'users',
    entityId: String(targetId),
    action: 'password_reset',
    actor,
    afterJson: { mustChangePassword: true, sessionsRevoked: true },
    reason: 'بازنشانی رمز عبور توسط مدیر سامانه',
    origin: 'human',
    batchId: buildAuditBatchId('pwd-reset'),
  });
}

export async function changeOwnPassword(input: {
  userId: number;
  currentPassword: string;
  newPassword: string;
  currentTokenHash: string;
}) {
  const rows = await executeSql<{
    id: number;
    username: string;
    role_key: string;
    password_hash: string;
  }>(
    `SELECT id, username, role_key, password_hash FROM users WHERE id = $1 AND is_active = TRUE LIMIT 1;`,
    [input.userId]
  );
  if (rows.length === 0) {
    throw new AuthHttpError(404, 'USER_NOT_FOUND', 'کاربر یافت نشد.');
  }
  const user = rows[0];

  const currentMatch = await verifyPasswordScrypt(input.currentPassword, user.password_hash);
  if (!currentMatch) {
    throw new AuthHttpError(400, 'INVALID_CURRENT_PASSWORD', 'کلمه عبور فعلی نادرست است.');
  }

  if (input.currentPassword === input.newPassword) {
    throw new AuthHttpError(400, 'PASSWORD_REUSED', 'کلمه عبور جدید نباید با کلمه عبور فعلی یکسان باشد.');
  }

  const pwdCheck = validatePasswordPolicy(input.newPassword, user.username);
  if (!pwdCheck.valid) {
    throw new AuthHttpError(400, 'WEAK_PASSWORD', pwdCheck.errors.join(' '));
  }

  const newHash = await hashPasswordScrypt(input.newPassword);
  await executeSql(
    `
    UPDATE users
    SET password_hash = $2,
        must_change_password = FALSE,
        password_changed_at = CURRENT_TIMESTAMP,
        updated_at = CURRENT_TIMESTAMP,
        updated_by = $3
    WHERE id = $1;
    `,
    [user.id, newHash, user.username]
  );

  // Revoke all other sessions of this user while keeping current session active
  await revokeOtherUserSessions(user.id, input.currentTokenHash, 'password_changed');

  await recordAuditEvent({
    entity: 'users',
    entityId: String(user.id),
    action: 'password_changed',
    actor: { userId: user.id, username: user.username, roleKey: user.role_key },
    afterJson: { mustChangePassword: false, otherSessionsRevoked: true },
    origin: 'human',
    batchId: buildAuditBatchId('pwd-change'),
  });
}

export async function listRolesWithMatrix() {
  const roles = await executeSql<{
    id: number;
    key: string;
    title: string;
    description: string | null;
    is_system: boolean;
    created_at: string | Date;
  }>(`SELECT id, key, title, description, is_system, created_at FROM roles ORDER BY id ASC;`);

  const perms = await executeSql<{
    role_key: string;
    module_key: string;
    access_level: number;
  }>(`SELECT role_key, module_key, access_level FROM role_module_permissions;`);

  const permMap = new Map<string, RolePermissionMatrix>();
  for (const r of roles) {
    permMap.set(r.key, createEmptyMatrix());
  }
  for (const p of perms) {
    const m = permMap.get(p.role_key);
    if (m && MODULE_KEYS.includes(p.module_key as ModuleKey)) {
      m[p.module_key as ModuleKey] = Math.max(0, Math.min(4, Number(p.access_level))) as AccessLevel;
    }
  }

  return roles.map((r) => {
    const matrix = permMap.get(r.key) || createEmptyMatrix();
    return {
      id: r.id,
      key: r.key,
      title: r.title,
      description: r.description || '',
      isSystem: Boolean(r.is_system),
      modulePermissions: matrix,
      allowedTabs: computeAllowedTabsFromMatrix(matrix),
      permissions: [],
    };
  });
}

export async function updateRoleMatrix(
  roleKey: string,
  updates: { title?: string; description?: string; modulePermissions?: Partial<RolePermissionMatrix> },
  actor: AuditActor
) {
  const roleRows = await executeSql<{ key: string; title: string; description: string | null }>(
    `SELECT key, title, description FROM roles WHERE key = $1 LIMIT 1;`,
    [roleKey]
  );
  if (roleRows.length === 0) {
    throw new AuthHttpError(404, 'ROLE_NOT_FOUND', 'نقش مورد نظر یافت نشد.');
  }
  const role = roleRows[0];
  const beforeMatrix = await getRoleMatrixMap(roleKey);
  const nextMatrix: RolePermissionMatrix = { ...beforeMatrix };

  if (updates.modulePermissions && typeof updates.modulePermissions === 'object') {
    for (const [k, rawLvl] of Object.entries(updates.modulePermissions)) {
      if (!MODULE_KEYS.includes(k as ModuleKey)) {
        throw new AuthHttpError(400, 'INVALID_MODULE_KEY', `کلید ماژول نامعتبر است: ${k}`);
      }
      const lvl = Number(rawLvl);
      if (!Number.isInteger(lvl) || lvl < 0 || lvl > 4) {
        throw new AuthHttpError(400, 'INVALID_ACCESS_LEVEL', 'سطح دسترسی باید عددی بین ۰ تا ۴ باشد.');
      }
      nextMatrix[k as ModuleKey] = lvl as AccessLevel;
    }
  }

  // Prevent locking out admin role from user_management or audit_log
  if (roleKey === 'admin') {
    nextMatrix.user_management = 4;
    if (nextMatrix.audit_log < 1) nextMatrix.audit_log = 1;
  }

  for (const mKey of MODULE_KEYS) {
    await executeSql(
      `
      INSERT INTO role_module_permissions (role_key, module_key, access_level, updated_at, updated_by)
      VALUES ($1, $2, $3, CURRENT_TIMESTAMP, $4)
      ON CONFLICT (role_key, module_key) DO UPDATE
        SET access_level = EXCLUDED.access_level,
            updated_at = CURRENT_TIMESTAMP,
            updated_by = EXCLUDED.updated_by;
      `,
      [roleKey, mKey, nextMatrix[mKey], actor.username || actor.roleKey || 'admin']
    );
  }

  const nextTitle = updates.title !== undefined && updates.title.trim() ? updates.title.trim() : role.title;
  const nextDesc = updates.description !== undefined ? updates.description.trim() : role.description || '';
  const allowedTabs = computeAllowedTabsFromMatrix(nextMatrix);

  await executeSql(
    `UPDATE roles SET title = $2, description = $3, allowed_tabs = $4::jsonb WHERE key = $1;`,
    [roleKey, nextTitle, nextDesc, JSON.stringify(allowedTabs)]
  );

  await recordAuditEvent({
    entity: 'role_module_permissions',
    entityId: roleKey,
    action: 'permission_matrix_updated',
    actor,
    beforeJson: beforeMatrix,
    afterJson: nextMatrix,
    origin: 'human',
    batchId: buildAuditBatchId('matrix-update'),
  });

  const allRoles = await listRolesWithMatrix();
  return allRoles.find((r) => r.key === roleKey)!;
}

export function resolveEffectiveComplexScope(
  authCtx: AuthSessionContext | undefined,
  requestedComplexId?: string | null
): {
  allComplexes: boolean;
  allowedComplexIds: string[] | null;
  effectiveComplexId: string | null;
} {
  if (!authCtx) {
    throw new ForbiddenScopeError('نشست کاربری نامعتبر است.');
  }
  const cleanRequested =
    typeof requestedComplexId === 'string' && requestedComplexId.trim() && requestedComplexId.trim() !== 'all'
      ? requestedComplexId.trim()
      : null;

  if (authCtx.allComplexes) {
    return {
      allComplexes: true,
      allowedComplexIds: null,
      effectiveComplexId: cleanRequested,
    };
  }

  const allowed = authCtx.complexIds || [];
  if (cleanRequested && !allowed.includes(cleanRequested)) {
    throw new ForbiddenScopeError('شما مجوز مشاهده یا تغییر داده‌های این مجتمع را ندارید.');
  }

  return {
    allComplexes: false,
    allowedComplexIds: allowed,
    effectiveComplexId: cleanRequested,
  };
}

export function assertRecordInComplexScope(
  authCtx: AuthSessionContext | undefined,
  recordComplexId: string | null | undefined
): void {
  if (!authCtx) {
    throw new ForbiddenScopeError('نشست کاربری نامعتبر است.');
  }
  if (authCtx.allComplexes) return;
  const cid = String(recordComplexId || '').trim();
  if (!cid || !authCtx.complexIds.includes(cid)) {
    throw new ForbiddenScopeError('شما مجوز دسترسی به رکورد متعلق به مجتمع دیگر را ندارید.');
  }
}
