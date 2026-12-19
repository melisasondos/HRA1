import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { classifyJobQueueReasonTags } from '../services/jobReviewQueueClassifier.ts';
import { resolveComplexStrict, resolveUnitForComplex } from '../services/hseFormPdfImportService.ts';

test('classifyJobQueueReasonTags classifies queue reasons accurately', () => {
  assert.deepEqual(
    classifyJobQueueReasonTags(
      'دسته‌ی ب (نیازمند بررسی کارشناس): 4 کاندیدا؛ اختلاف تعداد (1 در برابر 4) — کاندیداها: ...',
      'نوبتکار ارشد واحد بخار',
      'نوبتکار ارشد سایت'
    ),
    ['چندکاندیدایی', 'اختلاف نفرات']
  );

  assert.deepEqual(
    classifyJobQueueReasonTags(
      'دسته‌ی ب (نیازمند بررسی کارشناس): 1 کاندیدا؛ مقصدِ پیشنهادی قبلاً در دسته‌ی الف تطبیق خورده',
      'سرپرست نوبتکاری واحد تصفیه خانه',
      'سرپرست نوبتکاری'
    ),
    ['هدف اشغال‌شده']
  );

  assert.deepEqual(
    classifyJobQueueReasonTags(
      'دسته‌ی ب (نیازمند بررسی کارشناس): 1 کاندیدا — کاندیداها: رئیس بخش',
      'سرپرست تولید',
      'رئیس بخش'
    ),
    ['رده‌ی سرپرست-رئیس']
  );
});

test('resolveComplexStrict and resolveUnitForComplex honor aliases', () => {
  const complexes = [
    { id: 'CMP-HQ', name: 'ادارات ستادی', themeColor: 'blue' as const, createdAt: '2026-01-01T00:00:00.000Z' },
  ];
  const complexAliases = [{ complexId: 'CMP-HQ', aliasName: 'دفتر مرکزی ستاد' }];
  assert.equal(resolveComplexStrict('دفتر مرکزی ستاد', complexes, complexAliases).id, 'CMP-HQ');

  const units = [
    { id: 'UNT-WH', complexId: 'CMP-HQ', name: 'عملیات کالا و انبار', createdAt: '2026-01-01T00:00:00.000Z' },
  ];
  const unitAliases = [{ unitId: 'UNT-WH', aliasName: 'انبار مرکزی', sourceComplexId: 'CMP-HQ' }];
  const res = resolveUnitForComplex('انبار مرکزی', 'CMP-HQ', units, unitAliases);
  assert.equal(res.matchType, 'exact');
  assert.equal(res.exactUnitId, 'UNT-WH');
});

test('safeImportExposureRows uses normalization and aliases without silently creating entities', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-safe-import-test-'));
  const prevPgliteDir = process.env.PGLITE_DATA_DIR;
  const prevDatabaseUrl = process.env.DATABASE_URL;
  process.env.PGLITE_DATA_DIR = path.join(tmpDir, 'pg');
  process.env.DATABASE_URL = '';

  const { closeDbConnections, executeSql } = await import('../db/index.ts');
  const { ensureRelationalCohraSchema, resetRelationalSchemaReadyForTest } = await import(
    '../db/relationalCohraSync.ts'
  );
  const { safeImportExposureRows } = await import('./safeImportMatcher.ts');

  try {
    resetRelationalSchemaReadyForTest();
    await ensureRelationalCohraSchema();

    await executeSql(
      `INSERT INTO exposure_complexes (id, name, theme_color, is_active) VALUES ('CMP-HQ', 'ادارات ستادی', 'blue', TRUE);`
    );
    await executeSql(
      `INSERT INTO complex_alias (complex_id, alias_name, source) VALUES ('CMP-HQ', 'ستاد مرکزی', 'test');`
    );
    await executeSql(
      `INSERT INTO exposure_units (id, complex_id, name, is_active, is_official) VALUES ('UNT-HSE', 'CMP-HQ', 'ایمنی و بهداشت', TRUE, TRUE);`
    );
    await executeSql(
      `INSERT INTO unit_alias (unit_id, alias_name, source_complex_id, source) VALUES ('UNT-HSE', 'واحد HSE ستاد', 'CMP-HQ', 'test');`
    );
    await executeSql(
      `INSERT INTO exposure_jobs (id, complex_id, unit_id, title, worker_count, is_active, is_official) VALUES ('JOB-1', 'CMP-HQ', 'UNT-HSE', 'کارشناس ایمنی', 3, TRUE, TRUE);`
    );

    const res = await safeImportExposureRows([
      { complex: 'ستاد مرکزی', unit: 'واحد HSE ستاد', jobTitle: ';کارشناس ایمنی' },
      { complex: 'ستاد مرکزی', unit: 'واحد ناشناخته جدید', jobTitle: 'اپراتور' },
      { complex: 'ستاد مرکزی', unit: 'واحد HSE ستاد', jobTitle: 'شغل جدید نامنطبق' },
      { complex: 'مجتمع کاملاً ناموجود', unit: 'واحد تست', jobTitle: 'تست' },
    ]);

    assert.equal(res.createdCount, 0);
    assert.equal(res.matchedJobsCount, 1);
    assert.equal(res.queuedUnitsCount, 1);
    assert.equal(res.queuedJobsCount, 1);
    assert.equal(res.unmatchedComplexes.length, 1);

    const [cntRow] = await executeSql<{ c: number; u: number; j: number }>(
      `SELECT
        (SELECT COUNT(*)::int FROM exposure_complexes) AS c,
        (SELECT COUNT(*)::int FROM exposure_units) AS u,
        (SELECT COUNT(*)::int FROM exposure_jobs) AS j;`
    );
    assert.deepEqual(cntRow, { c: 1, u: 1, j: 1 });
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
