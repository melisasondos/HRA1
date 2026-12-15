import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { closeDbConnections, executeSql } from '../db/index.ts';
import { resetRelationalSchemaReadyForTest } from '../db/relationalCohraSync.ts';
import { seedDatabaseFromCompressedFiles } from '../../scripts/db-seed.ts';
import { SEED_DIR } from '../../scripts/db-export-seed.ts';
import { getAnalyticsTrend } from './analyticsService.ts';
import { getRiskMapData } from './correctiveActionsPhaseBService.ts';
import { listRiskRowsForLinking } from './correctiveActionsService.ts';
import {
  ORG_DEDUP_STAGE0_BATCH_ID,
  rollbackOrgDeduplicationBatchById,
  runOrgDeduplicationStage0,
  STAGE0_HQ_WAREHOUSE_UNIT_ID,
  STAGE0_SOURCE_COMPLEX_IDS,
  STAGE0_SRV_BLAST_UNIT_ID,
  STAGE0_SRV_BLAST_UNIT_NAME,
  STAGE0_SPT_BLAST_UNIT_ID,
  STAGE0_TARGET_COMPLEX_IDS,
} from './orgDeduplicationService.ts';

test('runOrgDeduplicationStage0 executes atomically, updates active views/queries cleanly, and rolls back identically', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-stage0-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg');

  try {
    resetRelationalSchemaReadyForTest();
    await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir,
    });

    const report = await runOrgDeduplicationStage0({ syncLocalDb: false });

    assert.equal(report.batchId, ORG_DEDUP_STAGE0_BATCH_ID);
    assert.equal(report.transactionAtomic, true);
    assert.equal(report.beforeCounts.complexes, 10);
    assert.equal(report.afterCounts.complexes, 8);
    assert.equal(report.beforeCounts.jobs, report.afterCounts.jobs);
    assert.equal(report.beforeCounts.riskFactorResults, 6040);
    assert.equal(report.afterCounts.riskFactorResults, 6040);

    // 2 source complexes deactivated
    assert.equal(report.deactivatedComplexes.length, 2);
    const inactiveComplexRows = await executeSql<{
      id: string;
      is_active: boolean;
      merged_into_complex_id: string | null;
      is_official: boolean;
    }>(`
      SELECT id, is_active, merged_into_complex_id, is_official
      FROM exposure_complexes
      WHERE id IN ($1, $2)
      ORDER BY id;
    `, [STAGE0_SOURCE_COMPLEX_IDS.hqDuplicate, STAGE0_SOURCE_COMPLEX_IDS.warehousesSupport]);

    assert.equal(inactiveComplexRows.length, 2);
    for (const c of inactiveComplexRows) {
      assert.equal(c.is_active, false);
      assert.equal(c.is_official, false);
      assert.equal(c.merged_into_complex_id, STAGE0_TARGET_COMPLEX_IDS.hq);
    }

    // 1) CMP-MXBKB2ZU-ZT-8256: 9 merged into HQ official units + 2 unmatched moved to CMP-HQ and queued
    const hqDupDecisions = report.unitDecisions.filter(
      (d) => d.sourceComplexId === STAGE0_SOURCE_COMPLEX_IDS.hqDuplicate
    );
    assert.equal(hqDupDecisions.length, 11);

    const hqMerged = hqDupDecisions.filter((d) => d.disposition === 'merged_to_hq_official');
    const hqUnmatched = hqDupDecisions.filter((d) => d.disposition === 'moved_unmatched_to_hq_queue');
    assert.equal(hqMerged.length, 9);
    assert.equal(hqUnmatched.length, 2);

    assert.equal(
      hqMerged.reduce((s, d) => s + d.jobsTransferred, 0),
      104
    );
    assert.equal(
      hqMerged.reduce((s, d) => s + d.rfrTransferred, 0),
      628
    );
    assert.equal(
      hqUnmatched.reduce((s, d) => s + d.jobsTransferred, 0),
      8
    );
    assert.equal(
      hqUnmatched.reduce((s, d) => s + d.rfrTransferred, 0),
      38
    );

    const contractorSafetyDecision = hqUnmatched.find(
      (d) => d.sourceUnitId === 'UNT-MXBKB30U-1BQ-6054'
    );
    assert.ok(contractorSafetyDecision, 'کارشناس ایمنی دفاتر پیمانکاران must stay unmatched');
    const nutritionDecision = hqUnmatched.find(
      (d) => d.sourceUnitId === 'UNT-MXBKB31I-1MV-9437'
    );
    assert.ok(nutritionDecision, 'برنامه ریزی- اداره تغذیه must stay unmatched');

    // 2) CMP-MXBKB31P-1P0-5851: 3 paint units -> CMP-SRV new unit, 1 job-first -> UNT-HQ-013, 7 default -> UNT-HQ-013 + queue
    const whDecisions = report.unitDecisions.filter(
      (d) => d.sourceComplexId === STAGE0_SOURCE_COMPLEX_IDS.warehousesSupport
    );
    assert.equal(whDecisions.length, 11);

    const srvBlast = whDecisions.filter((d) => d.disposition === 'moved_to_new_srv_unit');
    const jobFirst = whDecisions.filter((d) => d.disposition === 'merged_by_job_first');
    const defaulted = whDecisions.filter((d) => d.disposition === 'defaulted_to_hq_warehouse_queue');
    assert.equal(srvBlast.length, 3);
    assert.equal(
      srvBlast.reduce((s, d) => s + d.jobsTransferred, 0),
      3
    );
    assert.equal(
      srvBlast.reduce((s, d) => s + d.rfrTransferred, 0),
      23
    );
    assert.equal(jobFirst.length, 1);
    assert.equal(jobFirst[0].matchedOfficialJobId, 'EXP-JOB-0623');
    assert.equal(jobFirst[0].targetUnitId, STAGE0_HQ_WAREHOUSE_UNIT_ID);
    assert.equal(jobFirst[0].rfrTransferred, 4);
    assert.equal(defaulted.length, 7);
    assert.equal(
      defaulted.reduce((s, d) => s + d.jobsTransferred, 0),
      7
    );
    assert.equal(
      defaulted.reduce((s, d) => s + d.rfrTransferred, 0),
      43
    );

    // Check overlap report against CMP-SPT / UNT-SPT-017
    assert.equal(report.blastOverlapWithRepairSupport.newUnitId, STAGE0_SRV_BLAST_UNIT_ID);
    assert.equal(report.blastOverlapWithRepairSupport.newUnitName, STAGE0_SRV_BLAST_UNIT_NAME);
    assert.equal(report.blastOverlapWithRepairSupport.existingSptUnitId, STAGE0_SPT_BLAST_UNIT_ID);
    assert.ok(report.blastOverlapWithRepairSupport.overlappingJobPairs.length >= 3);

    // Queue should contain 2 + 7 = 9 pending rows
    assert.equal(report.unitMappingReviewQueue.length, 9);
    assert.equal(
      report.unitMappingReviewQueue.filter((q) => q.reviewTag === 'بی‌تطبیق_ستادی').length,
      2
    );
    assert.equal(
      report.unitMappingReviewQueue.filter((q) => q.reviewTag === 'پیش‌فرض').length,
      7
    );

    // Active-only visibility across BI views & services
    const dimOrgComplexes = await executeSql<{ complex_id: string }>(`
      SELECT DISTINCT complex_id FROM vw_dim_org ORDER BY complex_id;
    `);
    assert.equal(dimOrgComplexes.length, 8);
    assert.ok(!dimOrgComplexes.some((c) => c.complex_id === STAGE0_SOURCE_COMPLEX_IDS.hqDuplicate));
    assert.ok(
      !dimOrgComplexes.some((c) => c.complex_id === STAGE0_SOURCE_COMPLEX_IDS.warehousesSupport)
    );

    const vwRiskCount = await executeSql<{ cnt: string | number }>(`
      SELECT COUNT(*) AS cnt FROM vw_fact_risk;
    `);
    assert.equal(Number(vwRiskCount[0]?.cnt ?? 0), 6040);

    const riskMap = await getRiskMapData();
    assert.equal(riskMap.complexes.length, 8);

    const scopeOptions = await listRiskRowsForLinking({ limit: 5 });
    assert.equal(scopeOptions.complexes.length, 8);

    const trend = await getAnalyticsTrend({});
    assert.ok(trend.points.length >= 1);

    // Rollback must restore exact pre-Stage-0 state
    const rollbackReport = await rollbackOrgDeduplicationBatchById(ORG_DEDUP_STAGE0_BATCH_ID, {
      syncLocalDb: false,
    });
    assert.equal(rollbackReport.alreadyRolledBack, false);
    assert.equal(rollbackReport.afterCounts.complexes, report.beforeCounts.complexes);
    assert.equal(rollbackReport.afterCounts.units, report.beforeCounts.units);
    assert.equal(rollbackReport.afterCounts.jobs, report.beforeCounts.jobs);
    assert.equal(rollbackReport.afterCounts.riskFactorResults, 6040);

    const blastUnitAfterRollback = await executeSql<{ id: string }>(`
      SELECT id FROM exposure_units WHERE id = $1;
    `, [STAGE0_SRV_BLAST_UNIT_ID]);
    assert.equal(blastUnitAfterRollback.length, 0);

    const queueAfterRollback = await executeSql<{ id: number }>(`
      SELECT id FROM unit_mapping_review_queue WHERE batch_id = $1;
    `, [ORG_DEDUP_STAGE0_BATCH_ID]);
    assert.equal(queueAfterRollback.length, 0);

    // Idempotent second rollback
    const secondRollback = await rollbackOrgDeduplicationBatchById(ORG_DEDUP_STAGE0_BATCH_ID, {
      syncLocalDb: false,
    });
    assert.equal(secondRollback.alreadyRolledBack, true);
  } finally {
    await closeDbConnections().catch(() => undefined);
    resetRelationalSchemaReadyForTest();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
