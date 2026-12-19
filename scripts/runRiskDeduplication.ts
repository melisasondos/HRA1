import dotenv from 'dotenv';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import { closeDbConnections, getDatabaseDriverInfo } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  RFR_DELETE_ORPHAN_EMF_BATCH_ID,
  RFR_SOFT_SUPERSEDE_BATCH_ID,
  rollbackRiskDedupBatch,
  runHardDeleteOrphanEmf19,
  runSoftSupersedeDuplicateRisks,
} from '../src/server/riskDeduplicationService.ts';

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
          reject(new Error('Timed out waiting for running server risk dedup response.'));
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
  if (action === 'rfr_delete_orphan_emf_19') return (await runHardDeleteOrphanEmf19()) as T;
  if (action === 'rfr_soft_supersede') return (await runSoftSupersedeDuplicateRisks()) as T;
  if (action === 'rfr_dedup_rollback' && typeof extra?.batchId === 'string') {
    return (await rollbackRiskDedupBatch(extra.batchId)) as T;
  }
  throw new Error(`Unsupported action: ${action}`);
}

async function main() {
  const args = process.argv.slice(2);
  console.log(`[RiskDedup] Driver: ${getDatabaseDriverInfo().engine}`);

  if (args.includes('--rollback')) {
    const idx = args.indexOf('--batch');
    const batchId = idx !== -1 ? args[idx + 1] : '';
    if (!batchId) {
      throw new Error(`Specify --batch ${RFR_SOFT_SUPERSEDE_BATCH_ID} or ${RFR_DELETE_ORPHAN_EMF_BATCH_ID}`);
    }
    const res = await execAction('rfr_dedup_rollback', { batchId });
    console.log('ROLLBACK_RESULT:', JSON.stringify(res, null, 2));
    await closeDbConnections().catch(() => undefined);
    return;
  }

  const emfRes = await execAction('rfr_delete_orphan_emf_19');
  console.log('=== ORPHAN EMF 19 DELETE ===');
  console.log(JSON.stringify(emfRes, null, 2));

  const supersedeRes = await execAction('rfr_soft_supersede');
  console.log('=== SOFT SUPERSEDE DUPLICATES ===');
  console.log(JSON.stringify(supersedeRes, null, 2));

  await closeDbConnections().catch(() => undefined);
}

main().catch(async (err) => {
  console.error('[RiskDedup ERROR]', err);
  await closeDbConnections().catch(() => undefined);
  process.exitCode = 1;
});
