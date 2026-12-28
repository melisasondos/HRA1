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
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import { seedDatabaseFromCompressedFiles } from '../db/seedRestore.ts';
import {
  ADD_UNIT_BARGH_TAHVIE_BATCH_ID,
  BARGH_TAHVIE_JOBS,
  applyAddUnitBarghTahvie,
} from '../../scripts/add-unit-bargh-tahvie.ts';
import { rollbackAddUnitBarghTahvie } from '../../scripts/rollback-add-unit-bargh-tahvie.ts';

describe('add-unit-bargh-tahvie-20261229 migration, idempotency, reactivation & rollback', () => {
  let tmpDir = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-bt-test-'));
    process.env.PGLITE_DATA_DIR = path.join(tmpDir, 'pg');
    assertIsolatedTestDatabase('آزمون افزودن واحد برق و تهویه');
    await initLocalPostgresDatabase();
    await seedDatabaseFromCompressedFiles();
  });

  after(async () => {
    await closeDbConnections().catch(() => undefined);
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('adds unit برق و تهویه with 7 jobs, exact worker/risk counts, no fabricated activities, is idempotent, and rolls back cleanly', async () => {
    const testBatchId = `${ADD_UNIT_BARGH_TAHVIE_BATCH_ID}-test`;
    const beforeTotal = await executeSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM exposure_jobs WHERE is_official = true AND is_active = true;`
    );
    const beforeSpt = await executeSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM exposure_jobs WHERE complex_id = 'CMP-SPT' AND is_official = true AND is_active = true;`
    );
    const beforeHq = await executeSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM exposure_jobs WHERE complex_id = 'CMP-HQ' AND is_official = true AND is_active = true;`
    );
    const beforeAllComplexes = await executeSql<{ id: string; cnt: string }>(`
      SELECT complex_id AS id, COUNT(*)::text AS cnt
      FROM exposure_jobs
      WHERE is_official = true AND is_active = true
      GROUP BY complex_id
      ORDER BY complex_id;
    `);
    const beforeSptRisks = await executeSql<{ s: string }>(
      `SELECT COALESCE(SUM(risks_total), 0)::text AS s FROM org_summary_assessment WHERE matched_complex_id = 'CMP-SPT';`
    );

    assert.equal(Number(beforeTotal[0].cnt), 806);
    assert.equal(Number(beforeSpt[0].cnt), 119);
    assert.equal(Number(beforeHq[0].cnt), 172);
    assert.equal(Number(beforeSptRisks[0].s), 1007);

    // 1st run
    const r1 = await applyAddUnitBarghTahvie({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(r1.unitAction, 'inserted');
    assert.equal(r1.jobsInserted, 7);
    assert.equal(r1.osaInserted, 7);
    assert.equal(r1.auditEntriesCreated, 15);
    assert.equal(r1.totalsAfter.allOfficialJobs, 813);
    assert.equal(r1.totalsAfter.sptOfficialJobs, 126);
    assert.equal(r1.totalsAfter.sptOfficialUnits, 24);
    assert.equal(r1.totalsAfter.sptOsaRisksTotal, 1044);
    assert.equal(r1.totalsAfter.hqOfficialJobs, 172);

    // Verify no other complex changed
    const afterAllComplexes = await executeSql<{ id: string; cnt: string }>(`
      SELECT complex_id AS id, COUNT(*)::text AS cnt
      FROM exposure_jobs
      WHERE is_official = true AND is_active = true
      GROUP BY complex_id
      ORDER BY complex_id;
    `);
    for (const row of beforeAllComplexes) {
      const after = afterAllComplexes.find((x) => x.id === row.id);
      if (row.id === 'CMP-SPT') {
        assert.equal(Number(after?.cnt), Number(row.cnt) + 7);
      } else {
        assert.equal(Number(after?.cnt), Number(row.cnt));
      }
    }

    // Verify exact workers, risks, and zero fabricated activities/assessments
    const inserted = await executeSql<{
      official_workers: string;
      contractor_workers: string;
      worker_count: string;
      risks_total: string;
      acceptable: string;
      low: string;
      medium: string;
      act_cnt: string;
      ra_cnt: string;
    }>(
      `
      SELECT
        COALESCE(SUM(j.official_workers), 0)::text AS official_workers,
        COALESCE(SUM(j.contractor_workers), 0)::text AS contractor_workers,
        COALESCE(SUM(j.worker_count), 0)::text AS worker_count,
        COALESCE(SUM(o.risks_total), 0)::text AS risks_total,
        COALESCE(SUM(o.acceptable), 0)::text AS acceptable,
        COALESCE(SUM(o.low), 0)::text AS low,
        COALESCE(SUM(o.medium), 0)::text AS medium,
        COALESCE((SELECT COUNT(*) FROM exposure_job_activities a JOIN exposure_jobs j2 ON j2.id = a.job_id WHERE j2.unit_id = $1), 0)::text AS act_cnt,
        COALESCE((SELECT COUNT(*) FROM risk_assessments r JOIN exposure_jobs j2 ON j2.id = r.job_id WHERE j2.unit_id = $1), 0)::text AS ra_cnt
      FROM exposure_jobs j
      JOIN org_summary_assessment o ON o.matched_job_id = j.id
      WHERE j.unit_id = $1;
      `,
      [r1.unitId]
    );
    assert.equal(Number(inserted[0].official_workers), 22);
    assert.equal(Number(inserted[0].contractor_workers), 39);
    assert.equal(Number(inserted[0].worker_count), 61);
    assert.equal(Number(inserted[0].risks_total), 37);
    assert.equal(Number(inserted[0].acceptable), 32);
    assert.equal(Number(inserted[0].low), 5);
    assert.equal(Number(inserted[0].medium), 0);
    assert.equal(Number(inserted[0].act_cnt), 0);
    assert.equal(Number(inserted[0].ra_cnt), 0);

    // Existing job EXP-JOB-MXBKB37R-425-5417 in برق must remain untouched
    const existingBargh = await executeSql<{ is_official: boolean; merged_into_job_id: string | null }>(
      `SELECT is_official, merged_into_job_id FROM exposure_jobs WHERE id = 'EXP-JOB-MXBKB37R-425-5417';`
    );
    assert.equal(existingBargh[0]?.is_official, false);
    assert.equal(existingBargh[0]?.merged_into_job_id, null);

    // 2nd run must be 100% idempotent
    const r2 = await applyAddUnitBarghTahvie({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(r2.unitAction, 'reused');
    assert.equal(r2.jobsInserted, 0);
    assert.equal(r2.jobsUpdated, 0);
    assert.equal(r2.jobsUnchanged, BARGH_TAHVIE_JOBS.length);
    assert.equal(r2.osaInserted, 0);
    assert.equal(r2.osaUpdated, 0);
    assert.equal(r2.auditEntriesCreated, 0);

    // Rollback must restore exact original state
    const rb = await rollbackAddUnitBarghTahvie({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(rb.osaDeleted, 7);
    assert.equal(rb.jobsDeleted, 7);
    assert.equal(rb.unitsDeleted, 1);

    const afterRb = await executeSql<{
      all_official: string;
      spt_official: string;
      spt_risks: string;
    }>(`
      SELECT
        (SELECT COUNT(*) FROM exposure_jobs WHERE is_official = true AND is_active = true)::text AS all_official,
        (SELECT COUNT(*) FROM exposure_jobs WHERE complex_id = 'CMP-SPT' AND is_official = true AND is_active = true)::text AS spt_official,
        (SELECT COALESCE(SUM(risks_total), 0) FROM org_summary_assessment WHERE matched_complex_id = 'CMP-SPT')::text AS spt_risks;
    `);
    assert.equal(Number(afterRb[0].all_official), 806);
    assert.equal(Number(afterRb[0].spt_official), 119);
    assert.equal(Number(afterRb[0].spt_risks), 1007);
  });

  it('reactivates an inactive/merged برق و تهویه unit and updates same-title job without duplicating', async () => {
    const testBatchId = `${ADD_UNIT_BARGH_TAHVIE_BATCH_ID}-reactivate-test`;
    await executeSql(`
      INSERT INTO exposure_units (id, complex_id, name, is_active, merged_into_unit_id, is_official, source)
      VALUES ('UNT-TEST-BT', 'CMP-SPT', 'برق\u200cوتهويه', false, 'UNT-SPT-001', false, 'رسمی');
      INSERT INTO exposure_jobs (
        id, complex_id, unit_id, title, role_type, work_type, worker_count,
        is_active, is_official, source, daily_hours_source
      )
      VALUES (
        'EXP-JOB-TEST-BT-1', 'CMP-SPT', 'UNT-TEST-BT', 'برنامه‌ريز', 'سایر', 'اداری', 1,
        true, false, 'شناسنامه', 'missing'
      );
    `);

    const rep = await applyAddUnitBarghTahvie({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(rep.unitId, 'UNT-TEST-BT');
    assert.equal(rep.unitAction, 'reactivated');
    assert.equal(rep.jobsUpdated, 1);
    assert.equal(rep.jobsInserted, 6);

    const rb = await rollbackAddUnitBarghTahvie({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(rb.unitsRestored, 1);
    assert.equal(rb.jobsRestored, 1);
    assert.equal(rb.jobsDeleted, 6);
    assert.equal(rb.osaDeleted, 7);

    const unitState = await executeSql<{ is_active: boolean; merged_into_unit_id: string | null }>(
      `SELECT is_active, merged_into_unit_id FROM exposure_units WHERE id = 'UNT-TEST-BT';`
    );
    assert.equal(unitState[0]?.is_active, false);
    assert.equal(unitState[0]?.merged_into_unit_id, 'UNT-SPT-001');
  });
});
