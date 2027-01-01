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
  closeDbConnections,
  executeSql,
  isExternalPostgresConfigured,
  resolvePostgresLocalDir,
} from '../src/db/index.ts';
import { sanitizeJobChangeHistoryRowsForSeed } from '../src/server/jobChangeHistoryService.ts';

export const SEED_DIR = path.join(DATA_DIR, 'seed');

// Explicit allowlist of non-secret tables permitted in distributable data/seed/.
// Unknown tables are NEVER auto-exported!
export const SEED_TABLE_ALLOWLIST: readonly string[] = [
  'companies',
  'departments',
  'jobs',
  'activities',
  'segs',
  'workflow_cases',
  'roles',
  'role_module_permissions',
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
  'book_chapters',
  'book_chunks',
  'rag_search_settings',
];

// Hard denylist: sensitive user/auth/session/token/log tables must NEVER enter data/seed/
export const SEED_TABLE_DENYLIST = new Set<string>([
  'users',
  'user_sessions',
  'user_complex_scopes',
  'bi_api_tokens',
  'rag_query_logs',
]);

const FORBIDDEN_SECRET_COLUMN_REGEX =
  /^(password|passwd|pwd|password_hash|token|token_hash|access_token|refresh_token|secret|api_key)$/i;

const FORBIDDEN_SETTINGS_KEY_REGEX = /secret|password|token|api_key|private/i;

// Security/auth events that must NEVER be exported into distributable data/seed/audit_log.json.gz
export const SEED_EXCLUDED_SECURITY_AUDIT_ACTIONS = new Set<string>([
  'login_success',
  'login_failed',
  'login_failed_inactive',
  'login_blocked_dev_flag_off',
  'login_blocked_locked',
  'logout',
  'account_locked',
  'account_unlocked',
  'bootstrap_admin_created',
  'dev_admin_bootstrapped',
  'legacy_default_removed',
  'user_created',
  'user_updated',
  'user_role_changed',
  'user_scope_changed',
  'user_activated',
  'user_deactivated',
  'password_changed',
  'password_reset',
  'permission_matrix_updated',
  'bi_token_created',
  'bi_token_revoked',
  'setting_updated',
]);

export const SEED_EXCLUDED_SECURITY_ENTITIES = new Set<string>([
  'users',
  'user_sessions',
  'user_complex_scopes',
  'roles',
  'role_module_permissions',
  'bi_api_tokens',
  'system_settings',
]);

const SEED_EXCLUDED_SECURITY_ACTION_REGEX =
  /^(login|logout|password|account_lock|account_unlock|user_|bootstrap_admin|dev_admin|legacy_default|bi_token|permission_matrix)|^(post|put|patch|delete):\/api\/(auth|users|roles|admin\/bi-tokens|system\/settings)(\/|$)/i;

export function isSecurityAuditLogRowForSeed(row: Record<string, unknown>): boolean {
  const action = String(row.action || '').trim();
  const entity = String(row.entity || '').trim().toLowerCase();
  if (SEED_EXCLUDED_SECURITY_ENTITIES.has(entity)) return true;
  if (SEED_EXCLUDED_SECURITY_AUDIT_ACTIONS.has(action)) return true;
  if (SEED_EXCLUDED_SECURITY_ACTION_REGEX.test(action)) return true;
  return false;
}

export function sanitizeAuditLogRowsForSeed(
  rows: Array<Record<string, unknown>>
): Array<Record<string, unknown>> {
  return rows
    .filter((row) => !isSecurityAuditLogRowForSeed(row))
    .map((row) => ({
      ...row,
      actor_user_id: null,
      actor_username: null,
    }));
}

// Keep TABLE_SEED_ORDER alias exported only for compatibility with existing safe callers
export const TABLE_SEED_ORDER: readonly string[] = SEED_TABLE_ALLOWLIST;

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

async function openExportQueryRunner(sourcePgDir?: string): Promise<{
  query: QueryFn;
  cleanup: () => Promise<void>;
}> {
  if (!sourcePgDir && isExternalPostgresConfigured()) {
    return {
      query: async <T extends Record<string, unknown>>(sql: string) => executeSql<T>(sql),
      cleanup: async () => closeDbConnections(),
    };
  }

  const targetPgDir = sourcePgDir || resolvePostgresLocalDir();
  if (!fs.existsSync(targetPgDir)) {
    throw new Error(`پوشه‌ی پایگاه داده در مسیر ${targetPgDir} وجود ندارد.`);
  }

  const tmpSnap = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-export-'));
  const snapPgDir = path.join(tmpSnap, 'pg');
  fs.cpSync(targetPgDir, snapPgDir, { recursive: true });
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

export async function exportDatabaseToCompressedSeed(
  outputDir = SEED_DIR,
  sourcePgDir?: string
): Promise<SeedManifest> {
  const { query, cleanup } = await openExportQueryRunner(sourcePgDir);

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

    // Strict allowlist ONLY — unknown tables and denylisted tables are never exported!
    const orderedTables = SEED_TABLE_ALLOWLIST.filter(
      (t) => availableSet.has(t) && !SEED_TABLE_DENYLIST.has(t)
    );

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

      // Safety guard: refuse to export any table carrying password/hash/token/secret columns
      const forbiddenCol = colRows.find((c) => FORBIDDEN_SECRET_COLUMN_REGEX.test(String(c.column_name)));
      if (forbiddenCol) {
        console.warn(
          `[db:export-seed] Skipping table "${table}" because it contains sensitive column "${forbiddenCol.column_name}".`
        );
        continue;
      }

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

      let cleanRows = rawRows.map((row) => {
        const out: Record<string, unknown> = {};
        for (const col of columns) {
          out[col.columnName] = normalizeExportValue(row[col.columnName]);
        }
        return out;
      });

      // Strip any secret-looking keys from system_settings just in case
      if (table === 'system_settings') {
        cleanRows = cleanRows.filter((row) => !FORBIDDEN_SETTINGS_KEY_REGEX.test(String(row.key || '')));
      }

      // Strip auth/security audit events and personal actor identifiers ONLY in distributable seed output
      if (table === 'audit_log') {
        cleanRows = sanitizeAuditLogRowsForSeed(cleanRows);
      }
      if (table === 'job_change_history') {
        cleanRows = sanitizeJobChangeHistoryRowsForSeed(cleanRows);
      }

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
      version: 2,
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
        `[db:export-seed] Exported ${manifest.totalTables} allowlisted tables (${manifest.totalRows} rows) into ${SEED_DIR}`
      );
      console.log(
        `[db:export-seed] Uncompressed: ${(manifest.totalUncompressedBytes / 1024 / 1024).toFixed(2)} MB -> Gzipped: ${(manifest.totalCompressedBytes / 1024 / 1024).toFixed(2)} MB`
      );
      for (const entry of manifest.tables) {
        console.log(
          `  - ${entry.table.padEnd(32)} rows=${String(entry.rowCount).padStart(5)} | ${(entry.compressedBytes / 1024).toFixed(1)} KB`
        );
      }
    })
    .catch((err) => {
      console.error('[db:export-seed ERROR]', err);
      process.exitCode = 1;
    });
}
