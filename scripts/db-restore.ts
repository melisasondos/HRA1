import 'dotenv/config';
import fs from 'fs';
import net from 'net';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import {
  APP_ROOT_DIR,
  checkpointDatabase,
  closeDbConnections,
  type SqlParam,
  withDbTransaction,
} from '../src/db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../src/db/postgresLocal.ts';
import { ensureBookRagSchema, ensureRagTelemetrySchema } from '../src/services/bookIngestor.ts';
import { ensureRelationalCohraSchema } from '../src/db/relationalCohraSync.ts';
import { ensureUserManagementSchema } from '../src/server/userSchemaAndMigration.ts';
import type { DatabaseBackupArchive } from './db-backup.ts';
import type { SeedColumnMeta } from './db-export-seed.ts';

function formatParamCast(col: SeedColumnMeta): string {
  if (col.udtName === 'tsvector') return '::tsvector';
  if (col.udtName === 'jsonb') return '::jsonb';
  if (col.udtName === 'json') return '::json';
  if (col.udtName === 'timestamptz') return '::timestamptz';
  return '';
}

function serializeParamValue(val: unknown, col: SeedColumnMeta): SqlParam {
  if (val === undefined || val === null) return null;
  if (col.udtName === 'jsonb' || col.udtName === 'json') {
    return typeof val === 'string' ? val : JSON.stringify(val);
  }
  if (typeof val === 'boolean' || typeof val === 'number' || typeof val === 'string') {
    return val;
  }
  return JSON.stringify(val);
}

function findLatestBackupFile(): string {
  const backupDir = path.join(APP_ROOT_DIR, 'backups');
  if (!fs.existsSync(backupDir)) {
    throw new Error(`پوشه‌ی backups در ${backupDir} یافت نشد. مسیر فایل پشتیبان را با --file=... مشخص کنید.`);
  }
  const files = fs
    .readdirSync(backupDir)
    .filter((f) => f.endsWith('.json.gz'))
    .sort()
    .reverse();
  if (files.length === 0) {
    throw new Error(`هیچ فایل پشتیبان .json.gz در ${backupDir} یافت نشد.`);
  }
  return path.join(backupDir, files[0]);
}

export async function restoreDatabaseFromBackupArchive(inputFilePath?: string): Promise<{
  filePath: string;
  totalTables: number;
  totalRowsRestored: number;
}> {
  const targetFile = inputFilePath
    ? path.resolve(APP_ROOT_DIR, inputFilePath)
    : findLatestBackupFile();

  if (!fs.existsSync(targetFile)) {
    throw new Error(`فایل پشتیبان یافت نشد: ${targetFile}`);
  }

  const rawJson = zlib.gunzipSync(fs.readFileSync(targetFile)).toString('utf8');
  const archive = JSON.parse(rawJson) as DatabaseBackupArchive;

  if (archive.format !== 'petrohra-full-backup' || !Array.isArray(archive.tables)) {
    throw new Error('فرمت فایل پشتیبان نامعتبر است.');
  }

  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();
  await ensureBookRagSchema();
  await ensureRagTelemetrySchema();
  await ensureRelationalCohraSchema();
  await ensureUserManagementSchema();

  let totalRowsRestored = 0;

  await withDbTransaction(async (run) => {
    const publicTables = await run<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;`
    );
    const allPublicSet = new Set(publicTables.map((t) => String(t.tablename)));
    const archiveTableNames = archive.tables.map((t) => t.table).filter((t) => allPublicSet.has(t));
    const extraTables = Array.from(allPublicSet).filter((t) => !archiveTableNames.includes(t));
    const tablesToTruncate = [...extraTables, ...archiveTableNames].map((t) => `public."${t}"`);

    if (tablesToTruncate.length > 0) {
      await run(
        `TRUNCATE TABLE ${[...tablesToTruncate].reverse().join(', ')} RESTART IDENTITY CASCADE;`
      );
    }

    for (const entry of archive.tables) {
      if (!entry.rows || entry.rows.length === 0 || !entry.columns || entry.columns.length === 0) {
        continue;
      }

      const colNamesSql = entry.columns.map((c) => `"${c.columnName}"`).join(', ');
      const maxBatchByParams = Math.max(1, Math.floor(2000 / entry.columns.length));
      const batchSize = Math.min(120, maxBatchByParams);

      const deferSupersededBy =
        entry.table === 'risk_factor_results' &&
        entry.columns.some((c) => c.columnName === 'superseded_by');
      const deferredSupersededLinks: Array<{ id: number; supersededBy: number }> = [];

      for (let i = 0; i < entry.rows.length; i += batchSize) {
        const chunk = entry.rows.slice(i, i + batchSize);
        const params: SqlParam[] = [];
        const valueTuples: string[] = [];

        for (const row of chunk) {
          const placeholders: string[] = [];
          for (const col of entry.columns) {
            if (
              deferSupersededBy &&
              col.columnName === 'superseded_by' &&
              row.superseded_by !== null &&
              row.superseded_by !== undefined
            ) {
              deferredSupersededLinks.push({
                id: Number(row.id),
                supersededBy: Number(row.superseded_by),
              });
              params.push(null);
            } else {
              params.push(serializeParamValue(row[col.columnName], col));
            }
            placeholders.push(`$${params.length}${formatParamCast(col)}`);
          }
          valueTuples.push(`(${placeholders.join(', ')})`);
        }

        await run(
          `INSERT INTO public."${entry.table}" (${colNamesSql}) VALUES ${valueTuples.join(', ')};`,
          params
        );
      }

      if (deferSupersededBy && deferredSupersededLinks.length > 0) {
        const updBatch = 200;
        for (let i = 0; i < deferredSupersededLinks.length; i += updBatch) {
          const slice = deferredSupersededLinks.slice(i, i + updBatch);
          const params: SqlParam[] = [];
          const tuples: string[] = [];
          for (const link of slice) {
            params.push(link.id, link.supersededBy);
            tuples.push(`($${params.length - 1}::int, $${params.length}::int)`);
          }
          await run(
            `UPDATE public.risk_factor_results AS rfr
             SET superseded_by = v.superseded_by
             FROM (VALUES ${tuples.join(', ')}) AS v(id, superseded_by)
             WHERE rfr.id = v.id;`,
            params
          );
        }
      }

      for (const serialCol of entry.serialColumns || []) {
        await run(
          `SELECT setval(pg_get_serial_sequence('public."${entry.table}"', '${serialCol}'), COALESCE((SELECT MAX("${serialCol}") FROM public."${entry.table}"), 1), TRUE);`
        );
      }

      totalRowsRestored += entry.rows.length;
    }
  });

  await checkpointDatabase();

  return {
    filePath: targetFile,
    totalTables: archive.tables.length,
    totalRowsRestored,
  };
}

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

async function tryRestoreViaRunningServer(filePath?: string): Promise<{
  filePath: string;
  totalTables: number;
  totalRowsRestored: number;
} | null> {
  const candidates = getCliSocketCandidates();
  for (const sockPath of candidates) {
    const attempt = await new Promise<{
      filePath: string;
      totalTables: number;
      totalRowsRestored: number;
    } | null>((resolve, reject) => {
      const client = net.createConnection(sockPath);
      let buffer = '';
      let settled = false;

      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          client.destroy();
          reject(new Error('Timed out waiting for running server db:restore response.'));
        }
      }, 180000);

      client.on('connect', () => {
        client.write(JSON.stringify({ action: 'restore_db_backup', filePath }) + '\n');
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
              result?: { filePath: string; totalTables: number; totalRowsRestored: number };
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

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'db-restore.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const fileArg = process.argv.find((a) => a.startsWith('--file='));
  const filePath = fileArg ? fileArg.slice('--file='.length) : undefined;
  tryRestoreViaRunningServer(filePath)
    .then(async (ipcRes) => {
      if (ipcRes) {
        console.log(
          `[db:restore] Restored via running server IPC: ${ipcRes.totalRowsRestored} rows across ${ipcRes.totalTables} tables from ${ipcRes.filePath}`
        );
        return;
      }
      const res = await restoreDatabaseFromBackupArchive(filePath);
      console.log(
        `[db:restore] Restored ${res.totalRowsRestored} rows across ${res.totalTables} tables from ${res.filePath}`
      );
      await closeDbConnections();
    })
    .catch(async (err) => {
      console.error('[db:restore ERROR]', err);
      await closeDbConnections().catch(() => undefined);
      process.exitCode = 1;
    });
}
