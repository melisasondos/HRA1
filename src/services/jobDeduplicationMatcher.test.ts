import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildJobDeduplicationPlan,
  evaluateRoleCompatibility,
  normalizeJobTitleForMatching,
  resolveUnitToOfficialUnits,
  scoreJobPair,
  type DedupeComplexRecord,
  type DedupeJobRecord,
  type DedupeUnitRecord,
} from './jobDeduplicationMatcher.ts';

test('normalizeJobTitleForMatching strips dynamic unit/company phrases and standardizes compounds without losing رئیس واحد', () => {
  const unitNames = ['MTBE', 'CA', 'الفین', 'بهره برداری BD-SR'];
  const companyNames = ['کیمیا', 'فرآورش ۱'];

  assert.equal(
    normalizeJobTitleForMatching('رئیس واحد MTBE شرکت کیمیا واحد : MTBE', { unitNames, companyNames }),
    'رئیس واحد'
  );
  assert.equal(
    normalizeJobTitleForMatching('معاون واحد CA شرکت کیمیا واحد : CA', { unitNames, companyNames }),
    'معاون واحد'
  );
  assert.equal(
    normalizeJobTitleForMatching('برد من MTBEشرکت کیمیا واحد : MTBE', { unitNames, companyNames }),
    'بردمن'
  );
  assert.equal(
    normalizeJobTitleForMatching('کارگرسایت CA شرکت کیمیا واحد : CA', { unitNames, companyNames }),
    'کارگر سایت'
  );
  assert.equal(normalizeJobTitleForMatching(';کارشناس ایمنی'), 'کارشناس ایمنی');
  assert.equal(normalizeJobTitleForMatching('؛ کارمند اداری :'), 'کارمند اداری');
  assert.equal(normalizeJobTitleForMatching('عنوان شغل مسئول پارکینگ'), 'مسئول پارکینگ');
  assert.equal(normalizeJobTitleForMatching(': عنوان شغل : مسئول پارکینگ ;'), 'مسئول پارکینگ');
  assert.equal(normalizeJobTitleForMatching(';کارشناسHSE'), 'کارشناس hse');
  assert.equal(
    normalizeJobTitleForMatching('ریئس گروه برنامه ریزی و تولید'),
    'رئیس گروه برنامه ریزی و تولید'
  );
});

test('evaluateRoleCompatibility blocks Chief vs Deputy and Assistant vs Full Role from auto-merge', () => {
  assert.equal(evaluateRoleCompatibility('رئیس واحد', 'معاون واحد'), 'incompatible');
  assert.equal(evaluateRoleCompatibility('کمک جوشکار', 'جوشکار'), 'incompatible');
  assert.equal(
    evaluateRoleCompatibility('رئیس نوبتکاری', 'سرپرست شیفت نوبتکاری'),
    'review_only'
  );
  assert.equal(evaluateRoleCompatibility('بردمن', 'بردمن'), 'compatible');
});

test('scoreJobPair adds +0.05 headcount bonus capped at 1.0', () => {
  const withEqualHead = scoreJobPair({
    officialTitleNormalized: 'بازرس فنی',
    passportTitleNormalized: 'بازرسی فنی',
    officialHeadcount: 6,
    passportHeadcount: 6,
  });
  const withDiffHead = scoreJobPair({
    officialTitleNormalized: 'بازرس فنی',
    passportTitleNormalized: 'بازرسی فنی',
    officialHeadcount: 6,
    passportHeadcount: 4,
  });
  assert.ok(withEqualHead.score > withDiffHead.score);
  assert.equal(withEqualHead.headcountBonusApplied, true);
  assert.equal(withDiffHead.headcountBonusApplied, false);
});

test('buildJobDeduplicationPlan performs 1-to-1 matching across categories الف, ب, ج and deduplicates units', () => {
  const complexes: DedupeComplexRecord[] = [
    { id: 'CMP-KIM', name: 'کیمیا' },
    { id: 'CMP-HQ', name: 'ادارات ستادی' },
    { id: 'CMP-MXBKB2ZU-ZT-8256', name: 'اداری ستادی بندرامام' },
  ];
  const units: DedupeUnitRecord[] = [
    { id: 'UNT-KIM-MTBE', complexId: 'CMP-KIM', name: 'MTBE' },
    { id: 'UNT-HQ-RES', complexId: 'CMP-HQ', name: 'پژوهش' },
    { id: 'UNT-PDF-RES', complexId: 'CMP-MXBKB2ZU-ZT-8256', name: 'شیمیست-شیمیست ارشد- مرکز پژوهش' },
  ];
  const jobs: DedupeJobRecord[] = [
    {
      id: 'OFF-1',
      complexId: 'CMP-KIM',
      complexName: 'کیمیا',
      unitId: 'UNT-KIM-MTBE',
      unitName: 'MTBE',
      title: 'رئیس واحد',
      workerCount: 1,
      officialHeadcount: 1,
      source: 'فهرست رسمی',
      activityCount: 0,
      exposureCount: 0,
      riskFactorCount: 0,
      correctiveActionCount: 0,
    },
    {
      id: 'OFF-2',
      complexId: 'CMP-KIM',
      complexName: 'کیمیا',
      unitId: 'UNT-KIM-MTBE',
      unitName: 'MTBE',
      title: 'معاون واحد',
      workerCount: 1,
      officialHeadcount: 1,
      source: 'فهرست رسمی',
      activityCount: 0,
      exposureCount: 0,
      riskFactorCount: 0,
      correctiveActionCount: 0,
    },
    {
      id: 'OFF-3',
      complexId: 'CMP-KIM',
      complexName: 'کیمیا',
      unitId: 'UNT-KIM-MTBE',
      unitName: 'MTBE',
      title: 'رئیس نوبتکاری',
      workerCount: 4,
      officialHeadcount: 4,
      source: 'فهرست رسمی',
      activityCount: 0,
      exposureCount: 0,
      riskFactorCount: 0,
      correctiveActionCount: 0,
    },
    {
      id: 'OFF-4',
      complexId: 'CMP-HQ',
      complexName: 'ادارات ستادی',
      unitId: 'UNT-HQ-RES',
      unitName: 'پژوهش',
      title: 'شیمیست',
      workerCount: 2,
      officialHeadcount: 2,
      source: 'فهرست رسمی',
      activityCount: 0,
      exposureCount: 0,
      riskFactorCount: 0,
      correctiveActionCount: 0,
    },
    // Passport jobs
    {
      id: 'PAS-1',
      complexId: 'CMP-KIM',
      complexName: 'کیمیا',
      unitId: 'UNT-KIM-MTBE',
      unitName: 'MTBE',
      title: 'رئیس واحد MTBE شرکت کیمیا واحد : MTBE',
      workerCount: 1,
      officialHeadcount: null,
      source: 'شناسنامه',
      activityCount: 2,
      exposureCount: 10,
      riskFactorCount: 10,
      correctiveActionCount: 0,
    },
    {
      id: 'PAS-2',
      complexId: 'CMP-KIM',
      complexName: 'کیمیا',
      unitId: 'UNT-KIM-MTBE',
      unitName: 'MTBE',
      title: 'سرپرست شیفت نوبتکاری شرکت کیمیا واحد : MTBE',
      workerCount: 4,
      officialHeadcount: null,
      source: 'شناسنامه',
      activityCount: 1,
      exposureCount: 5,
      riskFactorCount: 5,
      correctiveActionCount: 0,
    },
    {
      id: 'PAS-3',
      complexId: 'CMP-MXBKB2ZU-ZT-8256',
      complexName: 'اداری ستادی بندرامام',
      unitId: 'UNT-PDF-RES',
      unitName: 'شیمیست-شیمیست ارشد- مرکز پژوهش',
      title: 'شیمیست',
      workerCount: 2,
      officialHeadcount: null,
      source: 'شناسنامه',
      activityCount: 1,
      exposureCount: 4,
      riskFactorCount: 4,
      correctiveActionCount: 0,
    },
    {
      id: 'PAS-4',
      complexId: 'CMP-KIM',
      complexName: 'کیمیا',
      unitId: 'UNT-KIM-MTBE',
      unitName: 'MTBE',
      title: 'مکانیک MTBE شرکت کیمیا واحد : MTBE',
      workerCount: 18,
      officialHeadcount: null,
      source: 'شناسنامه',
      activityCount: 1,
      exposureCount: 3,
      riskFactorCount: 3,
      correctiveActionCount: 0,
    },
  ];

  // Verify unit deduplication for PDF complex -> CMP-HQ / پژوهش
  const resUnit = resolveUnitToOfficialUnits(
    jobs.find((j) => j.id === 'PAS-3')!,
    complexes,
    units.filter((u) => u.id !== 'UNT-PDF-RES')
  );
  assert.equal(resUnit.canonicalComplexId, 'CMP-HQ');
  assert.equal(resUnit.canonicalUnitId, 'UNT-HQ-RES');

  const plan = buildJobDeduplicationPlan({ complexes, units, jobs });
  assert.equal(plan.categoryACount, 2); // PAS-1 + PAS-3
  assert.equal(plan.categoryBCount, 1); // PAS-2 (رئیس نوبتکاری vs سرپرست شیفت نوبتکاری)
  assert.equal(plan.categoryCCount, 1); // PAS-4 (مکانیک جدید در MTBE)
  assert.equal(plan.officialWithoutPassportCount, 1); // OFF-2 (معاون واحد)
  assert.ok(plan.csv.includes('عنوان رسمی'));
  assert.ok(plan.csv.includes('مکانیک MTBE'));
});
