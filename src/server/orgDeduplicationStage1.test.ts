import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { closeDbConnections, executeSql } from '../db/index.ts';
import { resetRelationalSchemaReadyForTest } from '../db/relationalCohraSync.ts';
import { seedDatabaseFromCompressedFiles } from '../../scripts/db-seed.ts';
import { SEED_DIR } from '../../scripts/db-export-seed.ts';
import {
  ORG_DEDUP_STAGE1_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage0,
  runOrgDeduplicationStage1,
  STAGE0_HQ_WAREHOUSE_UNIT_ID,
  STAGE0_SRV_BLAST_UNIT_ID,
  STAGE0_SPT_BLAST_UNIT_ID,
  STAGE1_PAINT_JOB_MERGE_PAIRS,
} from './orgDeduplicationService.ts';

test('runOrgDeduplicationStage1 applies Stage 0 queue approvals, paint Option A, and Category الف+ب units atomically and rolls back cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-stage1-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg');

  try {
    resetRelationalSchemaReadyForTest();
    await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir,
    });

    const stage0 = await runOrgDeduplicationStage0({ syncLocalDb: false });
    const stage1 = await runOrgDeduplicationStage1({ syncLocalDb: false });

    assert.equal(stage1.batchId, ORG_DEDUP_STAGE1_BATCH_ID);
    assert.equal(stage1.transactionAtomic, true);
    assert.equal(stage1.beforeCounts.complexes, 8);
    assert.equal(stage1.afterCounts.complexes, 8);
    assert.equal(stage1.beforeCounts.units, stage0.afterCounts.units);
    assert.equal(stage1.beforeCounts.units, 160);
    // 160 - 1 (paint unit) - 6 (Category الف) - 50 (Category ب) = 103
    assert.equal(stage1.afterCounts.units, 103);
    assert.equal(stage1.beforeCounts.jobs - stage1.afterCounts.jobs, 3);
    assert.equal(stage1.afterCounts.riskFactorResults, 6040);

    // Decision 1: 7 warehouse rows approved out of pending
    assert.equal(stage1.approvedWarehouseQueueRows.length, 7);
    for (const q of stage1.approvedWarehouseQueueRows) {
      assert.equal(q.resolvedUnitId, STAGE0_HQ_WAREHOUSE_UNIT_ID);
    }
    const approvedInDb = await executeSql<{ cnt: string | number }>(`
      SELECT COUNT(*) AS cnt FROM unit_mapping_review_queue WHERE review_tag = 'پیش‌فرض' AND status = 'approved';
    `);
    assert.equal(Number(approvedInDb[0]?.cnt ?? 0), 7);

    // Decision 2: Paint Workshop Option A
    assert.equal(stage1.paintWorkshopMerge.mergedJobs.length, 3);
    assert.equal(
      stage1.paintWorkshopMerge.mergedJobs.reduce((s, m) => s + m.rfrMoved, 0),
      23
    );

    const blastUnitRows = await executeSql<{
      is_active: boolean;
      merged_into_unit_id: string | null;
      is_official: boolean;
    }>(`SELECT is_active, merged_into_unit_id, is_official FROM exposure_units WHERE id = $1;`, [
      STAGE0_SRV_BLAST_UNIT_ID,
    ]);
    assert.equal(blastUnitRows[0]?.is_active, false);
    assert.equal(blastUnitRows[0]?.is_official, false);
    assert.equal(blastUnitRows[0]?.merged_into_unit_id, STAGE0_SPT_BLAST_UNIT_ID);

    for (const pair of STAGE1_PAINT_JOB_MERGE_PAIRS) {
      const srcRows = await executeSql<{
        is_active: boolean;
        merged_into_job_id: string | null;
      }>(`SELECT is_active, merged_into_job_id FROM exposure_jobs WHERE id = $1;`, [pair.sourceJobId]);
      assert.equal(srcRows[0]?.is_active, false);
      assert.equal(srcRows[0]?.merged_into_job_id, pair.targetJobId);

      const dstRfrRows = await executeSql<{ cnt: string | number }>(`
        SELECT COUNT(*) AS cnt
        FROM risk_factor_results rfr
        JOIN risk_assessments ra ON ra.id = rfr.assessment_id
        WHERE ra.job_id = $1;
      `, [pair.targetJobId]);
      assert.ok(Number(dstRfrRows[0]?.cnt ?? 0) > 0);
    }

    const jobAliases = await executeSql<{ job_id: string; alias_title: string }>(`
      SELECT job_id, alias_title FROM job_alias WHERE batch_id = $1;
    `, [ORG_DEDUP_STAGE1_BATCH_ID]);
    assert.equal(jobAliases.length, 3);

    // Decision 3: 6 Category الف + 50 Category ب = 56 unit merges; 24 Category ج stay pending
    assert.equal(stage1.summaryByCategory.categoryACount, 6);
    assert.equal(stage1.summaryByCategory.categoryBCount, 50);
    assert.equal(stage1.unitMerges.length, 56);
    assert.equal(stage1.summaryByCategory.categoryCMultiCandidateQueuedCount, 21);
    assert.equal(stage1.summaryByCategory.categoryCCrossComplexQueuedCount, 1);
    assert.equal(stage1.summaryByCategory.categoryCCrossComplexAlreadyQueuedCount, 2);
    assert.equal(stage1.pendingQueueRows.length, 24);

    // Active BI views remain strictly synced with 6,040 risk_factor_results and 103 active units
    const dimOrgUnits = await executeSql<{ cnt: string | number }>(`
      SELECT COUNT(DISTINCT unit_id) AS cnt FROM vw_dim_org;
    `);
    assert.equal(Number(dimOrgUnits[0]?.cnt ?? 0), 103);

    const factRiskCnt = await executeSql<{ cnt: string | number }>(`
      SELECT COUNT(*) AS cnt FROM vw_fact_risk;
    `);
    assert.equal(Number(factRiskCnt[0]?.cnt ?? 0), 6040);

    // Rollback Stage 1 must restore exact post-Stage-0 state
    const rb = await rollbackOrgDeduplicationBatchById(ORG_DEDUP_STAGE1_BATCH_ID, {
      syncLocalDb: false,
    });
    assert.equal(rb.alreadyRolledBack, false);
    assert.equal(rb.afterCounts.complexes, 8);
    assert.equal(rb.afterCounts.units, 160);
    assert.equal(rb.afterCounts.jobs, stage0.afterCounts.jobs);
    assert.equal(rb.afterCounts.riskFactorResults, 6040);

    const pendingAfterRb = await executeSql<{ cnt: string | number }>(`
      SELECT COUNT(*) AS cnt FROM unit_mapping_review_queue WHERE status = 'pending';
    `);
    assert.equal(Number(pendingAfterRb[0]?.cnt ?? 0), 9);

    const blastActiveAfterRb = await executeSql<{ is_active: boolean }>(`
      SELECT is_active FROM exposure_units WHERE id = $1;
    `, [STAGE0_SRV_BLAST_UNIT_ID]);
    assert.equal(blastActiveAfterRb[0]?.is_active, true);
  } finally {
    await closeDbConnections().catch(() => undefined);
    resetRelationalSchemaReadyForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
