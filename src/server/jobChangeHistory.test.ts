import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, it, before, after } from 'node:test';

// Isolated temporary PGlite directory so tests NEVER mutate live app DB
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-job-history-test-'));
process.env.PGLITE_DATA_DIR = path.join(tmpRoot, 'pg');
process.env.NODE_ENV = 'test';
delete process.env.PETROHRA_DEV_DEFAULT_ADMIN;

import { POSTGRES_LOCAL_DIR, closeDbConnections, executeSql, withDbTransaction } from '../db/index.ts';
import { initLocalPostgresDatabase } from '../db/postgresLocal.ts';
import {
  deleteExposureJobFromPostgres,
  ensureRelationalCohraSchema,
  syncSingleJobWithActivitiesToPostgres,
} from '../db/relationalCohraSync.ts';
import {
  buildActivitiesAndExposuresDiffEntries,
  buildJobFieldDiffEntries,
  getJobHistorySummaries,
  loadJobFullSnapshotWithRunner,
  queryJobChangeHistory,
  recordJobChange,
  recordJobSnapshotDiff,
  sanitizeJobChangeHistoryRowsForSeed,
} from './jobChangeHistoryService.ts';
import {
  assertRecordInComplexScope,
  bootstrapInitialAdmin,
  createUserAccount,
  ForbiddenScopeError,
  validateAndTouchSession,
  authenticateWithLockout,
} from './authService.ts';
import { ensureUserManagementSchema } from './userSchemaAndMigration.ts';
import {
  SEED_TABLE_ALLOWLIST,
  exportDatabaseToCompressedSeed,
} from '../../scripts/db-export-seed.ts';
import {
  FULL_BACKUP_TABLE_ORDER,
  createDatabaseBackupArchive,
} from '../../scripts/db-backup.ts';
import { restoreDatabaseFromBackupArchive } from '../../scripts/db-restore.ts';

const ROOT_DIR = path.resolve(process.cwd());

describe('Job Change History (Append-Only, ACID, Scoping, Seed Sanitization)', () => {
  before(async () => {
    if (path.resolve(POSTGRES_LOCAL_DIR) === '/tmp/petrohra_postgres_local') {
      throw new Error(
        'SAFETY GUARD: Run jobChangeHistory.test.ts with an isolated PGLITE_DATA_DIR env var!'
      );
    }
    await initLocalPostgresDatabase();
    await ensureRelationalCohraSchema();
    await ensureUserManagementSchema();

    // Seed minimal isolated complexes/units/jobs if empty
    await executeSql(`
      INSERT INTO exposure_complexes (id, name, theme_color)
      VALUES ('CPLX-A', 'مجتمع الف', 'teal'), ('CPLX-B', 'مجتمع ب', 'amber')
      ON CONFLICT (id) DO NOTHING;

      INSERT INTO exposure_units (id, complex_id, name)
      VALUES ('UNIT-A1', 'CPLX-A', 'واحد الف-۱'), ('UNIT-B1', 'CPLX-B', 'واحد ب-۱')
      ON CONFLICT (id) DO NOTHING;
    `);
  });

  after(async () => {
    await closeDbConnections();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('1. Backup & seed allowlist include job_change_history and sanitize usernames', async () => {
    assert.ok(
      FULL_BACKUP_TABLE_ORDER.includes('job_change_history'),
      'FULL_BACKUP_TABLE_ORDER must include job_change_history'
    );
    assert.ok(
      SEED_TABLE_ALLOWLIST.includes('job_change_history'),
      'SEED_TABLE_ALLOWLIST must include job_change_history'
    );

    const sanitized = sanitizeJobChangeHistoryRowsForSeed([
      {
        id: 1,
        job_id: 'JOB-1',
        entity_type: 'job',
        actor_user_id: 42,
        actor_username: 'secret_user_123',
        actor_role: 'hse_expert',
        summary_fa: 'ویرایش تست',
      },
      {
        id: 2,
        job_id: 'JOB-1',
        entity_type: 'users',
        actor_user_id: 1,
        actor_username: 'should_drop',
        actor_role: 'admin',
        summary_fa: 'نامعتبر',
      },
    ]);

    assert.equal(sanitized.length, 1);
    assert.equal(sanitized[0].actor_user_id, null);
    assert.equal(sanitized[0].actor_username, null);
    assert.equal(sanitized[0].actor_role, 'hse_expert');
  });

  it('2. Append-only trigger rejects both UPDATE and DELETE on job_change_history', async () => {
    await withDbTransaction(async (run) => {
      await recordJobChange(run, {
        jobId: 'JOB-IMMUTABLE-1',
        actorUserId: 7,
        actorUsername: 'hist_tester',
        actorRole: 'hse_expert',
        source: 'manual',
        reason: 'آزمون تغییرناپذیری',
        entries: [
          {
            eventType: 'job_created',
            entityType: 'job',
            entityId: 'JOB-IMMUTABLE-1',
            oldValue: null,
            newValue: 'عنوان تست',
            summaryFa: 'ایجاد شغل تست تغییرناپذیری',
            requireDiff: false,
          },
        ],
      });
    });

    const [row] = await executeSql<{ id: number }>(
      `SELECT id FROM job_change_history WHERE job_id = 'JOB-IMMUTABLE-1' LIMIT 1;`
    );
    assert.ok(row?.id);

    await assert.rejects(
      async () => {
        await executeSql(
          `UPDATE job_change_history SET summary_fa = 'دستکاری‌شده' WHERE id = $1;`,
          [row.id]
        );
      },
      /append-only|غیرقابل/i
    );

    await assert.rejects(
      async () => {
        await executeSql(`DELETE FROM job_change_history WHERE id = $1;`, [row.id]);
      },
      /append-only|غیرقابل/i
    );
  });

  it('3. Tracks create, title/headcount edit, activity/exposure add/edit/delete, and skips no-op saves', async () => {
    const jobV1 = {
      id: 'JOB-HIST-CRUD-1',
      complexId: 'CPLX-A',
      unitId: 'UNIT-A1',
      title: 'اپراتور تست اولیه',
      roleType: 'عملیاتی',
      workType: 'شیفتی',
      workerCount: 5,
      exposureAgents: ['صدا'],
      createdAt: new Date().toISOString(),
      activities: [
        {
          id: 'ACT-1',
          title: 'بازرسی پمپ',
          taskType: 'روتین' as const,
          frequency: 'روزانه' as const,
          durationMinutes: 60,
          description: 'بازرسی اولیه',
          createdAt: new Date().toISOString(),
          exposures: [
            {
              id: 'EXP-1',
              category: 'physical' as const,
              agentName: 'صدا',
              exposureAmount: '82 dB',
              oelLimit: '85 dB',
              unit: 'dB',
            },
          ],
        },
      ],
    };

    // Create
    await syncSingleJobWithActivitiesToPostgres(jobV1, {
      complexName: 'مجتمع الف',
      unitName: 'واحد الف-۱',
      historyContext: {
        actorUserId: 10,
        actorUsername: 'editor_a',
        actorRole: 'hse_expert',
        source: 'manual',
        reason: 'ثبت اولیه',
      },
    });

    const histAfterCreate = await queryJobChangeHistory(jobV1.id);
    assert.equal(histAfterCreate.job.currentVersion, 1);
    assert.ok(histAfterCreate.items.some((i) => i.eventType === 'job_created'));

    // No-op save -> must create 0 new rows and keep version = 1
    await syncSingleJobWithActivitiesToPostgres(jobV1, {
      complexName: 'مجتمع الف',
      unitName: 'واحد الف-۱',
      historyContext: {
        actorUserId: 10,
        actorUsername: 'editor_a',
        actorRole: 'hse_expert',
        source: 'manual',
        reason: 'ذخیره بدون تغییر',
      },
    });
    const histAfterNoop = await queryJobChangeHistory(jobV1.id);
    assert.equal(histAfterNoop.job.currentVersion, 1);
    assert.equal(histAfterNoop.totalCount, histAfterCreate.totalCount);

    // Edit title, headcount, exposure amount + add new activity & exposure
    const jobV2 = {
      ...jobV1,
      title: 'اپراتور تست ویرایش‌شده',
      workerCount: 8,
      activities: [
        {
          ...jobV1.activities[0],
          exposures: [
            {
              ...jobV1.activities[0].exposures[0],
              exposureAmount: '89 dB',
            },
          ],
        },
        {
          id: 'ACT-2',
          title: 'نمونه‌برداری شیمیایی',
          taskType: 'غیرروتین' as const,
          frequency: 'هفتگی' as const,
          durationMinutes: 45,
          description: 'نمونه‌برداری',
          createdAt: new Date().toISOString(),
          exposures: [
            {
              id: 'EXP-2',
              category: 'chemical' as const,
              agentName: 'بنزن',
              exposureAmount: '0.4 ppm',
              oelLimit: '0.5 ppm',
              unit: 'ppm',
            },
          ],
        },
      ],
    };

    await syncSingleJobWithActivitiesToPostgres(jobV2, {
      complexName: 'مجتمع الف',
      unitName: 'واحد الف-۱',
      historyContext: {
        actorUserId: 10,
        actorUsername: 'editor_a',
        actorRole: 'hse_expert',
        source: 'manual',
        reason: 'ویرایش شناسنامه و مواجهه‌ها',
      },
    });

    const histAfterEdit = await queryJobChangeHistory(jobV1.id);
    assert.equal(histAfterEdit.job.currentVersion, 2);
    assert.ok(histAfterEdit.items.some((i) => i.eventType === 'job_title_changed'));
    assert.ok(histAfterEdit.items.some((i) => i.eventType === 'job_headcount_changed'));
    assert.ok(histAfterEdit.items.some((i) => i.eventType === 'activity_added'));
    assert.ok(histAfterEdit.items.some((i) => i.eventType === 'exposure_added'));
    assert.ok(histAfterEdit.items.some((i) => i.eventType === 'exposure_updated'));

    // Summary check
    const summaries = await getJobHistorySummaries(['CPLX-A']);
    assert.equal(summaries[jobV1.id]?.currentVersion, 2);
    assert.equal(summaries[jobV1.id]?.hasRealChanges, true);

    // Delete activity & exposure
    const jobV3 = {
      ...jobV2,
      activities: [jobV2.activities[0]],
    };
    await syncSingleJobWithActivitiesToPostgres(jobV3, {
      complexName: 'مجتمع الف',
      unitName: 'واحد الف-۱',
      historyContext: {
        actorUserId: 10,
        actorUsername: 'editor_a',
        actorRole: 'hse_expert',
        source: 'manual',
        reason: 'حذف فعالیت اضافی',
      },
    });
    const histAfterActDel = await queryJobChangeHistory(jobV1.id);
    assert.equal(histAfterActDel.job.currentVersion, 3);
    assert.ok(histAfterActDel.items.some((i) => i.eventType === 'activity_deleted'));
    assert.ok(histAfterActDel.items.some((i) => i.eventType === 'exposure_deleted'));

    // Verify diff helpers directly
    const emptyFieldDiffs = buildJobFieldDiffEntries(
      {
        id: 'J', complex_id: 'C', unit_id: 'U', title: 'T', role_type: null, work_type: null,
        worker_count: 5, official_workers: null, contractor_workers: null, subcontractor_workers: null,
        profile_headcount: null, headcount_source: null, daily_work_hours: null, seg_group: null,
        exposure_duration_hours: null, existing_controls: null, exposure_notes: null,
        is_active: true, is_official: true, merged_into_job_id: null, source: null,
      },
      {
        id: 'J', complex_id: 'C', unit_id: 'U', title: 'T', role_type: null, work_type: null,
        worker_count: 5, official_workers: null, contractor_workers: null, subcontractor_workers: null,
        profile_headcount: null, headcount_source: null, daily_work_hours: null, seg_group: null,
        exposure_duration_hours: null, existing_controls: null, exposure_notes: null,
        is_active: true, is_official: true, merged_into_job_id: null, source: null,
      }
    );
    assert.equal(emptyFieldDiffs.length, 0);
    assert.equal(
      buildActivitiesAndExposuresDiffEntries([], [], [], []).length,
      0
    );
  });

  it('4. ACID rollback: if history write fails, main exposure_jobs mutation rolls back', async () => {
    await executeSql(
      `
      INSERT INTO exposure_jobs (id, complex_id, unit_id, title, worker_count, is_active, is_official)
      VALUES ('JOB-ACID-1', 'CPLX-A', 'UNIT-A1', 'عنوان اصلی قبل از خطا', 3, TRUE, TRUE)
      ON CONFLICT (id) DO NOTHING;
      `
    );

    await assert.rejects(async () => {
      await withDbTransaction(async (run) => {
        await run(
          `UPDATE exposure_jobs SET title = 'عنوان خراب نباید بماند' WHERE id = 'JOB-ACID-1';`
        );
        // Violates CHECK (entity_type IN ('job','activity','exposure','risk_result'))
        await recordJobChange(run, {
          jobId: 'JOB-ACID-1',
          source: 'manual',
          actorRole: 'hse_expert',
          entries: [
            {
              eventType: 'job_title_changed',
              entityType: 'INVALID_ENTITY_TYPE' as 'job',
              oldValue: 'a',
              newValue: 'b',
              summaryFa: 'خطای عمدی برای تست rollback',
            },
          ],
        });
      });
    });

    const [after] = await executeSql<{ title: string }>(
      `SELECT title FROM exposure_jobs WHERE id = 'JOB-ACID-1';`
    );
    assert.equal(after.title, 'عنوان اصلی قبل از خطا');
  });

  it('5. Job deletion preserves history rows (no ON DELETE CASCADE)', async () => {
    await executeSql(
      `
      INSERT INTO exposure_jobs (id, complex_id, unit_id, title, worker_count, is_active, is_official)
      VALUES ('JOB-DEL-1', 'CPLX-A', 'UNIT-A1', 'شغل قابل حذف', 2, TRUE, TRUE);
      `
    );
    await deleteExposureJobFromPostgres('JOB-DEL-1', {
      actorUserId: 1,
      actorUsername: 'deleter',
      actorRole: 'admin',
      source: 'manual',
      reason: 'تست نگهداری تاریخچه پس از حذف',
    });

    const [exists] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM exposure_jobs WHERE id = 'JOB-DEL-1';`
    );
    assert.equal(Number(exists?.cnt ?? 0), 0);

    const [histCnt] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM job_change_history WHERE job_id = 'JOB-DEL-1' AND event_type = 'job_deleted';`
    );
    assert.equal(Number(histCnt?.cnt ?? 0), 1);
  });

  it('6. Merged source job history is included in target job history labeled with origin job title', async () => {
    await executeSql(`
      INSERT INTO exposure_jobs (id, complex_id, unit_id, title, worker_count, is_active, is_official, merged_into_job_id)
      VALUES
        ('JOB-TGT-1', 'CPLX-A', 'UNIT-A1', 'شغل رسمی مقصد', 10, TRUE, TRUE, NULL),
        ('JOB-SRC-1', 'CPLX-A', 'UNIT-A1', 'شغل شناسنامه مبدأ', 4, FALSE, FALSE, 'JOB-TGT-1');
    `);

    await withDbTransaction(async (run) => {
      await recordJobChange(run, {
        jobId: 'JOB-SRC-1',
        source: 'manual',
        actorRole: 'hse_expert',
        entries: [
          {
            eventType: 'job_headcount_changed',
            entityType: 'job',
            entityId: 'JOB-SRC-1',
            fieldName: 'worker_count',
            oldValue: 2,
            newValue: 4,
            summaryFa: 'تغییر نفرات در شغل مبدأ پیش از ادغام',
          },
        ],
      });
      await recordJobChange(run, {
        jobId: 'JOB-TGT-1',
        source: 'review_queue',
        actorRole: 'hse_expert',
        entries: [
          {
            eventType: 'job_merged',
            entityType: 'job',
            entityId: 'JOB-TGT-1',
            oldValue: null,
            newValue: 'شغل شناسنامه مبدأ',
            originJobId: 'JOB-SRC-1',
            originJobTitle: 'شغل شناسنامه مبدأ',
            summaryFa: 'ادغام شغل مبدأ در شغل رسمی مقصد',
            requireDiff: false,
          },
        ],
      });
    });

    const targetHist = await queryJobChangeHistory('JOB-TGT-1');
    assert.equal(targetHist.mergedSourceJobs.length, 1);
    assert.equal(targetHist.mergedSourceJobs[0].title, 'شغل شناسنامه مبدأ');
    const inherited = targetHist.items.find(
      (i) => i.jobId === 'JOB-SRC-1' && i.eventType === 'job_headcount_changed'
    );
    assert.ok(inherited, 'Merged source history item must appear in target history');
    assert.equal(inherited.isFromMergedSourceJob, true);
    assert.equal(inherited.originJobTitle, 'شغل شناسنامه مبدأ');
  });

  it('7. Complex scope check blocks foreign complex history access with ForbiddenScopeError (403)', async () => {
    const adminPass = `Adm#${Date.now()}!Qx9`;
    await bootstrapInitialAdmin({
      username: 'adm_hist',
      fullName: 'مدیر تست تاریخچه',
      password: adminPass,
    });
    const adminAuth = await authenticateWithLockout({
      username: 'adm_hist',
      password: adminPass,
      clientKey: 'test-adm-hist',
    });
    const scopedPass = `Scp#${Date.now()}!Qz8`;
    await createUserAccount(
      {
        username: 'scoped_a',
        fullName: 'کاربر محدود مجتمع الف',
        password: scopedPass,
        roleKey: 'hse_manager',
        allComplexes: false,
        complexIds: ['CPLX-A'],
      },
      {
        userId: adminAuth.user.id,
        username: adminAuth.user.username,
        roleKey: 'admin',
      }
    );
    const scopedAuth = await authenticateWithLockout({
      username: 'scoped_a',
      password: scopedPass,
      clientKey: 'test-scoped-a',
    });
    const ctx = await validateAndTouchSession(scopedAuth.token);
    assert.ok(ctx);

    assert.doesNotThrow(() => assertRecordInComplexScope(ctx, 'CPLX-A'));
    assert.throws(() => assertRecordInComplexScope(ctx, 'CPLX-B'), ForbiddenScopeError);

    // Ensure foreign job summary is excluded
    const summariesA = await getJobHistorySummaries(['CPLX-A']);
    assert.ok(summariesA['JOB-TGT-1']);
    await executeSql(`
      INSERT INTO exposure_jobs (id, complex_id, unit_id, title, worker_count, is_active, is_official)
      VALUES ('JOB-B-1', 'CPLX-B', 'UNIT-B1', 'شغل مجتمع ب', 1, TRUE, TRUE);
    `);
    await withDbTransaction(async (run) => {
      await recordJobChange(run, {
        jobId: 'JOB-B-1',
        source: 'manual',
        actorRole: 'hse_expert',
        entries: [
          {
            eventType: 'job_created',
            entityType: 'job',
            entityId: 'JOB-B-1',
            oldValue: null,
            newValue: 'شغل مجتمع ب',
            summaryFa: 'ایجاد شغل ب',
            requireDiff: false,
          },
        ],
      });
    });
    const summariesAAfter = await getJobHistorySummaries(['CPLX-A']);
    assert.equal(summariesAAfter['JOB-B-1'], undefined);
  });

  it('8. recordJobSnapshotDiff + loadJobFullSnapshotWithRunner work inside caller transaction', async () => {
    await executeSql(`
      INSERT INTO exposure_jobs (id, complex_id, unit_id, title, worker_count, is_active, is_official)
      VALUES ('JOB-SNAP-1', 'CPLX-A', 'UNIT-A1', 'اسنپ‌شات تست', 4, TRUE, TRUE);
    `);

    await withDbTransaction(async (run) => {
      const before = await loadJobFullSnapshotWithRunner(run, 'JOB-SNAP-1');
      await run(`UPDATE exposure_jobs SET worker_count = 9 WHERE id = 'JOB-SNAP-1';`);
      const after = await loadJobFullSnapshotWithRunner(run, 'JOB-SNAP-1');
      const res = await recordJobSnapshotDiff(run, 'JOB-SNAP-1', before, after, {
        actorUserId: 99,
        actorUsername: 'snap_user',
        actorRole: 'hse_manager',
        source: 'excel_import',
        reason: 'به‌روزرسانی تست اسنپ‌شات',
      });
      assert.equal(res.insertedCount, 1);
      assert.equal(res.versionNo, 1);
    });
  });

  it('9. Exported compressed seed contains job_change_history.json.gz with ZERO actor usernames/user_ids', async () => {
    const outSeedDir = path.join(tmpRoot, 'seed-out');
    const manifest = await exportDatabaseToCompressedSeed(outSeedDir, POSTGRES_LOCAL_DIR);
    const entry = manifest.tables.find((t) => t.table === 'job_change_history');
    assert.ok(entry, 'manifest must include job_change_history');
    const gzPath = path.join(outSeedDir, entry.file);
    assert.ok(fs.existsSync(gzPath), 'job_change_history.json.gz must exist');
    const rows = JSON.parse(zlib.gunzipSync(fs.readFileSync(gzPath)).toString('utf8')) as Array<
      Record<string, unknown>
    >;
    assert.ok(rows.length > 0, 'Exported job_change_history must contain rows');
    for (const r of rows) {
      assert.equal(r.actor_user_id, null, 'actor_user_id must be null in seed export');
      assert.equal(r.actor_username, null, 'actor_username must be null in seed export');
      assert.ok(r.actor_role, 'actor_role must remain populated');
    }
    void ROOT_DIR;
  });

  it('10. Full backup & restore handles risk_factor_results.superseded_by forward self-FK and preserves job_change_history + append-only trigger', async () => {
    // Seed an assessment with two risk_factor_results where row id=1 points forward to row id=2 via superseded_by
    const [asmt] = await executeSql<{ id: number }>(`
      INSERT INTO risk_assessments (job_id, version)
      VALUES ('JOB-SNAP-1', 1)
      RETURNING id;
    `);
    const [rfr1] = await executeSql<{ id: number }>(
      `INSERT INTO risk_factor_results (assessment_id, category, factor_key, factor_name, is_superseded)
       VALUES ($1, 'physical', 'physical::phy_noise_old', 'صدا', TRUE) RETURNING id;`,
      [asmt.id]
    );
    const [rfr2] = await executeSql<{ id: number }>(
      `INSERT INTO risk_factor_results (assessment_id, category, factor_key, factor_name, is_superseded)
       VALUES ($1, 'physical', 'physical::phy_noise_new', 'صدا', FALSE) RETURNING id;`,
      [asmt.id]
    );
    await executeSql(
      `UPDATE risk_factor_results SET superseded_by = $1 WHERE id = $2;`,
      [rfr2.id, rfr1.id]
    );

    const [before] = await executeSql<{ jch: number; rfr: number }>(`
      SELECT
        (SELECT COUNT(*)::int FROM job_change_history) AS jch,
        (SELECT COUNT(*)::int FROM risk_factor_results) AS rfr;
    `);
    assert.ok(before.jch > 0);

    const backupFile = path.join(tmpRoot, 'full-backup-test.json.gz');
    const created = await createDatabaseBackupArchive(backupFile);
    assert.ok(created.totalRows > 0);

    const restored = await restoreDatabaseFromBackupArchive(backupFile);
    assert.equal(restored.totalTables, created.totalTables);
    assert.equal(restored.totalRowsRestored, created.totalRows);

    const [after] = await executeSql<{ jch: number; rfr: number; linked: number }>(`
      SELECT
        (SELECT COUNT(*)::int FROM job_change_history) AS jch,
        (SELECT COUNT(*)::int FROM risk_factor_results) AS rfr,
        (SELECT COUNT(*)::int FROM risk_factor_results WHERE id = ${rfr1.id} AND superseded_by = ${rfr2.id}) AS linked;
    `);
    assert.equal(after.jch, before.jch);
    assert.equal(after.rfr, before.rfr);
    assert.equal(after.linked, 1);

    // Append-only trigger must remain active after restore
    await assert.rejects(
      () => executeSql(`DELETE FROM job_change_history WHERE id = (SELECT id FROM job_change_history LIMIT 1);`),
      /append-only|غیرقابل/i
    );
  });
});
