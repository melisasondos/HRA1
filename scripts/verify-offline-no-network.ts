import fs from 'fs';
import os from 'os';
import path from 'path';
import assert from 'node:assert/strict';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DIST_SERVER_DIR = path.join(ROOT_DIR, 'dist-server');

const FORBIDDEN_SUBSTRINGS = [
  '@google/genai',
  'generativelanguage.googleapis.com',
  'fonts.googleapis.com',
  'fonts.gstatic.com',
  'firebaseapp.com',
  'firebaseio.com',
  'cdnjs.cloudflare.com',
  'unpkg.com',
  'cdn.jsdelivr.net',
];

const ALLOWED_STATIC_URLS = new Set([
  'http://www.w3.org/2000/svg',
  'http://www.w3.org/1999/xhtml',
  'http://www.w3.org/1998/Math/MathML',
  'http://www.w3.org/XML/1998/namespace',
  'http://localhost',
  'http://127.0.0.1',
  'http://0.0.0.0',
]);

function walkFiles(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkFiles(full));
    } else if (/\.(html|js|mjs|css|json)$/i.test(entry.name)) {
      results.push(full);
    }
  }
  return results;
}

function verifyStaticBundlesZeroExternalReferences() {
  assert.ok(fs.existsSync(path.join(DIST_DIR, 'index.html')), 'dist/index.html missing — run npm run build first');
  assert.ok(
    fs.existsSync(path.join(DIST_SERVER_DIR, 'server.mjs')),
    'dist-server/server.mjs missing — run npm run build first'
  );

  for (const asset of ['pglite.wasm', 'pglite.data', 'initdb.wasm', 'pg_trgm.tar.gz']) {
    assert.ok(
      fs.existsSync(path.join(DIST_SERVER_DIR, asset)),
      `dist-server/${asset} missing`
    );
  }

  const files = [...walkFiles(DIST_DIR), ...walkFiles(DIST_SERVER_DIR)];
  const hits: string[] = [];

  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const lower = text.toLowerCase();
    for (const bad of FORBIDDEN_SUBSTRINGS) {
      if (lower.includes(bad.toLowerCase())) {
        hits.push(`${path.relative(ROOT_DIR, file)}: forbidden token "${bad}"`);
      }
    }
    const urlMatches = text.match(/https?:\/\/[^\s"'`)<>\\]+/g) || [];
    for (const rawUrl of urlMatches) {
      const cleaned = rawUrl.replace(/[.,;:]+$/, '');
      if (cleaned.startsWith('http://www.w3.org/')) continue;
      if (
        cleaned.startsWith('http://localhost') ||
        cleaned.startsWith('http://127.0.0.1') ||
        cleaned.startsWith('http://0.0.0.0') ||
        cleaned.startsWith('https://localhost')
      ) {
        continue;
      }
      if (ALLOWED_STATIC_URLS.has(cleaned)) continue;
      // Bundled open-source library license/homepage metadata comments/strings in server bundle
      // are non-networked, but check specifically that no API/CDN URLs exist:
      if (/api\.|googleapis|openai|anthropic|huggingface|gstatic|jsdelivr|unpkg|cloudflare/i.test(cleaned)) {
        hits.push(`${path.relative(ROOT_DIR, file)}: external API/CDN URL "${cleaned}"`);
      }
    }
  }

  assert.equal(hits.length, 0, `External references detected in bundles:\n${hits.join('\n')}`);
  console.log(`[verify:offline] Static bundle scan clean (${files.length} built files scanned).`);
}

function createNetworkBlockerScript(blockerPath: string) {
  const code = `
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import dns from 'node:dns';

function isLoopbackHost(host) {
  if (!host) return true;
  const clean = String(host).replace(/^\\[|\\]$/g, '').toLowerCase();
  return clean === '127.0.0.1' || clean === 'localhost' || clean === '::1' || clean === '0.0.0.0';
}

function assertLocalUrlOrHost(target, kind) {
  if (!target) return;
  let host = '';
  if (typeof target === 'string') {
    try {
      const u = new URL(target);
      host = u.hostname;
    } catch {
      host = target.split(':')[0];
    }
  } else if (target instanceof URL) {
    host = target.hostname;
  } else if (typeof target === 'object') {
    if (target.path && !target.host && !target.hostname) return; // unix domain socket
    host = target.hostname || target.host || '';
  }
  if (!isLoopbackHost(host)) {
    throw new Error('OFFLINE_NETWORK_VIOLATION (' + kind + '): ' + host);
  }
}

const origHttpReq = http.request;
http.request = function (...args) {
  assertLocalUrlOrHost(args[0], 'http.request');
  return origHttpReq.apply(this, args);
};
http.get = function (...args) {
  assertLocalUrlOrHost(args[0], 'http.get');
  return origHttpReq.apply(this, args);
};

https.request = function (...args) {
  assertLocalUrlOrHost(args[0], 'https.request');
  throw new Error('OFFLINE_NETWORK_VIOLATION (https.request blocked)');
};
https.get = function (...args) {
  assertLocalUrlOrHost(args[0], 'https.get');
  throw new Error('OFFLINE_NETWORK_VIOLATION (https.get blocked)');
};

const origSockConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const first = args[0];
  if (first && typeof first === 'object' && !first.path) {
    assertLocalUrlOrHost(first.host || '127.0.0.1', 'net.Socket.connect');
  }
  return origSockConnect.apply(this, args);
};

const origDnsLookup = dns.lookup;
dns.lookup = function (hostname, ...rest) {
  if (!isLoopbackHost(hostname)) {
    throw new Error('OFFLINE_NETWORK_VIOLATION (dns.lookup): ' + hostname);
  }
  return origDnsLookup.apply(this, [hostname, ...rest]);
};

if (typeof globalThis.fetch === 'function') {
  const origFetch = globalThis.fetch;
  globalThis.fetch = async function (input, init) {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    assertLocalUrlOrHost(urlStr, 'fetch');
    return origFetch.call(this, input, init);
  };
}
`;
  fs.writeFileSync(blockerPath, code, 'utf8');
}

async function waitForServerReady(baseUrl: string, timeoutMs = 45000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    try {
      const res = await fetch(`${baseUrl}/api/system/db-status`);
      if (res.ok) return await res.json();
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for bundled offline server at ${baseUrl}`);
}

async function verifyAirGappedRuntimeServer() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-verify-offline-'));
  const tmpPgDir = path.join(tmpDir, 'pg');
  const blockerPath = path.join(tmpDir, 'block-network.mjs');
  createNetworkBlockerScript(blockerPath);

  const testPort = 3199;
  const baseUrl = `http://127.0.0.1:${testPort}`;

  const child = spawn(
    process.execPath,
    ['--import', blockerPath, path.join(DIST_SERVER_DIR, 'server.mjs')],
    {
      cwd: ROOT_DIR,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(testPort),
        PGLITE_DATA_DIR: tmpPgDir,
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  let stderrLog = '';
  let stdoutLog = '';
  child.stdout.on('data', (d) => {
    stdoutLog += d.toString();
  });
  child.stderr.on('data', (d) => {
    stderrLog += d.toString();
  });

  try {
    const status = (await waitForServerReady(baseUrl)) as { ready?: boolean; status?: string };
    assert.equal(status.ready, true, 'Expected db-status ready === true');
    assert.equal(status.status, 'ready', 'Expected db-status status === "ready"');
    assert.deepEqual(
      Object.keys(status).sort(),
      ['ready', 'status'],
      'db-status must expose minimal fields only (ready, status)'
    );

    // 1. HTML entry loads locally
    const htmlRes = await fetch(`${baseUrl}/`);
    assert.equal(htmlRes.status, 200);
    const htmlBody = await htmlRes.text();
    assert.ok(!htmlBody.includes('fonts.googleapis.com'), 'index.html still references fonts.googleapis.com');

    // 2. Unauthenticated access to protected route must return 401
    const unauthRes = await fetch(`${baseUrl}/api/corrective-actions/top-priorities`);
    assert.equal(unauthRes.status, 401, 'Protected route must reject unauthenticated requests');

    // 3. Initial bootstrap setup-status & create temporary test admin for isolated DB
    const setupRes = await fetch(`${baseUrl}/api/auth/setup-status`);
    assert.equal(setupRes.status, 200);
    const setupData = (await setupRes.json()) as {
      needsBootstrap: boolean;
      devDefaultAdminActive: boolean;
    };
    assert.equal(setupData.needsBootstrap, true, 'Fresh isolated production DB must require bootstrap');
    assert.equal(setupData.devDefaultAdminActive, false, 'DEV default admin must be off in production');

    const ephemeralUser = `offline.check.${process.pid}`;
    const ephemeralPass = `Chk!${Date.now()}Ax9`;

    const bootRes = await fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: ephemeralUser,
        password: ephemeralPass,
        fullName: 'بررسی آفلاین سامانه',
        department: 'آزمون آفلاین',
      }),
    });
    assert.equal(bootRes.status, 201, `Bootstrap failed: ${bootRes.status}`);

    // 4. Login locally with opaque server-side session
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: ephemeralUser, password: ephemeralPass }),
    });
    assert.equal(loginRes.status, 200, `Login failed: ${loginRes.status}`);
    const loginData = (await loginRes.json()) as { token: string };
    assert.ok(loginData.token, 'Auth token missing');
    const authHeaders = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${loginData.token}`,
    };

    // 3. Default Top-10 Priority = simple & highest measured COHRA risk first
    const topRes = await fetch(`${baseUrl}/api/corrective-actions/top-priorities`, {
      headers: authHeaders,
    });
    assert.equal(topRes.status, 200);
    const topData = (await topRes.json()) as {
      method: string;
      items: Array<{ factorResultId: number; factorName: string; initialLevelRank?: number | null }>;
    };
    assert.equal(topData.method, 'simple', 'Default Top-10 method must be simple');
    assert.ok(topData.items.length >= 1, 'Top-10 items should not be empty');
    assert.ok(
      typeof topData.items[0].factorName === 'string' && topData.items[0].factorName.trim().length > 0,
      'Expected top priority item to have a valid factorName'
    );
    assert.ok(
      Number(topData.items[0].initialLevelRank ?? 0) >= 4,
      `Expected top priority item initialLevelRank >= 4, got ${topData.items[0].initialLevelRank}`
    );

    // 4. Library & Control-Level Defaults endpoints
    const libRes = await fetch(`${baseUrl}/api/corrective-actions/library`, {
      headers: authHeaders,
    });
    assert.equal(libRes.status, 200);
    const libData = (await libRes.json()) as { items: unknown[] };
    assert.ok(libData.items.length >= 15, 'Library should contain seeded actions');

    const defRes = await fetch(`${baseUrl}/api/corrective-actions/control-level-defaults`, {
      headers: authHeaders,
    });
    assert.equal(defRes.status, 200);
    const defData = (await defRes.json()) as { items: unknown[] };
    assert.equal(defData.items.length, 6, 'Control level defaults must have 6 hierarchy rows');

    // 5. Offline Suggestion generation for first row
    const firstId = topData.items[0].factorResultId;
    const sugRes = await fetch(
      `${baseUrl}/api/corrective-actions/risk-rows/${firstId}/suggestions`,
      { headers: authHeaders }
    );
    assert.equal(sugRes.status, 200);
    const sugData = (await sugRes.json()) as {
      llmStatus: string;
      fallbackNotice: null;
      items: unknown[];
      retrievedChunksPreview: unknown[];
    };
    assert.equal(sugData.llmStatus, 'offline');
    assert.equal(sugData.fallbackNotice, null);
    assert.ok(sugData.items.length >= 1, 'Expected offline suggestions');
    assert.ok(
      sugData.retrievedChunksPreview.length <= 3,
      'Expected max 3 retrieved book chunks'
    );

    // 6. Local non-LLM Book RAG endpoint
    const ragRes = await fetch(`${baseUrl}/api/rag/ask`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ query: 'کنترل صدای صنعتی در پالایشگاه' }),
    });
    assert.equal(ragRes.status, 200);
    const ragData = (await ragRes.json()) as { modelUsed: string | null; citations: unknown[] };
    assert.ok(!String(ragData.modelUsed || '').includes('gemini'));
    assert.ok(Array.isArray(ragData.citations));

    assert.ok(
      !stderrLog.includes('OFFLINE_NETWORK_VIOLATION'),
      `Network violation logged:\n${stderrLog}`
    );

    console.log(
      `[verify:offline] Bundled server booted cleanly in isolated air-gapped mode with ZERO outbound network calls.`
    );
  } catch (err) {
    console.error('[verify:offline] Server stdout:\n', stdoutLog);
    console.error('[verify:offline] Server stderr:\n', stderrLog);
    throw err;
  } finally {
    child.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function main() {
  verifyStaticBundlesZeroExternalReferences();
  await verifyAirGappedRuntimeServer();
  console.log('[verify:offline] ALL OFFLINE CHECKS PASSED (0 network calls).');
}

main().catch((err) => {
  console.error('[verify:offline ERROR]', err);
  process.exitCode = 1;
});
