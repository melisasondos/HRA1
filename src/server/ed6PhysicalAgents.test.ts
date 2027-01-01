import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import {
  APP_ROOT_DIR,
  assertIsolatedTestDatabase,
  closeDbConnections,
  executeSql,
} from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import { restoreDatabaseFromBackupArchive } from '../../scripts/db-restore.ts';
import {
  ED6_PHYSICAL_BATCH_ID,
  HAV_SOURCE_REF,
  HEAT_NOTATIONS,
  HEAT_QUARANTINE_NOTE,
  HEAT_RISK_PENDING_LABEL,
  HEAT_SOURCE_REF,
  applyEd6Physical,
} from '../../scripts/apply-ed6-physical.ts';
import { QUARANTINE_SOURCE_LABEL, RISK_PENDING_MEASUREMENT_LABEL } from '../../scripts/apply-ed6-29agents.ts';
import { rollbackEd6Physical } from '../../scripts/rollback-ed6-physical.ts';

const PRE_STAGE3_BACKUP = path.join(
  APP_ROOT_DIR,
  'backups/petrohra-backup-20270101-032019.json.gz'
);

describe('ed6-physical-20270101 physical agents (phys_hav & phys_heat Table 5), aliases, queue closure, and rollback', () => {
  let tmpDir = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-ed6-physical-test-'));
    process.env.PGLITE_DATA_DIR = path.join(tmpDir, 'pg');
    assertIsolatedTestDatabase('آزمون مرحله ۳ عوامل فیزیکی ویرایش ششم');
    await initLocalPostgresDatabase();
    await restoreDatabaseFromBackupArchive(PRE_STAGE3_BACKUP);
  });

  after(async () => {
    await closeDbConnections().catch(() => undefined);
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('registers phys_hav and conditional phys_heat limits, loads 14 Table 5 rows, closes 352 queue rows without altering raw values or ER/HR/R, keeps 5 agents draft, is idempotent, and rolls back cleanly', async () => {
    const beforeScores = await executeSql<{
      id: number;
      initial_er: number | null;
      initial_hr: number | null;
      initial_score: string | null;
    }>(
      `SELECT id, initial_er, initial_hr, initial_score FROM risk_factor_results WHERE agent_id IN ('phys_hav', 'phys_heat') ORDER BY id ASC;`
    );

    const beforeRawQ = await executeSql<{
      id: number;
      value: string | null;
      unit: string | null;
    }>(
      `SELECT id, value, unit FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND agent_id IN ('phys_hav', 'phys_heat') ORDER BY id ASC;`
    );

    const r1 = await applyEd6Physical({
      batchId: ED6_PHYSICAL_BATCH_ID,
      actor: { roleKey: 'system', username: 'test-ed6-physical' },
    });

    assert.equal(r1.oelBeforeByStatus.expert_verified, 22);
    assert.equal(r1.oelBeforeByStatus.draft, 12);
    assert.equal(r1.oelAfterByStatus.expert_verified, 24);
    assert.equal(r1.oelAfterByStatus.draft, 10);
    assert.equal(r1.multiLimitBeforeByStatus.needs_review, 790);
    assert.equal(r1.multiLimitAfterByStatus.resolved, 1608);
    assert.equal(r1.multiLimitAfterByStatus.needs_review, 438);
    assert.equal(r1.heatStressLimitInserted, 14);
    assert.equal(r1.heatStressLimitTotal, 14);
    assert.equal(r1.aliasesRegistered.length, 2);

    // Check phys_hav & phys_heat rows in oel_official
    const oelRows = await executeSql<{
      agent_id: string;
      name_fa: string;
      status: string;
      twa_8h_value: string | null;
      twa_8h_unit: string | null;
      action_limit_value: string | null;
      action_limit_unit: string | null;
      notations: string | null;
      source_ref: string | null;
    }>(
      `
      SELECT agent_id, name_fa, status, twa_8h_value, twa_8h_unit,
             action_limit_value, action_limit_unit, notations, source_ref
      FROM oel_official
      WHERE agent_id IN ('phys_hav', 'phys_heat', 'phys_light', 'phys_magnetic', 'phys_uv', 'phys_ir', 'chem_dust')
      ORDER BY agent_id;
      `
    );
    const byId = new Map(oelRows.map((r) => [r.agent_id, r]));

    assert.equal(byId.get('phys_hav')?.status, 'expert_verified');
    assert.equal(Number(byId.get('phys_hav')?.twa_8h_value), 3);
    assert.equal(byId.get('phys_hav')?.twa_8h_unit, 'm/s²');
    assert.equal(Number(byId.get('phys_hav')?.action_limit_value), 1.5);
    assert.equal(byId.get('phys_hav')?.action_limit_unit, 'm/s²');
    assert.equal(byId.get('phys_hav')?.source_ref, HAV_SOURCE_REF);

    assert.equal(byId.get('phys_heat')?.status, 'expert_verified');
    assert.equal(byId.get('phys_heat')?.name_fa, 'استرس حرارتی'); // display name unchanged
    assert.equal(byId.get('phys_heat')?.twa_8h_value, null); // NOT a fixed number
    assert.equal(byId.get('phys_heat')?.notations, HEAT_NOTATIONS);
    assert.equal(byId.get('phys_heat')?.source_ref, HEAT_SOURCE_REF);

    for (const untouched of ['phys_light', 'phys_magnetic', 'phys_uv', 'phys_ir', 'chem_dust']) {
      assert.equal(byId.get(untouched)?.status, 'draft');
    }

    // Raw values and ER/HR/R untouched
    const afterScores = await executeSql<{
      id: number;
      initial_er: number | null;
      initial_hr: number | null;
      initial_score: string | null;
    }>(
      `SELECT id, initial_er, initial_hr, initial_score FROM risk_factor_results WHERE agent_id IN ('phys_hav', 'phys_heat') ORDER BY id ASC;`
    );
    assert.deepEqual(afterScores, beforeScores);

    const afterRawQ = await executeSql<{
      id: number;
      value: string | null;
      unit: string | null;
    }>(
      `SELECT id, value, unit FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND agent_id IN ('phys_hav', 'phys_heat') ORDER BY id ASC;`
    );
    assert.deepEqual(afterRawQ, beforeRawQ);

    const [heatResolved] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND agent_id = 'phys_heat' AND review_status = 'resolved' AND source_label = $1 AND reviewer_note = $2;`,
      [QUARANTINE_SOURCE_LABEL, HEAT_QUARANTINE_NOTE]
    );
    assert.equal(heatResolved.cnt, 350);

    const [heatFlag] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE agent_id = 'phys_heat' AND oel_eval_status = $1;`,
      [HEAT_RISK_PENDING_LABEL]
    );
    assert.equal(heatFlag.cnt, 307);

    const [havFlag] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE agent_id = 'phys_hav' AND oel_eval_status = $1;`,
      [RISK_PENDING_MEASUREMENT_LABEL]
    );
    assert.equal(havFlag.cnt, 1);

    // Check formula row in heat_stress_limit
    const [formulaRow] = await executeSql<{ work_rest_pattern: string; action_limit_c: string | null; oel_c: string | null }>(
      `SELECT work_rest_pattern, action_limit_c, oel_c FROM heat_stress_limit WHERE workload_class = 'فرمول' LIMIT 1;`
    );
    assert.ok(formulaRow?.work_rest_pattern.includes('OEL=56.7-11.5*log10(M[W])'));
    assert.equal(formulaRow?.action_limit_c, null);
    assert.equal(formulaRow?.oel_c, null);

    // Check aliases
    const aliasRows = await executeSql<{ raw_name: string }>(
      `SELECT raw_name FROM agent_alias WHERE agent_id = 'phys_heat' AND batch_id = $1 ORDER BY raw_name ASC;`,
      [ED6_PHYSICAL_BATCH_ID]
    );
    assert.deepEqual(
      aliasRows.map((a) => a.raw_name),
      ['WBGT', 'تنش گرمایی']
    );

    // Idempotency
    const r2 = await applyEd6Physical({
      batchId: ED6_PHYSICAL_BATCH_ID,
      actor: { roleKey: 'system', username: 'test-ed6-physical' },
    });
    assert.equal(r2.auditEntriesCreated, 0);
    assert.equal(r2.heatStressLimitInserted, 0);
    assert.equal(r2.aliasesRegistered.length, 0);
    assert.equal(r2.riskFactorRowsFlagged.length, 0);

    // Rollback
    const rb = await rollbackEd6Physical({
      batchId: ED6_PHYSICAL_BATCH_ID,
      actor: { roleKey: 'system', username: 'test-ed6-physical-rb' },
    });
    assert.equal(rb.oelOfficialRestored, 2);
    assert.equal(rb.heatStressLimitDeleted, 14);
    assert.equal(rb.aliasesDeleted, 2);
    assert.equal(rb.quarantineRowsRestored, 352);
    assert.equal(rb.riskFactorRowsRestored, 308);

    const [mlOpenRb] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND review_status = 'needs_review';`
    );
    assert.equal(mlOpenRb.cnt, 790);

    const [hslRb] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM heat_stress_limit;`
    );
    assert.equal(hslRb.cnt, 0);
  });
});
