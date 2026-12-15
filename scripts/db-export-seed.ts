import 'dotenv/config';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import {
  DATA_DIR,
  POSTGRES_LOCAL_DIR,
  closeDbConnections,
  executeSql,
  isExternalPostgresConfigured,
} from '../src/db/index.ts';

export const SEED_DIR = path.join(DATA_DIR, 'seed');

// Strict topological insertion order satisfying all foreign keys
export const TABLE_SEED_ORDER: readonly string[] = [
  'companies',
  'departments',
  'jobs',
  'activities',
  'segs',
  'workflow_cases',
  'roles',
  'users',
  'harmful_agents',
  'jha_forms',
  'reference_values',
  'niosh_reference_tables',
  'risk_levels',
  'dim_date',
  'exposure_complexes',
  'exposure_units',
  'exposure_jobs',
  'exposure_job_activities',
  'exposure_activity_exposures',
  'complex_alias',
  'unit_alias',
  'job_alias',
  'unit_mapping_review_queue',
  'job_matching_review_queue',
  'risk_assessments',
  'risk_factor_results',
  'org_summary_complex',
  'org_summary_assessment',
  'control_rule',
  'corrective_actions',
  'action_risk_link',
  'residual_risk',
  'audit_log',
  'control_level_reduction_defaults',
  'control_action_agent',
  'control_action_alias',
  'oel_reference',
  'oel_official',
  'control_action_library',
  'action_suggestion',
  'mcdm_weight',
  'bi_api_tokens',
  'book_chapters',
  'book_chunks',
  'rag_search_settings',
  'rag_query_logs',
];

export interface SeedColumnMeta {
  columnName: string;
  udtName: string;
  dataType: string;
}

export interface SeedManifestTableEntry {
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
  tables: SeedManifestTableEntry[];
}

type QueryFn = <T extends Record<string, unknown>>(sql: string) => Promise<T[]>;

function normalizeExportValue(val: unknown): unknown {
  if (val instanceof Date) {
    return val.toISOString();
  }
  return val;
}

async function openExportQueryRunner(): Promise<{
  query: QueryFn;
  cleanup: () => Promise<void>;
}> {
  if (isExternalPostgresConfigured()) {
    return {
      query: async <T extends Record<string, unknown>>(sql: string) => executeSql<T>(sql),
      cleanup: async () => closeDbConnections(),
    };
  }

  if (!fs.existsSync(POSTGRES_LOCAL_DIR)) {
    throw new Error(`پوشه‌ی پایگاه داده در مسیر ${POSTGRES_LOCAL_DIR} وجود ندارد.`);
  }

  // Always snapshot data/postgres_local into an isolated temp copy before reading
  // so running dev servers never experience lock conflicts.
  const tmpSnap = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-export-'));
  const snapPgDir = path.join(tmpSnap, 'pg');
  fs.cpSync(POSTGRES_LOCAL_DIR, snapPgDir, { recursive: true });
  const pidFile = path.join(snapPgDir, 'postmaster.pid');
  if (fs.existsSync(pidFile)) {
    fs.rmSync(pidFile, { force: true });
  }

  const pg = new PGlite(snapPgDir, { extensions: { pg_trgm } });
  await pg.waitReady;

  return {
    query: async <T extends Record<string, unknown>>(sql: string) => {
      const res = await pg.query<T>(sql);
      return res.rows;
    },
    cleanup: async () => {
      await pg.close().catch(() => undefined);
      fs.rmSync(tmpSnap, { recursive: true, force: true });
    },
  };
}

export async function exportDatabaseToCompressedSeed(outputDir = SEED_DIR): Promise<SeedManifest> {
  const { query, cleanup } = await openExportQueryRunner();

  try {
    fs.mkdirSync(outputDir, { recursive: true });
    for (const existing of fs.readdirSync(outputDir)) {
      if (existing.endsWith('.json.gz') || existing === 'manifest.json') {
        fs.rmSync(path.join(outputDir, existing), { force: true });
      }
    }

    const pgTables = await query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;`
    );
    const availableSet = new Set(pgTables.map((t) => String(t.tablename)));

    const orderedTables = [
      ...TABLE_SEED_ORDER.filter((t) => availableSet.has(t)),
      ...Array.from(availableSet).filter((t) => !TABLE_SEED_ORDER.includes(t)),
    ];

    const manifestTables: SeedManifestTableEntry[] = [];
    let totalRows = 0;
    let totalCompressedBytes = 0;
    let totalUncompressedBytes = 0;

    for (const table of orderedTables) {
      const colRows = await query<{
        column_name: string;
        udt_name: string;
        data_type: string;
        column_default: string | null;
      }>(`
        SELECT column_name, udt_name, data_type, column_default
        FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = '${table.replace(/'/g, "''")}'
        ORDER BY ordinal_position;
      `);

      const columns: SeedColumnMeta[] = colRows.map((c) => ({
        columnName: String(c.column_name),
        udtName: String(c.udt_name),
        dataType: String(c.data_type),
      }));
      const serialColumns = colRows
        .filter((c) => typeof c.column_default === 'string' && c.column_default.includes('nextval('))
        .map((c) => String(c.column_name));

      const selectList = columns
        .map((c) =>
          c.udtName === 'tsvector'
            ? `"${c.columnName}"::text AS "${c.columnName}"`
            : `"${c.columnName}"`
        )
        .join(', ');

      const pkCol = columns.some((c) => c.columnName === 'id')
        ? 'id'
        : columns[0]?.columnName;
      const orderClause = pkCol ? ` ORDER BY "${pkCol}" ASC` : '';

      const rawRows = await query<Record<string, unknown>>(
        `SELECT ${selectList} FROM public."${table}"${orderClause};`
      );

      const cleanRows = rawRows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const col of columns) {
          out[col.columnName] = normalizeExportValue(row[col.columnName]);
        }
        return out;
      });

      const jsonText = JSON.stringify(cleanRows);
      const uncompressedBuf = Buffer.from(jsonText, 'utf8');
      const gzBuf = zlib.gzipSync(uncompressedBuf, { level: 9 });
      const fileName = `${table}.json.gz`;
      fs.writeFileSync(path.join(outputDir, fileName), gzBuf);

      totalRows += cleanRows.length;
      totalUncompressedBytes += uncompressedBuf.length;
      totalCompressedBytes += gzBuf.length;

      manifestTables.push({
        table,
        file: fileName,
        rowCount: cleanRows.length,
        compressedBytes: gzBuf.length,
        uncompressedBytes: uncompressedBuf.length,
        columns,
        serialColumns,
      });
    }

    const manifest: SeedManifest = {
      version: 1,
      createdAt: new Date().toISOString(),
      totalTables: manifestTables.length,
      totalRows,
      totalCompressedBytes,
      totalUncompressedBytes,
      tables: manifestTables,
    };

    fs.writeFileSync(
      path.join(outputDir, 'manifest.json'),
      JSON.stringify(manifest, null, 2),
      'utf8'
    );

    return manifest;
  } finally {
    await cleanup();
  }
}

function isExecutedDirectly(): boolean {
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
  return (
    path.basename(entry) === 'db-export-seed.ts' &&
    entry === path.resolve(fileURLToPath(import.meta.url))
  );
}

if (isExecutedDirectly()) {
  exportDatabaseToCompressedSeed()
    .then((manifest) => {
      console.log(
        `[db:export-seed] Exported ${manifest.totalTables} tables (${manifest.totalRows} rows) into ${SEED_DIR}`
      );
      console.log(
        `[db:export-seed] Uncompressed: ${(manifest.totalUncompressedBytes / 1024 / 1024).toFixed(2)} MB -> Gzipped: ${(manifest.totalCompressedBytes / 1024 / 1024).toFixed(2)} MB`
      );
      for (const entry of manifest.tables) {
        if (entry.rowCount > 0) {
          console.log(
            `  - ${entry.table.padEnd(30)} rows=${String(entry.rowCount).padStart(5)} | ${(entry.compressedBytes / 1024).toFixed(1)} KB`
          );
        }
      }
    })
    .catch((err) => {
      console.error('[db:export-seed ERROR]', err);
      process.exitCode = 1;
    });
}
