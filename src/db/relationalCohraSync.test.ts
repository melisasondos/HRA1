import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ExposureComplexItem, ExposureJobItem, ExposureUnitItem } from '../types.ts';

test('upsertExposureHierarchyToPostgres relocates activities across jobs without PK errors and preserves OEL Phase 4 curated exposure fields', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-sync-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg');
  const prevPgliteDir = process.env.PGLITE_DATA_DIR;
  const prevDatabaseUrl = process.env.DATABASE_URL;
  process.env.PGLITE_DATA_DIR = targetPgliteDir;
  process.env.DATABASE_URL = '';

  const { closeDbConnections, executeSql } = await import('./index.ts');
  const {
    ensureRelationalCohraSchema,
    resetRelationalSchemaReadyForTest,
    syncJobActivitiesWithRunner,
    upsertExposureHierarchyToPostgres,
  } = await import('./relationalCohraSync.ts');

  try {
    resetRelationalSchemaReadyForTest();
    await ensureRelationalCohraSchema();

    const complexes: ExposureComplexItem[] = [
      { id: 'CMP-1', name: 'مجتمع تست', themeColor: 'blue', createdAt: '2026-01-01T00:00:00.000Z' },
    ];
    const units: ExposureUnitItem[] = [
      { id: 'UNT-1', complexId: 'CMP-1', name: 'واحد تست', createdAt: '2026-01-01T00:00:00.000Z' },
    ];

    const sharedActivity = {
      id: 'ACT-MOVE-1',
      title: 'بازرسی سایت',
      taskType: 'روتین' as const,
      frequency: 'روزانه' as const,
      durationMinutes: 60,
      description: '',
      sourceTag: 'test',
      importFlags: [],
      metadata: {},
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      exposures: [
        {
          id: 'EXP-BENZENE',
          category: 'physical' as const,
          agentName: 'بنزن',
          unit: undefined,
          exposureAmount: '0.4',
          oelLimit: '0.5',
          needsReview: false,
          isCustomAgent: false,
          metadata: {},
        },
        {
          id: 'EXP-EMF',
          category: 'physical' as const,
          agentName: 'میدانهای الکتریکی',
          unit: undefined,
          exposureAmount: '34c',
          oelLimit: '29c',
          needsReview: false,
          isCustomAgent: false,
          metadata: {},
        },
      ],
    };

    const jobAInitial: ExposureJobItem = {
      id: 'JOB-A',
      complexId: 'CMP-1',
      unitId: 'UNT-1',
      title: 'شغل مبدا',
      roleType: 'سایر',
      workType: '',
      workerCount: 2,
      segGroup: '',
      exposureDurationHours: '',
      existingControls: '',
      exposureNotes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      activities: [sharedActivity],
    };

    const jobBInitial: ExposureJobItem = {
      id: 'JOB-B',
      complexId: 'CMP-1',
      unitId: 'UNT-1',
      title: 'شغل مقصد',
      roleType: 'سایر',
      workType: '',
      workerCount: 2,
      segGroup: '',
      exposureDurationHours: '',
      existingControls: '',
      exposureNotes: '',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      activities: [
        {
          id: 'ACT-KEEP-B',
          title: 'فعالیت مقصد',
          taskType: 'روتین',
          frequency: 'روزانه',
          durationMinutes: 30,
          description: '',
          sourceTag: 'test',
          importFlags: [],
          metadata: {},
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          exposures: [],
        },
      ],
    };

    await upsertExposureHierarchyToPostgres({
      complexes,
      units,
      jobs: [jobAInitial, jobBInitial],
      pruneMissing: true,
    });

    // Simulate OEL Phase 4 curated changes in Postgres
    await executeSql(
      `
      UPDATE exposure_activity_exposures
      SET category = 'chemical'::hazard_category,
          unit_of_measure = 'ppm',
          unit_source = 'expert'
      WHERE id = 'EXP-BENZENE';
      `
    );
    await executeSql(
      `
      UPDATE exposure_activity_exposures
      SET agent_name = 'استرس حرارتی (WBGT)',
          normalized_agent_name = 'استرس حرارتی (wbgt)',
          unit_of_measure = '°C',
          unit_source = 'expert',
          exposure_amount = '34 °C',
          oel_limit = '29 °C'
      WHERE id = 'EXP-EMF';
      `
    );

    // Now move ACT-MOVE-1 from JOB-A (placed FIRST) to JOB-B (placed SECOND)
    const jobAMoved: ExposureJobItem = {
      ...jobAInitial,
      activities: [
        {
          id: 'ACT-KEEP-A',
          title: 'فعالیت باقیمانده',
          taskType: 'روتین',
          frequency: 'روزانه',
          durationMinutes: 20,
          description: '',
          sourceTag: 'test',
          importFlags: [],
          metadata: {},
          createdAt: '2026-01-01T00:00:00.000Z',
          updatedAt: '2026-01-01T00:00:00.000Z',
          exposures: [],
        },
      ],
    };
    const jobBMoved: ExposureJobItem = {
      ...jobBInitial,
      activities: [...jobBInitial.activities!, sharedActivity],
    };

    await upsertExposureHierarchyToPostgres({
      complexes,
      units,
      jobs: [jobAMoved, jobBMoved],
      pruneMissing: true,
    });

    const movedAct = await executeSql<{ id: string; job_id: string }>(
      `SELECT id, job_id FROM exposure_job_activities WHERE id = 'ACT-MOVE-1';`
    );
    assert.equal(movedAct.length, 1);
    assert.equal(movedAct[0].job_id, 'JOB-B');

    const rows = await executeSql<{
      id: string;
      job_id: string;
      category: string;
      agent_name: string;
      unit_of_measure: string | null;
      unit_source: string | null;
      exposure_amount: string | null;
      oel_limit: string | null;
    }>(
      `SELECT id, job_id, category::text AS category, agent_name, unit_of_measure, unit_source, exposure_amount, oel_limit
       FROM exposure_activity_exposures
       ORDER BY id;`
    );
    assert.equal(rows.length, 2);

    const benzene = rows.find((r) => r.id === 'EXP-BENZENE');
    assert.ok(benzene);
    assert.equal(benzene.job_id, 'JOB-B');
    assert.equal(benzene.category, 'chemical');
    assert.equal(benzene.unit_of_measure, 'ppm');
    assert.equal(benzene.unit_source, 'expert');

    const wbgt = rows.find((r) => r.id === 'EXP-EMF');
    assert.ok(wbgt);
    assert.equal(wbgt.job_id, 'JOB-B');
    assert.equal(wbgt.agent_name, 'استرس حرارتی (WBGT)');
    assert.equal(wbgt.unit_of_measure, '°C');
    assert.equal(wbgt.unit_source, 'expert');
    assert.equal(wbgt.exposure_amount, '34 °C');
    assert.equal(wbgt.oel_limit, '29 °C');

    // Verify replacing an exposure ID on the same composite key inherits curated fields
    const jobBReplacedId: ExposureJobItem = {
      ...jobBMoved,
      activities: [
        {
          ...sharedActivity,
          exposures: [
            {
              id: 'EXP-BENZENE-NEW',
              category: 'chemical',
              agentName: 'بنزن',
              unit: undefined,
              exposureAmount: '0.4',
              oelLimit: '0.5',
              needsReview: false,
              isCustomAgent: false,
              metadata: {},
            },
          ],
        },
      ],
    };

    await syncJobActivitiesWithRunner(executeSql, jobBReplacedId);

    const afterReplace = await executeSql<{
      id: string;
      unit_of_measure: string | null;
      unit_source: string | null;
    }>(
      `SELECT id, unit_of_measure, unit_source FROM exposure_activity_exposures WHERE job_id = 'JOB-B' AND activity_id = 'ACT-MOVE-1';`
    );
    assert.equal(afterReplace.length, 1);
    assert.equal(afterReplace[0].id, 'EXP-BENZENE-NEW');
    assert.equal(afterReplace[0].unit_of_measure, 'ppm');
    assert.equal(afterReplace[0].unit_source, 'expert');
  } finally {
    await closeDbConnections();
    resetRelationalSchemaReadyForTest();
    if (prevPgliteDir === undefined) delete process.env.PGLITE_DATA_DIR;
    else process.env.PGLITE_DATA_DIR = prevPgliteDir;
    if (prevDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevDatabaseUrl;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
