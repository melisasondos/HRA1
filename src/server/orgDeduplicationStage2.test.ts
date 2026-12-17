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
  ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID,
  ORG_DEDUP_STAGE2_BATCH_ID,
  ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage0,
  runOrgDeduplicationStage1,
  runOrgDeduplicationStage1bQueueResolutions,
  runOrgDeduplicationStage2,
  runOrgDeduplicationStage2bHqQueueResolutions,
  STAGE1B_CENTRAL_TREATMENT_UNIT_ID,
  STAGE1B_INDUSTRIAL_WASTE_UNIT_ID,
  STAGE1B_INDUSTRIAL_WATER_UNIT_ID,
  STAGE1B_NUTRITION_SOURCE_UNIT_ID,
  STAGE1B_NUTRITION_TARGET_UNIT_ID,
  STAGE1B_PENDING_UNIT_IDS,
  STAGE2B_HQ_EXPERT_UNIT_IDS,
  STAGE2B_HQ_QUEUE_STATUS,
} from './orgDeduplicationService.ts';

test('Stage 1b queue resolutions and Stage 2 job deduplication execute atomically, preserve all 6,040 RFR + vw_fact_risk rows, and roll back cleanly', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-stage2-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg');

  try {
    resetRelationalSchemaReadyForTest();
    await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir,
    });

    await runOrgDeduplicationStage0({ syncLocalDb: false });
    const stage1 = await runOrgDeduplicationStage1({ syncLocalDb: false });
    assert.equal(stage1.afterCounts.units, 103);

    // Run Stage 1b queue resolutions
    const stage1b = await runOrgDeduplicationStage1bQueueResolutions({ syncLocalDb: false });
    assert.equal(stage1b.batchId, ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID);
    assert.equal(stage1b.transactionAtomic, true);
    assert.equal(stage1b.beforeCounts.units, 103);
    assert.equal(stage1b.afterCounts.units, 84);
    assert.equal(stage1b.afterCounts.jobs, stage1.afterCounts.jobs);
    assert.equal(stage1b.afterCounts.riskFactorResults, 6040);
    assert.equal(stage1b.approvedUnitMerges.length, 17);

    // Overrides (20, 24, 31) -> تعمیرگاه سنگین (UNT-SPT-002)
    for (const overrideQId of [20, 24, 31]) {
      const m = stage1b.approvedUnitMerges.find((x) => x.queueId === overrideQId);
      assert.ok(m, `Expected override queue id=${overrideQId}`);
      assert.equal(m.targetUnitId, 'UNT-SPT-002');
      assert.equal(m.overrodeSuggestion, true);
    }

    // Queue id=10 (تصفیه خانه مرکزی) split job-first
    assert.equal(stage1b.centralTreatmentSplit.jobs.length, 7);
    const waterJobs = stage1b.centralTreatmentSplit.jobs.filter(
      (j) => j.targetUnitId === STAGE1B_INDUSTRIAL_WATER_UNIT_ID
    );
    const wasteJobs = stage1b.centralTreatmentSplit.jobs.filter(
      (j) => j.targetUnitId === STAGE1B_INDUSTRIAL_WASTE_UNIT_ID
    );
    assert.equal(waterJobs.length, 5);
    assert.equal(wasteJobs.length, 2);
    const tphInactive = await executeSql<{ is_active: boolean; merged_into_unit_id: string | null }>(
      `SELECT is_active, merged_into_unit_id FROM exposure_units WHERE id = $1;`,
      [STAGE1B_CENTRAL_TREATMENT_UNIT_ID]
    );
    assert.equal(tphInactive[0]?.is_active, false);
    assert.equal(tphInactive[0]?.merged_into_unit_id, STAGE1B_INDUSTRIAL_WATER_UNIT_ID);

    // Queue id=2 -> id=19 (برنامه ریزی- اداره تغذیه)
    assert.equal(stage1b.nutritionMerge.totalJobsInRemainingUnit, 6);
    assert.equal(stage1b.nutritionMerge.totalRfrInRemainingUnit, 27);
    assert.equal(stage1b.nutritionMerge.reviewTag, 'تعیین مجتمع اداره تغذیه');
    const nutSrc = await executeSql<{ is_active: boolean; merged_into_unit_id: string | null }>(
      `SELECT is_active, merged_into_unit_id FROM exposure_units WHERE id = $1;`,
      [STAGE1B_NUTRITION_SOURCE_UNIT_ID]
    );
    assert.equal(nutSrc[0]?.is_active, false);
    assert.equal(nutSrc[0]?.merged_into_unit_id, STAGE1B_NUTRITION_TARGET_UNIT_ID);
    const nutDst = await executeSql<{ is_official: boolean; source: string }>(
      `SELECT is_official, source FROM exposure_units WHERE id = $1;`,
      [STAGE1B_NUTRITION_TARGET_UNIT_ID]
    );
    assert.equal(nutDst[0]?.is_official, false);
    assert.equal(nutDst[0]?.source, 'شناسنامه');

    // Exact 5 units remain pending
    assert.equal(stage1b.pendingQueueRows.length, 5);
    assert.deepEqual(
      stage1b.pendingQueueRows.map((q) => q.id),
      [1, 19, 23, 26, 29]
    );

    // Run Stage 2 job deduplication
    const stage2 = await runOrgDeduplicationStage2({ syncLocalDb: false });
    assert.equal(stage2.batchId, ORG_DEDUP_STAGE2_BATCH_ID);
    assert.equal(stage2.transactionAtomic, true);
    assert.equal(stage2.beforeCounts.units, 84);
    assert.equal(stage2.afterCounts.units, 84);
    assert.equal(stage2.authoritativeOfficialJobsCount, 806);
    assert.equal(stage2.afterCounts.riskFactorResults, 6040);
    assert.equal(stage2.vwFactRiskCount, 6040);
    assert.equal(stage2.vwDimOrgCount, stage2.afterCounts.jobs);
    assert.equal(stage2.pendingUnitsExcludedCount, 5);
    assert.equal(stage2.pendingUnitJobsExcludedCount, 14);
    assert.equal(stage2.summary.warehouseExpertMergedCount, 2);

    // Verify Warehouse explicit merge preserves worker_count=1 and accumulates profile_headcount=94
    const whTarget = await executeSql<{
      worker_count: number;
      profile_headcount: number | null;
      headcount_source: string | null;
      is_official: boolean;
      source: string;
    }>(
      `SELECT worker_count, profile_headcount, headcount_source, is_official, source FROM exposure_jobs WHERE id = 'EXP-JOB-0619';`
    );
    assert.equal(whTarget[0]?.worker_count, 1);
    assert.equal(whTarget[0]?.profile_headcount, 94);
    assert.equal(whTarget[0]?.headcount_source, 'شناسنامه');
    assert.equal(whTarget[0]?.is_official, true);
    assert.equal(whTarget[0]?.source, 'فهرست رسمی');

    // Verify HR many-to-1 (49 + 60 = 109)
    const hrTarget = await executeSql<{ worker_count: number; profile_headcount: number | null }>(
      `SELECT worker_count, profile_headcount FROM exposure_jobs WHERE id = 'EXP-JOB-0509';`
    );
    assert.equal(hrTarget[0]?.profile_headcount, 109);

    // Verify Pending unit jobs were NOT merged or marked official
    const pendingJobsInDb = await executeSql<{ is_active: boolean; is_official: boolean }>(
      `SELECT is_active, is_official FROM exposure_jobs WHERE unit_id = ANY($1::text[]) AND is_active = TRUE;`,
      [STAGE1B_PENDING_UNIT_IDS] as unknown as never[]
    );
    assert.equal(pendingJobsInDb.length, 14);
    assert.ok(pendingJobsInDb.every((j) => j.is_official === false));

    // Verify job_alias & job_matching_review_queue populated (deduplicated per unique (targetJobId, sourceTitle))
    const expectedUniqueAliasPairs = new Set(
      stage2.mergedJobs.map((m) => `${m.targetJobId}::${m.sourceJobTitle}`)
    ).size;
    assert.equal(stage2.summary.jobAliasesCreatedCount, expectedUniqueAliasPairs);
    assert.ok(stage2.summary.categoryBQueuedForReviewCount > 0);
    const pendingJobQ = await executeSql<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM job_matching_review_queue WHERE batch_id = $1 AND status = 'pending';`,
      [ORG_DEDUP_STAGE2_BATCH_ID]
    );
    assert.equal(Number(pendingJobQ[0]?.cnt ?? 0), stage2.summary.categoryBQueuedForReviewCount);

    // Run Stage 2b HQ queue expert resolution (id=1, id=19 stay in CMP-HQ with status='تصمیم کارشناس: ستاد')
    const stage2b = await runOrgDeduplicationStage2bHqQueueResolutions({ syncLocalDb: false });
    assert.equal(stage2b.batchId, ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID);
    assert.equal(stage2b.transactionAtomic, true);
    assert.equal(stage2b.stage2AlreadyApplied, true);
    assert.equal(stage2b.afterCounts.units, 84);
    assert.equal(stage2b.afterCounts.jobs, stage2.afterCounts.jobs);
    assert.equal(stage2b.authoritativeOfficialJobsCount, 806);
    assert.equal(stage2b.afterCounts.riskFactorResults, 6040);
    assert.equal(stage2b.vwFactRiskCount, 6040);
    assert.equal(stage2b.closedQueueRows.length, 2);
    assert.ok(stage2b.closedQueueRows.every((q) => q.newStatus === STAGE2B_HQ_QUEUE_STATUS));
    assert.equal(stage2b.remainingPendingUnitQueueRows.length, 3);
    assert.deepEqual(
      stage2b.remainingPendingUnitQueueRows.map((q) => q.id),
      [23, 26, 29]
    );
    assert.equal(stage2b.jobFirstEvaluations.length, 11);
    assert.equal(stage2b.nonOfficialJobsOutsideOfficialList.length, 11);
    assert.ok(stage2b.nonOfficialJobsOutsideOfficialList.every((j) => j.isOfficial === false && j.source === 'شناسنامه'));
    assert.equal(stage2b.queuedReviewJobs.length, 4);

    const closedQDb = await executeSql<{
      id: number;
      status: string;
      target_complex_id: string | null;
      suggested_unit_id: string | null;
      resolved_by: string | null;
    }>(
      `SELECT id, status, target_complex_id, suggested_unit_id, resolved_by FROM unit_mapping_review_queue WHERE id IN (1, 19) ORDER BY id ASC;`
    );
    assert.equal(closedQDb.length, 2);
    assert.ok(closedQDb.every((r) => r.status === STAGE2B_HQ_QUEUE_STATUS));
    assert.ok(closedQDb.every((r) => r.target_complex_id === 'CMP-HQ' && r.suggested_unit_id === null));
    assert.ok(closedQDb.every((r) => r.resolved_by === 'expert'));

    const hqJobsAfter2b = await executeSql<{ complex_id: string; is_official: boolean; source: string }>(
      `SELECT complex_id, is_official, source FROM exposure_jobs WHERE unit_id = ANY($1::text[]) AND is_active = TRUE;`,
      [[...STAGE2B_HQ_EXPERT_UNIT_IDS]] as unknown as never[]
    );
    assert.equal(hqJobsAfter2b.length, 11);
    assert.ok(hqJobsAfter2b.every((j) => j.complex_id === 'CMP-HQ' && j.is_official === false && j.source === 'شناسنامه'));

    // Rollback Stage 2b -> must restore id=1 and id=19 back to 'pending' (5 pending rows total)
    const rb2b = await rollbackOrgDeduplicationBatchById(ORG_DEDUP_STAGE2B_HQ_QUEUE_BATCH_ID, {
      syncLocalDb: false,
    });
    assert.equal(rb2b.alreadyRolledBack, false);
    assert.equal(rb2b.afterCounts.riskFactorResults, 6040);
    const pendingAfterRb2b = await executeSql<{ id: number }>(
      `SELECT id FROM unit_mapping_review_queue WHERE status = 'pending' ORDER BY id ASC;`
    );
    assert.deepEqual(
      pendingAfterRb2b.map((r) => r.id),
      [1, 19, 23, 26, 29]
    );
    const q19AfterRb2b = await executeSql<{ target_complex_id: string | null; suggested_unit_id: string | null; review_tag: string }>(
      `SELECT target_complex_id, suggested_unit_id, review_tag FROM unit_mapping_review_queue WHERE id = 19;`
    );
    assert.equal(q19AfterRb2b[0]?.target_complex_id, 'CMP-SRV');
    assert.equal(q19AfterRb2b[0]?.suggested_unit_id, 'UNT-SRV-003');
    assert.equal(q19AfterRb2b[0]?.review_tag, 'تعیین مجتمع اداره تغذیه');

    // Rollback Stage 2 -> must restore exact Stage 1b post-state
    const rb2 = await rollbackOrgDeduplicationBatchById(ORG_DEDUP_STAGE2_BATCH_ID, {
      syncLocalDb: false,
    });
    assert.equal(rb2.alreadyRolledBack, false);
    assert.equal(rb2.afterCounts.units, 84);
    assert.equal(rb2.afterCounts.jobs, stage2.beforeCounts.jobs);
    assert.equal(rb2.afterCounts.riskFactorResults, 6040);

    const factRiskAfterRb2 = await executeSql<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM vw_fact_risk;`
    );
    assert.equal(Number(factRiskAfterRb2[0]?.cnt ?? 0), 6040);

    const whAfterRb2 = await executeSql<{ profile_headcount: number | null; merged_into_job_id: string | null }>(
      `SELECT profile_headcount, merged_into_job_id FROM exposure_jobs WHERE id = 'EXP-JOB-0619';`
    );
    assert.equal(whAfterRb2[0]?.profile_headcount, null);

    // Rollback Stage 1b -> must restore exact Stage 1 post-state (103 units, 24 pending queue rows)
    const rb1b = await rollbackOrgDeduplicationBatchById(ORG_DEDUP_STAGE1B_QUEUE_BATCH_ID, {
      syncLocalDb: false,
    });
    assert.equal(rb1b.alreadyRolledBack, false);
    assert.equal(rb1b.afterCounts.units, 103);
    assert.equal(rb1b.afterCounts.jobs, stage1.afterCounts.jobs);
    assert.equal(rb1b.afterCounts.riskFactorResults, 6040);

    const pendingUnitQAfterRb1b = await executeSql<{ cnt: string | number }>(
      `SELECT COUNT(*) AS cnt FROM unit_mapping_review_queue WHERE status = 'pending';`
    );
    assert.equal(Number(pendingUnitQAfterRb1b[0]?.cnt ?? 0), 24);
  } finally {
    await closeDbConnections().catch(() => undefined);
    resetRelationalSchemaReadyForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
