import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { runDemoSeed, type DemoSeedSummary } from '../src/db/demoSeed.ts';

dotenv.config();

function getCliSocketCandidates(): string[] {
  const tmpDir = os.tmpdir();
  const preferredPorts = Array.from(
    new Set(
      [process.env.DEFAULT_APP_PORT, '3000', process.env.PORT].filter(
        (p): p is string => Boolean(p && p.trim())
      )
    )
  ).map((p) => path.join(tmpDir, `petro-hra-cli-${p.trim()}.sock`));

  let scanned: string[] = [];
  try {
    scanned = fs
      .readdirSync(tmpDir)
      .filter((name) => /^petro-hra-cli-\d+\.sock$/.test(name))
      .map((name) => path.join(tmpDir, name));
  } catch {
    scanned = [];
  }

  return Array.from(new Set([...preferredPorts, ...scanned])).filter((p) => fs.existsSync(p));
}

async function tryRunViaRunningServer(): Promise<DemoSeedSummary | null> {
  const candidates = getCliSocketCandidates();
  for (const sockPath of candidates) {
    const attempt = await new Promise<DemoSeedSummary | null>((resolve, reject) => {
      const client = net.createConnection(sockPath);
      let buffer = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.destroy();
          reject(new Error('Timed out waiting for running server demo seed response.'));
        }
      }, 120000);

      client.on('connect', () => {
        client.write(JSON.stringify({ action: 'seed' }) + '\n');
      });

      client.on('data', (chunk) => {
        buffer += chunk.toString('utf-8');
        const nlIdx = buffer.indexOf('\n');
        if (nlIdx !== -1 && !settled) {
          settled = true;
          clearTimeout(timer);
          const line = buffer.slice(0, nlIdx).trim();
          client.end();
          try {
            const parsed = JSON.parse(line) as {
              ok: boolean;
              result?: DemoSeedSummary;
              error?: string;
            };
            if (!parsed.ok || !parsed.result) {
              reject(new Error(parsed.error || 'Unknown error from running server'));
            } else {
              resolve(parsed.result);
            }
          } catch (err) {
            reject(err);
          }
        }
      });

      client.on('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(null);
        }
      });
    });
    if (attempt) return attempt;
  }
  return null;
}

async function main(): Promise<void> {
  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Seed Demo] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  const viaServer = await tryRunViaRunningServer();
  const summary = viaServer ?? (await runDemoSeed());

  console.log(
    viaServer
      ? '[Seed Demo] Executed via active server instance.'
      : '[Seed Demo] Executed directly against database.'
  );
  console.log(JSON.stringify(summary, null, 2));
}

main()
  .catch((err: unknown) => {
    console.error('[Seed Demo] Fatal error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
