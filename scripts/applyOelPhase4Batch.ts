import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  applyOelPhase4ExpertDecisions,
  type LevelDistributionCounts,
  type OelPhase4ExecutionReport,
} from '../src/server/oelPhase4BatchService.ts';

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

async function tryRunViaRunningServer(): Promise<OelPhase4ExecutionReport | null> {
  const candidates = getCliSocketCandidates();
  for (const sockPath of candidates) {
    const attempt = await new Promise<OelPhase4ExecutionReport | null>((resolve, reject) => {
      const client = net.createConnection(sockPath);
      let buffer = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.destroy();
          reject(new Error('Timed out waiting for running server OEL Phase 4 response.'));
        }
      }, 180000);

      client.on('connect', () => {
        client.write(JSON.stringify({ action: 'apply_oel_phase4' }) + '\n');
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
              result?: OelPhase4ExecutionReport;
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

function fmtCounts(c: LevelDistributionCounts): string {
  return `1=${c.rank1}, 2=${c.rank2}, 3=${c.rank3}, 4=${c.rank4}, 5=${c.rank5}, NULL=${c.unassessed} (total=${c.total})`;
}

function printReport(report: OelPhase4ExecutionReport): void {
  console.log('\n=== OEL PHASE 4 EXECUTION SUMMARY ===');
  console.log(
    `Atomic Tx: ${report.transactionAtomic} | Audit rows: ${report.totalAuditRowsWritten} | risk_factor_results: ${report.totalFactorResultsBefore} -> ${report.totalFactorResultsAfter}`
  );
  console.log(`Group C untouched: ${report.groupCSummary.totalRows} rows (${report.groupCSummary.substanceCount} substances, touched=${report.groupCSummary.touchedRows})`);
  console.log(`CSV (19 EMF rows): ${report.emfReclassificationCsvPath}`);
  console.log(`CSV (Suspicious): ${report.suspiciousReportCsvPath}`);

  console.log('\n=== 19 EMF -> WBGT ROWS (agent قدیم / agent جدید) ===');
  report.emfReclassificationList.forEach((item, idx) => {
    console.log(
      `${String(idx + 1).padStart(2, '0')}. ${item.exposureId} | ${item.complexName} / ${item.unitName} / ${item.jobTitle} | ${item.oldAgentName} -> ${item.newAgentName} | meas=${item.exposureAmount} | oel=${item.oelLimit}`
    );
  });

  console.log('\n=== PER-GROUP BEFORE / AFTER LEVEL COUNTS ===');
  for (const g of report.groups) {
    console.log(`\n[Group ${g.groupKey}] ${g.titleFa}`);
    console.log(
      `  batch_id=${g.batchId} | exp_modified=${g.modifiedExposureRows} | audit=${g.auditLogRows} | rfr_recalc=${g.recalculatedFactorRows} (manual_kept=${g.manualPreservedFactorRows})`
    );
    console.log(`  BEFORE: ${fmtCounts(g.beforeLevels)}`);
    console.log(`  AFTER:  ${fmtCounts(g.afterLevels)}`);
    for (const d of g.details) {
      console.log(`    - ${d}`);
    }
  }

  console.log('\n=== OVERALL BEFORE / AFTER (ALL risk_factor_results) ===');
  console.log(`  BEFORE: ${fmtCounts(report.overallBeforeLevels)}`);
  console.log(`  AFTER:  ${fmtCounts(report.overallAfterLevels)}`);

  console.log('\n=== unit_source BREAKDOWN ===');
  for (const u of report.unitSourceBreakdown) {
    console.log(`  ${u.unitSource}: ${u.count}`);
  }
}

async function main(): Promise<void> {
  const driverInfo = getDatabaseDriverInfo();
  console.log(`[OEL Phase 4] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  let report = await tryRunViaRunningServer();
  if (report) {
    console.log('[OEL Phase 4] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[OEL Phase 4] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await applyOelPhase4ExpertDecisions({ writeReportFiles: true });
  }

  printReport(report);
}

main()
  .catch((err: unknown) => {
    console.error('[OEL Phase 4] Fatal error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
