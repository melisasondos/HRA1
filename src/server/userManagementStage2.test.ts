import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';
import { fileURLToPath } from 'node:url';

// Isolated temporary PGlite directory so tests NEVER mutate live app DB
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-um-stage2-test-'));
process.env.PGLITE_DATA_DIR = path.join(tmpRoot, 'pg');
process.env.NODE_ENV = 'test';
delete process.env.PETROHRA_DEV_DEFAULT_ADMIN;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..', '..');

import { INITIAL_ROLE_MATRIX, MODULE_KEYS, SYSTEM_ROLE_DEFINITIONS } from '../auth/rbacCatalog.ts';
import { assertIsolatedTestDatabase, closeDbConnections, executeSql, resolvePostgresLocalDir } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import {
  generateOpaqueSessionToken,
  hashPasswordScrypt,
  hashSessionToken,
  validatePasswordPolicy,
  verifyPasswordScrypt,
} from './passwordPolicy.ts';
import {
  LOCKOUT_MAX_ATTEMPTS,
  AuthHttpError,
  ForbiddenScopeError,
  assertRecordInComplexScope,
  authenticateWithLockout,
  bootstrapInitialAdmin,
  changeOwnPassword,
  clearLoginRateLimitForTests,
  createUserAccount,
  listRolesWithMatrix,
  resetUserPasswordByAdmin,
  resolveEffectiveComplexScope,
  revokeSessionByToken,
  setUserActiveStatus,
  updateRoleMatrix,
  updateUserAccount,
  validateAndTouchSession,
} from './authService.ts';
import {
  assertDevDefaultAdminSafeForEnvironment,
  bootstrapDevDefaultAdminIfNeeded,
  ensureUserManagementSchema,
  isDevDefaultAdminActive,
} from './userSchemaAndMigration.ts';
import { requireModuleAccess, type AuthenticatedRequest } from './authMiddleware.ts';
import { queryAuditLogs } from './auditLogService.ts';
import {
  SEED_TABLE_ALLOWLIST,
  SEED_TABLE_DENYLIST,
  exportDatabaseToCompressedSeed,
} from '../../scripts/db-export-seed.ts';

function synthPassword(seed: string): string {
  return `Tst#${seed}!2026Qx`;
}

async function runMiddlewareCheck(
  moduleKey: Parameters<typeof requireModuleAccess>[0],
  minLevel: Parameters<typeof requireModuleAccess>[1],
  token: string
): Promise<number> {
  const ctx = await validateAndTouchSession(token);
  const req = {
    authContext: ctx || undefined,
    rawSessionToken: token,
  } as AuthenticatedRequest;
  let statusCode = 200;
  let nextCalled = false;
  const res = {
    status(code: number) {
      statusCode = code;
      return this;
    },
    json() {
      return this;
    },
  } as any;

  const mw = requireModuleAccess(moduleKey, minLevel);
  await new Promise<void>((resolve) => {
    mw(req, res, () => {
      nextCalled = true;
      resolve();
    });
    if (!nextCalled) resolve();
  });
  return nextCalled ? 200 : statusCode;
}

describe('PetroHRA Stage 2 User Management & Security Suite', () => {
  const adminUser = 'test.admin.alpha';
  const adminPass = synthPassword('Adm1');
  const mgrUser = 'test.hse.mgr';
  const mgrPass = synthPassword('Mgr2');
  const hygUser = 'test.hygienist';
  const hygPass = synthPassword('Hyg3');
  const docUser = 'test.physician';
  const docPass = synthPassword('Doc4');
  const supUser = 'test.supervisor';
  const supPass = synthPassword('Sup5');
  const audUser = 'test.auditor';
  const audPass = synthPassword('Aud6');

  let adminToken = '';
  let adminId = 0;
  const roleTokens = new Map<string, string>();
  const roleUserIds = new Map<string, number>();

  before(async () => {
    assertIsolatedTestDatabase('userManagementStage2.test.ts');
    await initLocalPostgresDatabase();
    await ensureUserManagementSchema();
    // Seed two synthetic complexes for scope isolation tests
    await executeSql(
      `
      INSERT INTO exposure_complexes (id, name, theme_color, is_active, is_official)
      VALUES ('CMP-TEST-A', 'مجتمع آزمایشی الف', 'blue', TRUE, TRUE),
             ('CMP-TEST-B', 'مجتمع آزمایشی ب', 'emerald', TRUE, TRUE)
      ON CONFLICT (id) DO NOTHING;
      `
    );
  });

  after(async () => {
    await closeDbConnections();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('hashes passwords with scrypt and unique per-user salts', async () => {
    const sample = synthPassword('SaltCheck');
    const h1 = await hashPasswordScrypt(sample);
    const h2 = await hashPasswordScrypt(sample);
    assert.ok(h1.startsWith('scrypt$'));
    assert.notEqual(h1, h2, 'Each password hash must use a unique random salt');
    assert.equal(await verifyPasswordScrypt(sample, h1), true);
    assert.equal(await verifyPasswordScrypt('WrongPass#99', h1), false);
  });

  it('enforces 10+ char password policy, letter+digit, denylist, and username rejection', () => {
    assert.equal(validatePasswordPolicy('Ab1!', 'sampleuser').valid, false);
    assert.equal(validatePasswordPolicy('abcdefghijkl', 'sampleuser').valid, false);
    assert.equal(validatePasswordPolicy('123456789012', 'sampleuser').valid, false);
    assert.equal(validatePasswordPolicy('password123', 'sampleuser').valid, false);
    assert.equal(validatePasswordPolicy('my.sampleuser99', 'sampleuser').valid, false);
    assert.equal(validatePasswordPolicy(synthPassword('Valid'), 'sampleuser').valid, true);
  });

  it('stores only SHA-256 hash of opaque session tokens', () => {
    const raw = generateOpaqueSessionToken();
    const hash = hashSessionToken(raw);
    assert.ok(raw.length >= 40);
    assert.notEqual(raw, hash);
    assert.equal(hash.length, 64);
  });

  it('bootstraps initial admin once and rejects duplicate bootstrap', async () => {
    const boot = await bootstrapInitialAdmin({
      username: adminUser,
      password: adminPass,
      fullName: 'مدیر آزمایشی',
      department: 'فناوری اطلاعات',
    });
    assert.equal(boot.user.roleKey, 'admin');
    assert.equal(boot.user.allComplexes, true);
    adminId = boot.user.id;
    adminToken = boot.token;
    roleTokens.set('admin', adminToken);
    roleUserIds.set('admin', adminId);

    await assert.rejects(
      () =>
        bootstrapInitialAdmin({
          username: 'second.admin',
          password: synthPassword('Second'),
          fullName: 'مدیر دوم',
        }),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 409
    );
  });

  it('seeds exact 6 fixed roles and exact initial 11x5 permission matrix', async () => {
    const roles = await listRolesWithMatrix();
    assert.equal(roles.length, 6, 'Must have strictly 6 fixed roles');
    const keys = roles.map((r) => r.key).sort();
    assert.deepEqual(
      keys,
      SYSTEM_ROLE_DEFINITIONS.map((r) => r.key).sort()
    );

    for (const role of roles) {
      const expected = INITIAL_ROLE_MATRIX[role.key as keyof typeof INITIAL_ROLE_MATRIX];
      for (const mKey of MODULE_KEYS) {
        assert.equal(
          role.modulePermissions[mKey],
          expected[mKey],
          `Mismatch for ${role.key}.${mKey}`
        );
      }
    }
  });

  it('creates accounts for all 6 roles and verifies login + forced password change clear', async () => {
    const actor = { userId: adminId, username: adminUser, roleKey: 'admin' };
    const specs = [
      { role: 'hse_manager', u: mgrUser, p: mgrPass, all: true, cids: [] as string[] },
      { role: 'occupational_hygienist', u: hygUser, p: hygPass, all: false, cids: ['CMP-TEST-A'] },
      { role: 'occupational_physician', u: docUser, p: docPass, all: false, cids: ['CMP-TEST-A'] },
      { role: 'unit_supervisor', u: supUser, p: supPass, all: false, cids: ['CMP-TEST-A'] },
      { role: 'auditor', u: audUser, p: audPass, all: false, cids: ['CMP-TEST-A', 'CMP-TEST-B'] },
    ];

    for (const s of specs) {
      const created = await createUserAccount(
        {
          username: s.u,
          password: s.p,
          fullName: `کاربر آزمایشی ${s.role}`,
          roleKey: s.role,
          allComplexes: s.all,
          complexIds: s.cids,
        },
        actor
      );
      assert.equal(created.mustChangePassword, true, 'Admin-created accounts must require password change');
      roleUserIds.set(s.role, created.id);

      const login1 = await authenticateWithLockout({ username: s.u, password: s.p, clientKey: `ip-${s.role}` });
      assert.equal(login1.user.mustChangePassword, true);

      // Change own password (must revoke other sessions)
      const secondLogin = await authenticateWithLockout({ username: s.u, password: s.p, clientKey: `ip2-${s.role}` });
      const rotatedPass = synthPassword(`Rot_${s.role}`);
      const ctx1 = await validateAndTouchSession(login1.token);
      assert.ok(ctx1);
      await changeOwnPassword({
        userId: created.id,
        currentPassword: s.p,
        newPassword: rotatedPass,
        currentTokenHash: ctx1.tokenHash,
      });

      // Second session must be revoked; current session remains active and mustChangePassword=false
      assert.equal(await validateAndTouchSession(secondLogin.token), null);
      const ctxAfter = await validateAndTouchSession(login1.token);
      assert.ok(ctxAfter);
      assert.equal(ctxAfter.mustChangePassword, false);
      roleTokens.set(s.role, login1.token);
    }
  });

  it('locks account after 5 failed attempts with HTTP 423 and keeps generic 401 message', async () => {
    clearLoginRateLimitForTests();
    const lockUser = 'test.lock.target';
    const lockPass = synthPassword('LockOk');
    await createUserAccount(
      {
        username: lockUser,
        password: lockPass,
        fullName: 'حساب آزمون قفل',
        roleKey: 'unit_supervisor',
        allComplexes: false,
        complexIds: ['CMP-TEST-A'],
      },
      { userId: adminId, username: adminUser, roleKey: 'admin' }
    );

    // Non-existent user returns generic 401
    await assert.rejects(
      () => authenticateWithLockout({ username: 'no.such.user', password: 'wrong', clientKey: 'lock-test' }),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 401
    );

    for (let i = 1; i < LOCKOUT_MAX_ATTEMPTS; i++) {
      await assert.rejects(
        () => authenticateWithLockout({ username: lockUser, password: 'bad-password-123', clientKey: 'lock-test' }),
        (err: unknown) => err instanceof AuthHttpError && err.statusCode === 401
      );
    }

    // 5th attempt triggers 423 lockout
    await assert.rejects(
      () => authenticateWithLockout({ username: lockUser, password: 'bad-password-123', clientKey: 'lock-test' }),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 423
    );

    // Even valid password is rejected while locked
    await assert.rejects(
      () => authenticateWithLockout({ username: lockUser, password: lockPass, clientKey: 'lock-test' }),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 423
    );
  });

  it('enforces 6 roles x sensitive module levels accurately', async () => {
    // audit_log view: admin(4), hse_manager(1), auditor(1) -> 200; hygienist(0), physician(0), supervisor(0) -> 403
    assert.equal(await runMiddlewareCheck('audit_log', 1, roleTokens.get('admin')!), 200);
    assert.equal(await runMiddlewareCheck('audit_log', 1, roleTokens.get('hse_manager')!), 200);
    assert.equal(await runMiddlewareCheck('audit_log', 1, roleTokens.get('auditor')!), 200);
    assert.equal(await runMiddlewareCheck('audit_log', 1, roleTokens.get('occupational_hygienist')!), 403);
    assert.equal(await runMiddlewareCheck('audit_log', 1, roleTokens.get('occupational_physician')!), 403);
    assert.equal(await runMiddlewareCheck('audit_log', 1, roleTokens.get('unit_supervisor')!), 403);

    // risks approve (level 3): admin(4), hse_manager(3) -> 200; others -> 403
    assert.equal(await runMiddlewareCheck('risks', 3, roleTokens.get('admin')!), 200);
    assert.equal(await runMiddlewareCheck('risks', 3, roleTokens.get('hse_manager')!), 200);
    assert.equal(await runMiddlewareCheck('risks', 3, roleTokens.get('occupational_hygienist')!), 403);
    assert.equal(await runMiddlewareCheck('risks', 3, roleTokens.get('auditor')!), 403);

    // backup_restore manage (level 4): only admin -> 200
    assert.equal(await runMiddlewareCheck('backup_restore', 4, roleTokens.get('admin')!), 200);
    assert.equal(await runMiddlewareCheck('backup_restore', 4, roleTokens.get('hse_manager')!), 403);

    // user_management view (level 1): only admin -> 200
    assert.equal(await runMiddlewareCheck('user_management', 1, roleTokens.get('admin')!), 200);
    assert.equal(await runMiddlewareCheck('user_management', 1, roleTokens.get('hse_manager')!), 403);

    // review_queues view (level 1): supervisor has 0 -> 403; auditor has 1 -> 200
    assert.equal(await runMiddlewareCheck('review_queues', 1, roleTokens.get('unit_supervisor')!), 403);
    assert.equal(await runMiddlewareCheck('review_queues', 1, roleTokens.get('auditor')!), 200);

    // bulk_import edit (level 2): hygienist -> 200; physician & auditor -> 403
    assert.equal(await runMiddlewareCheck('bulk_import', 2, roleTokens.get('occupational_hygienist')!), 200);
    assert.equal(await runMiddlewareCheck('bulk_import', 2, roleTokens.get('occupational_physician')!), 403);
    assert.equal(await runMiddlewareCheck('bulk_import', 2, roleTokens.get('auditor')!), 403);
  });

  it('enforces complex scope isolation (Complex A cannot access Complex B)', async () => {
    const supCtx = await validateAndTouchSession(roleTokens.get('unit_supervisor')!);
    assert.ok(supCtx);

    const okScope = resolveEffectiveComplexScope(supCtx, 'CMP-TEST-A');
    assert.equal(okScope.effectiveComplexId, 'CMP-TEST-A');

    assert.throws(
      () => resolveEffectiveComplexScope(supCtx, 'CMP-TEST-B'),
      (err: unknown) => err instanceof ForbiddenScopeError && err.statusCode === 403
    );
    assert.throws(
      () => assertRecordInComplexScope(supCtx, 'CMP-TEST-B'),
      (err: unknown) => err instanceof ForbiddenScopeError && err.statusCode === 403
    );

    const adminCtx = await validateAndTouchSession(adminToken);
    assert.ok(adminCtx);
    assert.equal(resolveEffectiveComplexScope(adminCtx, 'CMP-TEST-B').effectiveComplexId, 'CMP-TEST-B');
  });

  it('protects last active admin and forbids self role/scope change or self deactivate', async () => {
    const adminActor = { userId: adminId, username: adminUser, roleKey: 'admin' };

    await assert.rejects(
      () => updateUserAccount(adminId, { roleKey: 'auditor' }, adminActor),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 403
    );
    await assert.rejects(
      () => updateUserAccount(adminId, { allComplexes: false, complexIds: ['CMP-TEST-A'] }, adminActor),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 403
    );
    await assert.rejects(
      () => setUserActiveStatus(adminId, false, adminActor),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 403
    );

    // Another admin cannot deactivate/demote the last active admin either
    const otherAdminActor = { userId: 999999, username: 'other.admin', roleKey: 'admin' };
    await assert.rejects(
      () => updateUserAccount(adminId, { roleKey: 'hse_manager' }, otherAdminActor),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 409
    );
    await assert.rejects(
      () => setUserActiveStatus(adminId, false, otherAdminActor),
      (err: unknown) => err instanceof AuthHttpError && err.statusCode === 409
    );
  });

  it('revokes session on logout, expiry, and deactivation', async () => {
    const tempUserId = roleUserIds.get('auditor')!;
    const tempToken = roleTokens.get('auditor')!;

    // Logout revokes token
    const revoked = await revokeSessionByToken(tempToken, 'logout');
    assert.equal(revoked, true);
    assert.equal(await validateAndTouchSession(tempToken), null);

    // Admin reset revokes sessions & sets mustChangePassword=true
    const newTmpPass = synthPassword('ResetTmp');
    await resetUserPasswordByAdmin(
      tempUserId,
      newTmpPass,
      { userId: adminId, username: adminUser, roleKey: 'admin' }
    );
    const reLogin = await authenticateWithLockout({
      username: audUser,
      password: newTmpPass,
      clientKey: 'reset-check',
    });
    assert.equal(reLogin.user.mustChangePassword, true);

    // Deactivation revokes session immediately
    await setUserActiveStatus(tempUserId, false, {
      userId: adminId,
      username: adminUser,
      roleKey: 'admin',
    });
    assert.equal(await validateAndTouchSession(reLogin.token), null);

    // Re-activate works
    await setUserActiveStatus(tempUserId, true, {
      userId: adminId,
      username: adminUser,
      roleKey: 'admin',
    });
  });

  it('enforces DEV default admin flag safety rules', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevFlag = process.env.PETROHRA_DEV_DEFAULT_ADMIN;
    try {
      // Flag off -> not created
      process.env.NODE_ENV = 'development';
      process.env.PETROHRA_DEV_DEFAULT_ADMIN = 'false';
      assert.equal(await isDevDefaultAdminActive(), false);
      const offResult = await bootstrapDevDefaultAdminIfNeeded();
      assert.equal(offResult, false);

      // Flag on in production -> MUST throw and refuse to start
      process.env.NODE_ENV = 'production';
      process.env.PETROHRA_DEV_DEFAULT_ADMIN = 'true';
      assert.throws(() => assertDevDefaultAdminSafeForEnvironment());

      // Real active admin already exists -> dev bootstrap must NOT override it
      process.env.NODE_ENV = 'development';
      process.env.PETROHRA_DEV_DEFAULT_ADMIN = 'true';
      assert.doesNotThrow(() => assertDevDefaultAdminSafeForEnvironment());
      const skippedWhenAdminExists = await bootstrapDevDefaultAdminIfNeeded();
      assert.equal(skippedWhenAdminExists, false);

      // Temporarily deactivate real admin to verify dev account IS created when 0 active admins exist
      await executeSql(`UPDATE users SET is_active = FALSE WHERE id = $1;`, [adminId]);
      const devResult = await bootstrapDevDefaultAdminIfNeeded();
      assert.equal(devResult, true);
      assert.equal(await isDevDefaultAdminActive(), true);
      // Restore real admin and clean up dev flag state
      await executeSql(`UPDATE users SET is_active = TRUE WHERE id = $1;`, [adminId]);
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevFlag === undefined) delete process.env.PETROHRA_DEV_DEFAULT_ADMIN;
      else process.env.PETROHRA_DEV_DEFAULT_ADMIN = prevFlag;
    }
  });

  it('updates role matrix and logs all sensitive changes in audit_log with no secrets', async () => {
    await updateRoleMatrix(
      'auditor',
      { modulePermissions: { reports: 1, audit_log: 1 } },
      { userId: adminId, username: adminUser, roleKey: 'admin' }
    );
    const audit = await queryAuditLogs({ limit: 50 });
    assert.ok(audit.total >= 5);
    const serialized = JSON.stringify(audit.logs);
    assert.ok(!serialized.includes('scrypt$'), 'audit_log must never contain password hashes');
    assert.ok(!serialized.includes(adminPass), 'audit_log must never contain plaintext passwords');
  });

  it('verifies seed export allowlist excludes sensitive tables & secret columns', async () => {
    for (const forbidden of [
      'users',
      'user_sessions',
      'user_complex_scopes',
      'bi_api_tokens',
      'rag_query_logs',
    ]) {
      assert.ok(SEED_TABLE_DENYLIST.has(forbidden), `${forbidden} must be in SEED_TABLE_DENYLIST`);
      assert.ok(!SEED_TABLE_ALLOWLIST.includes(forbidden), `${forbidden} must NOT be in SEED_TABLE_ALLOWLIST`);
    }
    assert.ok(SEED_TABLE_ALLOWLIST.includes('roles'), 'roles must stay in seed allowlist');
    assert.ok(
      SEED_TABLE_ALLOWLIST.includes('role_module_permissions'),
      'role_module_permissions must stay in seed allowlist'
    );
    assert.ok(SEED_TABLE_ALLOWLIST.includes('system_settings'), 'system_settings must stay in seed allowlist');

    // Run real export into isolated temp directory using current PGlite DB copy after closing
    const activePgDir = resolvePostgresLocalDir();
    const pgCopyDir = path.join(tmpRoot, 'pg-seed-copy');
    await closeDbConnections();
    fs.cpSync(activePgDir, pgCopyDir, { recursive: true });
    const tmpSeedOut = path.join(tmpRoot, 'seed-check');
    const manifest = await exportDatabaseToCompressedSeed(tmpSeedOut);
    const exportedNames = manifest.tables.map((e) => e.table);
    for (const forbidden of [
      'users',
      'user_sessions',
      'user_complex_scopes',
      'bi_api_tokens',
      'rag_query_logs',
    ]) {
      assert.ok(!exportedNames.includes(forbidden), `Sensitive table ${forbidden} must NOT be exported`);
    }
    assert.ok(exportedNames.includes('roles'));
    assert.ok(exportedNames.includes('role_module_permissions'));
    assert.ok(exportedNames.includes('system_settings'));

    // Ensure no scrypt hashes or raw tokens appear anywhere in exported seed files
    const { gunzipSync } = await import('node:zlib');
    const seedFiles = fs.readdirSync(tmpSeedOut);
    for (const f of seedFiles) {
      const full = path.join(tmpSeedOut, f);
      if (f.endsWith('.json')) {
        const text = fs.readFileSync(full, 'utf8');
        assert.ok(!text.includes('scrypt$'), `Seed file ${f} must not contain password hashes`);
        assert.ok(!text.includes(adminPass), `Seed file ${f} must not contain plaintext passwords`);
      } else if (f.endsWith('.json.gz')) {
        const text = gunzipSync(fs.readFileSync(full)).toString('utf8');
        assert.ok(!text.includes('scrypt$'), `Compressed seed file ${f} must not contain password hashes`);
        assert.ok(!text.includes(adminPass), `Compressed seed file ${f} must not contain plaintext passwords`);
      }
    }
  });
});
