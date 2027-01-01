import 'dotenv/config';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';
import { fileURLToPath } from 'url';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import {
  APP_ROOT_DIR,
  closeDbConnections,
  executeSql,
  isExternalPostgresConfigured,
  resolvePostgresLocalDir,
} from '../src/db/index.ts';
import type {
  SeedColumnMeta,
  SeedManifestTableEntry,
} from './db-export-seed.ts';

// Full disaster-recovery backup list (SENSITIVE — contains users, password hashes, tokens, sessions!)
export const FULL_BACKUP_TABLE_ORDER: readonly string[] = [
  'companies',
  'departments',
  'jobs',
  'activities',
  'segs',
  'workflow_cases',
  'roles',
  'role_module_permissions',
  'users',
  'user_complex_scopes',
  'user_sessions',
  'system_settings',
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
  'agent_catalog',
  'agent_catalog_alias',
  'agent_alias',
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
  'job_change_history',
  'control_level_reduction_defaults',
  'control_action_agent',
  'control_action_alias',
  'oel_reference',
  'oel_official',
  'oel_official_ed5',
  'oel_shift_rule',
  'heat_stress_limit',
  'exposure_measurement',
  'profile_limit_quarantine',
  'agent_oel_mapping',
  'control_action_library',
  'action_suggestion',
  'mcdm_weight',
  'bi_api_tokens',
  'book_chapters',
  'book_chunks',
  'rag_search_settings',
  'rag_query_logs',
];

const BACKUP_DIR = path.join(APP_ROOT_DIR, 'backups');

export interface DatabaseBackupArchive {
  version: number;
  format: 'petrohra-full-backup';
  createdAt: string;
  totalTables: number;
  totalRows: number;
  tables: Array<
    Omit<SeedManifestTableEntry, 'file' | 'compressedBytes' | 'uncompressedBytes'> & {
      rows: Array<Record<string, unknown>>;
    }
  >;
}

function normalizeValue(val: unknown): unknown {
  return val instanceof Date ? val.toISOString() : val;
}

function formatStamp(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(
    d.getHours()
  )}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

async function openBackupReader(): Promise<{
  query: <T extends Record<string, unknown>>(sql: string) => Promise<T[]>;
  cleanup: () => Promise<void>;
}> {
  if (isExternalPostgresConfigured()) {
    return {
      query: async <T extends Record<string, unknown>>(sql: string) => executeSql<T>(sql),
      cleanup: async () => closeDbConnections(),
    };
  }
  const localPgDir = resolvePostgresLocalDir();
  if (!fs.existsSync(localPgDir)) {
    throw new Error(`پوشه‌ی پایگاه داده محلی در مسیر ${localPgDir} وجود ندارد.`);
  }
  const tmpSnap = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-backup-'));
  const snapPgDir = path.join(tmpSnap, 'pg');
  fs.cpSync(localPgDir, snapPgDir, { recursive: true });
  const pidFile = path.join(snapPgDir, 'postmaster.pid');
  if (fs.existsSync(pidFile)) fs.rmSync(pidFile, { force: true });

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

export async function createDatabaseBackupArchive(outputFilePath?: string): Promise<{
  filePath: string;
  totalTables: number;
  totalRows: number;
  compressedBytes: number;
}> {
  const { query, cleanup } = await openBackupReader();
  try {
    const pgTables = await query<{ tablename: string }>(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename;`
    );
    const availableSet = new Set(pgTables.map((t) => String(t.tablename)));
    const orderedTables = [
      ...FULL_BACKUP_TABLE_ORDER.filter((t) => availableSet.has(t)),
      ...Array.from(availableSet).filter((t) => !FULL_BACKUP_TABLE_ORDER.includes(t)),
    ];

    const tablesOut: DatabaseBackupArchive['tables'] = [];
    let totalRows = 0;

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

      const pkCol = columns.some((c) => c.columnName === 'id') ? 'id' : columns[0]?.columnName;
      const orderClause = pkCol ? ` ORDER BY "${pkCol}" ASC` : '';
      const rawRows = await query<Record<string, unknown>>(
        `SELECT ${selectList} FROM public."${table}"${orderClause};`
      );

      const rows = rawRows.map((row) => {
        const clean: Record<string, unknown> = {};
        for (const col of columns) {
          clean[col.columnName] = normalizeValue(row[col.columnName]);
        }
        return clean;
      });

      totalRows += rows.length;
      tablesOut.push({
        table,
        rowCount: rows.length,
        columns,
        serialColumns,
        rows,
      });
    }

    const archive: DatabaseBackupArchive = {
      version: 1,
      format: 'petrohra-full-backup',
      createdAt: new Date().toISOString(),
      totalTables: tablesOut.length,
      totalRows,
      tables: tablesOut,
    };

    fs.mkdirSync(BACKUP_DIR, { recursive: true });
    const targetPath = outputFilePath
      ? path.resolve(APP_ROOT_DIR, outputFilePath)
      : path.join(BACKUP_DIR, `petrohra-backup-${formatStamp(new Date())}.json.gz`);

    const resolvedDir = path.dirname(targetPath);
    fs.mkdirSync(resolvedDir, { recursive: true });

    const gz = zlib.gzipSync(Buffer.from(JSON.stringify(archive), 'utf8'), { level: 9 });
    fs.writeFileSync(targetPath, gz);

    return {
      filePath: targetPath,
      totalTables: tablesOut.length,
      totalRows,
      compressedBytes: gz.length,
    };
  } finally {
    await cleanup();
  }
}

const isEntry =
  Boolean(process.argv[1]) &&
  path.basename(process.argv[1]) === 'db-backup.ts' &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isEntry) {
  const fileArg = process.argv.find((a) => a.startsWith('--file='));
  const outputPath = fileArg ? fileArg.slice('--file='.length) : undefined;
  createDatabaseBackupArchive(outputPath)
    .then((res) => {
      console.log(
        `[db:backup] Created backup: ${res.filePath} (${res.totalTables} tables, ${res.totalRows} rows, ${(
          res.compressedBytes /
          1024 /
          1024
        ).toFixed(2)} MB)`
      );
    })
    .catch((err) => {
      console.error('[db:backup ERROR]', err);
      process.exitCode = 1;
    });
}
