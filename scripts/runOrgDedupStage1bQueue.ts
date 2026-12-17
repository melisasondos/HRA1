import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage1bQueueResolutions,
  type OrgDedupRollbackReport,
  type Stage1bExecutionReport,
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
          reject(new Error('Timed out waiting for running server org dedup Stage 1b response.'));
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

function printStage1bReport(report: Stage1bExecutionReport): void {
  console.log('\n=== STAGE 1B UNIT QUEUE RESOLUTIONS REPORT ===');
  console.log(`batch_id: ${report.batchId}`);
  console.log(`executedAt: ${report.executedAt} | atomic: ${report.transactionAtomic} | auditRows: ${report.auditRowsWritten}`);
  console.log(`Active complexes: ${report.beforeCounts.complexes} -> ${report.afterCounts.complexes}`);
  console.log(`Active units:     ${report.beforeCounts.units} -> ${report.afterCounts.units}`);
  console.log(`Active jobs:      ${report.beforeCounts.jobs} -> ${report.afterCounts.jobs}`);
  console.log(`RFR total:        ${report.beforeCounts.riskFactorResults} -> ${report.afterCounts.riskFactorResults}`);

  console.log(`\n=== 1) APPROVED EXPLICIT QUEUE UNIT MERGES (${report.approvedUnitMerges.length}) ===`);
  report.approvedUnitMerges.forEach((m, i) => {
    console.log(
      `${String(i + 1).padStart(2, '0')}. queue_id=${m.queueId} | ${m.complexName} / ${m.sourceUnitName} (${m.sourceUnitId}) -> ${m.targetUnitName} (${m.targetUnitId})${m.overrodeSuggestion ? ' [OVERRIDDEN->تعمیرگاه سنگین]' : ''} | jobs=${m.jobsTransferred}, rfr=${m.rfrTransferred}, actsTagged=${m.activitiesTagged}`
    );
  });

  console.log(`\n=== 2) CENTRAL TREATMENT SPLIT (id=${report.centralTreatmentSplit.queueId}: ${report.centralTreatmentSplit.sourceUnitName}) ===`);
  report.centralTreatmentSplit.jobs.forEach((j, i) => {
    console.log(
      `${i + 1}. ${j.jobTitle} (${j.jobId}, wc=${j.workerCount}, rfr=${j.rfrCount}) -> ${j.targetUnitName} (${j.targetUnitId}) | matched=${j.matchedOfficialJobTitle || '-'} (${j.matchedOfficialJobId || '-'}) | ${j.method}`
    );
  });

  console.log(`\n=== 3) NUTRITION MERGE (id=${report.nutritionMerge.mergedQueueId} -> id=${report.nutritionMerge.targetQueueId}) ===`);
  console.log(JSON.stringify(report.nutritionMerge, null, 2));

  console.log(`\n=== 4) REMAINING PENDING UNIT QUEUE ROWS (${report.pendingQueueRows.length}) ===`);
  report.pendingQueueRows.forEach((q, i) => {
    console.log(
      `${i + 1}. id=${q.id} | [${q.reviewTag}] ${q.sourceComplexName} / ${q.sourceUnitName} (${q.sourceUnitId}) | jobs=${q.jobsCount}, rfr=${q.rfrCount}`
    );
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const rollbackFlagIndex = args.indexOf('--rollback');
  const isRollback = rollbackFlagIndex >= 0;
  const rollbackBatchId =
    isRollback && args[rollbackFlagIndex + 1]
      ? args[rollbackFlagIndex + 1]
      : ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID;

  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Org Dedup Stage 1b] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  if (isRollback) {
    let rollbackReport = await tryRunViaRunningServer<OrgDedupRollbackReport>({
      action: 'rollback_org_dedup_batch',
      batchId: rollbackBatchId,
    });
    if (rollbackReport) {
      console.log('[Org Dedup Stage 1b] Rollback executed inside active server process via CLI IPC.');
    } else {
      console.log('[Org Dedup Stage 1b] Executing rollback directly against database.');
      await localDb.init({ skipBackgroundPostgresSync: true });
      await initLocalPostgresDatabase();
      rollbackReport = await rollbackOrgDeduplicationBatchById(rollbackBatchId, { syncLocalDb: true });
      await closeDbConnections();
    }
    console.log(JSON.stringify(rollbackReport, null, 2));
    return;
  }

  let report = await tryRunViaRunningServer<Stage1bExecutionReport>({
    action: 'run_org_dedup_stage1b_queue',
  });
  if (report) {
    console.log('[Org Dedup Stage 1b] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[Org Dedup Stage 1b] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await runOrgDeduplicationStage1bQueueResolutions({ syncLocalDb: true });
    await closeDbConnections();
  }

  printStage1bReport(report);
}

main().catch((err) => {
  console.error('[Org Dedup Stage 1b] Error:', err);
  process.exit(1);
});
