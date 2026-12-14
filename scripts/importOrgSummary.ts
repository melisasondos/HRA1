import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  importOrgSummaryFromFile,
  type OrgSummaryImportReport,
} from '../src/server/orgSummaryImportService.ts';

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

async function tryRunViaRunningServer(): Promise<OrgSummaryImportReport | null> {
  const candidates = getCliSocketCandidates();
  for (const sockPath of candidates) {
    const attempt = await new Promise<OrgSummaryImportReport | null>((resolve, reject) => {
      const client = net.createConnection(sockPath);
      let buffer = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.destroy();
          reject(new Error('Timed out waiting for running server org-summary import response.'));
        }
      }, 180000);

      client.on('connect', () => {
        client.write(JSON.stringify({ action: 'import_org_summary' }) + '\n');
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
              result?: OrgSummaryImportReport;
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

function printReport(report: OrgSummaryImportReport): void {
  console.log('\n=== ORG SUMMARY IMPORT REPORT ===');
  console.log(`Source: ${report.source}`);
  console.log(`File: ${report.filePath}`);
  console.log(`org_summary_complex upserted: ${report.complexRowsUpserted}`);
  console.log(`org_summary_assessment total: ${report.assessmentRowsTotal}`);
  console.log(
    `Match summary -> exact: ${report.exactCount} | partial: ${report.partialCount} | unmatched: ${report.unmatchedCount}`
  );
  console.log(
    `risk_factor_results integrity -> before: ${report.riskFactorResultsCountBefore} | after: ${report.riskFactorResultsCountAfter}`
  );

  console.log('\n=== PARTIAL BREAKDOWN BY REASON ===');
  for (const [reason, count] of Object.entries(report.partialBreakdownByReason)) {
    console.log(`  - ${reason}: ${count}`);
    const samples = report.partialSamplesByReason[reason] ?? [];
    for (const s of samples.slice(0, 3)) {
      console.log(
        `      sample: [${s.complex} / ${s.unit ?? 'NULL'} / ${s.job}] -> [${s.matchedComplex} / ${s.matchedUnit} / ${s.matchedJob}] (${s.matchedJobId})`
      );
    }
  }

  console.log(`\n=== UNMATCHED ROWS (${report.unmatchedRows.length}) ===`);
  for (const u of report.unmatchedRows) {
    console.log(
      `  - [${u.complex} / ${u.unit ?? 'NULL'} / ${u.job}] risks=${u.risksTotal} (${u.acceptable}/${u.low}/${u.medium}) reason=${u.reason}`
    );
  }

  console.log('\n=== PER-COMPLEX SUMMARY (org_summary_complex vs matched jobs) ===');
  for (const c of report.complexSummaryRows) {
    console.log(
      `  - ${c.complex} (${c.matchedComplexId ?? 'UNMATCHED'}): official jobs=${c.jobsUpdated}, risks=${c.risksTotal} (acc=${c.acceptable}, low=${c.low}, med=${c.medium}) | imported_rows=${c.importedJobRows} (exact=${c.matchedJobRowsExact}, partial=${c.matchedJobRowsPartial}, unmatched=${c.unmatchedJobRows})`
    );
  }
}

async function main(): Promise<void> {
  const driverInfo = getDatabaseDriverInfo();
  console.log(`[OrgSummary Import] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  let report = await tryRunViaRunningServer();
  if (report) {
    console.log('[OrgSummary Import] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[OrgSummary Import] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await importOrgSummaryFromFile();
  }

  printReport(report);
}

main()
  .catch((err: unknown) => {
    console.error('[OrgSummary Import] Fatal error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
