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
  ASSUMPTION_NOTE,
  DRAFT_NOTE_BASE,
  ED6_29AGENTS_BATCH_ID,
  QUARANTINE_SOURCE_LABEL,
  RISK_PENDING_MEASUREMENT_LABEL,
  SOURCE_REF_ED6,
  VERIFIED_NOTE_BASE,
  applyEd6TwentyNineAgents,
} from '../../scripts/apply-ed6-29agents.ts';
import { rollbackEd6TwentyNineAgents } from '../../scripts/rollback-ed6-29agents.ts';

const PRE_CHANGE_BACKUP = path.join(
  APP_ROOT_DIR,
  'backups/petrohra-backup-20270101-025356.json.gz'
);

describe('ed6-29agents-20270101 multi-limit Ed.6 registration, aliases, queue closure, and rollback', () => {
  let tmpDir = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-ed6-29agents-test-'));
    process.env.PGLITE_DATA_DIR = path.join(tmpDir, 'pg');
    assertIsolatedTestDatabase('آزمون مهاجرت ۲۹ عامل چندحدی ویرایش ششم');
    await initLocalPostgresDatabase();
    await restoreDatabaseFromBackupArchive(PRE_CHANGE_BACKUP);
  });

  after(async () => {
    await closeDbConnections().catch(() => undefined);
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('applies 29 CSV agents, registers Category C aliases, closes 1256 multi_limit rows without altering raw values or ER/HR/R, is idempotent, and rolls back cleanly', async () => {
    // Capture checksum-like snapshots of raw quarantine values & risk scores before apply
    const beforeScores = await executeSql<{
      id: number;
      initial_er: number | null;
      initial_hr: number | null;
      initial_score: string | null;
    }>(`SELECT id, initial_er, initial_hr, initial_score FROM risk_factor_results ORDER BY id ASC LIMIT 200;`);

    const beforeRawQ = await executeSql<{
      id: number;
      value: string | null;
      unit: string | null;
    }>(`SELECT id, value, unit FROM profile_limit_quarantine WHERE issue = 'multi_limit' ORDER BY id ASC;`);

    const report1 = await applyEd6TwentyNineAgents({
      batchId: ED6_29AGENTS_BATCH_ID,
      actor: { roleKey: 'system', username: 'test-ed6-29agents' },
    });

    assert.equal(report1.oelBeforeByStatus.draft, 13);
    assert.equal(report1.oelAfterByStatus.expert_verified, 22);
    assert.equal(report1.oelAfterByStatus.draft, 12);
    assert.equal(report1.multiLimitBeforeByStatus.needs_review, 2046);
    assert.equal(report1.multiLimitAfterByStatus.resolved, 1256);
    assert.equal(report1.multiLimitAfterByStatus.needs_review, 790);
    assert.equal(report1.resolvedByAgent.length, 22);
    assert.equal(report1.openDraftByAgent.length, 7);
    assert.equal(report1.aliasesRegistered.length, 49);
    assert.equal(report1.riskFactorRowsFlagged, 1233);

    // Check special rows in oel_official
    const specialRows = await executeSql<{
      agent_id: string;
      status: string;
      twa_8h_value: string | null;
      stel_value: string | null;
      ceiling_value: string | null;
      ceiling_unit: string | null;
      particulate_fraction: string | null;
      source_ref: string | null;
      source_note: string | null;
    }>(
      `
      SELECT agent_id, status, twa_8h_value, stel_value, ceiling_value, ceiling_unit,
             particulate_fraction, source_ref, source_note
      FROM oel_official
      WHERE agent_id IN ('phys_noise', 'chem_naoh', 'chem_hcl', 'chem_mn', 'chem_fe', 'chem_zn', 'phys_heat', 'chem_dust', 'chem_formaldehyde')
      ORDER BY agent_id;
      `
    );
    const byId = new Map(specialRows.map((r) => [r.agent_id, r]));

    assert.equal(byId.get('phys_noise')?.status, 'expert_verified');
    assert.equal(Number(byId.get('phys_noise')?.twa_8h_value), 85);
    assert.equal(byId.get('phys_noise')?.source_ref, SOURCE_REF_ED6);
    assert.ok(byId.get('phys_noise')?.source_note?.includes(VERIFIED_NOTE_BASE));

    assert.equal(byId.get('chem_naoh')?.twa_8h_value, null);
    assert.equal(Number(byId.get('chem_naoh')?.ceiling_value), 2);
    assert.equal(byId.get('chem_naoh')?.ceiling_unit, 'mg/m3');

    assert.equal(byId.get('chem_hcl')?.twa_8h_value, null);
    assert.equal(Number(byId.get('chem_hcl')?.ceiling_value), 2);
    assert.equal(byId.get('chem_hcl')?.ceiling_unit, 'ppm');

    assert.equal(Number(byId.get('chem_mn')?.twa_8h_value), 0.02);
    assert.equal(Number(byId.get('chem_mn')?.stel_value), 0.1);
    assert.equal(byId.get('chem_mn')?.particulate_fraction, 'respirable');

    assert.ok(byId.get('chem_fe')?.source_note?.includes(ASSUMPTION_NOTE));
    assert.ok(byId.get('chem_zn')?.source_note?.includes(ASSUMPTION_NOTE));

    assert.equal(byId.get('phys_heat')?.status, 'draft');
    assert.ok(byId.get('phys_heat')?.source_note?.includes(DRAFT_NOTE_BASE));
    assert.equal(byId.get('chem_dust')?.status, 'draft');
    assert.ok(byId.get('chem_dust')?.source_note?.includes(DRAFT_NOTE_BASE));

    // Non-CSV rows untouched as draft
    assert.equal(byId.get('chem_formaldehyde')?.status, 'draft');

    // Verify raw quarantine values and ER/HR/R scores were NOT altered
    const afterScores = await executeSql<{
      id: number;
      initial_er: number | null;
      initial_hr: number | null;
      initial_score: string | null;
    }>(`SELECT id, initial_er, initial_hr, initial_score FROM risk_factor_results ORDER BY id ASC LIMIT 200;`);
    assert.deepEqual(afterScores, beforeScores);

    const afterRawQ = await executeSql<{
      id: number;
      value: string | null;
      unit: string | null;
    }>(`SELECT id, value, unit FROM profile_limit_quarantine WHERE issue = 'multi_limit' ORDER BY id ASC;`);
    assert.deepEqual(afterRawQ, beforeRawQ);

    const [labeledCnt] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND review_status = 'resolved' AND source_label = $1;`,
      [QUARANTINE_SOURCE_LABEL]
    );
    assert.equal(labeledCnt.cnt, 1256);

    const [flaggedCnt] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE oel_eval_status = $1;`,
      [RISK_PENDING_MEASUREMENT_LABEL]
    );
    assert.equal(flaggedCnt.cnt, 1233);

    // Idempotency: running a second time creates zero changes
    const report2 = await applyEd6TwentyNineAgents({
      batchId: ED6_29AGENTS_BATCH_ID,
      actor: { roleKey: 'system', username: 'test-ed6-29agents' },
    });
    assert.equal(report2.auditEntriesCreated, 0);
    assert.equal(report2.aliasesRegistered.length, 0);
    assert.equal(report2.riskFactorRowsFlagged, 0);

    // Rollback cleanly reverses every single row
    const rb = await rollbackEd6TwentyNineAgents({
      batchId: ED6_29AGENTS_BATCH_ID,
      actor: { roleKey: 'system', username: 'test-ed6-29agents-rb' },
    });
    assert.equal(rb.oelOfficialRestored, 8);
    assert.equal(rb.oelOfficialDeletedInserted, 21);
    assert.equal(rb.aliasesDeleted, 49);
    assert.equal(rb.quarantineRowsRestored, 2046);
    assert.equal(rb.riskFactorRowsRestored, 1233);

    const [oelAfterRb] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM oel_official WHERE status = 'draft';`
    );
    const [oelTotalRb] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM oel_official;`
    );
    assert.equal(oelTotalRb.cnt, 13);
    assert.equal(oelAfterRb.cnt, 13);

    const [mlOpenRb] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM profile_limit_quarantine WHERE issue = 'multi_limit' AND review_status = 'needs_review' AND source_label IS NULL;`
    );
    assert.equal(mlOpenRb.cnt, 2046);

    const [aliasRb] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM agent_alias;`
    );
    assert.equal(aliasRb.cnt, 0);

    const [rfrRb] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE oel_eval_status IS NOT NULL;`
    );
    assert.equal(rfrRb.cnt, 0);
  });
});
