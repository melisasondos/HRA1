import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  ORG_DEDUP_STAGE3_HQ_CLEANUP_HC_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage3HqCleanupAndHeadcount,
  type OrgDedupRollbackReport,
  type Stage3ExecutionReport,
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
          reject(new Error('Timed out waiting for running server org dedup Stage 3 response.'));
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

function printStage3Report(report: Stage3ExecutionReport): void {
  console.log('\n=== STAGE 3 HQ CLEANUP, RE-MATCHING & OFFICIAL HEADCOUNT BACKFILL REPORT ===');
  console.log(`batch_id: ${report.batchId}`);
  console.log(`executedAt: ${report.executedAt} | atomic: ${report.transactionAtomic} | auditRows: ${report.auditRowsWritten}`);
  console.log(`Active complexes: ${report.beforeCounts.complexes} -> ${report.afterCounts.complexes}`);
  console.log(`Active units:     ${report.beforeCounts.units} -> ${report.afterCounts.units}`);
  console.log(
    `Active jobs:      ${report.beforeCounts.jobs} -> ${report.afterCounts.jobs} (official=${report.authoritativeOfficialJobsCount}, nonOfficial=${report.nonOfficialJobsTotalCount})`
  );
  console.log(`RFR table:        ${report.beforeCounts.riskFactorResults} -> ${report.afterCounts.riskFactorResults}`);
  console.log(`BI views:         vw_fact_risk=${report.vwFactRiskCount}, vw_dim_org=${report.vwDimOrgCount}`);

  console.log(`\n=== 1) NUTRITION UNIT (${report.nutritionUnitCleanup.unitId} - ${report.nutritionUnitCleanup.unitName}) MERGES ===`);
  console.log(
    `Active jobs: ${report.nutritionUnitCleanup.activeJobsBefore} -> ${report.nutritionUnitCleanup.activeJobsAfter} | RFR: ${report.nutritionUnitCleanup.totalRfrBefore} -> ${report.nutritionUnitCleanup.totalRfrAfter}`
  );
  report.nutritionUnitCleanup.merges.forEach((m, i) => {
    console.log(
      `${i + 1}. [${m.normalizedTitle}] ${m.sourceJobTitle} (${m.sourceJobId}, wc=${m.sourceWorkerCount}) -> ${m.targetJobTitle} (${m.targetJobId}, wc=${m.targetWorkerCountBefore}) | logicalHc=${m.logicalWorkerCountAfter}, profileHc=${m.profileHeadcountAfter} (${m.headcountSourceAfter}) | srcRfr=${m.sourceRfrBefore}, dedupedRfr=${m.exactDuplicateRfrRemoved}, movedRfr=${m.distinctRfrMoved}, targetRfrAfter=${m.targetRfrAfter} | closedQueue=[${m.closedDuplicateQueueIds.join(',')}]`
    );
  });

  console.log('\n=== 2) HQ NON-OFFICIAL RE-EVALUATION ===');
  console.log(
    `Evaluated=${report.hqReevaluation.evaluatedNonOfficialCount}, newlyMerged=${report.hqReevaluation.newlyMergedCount}, newlyQueued=${report.hqReevaluation.newlyQueuedCount}, pendingHqQueue=${report.hqReevaluation.totalPendingHqJobQueueCount}, totalPendingJobQueue=${report.hqReevaluation.totalPendingJobQueueCount}`
  );
  report.hqReevaluation.highlightedItems.forEach((item, i) => {
    console.log(
      `${i + 1}. [${item.unitName}] "${item.rawTitle}" -> norm="${item.normalizedTitle}" (wc=${item.workerCount}, rfr=${item.rfrCount}) => ${item.disposition} | queueId=${item.queueId ?? '-'} (new=${item.newlyQueued}) | cand=${item.matchedOfficialJobTitle || '-'} (${item.matchedOfficialUnitName || '-'}, wc=${item.matchedOfficialWorkerCount ?? '-'}, score=${item.matchScore ?? '-'})`
    );
  });

  console.log(`\n=== 3) PRESERVED PENDING UNIT QUEUE ROWS (${report.preservedPendingUnitQueueRows.length}) ===`);
  report.preservedPendingUnitQueueRows.forEach((q) => {
    console.log(`- id=${q.id} | ${q.sourceComplexName} / ${q.sourceUnitName} (${q.sourceUnitId}) | status=${q.status}`);
  });

  console.log(
    `\n=== 4) OFFICIAL ZERO-HEADCOUNT BACKFILL (updated=${report.officialHeadcountBackfill.updatedJobsCount}, alreadyMatching=${report.officialHeadcountBackfill.alreadyMatchingZeroOfficialCount}) ===`
  );
  report.officialHeadcountBackfill.updatedJobs.forEach((j, i) => {
    console.log(
      `${String(i + 1).padStart(2, '0')}. ${j.jobId} | ${j.complexName} / ${j.unitName} / ${j.title} | osa=${j.officialOsaHeadcount} | worker_count: ${j.previousWorkerCount} -> ${j.newWorkerCount} | headcount_source=${j.newHeadcountSource}`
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
      : ORG_DEDUP_STAGE3_HQ_CLEANUP_HC_BATCH_ID;

  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Org Dedup Stage 3] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  if (isRollback) {
    let rollbackReport = await tryRunViaRunningServer<OrgDedupRollbackReport>({
      action: 'rollback_org_dedup_batch',
      batchId: rollbackBatchId,
    });
    if (rollbackReport) {
      console.log('[Org Dedup Stage 3] Rollback executed inside active server process via CLI IPC.');
    } else {
      console.log('[Org Dedup Stage 3] Executing rollback directly against database.');
      await localDb.init({ skipBackgroundPostgresSync: true });
      await initLocalPostgresDatabase();
      rollbackReport = await rollbackOrgDeduplicationBatchById(rollbackBatchId, { syncLocalDb: true });
      await closeDbConnections();
    }
    console.log(JSON.stringify(rollbackReport, null, 2));
    return;
  }

  let report = await tryRunViaRunningServer<Stage3ExecutionReport>({
    action: 'run_org_dedup_stage3_hq_cleanup_hc',
  });
  if (report) {
    console.log('[Org Dedup Stage 3] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[Org Dedup Stage 3] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await runOrgDeduplicationStage3HqCleanupAndHeadcount({ syncLocalDb: true });
    await closeDbConnections();
  }

  printStage3Report(report);
}

main().catch((err) => {
  console.error('[Org Dedup Stage 3] Error:', err);
  process.exit(1);
});
