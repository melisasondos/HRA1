import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import {
  DATA_DIR,
  checkpointDatabase,
  closeDbConnections,
  executeSql,
  isExternalPostgresConfigured,
  type SqlParam,
} from './index.ts';
import {
  initLocalPostgresDatabase,
  resetPostgresInitStateForTest,
} from './postgresLocal.ts';
import {
  ensureBookRagSchema,
  resetRagTelemetrySchemaStateForTest,
} from '../services/bookIngestor.ts';
import {
  ensureRelationalCohraSchema,
  resetRelationalSchemaReadyForTest,
} from './relationalCohraSync.ts';

export interface SeedColumnMeta {
  columnName: string;
  udtName: string;
  dataType: string;
}

export interface SeedTableManifestEntry {
  table: string;
  file: string;
  rowCount: number;
  compressedBytes: number;
  uncompressedBytes: number;
  columns: SeedColumnMeta[];
  serialColumns: string[];
}

export interface SeedManifest {
  version: number;
  createdAt: string;
  totalTables: number;
  totalRows: number;
  totalCompressedBytes: number;
  totalUncompressedBytes: number;
  tables: SeedTableManifestEntry[];
}

export interface SeedExecutionReport {
  seedDir: string;
  tablesRestored: number;
  totalRowsRestored: number;
  countsByTable: Record<string, number>;
  verifiedExactMatch: boolean;
  mismatches: Array<{ table: string; expected: number; actual: number }>;
  durationMs: number;
}

const DEFAULT_SEED_DIR = path.join(DATA_DIR, 'seed');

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
    resetPostgresInitStateForTest();
    resetRelationalSchemaReadyForTest();
    resetRagTelemetrySchemaStateForTest();
  }

  await initLocalPostgresDatabase();
  await ensureBookRagSchema();
  await ensureRelationalCohraSchema();

  const liveTables = await executeSql<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public';`
  );
  const liveTableSet = new Set(liveTables.map((r) => String(r.tablename)));

  const existingTables = manifest.tables
    .map((t) => t.table)
    .filter((name) => liveTableSet.has(name))
    .map((name) => `public."${name}"`);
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

      const deferSupersededBy =
        entry.table === 'risk_factor_results' &&
        entry.columns.some((c) => c.columnName === 'superseded_by');
      const deferredSupersededLinks: Array<{ id: number; supersededBy: number }> = [];

      for (let i = 0; i < rows.length; i += batchSize) {
        const chunk = rows.slice(i, i + batchSize);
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

        await executeSql(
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
          await executeSql(
            `UPDATE public.risk_factor_results AS rfr
             SET superseded_by = v.superseded_by
             FROM (VALUES ${tuples.join(', ')}) AS v(id, superseded_by)
             WHERE rfr.id = v.id;`,
            params
          );
        }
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
