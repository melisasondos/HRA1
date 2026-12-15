import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { closeDbConnections, executeSql } from '../db/index.ts';
import { seedDatabaseFromCompressedFiles } from '../../scripts/db-seed.ts';
import { SEED_DIR } from '../../scripts/db-export-seed.ts';
import {
  applyOelPhase4ExpertDecisions,
  OEL_PHASE4_BATCH_IDS,
  rollbackOelBatchById,
} from './oelPhase4BatchService.ts';

test('applyOelPhase4ExpertDecisions executes all 5 groups atomically with full audit_log, selective recalculation, and rollback support', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-oelphase4-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg');

  try {
    await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir,
    });

    const preExistingBatch = await executeSql<{ cnt: string | number }>(`
      SELECT COUNT(*) AS cnt
      FROM audit_log
      WHERE batch_id = $1;
    `, [OEL_PHASE4_BATCH_IDS.group1InferredUnits]);
    const seededWithPhase4 = Number(preExistingBatch[0]?.cnt ?? 0) > 0;

    if (seededWithPhase4) {
      // Verify the exported seed itself preserves full Phase 4 rollback & restoration fidelity
      const rb3Seed = await rollbackOelBatchById(OEL_PHASE4_BATCH_IDS.group3ExpertUnits);
      assert.equal(rb3Seed.alreadyRolledBack, false);
      assert.equal(rb3Seed.rolledBackExposureRows, 1032);
      assert.equal(rb3Seed.totalFactorResultsBefore, 6040);
      assert.equal(rb3Seed.totalFactorResultsAfter, 6040);

      const rb2cSeed = await rollbackOelBatchById(OEL_PHASE4_BATCH_IDS.group2cWbgt30lxTypo);
      assert.equal(rb2cSeed.alreadyRolledBack, false);
      assert.equal(rb2cSeed.rolledBackExposureRows, 1);

      const rb2bSeed = await rollbackOelBatchById(OEL_PHASE4_BATCH_IDS.group2bBenzeneStyreneCategory);
      assert.equal(rb2bSeed.alreadyRolledBack, false);
      assert.equal(rb2bSeed.rolledBackExposureRows, 4);
      assert.equal(rb2bSeed.rolledBackFactorRows, 4);

      const restoredBenzeneFromSeed = await executeSql<{ category: string; factor_key: string; initial_level_rank: number | null }>(`
        SELECT category::text AS category, factor_key, initial_level_rank
        FROM risk_factor_results
        WHERE id IN (5319, 5338);
      `);
      for (const rfr of restoredBenzeneFromSeed) {
        assert.equal(rfr.category, 'physical');
        assert.equal(rfr.factor_key, 'physical::custom_بنزن');
        assert.equal(rfr.initial_level_rank, null);
      }

      const restoredEmfFromSeed = await executeSql<{ exposure_amount: string; unit_of_measure: string | null; unit_source: string | null }>(`
        SELECT exposure_amount, unit_of_measure, unit_source
        FROM exposure_activity_exposures
        WHERE id = 'EXP-JSON-MXBKB323-1TL-3536';
      `);
      assert.equal(restoredEmfFromSeed[0]?.exposure_amount, '19/13µt');
      assert.equal(restoredEmfFromSeed[0]?.unit_of_measure, null);
      assert.equal(restoredEmfFromSeed[0]?.unit_source, null);

      const rb2aSeed = await rollbackOelBatchById(OEL_PHASE4_BATCH_IDS.group2aEmfToWbgt);
      assert.equal(rb2aSeed.alreadyRolledBack, false);
      assert.equal(rb2aSeed.rolledBackExposureRows, 19);

      const rb1Seed = await rollbackOelBatchById(OEL_PHASE4_BATCH_IDS.group1InferredUnits);
      assert.equal(rb1Seed.alreadyRolledBack, false);
      assert.equal(rb1Seed.rolledBackExposureRows, 593);

      // Clear prior phase4 audit markers in this isolated temp test DB before re-applying from clean pre-Phase-4 state
      await executeSql(`
        DELETE FROM audit_log
        WHERE batch_id LIKE 'oel-phase4%' OR batch_id LIKE 'rollback:oel-phase4%';
      `);
    }

    const report = await applyOelPhase4ExpertDecisions({ writeReportFiles: false });

    assert.equal(report.transactionAtomic, true);
    assert.equal(report.totalFactorResultsBefore, 6040);
    assert.equal(report.totalFactorResultsAfter, 6040);

    // Group 1: 593 inferred rows
    const g1 = report.groups.find((g) => g.groupKey === '1')!;
    assert.equal(g1.modifiedExposureRows, 593);
    assert.equal(g1.unitSource, 'inferred');

    // Group 2a: 19 EMF °C -> WBGT
    const g2a = report.groups.find((g) => g.groupKey === '2a')!;
    assert.equal(g2a.modifiedExposureRows, 19);
    assert.equal(report.emfReclassificationList.length, 19);

    // Group 2b: 2 Benzene + 2 Styrene physical -> chemical
    const g2b = report.groups.find((g) => g.groupKey === '2b')!;
    assert.equal(g2b.modifiedExposureRows, 4);

    // Group 2c: 30lx -> 30 °C
    const g2c = report.groups.find((g) => g.groupKey === '2c')!;
    assert.equal(g2c.modifiedExposureRows, 1);

    // Group 3: expert units
    const g3 = report.groups.find((g) => g.groupKey === '3')!;
    assert.equal(g3.modifiedExposureRows, 1032);
    assert.equal(g3.unitSource, 'expert');

    // Group C must remain completely untouched
    assert.equal(report.groupCSummary.totalRows, 62);
    assert.equal(report.groupCSummary.touchedRows, 0);

    // Verify 19 EMF rows moved to phy_wbgt cleanly
    const movedEmfRows = await executeSql<{
      id: string;
      catalog_key: string;
      agent_name: string;
      unit_of_measure: string;
    }>(`
      SELECT id, catalog_key, agent_name, unit_of_measure
      FROM exposure_activity_exposures
      WHERE id = ANY($1::text[]);
    `, [report.emfReclassificationList.map((i) => i.exposureId)]);
    assert.equal(movedEmfRows.length, 19);
    for (const r of movedEmfRows) {
      assert.equal(r.catalog_key, 'phy_wbgt');
      assert.equal(r.unit_of_measure, '°C');
    }

    // Verify 2 Benzene + 2 Styrene rows moved to chemical & Benzene RFRs updated to chemical::chem_benzene rank 4
    const movedChem = await executeSql<{ id: string; category: string; catalog_key: string | null }>(`
      SELECT id, category::text AS category, catalog_key
      FROM exposure_activity_exposures
      WHERE id IN (
        'EXP-JSON-MXBKB37O-409-7604',
        'EXP-JSON-MXBKB37O-40A-4672',
        'EXP-JSON-MXBKB37P-40X-7301',
        'EXP-JSON-MXBKB37P-40Y-1182'
      );
    `);
    assert.equal(movedChem.length, 4);
    for (const r of movedChem) {
      assert.equal(r.category, 'chemical');
    }

    const movedBenzeneRfrs = await executeSql<{ id: number; category: string; factor_key: string; initial_level_rank: number | null }>(`
      SELECT id, category::text AS category, factor_key, initial_level_rank
      FROM risk_factor_results
      WHERE id IN (5319, 5338)
      ORDER BY id;
    `);
    assert.equal(movedBenzeneRfrs.length, 2);
    for (const rfr of movedBenzeneRfrs) {
      assert.equal(rfr.category, 'chemical');
      assert.equal(rfr.factor_key, 'chemical::chem_benzene');
      assert.equal(rfr.initial_level_rank, 4);
    }

    // Verify 30lx fixed to 30 °C
    const wbgtTypo = await executeSql<{ exposure_amount: string; unit_of_measure: string }>(`
      SELECT exposure_amount, unit_of_measure
      FROM exposure_activity_exposures
      WHERE id = 'EXP-JSON-MXBKB31U-1R8-7636';
    `);
    assert.equal(wbgtTypo[0]?.exposure_amount, '30 °C');
    assert.equal(wbgtTypo[0]?.unit_of_measure, '°C');

    // Verify H2SO4 36 ppm rows replaced unit text WITHOUT numeric conversion (./01, ./2 preserved)
    const h2so4Sample = await executeSql<{ exposure_amount: string; oel_limit: string; unit_of_measure: string }>(`
      SELECT exposure_amount, oel_limit, unit_of_measure
      FROM exposure_activity_exposures
      WHERE (catalog_key = 'chem_h2so4' AND oel_limit LIKE '%0.2%')
         OR (catalog_key = 'chem_h2so4' AND oel_limit LIKE '%./2%')
      LIMIT 5;
    `);
    assert.ok(h2so4Sample.length > 0);
    for (const r of h2so4Sample) {
      assert.equal(r.unit_of_measure, 'mg/m³');
      assert.ok(!/ppm/i.test(r.exposure_amount || ''), 'H2SO4 exposure_amount still contains ppm');
      assert.ok(!/ppm/i.test(r.oel_limit || ''), 'H2SO4 oel_limit still contains ppm');
    }

    // Verify NH3 17 mg/m³ & 1187/287 & HCl 95 & ALL 6 H2S 0.1 µg rows were NEVER touched
    const untouchedRows = await executeSql<{ id: string; unit_of_measure: string | null; unit_source: string | null }>(`
      SELECT id, unit_of_measure, unit_source
      FROM exposure_activity_exposures
      WHERE id IN (
        'EXP-JSON-MXBKB2Y7-9L-3940',
        'EXP-PDF-MXB740UE-F-5491',
        'EXP-JSON-MXBKB2XI-2V-7473',
        'EXP-JSON-MXBKB2YX-I6-5662',
        'EXP-JSON-MXBKB2Z0-JQ-3182'
      );
    `);
    assert.equal(untouchedRows.length, 5);
    for (const r of untouchedRows) {
      assert.equal(r.unit_of_measure, null);
      assert.equal(r.unit_source, null);
    }

    // Verify 44 EMF µT -> mT exact division by 1000 & audit_log recording original µT
    const emfUtAudit = await executeSql<{
      entity_id: string;
      before_json: Record<string, unknown>;
      after_json: Record<string, unknown>;
    }>(`
      SELECT entity_id, before_json, after_json
      FROM audit_log
      WHERE batch_id = $1 AND action = 'oel_phase4_group_b_emf_ut_to_mt';
    `, [OEL_PHASE4_BATCH_IDS.group3ExpertUnits]);
    assert.equal(emfUtAudit.length, 44);
    const sample1913 = emfUtAudit.find((a) => a.entity_id === 'EXP-JSON-MXBKB323-1TL-3536');
    assert.ok(sample1913);
    assert.equal(sample1913.before_json.original_unit, 'µT');
    assert.equal(sample1913.before_json.original_numeric_value, 19.13);
    assert.equal(sample1913.after_json.converted_unit, 'mT');
    assert.equal(sample1913.after_json.converted_numeric_value, 0.01913);

    const dbEmfConverted = await executeSql<{ exposure_amount: string; unit_of_measure: string }>(`
      SELECT exposure_amount, unit_of_measure
      FROM exposure_activity_exposures
      WHERE id = 'EXP-JSON-MXBKB323-1TL-3536';
    `);
    assert.equal(dbEmfConverted[0]?.exposure_amount, '0.01913 mT');
    assert.equal(dbEmfConverted[0]?.unit_of_measure, 'mT');

    // Verify suspicious CSV text includes the exact required note
    assert.ok(report.suspiciousReportCsv.includes('نسبت مقدارها به هم الگوی ضریب ثابت دارد: ۴۷٫۵ و ۱۱٫۵'));

    // Verify rollbackOelBatchById restores Group 2b & Group 3 cleanly after fresh apply
    const rb2b = await rollbackOelBatchById(OEL_PHASE4_BATCH_IDS.group2bBenzeneStyreneCategory);
    assert.equal(rb2b.alreadyRolledBack, false);
    assert.equal(rb2b.rolledBackExposureRows, 4);
    assert.equal(rb2b.rolledBackFactorRows, 4);
    assert.equal(rb2b.totalFactorResultsBefore, 6040);
    assert.equal(rb2b.totalFactorResultsAfter, 6040);

    const restoredBenzeneRfrs = await executeSql<{ category: string; factor_key: string; initial_level_rank: number | null }>(`
      SELECT category::text AS category, factor_key, initial_level_rank
      FROM risk_factor_results
      WHERE id IN (5319, 5338);
    `);
    for (const rfr of restoredBenzeneRfrs) {
      assert.equal(rfr.category, 'physical');
      assert.equal(rfr.factor_key, 'physical::custom_بنزن');
      assert.equal(rfr.initial_level_rank, null);
    }

    const rb3 = await rollbackOelBatchById(OEL_PHASE4_BATCH_IDS.group3ExpertUnits);
    assert.equal(rb3.alreadyRolledBack, false);
    assert.equal(rb3.rolledBackExposureRows, g3.modifiedExposureRows);
    const restoredEmf = await executeSql<{ exposure_amount: string; unit_of_measure: string | null; unit_source: string | null }>(`
      SELECT exposure_amount, unit_of_measure, unit_source
      FROM exposure_activity_exposures
      WHERE id = 'EXP-JSON-MXBKB323-1TL-3536';
    `);
    assert.equal(restoredEmf[0]?.exposure_amount, '19/13µt');
    assert.equal(restoredEmf[0]?.unit_of_measure, null);
    assert.equal(restoredEmf[0]?.unit_source, null);
  } finally {
    await closeDbConnections();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
