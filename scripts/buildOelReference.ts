import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  generateAndSaveOelReference,
  type OelReferenceBuildReport,
} from '../src/server/oelReferenceService.ts';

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

async function tryRunViaRunningServer(): Promise<OelReferenceBuildReport | null> {
  const candidates = getCliSocketCandidates();
  for (const sockPath of candidates) {
    const attempt = await new Promise<OelReferenceBuildReport | null>((resolve, reject) => {
      const client = net.createConnection(sockPath);
      let buffer = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.destroy();
          reject(new Error('Timed out waiting for running server OEL reference response.'));
        }
      }, 180000);

      client.on('connect', () => {
        client.write(JSON.stringify({ action: 'build_oel_reference' }) + '\n');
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
              result?: OelReferenceBuildReport;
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

function printReport(report: OelReferenceBuildReport): void {
  console.log('\n=== OEL REFERENCE SUMMARY ===');
  console.log(
    `Total agent rows: ${report.totalReferenceRows} | clean: ${report.cleanCount} | conflict: ${report.conflictCount} | source numeric rows: ${report.totalSourceOelRows}`
  );
  console.log(
    `risk_factor_results integrity -> before: ${report.riskFactorResultsCountBefore} | after: ${report.riskFactorResultsCountAfter}`
  );

  console.log('\n=== TEXT TABLE ===');
  for (const r of report.rows) {
    console.log(
      `${r.agentKey.padEnd(18)} | ${r.canonicalName.padEnd(28)} | val=${String(r.oelValue ?? '—').padEnd(6)} | unit=${(r.unit ?? 'نامشخص').padEnd(8)} | basis=${r.basis.padEnd(6)} | rows=${String(r.sourceRowCount).padEnd(4)} | ${r.conflict ? 'CONFLICT' : 'OK'} | ${r.distinctOelsText}`
    );
  }

  console.log('\n=== CSV OUTPUT ===');
  console.log(report.csv);
}

async function main(): Promise<void> {
  const driverInfo = getDatabaseDriverInfo();
  console.log(`[OEL Reference] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  let report = await tryRunViaRunningServer();
  if (report) {
    console.log('[OEL Reference] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[OEL Reference] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await generateAndSaveOelReference();
  }

  printReport(report);
}

main()
  .catch((err: unknown) => {
    console.error('[OEL Reference] Fatal error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
