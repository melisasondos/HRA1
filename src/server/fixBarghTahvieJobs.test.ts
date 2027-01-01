import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  assertIsolatedTestDatabase,
  closeDbConnections,
  executeSql,
} from '../db/index.ts';
import { localDb } from '../db/localDb.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import { seedDatabaseFromCompressedFiles } from '../db/seedRestore.ts';
import { syncPostgresHierarchySnapshotToLocalJson } from './orgDeduplicationService.ts';
import {
  ADD_UNIT_BARGH_TAHVIE_BATCH_ID,
  applyAddUnitBarghTahvie,
} from '../../scripts/add-unit-bargh-tahvie.ts';
import {
  FIX_BARGH_TAHVIE_BATCH_ID,
  applyFixBarghTahvieJobs,
} from '../../scripts/fix-bargh-tahvie-jobs.ts';
import { rollbackFixBarghTahvieJobs } from '../../scripts/rollback-fix-bargh-tahvie-jobs.ts';

describe('fix-bargh-tahvie-jobs-20261229 snapshot sync, restore, relink & rollback', () => {
  let tmpDir = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-fix-bt-test-'));
    process.env.PGLITE_DATA_DIR = path.join(tmpDir, 'pg');
    assertIsolatedTestDatabase('آزمون رفع نمایش مشاغل واحد برق و تهویه');
    await initLocalPostgresDatabase();
    await seedDatabaseFromCompressedFiles();
  });

  after(async () => {
    await closeDbConnections().catch(() => undefined);
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('restores missing EXP-JOB-0808..0814, relinks OSA, syncs missing PG jobs into localDb snapshot, and rolls back cleanly', async () => {
    // Prepare state: unit + 7 jobs + 7 OSA added via add-unit-bargh-tahvie
    await applyAddUnitBarghTahvie({
      batchId: `${ADD_UNIT_BARGH_TAHVIE_BATCH_ID}-prep`,
      actor: { roleKey: 'system', username: 'test-prep' },
    });

    // Simulate the exact live failure: PG has UNT-SPT-021 + 7 OSA with matched_job_id=NULL, jobs missing
    await executeSql(`DELETE FROM exposure_jobs WHERE unit_id = 'UNT-SPT-021';`);

    const missingCheck = await executeSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM org_summary_assessment WHERE matched_unit_id = 'UNT-SPT-021' AND matched_job_id IS NULL;`
    );
    assert.equal(Number(missingCheck[0].cnt), 7);

    const testBatchId = `${FIX_BARGH_TAHVIE_BATCH_ID}-test`;
    const r1 = await applyFixBarghTahvieJobs({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(r1.jobsRestored, 7);
    assert.equal(r1.osaRelinked, 7);
    assert.equal(r1.auditEntriesCreated, 14);

    // Explicitly verify syncPostgresHierarchySnapshotToLocalJson appends missing PG jobs
    // by testing with a mocked localDb snapshot that lacks EXP-JOB-0808..0814.
    const origIsInit = localDb.isInitialized.bind(localDb);
    const origGetHier = localDb.getExposureHierarchy.bind(localDb);
    const origReplace = localDb.replaceExposureHierarchyInJsonOnly.bind(localDb);

    let capturedJobs: Array<{ id: string; unitId: string; title: string; isActive?: boolean }> = [];
    (localDb as unknown as Record<string, unknown>).isInitialized = () => true;
    (localDb as unknown as Record<string, unknown>).getExposureHierarchy = () => ({
      complexes: [
        {
          id: 'CMP-SPT',
          name: 'پشتیبانی تعمیرات',
          themeColor: 'teal',
          isActive: true,
          isOfficial: true,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
      units: [
        {
          id: 'UNT-SPT-021',
          complexId: 'CMP-SPT',
          name: 'برق و تهویه',
          isActive: true,
          isOfficial: true,
          source: 'رسمی',
          createdAt: '2026-12-28T00:00:00.000Z',
        },
      ],
      jobs: [], // intentionally missing EXP-JOB-0808..0814!
    });
    (localDb as unknown as Record<string, unknown>).replaceExposureHierarchyInJsonOnly = (payload: {
      jobs: Array<{ id: string; unitId: string; title: string; isActive?: boolean }>;
    }) => {
      capturedJobs = payload.jobs;
    };

    try {
      await syncPostgresHierarchySnapshotToLocalJson();
    } finally {
      (localDb as unknown as Record<string, unknown>).isInitialized = origIsInit;
      (localDb as unknown as Record<string, unknown>).getExposureHierarchy = origGetHier;
      (localDb as unknown as Record<string, unknown>).replaceExposureHierarchyInJsonOnly = origReplace;
    }

    const btCaptured = capturedJobs.filter((j) => j.unitId === 'UNT-SPT-021' && j.isActive !== false);
    assert.equal(btCaptured.length, 7);
    assert.deepEqual(
      btCaptured.map((j) => j.id).sort(),
      [
        'EXP-JOB-0808',
        'EXP-JOB-0809',
        'EXP-JOB-0810',
        'EXP-JOB-0811',
        'EXP-JOB-0812',
        'EXP-JOB-0813',
        'EXP-JOB-0814',
      ]
    );

    const sptCaptured = capturedJobs.filter((j) => j.isActive !== false && capturedJobs.some(() => true));
    assert.equal(sptCaptured.filter((j) => j.unitId === 'UNT-SPT-021').length, 7);

    // Idempotency
    const r2 = await applyFixBarghTahvieJobs({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(r2.jobsRestored, 0);
    assert.equal(r2.jobsUpdated, 0);
    assert.equal(r2.jobsUnchanged, 7);
    assert.equal(r2.osaRelinked, 0);
    assert.equal(r2.auditEntriesCreated, 0);

    // Rollback
    const rb = await rollbackFixBarghTahvieJobs({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(rb.jobsDeleted, 7);
    assert.equal(rb.osaRestored, 7);
  });
});
