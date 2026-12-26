import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import {
  DATA_DIR,
  assertIsolatedTestDatabase,
  closeDbConnections,
  getPgliteClient,
  isLivePostgresLocalDir,
  resolvePostgresLocalDir,
} from '../db/index.ts';

describe('Test Database Safety Guards', () => {
  it('rejects missing PGLITE_DATA_DIR with a clear Persian error', () => {
    const prev = process.env.PGLITE_DATA_DIR;
    try {
      delete process.env.PGLITE_DATA_DIR;
      assert.throws(
        () => assertIsolatedTestDatabase('واحد-آزمون'),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          assert.ok(err.message.includes('حفاظ پایگاه داده'));
          assert.ok(err.message.includes('PGLITE_DATA_DIR'));
          return true;
        }
      );
    } finally {
      if (prev === undefined) delete process.env.PGLITE_DATA_DIR;
      else process.env.PGLITE_DATA_DIR = prev;
    }
  });

  it('rejects live PGlite directory paths with a clear Persian error', () => {
    const prev = process.env.PGLITE_DATA_DIR;
    const livePaths = [
      '/tmp/petrohra_postgres_local',
      path.join(os.tmpdir(), 'petrohra_postgres_local'),
      path.join(DATA_DIR, 'postgres_local'),
    ];
    try {
      for (const livePath of livePaths) {
        assert.equal(isLivePostgresLocalDir(livePath), true);
        process.env.PGLITE_DATA_DIR = livePath;
        assert.throws(
          () => assertIsolatedTestDatabase('مسیر-زنده'),
          (err: unknown) => {
            assert.ok(err instanceof Error);
            assert.ok(err.message.includes('پایگاه دادهٔ زنده'));
            return true;
          }
        );
      }
    } finally {
      if (prev === undefined) delete process.env.PGLITE_DATA_DIR;
      else process.env.PGLITE_DATA_DIR = prev;
    }
  });

  it('blocks getPgliteClient() in NODE_ENV=test when PGLITE_DATA_DIR is missing or live', async () => {
    const prevEnv = process.env.NODE_ENV;
    const prevDir = process.env.PGLITE_DATA_DIR;
    await closeDbConnections();
    try {
      process.env.NODE_ENV = 'test';
      delete process.env.PGLITE_DATA_DIR;
      assert.throws(
        () => getPgliteClient(),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          assert.ok(err.message.includes('حفاظ پایگاه داده'));
          return true;
        }
      );

      process.env.PGLITE_DATA_DIR = path.join(os.tmpdir(), 'petrohra_postgres_local');
      assert.throws(
        () => getPgliteClient(),
        (err: unknown) => {
          assert.ok(err instanceof Error);
          assert.ok(err.message.includes('پایگاه دادهٔ زنده'));
          return true;
        }
      );
    } finally {
      if (prevEnv === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = prevEnv;
      if (prevDir === undefined) delete process.env.PGLITE_DATA_DIR;
      else process.env.PGLITE_DATA_DIR = prevDir;
    }
  });

  it('allows an isolated temporary directory and resolves it dynamically', () => {
    const prev = process.env.PGLITE_DATA_DIR;
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-guard-ok-'));
    try {
      process.env.PGLITE_DATA_DIR = tmpDir;
      assert.equal(isLivePostgresLocalDir(tmpDir), false);
      assert.equal(resolvePostgresLocalDir(), path.resolve(tmpDir));
      assert.doesNotThrow(() => assertIsolatedTestDatabase('موقت-امن'));
    } finally {
      if (prev === undefined) delete process.env.PGLITE_DATA_DIR;
      else process.env.PGLITE_DATA_DIR = prev;
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
