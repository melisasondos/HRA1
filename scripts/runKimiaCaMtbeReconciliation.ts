import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  KIMIA_CA_MTBE_BATCH_ID,
  rollbackKimiaCaMtbeReconciliation,
  runKimiaCaMtbeReconciliation,
  type KimiaReconciliationReport,
} from '../src/server/kimiaCaMtbeReconciliation.ts';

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

async function tryRunViaRunningServer<T>(payload: Record<string, unknown>): Promise<T | null> {
  const candidates = getCliSocketCandidates();
  for (const sockPath of candidates) {
    const attempt = await new Promise<T | null>((resolve, reject) => {
      const client = net.createConnection(sockPath);
      let buffer = '';
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.destroy();
          reject(new Error('Timed out waiting for running server Kimia reconciliation response.'));
        }
      }, 180000);
      client.on('connect', () => {
        client.write(JSON.stringify(payload) + '\n');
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
            const parsed = JSON.parse(line) as { ok: boolean; result?: T; error?: string };
            if (!parsed.ok || parsed.result === undefined) reject(new Error(parsed.error || 'Unknown server error'));
            else resolve(parsed.result);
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

function printReport(report: KimiaReconciliationReport): void {
  console.log('\n=== KIMIA CA & MTBE RECONCILIATION REPORT ===');
  console.log(`batch_id: ${report.batchId} | auditRows: ${report.auditRowsWritten}`);
  console.log(`Total RFR: ${report.totalRfrBefore} -> ${report.totalRfrAfter}`);
  console.log(`Kimia RFR: ${report.kimiaRfrBefore} -> ${report.kimiaRfrAfter} | movedRfr=${report.movedRfrCount}, movedActs=${report.movedActivitiesCount}`);
  console.log(`Kimia active official jobs: ${report.kimiaOfficialJobsAfter} | MTBE non-official extra jobs: ${report.kimiaNonOfficialMtbeJobsAfter}`);
  console.log('By unit:', report.kimiaActiveJobsByUnit);
  console.log('Merged jobs:', report.mergedJobs);
  console.log('Deactivated index sheets:', report.deactivatedIndexSheets);
  console.log('Normalized extra MTBE jobs:', report.normalizedMtbeNonOfficialJobs);
  console.log('Closed queue rows:', report.closedQueueRows);
  console.log('Headcount diff CSV:', report.headcountDiffCsvPath);
  console.log('Headcount diffs:', report.headcountDiffRows.filter((r) => !r.isOfficial || (r.profileHeadcount !== null && r.diff !== 0)));
}

async function main() {
  const isRollback = process.argv.includes('--rollback');
  console.log(`[Kimia] Driver: ${getDatabaseDriverInfo().engine} (${getDatabaseDriverInfo().storageLocation})`);

  const action = isRollback ? 'rollback_kimia_ca_mtbe' : 'run_kimia_ca_mtbe';
  const ipcResult = await tryRunViaRunningServer<KimiaReconciliationReport | { batchId: string; revertedRows: number }>({ action });
  if (ipcResult) {
    console.log('[Kimia] Executed safely inside active server process via CLI IPC.');
    if (isRollback) console.log('Rollback result:', ipcResult);
    else printReport(ipcResult as KimiaReconciliationReport);
    return;
  }

  await initLocalPostgresDatabase();
  if (isRollback) {
    const res = await rollbackKimiaCaMtbeReconciliation();
    console.log(`Rollback complete (${KIMIA_CA_MTBE_BATCH_ID}):`, res);
  } else {
    const report = await runKimiaCaMtbeReconciliation({ syncLocalDb: true, writeCsv: true });
    printReport(report);
  }
  await closeDbConnections();
}

main().catch(async (err) => {
  console.error('[Kimia ERROR]', err);
  await closeDbConnections().catch(() => undefined);
  process.exitCode = 1;
});
