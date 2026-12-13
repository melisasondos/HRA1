import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  recalculateAllCohraRisksAndCollectDiagnostics,
  type CohraRecalculateDiagnostics,
} from '../src/server/cohraRecalculateService.ts';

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

async function tryRunViaRunningServer(): Promise<CohraRecalculateDiagnostics | null> {
  const candidates = getCliSocketCandidates();
  for (const sockPath of candidates) {
    const attempt = await new Promise<CohraRecalculateDiagnostics | null>((resolve, reject) => {
      const client = net.createConnection(sockPath);
      let buffer = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.destroy();
          reject(new Error('Timed out waiting for running server COHRA recalculation response.'));
        }
      }, 180000);

      client.on('connect', () => {
        client.write(JSON.stringify({ action: 'recalculate_cohra' }) + '\n');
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
              result?: CohraRecalculateDiagnostics;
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

function printDiagnosticsReport(diag: CohraRecalculateDiagnostics): void {
  console.log('\n=== SUMMARY ===');
  console.log(JSON.stringify(diag.summary, null, 2));

  console.log('\n=== 1) CROSS-TAB: initial_level_rank (1..5 + NULL) x evaluation_text ===');
  for (const row of diag.crossTab.rows) {
    console.log(
      `rank=${row.initialLevelRank ?? 'NULL'} (${row.levelLabelFa}) | count=${row.rowCount} | eval=${row.evaluationText}`
    );
  }
  console.log(`Contradictions count: ${diag.crossTab.contradictionsCount}`);
  if (diag.crossTab.contradictionsSample.length > 0) {
    console.log('Contradictions sample:');
    console.log(JSON.stringify(diag.crossTab.contradictionsSample, null, 2));
  }

  console.log('\n=== 2) DISTRIBUTION: category x level (1..5 + unassessed) ===');
  for (const d of diag.categoryDistribution) {
    console.log(
      `${d.category.padEnd(13)} | 1:${d.rank1} | 2:${d.rank2} | 3:${d.rank3} | 4:${d.rank4} | 5:${d.rank5} | unassessed:${d.unassessed} | total:${d.total}`
    );
  }

  console.log(`\n=== 3) COMPLETE LIST OF UNKNOWN / GARBAGE AGENTS (${diag.unknownAgents.length}) ===`);
  for (const u of diag.unknownAgents) {
    console.log(
      `[${u.category}] "${u.agentName}" | rows=${u.rowCount} | garbageOrControl=${u.isGarbageOrControl} | eval=${u.sampleEvaluationText ?? '—'}`
    );
  }

  console.log('\n=== 4a) NOISE SAMPLES (5 rows) ===');
  console.log(JSON.stringify(diag.noiseSamples, null, 2));

  console.log('\n=== 4b) SULFURIC ACID SAMPLES (5 rows) ===');
  console.log(JSON.stringify(diag.sulfuricAcidSamples, null, 2));
}

async function main(): Promise<void> {
  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Recalculate COHRA] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  let diag = await tryRunViaRunningServer();
  if (diag) {
    console.log('[Recalculate COHRA] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[Recalculate COHRA] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    diag = await recalculateAllCohraRisksAndCollectDiagnostics();
  }

  printDiagnosticsReport(diag);
}

main()
  .catch((err: unknown) => {
    console.error('[Recalculate COHRA] Fatal error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
