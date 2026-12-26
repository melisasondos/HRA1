import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, type ChildProcess } from 'node:child_process';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { APP_ROOT_DIR } from '../db/index.ts';
import { INITIAL_ROLE_MATRIX } from '../auth/rbacCatalog.ts';
import {
  AgentCatalogApiError,
  FORBIDDEN_ACCESS_FA_MESSAGE,
  SESSION_EXPIRED_FA_MESSAGE,
} from '../services/agentCatalogApiService.ts';
import {
  AgentCatalogErrorPanel,
  classifyCatalogLoadError,
} from '../components/HarmfulAgentsRegistryView.tsx';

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
  throw new Error(`Test server did not become ready in ${timeoutMs}ms: ${String(lastErr)}`);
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

describe('Agent Catalog Auth, RBAC (401/403), and Persian Error UI', () => {
  it('routes every request in agentCatalogApiService.ts through shared apiFetch (zero raw fetch)', () => {
    const srcPath = path.join(APP_ROOT_DIR, 'src/services/agentCatalogApiService.ts');
    const source = fs.readFileSync(srcPath, 'utf8');
    assert.equal(/\bfetch\s*\(/.test(source), false, 'Raw fetch() must NOT be used in agentCatalogApiService.ts');
    assert.equal((source.match(/\bapiFetch\s*\(/g) || []).length, 6);
  });

  it('renders clear Persian error UI for 401 (with login button) and 403 without 0 count or empty state', () => {
    const err401 = classifyCatalogLoadError(
      new AgentCatalogApiError('UNAUTHORIZED', 401, 'UNAUTHORIZED')
    );
    assert.equal(err401.kind, 'auth');
    assert.equal(err401.message, SESSION_EXPIRED_FA_MESSAGE);

    const html401 = renderToStaticMarkup(
      React.createElement(AgentCatalogErrorPanel, { error: err401 })
    );
    assert.ok(html401.includes(SESSION_EXPIRED_FA_MESSAGE));
    assert.ok(html401.includes('ورود به سامانه'));
    assert.ok(!html401.includes('UNAUTHORIZED'));
    assert.ok(!html401.includes('۰ عامل'));
    assert.ok(!html401.includes('هیچ عاملی'));

    const err403 = classifyCatalogLoadError(
      new AgentCatalogApiError('FORBIDDEN_MODULE_ACCESS', 403, 'FORBIDDEN_MODULE_ACCESS')
    );
    assert.equal(err403.kind, 'forbidden');
    assert.equal(err403.message, FORBIDDEN_ACCESS_FA_MESSAGE);

    const html403 = renderToStaticMarkup(
      React.createElement(AgentCatalogErrorPanel, { error: err403 })
    );
    assert.ok(html403.includes(FORBIDDEN_ACCESS_FA_MESSAGE));
    assert.ok(!html403.includes('ورود به سامانه'));
    assert.ok(!html403.includes('FORBIDDEN'));
    assert.ok(!html403.includes('UNAUTHORIZED'));
    assert.ok(!html403.includes('۰ عامل'));
    assert.ok(!html403.includes('هیچ عاملی'));
  });

  it('enforces real HTTP auth & RBAC on /api/agent-catalog, /:id, and /api/harmful-agents (isolated DB)', async () => {
    const tmpPg = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-catalog-auth-api-'));
    const port = 3500 + Math.floor(Math.random() * 350);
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

      // 1. Unauthenticated requests -> 401
      const unauthList = await apiJson(baseUrl, '/api/agent-catalog?inUseOnly=false&pageSize=24');
      assert.equal(unauthList.status, 401);
      assert.equal(unauthList.data.error, 'UNAUTHORIZED');

      const unauthDetail = await apiJson(baseUrl, '/api/agent-catalog/chem_h2so4');
      assert.equal(unauthDetail.status, 401);

      const unauthLegacy = await apiJson(baseUrl, '/api/harmful-agents');
      assert.equal(unauthLegacy.status, 401);

      // 2. Bootstrap isolated test admin session
      const adminUser = `adm_${crypto.randomBytes(3).toString('hex')}`;
      const adminPass = randomTestPassword();
      const bootRes = await apiJson(baseUrl, '/api/auth/bootstrap-admin', {
        method: 'POST',
        body: { username: adminUser, password: adminPass, fullName: 'ادمین آزمون' },
      });
      assert.equal(bootRes.status, 201, `bootstrap failed: ${bootRes.raw}`);
      const adminToken = String(bootRes.data.token || '');
      assert.ok(adminToken.length > 10);

      // Admin GET list & detail -> 200
      const adminList = await apiJson(baseUrl, '/api/agent-catalog?inUseOnly=false&pageSize=24', {
        token: adminToken,
      });
      assert.equal(adminList.status, 200);
      assert.equal(Number(adminList.data.total), 170);
      const items = (adminList.data.items as Array<{ id: string; nameFa: string; category: string }>) || [];
      assert.ok(items.length === 24);

      const sampleId = items[0].id;
      const adminDetail = await apiJson(baseUrl, `/api/agent-catalog/${encodeURIComponent(sampleId)}`, {
        token: adminToken,
      });
      assert.equal(adminDetail.status, 200);
      assert.equal(adminDetail.data.id, sampleId);

      // Admin legacy GET /api/harmful-agents -> 200
      const adminLegacyRes = await fetch(`${baseUrl}/api/harmful-agents`, {
        headers: { Authorization: `Bearer ${adminToken}` },
      });
      assert.equal(adminLegacyRes.status, 200);
      const adminLegacyList = (await adminLegacyRes.json()) as unknown[];
      assert.ok(Array.isArray(adminLegacyList) && adminLegacyList.length >= 150);

      // 3. Create non-admin read-only user (auditor: oel_reference = 1)
      const audUser = `aud_${crypto.randomBytes(3).toString('hex')}`;
      const audPass = randomTestPassword();
      const createAud = await apiJson(baseUrl, '/api/users', {
        method: 'POST',
        token: adminToken,
        body: {
          username: audUser,
          password: audPass,
          fullName: 'ممیز آزمون',
          roleKey: 'auditor',
          allComplexes: true,
          mustChangePassword: false,
        },
      });
      assert.equal(createAud.status, 201, `create auditor failed: ${createAud.raw}`);

      const audLogin = await apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username: audUser, password: audPass },
      });
      assert.equal(audLogin.status, 200);
      const audToken = String(audLogin.data.token || '');

      const audNewPass = randomTestPassword();
      const audChg = await apiJson(baseUrl, '/api/auth/change-password', {
        method: 'POST',
        token: audToken,
        body: { currentPassword: audPass, newPassword: audNewPass },
      });
      assert.equal(audChg.status, 200, `auditor change-password failed: ${audChg.raw}`);

      const audList = await apiJson(baseUrl, '/api/agent-catalog?inUseOnly=false&pageSize=24', {
        token: audToken,
      });
      assert.equal(audList.status, 200, `auditor GET failed: ${audList.raw}`);
      assert.equal(Number(audList.data.total), 170);

      const audDetail = await apiJson(baseUrl, `/api/agent-catalog/${encodeURIComponent(sampleId)}`, {
        token: audToken,
      });
      assert.equal(audDetail.status, 200);

      // Read-only role cannot mutate -> 403
      const audCreateAttempt = await apiJson(baseUrl, '/api/agent-catalog', {
        method: 'POST',
        token: audToken,
        body: { category: 'chemical', nameFa: 'آزمون غیرمجاز' },
      });
      assert.equal(audCreateAttempt.status, 403);
      assert.equal(audCreateAttempt.data.error, 'FORBIDDEN_MODULE_ACCESS');

      // 4. Revoke oel_reference (level 0) from auditor -> GET /api/agent-catalog must return 403
      const revokeRes = await apiJson(baseUrl, '/api/roles/auditor', {
        method: 'PUT',
        token: adminToken,
        body: {
          modulePermissions: {
            ...INITIAL_ROLE_MATRIX.auditor,
            oel_reference: 0,
          },
        },
      });
      assert.equal(revokeRes.status, 200, `revoke failed: ${revokeRes.raw}`);

      const forbiddenList = await apiJson(baseUrl, '/api/agent-catalog?inUseOnly=false&pageSize=24', {
        token: audToken,
      });
      assert.equal(forbiddenList.status, 403);
      assert.equal(forbiddenList.data.error, 'FORBIDDEN_MODULE_ACCESS');

      const forbiddenDetail = await apiJson(baseUrl, `/api/agent-catalog/${encodeURIComponent(sampleId)}`, {
        token: audToken,
      });
      assert.equal(forbiddenDetail.status, 403);
      assert.equal(forbiddenDetail.data.error, 'FORBIDDEN_MODULE_ACCESS');

      // Output non-secret summary sample for verification report
      console.log(
        'CATALOG_HTTP_SAMPLE:',
        JSON.stringify({
          unauthStatus: unauthList.status,
          adminStatus: adminList.status,
          adminTotal: adminList.data.total,
          adminDetailStatus: adminDetail.status,
          sampleNames: items.slice(0, 5).map((i) => ({ id: i.id, category: i.category, nameFa: i.nameFa })),
          auditorReadStatus: audList.status,
          auditorWriteStatus: audCreateAttempt.status,
          revokedRoleGetStatus: forbiddenList.status,
          legacyAdminCount: adminLegacyList.length,
        })
      );
    } finally {
      if (child) {
        child.kill('SIGTERM');
        await new Promise((r) => setTimeout(r, 800));
      }
      fs.rmSync(tmpPg, { recursive: true, force: true });
    }
  });
});
