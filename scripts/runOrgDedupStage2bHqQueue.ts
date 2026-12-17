import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage2bHqQueueResolutions,
  type OrgDedupRollbackReport,
  type Stage2bExecutionReport,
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
          reject(new Error('Timed out waiting for running server org dedup Stage 2b response.'));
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

function printStage2bReport(report: Stage2bExecutionReport): void {
  console.log('\n=== STAGE 2B HQ QUEUE RESOLUTIONS REPORT (id=1 & id=19) ===');
  console.log(`batch_id: ${report.batchId}`);
  console.log(
    `executedAt: ${report.executedAt} | atomic: ${report.transactionAtomic} | auditRows: ${report.auditRowsWritten} | stage2AlreadyApplied: ${report.stage2AlreadyApplied}`
  );
  console.log(`Active complexes: ${report.beforeCounts.complexes} -> ${report.afterCounts.complexes}`);
  console.log(`Active units:     ${report.beforeCounts.units} -> ${report.afterCounts.units}`);
  console.log(
    `Active jobs:      ${report.beforeCounts.jobs} -> ${report.afterCounts.jobs} (official=${report.authoritativeOfficialJobsCount}, nonOfficial=${report.nonOfficialJobsTotalCount})`
  );
  console.log(`RFR table:        ${report.beforeCounts.riskFactorResults} -> ${report.afterCounts.riskFactorResults}`);
  console.log(`BI views:         vw_fact_risk=${report.vwFactRiskCount}, vw_dim_org=${report.vwDimOrgCount}`);

  console.log('\n=== CLOSED HQ QUEUE ROWS ===');
  report.closedQueueRows.forEach((q) => {
    console.log(
      `- id=${q.queueId} | ${q.unitName} (${q.unitId}) | ${q.complexName} (${q.complexId}) | status: ${q.previousStatus} -> ${q.newStatus} | jobs=${q.jobsCount}, rfr=${q.rfrCount}`
    );
  });

  console.log(`\n=== JOB-FIRST EVALUATION AGAINST CMP-HQ OFFICIAL LIST (${report.jobFirstEvaluations.length} jobs) ===`);
  report.jobFirstEvaluations.forEach((j, i) => {
    console.log(
      `${String(i + 1).padStart(2, '0')}. [${j.unitName}] ${j.jobTitle} (${j.jobId}, wc=${j.workerCount}, rfr=${j.rfrCount}) -> ${j.disposition} | is_official=${j.isOfficial} | cand=${j.matchedOfficialJobTitle || '-'} (${j.matchedOfficialUnitName || '-'}, wc=${j.matchedOfficialWorkerCount ?? '-'}, score=${j.matchScore ?? '-'})`
    );
  });

  console.log(`\n=== NON-OFFICIAL PASSPORT JOBS LIST (${report.nonOfficialJobsOutsideOfficialList.length}) ===`);
  report.nonOfficialJobsOutsideOfficialList.forEach((j, i) => {
    console.log(
      `${String(i + 1).padStart(2, '0')}. ${j.unitName} | ${j.title} (${j.id}) | wc=${j.workerCount}, rfr=${j.rfrCount} | is_official=${j.isOfficial}, source=${j.source}${j.hasPendingCandidateInQueue ? ` | queueCand: ${j.candidateSummary}` : ''}`
    );
  });

  console.log(`\n=== REMAINING PENDING UNIT QUEUE ROWS (${report.remainingPendingUnitQueueRows.length}) ===`);
  report.remainingPendingUnitQueueRows.forEach((q, i) => {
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
      : ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID;

  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Org Dedup Stage 2b] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  if (isRollback) {
    let rollbackReport = await tryRunViaRunningServer<OrgDedupRollbackReport>({
      action: 'rollback_org_dedup_batch',
      batchId: rollbackBatchId,
    });
    if (rollbackReport) {
      console.log('[Org Dedup Stage 2b] Rollback executed inside active server process via CLI IPC.');
    } else {
      console.log('[Org Dedup Stage 2b] Executing rollback directly against database.');
      await localDb.init({ skipBackgroundPostgresSync: true });
      await initLocalPostgresDatabase();
      rollbackReport = await rollbackOrgDeduplicationBatchById(rollbackBatchId, { syncLocalDb: true });
      await closeDbConnections();
    }
    console.log(JSON.stringify(rollbackReport, null, 2));
    return;
  }

  let report = await tryRunViaRunningServer<Stage2bExecutionReport>({
    action: 'run_org_dedup_stage2b_hq_queue',
  });
  if (report) {
    console.log('[Org Dedup Stage 2b] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[Org Dedup Stage 2b] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await runOrgDeduplicationStage2bHqQueueResolutions({ syncLocalDb: true });
    await closeDbConnections();
  }

  printStage2bReport(report);
}

main().catch((err) => {
  console.error('[Org Dedup Stage 2b] Error:', err);
  process.exit(1);
});
