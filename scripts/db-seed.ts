import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import {
  checkpointDatabase,
  closeDbConnections,
  executeSql,
  isExternalPostgresConfigured,
  type SqlParam,
} from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { ensureBookRagSchema } from '../src/services/bookIngestor.ts';
import { resetRelationalSchemaReadyForTest } from '../src/db/relationalCohraSync.ts';
import type { SeedColumnMeta, SeedManifest } from './db-export-seed.ts';

const DEFAULT_SEED_DIR = path.resolve(
  path.dirname(new URL(import.meta.url).pathname),
  '../data/seed'
);

export interface SeedExecutionReport {
  seedDir: string;
  tablesRestored: number;
  totalRowsRestored: number;
  countsByTable: Record<string, number>;
  verifiedExactMatch: boolean;
  mismatches: Array<{ table: string; expected: number; actual: number }>;
  durationMs: number;
}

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

/**
 * Restores an empty (or pre-existing) PostgreSQL/PGlite database identically
 * from compressed JSON.gz seed files in `data/seed/`.
 */
export async function seedDatabaseFromCompressedFiles(options?: {
  seedDir?: string;
  targetPgliteDir?: string;
}): Promise<SeedExecutionReport> {
  const startedAt = performance.now();
  const seedDir = options?.seedDir || DEFAULT_SEED_DIR;
  const manifestPath = path.join(seedDir, 'manifest.json');

  if (!fs.existsSync(manifestPath)) {
    throw new Error(`فایل manifest.json در مسیر ${seedDir} یافت نشد.`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SeedManifest;

  if (options?.targetPgliteDir && !isExternalPostgresConfigured()) {
    await closeDbConnections();
    fs.mkdirSync(options.targetPgliteDir, { recursive: true });
    global._pgliteClient = new PGlite(options.targetPgliteDir, {
      extensions: { pg_trgm },
    });
    global._drizzleDbInstance = undefined;
    resetRelationalSchemaReadyForTest();
  }

  await initLocalPostgresDatabase();
  await ensureBookRagSchema();

  const existingTables = manifest.tables.map((t) => `public."${t.table}"`);
  if (existingTables.length > 0) {
    // Truncate in reverse dependency order cleanly so repeated runs never duplicate rows
    await executeSql(
      `TRUNCATE TABLE ${[...existingTables].reverse().join(', ')} RESTART IDENTITY CASCADE;`
    );
  }

  let totalRowsRestored = 0;

  for (const entry of manifest.tables) {
    const gzPath = path.join(seedDir, entry.file);
    if (!fs.existsSync(gzPath)) {
      throw new Error(`فایل seed یافت نشد: ${gzPath}`);
    }

    const rawJson = zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8');
    const rows = JSON.parse(rawJson) as Array<Record<string, unknown>>;

    if (rows.length > 0 && entry.columns.length > 0) {
      const colNamesSql = entry.columns.map((c) => `"${c.columnName}"`).join(', ');
      // Keep parameter count well below PostgreSQL's 65,535 bind limit
      const maxBatchByParams = Math.max(1, Math.floor(2000 / entry.columns.length));
      const batchSize = Math.min(120, maxBatchByParams);

      for (let i = 0; i < rows.length; i += batchSize) {
        const chunk = rows.slice(i, i + batchSize);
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

      for (const serialCol of entry.serialColumns) {
        await executeSql(
          `SELECT setval(pg_get_serial_sequence('public."${entry.table}"', '${serialCol}'), COALESCE((SELECT MAX("${serialCol}") FROM public."${entry.table}"), 1), TRUE);`
        );
      }

      totalRowsRestored += rows.length;
    }
  }

  // Verify exact row count parity for every table in manifest
  const countsByTable: Record<string, number> = {};
  const mismatches: Array<{ table: string; expected: number; actual: number }> = [];

  for (const entry of manifest.tables) {
    const res = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM public."${entry.table}";`
    );
    const actual = Number(res[0]?.cnt ?? 0);
    countsByTable[entry.table] = actual;
    if (actual !== entry.rowCount) {
      mismatches.push({ table: entry.table, expected: entry.rowCount, actual });
    }
  }

  await checkpointDatabase();

  return {
    seedDir,
    tablesRestored: manifest.tables.length,
    totalRowsRestored,
    countsByTable,
    verifiedExactMatch: mismatches.length === 0,
    mismatches,
    durationMs: Math.round((performance.now() - startedAt) * 100) / 100,
  };
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
  return entry === path.resolve(new URL(import.meta.url).pathname);
}

if (isExecutedDirectly()) {
  const argTarget = process.argv.find((a) => a.startsWith('--target-dir='));
  const targetPgliteDir = argTarget ? argTarget.slice('--target-dir='.length) : undefined;

  seedDatabaseFromCompressedFiles({ targetPgliteDir })
    .then(async (report) => {
      console.log(
        `[db:seed] Restored ${report.totalRowsRestored} rows across ${report.tablesRestored} tables in ${report.durationMs} ms.`
      );
      console.log(
        `[db:seed] Core checks: risk_factor_results=${report.countsByTable.risk_factor_results}, book_chunks=${report.countsByTable.book_chunks}, exposure_jobs=${report.countsByTable.exposure_jobs}, exposure_units=${report.countsByTable.exposure_units}`
      );
      if (!report.verifiedExactMatch) {
        console.error('[db:seed] Row count mismatches:', report.mismatches);
        process.exitCode = 1;
      }
      await closeDbConnections();
    })
    .catch(async (err) => {
      console.error('[db:seed ERROR]', err);
      await closeDbConnections().catch(() => undefined);
      process.exitCode = 1;
    });
}
