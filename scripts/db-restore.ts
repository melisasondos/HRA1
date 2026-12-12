import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import {
  APP_ROOT_DIR,
  checkpointDatabase,
  closeDbConnections,
  executeSql,
  type SqlParam,
} from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { ensureBookRagSchema } from '../src/services/bookIngestor.ts';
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

  await initLocalPostgresDatabase();
  await ensureBookRagSchema();

  const existingTables = archive.tables.map((t) => `public."${t.table}"`);
  if (existingTables.length > 0) {
    await executeSql(
      `TRUNCATE TABLE ${[...existingTables].reverse().join(', ')} RESTART IDENTITY CASCADE;`
    );
  }

  let totalRowsRestored = 0;

  for (const entry of archive.tables) {
    if (!entry.rows || entry.rows.length === 0 || !entry.columns || entry.columns.length === 0) {
      continue;
    }

    const colNamesSql = entry.columns.map((c) => `"${c.columnName}"`).join(', ');
    const maxBatchByParams = Math.max(1, Math.floor(2000 / entry.columns.length));
    const batchSize = Math.min(120, maxBatchByParams);

    for (let i = 0; i < entry.rows.length; i += batchSize) {
      const chunk = entry.rows.slice(i, i + batchSize);
      const params: SqlParam[] = [];
      const valueTuples: string[] = [];

      for (const row of chunk) {
        const placeholders: string[] = [];
        for (const col of entry.columns) {
          params.push(serializeParamValue(row[col.columnName], col));
          placeholders.push(`$${params.length}${formatParamCast(col)}`);
        }
        valueTuples.push(`(${placeholders.join(', ')})`);
      }

      await executeSql(
        `INSERT INTO public."${entry.table}" (${colNamesSql}) VALUES ${valueTuples.join(', ')};`,
        params
      );
    }

    for (const serialCol of entry.serialColumns || []) {
      await executeSql(
        `SELECT setval(pg_get_serial_sequence('public."${entry.table}"', '${serialCol}'), COALESCE((SELECT MAX("${serialCol}") FROM public."${entry.table}"), 1), TRUE);`
      );
    }

    totalRowsRestored += entry.rows.length;
  }

  await checkpointDatabase();

  return {
    filePath: targetFile,
    totalTables: archive.tables.length,
    totalRowsRestored,
  };
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'db-restore.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const fileArg = process.argv.find((a) => a.startsWith('--file='));
  const filePath = fileArg ? fileArg.slice('--file='.length) : undefined;
  restoreDatabaseFromBackupArchive(filePath)
    .then(async (res) => {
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
