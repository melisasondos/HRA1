import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  ORG_DEDUP_STAGE0_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage0,
  type OrgDedupRollbackReport,
  type Stage0ExecutionReport,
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
          reject(new Error('Timed out waiting for running server org dedup Stage 0 response.'));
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

function printStage0Report(report: Stage0ExecutionReport): void {
  console.log('\n=== STAGE 0 ORGANIZATIONAL DEDUPLICATION REPORT ===');
  console.log(`batch_id: ${report.batchId}`);
  console.log(`executedAt: ${report.executedAt} | atomic: ${report.transactionAtomic} | auditRows: ${report.auditRowsWritten}`);
  console.log(
    `Active complexes: ${report.beforeCounts.complexes} -> ${report.afterCounts.complexes}`
  );
  console.log(`Active units:     ${report.beforeCounts.units} -> ${report.afterCounts.units}`);
  console.log(`Active jobs:      ${report.beforeCounts.jobs} -> ${report.afterCounts.jobs}`);
  console.log(
    `RFR total:        ${report.beforeCounts.riskFactorResults} -> ${report.afterCounts.riskFactorResults}`
  );

  console.log('\n=== DEACTIVATED COMPLEXES ===');
  for (const c of report.deactivatedComplexes) {
    console.log(`  - ${c.id} (${c.name}) -> merged into ${c.mergedIntoComplexId} (${c.mergedIntoComplexName})`);
  }

  console.log('\n=== CREATED UNITS ===');
  for (const u of report.createdUnits) {
    console.log(`  - ${u.id} (${u.name}) under ${u.complexId} (${u.complexName}) | is_official=${u.isOfficial}, source=${u.source}`);
  }

  console.log('\n=== UNIT DECISIONS (22 UNITS) ===');
  report.unitDecisions.forEach((d, idx) => {
    console.log(
      `${String(idx + 1).padStart(2, '0')}. [${d.disposition}] ${d.sourceComplexName} / ${d.sourceUnitName} (${d.sourceUnitId}) -> ${d.targetComplexName} / ${d.targetUnitName} (${d.targetUnitId}) | jobs=${d.jobsTransferred}, rfr=${d.rfrTransferred}, actsTagged=${d.activitiesTagged}${d.queuedForReview ? ` | QUEUED:${d.reviewTag}` : ''}${d.matchedOfficialJobId ? ` | matchedJob=${d.matchedOfficialJobId}:${d.matchedOfficialJobTitle}` : ''}`
    );
  });

  console.log('\n=== OVERLAP REPORT: رنگ و سند بلاست (CMP-SRV) vs رنگ و سند پلاست (CMP-SPT) ===');
  const ov = report.blastOverlapWithRepairSupport;
  console.log(`  New unit jobs (${ov.newUnitJobs.length}): ${ov.newUnitJobs.map((j) => `${j.id}:${j.title}`).join(' | ')}`);
  console.log(`  SPT unit jobs (${ov.existingSptUnitJobs.length}): ${ov.existingSptUnitJobs.map((j) => `${j.id}:${j.title}`).join(' | ')}`);
  console.log(`  Overlapping pairs (${ov.overlappingJobPairs.length}): ${ov.overlappingJobPairs.map((p) => `${p.srvJobTitle} <-> ${p.sptJobTitle} (${p.sptJobId})`).join(' | ')}`);

  console.log(`\n=== unit_mapping_review_queue (${report.unitMappingReviewQueue.length} pending rows) ===`);
  report.unitMappingReviewQueue.forEach((q, idx) => {
    console.log(
      `${String(idx + 1).padStart(2, '0')}. id=${q.id} | [${q.reviewTag}] ${q.sourceComplexName} / ${q.sourceUnitName} (${q.sourceUnitId}) -> target=${q.targetComplexName} | suggested=${q.suggestedUnitName || '-'} (${q.suggestedUnitId || '-'}) | jobs=${q.jobsCount}, rfr=${q.rfrCount} | status=${q.status}`
    );
  });
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const rollbackFlagIndex = args.indexOf('--rollback');
  const isRollback = rollbackFlagIndex >= 0;
  const rollbackBatchId =
    isRollback && args[rollbackFlagIndex + 1] ? args[rollbackFlagIndex + 1] : ORG_DEDUP_STAGE0_BATCH_ID;

  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Org Dedup Stage 0] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  if (isRollback) {
    let rollbackReport = await tryRunViaRunningServer<OrgDedupRollbackReport>({
      action: 'rollback_org_dedup_batch',
      batchId: rollbackBatchId,
    });
    if (rollbackReport) {
      console.log('[Org Dedup Stage 0] Rollback executed inside active server process via CLI IPC.');
    } else {
      console.log('[Org Dedup Stage 0] Executing rollback directly against database.');
      await localDb.init({ skipBackgroundPostgresSync: true });
      await initLocalPostgresDatabase();
      rollbackReport = await rollbackOrgDeduplicationBatchById(rollbackBatchId, { syncLocalDb: true });
      await closeDbConnections();
    }
    console.log(JSON.stringify(rollbackReport, null, 2));
    return;
  }

  let report = await tryRunViaRunningServer<Stage0ExecutionReport>({
    action: 'run_org_dedup_stage0',
  });
  if (report) {
    console.log('[Org Dedup Stage 0] Executed safely inside active server process via CLI IPC.');
  } else {
    console.log('[Org Dedup Stage 0] No running server IPC socket found; executing directly against database.');
    await localDb.init({ skipBackgroundPostgresSync: true });
    await initLocalPostgresDatabase();
    report = await runOrgDeduplicationStage0({ syncLocalDb: true });
    await closeDbConnections();
  }

  printStage0Report(report);
}

main().catch((err) => {
  console.error('[Org Dedup Stage 0] Error:', err);
  process.exit(1);
});
