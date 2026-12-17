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
  ORG_DEDUP_STAGE3_HQ_CLEANUP_HC_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage0,
  runOrgDeduplicationStage1,
  runOrgDeduplicationStage1bQueueResolutions,
  runOrgDeduplicationStage2,
  runOrgDeduplicationStage2bHqQueueResolutions,
  runOrgDeduplicationStage3HqCleanupAndHeadcount,
  STAGE3_NUTRITION_UNIT_ID,
} from './orgDeduplicationService.ts';

test('Stage 3 HQ cleanup, re-matching, and official zero-headcount backfill execute atomically and roll back losslessly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-stage3-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg');

  try {
    resetRelationalSchemaReadyForTest();
    await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir,
    });

    await runOrgDeduplicationStage0({ syncLocalDb: false });
    await runOrgDeduplicationStage1({ syncLocalDb: false });
    await runOrgDeduplicationStage1bQueueResolutions({ syncLocalDb: false });
    await runOrgDeduplicationStage2({ syncLocalDb: false });
    await runOrgDeduplicationStage2bHqQueueResolutions({ syncLocalDb: false });

    const stage3 = await runOrgDeduplicationStage3HqCleanupAndHeadcount({ syncLocalDb: false });

    assert.equal(stage3.batchId, ORG_DEDUP_STAGE3_HQ_CLEANUP_HC_BATCH_ID);
    assert.equal(stage3.transactionAtomic, true);
    assert.equal(stage3.beforeCounts.jobs, 1041);
    assert.equal(stage3.afterCounts.jobs, 1038);
    assert.equal(stage3.beforeCounts.riskFactorResults, 6040);
    assert.equal(stage3.afterCounts.riskFactorResults, 6028);
    assert.equal(stage3.vwFactRiskCount, 6028);
    assert.equal(stage3.vwDimOrgCount, 1038);

    // 1. Nutrition unit cleanup (6 -> 3 jobs, 27 -> 15 RFRs, MAX headcounts in profile_headcount)
    assert.equal(stage3.nutritionUnitCleanup.unitId, STAGE3_NUTRITION_UNIT_ID);
    assert.equal(stage3.nutritionUnitCleanup.activeJobsBefore, 6);
    assert.equal(stage3.nutritionUnitCleanup.activeJobsAfter, 3);
    assert.equal(stage3.nutritionUnitCleanup.totalRfrBefore, 27);
    assert.equal(stage3.nutritionUnitCleanup.totalRfrAfter, 15);
    assert.equal(stage3.nutritionUnitCleanup.merges.length, 3);
    assert.ok(stage3.nutritionUnitCleanup.merges.every((m) => m.exactDuplicateRfrRemoved === 4));
    assert.ok(stage3.nutritionUnitCleanup.merges.every((m) => m.targetRfrAfter === 5));

    const planMerge = stage3.nutritionUnitCleanup.merges.find(
      (m) => m.targetJobId === 'EXP-JOB-MXBK4U0Q-7-1830'
    );
    assert.ok(planMerge);
    assert.equal(planMerge.logicalWorkerCountAfter, 2);
    assert.equal(planMerge.profileHeadcountAfter, 2);

    const restMerge = stage3.nutritionUnitCleanup.merges.find(
      (m) => m.targetJobId === 'EXP-JOB-MXBK4U1M-E-8305'
    );
    assert.ok(restMerge);
    assert.equal(restMerge.logicalWorkerCountAfter, 1);
    assert.equal(restMerge.profileHeadcountAfter, 1);

    // Duplicate منشی queue row closed
    const qDupMonshi = await executeSql<{ status: string; resolved_job_id: string | null }>(
      `SELECT status, resolved_job_id FROM job_matching_review_queue WHERE profile_job_id = 'EXP-JOB-MXBKB31J-1N8-8892';`
    );
    assert.equal(qDupMonshi[0]?.status, 'merged_duplicate');
    assert.equal(qDupMonshi[0]?.resolved_job_id, 'EXP-JOB-MXBK4U2E-L-6956');

    // 2. HQ re-evaluation highlights
    assert.equal(stage3.hqReevaluation.newlyMergedCount, 0);
    assert.equal(stage3.hqReevaluation.newlyQueuedCount, 1); // ;کارشناسHSE -> کارشناس ایمنی
    const hseItem = stage3.hqReevaluation.highlightedItems.find(
      (x) => x.jobId === 'EXP-JOB-MXBKB30T-1AZ-6289'
    );
    assert.ok(hseItem);
    assert.equal(hseItem.normalizedTitle, 'کارشناس hse');
    assert.equal(hseItem.disposition, 'queued_for_review');
    assert.equal(hseItem.newlyQueued, true);
    assert.equal(hseItem.matchedOfficialJobId, 'EXP-JOB-0475');

    const parkingItem = stage3.hqReevaluation.highlightedItems.find(
      (x) => x.jobId === 'EXP-JOB-MXBKB30V-1C4-9779'
    );
    assert.ok(parkingItem);
    assert.equal(parkingItem.normalizedTitle, 'مسئول پارکینگ');
    assert.equal(parkingItem.disposition, 'unmatched_non_official');

    // Raw titles in DB are never overwritten by normalization
    const rawParking = await executeSql<{ title: string }>(
      `SELECT title FROM exposure_jobs WHERE id = 'EXP-JOB-MXBKB30V-1C4-9779';`
    );
    assert.equal(rawParking[0]?.title, 'عنوان شغل مسئول پارکینگ');

    // 3. Preserved CMP-SPT unit queue rows (23, 26, 29)
    assert.deepEqual(
      stage3.preservedPendingUnitQueueRows.map((q) => q.id),
      [23, 26, 29]
    );

    // 4. Official zero-headcount backfill (9 jobs updated, non-zero official counts untouched)
    assert.equal(stage3.officialHeadcountBackfill.updatedJobsCount, 9);
    const whJob = await executeSql<{ worker_count: number; profile_headcount: number; headcount_source: string }>(
      `SELECT worker_count, profile_headcount, headcount_source FROM exposure_jobs WHERE id = 'EXP-JOB-0619';`
    );
    assert.equal(whJob[0]?.worker_count, 94);
    assert.equal(whJob[0]?.profile_headcount, 94);
    assert.equal(whJob[0]?.headcount_source, 'شناسنامه');

    // Non-zero official headcount jobs MUST NOT be overwritten
    const nonZeroOfficial = await executeSql<{ worker_count: number; profile_headcount: number }>(
      `SELECT worker_count, profile_headcount FROM exposure_jobs WHERE id = 'EXP-JOB-0604';`
    );
    assert.equal(nonZeroOfficial[0]?.worker_count, 1);
    assert.equal(nonZeroOfficial[0]?.profile_headcount, 60);

    // 5. Full lossless rollback of Stage 3
    const rb3 = await rollbackOrgDeduplicationBatchById(ORG_DEDUP_STAGE3_HQ_CLEANUP_HC_BATCH_ID, {
      syncLocalDb: false,
    });
    assert.equal(rb3.alreadyRolledBack, false);
    assert.equal(rb3.afterCounts.jobs, 1041);
    assert.equal(rb3.afterCounts.riskFactorResults, 6040);

    const factRiskAfterRb = await executeSql<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM vw_fact_risk;`
    );
    assert.equal(Number(factRiskAfterRb[0]?.cnt ?? 0), 6040);

    const nutCountAfterRb = await executeSql<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM exposure_jobs WHERE unit_id = $1 AND is_active = TRUE;`,
      [STAGE3_NUTRITION_UNIT_ID]
    );
    assert.equal(Number(nutCountAfterRb[0]?.cnt ?? 0), 6);

    const whAfterRb = await executeSql<{ worker_count: number }>(
      `SELECT worker_count FROM exposure_jobs WHERE id = 'EXP-JOB-0619';`
    );
    assert.equal(whAfterRb[0]?.worker_count, 1);

    const qDupMonshiAfterRb = await executeSql<{ status: string }>(
      `SELECT status FROM job_matching_review_queue WHERE profile_job_id = 'EXP-JOB-MXBKB31J-1N8-8892';`
    );
    assert.equal(qDupMonshiAfterRb[0]?.status, 'pending');
  } finally {
    await closeDbConnections();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
