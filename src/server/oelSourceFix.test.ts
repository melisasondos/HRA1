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
  OEL_SRC_FIX_BATCH_ID,
  SOURCE_NOTE_DEFAULT,
  SOURCE_NOTE_VERIFIED_ENTRIES,
  applyOelSourceFix,
} from '../../scripts/fix-oel-source-notes.ts';
import { rollbackOelSourceFix } from '../../scripts/rollback-oel-source-fix.ts';

describe('oel-src-fix-20261228 source notes, source_status, and rollback', () => {
  let tmpDir = '';

  before(async () => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-oel-src-fix-test-'));
    process.env.PGLITE_DATA_DIR = path.join(tmpDir, 'pg');
    assertIsolatedTestDatabase('آزمون اصلاح منبع oel_official');
    await initLocalPostgresDatabase();
    await seedDatabaseFromCompressedFiles();
  });

  after(async () => {
    await closeDbConnections().catch(() => undefined);
    if (tmpDir && fs.existsSync(tmpDir)) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('updates 13 oel_official and 11 oel_official_ed5 rows without deleting or NULLing values, keeps all 24 draft, and rolls back cleanly', async () => {
    // Capture original snapshot before simulating legacy stale notes
    await executeSql(`
      ALTER TABLE oel_official ADD COLUMN IF NOT EXISTS source_status TEXT;
      ALTER TABLE oel_official_ed5 ADD COLUMN IF NOT EXISTS source_status TEXT;
      ALTER TABLE oel_official_ed5 ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'draft'
        CHECK (status IN ('draft', 'expert_verified', 'rejected'));
      UPDATE oel_official
      SET source_note = 'منبع آزمایشی شناسنامه تأییدنشده',
          notes = 'منبع آزمایشی شناسنامه تأییدنشده',
          source_status = NULL,
          status = 'draft';
      UPDATE oel_official_ed5
      SET source_note = 'یادداشت قدیمی ویرایش ۵',
          source_status = NULL,
          status = 'draft';
    `);

    const beforeO6 = await executeSql<{
      id: number;
      agent_id: string | null;
      cas: string | null;
      mw: string | null;
      skin: boolean;
      notations: string | null;
    }>(`SELECT id, agent_id, cas, mw, skin, notations FROM oel_official ORDER BY id ASC;`);
    const beforeO5 = await executeSql<{ id: number; agent_id: string | null }>(
      `SELECT id, agent_id FROM oel_official_ed5 ORDER BY id ASC;`
    );

    assert.equal(beforeO6.length, 13);
    assert.equal(beforeO5.length, 11);

    const testBatchId = `${OEL_SRC_FIX_BATCH_ID}-test`;
    const report = await applyOelSourceFix({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });

    assert.equal(report.oelOfficialTotal, 13);
    assert.equal(report.oelOfficialUpdated, 13);
    assert.equal(report.oelOfficialPendingExcel, 12);
    assert.equal(report.oelOfficialDraftCount, 13);
    assert.equal(report.oelOfficialEd5Total, 11);
    assert.equal(report.oelOfficialEd5Updated, 11);
    assert.equal(report.oelOfficialEd5DraftCount, 11);
    assert.equal(report.stalePhraseCount, 0);
    assert.equal(report.auditEntriesCreated, 24);

    // Check idempotency
    const second = await applyOelSourceFix({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(second.oelOfficialUpdated, 0);
    assert.equal(second.oelOfficialEd5Updated, 0);
    assert.equal(second.auditEntriesCreated, 0);

    // Verify no CAS/MW/skin/notations nulled out and exact notes written
    const afterO6 = await executeSql<{
      id: number;
      agent_id: string | null;
      cas: string | null;
      mw: string | null;
      skin: boolean;
      notations: string | null;
      source_note: string | null;
      notes: string | null;
      source_status: string | null;
      status: string;
    }>(
      `SELECT id, agent_id, cas, mw, skin, notations, source_note, notes, source_status, status FROM oel_official ORDER BY id ASC;`
    );
    assert.equal(afterO6.length, 13);
    for (let i = 0; i < beforeO6.length; i++) {
      assert.equal(afterO6[i].cas, beforeO6[i].cas);
      assert.equal(afterO6[i].mw, beforeO6[i].mw);
      assert.equal(afterO6[i].skin, beforeO6[i].skin);
      assert.equal(afterO6[i].notations, beforeO6[i].notations);
      assert.equal(afterO6[i].status, 'draft');
      const expectedNote = ['chem_nh3', 'chem_cyclohexylamine', 'chem_morpholine'].includes(
        String(afterO6[i].agent_id)
      )
        ? SOURCE_NOTE_VERIFIED_ENTRIES
        : SOURCE_NOTE_DEFAULT;
      assert.equal(afterO6[i].source_note, expectedNote);
      assert.equal(afterO6[i].notes, expectedNote);
      assert.equal(
        afterO6[i].source_status,
        afterO6[i].agent_id === 'phys_noise' ? null : 'pending_excel_import'
      );
    }

    const afterO5 = await executeSql<{
      id: number;
      agent_id: string | null;
      source_note: string | null;
      status: string;
    }>(`SELECT id, agent_id, source_note, status FROM oel_official_ed5 ORDER BY id ASC;`);
    assert.equal(afterO5.length, 11);
    for (const r of afterO5) {
      assert.equal(r.status, 'draft');
      const expectedNote = ['chem_nh3', 'chem_cyclohexylamine', 'chem_morpholine'].includes(
        String(r.agent_id)
      )
        ? SOURCE_NOTE_VERIFIED_ENTRIES
        : SOURCE_NOTE_DEFAULT;
      assert.equal(r.source_note, expectedNote);
    }

    // Verify rollback restores exact previous source_note, notes, and source_status
    const rb = await rollbackOelSourceFix({
      batchId: testBatchId,
      actor: { roleKey: 'system', username: 'test-runner' },
    });
    assert.equal(rb.oelOfficialRestored, 13);
    assert.equal(rb.oelOfficialEd5Restored, 11);

    const rolledO6 = await executeSql<{ source_note: string | null; source_status: string | null }>(
      `SELECT source_note, source_status FROM oel_official ORDER BY id ASC;`
    );
    assert.ok(rolledO6.every((r) => r.source_note === 'منبع آزمایشی شناسنامه تأییدنشده'));
    assert.ok(rolledO6.every((r) => r.source_status === null));

    const rolledO5 = await executeSql<{ source_note: string | null }>(
      `SELECT source_note FROM oel_official_ed5 ORDER BY id ASC;`
    );
    assert.ok(rolledO5.every((r) => r.source_note === 'یادداشت قدیمی ویرایش ۵'));

    const auditWithActor = await executeSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM audit_log WHERE batch_id = $1 AND actor_username = 'test-runner';`,
      [testBatchId]
    );
    assert.equal(Number(auditWithActor[0]?.cnt || 0), 24);
  });
});
