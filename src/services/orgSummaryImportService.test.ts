import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildOrgSummaryAssessmentNormalizedKey,
  compactOrgName,
  importOrgSummaryFromFile,
  matchOrgSummaryJob,
  normalizeOrgName,
  ORG_SUMMARY_DEFAULT_SOURCE_LABEL,
  type DbComplexRef,
  type DbJobRef,
  type DbUnitRef,
} from '../server/orgSummaryImportService.ts';
import { closeDbConnections, executeSql } from '../db/index.ts';
import { seedDatabaseFromCompressedFiles } from '../../scripts/db-seed.ts';
import { SEED_DIR } from '../../scripts/db-export-seed.ts';

const MOCK_COMPLEXES: DbComplexRef[] = [
  { id: 'CMP-HQ', name: 'ادارات ستادی' },
  { id: 'CMP-ABN', name: 'آب نیرو' },
  { id: 'CMP-BSP', name: 'بسپاران' },
  { id: 'CMP-FR1', name: 'فرآورش ۱' },
  { id: 'CMP-FR2', name: 'فرآورش ۲' },
  { id: 'CMP-SPT', name: 'پشتیبانی تعمیرات' },
];

const MOCK_UNITS: DbUnitRef[] = [
  { id: 'UNT-HQ-HSE2', complexId: 'CMP-HQ', name: 'HSE2' },
  { id: 'UNT-HQ-BASIJ', complexId: 'CMP-HQ', name: 'بسیج' },
  { id: 'UNT-ABN-WATER', complexId: 'CMP-ABN', name: 'آب صنعتی' },
  { id: 'UNT-ABN-WASTE', complexId: 'CMP-ABN', name: 'پساب صنعتی' },
  { id: 'UNT-ABN-TECH', complexId: 'CMP-ABN', name: 'خدمات فنی' },
  { id: 'UNT-BSP-BDSR', complexId: 'CMP-BSP', name: 'بهره برداری BD-SR' },
  { id: 'UNT-FR1-OLEF', complexId: 'CMP-FR1', name: 'الفین' },
  { id: 'UNT-FR2-MAINT', complexId: 'CMP-FR2', name: 'تعمیرات' },
  { id: 'UNT-SPT-PAINT', complexId: 'CMP-SPT', name: 'رنگ و سند پلاست' },
];

const MOCK_JOBS: DbJobRef[] = [
  { id: 'JOB-HQ-1', complexId: 'CMP-HQ', unitId: 'UNT-HQ-HSE2', title: 'رییس بهداشت' },
  { id: 'JOB-HQ-2', complexId: 'CMP-HQ', unitId: 'UNT-HQ-BASIJ', title: 'فرمانده بسیج' },
  { id: 'JOB-ABN-1', complexId: 'CMP-ABN', unitId: 'UNT-ABN-WATER', title: 'نوبتکار سایت آب صنعتی' },
  { id: 'JOB-ABN-WASTE-1', complexId: 'CMP-ABN', unitId: 'UNT-ABN-WASTE', title: 'نوبتکار سایت' },
  { id: 'JOB-ABN-2', complexId: 'CMP-ABN', unitId: 'UNT-ABN-TECH', title: 'مهندسی پروژه های سیویل' },
  { id: 'JOB-BSP-1', complexId: 'CMP-BSP', unitId: 'UNT-BSP-BDSR', title: 'آچارکش' },
  { id: 'JOB-FR1-1', complexId: 'CMP-FR1', unitId: 'UNT-FR1-OLEF', title: 'اپراتور الفین' },
  { id: 'JOB-FR2-1', complexId: 'CMP-FR2', unitId: 'UNT-FR2-MAINT', title: 'برنامه ریز و کنترل کننده ارشد' },
  { id: 'JOB-SPT-1', complexId: 'CMP-SPT', unitId: 'UNT-SPT-PAINT', title: 'نقاش' },
];

test('normalizeOrgName and compactOrgName normalize Arabic/Persian letters, digits, ZWNJ, and punctuation', () => {
  assert.equal(normalizeOrgName('فرآورش2'), 'فراورش2');
  assert.equal(compactOrgName('فرآورش 1'), compactOrgName('فرآورش ۱'));
  assert.equal(compactOrgName('فرآورش2'), compactOrgName('فرآورش ۲'));
  assert.equal(compactOrgName('پروژه‌های\u200cسیویل'), compactOrgName('پروژه های سیویل'));
  assert.equal(compactOrgName('يوسف كمال'), compactOrgName('یوسف کمال'));
});

test('matchOrgSummaryJob handles exact, complex alias, token order, null unit, spelling close, and unmatched accurately', () => {
  const catalog = { complexes: MOCK_COMPLEXES, units: MOCK_UNITS, jobs: MOCK_JOBS };

  // 1. Exact after digit normalization
  const exactRes = matchOrgSummaryJob(
    {
      complex: 'فرآورش2',
      unit: 'تعمیرات',
      job: 'برنامه ریز و کنترل کننده ارشد',
      employees_official: 1,
      employees_contract: 0,
      risks_total: 10,
      acceptable: 8,
      low: 2,
      medium: 0,
    },
    catalog
  );
  assert.equal(exactRes.matchStatus, 'exact');
  assert.equal(exactRes.matchedJobId, 'JOB-FR2-1');

  // 2. Complex alias ("ستادی بندرامام" -> "ادارات ستادی")
  const aliasRes = matchOrgSummaryJob(
    {
      complex: 'ستادی بندرامام',
      unit: 'HSE2',
      job: 'رییس بهداشت',
      employees_official: 1,
      employees_contract: 0,
      risks_total: 10,
      acceptable: 8,
      low: 1,
      medium: 1,
    },
    catalog
  );
  assert.equal(aliasRes.matchStatus, 'partial');
  assert.equal(aliasRes.matchReason, 'complex_alias_exact_unit_job');
  assert.equal(aliasRes.matchedComplexId, 'CMP-HQ');
  assert.equal(aliasRes.matchedJobId, 'JOB-HQ-1');

  // 3. Unit token reordering ("BD- SR بهره برداری" <-> "بهره برداری BD-SR")
  const tokenRes = matchOrgSummaryJob(
    {
      complex: 'بسپاران',
      unit: 'BD- SR بهره برداری',
      job: 'آچارکش',
      employees_official: 0,
      employees_contract: 12,
      risks_total: 8,
      acceptable: 4,
      low: 4,
      medium: 0,
    },
    catalog
  );
  assert.equal(tokenRes.matchStatus, 'partial');
  assert.equal(tokenRes.matchReason, 'unit_token_order');
  assert.equal(tokenRes.matchedJobId, 'JOB-BSP-1');

  // 4. Null unit unique in complex (فرآورش 1 -> الفین)
  const nullUnitRes = matchOrgSummaryJob(
    {
      complex: 'فرآورش 1',
      unit: null,
      job: 'اپراتور الفین',
      employees_official: 5,
      employees_contract: 0,
      risks_total: 7,
      acceptable: 5,
      low: 2,
      medium: 0,
    },
    catalog
  );
  assert.equal(nullUnitRes.matchStatus, 'partial');
  assert.equal(nullUnitRes.matchReason, 'unit_null_unique_in_complex');
  assert.equal(nullUnitRes.matchedJobId, 'JOB-FR1-1');

  // 5. Exact unit + prefix job must NOT get hijacked by fuzzy unit ("آب صنعتی" != "پساب صنعتی")
  const prefixJobRes = matchOrgSummaryJob(
    {
      complex: 'آب نیرو',
      unit: 'آب صنعتی',
      job: 'نوبتکار سایت',
      employees_official: 4,
      employees_contract: 5,
      risks_total: 9,
      acceptable: 5,
      low: 4,
      medium: 0,
    },
    catalog
  );
  assert.equal(prefixJobRes.matchStatus, 'partial');
  assert.equal(prefixJobRes.matchReason, 'job_spelling_or_prefix');
  assert.equal(prefixJobRes.matchedUnitId, 'UNT-ABN-WATER');
  assert.equal(prefixJobRes.matchedJobId, 'JOB-ABN-1');

  // 6. Close unit spelling ("رنگ و سند بلاست" -> "رنگ و سند پلاست")
  const unitSpellingRes = matchOrgSummaryJob(
    {
      complex: 'پشتیبانی تعمیرات',
      unit: 'رنگ و سند بلاست',
      job: 'نقاش',
      employees_official: 0,
      employees_contract: 30,
      risks_total: 8,
      acceptable: 4,
      low: 4,
      medium: 0,
    },
    catalog
  );
  assert.equal(unitSpellingRes.matchStatus, 'partial');
  assert.equal(unitSpellingRes.matchReason, 'unit_spelling_close');
  assert.equal(unitSpellingRes.matchedJobId, 'JOB-SPT-1');

  // 7. Job typo ("پروزه" -> "پروژه")
  const typoRes = matchOrgSummaryJob(
    {
      complex: 'آب نیرو',
      unit: 'خدمات فنی',
      job: 'مهندسی پروزه های سیویل',
      employees_official: 0,
      employees_contract: 0,
      risks_total: 5,
      acceptable: 4,
      low: 1,
      medium: 0,
    },
    catalog
  );
  assert.equal(typoRes.matchStatus, 'partial');
  assert.equal(typoRes.matchReason, 'job_spelling_or_prefix');
  assert.equal(typoRes.matchedJobId, 'JOB-ABN-2');

  // 8. Genuine unmatched row retained with matchedJobId=null
  const unmatchedRes = matchOrgSummaryJob(
    {
      complex: 'ستادی بندرامام',
      unit: 'بسیج',
      job: 'کارمند اداری',
      employees_official: 6,
      employees_contract: 2,
      risks_total: 3,
      acceptable: 2,
      low: 1,
      medium: 0,
    },
    catalog
  );
  assert.equal(unmatchedRes.matchStatus, 'unmatched');
  assert.equal(unmatchedRes.matchReason, 'job_not_found_in_unit');
  assert.equal(unmatchedRes.matchedComplexId, 'CMP-HQ');
  assert.equal(unmatchedRes.matchedUnitId, 'UNT-HQ-BASIJ');
  assert.equal(unmatchedRes.matchedJobId, null);

  // Normalized key handles null unit deterministically
  assert.equal(
    buildOrgSummaryAssessmentNormalizedKey('فرآورش 1', null, 'اپراتور الفین'),
    'فراورش1::__NULL__::اپراتورالفین'
  );
});

test('importOrgSummaryFromFile imports 8 complex rows and 807 job rows idempotently without modifying risk_factor_results', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-orgsum-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg');

  try {
    await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir,
    });

    const firstReport = await importOrgSummaryFromFile();
    assert.equal(firstReport.source, ORG_SUMMARY_DEFAULT_SOURCE_LABEL);
    assert.equal(firstReport.complexRowsUpserted, 8);
    assert.equal(firstReport.assessmentRowsTotal, 807);
    assert.equal(
      firstReport.exactCount + firstReport.partialCount + firstReport.unmatchedCount,
      807
    );
    assert.equal(firstReport.riskFactorResultsCountBefore, 6040);
    assert.equal(firstReport.riskFactorResultsCountAfter, 6040);
    assert.ok(firstReport.unmatchedCount >= 1);

    // Run a second time to verify idempotency (no duplicates!)
    const secondReport = await importOrgSummaryFromFile();
    assert.equal(secondReport.complexRowsUpserted, 8);
    assert.equal(secondReport.assessmentRowsTotal, 807);

    const dbComplexCount = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM org_summary_complex;`
    );
    const dbAssessmentCount = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM org_summary_assessment;`
    );
    const dbUnmatchedCount = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM org_summary_assessment WHERE match_status = 'unmatched' AND matched_job_id IS NULL;`
    );
    assert.equal(Number(dbComplexCount[0]?.cnt), 8);
    assert.equal(Number(dbAssessmentCount[0]?.cnt), 807);
    assert.equal(Number(dbUnmatchedCount[0]?.cnt), firstReport.unmatchedCount);
  } finally {
    await closeDbConnections();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
