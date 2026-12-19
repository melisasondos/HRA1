import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  QUEUE_APPROVE_BATCH_ID,
  QUEUE_REJECT_BATCH_ID,
  generateDuplicateRiskMergeProposalCsv,
  getQueueAndJobSummarySnapshot,
  rollbackQueueExpertBatch,
  runQueueExpertApproveA,
  runQueueExpertRejectB,
} from '../src/server/queueExpertDecisionService.ts';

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
          reject(new Error('Timed out waiting for running server queue expert decision response.'));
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
            if (!parsed.ok || parsed.result === undefined) {
              reject(new Error(parsed.error || 'Unknown server error'));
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

async function execAction<T>(action: string, extra?: Record<string, unknown>): Promise<T> {
  const ipc = await tryRunViaRunningServer<T>({ action, ...(extra || {}) });
  if (ipc !== null) return ipc;

  await initLocalPostgresDatabase();
  if (action === 'queue_expert_summary') return (await getQueueAndJobSummarySnapshot()) as T;
  if (action === 'queue_expert_approve_a') return (await runQueueExpertApproveA({ syncLocalDb: true })) as T;
  if (action === 'queue_expert_reject_b') return (await runQueueExpertRejectB({ syncLocalDb: true })) as T;
  if (action === 'queue_expert_proposal_d') return (await generateDuplicateRiskMergeProposalCsv()) as T;
  if (action === 'queue_expert_rollback' && typeof extra?.batchId === 'string') {
    return (await rollbackQueueExpertBatch(extra.batchId, { syncLocalDb: true })) as T;
  }
  throw new Error(`Unsupported action: ${action}`);
}

async function main() {
  const args = process.argv.slice(2);
  console.log(`[QueueDecision] Driver: ${getDatabaseDriverInfo().engine}`);

  if (args.includes('--rollback')) {
    const idx = args.indexOf('--batch');
    const batchId = idx !== -1 ? args[idx + 1] : '';
    if (!batchId) {
      throw new Error(`Specify --batch ${QUEUE_APPROVE_BATCH_ID} or ${QUEUE_REJECT_BATCH_ID}`);
    }
    const res = await execAction('queue_expert_rollback', { batchId });
    console.log('ROLLBACK_RESULT:', JSON.stringify(res, null, 2));
    await closeDbConnections().catch(() => undefined);
    return;
  }

  if (args.includes('--proposal-only')) {
    const res = await execAction('queue_expert_proposal_d');
    console.log('PROPOSAL_D_ONLY:', JSON.stringify(res, null, 2));
    await closeDbConnections().catch(() => undefined);
    return;
  }

  const before = await execAction('queue_expert_summary');
  console.log('=== BEFORE ===');
  console.log(JSON.stringify(before, null, 2));

  const approveA = await execAction('queue_expert_approve_a');
  console.log('=== GROUP A (APPROVE MERGE) ===');
  console.log(JSON.stringify(approveA, null, 2));

  const rejectB = await execAction('queue_expert_reject_b');
  console.log('=== GROUP B (REJECT NON-OFFICIAL) ===');
  console.log(JSON.stringify(rejectB, null, 2));

  const proposalD = await execAction('queue_expert_proposal_d');
  console.log('=== GROUP D (READ-ONLY PROPOSAL) ===');
  console.log(JSON.stringify(proposalD, null, 2));

  const after = await execAction('queue_expert_summary');
  console.log('=== AFTER ===');
  console.log(JSON.stringify(after, null, 2));

  await closeDbConnections().catch(() => undefined);
}

main().catch(async (err) => {
  console.error('[QueueDecision ERROR]', err);
  await closeDbConnections().catch(() => undefined);
  process.exitCode = 1;
});
