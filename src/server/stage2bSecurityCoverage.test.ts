import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { spawn, type ChildProcess } from 'node:child_process';
import { describe, it } from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { APP_ROOT_DIR, DATA_DIR } from '../db/index.ts';
import {
  exportDatabaseToCompressedSeed,
  isSecurityAuditLogRowForSeed,
} from '../../scripts/db-export-seed.ts';

interface ExtractedRoute {
  line: number;
  method: string;
  path: string;
  middlewares: string[];
}

const ALLOWED_PUBLIC_API_ROUTES = new Set<string>([
  'GET:/api/system/db-status',
  'GET:/api/auth/setup-status',
  'POST:/api/auth/bootstrap-admin',
  'POST:/api/auth/login',
]);

// Authenticated self-service session routes gated strictly by global requireGlobalApiAuth
const ALLOWED_SESSION_ONLY_ROUTES = new Set<string>([
  'POST:/api/auth/logout',
  'GET:/api/auth/me',
  'POST:/api/auth/change-password',
]);

// Framework fallback / SPA routes (non-resource)
const FALLBACK_ROUTES = new Set<string>(['ALL:/api/*', 'GET:*']);

function extractServerRoutes(serverSource: string): ExtractedRoute[] {
  const lines = serverSource.split('\n');
  const routeStartRe = /^\s*app\.(get|post|put|patch|delete|all)\s*\(/;
  const routes: ExtractedRoute[] = [];

  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(routeStartRe);
    if (m) {
      let chunk = '';
      let j = i;
      while (j < lines.length && j < i + 30) {
        chunk += lines[j] + '\n';
        if (chunk.includes('=>') && /\)\s*=>|\bnext\b|\bResponse\b/.test(lines[j])) break;
        j++;
      }
      const method = m[1].toUpperCase();
      const arrMatch = chunk.match(/app\.(?:get|post|put|patch|delete|all)\s*\(\s*\[([^\]]+)\]/);
      const strMatch = chunk.match(/app\.(?:get|post|put|patch|delete|all)\s*\(\s*['"`]([^'"`]+)['"`]/);
      const routePaths: string[] = [];
      if (arrMatch) {
        for (const p of arrMatch[1].matchAll(/['"`]([^'"`]+)['"`]/g)) {
          routePaths.push(p[1]);
        }
      } else if (strMatch) {
        routePaths.push(strMatch[1]);
      } else {
        routePaths.push('(dynamic)');
      }

      const middlewares: string[] = [];
      for (const rm of chunk.matchAll(/requireModuleAccess\(\s*['"]([^'"]+)['"]\s*,\s*(\d+)/g)) {
        middlewares.push(`module:${rm[1]}>=${rm[2]}`);
      }
      if (chunk.includes('requireAnyModuleAccess')) middlewares.push('anyModule');
      if (chunk.includes('requireAdminAccess')) middlewares.push('admin');
      if (chunk.includes('requireAnalyticsAccess')) middlewares.push('analytics');
      if (chunk.includes('requireBiTokenAccess')) middlewares.push('biToken');
      if (chunk.includes('requireAuthenticatedDownload')) middlewares.push('authDownload');

      for (const routePath of routePaths) {
        routes.push({ line: i + 1, method, path: routePath, middlewares });
      }
    }

    const biMatch = lines[i].match(/registerBiReadOnlyRoute\(\s*['"]([^'"]+)['"]/);
    if (biMatch) {
      routes.push({
        line: i + 1,
        method: 'GET',
        path: biMatch[1],
        middlewares: ['biToken'],
      });
    }
  }

  return routes;
}

function extractPublicApiPathsFromMiddleware(mwSource: string): string[] {
  const m = mwSource.match(/const\s+PUBLIC_API_PATHS\s*=\s*new\s+Set\(\[([\s\S]*?)\]\);/);
  if (!m) return [];
  return [...m[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]);
}

async function waitForServerReady(baseUrl: string, timeoutMs = 45000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/system/db-status`);
      if (res.status === 200) return;
    } catch {
      // Wait for boot
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error(`Test server did not become ready within ${timeoutMs}ms`);
}

function randomTestPassword(): string {
  return `Tst${crypto.randomBytes(8).toString('hex')}9`;
}

async function apiJson(
  baseUrl: string,
  route: string,
  options?: { method?: string; token?: string; body?: unknown }
): Promise<{ status: number; data: Record<string, unknown> | unknown[] | null; raw: string }> {
  const headers: Record<string, string> = {};
  if (options?.token) headers.Authorization = `Bearer ${options.token}`;
  if (options?.body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method: options?.method || 'GET',
    headers,
    body: options?.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const raw = await res.text();
  let data: Record<string, unknown> | unknown[] | null = null;
  try {
    data = JSON.parse(raw) as Record<string, unknown> | unknown[];
  } catch {
    data = null;
  }
  return { status: res.status, data, raw };
}

describe('PetroHRA Stage 2-b Security Coverage, Complex Scoping & Seed Sanitization Suite', () => {
  // =========================================================================
  // (ب) Automated Route Coverage Test
  // =========================================================================
  it('enforces auth + module/role middleware on every server route except the 4 public endpoints', () => {
    const serverSrc = fs.readFileSync(path.join(APP_ROOT_DIR, 'server.ts'), 'utf8');
    const mwSrc = fs.readFileSync(
      path.join(APP_ROOT_DIR, 'src', 'server', 'authMiddleware.ts'),
      'utf8'
    );

    assert.ok(
      /app\.use\(\s*['"]\/api['"]\s*,\s*requireGlobalApiAuth\s*\)/.test(serverSrc),
      'Global requireGlobalApiAuth middleware must guard /api'
    );

    const publicPaths = extractPublicApiPathsFromMiddleware(mwSrc).sort();
    assert.deepEqual(
      publicPaths,
      [
        'GET:/auth/setup-status',
        'GET:/system/db-status',
        'POST:/auth/bootstrap-admin',
        'POST:/auth/login',
      ],
      'PUBLIC_API_PATHS must contain strictly setup-status, bootstrap-admin, login, and db-status'
    );

    const routes = extractServerRoutes(serverSrc);
    assert.ok(routes.length >= 100, `Expected full route table extraction, got ${routes.length}`);

    const uncovered: string[] = [];
    for (const r of routes) {
      const key = `${r.method}:${r.path}`;
      if (FALLBACK_ROUTES.has(key)) continue;
      if (ALLOWED_PUBLIC_API_ROUTES.has(key)) continue;
      if (ALLOWED_SESSION_ONLY_ROUTES.has(key)) continue;
      if (r.middlewares.length === 0) {
        uncovered.push(`${key} (line ${r.line})`);
      }
    }

    assert.deepEqual(
      uncovered,
      [],
      `Found routes missing auth/module middleware: ${uncovered.join(', ')}`
    );
  });

  // =========================================================================
  // (ج) Real API Complex-Scoping Isolation Test (2 unit_supervisor users)
  // =========================================================================
  it('verifies complex scoping isolation via real HTTP API for two unit_supervisor users', async () => {
    const tmpPg = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-scope-api-'));
    const port = 3400 + Math.floor(Math.random() * 400);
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

      // 1. Bootstrap admin using random runtime credentials
      const adminUser = `adm_${crypto.randomBytes(3).toString('hex')}`;
      const adminPass = randomTestPassword();
      const bootRes = await apiJson(baseUrl, '/api/auth/bootstrap-admin', {
        method: 'POST',
        body: { username: adminUser, password: adminPass, fullName: 'Test Admin' },
      });
      assert.equal(bootRes.status, 201, `bootstrap-admin failed: ${bootRes.raw}`);
      const adminToken = String((bootRes.data as Record<string, unknown>).token || '');
      assert.ok(adminToken.length > 10);

      // 2. Discover two real complexes with risk rows
      const mapRes = await apiJson(baseUrl, '/api/corrective-actions/risk-map', {
        token: adminToken,
      });
      assert.equal(mapRes.status, 200);
      const mapData = mapRes.data as {
        complexes?: Array<{
          complexId: string;
          complexName: string;
          hasAssessments?: boolean;
          totalFactors?: number;
        }>;
      };
      const richComplexes = (mapData.complexes || []).filter(
        (c) => c.hasAssessments || Number(c.totalFactors || 0) > 0
      );
      assert.ok(richComplexes.length >= 2, 'Need at least 2 complexes with risk rows');
      const complexA = richComplexes[0].complexId;
      const complexB = richComplexes[1].complexId;
      assert.notEqual(complexA, complexB);

      // Find a real factorResultId belonging to complexB
      const allRowsRes = await apiJson(
        baseUrl,
        '/api/corrective-actions/risk-rows?limit=5000',
        { token: adminToken }
      );
      assert.equal(allRowsRes.status, 200);
      const allRiskRows = (allRowsRes.data as { riskRows?: Array<{ factorResultId?: number; id?: number; complexId: string }> }).riskRows || [];
      const rowInB = allRiskRows.find((r) => r.complexId === complexB);
      const foreignFactorId = Number(rowInB?.factorResultId ?? rowInB?.id ?? 0);
      assert.ok(foreignFactorId > 0, `Could not find a real risk row in complexB (${complexB}) across ${allRiskRows.length} rows`);

      // Find workflow case id if any exists
      const wfAdminRes = await apiJson(baseUrl, '/api/workflow/cases', { token: adminToken });
      const wfCases = Array.isArray(wfAdminRes.data) ? wfAdminRes.data : [];
      const firstWfId = wfCases.length > 0 ? String((wfCases[0] as { id?: string }).id || '') : '';

      // 3. Create two unit_supervisor users scoped to complexA and complexB
      const createAndLoginSupervisor = async (label: string, complexId: string) => {
        const username = `sup_${label}_${crypto.randomBytes(2).toString('hex')}`;
        const tempPass = randomTestPassword();
        const finalPass = randomTestPassword();
        const createRes = await apiJson(baseUrl, '/api/users', {
          method: 'POST',
          token: adminToken,
          body: {
            username,
            password: tempPass,
            fullName: `Supervisor ${label}`,
            roleKey: 'unit_supervisor',
            allComplexes: false,
            complexIds: [complexId],
          },
        });
        assert.equal(createRes.status, 201, `create supervisor ${label}: ${createRes.raw}`);

        const login1 = await apiJson(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { username, password: tempPass },
        });
        assert.equal(login1.status, 200);
        const tok1 = String((login1.data as Record<string, unknown>).token || '');

        const chg = await apiJson(baseUrl, '/api/auth/change-password', {
          method: 'POST',
          token: tok1,
          body: { currentPassword: tempPass, newPassword: finalPass },
        });
        assert.equal(chg.status, 200, `change-password ${label}: ${chg.raw}`);

        return { username, token: tok1 };
      };

      const supA = await createAndLoginSupervisor('a', complexA);
      const supB = await createAndLoginSupervisor('b', complexB);

      const results: Array<{ route: string; check: string; status: string; detail: string }> = [];
      const record = (route: string, check: string, ok: boolean, detail: string) => {
        results.push({ route, check, status: ok ? 'PASS' : 'FAIL', detail });
      };

      // 1) /api/exposure-management
      const expA = await apiJson(baseUrl, '/api/exposure-management', { token: supA.token });
      const expAData = expA.data as {
        complexes?: Array<{ id: string }>;
        units?: Array<{ complexId: string }>;
        jobs?: Array<{ complexId: string }>;
      };
      const expAOnlyA =
        expA.status === 200 &&
        (expAData.complexes || []).every((c) => c.id === complexA) &&
        (expAData.units || []).every((u) => u.complexId === complexA) &&
        (expAData.jobs || []).every((j) => j.complexId === complexA) &&
        (expAData.complexes || []).length === 1;
      record('GET /api/exposure-management', 'list isolation', expAOnlyA, `HTTP ${expA.status}, complexes=${(expAData.complexes || []).length}`);
      assert.ok(expAOnlyA);

      const expB = await apiJson(baseUrl, '/api/exposure-management', { token: supB.token });
      const expBData = expB.data as { complexes?: Array<{ id: string }> };
      assert.ok(
        expB.status === 200 &&
          (expBData.complexes || []).length === 1 &&
          expBData.complexes?.[0]?.id === complexB
      );

      // 2) /api/home/summary
      const homeAdmin = await apiJson(baseUrl, '/api/home/summary', { token: adminToken });
      const homeA = await apiJson(baseUrl, '/api/home/summary', { token: supA.token });
      const homeAQueryB = await apiJson(
        baseUrl,
        `/api/home/summary?complexId=${encodeURIComponent(complexB)}`,
        { token: supA.token }
      );
      const homeAdminJson = homeAdmin.data as {
        portfolio?: { totalRisks?: number };
        officialView?: { totalRisks?: number };
        jobProgress?: { totalJobs?: number };
      };
      const homeAJson = homeA.data as typeof homeAdminJson;
      const adminOfficial = Number(homeAdminJson.officialView?.totalRisks ?? 0);
      const supAOfficial = Number(homeAJson.officialView?.totalRisks ?? 0);
      const adminPortfolio = Number(homeAdminJson.portfolio?.totalRisks ?? 0);
      const supAPortfolio = Number(homeAJson.portfolio?.totalRisks ?? 0);
      const adminJobs = Number(homeAdminJson.jobProgress?.totalJobs ?? 0);
      const supAJobs = Number(homeAJson.jobProgress?.totalJobs ?? 0);
      const homeAOwnOnly =
        homeA.status === 200 &&
        supAOfficial < adminOfficial &&
        supAPortfolio < adminPortfolio &&
        supAJobs < adminJobs &&
        homeAQueryB.status === 403;
      record(
        'GET /api/home/summary',
        'aggregates + ?complexId=B -> 403',
        homeAOwnOnly,
        `HTTP ${homeA.status}, official=${supAOfficial}/${adminOfficial}, portfolio=${supAPortfolio}/${adminPortfolio}, jobs=${supAJobs}/${adminJobs}, queryB=HTTP ${homeAQueryB.status}`
      );
      assert.ok(homeAOwnOnly);

      // 3) /api/home/oel-suspect-rows
      const oelA = await apiJson(baseUrl, '/api/home/oel-suspect-rows', { token: supA.token });
      const oelAQueryB = await apiJson(
        baseUrl,
        `/api/home/oel-suspect-rows?complexId=${encodeURIComponent(complexB)}`,
        { token: supA.token }
      );
      const oelARows = ((oelA.data as { rows?: Array<{ complexId?: string }> })?.rows || []);
      const oelOk =
        oelA.status === 200 &&
        oelARows.every((r) => !r.complexId || r.complexId === complexA) &&
        oelAQueryB.status === 403;
      record('GET /api/home/oel-suspect-rows', 'list + ?complexId=B -> 403', oelOk, `HTTP ${oelA.status}, rows=${oelARows.length}, queryB=HTTP ${oelAQueryB.status}`);
      assert.ok(oelOk);

      // 4) /api/analytics/*
      const ovA = await apiJson(baseUrl, '/api/analytics/overview', { token: supA.token });
      const ovAQueryB = await apiJson(
        baseUrl,
        `/api/analytics/overview?complexId=${encodeURIComponent(complexB)}`,
        { token: supA.token }
      );
      record('GET /api/analytics/overview', 'list + ?complexId=B -> 403', ovA.status === 200 && ovAQueryB.status === 403, `HTTP ${ovA.status}, queryB=HTTP ${ovAQueryB.status}`);
      assert.equal(ovA.status, 200);
      assert.equal(ovAQueryB.status, 403);

      const trA = await apiJson(baseUrl, '/api/analytics/trend', { token: supA.token });
      const trAQueryB = await apiJson(
        baseUrl,
        `/api/analytics/trend?complexId=${encodeURIComponent(complexB)}`,
        { token: supA.token }
      );
      record('GET /api/analytics/trend', 'list + ?complexId=B -> 403', trA.status === 200 && trAQueryB.status === 403, `HTTP ${trA.status}, queryB=HTTP ${trAQueryB.status}`);
      assert.equal(trA.status, 200);
      assert.equal(trAQueryB.status, 403);

      const ddA = await apiJson(
        baseUrl,
        `/api/analytics/drilldown?level=complex&complexId=${encodeURIComponent(complexA)}`,
        { token: supA.token }
      );
      const ddAQueryB = await apiJson(
        baseUrl,
        `/api/analytics/drilldown?level=complex&complexId=${encodeURIComponent(complexB)}`,
        { token: supA.token }
      );
      const ddUnits = ((ddA.data as { units?: Array<{ unitId?: string }> })?.units || []);
      const ddOk = ddA.status === 200 && ddAQueryB.status === 403;
      record(
        'GET /api/analytics/drilldown',
        'own complexId=A -> 200, foreign complexId=B -> 403',
        ddOk,
        `HTTP ${ddA.status}, units=${ddUnits.length}, queryB=HTTP ${ddAQueryB.status}`
      );
      assert.ok(ddOk);

      // 5) /api/org-summary-complex & /api/org-summary-assessment
      const oscA = await apiJson(baseUrl, '/api/org-summary-complex', { token: supA.token });
      const oscAQueryB = await apiJson(
        baseUrl,
        `/api/org-summary-complex?complexId=${encodeURIComponent(complexB)}`,
        { token: supA.token }
      );
      const oscARows = ((oscA.data as { rows?: Array<{ matchedComplexId?: string | null }> })?.rows || []);
      const oscOk =
        oscA.status === 200 &&
        oscARows.every((r) => r.matchedComplexId === complexA) &&
        oscAQueryB.status === 403;
      record('GET /api/org-summary-complex', 'rows isolation + ?complexId=B -> 403', oscOk, `HTTP ${oscA.status}, rows=${oscARows.length}, queryB=HTTP ${oscAQueryB.status}`);
      assert.ok(oscOk);

      const osaA = await apiJson(baseUrl, '/api/org-summary-assessment', { token: supA.token });
      const osaAQueryB = await apiJson(
        baseUrl,
        `/api/org-summary-assessment?complexId=${encodeURIComponent(complexB)}`,
        { token: supA.token }
      );
      const osaARows = ((osaA.data as { rows?: Array<{ matchedComplexId?: string | null }> })?.rows || []);
      const osaOk =
        osaA.status === 200 &&
        osaARows.every((r) => r.matchedComplexId === complexA) &&
        osaAQueryB.status === 403;
      record('GET /api/org-summary-assessment', 'rows isolation + ?complexId=B -> 403', osaOk, `HTTP ${osaA.status}, rows=${osaARows.length}, queryB=HTTP ${osaAQueryB.status}`);
      assert.ok(osaOk);

      // 6) /api/corrective-actions/*
      const caListA = await apiJson(baseUrl, '/api/corrective-actions', { token: supA.token });
      record('GET /api/corrective-actions', 'JS-filtered list', caListA.status === 200, `HTTP ${caListA.status}`);
      assert.equal(caListA.status, 200);

      const caRowsA = await apiJson(baseUrl, '/api/corrective-actions/risk-rows?limit=50', { token: supA.token });
      const caRowsList = ((caRowsA.data as { riskRows?: Array<{ complexId: string }> })?.riskRows || []);
      const caRowsOk = caRowsA.status === 200 && caRowsList.every((r) => r.complexId === complexA);
      record('GET /api/corrective-actions/risk-rows', 'list isolation', caRowsOk, `HTTP ${caRowsA.status}, rows=${caRowsList.length}`);
      assert.ok(caRowsOk);

      const caDirectB = await apiJson(
        baseUrl,
        `/api/corrective-actions/risk-rows/${foreignFactorId}`,
        { token: supA.token }
      );
      record(
        'GET /api/corrective-actions/risk-rows/:id',
        'direct foreign id -> 403/404',
        caDirectB.status === 403 || caDirectB.status === 404,
        `HTTP ${caDirectB.status}`
      );
      assert.ok(caDirectB.status === 403 || caDirectB.status === 404);

      const caMapA = await apiJson(baseUrl, '/api/corrective-actions/risk-map', { token: supA.token });
      const caMapComplexes = ((caMapA.data as { complexes?: Array<{ complexId: string }> })?.complexes || []);
      const caMapOk = caMapA.status === 200 && caMapComplexes.every((c) => c.complexId === complexA);
      record('GET /api/corrective-actions/risk-map', 'complex isolation', caMapOk, `HTTP ${caMapA.status}, complexes=${caMapComplexes.length}`);
      assert.ok(caMapOk);

      const caTopA = await apiJson(baseUrl, '/api/corrective-actions/top-priorities', { token: supA.token });
      const caTopRows = ((caTopA.data as { rows?: Array<{ complexId: string }> })?.rows || []);
      const caTopOk = caTopA.status === 200 && caTopRows.every((r) => r.complexId === complexA);
      record('GET /api/corrective-actions/top-priorities', 'list isolation', caTopOk, `HTTP ${caTopA.status}, rows=${caTopRows.length}`);
      assert.ok(caTopOk);

      const agAQueryB = await apiJson(
        baseUrl,
        `/api/corrective-actions/agent-groups?complexId=${encodeURIComponent(complexB)}`,
        { token: supA.token }
      );
      record('GET /api/corrective-actions/agent-groups', '?complexId=B -> 403', agAQueryB.status === 403, `queryB=HTTP ${agAQueryB.status}`);
      assert.equal(agAQueryB.status, 403);

      // 7) /api/exposure-management/job-review-queue (unit_supervisor has level 0 -> 403)
      const qA = await apiJson(baseUrl, '/api/exposure-management/job-review-queue', {
        token: supA.token,
      });
      record('GET /api/exposure-management/job-review-queue', 'unit_supervisor blocked (403)', qA.status === 403, `HTTP ${qA.status}`);
      assert.equal(qA.status, 403);

      // 8) Stage 2-c: Legacy non-complex-scoped endpoints MUST return 403 for scoped user and 200 for global admin
      const legacyPaths = [
        '/api/organizations',
        '/api/org/info',
        '/api/org/departments',
        '/api/org/jobs',
        '/api/org/activities',
        '/api/org/segs',
        '/api/jha-forms',
        '/api/workflow/cases',
        ...(firstWfId ? [`/api/workflow/cases/${encodeURIComponent(firstWfId)}`] : []),
      ];
      const legacyMatrix: Array<{ path: string; scopedStatus: number; globalStatus: number; status: string }> = [];
      for (const lp of legacyPaths) {
        const scopedRes = await apiJson(baseUrl, lp, { token: supA.token });
        const globalRes = await apiJson(baseUrl, lp, { token: adminToken });
        const ok = scopedRes.status === 403 && globalRes.status === 200;
        legacyMatrix.push({ path: lp, scopedStatus: scopedRes.status, globalStatus: globalRes.status, status: ok ? 'PASS' : 'FAIL' });
        record(`GET ${lp}`, 'scoped -> 403, global -> 200', ok, `scoped=${scopedRes.status}, global=${globalRes.status}`);
        assert.equal(scopedRes.status, 403, `Expected 403 for scoped user on ${lp}, got ${scopedRes.status}`);
        assert.equal(globalRes.status, 200, `Expected 200 for global admin on ${lp}, got ${globalRes.status}`);
      }

      // 9) Stage 2-c: Editor user (occupational_hygienist) scoped to complexA
      const rowInA = allRiskRows.find((r) => r.complexId === complexA);
      const localFactorId = Number(rowInA?.factorResultId ?? rowInA?.id ?? 0);
      assert.ok(localFactorId > 0, `Could not find a real risk row in complexA (${complexA})`);

      const createAndLoginUser = async (label: string, roleKey: string, complexId: string) => {
        const username = `${roleKey.slice(0, 3)}_${label}_${crypto.randomBytes(2).toString('hex')}`;
        const tempPass = randomTestPassword();
        const finalPass = randomTestPassword();
        const cr = await apiJson(baseUrl, '/api/users', {
          method: 'POST',
          token: adminToken,
          body: {
            username,
            password: tempPass,
            fullName: `${roleKey} ${label}`,
            roleKey,
            allComplexes: false,
            complexIds: [complexId],
          },
        });
        assert.equal(cr.status, 201, `create ${roleKey}: ${cr.raw}`);
        const lg = await apiJson(baseUrl, '/api/auth/login', {
          method: 'POST',
          body: { username, password: tempPass },
        });
        assert.equal(lg.status, 200);
        const tok = String((lg.data as Record<string, unknown>).token || '');
        const ch = await apiJson(baseUrl, '/api/auth/change-password', {
          method: 'POST',
          token: tok,
          body: { currentPassword: tempPass, newPassword: finalPass },
        });
        assert.equal(ch.status, 200);
        return { username, token: tok };
      };

      const hygA = await createAndLoginUser('a', 'occupational_hygienist', complexA);

      // Admin creates a corrective action linked to complexB AND an unlinked action
      const actionBAdmin = await apiJson(baseUrl, '/api/corrective-actions', {
        method: 'POST',
        token: adminToken,
        body: {
          title: 'تست اقدام مجتمع B',
          hazardSource: 'نویز صنعتی',
          responsibleRole: 'hse_expert',
          controlLevelCode: 'engineering',
          factorResultId: foreignFactorId,
        },
      });
      assert.equal(actionBAdmin.status, 201, `admin actionB: ${actionBAdmin.raw}`);
      const actionBId = String(((actionBAdmin.data as { action?: { id?: string } })?.action?.id) || '');
      assert.ok(actionBId);

      const actionUnlinkedAdmin = await apiJson(baseUrl, '/api/corrective-actions', {
        method: 'POST',
        token: adminToken,
        body: {
          title: 'تست اقدام بدون پیوند ریسک',
          hazardSource: 'منبع عمومی',
          responsibleRole: 'hse_expert',
          controlLevelCode: 'administrative',
        },
      });
      assert.equal(actionUnlinkedAdmin.status, 201, `admin unlinked: ${actionUnlinkedAdmin.raw}`);
      const actionUnlinkedId = String(((actionUnlinkedAdmin.data as { action?: { id?: string } })?.action?.id) || '');
      assert.ok(actionUnlinkedId);

      // Scoped editor: POST corrective-action on complexB -> 403
      const hygPostB = await apiJson(baseUrl, '/api/corrective-actions', {
        method: 'POST',
        token: hygA.token,
        body: {
          title: 'تلاش غیرمجاز مجتمع B',
          hazardSource: 'نویز صنعتی',
          responsibleRole: 'hse_expert',
          controlLevelCode: 'engineering',
          factorResultId: foreignFactorId,
        },
      });
      record('POST /api/corrective-actions (foreign B)', 'scoped editor -> 403', hygPostB.status === 403, `HTTP ${hygPostB.status}`);
      assert.equal(hygPostB.status, 403);

      // Scoped editor: POST corrective-action with NO risk link -> 403
      const hygPostNoLink = await apiJson(baseUrl, '/api/corrective-actions', {
        method: 'POST',
        token: hygA.token,
        body: {
          title: 'تلاش بدون پیوند ریسک',
          hazardSource: 'عمومی',
          responsibleRole: 'hse_expert',
          controlLevelCode: 'administrative',
        },
      });
      record('POST /api/corrective-actions (unlinked)', 'scoped editor -> 403', hygPostNoLink.status === 403, `HTTP ${hygPostNoLink.status}`);
      assert.equal(hygPostNoLink.status, 403);

      // Scoped editor: POST corrective-action on own complexA -> 201
      const hygPostA = await apiJson(baseUrl, '/api/corrective-actions', {
        method: 'POST',
        token: hygA.token,
        body: {
          title: 'اقدام مجاز مجتمع A',
          hazardSource: 'نویز صنعتی',
          responsibleRole: 'hse_expert',
          controlLevelCode: 'engineering',
          factorResultId: localFactorId,
        },
      });
      const actionAId = String(((hygPostA.data as { action?: { id?: string } })?.action?.id) || '');
      record('POST /api/corrective-actions (own A)', 'scoped editor -> 201', hygPostA.status === 201 && Boolean(actionAId), `HTTP ${hygPostA.status}`);
      assert.equal(hygPostA.status, 201, `hygPostA: ${hygPostA.raw}`);

      // GET /api/corrective-actions: scoped sees A, does NOT see B or unlinked; global admin sees all 3
      const caListHyg = await apiJson(baseUrl, '/api/corrective-actions', { token: hygA.token });
      const caListAdmin = await apiJson(baseUrl, '/api/corrective-actions', { token: adminToken });
      const hygIds = new Set(((Array.isArray(caListHyg.data) ? caListHyg.data : []) as Array<{ id?: string }>).map((x) => x.id));
      const adminIds = new Set(((Array.isArray(caListAdmin.data) ? caListAdmin.data : []) as Array<{ id?: string }>).map((x) => x.id));
      const listFilterOk =
        hygIds.has(actionAId) &&
        !hygIds.has(actionBId) &&
        !hygIds.has(actionUnlinkedId) &&
        adminIds.has(actionAId) &&
        adminIds.has(actionBId) &&
        adminIds.has(actionUnlinkedId);
      record('GET /api/corrective-actions', 'own A visible, B & unlinked hidden from scoped', listFilterOk, `hygHasA=${hygIds.has(actionAId)}, hygHasB=${hygIds.has(actionBId)}, hygHasUnlinked=${hygIds.has(actionUnlinkedId)}`);
      assert.ok(listFilterOk);

      // PUT / transition / DELETE on complexB action -> 403
      const hygPutB = await apiJson(baseUrl, `/api/corrective-actions/${encodeURIComponent(actionBId)}`, {
        method: 'PUT',
        token: hygA.token,
        body: { title: 'ویرایش غیرمجاز' },
      });
      record('PUT /api/corrective-actions/:id (foreign B)', 'scoped editor -> 403', hygPutB.status === 403, `HTTP ${hygPutB.status}`);
      assert.equal(hygPutB.status, 403);

      const hygTransB = await apiJson(baseUrl, `/api/corrective-actions/${encodeURIComponent(actionBId)}/transition`, {
        method: 'POST',
        token: hygA.token,
        body: { statusCode: 'in_progress' },
      });
      record('POST /api/corrective-actions/:id/transition (foreign B)', 'scoped editor -> 403', hygTransB.status === 403, `HTTP ${hygTransB.status}`);
      assert.equal(hygTransB.status, 403);

      const hygDelBModule = await apiJson(baseUrl, `/api/corrective-actions/${encodeURIComponent(actionBId)}`, {
        method: 'DELETE',
        token: hygA.token,
      });
      assert.equal(hygDelBModule.status, 403);

      // Also verify DELETE complex-scope guard specifically (not just module level) by temporarily raising risks=4 on temp DB
      const rolesRes = await apiJson(baseUrl, '/api/roles', { token: adminToken });
      const rolesArr = Array.isArray(rolesRes.data)
        ? (rolesRes.data as Array<{ key: string; permissions: Record<string, number> }>)
        : ((rolesRes.data as { roles?: Array<{ key: string; permissions: Record<string, number> }> })?.roles || []);
      const hygRole = rolesArr.find((r) => r.key === 'occupational_hygienist');
      assert.ok(hygRole, 'Could not find occupational_hygienist role from /api/roles');
      let delScopeOk = false;
      let delScopeErr = '';
      try {
        const elevRes = await apiJson(baseUrl, '/api/roles/occupational_hygienist', {
          method: 'PUT',
          token: adminToken,
          body: { permissions: { ...hygRole.permissions, risks: 4 } },
        });
        assert.equal(elevRes.status, 200);
        const hygDelBScope = await apiJson(baseUrl, `/api/corrective-actions/${encodeURIComponent(actionBId)}`, {
          method: 'DELETE',
          token: hygA.token,
        });
        delScopeErr = String((hygDelBScope.data as { error?: string })?.error || '');
        delScopeOk = hygDelBScope.status === 403 && delScopeErr === 'FORBIDDEN_COMPLEX_SCOPE';
        record('DELETE /api/corrective-actions/:id (foreign B, risks=4)', 'complex scope -> 403', delScopeOk, `HTTP ${hygDelBScope.status}, error=${delScopeErr}`);
        assert.ok(delScopeOk, `Expected FORBIDDEN_COMPLEX_SCOPE on DELETE B, got ${hygDelBScope.status} ${hygDelBScope.raw}`);
      } finally {
        await apiJson(baseUrl, '/api/roles/occupational_hygienist', {
          method: 'PUT',
          token: adminToken,
          body: { permissions: hygRole.permissions },
        });
      }

      // ai-recommend on complexB -> 403, on complexA -> 200
      const hygAiB = await apiJson(baseUrl, '/api/corrective-actions/ai-recommend', {
        method: 'POST',
        token: hygA.token,
        body: {
          factorResultId: foreignFactorId,
          hazardCategory: 'physical',
          hazardSource: 'صدا',
          jobTitle: 'اپراتور',
          unit: 'واحد تست',
          measuredValue: '92 dBA',
          riskScore: '4',
          riskLevel: 'بالا',
          chapterNumber: 3,
        },
      });
      record('POST /api/corrective-actions/ai-recommend (foreign B)', 'scoped editor -> 403', hygAiB.status === 403, `HTTP ${hygAiB.status}`);
      assert.equal(hygAiB.status, 403);

      const hygAiA = await apiJson(baseUrl, '/api/corrective-actions/ai-recommend', {
        method: 'POST',
        token: hygA.token,
        body: {
          factorResultId: localFactorId,
          hazardCategory: 'physical',
          hazardSource: 'صدا',
          jobTitle: 'اپراتور',
          unit: 'واحد تست',
          measuredValue: '92 dBA',
          riskScore: '4',
          riskLevel: 'بالا',
          chapterNumber: 3,
        },
      });
      record('POST /api/corrective-actions/ai-recommend (own A)', 'scoped editor -> 200', hygAiA.status === 200, `HTTP ${hygAiA.status}`);
      assert.equal(hygAiA.status, 200);

      // POST /api/exposure-management/complexes -> 403 for scoped editor
      const hygNewComplex = await apiJson(baseUrl, '/api/exposure-management/complexes', {
        method: 'POST',
        token: hygA.token,
        body: { name: 'مجتمع غیرمجاز', code: 'CMP-UNAUTH' },
      });
      record('POST /api/exposure-management/complexes', 'scoped editor -> 403', hygNewComplex.status === 403, `HTTP ${hygNewComplex.status}`);
      assert.equal(hygNewComplex.status, 403);

      // POST /api/exposure-management/import with mixed complexA + complexB rows -> 403 AND zero writes
      const expAdminBefore = await apiJson(baseUrl, '/api/exposure-management', { token: adminToken });
      const expBeforeData = expAdminBefore.data as {
        complexes?: Array<{ id: string; name: string }>;
        jobs?: Array<unknown>;
      };
      const nameA = expBeforeData.complexes?.find((c) => c.id === complexA)?.name || complexA;
      const nameB = expBeforeData.complexes?.find((c) => c.id === complexB)?.name || complexB;
      const jobsBeforeCount = (expBeforeData.jobs || []).length;
      const auditBeforeRes = await apiJson(baseUrl, '/api/audit-logs?limit=500', { token: adminToken });
      const safeImportAuditBefore = ((auditBeforeRes.data as { logs?: Array<{ origin?: string }> })?.logs || []).filter(
        (l) => l.origin === 'safe_import'
      ).length;

      const hygImportMixed = await apiJson(baseUrl, '/api/exposure-management/import', {
        method: 'POST',
        token: hygA.token,
        body: {
          rows: [
            { complex: nameA, unit: 'واحد تست الف', jobTitle: 'اپراتور تست الف' },
            { complex: nameB, unit: 'واحد تست ب', jobTitle: 'اپراتور تست ب' },
          ],
        },
      });
      const expAdminAfter = await apiJson(baseUrl, '/api/exposure-management', { token: adminToken });
      const jobsAfterCount = (((expAdminAfter.data as { jobs?: Array<unknown> })?.jobs) || []).length;
      const auditAfterRes = await apiJson(baseUrl, '/api/audit-logs?limit=500', { token: adminToken });
      const safeImportAuditAfter = ((auditAfterRes.data as { logs?: Array<{ origin?: string }> })?.logs || []).filter(
        (l) => l.origin === 'safe_import'
      ).length;
      const importAtomicOk =
        hygImportMixed.status === 403 &&
        jobsAfterCount === jobsBeforeCount &&
        safeImportAuditAfter === safeImportAuditBefore;
      record(
        'POST /api/exposure-management/import (mixed A+B)',
        'atomic reject -> 403, zero writes',
        importAtomicOk,
        `HTTP ${hygImportMixed.status}, jobs=${jobsBeforeCount}->${jobsAfterCount}, safeImportAudit=${safeImportAuditBefore}->${safeImportAuditAfter}`
      );
      assert.ok(importAtomicOk, `Expected atomic 403 with zero writes, got ${hygImportMixed.status} jobs ${jobsBeforeCount}->${jobsAfterCount} audit ${safeImportAuditBefore}->${safeImportAuditAfter}`);

      // POST /api/exposure-management/pdf-import/commit targeting complexB -> 403
      const hygPdfB = await apiJson(baseUrl, '/api/exposure-management/pdf-import/commit', {
        method: 'POST',
        token: hygA.token,
        body: {
          complexId: complexB,
          unitResolutionMode: 'create_new',
          newUnitName: 'واحد تست غیرمجاز',
          items: [],
        },
      });
      record('POST /api/exposure-management/pdf-import/commit (foreign B)', 'scoped editor -> 403', hygPdfB.status === 403, `HTTP ${hygPdfB.status}`);
      assert.equal(hygPdfB.status, 403);

      // Item 5: BI tokens remain strictly admin-only (create & revoke)
      const hygBiCreate = await apiJson(baseUrl, '/api/admin/bi-tokens', {
        method: 'POST',
        token: hygA.token,
        body: { name: 'غیرمجاز' },
      });
      assert.equal(hygBiCreate.status, 403);
      const adminBiCreate = await apiJson(baseUrl, '/api/admin/bi-tokens', {
        method: 'POST',
        token: adminToken,
        body: { name: 'تست ادمین موقت' },
      });
      assert.equal(adminBiCreate.status, 201);
      const biId = String(((adminBiCreate.data as { record?: { id?: string } })?.record?.id) || '');
      const hygBiRevoke = await apiJson(baseUrl, `/api/admin/bi-tokens/${encodeURIComponent(biId)}/revoke`, {
        method: 'POST',
        token: hygA.token,
      });
      assert.equal(hygBiRevoke.status, 403);
      const adminBiRevoke = await apiJson(baseUrl, `/api/admin/bi-tokens/${encodeURIComponent(biId)}/revoke`, {
        method: 'POST',
        token: adminToken,
      });
      assert.equal(adminBiRevoke.status, 200);
      record('BI tokens create/revoke', 'non-admin -> 403, admin -> 201/200', true, `hygCreate=${hygBiCreate.status}, hygRevoke=${hygBiRevoke.status}, adminCreate=${adminBiCreate.status}, adminRevoke=${adminBiRevoke.status}`);

      // 10) Bugfix: GET /api/users/complex-options + validation + multi-complex scoping + audit_log
      const coAdminRes = await apiJson(baseUrl, '/api/users/complex-options', {
        token: adminToken,
      });
      assert.equal(coAdminRes.status, 200, `complex-options admin failed: ${coAdminRes.raw}`);
      const coComplexes = ((coAdminRes.data as {
        success?: boolean;
        complexes?: Array<Record<string, unknown>>;
      })?.complexes || []);
      assert.equal(coComplexes.length, 8, `Expected strictly 8 active complexes, got ${coComplexes.length}`);
      const coIds = coComplexes.map((c) => String(c.id));
      assert.equal(coIds.includes('CMP-MXBKB2ZU-ZT-8256'), false, 'Inactive/merged complex leaked');
      assert.equal(coIds.includes('CMP-MXBKB31P-1P0-5851'), false, 'Inactive/merged complex leaked');
      for (const c of coComplexes) {
        const keys = Object.keys(c).sort();
        assert.deepEqual(
          keys,
          ['code', 'id', 'name', 'sortOrder'],
          `Unexpected fields in complex-options row: ${keys.join(',')}`
        );
      }

      const coSupRes = await apiJson(baseUrl, '/api/users/complex-options', { token: supA.token });
      const coHygRes = await apiJson(baseUrl, '/api/users/complex-options', { token: hygA.token });
      assert.equal(coSupRes.status, 403, `Expected 403 for unit_supervisor, got ${coSupRes.status}`);
      assert.equal(coHygRes.status, 403, `Expected 403 for occupational_hygienist, got ${coHygRes.status}`);
      record(
        'GET /api/users/complex-options',
        'admin 200 (8 active only), non-admin 403',
        true,
        `admin=${coAdminRes.status} (${coComplexes.length}), sup=${coSupRes.status}, hyg=${coHygRes.status}`
      );

      // Reject scoped user with empty complexIds -> 400
      const emptyScopeCreate = await apiJson(baseUrl, '/api/users', {
        method: 'POST',
        token: adminToken,
        body: {
          username: `empty_${crypto.randomBytes(2).toString('hex')}`,
          password: randomTestPassword(),
          fullName: 'Empty Scope User',
          roleKey: 'unit_supervisor',
          allComplexes: false,
          complexIds: [],
        },
      });
      assert.equal(emptyScopeCreate.status, 400, `Expected 400 on empty scope, got ${emptyScopeCreate.status}`);

      // Reject nonexistent complex ID -> 400
      const fakeScopeCreate = await apiJson(baseUrl, '/api/users', {
        method: 'POST',
        token: adminToken,
        body: {
          username: `fake_${crypto.randomBytes(2).toString('hex')}`,
          password: randomTestPassword(),
          fullName: 'Fake Scope User',
          roleKey: 'unit_supervisor',
          allComplexes: false,
          complexIds: ['CMP-NONEXISTENT-999'],
        },
      });
      assert.equal(fakeScopeCreate.status, 400, `Expected 400 on fake complex ID, got ${fakeScopeCreate.status}`);

      // Reject inactive/merged complex ID -> 400
      const inactiveScopeCreate = await apiJson(baseUrl, '/api/users', {
        method: 'POST',
        token: adminToken,
        body: {
          username: `inact_${crypto.randomBytes(2).toString('hex')}`,
          password: randomTestPassword(),
          fullName: 'Inactive Scope User',
          roleKey: 'unit_supervisor',
          allComplexes: false,
          complexIds: ['CMP-MXBKB2ZU-ZT-8256'],
        },
      });
      assert.equal(inactiveScopeCreate.status, 400, `Expected 400 on inactive/merged ID, got ${inactiveScopeCreate.status}`);
      record(
        'POST /api/users (invalid scopes)',
        'empty / fake / inactive -> 400',
        true,
        `empty=${emptyScopeCreate.status}, fake=${fakeScopeCreate.status}, inactive=${inactiveScopeCreate.status}`
      );

      // Create user with 2 active complexes (with duplicate to verify dedup) -> login sees ONLY those 2
      const multiUser = `multi_${crypto.randomBytes(2).toString('hex')}`;
      const multiTempPass = randomTestPassword();
      const multiFinalPass = randomTestPassword();
      const thirdComplex = coIds.find((id) => id !== complexA && id !== complexB) || coIds[2];
      const multiCreate = await apiJson(baseUrl, '/api/users', {
        method: 'POST',
        token: adminToken,
        body: {
          username: multiUser,
          password: multiTempPass,
          fullName: 'کاربر دو مجتمعی تست',
          roleKey: 'unit_supervisor',
          allComplexes: false,
          complexIds: [complexA, complexB, complexA],
        },
      });
      assert.equal(multiCreate.status, 201, `multiCreate failed: ${multiCreate.raw}`);
      const multiUserObj = (multiCreate.data as { user?: { id?: number; complexIds?: string[] } }).user;
      const multiUserId = Number(multiUserObj?.id || 0);
      assert.ok(multiUserId > 0);
      assert.deepEqual(
        [...(multiUserObj?.complexIds || [])].sort(),
        [complexA, complexB].sort(),
        'Expected deduplicated 2-complex scope'
      );

      const multiLogin = await apiJson(baseUrl, '/api/auth/login', {
        method: 'POST',
        body: { username: multiUser, password: multiTempPass },
      });
      assert.equal(multiLogin.status, 200);
      const multiToken = String((multiLogin.data as Record<string, unknown>).token || '');
      const multiChg = await apiJson(baseUrl, '/api/auth/change-password', {
        method: 'POST',
        token: multiToken,
        body: { currentPassword: multiTempPass, newPassword: multiFinalPass },
      });
      assert.equal(multiChg.status, 200);

      const multiExp = await apiJson(baseUrl, '/api/exposure-management', { token: multiToken });
      assert.equal(multiExp.status, 200);
      const multiExpIds = (((multiExp.data as { complexes?: Array<{ id: string }> })?.complexes) || [])
        .map((c) => c.id)
        .sort();
      assert.deepEqual(
        multiExpIds,
        [complexA, complexB].sort(),
        `Expected multi-scoped user to see strictly [${complexA}, ${complexB}], got [${multiExpIds.join(',')}]`
      );
      record(
        'Multi-complex user scoping',
        'dedup + sees strictly 2 selected complexes',
        true,
        `complexes=${multiExpIds.join(',')}`
      );

      // Update scoped user with empty / merged ID -> 400
      const emptyScopeUpdate = await apiJson(baseUrl, `/api/users/${multiUserId}`, {
        method: 'PUT',
        token: adminToken,
        body: { allComplexes: false, complexIds: [] },
      });
      assert.equal(emptyScopeUpdate.status, 400);
      const mergedScopeUpdate = await apiJson(baseUrl, `/api/users/${multiUserId}`, {
        method: 'PUT',
        token: adminToken,
        body: { allComplexes: false, complexIds: ['CMP-MXBKB31P-1P0-5851'] },
      });
      assert.equal(mergedScopeUpdate.status, 400);

      // Update scoped user to [thirdComplex] and verify audit_log contains user_scope_changed with actor/target/names
      const validScopeUpdate = await apiJson(baseUrl, `/api/users/${multiUserId}`, {
        method: 'PUT',
        token: adminToken,
        body: { allComplexes: false, complexIds: [thirdComplex] },
      });
      assert.equal(validScopeUpdate.status, 200, `validScopeUpdate failed: ${validScopeUpdate.raw}`);

      const scopeAuditRes = await apiJson(
        baseUrl,
        `/api/audit-logs?action=user_scope_changed&entity=users&limit=50`,
        { token: adminToken }
      );
      assert.equal(scopeAuditRes.status, 200);
      const scopeAuditLogs = ((scopeAuditRes.data as {
        logs?: Array<{
          entityId?: string;
          action?: string;
          actorUsername?: string;
          beforeJson?: { username?: string; complexIds?: string[]; complexNames?: string[] };
          afterJson?: { username?: string; complexIds?: string[]; complexNames?: string[] };
        }>;
      })?.logs || []);
      const matchingScopeLog = scopeAuditLogs.find((l) => l.entityId === String(multiUserId));
      assert.ok(matchingScopeLog, 'Expected user_scope_changed entry in audit_log');
      assert.equal(matchingScopeLog.actorUsername, adminUser);
      assert.equal(matchingScopeLog.beforeJson?.username, multiUser);
      assert.equal(matchingScopeLog.afterJson?.username, multiUser);
      assert.deepEqual([...(matchingScopeLog.beforeJson?.complexIds || [])].sort(), [complexA, complexB].sort());
      assert.deepEqual(matchingScopeLog.afterJson?.complexIds || [], [thirdComplex]);
      assert.equal((matchingScopeLog.beforeJson?.complexNames || []).length, 2);
      assert.equal((matchingScopeLog.afterJson?.complexNames || []).length, 1);
      record(
        'PUT /api/users/:id (scope update & audit_log)',
        'invalid -> 400, valid -> 200 + audit_log names/IDs',
        true,
        `empty=${emptyScopeUpdate.status}, merged=${mergedScopeUpdate.status}, update=${validScopeUpdate.status}, auditLogged=true`
      );

      console.log('=== STAGE 2-C SCOPING TEST MATRIX ===');
      console.log(
        JSON.stringify(
          {
            complexA,
            complexB,
            strictResults: results,
            legacyMatrix,
          },
          null,
          2
        )
      );
    } finally {
      if (child && !child.killed) {
        child.kill('SIGTERM');
        await new Promise((r) => child?.once('exit', r));
      }
      fs.rmSync(tmpPg, { recursive: true, force: true });
    }
  });

  // =========================================================================
  // (د) Seed audit_log sanitization test
  // =========================================================================
  it('excludes all auth/security events and blanks actor_user_id & actor_username in seed audit_log without touching live DB', async () => {
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-seed-audit-'));
    const pgDir = path.join(tmpRoot, 'pg');
    const outSeedDir = path.join(tmpRoot, 'seed');

    try {
      const pg = new PGlite(pgDir, { extensions: { pg_trgm } });
      await pg.waitReady;

      await pg.exec(`
        CREATE TABLE audit_log (
          id SERIAL PRIMARY KEY,
          entity TEXT NOT NULL,
          entity_id TEXT NOT NULL,
          action TEXT NOT NULL,
          field_name TEXT,
          actor_user_id INT,
          actor_username TEXT,
          actor_role TEXT NOT NULL,
          before_json JSONB,
          after_json JSONB,
          reason TEXT,
          origin TEXT NOT NULL DEFAULT 'human',
          batch_id TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
      `);

      const securityActions = [
        ['users', '1', 'login_success'],
        ['users', '1', 'login_failed'],
        ['users', '1', 'logout'],
        ['users', '1', 'account_locked'],
        ['users', '2', 'user_created'],
        ['users', '2', 'user_updated'],
        ['users', '2', 'user_role_changed'],
        ['users', '2', 'user_scope_changed'],
        ['users', '2', 'user_activated'],
        ['users', '2', 'user_deactivated'],
        ['users', '2', 'password_changed'],
        ['users', '2', 'password_reset'],
        ['role_module_permissions', 'auditor', 'permission_matrix_updated'],
        ['bi_api_tokens', 'tok-1', 'bi_token_created'],
        ['bi_api_tokens', 'tok-1', 'bi_token_revoked'],
        ['system_settings', 'session_idle_timeout_minutes', 'setting_updated'],
        ['users', '1', 'bootstrap_admin_created'],
        ['users', 'dev-bootstrap', 'dev_admin_bootstrapped'],
        ['api', '1', 'post:/api/users'],
      ];

      for (const [entity, entityId, action] of securityActions) {
        await pg.query(
          `INSERT INTO audit_log (entity, entity_id, action, actor_user_id, actor_username, actor_role)
           VALUES ($1, $2, $3, 7, 'sample_actor_name', 'admin');`,
          [entity, entityId, action]
        );
      }

      await pg.query(
        `INSERT INTO audit_log (entity, entity_id, action, actor_user_id, actor_username, actor_role, reason)
         VALUES
           ('exposure_units', 'UNT-1', 'transfer_unit', 7, 'sample_actor_name', 'expert', 'data cleanup'),
           ('risk_factor_results', '42', 'soft_supersede_duplicate_rfr', 9, 'another_actor', 'system_expert_batch', 'dedup');`
      );
      await pg.close();

      await exportDatabaseToCompressedSeed(outSeedDir, pgDir);

      const gzBuf = fs.readFileSync(path.join(outSeedDir, 'audit_log.json.gz'));
      const exportedRows = JSON.parse(zlib.gunzipSync(gzBuf).toString('utf8')) as Array<Record<string, unknown>>;

      assert.equal(exportedRows.length, 2, 'Only the 2 non-security data rows should remain in seed audit_log');
      for (const row of exportedRows) {
        assert.equal(isSecurityAuditLogRowForSeed(row), false, `Security row leaked: ${row.action}`);
        assert.equal(row.actor_user_id, null, 'actor_user_id must be null in seed audit_log');
        assert.equal(row.actor_username, null, 'actor_username must be null in seed audit_log');
        assert.ok(String(row.actor_role || '').length > 0, 'actor_role must remain intact');
      }
      const rawText = zlib.gunzipSync(gzBuf).toString('utf8');
      assert.equal(rawText.includes('sample_actor_name'), false);
      assert.equal(rawText.includes('another_actor'), false);

      // Verify live source DB still contains ALL 21 original rows untouched
      const pgCheck = new PGlite(pgDir, { extensions: { pg_trgm } });
      await pgCheck.waitReady;
      const countRes = await pgCheck.query<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM audit_log;`);
      assert.equal(Number(countRes.rows[0]?.cnt ?? 0), securityActions.length + 2);
      await pgCheck.close();

      // Verify real workspace data/seed/audit_log.json.gz
      const realSeedAudit = path.join(DATA_DIR, 'seed', 'audit_log.json.gz');
      if (fs.existsSync(realSeedAudit)) {
        const realRows = JSON.parse(
          zlib.gunzipSync(fs.readFileSync(realSeedAudit)).toString('utf8')
        ) as Array<Record<string, unknown>>;
        for (const r of realRows) {
          assert.equal(isSecurityAuditLogRowForSeed(r), false, `Real seed leaked security event: ${r.action}`);
          assert.equal(r.actor_user_id ?? null, null, 'Real seed has non-null actor_user_id');
          assert.equal(r.actor_username ?? null, null, 'Real seed has non-null actor_username');
        }
      }
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });
});
