import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  ORG_DEDUP_STAGE2_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage2,
  type OrgDedupRollbackReport,
  type Stage2ExecutionReport,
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
          reject(new Error('Timed out waiting for running server org dedup Stage 2 response.'));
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

function printStage2Report(report: Stage2ExecutionReport): void {
  console.log('\n=== STAGE 2 JOB DEDUPLICATION REPORT ===');
  console.log(`batch_id: ${report.batchId}`);
  console.log(`executedAt: ${report.executedAt} | atomic: ${report.transactionAtomic} | auditRows: ${report.auditRowsWritten}`);
  console.log(`Active complexes: ${report.beforeCounts.complexes} -> ${report.afterCounts.complexes}`);
  console.log(`Active units:     ${report.beforeCounts.units} -> ${report.afterCounts.units}`);
  console.log(`Active jobs:      ${report.beforeCounts.jobs} -> ${report.afterCounts.jobs} (official=${report.authoritativeOfficialJobsCount}, nonOfficial=${report.afterCounts.jobs - report.authoritativeOfficialJobsCount})`);
  console.log(`RFR table:        ${report.beforeCounts.riskFactorResults} -> ${report.afterCounts.riskFactorResults}`);
  console.log(`BI views:         vw_fact_risk=${report.vwFactRiskCount}, vw_dim_org=${report.vwDimOrgCount}`);

  console.log('\n=== SUMMARY METRICS ===');
  console.log(JSON.stringify(report.summary, null, 2));

  console.log(`\n=== MANY-TO-ONE GROUPS (${report.manyToOneGroups.length}) ===`);
  report.manyToOneGroups.forEach((g, i) => {
    console.log(
      `${String(i + 1).padStart(2, '0')}. [${g.unitName}] ${g.targetJobTitle} (${g.targetJobId}) officialWc=${g.officialWorkerCount}, profileHc=${g.accumulatedProfileHeadcount} <- ${g.mergedSources.map((s) => `${s.title}[${s.workerCount}, rfr=${s.rfrMoved}]`).join(' + ')}`
    );
  });

  console.log('\n=== CONFIDENT CATEGORY ب AUTO-MERGED ===');
  report.mergedJobs
    .filter((m) => m.category === 'ب' || m.category === 'انبارها')
    .forEach((m, i) => {
      console.log(
        `${String(i + 1).padStart(2, '0')}. [${m.category}] ${m.unitName} | ${m.sourceJobTitle} (${m.sourceWorkerCount}) -> ${m.targetJobTitle} (off=${m.targetOfficialWorkerCount}, prof=${m.targetProfileHeadcountAfter}) | score=${m.score}, rfr=${m.rfrMoved}`
      );
    });

  console.log(`\n=== JOB MATCHING REVIEW QUEUE (${report.queuedReviewJobs.length} pending rows) ===`);
  report.queuedReviewJobs.forEach((q, i) => {
    console.log(
      `${String(i + 1).padStart(2, '0')}. id=${q.queueId} | ${q.complexName} / ${q.unitName} | ${q.profileJobTitle} (${q.profileHeadcount}) -> ${q.candidateOfficialJobTitle || '-'} (${q.candidateOfficialHeadcount ?? '-'}) | score=${q.matchScore}`
    );
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const rollbackFlagIndex = args.indexOf('--rollback');
  const isRollback = rollbackFlagIndex >= 0;
  const rollbackBatchId =
    isRollback && args[rollbackFlagIndex + 1] ? args[rollbackFlagIndex + 1] : ORG_DEDUP_STAGE2_BATCH_ID;

  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Org Dedup Stage 2] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  if (isRollback) {
    let rollbackReport = await tryRunViaRunningServer<OrgDedupRollbackReport>({
      action: 'rollback_org_dedup_batch',
      batchId: rollbackBatchId,
    });
    if (rollbackReport) {
      console.log('[Org Dedup Stage 2] Rollback executed inside active server process via CLI IPC.');
    } else {
      console.log('[Org Dedup Stage 2] Executing rollback directly against database.');
      await localDb.init({ skipBackgroundPostgresSync: true });
      await initLocalPostgresDatabase();
      rollbackReport = await rollbackOrgDeduplicationBatchById(rollbackBatchId, { syncLocalDb: true });
      await closeDbConnections();
    }
    console.log(JSON.stringify(rollbackReport, null, 2));
    return;
  }

  let report = await tryRunViaRunningServer<Stage2ExecutionReport>({
    action: 'run_org_dedup_stage2',
  });
  if (report) {
    console.log('[Org Dedup Stage 2] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[Org Dedup Stage 2] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await runOrgDeduplicationStage2({ syncLocalDb: true });
    await closeDbConnections();
  }

  printStage2Report(report);
}

main().catch((err) => {
  console.error('[Org Dedup Stage 2] Error:', err);
  process.exit(1);
});
