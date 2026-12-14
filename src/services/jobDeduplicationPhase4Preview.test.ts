import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPhase4Band0Preview } from './jobDeduplicationPhase4Preview.ts';
import type {
  DedupeComplexRecord,
  DedupeJobRecord,
  DedupeUnitRecord,
} from './jobDeduplicationMatcher.ts';

test('buildPhase4Band0Preview creates sample+headcount CSV and semantic-tagged unit mapping CSV without mutations', () => {
  const complexes: DedupeComplexRecord[] = [
    { id: 'CMP-HQ', name: 'ادارات ستادی' },
    { id: 'CMP-MXBKB2ZU-ZT-8256', name: 'اداری ستادی بندرامام' },
    { id: 'CMP-SRV', name: 'پشتیبانی خدمات' },
  ];
  const units: DedupeUnitRecord[] = [
    { id: 'UNT-HQ-RES', complexId: 'CMP-HQ', name: 'پژوهش' },
    { id: 'UNT-SRV-REST', complexId: 'CMP-SRV', name: 'رستوران' },
    { id: 'UNT-SRV-SUP', complexId: 'CMP-SRV', name: 'خدمات و پشتیبانی' },
    { id: 'UNT-PAS-RES', complexId: 'CMP-MXBKB2ZU-ZT-8256', name: 'شیمیست-شیمیست ارشد- مرکز پژوهش' },
    { id: 'UNT-PAS-NUT', complexId: 'CMP-HQ', name: 'برنامه ریزی- اداره تغذیه' },
    { id: 'UNT-PAS-CON', complexId: 'CMP-MXBKB2ZU-ZT-8256', name: 'کارشناس ایمنی دفاتر پیمانکاران' },
  ];
  const jobs: DedupeJobRecord[] = [
    {
      id: 'OFF-1',
      complexId: 'CMP-HQ',
      complexName: 'ادارات ستادی',
      unitId: 'UNT-HQ-RES',
      unitName: 'پژوهش',
      title: 'شیمیست',
      workerCount: 5,
      officialHeadcount: 5,
      source: 'فهرست رسمی',
      activityCount: 0,
      exposureCount: 0,
      riskFactorCount: 0,
      correctiveActionCount: 0,
    },
    {
      id: 'OFF-2',
      complexId: 'CMP-SRV',
      complexName: 'پشتیبانی خدمات',
      unitId: 'UNT-SRV-REST',
      unitName: 'رستوران',
      title: 'آشپز',
      workerCount: 10,
      officialHeadcount: 10,
      source: 'فهرست رسمی',
      activityCount: 0,
      exposureCount: 0,
      riskFactorCount: 0,
      correctiveActionCount: 0,
    },
    {
      id: 'OFF-3',
      complexId: 'CMP-SRV',
      complexName: 'پشتیبانی خدمات',
      unitId: 'UNT-SRV-SUP',
      unitName: 'خدمات و پشتیبانی',
      title: 'کارشناس ایمنی',
      workerCount: 2,
      officialHeadcount: 2,
      source: 'فهرست رسمی',
      activityCount: 0,
      exposureCount: 0,
      riskFactorCount: 0,
      correctiveActionCount: 0,
    },
    {
      id: 'PAS-1',
      complexId: 'CMP-MXBKB2ZU-ZT-8256',
      complexName: 'اداری ستادی بندرامام',
      unitId: 'UNT-PAS-RES',
      unitName: 'شیمیست-شیمیست ارشد- مرکز پژوهش',
      title: 'شیمیست',
      workerCount: 2, // headcount mismatch: 2 vs 5
      officialHeadcount: null,
      source: 'شناسنامه',
      activityCount: 1,
      exposureCount: 3,
      riskFactorCount: 3,
      correctiveActionCount: 0,
    },
    {
      id: 'PAS-2',
      complexId: 'CMP-HQ',
      complexName: 'ادارات ستادی',
      unitId: 'UNT-PAS-NUT',
      unitName: 'برنامه ریزی- اداره تغذیه',
      title: 'آشپز',
      workerCount: 10,
      officialHeadcount: null,
      source: 'شناسنامه',
      activityCount: 1,
      exposureCount: 2,
      riskFactorCount: 2,
      correctiveActionCount: 0,
    },
    {
      id: 'PAS-3',
      complexId: 'CMP-MXBKB2ZU-ZT-8256',
      complexName: 'اداری ستادی بندرامام',
      unitId: 'UNT-PAS-CON',
      unitName: 'کارشناس ایمنی دفاتر پیمانکاران',
      title: 'کارشناس ایمنی',
      workerCount: 2,
      officialHeadcount: null,
      source: 'شناسنامه',
      activityCount: 1,
      exposureCount: 2,
      riskFactorCount: 2,
      correctiveActionCount: 0,
    },
  ];

  const preview = buildPhase4Band0Preview({ complexes, units, jobs });
  assert.equal(preview.totalCategoryA, 3);
  assert.equal(preview.randomSampleCount, 3);
  assert.equal(preview.headcountMismatchCategoryACount, 1);
  assert.equal(preview.headcountMismatchTotalCount, 1);
  assert.equal(preview.unitMappingCount, 3);
  assert.equal(preview.featuredSemanticCount.restaurant, 1);
  assert.equal(preview.featuredSemanticCount.contractorOffices, 1);
  assert.equal(preview.featuredSemanticCount.textualOrContained, 1);

  assert.ok(preview.sampleAndHeadcountCsv.includes('اختلاف_headcount (شناسنامه - رسمی)'));
  assert.ok(preview.sampleAndHeadcountCsv.includes('-3'));
  assert.ok(preview.unitMappingCsv.includes('محتوایی - رستوران/تغذیه'));
  assert.ok(preview.unitMappingCsv.includes('محتوایی - دفاتر پیمانکاران'));
});
