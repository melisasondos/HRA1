import { drizzle as drizzlePg, type NodePgDatabase } from 'drizzle-orm/node-postgres';
import { drizzle as drizzlePglite, type PgliteDatabase } from 'drizzle-orm/pglite';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { PGlite } from '@electric-sql/pglite';
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm';
import { Pool } from 'pg';
import path from 'path';
import fs from 'fs';
import os from 'os';
import { fileURLToPath } from 'url';
import * as schema from './schema.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveAppRootDir(): string {
  const candidates = [
    path.resolve(__dirname, '..'),
    path.resolve(__dirname, '../..'),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'package.json'))) {
      return dir;
    }
  }
  return process.cwd();
}

export const APP_ROOT_DIR = resolveAppRootDir();
export const DATA_DIR = path.join(APP_ROOT_DIR, 'data');

function resolvePostgresLocalDir(): string {
  const customDir = process.env.PGLITE_DATA_DIR?.trim();
  if (customDir) {
    return path.resolve(customDir);
  }
  if (fs.existsSync('/app/applet') || Boolean(process.env.K_SERVICE)) {
    return path.join(os.tmpdir(), 'petrohra_postgres_local');
  }
  return path.join(DATA_DIR, 'postgres_local');
}

export const POSTGRES_LOCAL_DIR = resolvePostgresLocalDir();

export type SqlParam =
  | string
  | number
  | boolean
  | Date
  | null
  | ReadonlyArray<string>
  | ReadonlyArray<number>;
export type SqlRow = Record<string, unknown>;
export type SqlRunner = <T extends SqlRow = SqlRow>(
  sql: string,
  params?: ReadonlyArray<SqlParam>
) => Promise<T[]>;

export type AppDatabase = PgDatabase<PgQueryResultHKT, typeof schema>;

declare global {
  var _postgresPool: Pool | undefined;
  var _pgliteClient: PGlite | undefined;
  var _pgliteDirInode: number | undefined;
  var _pgliteResetPromise: Promise<PGlite> | undefined;
  var _drizzleDbInstance: AppDatabase | undefined;
}

export function isExternalPostgresConfigured(): boolean {
  return Boolean(process.env.DATABASE_URL?.trim());
}

export function getDatabaseDriverInfo(): {
  mode: 'postgresql' | 'pglite';
  engine: string;
  storageLocation: string;
  usesDatabaseUrl: boolean;
} {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  if (databaseUrl) {
    let safeLocation = 'PostgreSQL (DATABASE_URL)';
    try {
      const parsed = new URL(databaseUrl);
      const dbName = parsed.pathname.replace(/^\//, '') || 'postgres';
      safeLocation = `${parsed.hostname}:${parsed.port || '5432'}/${dbName}`;
    } catch {
      safeLocation = 'PostgreSQL (DATABASE_URL)';
    }
    return {
      mode: 'postgresql',
      engine: 'PostgreSQL (via DATABASE_URL)',
      storageLocation: safeLocation,
      usesDatabaseUrl: true,
    };
  }

  return {
    mode: 'pglite',
    engine: 'PostgreSQL 16 (Local Server Hard Drive - PGlite)',
    storageLocation: POSTGRES_LOCAL_DIR,
    usesDatabaseUrl: false,
  };
}

export function getPgPool(): Pool {
  if (!global._postgresPool) {
    const databaseUrl = process.env.DATABASE_URL?.trim();
    if (!databaseUrl) {
      throw new Error('DATABASE_URL is not configured for external PostgreSQL pool.');
    }
    global._postgresPool = new Pool({
      connectionString: databaseUrl,
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
}

export function getPgliteClient(): PGlite {
  if (!global._pgliteClient) {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    if (
      fs.existsSync(POSTGRES_LOCAL_DIR) &&
      (!fs.existsSync(path.join(POSTGRES_LOCAL_DIR, 'postgresql.conf')) ||
        !fs.existsSync(path.join(POSTGRES_LOCAL_DIR, 'global')))
    ) {
      fs.rmSync(POSTGRES_LOCAL_DIR, { recursive: true, force: true });
    }
    const stalePidFile = path.join(POSTGRES_LOCAL_DIR, 'postmaster.pid');
    if (fs.existsSync(stalePidFile)) {
      try {
        fs.unlinkSync(stalePidFile);
      } catch {
        // Ignore stale PID cleanup failure
      }
    }
    if (!fs.existsSync(POSTGRES_LOCAL_DIR)) {
      fs.mkdirSync(POSTGRES_LOCAL_DIR, { recursive: true });
    }
    try {
      global._pgliteDirInode = Number(fs.statSync(POSTGRES_LOCAL_DIR).ino);
    } catch {
      global._pgliteDirInode = undefined;
    }
    global._pgliteClient = new PGlite(POSTGRES_LOCAL_DIR, {
      extensions: { pg_trgm },
    });
    global._drizzleDbInstance = undefined;
  }
  return global._pgliteClient;
}

function getActiveDrizzleDatabase(): AppDatabase {
  if (isExternalPostgresConfigured()) {
    if (!global._drizzleDbInstance) {
      const pgDb: NodePgDatabase<typeof schema> = drizzlePg(getPgPool(), { schema });
      global._drizzleDbInstance = pgDb as unknown as AppDatabase;
    }
    return global._drizzleDbInstance;
  }
  const client = getPgliteClient();
  if (!global._drizzleDbInstance) {
    const pgliteDb: PgliteDatabase<typeof schema> = drizzlePglite(client, { schema });
    global._drizzleDbInstance = pgliteDb as unknown as AppDatabase;
  }
  return global._drizzleDbInstance;
}

export const db: AppDatabase = new Proxy({} as AppDatabase, {
  get(_target, prop, receiver) {
    const instance = getActiveDrizzleDatabase();
    const value = Reflect.get(instance as unknown as object, prop, receiver);
    return typeof value === 'function' ? value.bind(instance) : value;
  },
});

export const createPool = (): Pool => getPgPool();

/**
 * Executes parameterized SQL against the active database (PostgreSQL via DATABASE_URL or PGlite fallback).
 */
export async function executeSql<T extends SqlRow = SqlRow>(
  sql: string,
  params: ReadonlyArray<SqlParam> = []
): Promise<T[]> {
  if (!isExternalPostgresConfigured() && global._pgliteResetPromise) {
    await global._pgliteResetPromise.catch(() => undefined);
  }

  if (params.length === 0) {
    if (isExternalPostgresConfigured()) {
      const pool = getPgPool();
      const res = await pool.query<T>(sql);
      return res.rows;
    }
    const pg = getPgliteClient();
    await pg.waitReady;
    const results = await pg.exec(sql);
    const lastResult = results[results.length - 1];
    return (lastResult?.rows ?? []) as T[];
  }

  const mutableParams = [...params];
  if (isExternalPostgresConfigured()) {
    const pool = getPgPool();
    const res = await pool.query<T>(sql, mutableParams);
    return res.rows;
  }
  const pg = getPgliteClient();
  await pg.waitReady;
  const res = await pg.query<T>(sql, mutableParams);
  return res.rows;
}

/**
 * Runs a multi-statement callback inside an ACID transaction on the active database driver.
 */
export async function withDbTransaction<T>(fn: (run: SqlRunner) => Promise<T>): Promise<T> {
  if (isExternalPostgresConfigured()) {
    const client = await getPgPool().connect();
    try {
      await client.query('BEGIN');
      const runner: SqlRunner = async <R extends SqlRow = SqlRow>(
        sql: string,
        params: ReadonlyArray<SqlParam> = []
      ): Promise<R[]> => {
        if (params.length === 0) {
          const res = await client.query<R>(sql);
          return res.rows;
        }
        const res = await client.query<R>(sql, [...params]);
        return res.rows;
      };
      const result = await fn(runner);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw err;
    } finally {
      client.release();
    }
  }

  if (global._pgliteResetPromise) {
    await global._pgliteResetPromise.catch(() => undefined);
  }

  const pg = getPgliteClient();
  await pg.waitReady;
  return pg.transaction(async (tx) => {
    const runner: SqlRunner = async <R extends SqlRow = SqlRow>(
      sql: string,
      params: ReadonlyArray<SqlParam> = []
    ): Promise<R[]> => {
      if (params.length === 0) {
        const results = await tx.exec(sql);
        const lastResult = results[results.length - 1];
        return (lastResult?.rows ?? []) as R[];
      }
      const res = await tx.query<R>(sql, [...params]);
      return res.rows;
    };
    return fn(runner);
  });
}

export async function closeDbConnections(): Promise<void> {
  if (global._postgresPool) {
    await global._postgresPool.end().catch(() => undefined);
    global._postgresPool = undefined;
  }
  if (global._pgliteClient) {
    let dirReplaced = false;
    try {
      const currentIno = fs.existsSync(POSTGRES_LOCAL_DIR)
        ? Number(fs.statSync(POSTGRES_LOCAL_DIR).ino)
        : undefined;
      if (
        global._pgliteDirInode !== undefined &&
        currentIno !== global._pgliteDirInode
      ) {
        dirReplaced = true;
      }
    } catch {
      dirReplaced = true;
    }
    if (!dirReplaced) {
      await global._pgliteClient.close().catch(() => undefined);
    }
    global._pgliteClient = undefined;
    global._pgliteDirInode = undefined;
  }
  global._drizzleDbInstance = undefined;
}

export async function resetCorruptedPgliteStorage(): Promise<PGlite> {
  if (global._pgliteResetPromise) {
    return global._pgliteResetPromise;
  }

  global._pgliteResetPromise = (async () => {
    if (global._pgliteClient) {
      await global._pgliteClient.close().catch(() => undefined);
      global._pgliteClient = undefined;
    }
    global._drizzleDbInstance = undefined;
    if (fs.existsSync(POSTGRES_LOCAL_DIR)) {
      fs.rmSync(POSTGRES_LOCAL_DIR, { recursive: true, force: true });
    }
    const client = getPgliteClient();
    await client.waitReady;
    return client;
  })().finally(() => {
    global._pgliteResetPromise = undefined;
  });

  return global._pgliteResetPromise;
}

export async function checkpointDatabase(): Promise<void> {
  try {
    if (!isExternalPostgresConfigured()) {
      await executeSql('CHECKPOINT;');
    }
  } catch {
    // Non-critical checkpoint failure ignored
  }
}
