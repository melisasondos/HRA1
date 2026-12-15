import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  ORG_DEDUP_STAGE1_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage1,
  type OrgDedupRollbackReport,
  type Stage1ExecutionReport,
} from '../src/server/orgDeduplicationService.ts';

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
          reject(new Error('Timed out waiting for running server org dedup Stage 1 response.'));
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
            const parsed = JSON.parse(line) as {
              ok: boolean;
              result?: T;
              error?: string;
            };
            if (!parsed.ok || parsed.result === undefined) {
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

function printStage1Report(report: Stage1ExecutionReport): void {
  console.log('\n=== STAGE 1 ORGANIZATIONAL DEDUPLICATION REPORT ===');
  console.log(`batch_id: ${report.batchId}`);
  console.log(`executedAt: ${report.executedAt} | atomic: ${report.transactionAtomic} | auditRows: ${report.auditRowsWritten}`);
  console.log(`Active complexes: ${report.beforeCounts.complexes} -> ${report.afterCounts.complexes}`);
  console.log(`Active units:     ${report.beforeCounts.units} -> ${report.afterCounts.units}`);
  console.log(`Active jobs:      ${report.beforeCounts.jobs} -> ${report.afterCounts.jobs}`);
  console.log(`RFR total:        ${report.beforeCounts.riskFactorResults} -> ${report.afterCounts.riskFactorResults}`);

  console.log(`\n=== DECISION 1: APPROVED 7 WAREHOUSE QUEUE ROWS ===`);
  report.approvedWarehouseQueueRows.forEach((q, i) => {
    console.log(
      `  ${i + 1}. queue_id=${q.queueId} | ${q.sourceUnitName} (${q.sourceUnitId}) -> ${q.resolvedUnitId} | jobs=${q.jobsCount}, rfr=${q.rfrCount}`
    );
  });

  console.log('\n=== DECISION 2: PAINT WORKSHOP OPTION A (رنگ و سند بلاست -> رنگ و سند پلاست) ===');
  const pw = report.paintWorkshopMerge;
  console.log(`  Deactivated unit: ${pw.sourceUnitName} (${pw.sourceUnitId}) -> ${pw.targetComplexName} / ${pw.targetUnitName} (${pw.targetUnitId})`);
  pw.mergedJobs.forEach((m, i) => {
    console.log(
      `  ${i + 1}. ${m.sourceJobTitle} (${m.sourceJobId}) -> ${m.targetJobTitle} (${m.targetJobId}) | acts=${m.activitiesMoved}, exp=${m.exposuresMoved}, ra=${m.assessmentsMoved}, rfr=${m.rfrMoved}`
    );
  });

  console.log('\n=== DECISION 3: STAGE 1 UNIT MERGES SUMMARY ===');
  console.log(JSON.stringify(report.summaryByCategory, null, 2));

  console.log(`\n=== MERGED UNITS (${report.unitMerges.length}: الف=${report.summaryByCategory.categoryACount}, ب=${report.summaryByCategory.categoryBCount}) ===`);
  report.unitMerges.forEach((u, idx) => {
    console.log(
      `${String(idx + 1).padStart(2, '0')}. [${u.category}] ${u.complexName} / ${u.sourceUnitName} (${u.sourceUnitId}) -> ${u.targetUnitName} (${u.targetUnitId}) | jobs=${u.jobsTransferred}, rfr=${u.rfrTransferred}, actsTagged=${u.activitiesTagged} | ${u.method}`
    );
  });

  console.log(`\n=== PENDING unit_mapping_review_queue (${report.pendingQueueRows.length} rows awaiting review) ===`);
  report.pendingQueueRows.forEach((q, idx) => {
    console.log(
      `${String(idx + 1).padStart(2, '0')}. id=${q.id} | [${q.reviewTag}] ${q.sourceComplexName} / ${q.sourceUnitName} (${q.sourceUnitId}) -> suggested=${q.suggestedUnitName || '-'} (${q.suggestedUnitId || '-'}) | jobs=${q.jobsCount}, rfr=${q.rfrCount}`
    );
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const rollbackFlagIndex = args.indexOf('--rollback');
  const isRollback = rollbackFlagIndex >= 0;
  const rollbackBatchId =
    isRollback && args[rollbackFlagIndex + 1] ? args[rollbackFlagIndex + 1] : ORG_DEDUP_STAGE1_BATCH_ID;

  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Org Dedup Stage 1] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  if (isRollback) {
    let rollbackReport = await tryRunViaRunningServer<OrgDedupRollbackReport>({
      action: 'rollback_org_dedup_batch',
      batchId: rollbackBatchId,
    });
    if (rollbackReport) {
      console.log('[Org Dedup Stage 1] Rollback executed inside active server process via CLI IPC.');
    } else {
      console.log('[Org Dedup Stage 1] Executing rollback directly against database.');
      await localDb.init({ skipBackgroundPostgresSync: true });
      await initLocalPostgresDatabase();
      rollbackReport = await rollbackOrgDeduplicationBatchById(rollbackBatchId, { syncLocalDb: true });
      await closeDbConnections();
    }
    console.log(JSON.stringify(rollbackReport, null, 2));
    return;
  }

  let report = await tryRunViaRunningServer<Stage1ExecutionReport>({
    action: 'run_org_dedup_stage1',
  });
  if (report) {
    console.log('[Org Dedup Stage 1] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[Org Dedup Stage 1] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await runOrgDeduplicationStage1({ syncLocalDb: true });
    await closeDbConnections();
  }

  printStage1Report(report);
}

main().catch((err) => {
  console.error('[Org Dedup Stage 1] Error:', err);
  process.exit(1);
});
