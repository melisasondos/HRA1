import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { describe, it } from 'node:test';
import {
  APP_ROOT_DIR,
  assertIsolatedTestDatabase,
  closeDbConnections,
  executeSql,
} from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import { seedDatabaseFromCompressedFiles } from '../db/seedRestore.ts';
import { fetchBiDataset } from './biService.ts';
import {
  applyOelEd6Migration,
  classifyProfileLimitRow,
  computeAdjustedLimit,
  computeNoiseLimitForShift,
  convertOelUnit,
  evaluateExposure,
  resolveMeasurement,
  rollbackOelEd6Migration,
  verifyOfficialOel,
} from './oelEd6Service.ts';

function randomTestPassword(): string {
  return `Tst#${crypto.randomBytes(6).toString('hex')}9a`;
}

async function waitForServerReady(baseUrl: string, timeoutMs = 45000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr: unknown;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/auth/setup-status`, { cache: 'no-store' });
      if (res.ok) return;
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Test server not ready in ${timeoutMs}ms: ${String(lastErr)}`);
}

async function apiJson(
  baseUrl: string,
  route: string,
  opts: { method?: string; token?: string; body?: unknown } = {}
): Promise<{ status: number; data: Record<string, unknown>; raw: string }> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.Authorization = `Bearer ${opts.token}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method || 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
  const raw = await res.text();
  let data: Record<string, unknown> = {};
  try {
    data = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
  } catch {
    data = {};
  }
  return { status: res.status, data, raw };
}

describe('OEL Edition 6 (1405) — Pure Logic, Isolation, DB Evaluation & RBAC', () => {
  it('routes every request in oelEd6ApiService.ts through shared apiFetch (zero raw fetch)', () => {
    const srcPath = path.join(APP_ROOT_DIR, 'src/services/oelEd6ApiService.ts');
    const source = fs.readFileSync(srcPath, 'utf8');
    assert.equal(/\bfetch\s*\(/.test(source), false, 'Raw fetch() must NOT appear in oelEd6ApiService.ts');
    assert.ok((source.match(/\bapiFetch\s*\(/g) || []).length >= 8);
  });

  it('converts ppm <-> mg/m³ using MW & 24.45 L/mol and rejects missing MW', () => {
    const nh3ToMg = convertOelUnit(25, 'ppm', 'mg/m3', 17.03);
    assert.equal(nh3ToMg.ok, true);
    assert.ok(nh3ToMg.value !== null && Math.abs(nh3ToMg.value - 17.4131) < 0.05);

    const nh3ToPpm = convertOelUnit(17.41, 'mg/m3', 'ppm', 17.03);
    assert.equal(nh3ToPpm.ok, true);
    assert.ok(nh3ToPpm.value !== null && Math.abs(nh3ToPpm.value - 25) < 0.1);

    const missingMw = convertOelUnit(25, 'ppm', 'mg/m3', null);
    assert.equal(missingMw.ok, false);
    assert.ok(missingMw.error?.includes('تبدیل واحد ممکن نیست'));
  });

  it('applies shift-year rules accurately (1403/1401 chem 12h, 1403 noise 3dB, 1396 none, unknown hours, STEL/ceiling unadjusted)', () => {
    // 1403 chemical 12h -> OEL * 8/12
    const c1403 = computeAdjustedLimit({
      baseLimit: 25,
      metric: 'TWA',
      agentClass: 'chemical',
      shiftHours: 12,
      dailyHoursSource: 'profile',
      sourceYear: 1403,
    });
    assert.equal(c1403.method, 'half_of_8h');
    assert.equal(c1403.ruleYear, 1403);
    assert.ok(c1403.adjustedLimit !== null && Math.abs(c1403.adjustedLimit - 16.6667) < 0.01);

    // 1401 chemical 12h -> same rule year 1401
    const c1401 = computeAdjustedLimit({
      baseLimit: 20,
      metric: 'TWA',
      agentClass: 'chemical',
      shiftHours: 12,
      dailyHoursSource: 'profile',
      sourceYear: 1401,
    });
    assert.equal(c1401.method, 'half_of_8h');
    assert.equal(c1401.ruleYear, 1401);

    // 1403 noise 12h -> 3 dB exchange rate (~83.24 -> 83, AL ~80.24 -> 80)
    const noise12 = computeNoiseLimitForShift(12);
    assert.ok(Math.abs(noise12.oelExact - 83.24) < 0.05);
    assert.equal(noise12.oelRounded, 83);
    assert.equal(noise12.alRounded, 80);

    const n1403 = computeAdjustedLimit({
      baseLimit: 85,
      metric: 'Leq',
      agentClass: 'noise',
      shiftHours: 12,
      dailyHoursSource: 'profile',
      sourceYear: 1403,
    });
    assert.equal(n1403.method, 'exchange_rate_3db');
    assert.equal(n1403.displayRoundedLimit, 83);

    // 1396 -> no adjustment
    const c1396 = computeAdjustedLimit({
      baseLimit: 25,
      metric: 'TWA',
      agentClass: 'chemical',
      shiftHours: 12,
      dailyHoursSource: 'profile',
      sourceYear: 1396,
    });
    assert.equal(c1396.method, 'none');
    assert.equal(c1396.adjustedLimit, 25);
    assert.ok(c1396.noteFa.includes('تعدیل شیفت ثبت نشده'));

    // Unknown/weekly_only hours -> no inference
    const unknown = computeAdjustedLimit({
      baseLimit: 25,
      metric: 'TWA',
      agentClass: 'chemical',
      shiftHours: null,
      dailyHoursSource: 'weekly_only',
      sourceYear: 1403,
    });
    assert.equal(unknown.method, 'unknown_hours');
    assert.equal(unknown.adjustedLimit, null);

    // STEL & Ceiling NEVER adjusted
    const stel = computeAdjustedLimit({
      baseLimit: 0.3,
      metric: 'STEL',
      agentClass: 'chemical',
      shiftHours: 12,
      dailyHoursSource: 'profile',
      sourceYear: 1403,
    });
    assert.equal(stel.method, 'not_applicable');
    assert.equal(stel.adjustedLimit, 0.3);

    const ceil = computeAdjustedLimit({
      baseLimit: 2,
      metric: 'ceiling',
      agentClass: 'chemical',
      shiftHours: 12,
      dailyHoursSource: 'profile',
      sourceYear: 1403,
    });
    assert.equal(ceil.method, 'not_applicable');
    assert.equal(ceil.adjustedLimit, 2);
  });

  it('classifies unverified profile limits (1187, 475, 950, 95) accurately', () => {
    assert.equal(classifyProfileLimitRow('1187PPM', 'ppm', true).issue, 'ppm_ge_100');
    assert.equal(classifyProfileLimitRow('475PPM', 'ppm', true).issue, 'ppm_ge_100');
    assert.equal(classifyProfileLimitRow('950PPM', 'ppm', true).issue, 'ppm_ge_100');
    assert.equal(classifyProfileLimitRow('0.02ppm', 'ppm', true).issue, 'multi_limit');
    assert.equal(classifyProfileLimitRow('مطلوب', 'ppm', false).issue, 'non_numeric');
    assert.equal(classifyProfileLimitRow('', 'ppm', false).issue, 'no_limit');
    assert.equal(classifyProfileLimitRow('10', '', false).issue, 'unitless');
  });

  it('verifies full DB lifecycle: migration, priority, draft exclusion, ceiling-only, censored, R/ER invariance, BI verified-only & rollback', async () => {
    const tmpPg = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-oel-ed6-test-'));
    const prevDir = process.env.PGLITE_DATA_DIR;
    process.env.PGLITE_DATA_DIR = tmpPg;
    try {
      assertIsolatedTestDatabase('oelEd6.test.ts');
      await closeDbConnections();
      await seedDatabaseFromCompressedFiles({
        seedDir: path.join(APP_ROOT_DIR, 'data/seed'),
        targetPgliteDir: tmpPg,
      });
      await initLocalPostgresDatabase();

      // Snapshot COHRA R/ER before migration
      const rfrBefore = await executeSql<{ cnt: string; sum_er: string }>(
        `SELECT COUNT(*)::text AS cnt, COALESCE(SUM(initial_er), 0)::text AS sum_er FROM risk_factor_results;`
      );

      // Run idempotent migration twice
      const testBatchId = 'oel-ed6-test-batch-1';
      const first = await applyOelEd6Migration({ batchId: testBatchId });
      assert.ok(first.shiftRulesSeeded === 4);
      assert.ok(first.ed5Seeded >= 10);
      assert.ok(first.ed6DraftSeeded >= 10);
      assert.ok(first.quarantineInserted > 0);
      const second = await applyOelEd6Migration({ batchId: testBatchId });
      assert.equal(second.shiftRulesSeeded, 0);
      assert.equal(second.ed6DraftSeeded, 0);

      // Verify NO row is auto-marked expert_verified
      const verifiedCountRows = await executeSql<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM oel_official WHERE status = 'expert_verified';`
      );
      assert.equal(Number(verifiedCountRows[0].cnt), 0);

      // Pick two existing complexes
      const complexes = await executeSql<{ id: string }>(`SELECT id FROM exposure_complexes ORDER BY id LIMIT 2;`);
      assert.ok(complexes.length >= 2);
      const complexA = complexes[0].id;
      const unitsA = await executeSql<{ id: string }>(
        `SELECT id FROM exposure_units WHERE complex_id = $1 ORDER BY id LIMIT 1;`,
        [complexA]
      );
      const unitA = unitsA[0]?.id || null;

      // Insert measurements across 1403, 1401, 1396 for chem_nh3
      await executeSql(
        `
        INSERT INTO exposure_measurement (
          agent_id, complex_id, unit_id, job_group, measurement_year, metric,
          value, censored_flag, value_unit, shift_hours, source_file, source_ref, import_batch_id
        ) VALUES
          ('chem_nh3', $1, NULL, '', 1396, 'TWA', 5, FALSE, 'ppm', 8, 'rep1396.csv', 'r1', $3),
          ('chem_nh3', $1, NULL, '', 1401, 'TWA', 10, FALSE, 'ppm', 12, 'rep1401.csv', 'r2', $3),
          ('chem_nh3', $1, NULL, '', 1403, 'TWA', 18, FALSE, 'ppm', 12, 'rep1403_c.csv', 'r3', $3),
          ('chem_nh3', $1, $2, 'unit_op', 1403, 'TWA', 20, FALSE, 'ppm', 12, 'rep1403_u.csv', 'r4', $3),
          ('chem_hcl', $1, NULL, '', 1403, 'TWA', 1, FALSE, 'ppm', 8, 'hcl1403.csv', 'r5', $3),
          ('chem_benzene', $1, NULL, '', 1403, 'TWA', NULL, TRUE, 'ppm', 8, 'bz1403.csv', 'r6', $3);
        `,
        [complexA, unitA, testBatchId]
      );
      await executeSql(
        `UPDATE exposure_measurement SET censored_below = 0.05 WHERE agent_id = 'chem_benzene' AND import_batch_id = $1;`,
        [testBatchId]
      );

      // Priority test: 1403 unit overrides 1403 complex
      const resUnit = await resolveMeasurement({
        agentId: 'chem_nh3',
        complexId: complexA,
        unitId: unitA,
      });
      assert.equal(resUnit.fallbackLevel, 0);
      assert.equal(resUnit.matchLevel, 'unit');
      assert.equal(resUnit.measurement?.value, 20);

      // Fallback test: none for unused agent
      const resNone = await resolveMeasurement({
        agentId: 'chem_acetone',
        complexId: complexA,
      });
      assert.equal(resNone.found, false);
      assert.equal(resNone.labelFa, 'بدون اندازه‌گیری رسمی');

      // Draft exclusion test: evaluating chem_nh3 while draft -> 'حد رسمی تأییدنشده' (never profile limit 1187!)
      const evalDraft = await evaluateExposure({
        agentId: 'chem_nh3',
        complexId: complexA,
        unitId: unitA,
      });
      assert.equal(evalDraft.status, 'حد رسمی تأییدنشده');
      assert.equal(evalDraft.ratio, null);

      // Admin CANNOT verify OEL
      const nh3Rows = await executeSql<{ id: number }>(
        `SELECT id FROM oel_official WHERE agent_id = 'chem_nh3' LIMIT 1;`
      );
      await assert.rejects(
        () => verifyOfficialOel(nh3Rows[0].id, 'expert_verified', 'admin attempt', { roleKey: 'admin', username: 'adm' }),
        /occupational_hygienist/
      );

      // BI export before verification -> 0 rows
      const biBefore = await fetchBiDataset('oel-official');
      assert.equal(biBefore.count, 0);

      // Verify NH3, HCl, Benzene as occupational_hygienist
      const hclRows = await executeSql<{ id: number }>(
        `SELECT id FROM oel_official WHERE agent_id = 'chem_hcl' LIMIT 1;`
      );
      const bzRows = await executeSql<{ id: number }>(
        `SELECT id FROM oel_official WHERE agent_id = 'chem_benzene' LIMIT 1;`
      );
      await verifyOfficialOel(nh3Rows[0].id, 'expert_verified', 'ok', { roleKey: 'occupational_hygienist', username: 'hyg', userId: 99 });
      await verifyOfficialOel(hclRows[0].id, 'expert_verified', 'ok', { roleKey: 'occupational_hygienist', username: 'hyg', userId: 99 });
      await verifyOfficialOel(bzRows[0].id, 'expert_verified', 'ok', { roleKey: 'occupational_hygienist', username: 'hyg', userId: 99 });

      // BI export now contains ONLY the 3 verified rows with oel_edition=6
      const biAfter = await fetchBiDataset('oel-official');
      assert.equal(biAfter.count, 3);
      assert.ok(biAfter.rows.every((r) => r.oel_edition === 6 && r.status === 'expert_verified'));

      // Evaluate verified NH3 12h 1403: base 25 -> adjusted 16.6667, value 20 -> ratio 1.2 -> بالاتر از حد
      const evalVerified = await evaluateExposure({
        agentId: 'chem_nh3',
        complexId: complexA,
        unitId: unitA,
      });
      assert.equal(evalVerified.oel_edition, 6);
      assert.equal(evalVerified.status, 'بالاتر از حد');
      assert.equal(evalVerified.exposure_year, 1403);
      assert.equal(evalVerified.shift_rule_year, 1403);
      assert.ok(evalVerified.adjusted_limit !== null && Math.abs(evalVerified.adjusted_limit - 16.6667) < 0.01);

      // Ceiling-only factor vs TWA -> 'شاخص ناهمخوان با نوع حد'
      const evalCeiling = await evaluateExposure({
        agentId: 'chem_hcl',
        complexId: complexA,
      });
      assert.equal(evalCeiling.status, 'شاخص ناهمخوان با نوع حد');

      // Censored value -> never converted to numeric
      const evalCensored = await evaluateExposure({
        agentId: 'chem_benzene',
        complexId: complexA,
      });
      assert.equal(evalCensored.censored_flag, true);
      assert.equal(evalCensored.ratio, null);
      assert.equal(evalCensored.status, 'کمتر از حد تشخیص (censored)');

      // COHRA R/ER completely unchanged
      const rfrAfter = await executeSql<{ cnt: string; sum_er: string }>(
        `SELECT COUNT(*)::text AS cnt, COALESCE(SUM(initial_er), 0)::text AS sum_er FROM risk_factor_results;`
      );
      assert.equal(rfrAfter[0].cnt, rfrBefore[0].cnt);
      assert.equal(rfrAfter[0].sum_er, rfrBefore[0].sum_er);

      // Rollback removes batch drafts/quarantine/measurements/mappings while keeping expert_verified rows
      const rb = await rollbackOelEd6Migration(testBatchId);
      assert.ok(rb.deletedQuarantine > 0);
      assert.ok(rb.deletedMeasurements === 6);
      assert.ok(rb.deletedEd6Drafts >= 7);

      const remainingVerified = await executeSql<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM oel_official WHERE status = 'expert_verified';`
      );
      assert.equal(Number(remainingVerified[0].cnt), 3);
    } finally {
      await closeDbConnections();
      if (prevDir === undefined) delete process.env.PGLITE_DATA_DIR;
      else process.env.PGLITE_DATA_DIR = prevDir;
      fs.rmSync(tmpPg, { recursive: true, force: true });
    }
  });

  it('enforces real HTTP RBAC: admin blocked from /verify, hygienist allowed, unit_supervisor complex-scoped, auditor read-only', async () => {
    const tmpPg = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-oel-ed6-http-'));
    const port = 3900 + Math.floor(Math.random() * 250);
    const baseUrl = `http://127.0.0.1:${port}`;
    let child: ChildProcess | null = null;

    try {
      child = spawn('node', ['dist-server/server.mjs'], {
        cwd: APP_ROOT_DIR,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          PORT: String(port),
          PGLITE_DATA_DIR: tmpPg,
          PETROHRA_DEV_DEFAULT_ADMIN: 'false',
        },
        stdio: ['ignore', 'pipe', 'pipe'],
      });
      await waitForServerReady(baseUrl, 45000);

      // Unauthenticated -> 401
      const unauth = await apiJson(baseUrl, '/api/oel/official');
      assert.equal(unauth.status, 401);

      // Bootstrap admin
      const admUser = `adm_${crypto.randomBytes(3).toString('hex')}`;
      const admPass = randomTestPassword();
      const boot = await apiJson(baseUrl, '/api/auth/bootstrap-admin', {
        method: 'POST',
        body: { username: admUser, password: admPass, fullName: 'ادمین آزمون OEL' },
      });
      assert.equal(boot.status, 201);
      const adminToken = String(boot.data.token || '');

      // Admin can CREATE draft OEL row
      const created = await apiJson(baseUrl, '/api/oel/official', {
        method: 'POST',
        token: adminToken,
        body: {
          agentId: 'chem_nh3',
          nameFa: 'آمونیاک',
          twa8hValue: 25,
          twa8hUnit: 'ppm',
          mw: 17.03,
        },
      });
      assert.equal(created.status, 201);
      const oelId = Number(created.data.id);
      assert.ok(oelId > 0);
      assert.equal(created.data.status, 'draft');

      // Admin CANNOT verify (403!)
      const adminVerify = await apiJson(baseUrl, `/api/oel/official/${oelId}/verify`, {
        method: 'POST',
        token: adminToken,
        body: { decision: 'expert_verified' },
      });
      assert.equal(adminVerify.status, 403);

      // Fetch two real active complexes for scoping test
      const complexesRes = await apiJson(baseUrl, '/api/users/complex-options', { token: adminToken });
      const complexes = ((complexesRes.data.complexes as Array<{ id: string }> | undefined) || []);
      assert.ok(complexes.length >= 2, `Expected >=2 active complexes, got: ${complexesRes.raw}`);
      const compA = complexes[0].id;
      const compB = complexes[1].id;

      // Create occupational_hygienist user
      const hygUser = `hyg_${crypto.randomBytes(3).toString('hex')}`;
      const hygPass = randomTestPassword();
      const hygCreate = await apiJson(baseUrl, '/api/users', {
        method: 'POST',
        token: adminToken,
        body: {
          username: hygUser,
          fullName: 'کارشناس بهداشت حرفه‌ای',
          roleKey: 'occupational_hygienist',
          allComplexes: true,
          password: hygPass,
          mustChangePassword: false,
        },
      });
      assert.equal(hygCreate.status, 201, hygCreate.raw);
      const hygLogin = await apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username: hygUser, password: hygPass },
      });
      assert.equal(hygLogin.status, 200);
      const hygToken = String(hygLogin.data.token || '');
      const hygChg = await apiJson(baseUrl, '/api/auth/change-password', {
        method: 'POST',
        token: hygToken,
        body: { currentPassword: hygPass, newPassword: randomTestPassword() },
      });
      assert.equal(hygChg.status, 200, hygChg.raw);

      // Hygienist CAN verify (200!)
      const hygVerify = await apiJson(baseUrl, `/api/oel/official/${oelId}/verify`, {
        method: 'POST',
        token: hygToken,
        body: { decision: 'expert_verified', note: 'تأیید کارشناسی' },
      });
      assert.equal(hygVerify.status, 200, hygVerify.raw);
      assert.equal(hygVerify.data.status, 'expert_verified');

      // Create unit_supervisor scoped to compA ONLY
      const supUser = `sup_${crypto.randomBytes(3).toString('hex')}`;
      const supPass = randomTestPassword();
      const supCreate = await apiJson(baseUrl, '/api/users', {
        method: 'POST',
        token: adminToken,
        body: {
          username: supUser,
          fullName: 'سرپرست واحد آزمون',
          roleKey: 'unit_supervisor',
          allComplexes: false,
          complexIds: [compA],
          password: supPass,
          mustChangePassword: false,
        },
      });
      assert.equal(supCreate.status, 201, supCreate.raw);
      const supLogin = await apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username: supUser, password: supPass },
      });
      const supToken = String(supLogin.data.token || '');
      const supChg = await apiJson(baseUrl, '/api/auth/change-password', {
        method: 'POST',
        token: supToken,
        body: { currentPassword: supPass, newPassword: randomTestPassword() },
      });
      assert.equal(supChg.status, 200, supChg.raw);

      // Scoped supervisor allowed for compA, BLOCKED (403) for compB
      const allowRes = await apiJson(
        baseUrl,
        `/api/exposure/resolve?agent_id=chem_nh3&complex_id=${encodeURIComponent(compA)}`,
        { token: supToken }
      );
      assert.equal(allowRes.status, 200);
      const denyRes = await apiJson(
        baseUrl,
        `/api/exposure/resolve?agent_id=chem_nh3&complex_id=${encodeURIComponent(compB)}`,
        { token: supToken }
      );
      assert.equal(denyRes.status, 403);

      // Auditor read-only check
      const audUser = `aud_${crypto.randomBytes(3).toString('hex')}`;
      const audPass = randomTestPassword();
      const audCreate = await apiJson(baseUrl, '/api/users', {
        method: 'POST',
        token: adminToken,
        body: {
          username: audUser,
          fullName: 'ممیز آزمون',
          roleKey: 'auditor',
          allComplexes: true,
          password: audPass,
          mustChangePassword: false,
        },
      });
      assert.equal(audCreate.status, 201, audCreate.raw);
      const audLogin = await apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username: audUser, password: audPass },
      });
      const audToken = String(audLogin.data.token || '');
      const audChg = await apiJson(baseUrl, '/api/auth/change-password', {
        method: 'POST',
        token: audToken,
        body: { currentPassword: audPass, newPassword: randomTestPassword() },
      });
      assert.equal(audChg.status, 200, audChg.raw);

      assert.equal((await apiJson(baseUrl, '/api/oel/official', { token: audToken })).status, 200);
      assert.equal(
        (await apiJson(baseUrl, '/api/oel/official', { method: 'POST', token: audToken, body: { nameFa: 'X', twa8hValue: 1, twa8hUnit: 'ppm' } })).status,
        403
      );
    } finally {
      if (child && !child.killed) {
        child.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 500));
      }
      fs.rmSync(tmpPg, { recursive: true, force: true });
    }
  });
});
