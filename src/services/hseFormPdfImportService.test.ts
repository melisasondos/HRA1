import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyPreviewJobToJobRecord,
  buildActivitiesTitlesFromDuties,
  buildPreviewJobItemFromRawForm,
  cleanJobTitleFromFilename,
  isEmptyFormPlaceholder,
  normalizeCompareKey,
  normalizePersianText,
  parseDurationHours,
  resolveComplexStrict,
  resolveUnitForComplex,
} from './hseFormPdfImportService.ts';
import type { ExposureComplexItem, ExposureJobItem, ExposureUnitItem } from '../types.ts';

test('normalizePersianText normalizes yeh, keh, digits, and ZWNJ', () => {
  assert.equal(normalizePersianText('كارشناس يوسفي ۱۲۳\u200c۴'), 'کارشناس یوسفی 123 4');
  assert.equal(normalizeCompareKey('سود سوزآور'), normalizeCompareKey('سود سوزآور'));
});

test('cleanJobTitleFromFilename cleans extensions, prefixes, and duplicate suffixes while detecting generic names', () => {
  assert.deepEqual(cleanJobTitleFromFilename('سرپرست hse.pdf'), {
    cleaned: 'سرپرست hse',
    isGeneric: false,
  });
  assert.deepEqual(cleanJobTitleFromFilename('شناسنامه بهداشت حرفه ای شغل کارشناس ارشد HSE (2).pdf'), {
    cleaned: 'کارشناس ارشد HSE',
    isGeneric: false,
  });
  assert.deepEqual(cleanJobTitleFromFilename('Sheet1.pdf'), {
    cleaned: 'Sheet1',
    isGeneric: true,
  });
  assert.deepEqual(cleanJobTitleFromFilename('صفحه۲.pdf'), {
    cleaned: 'صفحه2',
    isGeneric: true,
  });
  assert.deepEqual(cleanJobTitleFromFilename('104.pdf'), {
    cleaned: '104',
    isGeneric: true,
  });
});

test('isEmptyFormPlaceholder detects empty, dash, and dot placeholders accurately', () => {
  assert.equal(isEmptyFormPlaceholder(''), true);
  assert.equal(isEmptyFormPlaceholder('---'), true);
  assert.equal(isEmptyFormPlaceholder('..'), true);
  assert.equal(isEmptyFormPlaceholder('...'), true);
  assert.equal(isEmptyFormPlaceholder(' -- '), true);
  assert.equal(isEmptyFormPlaceholder('مطلوب'), false);
  assert.equal(isEmptyFormPlaceholder('1'), false);
});

test('parseDurationHours parses Persian/English hours and minutes accurately', () => {
  assert.equal(parseDurationHours('6h'), 6);
  assert.equal(parseDurationHours('۸ ساعت'), 8);
  assert.equal(parseDurationHours('2 ساعت ناپیوسته'), 2);
  assert.equal(parseDurationHours('15 دقیقه'), 0.25);
  assert.equal(parseDurationHours('20 دقیقه'), 0.333);
  assert.equal(parseDurationHours('3/5 ساعت'), 3.5);
  assert.equal(parseDurationHours('نیم ساعت'), 0.5);
  assert.equal(parseDurationHours('نیم ساعت ناپیوسته'), 0.5);
  assert.equal(parseDurationHours('12 ساعته'), 12);
  assert.equal(parseDurationHours('--'), null);
});

test('resolveComplexStrict matches existing complex and rejects unknown complex', () => {
  const complexes: ExposureComplexItem[] = [
    { id: 'CMP-ABN', name: 'آب نیرو', themeColor: 'teal', createdAt: '2026-01-01' },
  ];
  assert.equal(resolveComplexStrict('آب نیرو', complexes).id, 'CMP-ABN');
  assert.equal(resolveComplexStrict('CMP-ABN', complexes).name, 'آب نیرو');
  assert.throws(() => resolveComplexStrict('مجتمع ناموجود', complexes));
});

test('resolveUnitForComplex identifies exact, approximate, and new units', () => {
  const units: ExposureUnitItem[] = [
    { id: 'UNT-ABN-009', complexId: 'CMP-ABN', name: 'HSE', createdAt: '2026-01-01' },
    { id: 'UNT-ABN-001', complexId: 'CMP-ABN', name: 'تاسیسات بخار', createdAt: '2026-01-01' },
  ];

  assert.equal(resolveUnitForComplex('hse', 'CMP-ABN', units).matchType, 'exact');
  assert.equal(resolveUnitForComplex('واحد HSE', 'CMP-ABN', units).matchType, 'approximate');
  assert.equal(resolveUnitForComplex('واحد تأسيسات بخار', 'CMP-ABN', units).matchType, 'approximate');
  assert.equal(resolveUnitForComplex('واحد کاملاً جدید آزمایشگاه کنترل', 'CMP-ABN', units).matchType, 'new');
});

test('buildActivitiesTitlesFromDuties supports empty fallback, 200-char limit, and optional dash splitting', () => {
  const empty = buildActivitiesTitlesFromDuties('', 'کارشناس HSE', false);
  assert.equal(empty.hasDuties, false);
  assert.equal(empty.activityTitle, 'کارشناس HSE');

  const longDuties = 'الف - '.repeat(50);
  const longSingle = buildActivitiesTitlesFromDuties(longDuties, 'کارشناس HSE', false);
  assert.ok(longSingle.activityTitle.length <= 200);
  assert.ok(longSingle.dutiesText.length > 200);

  const split = buildActivitiesTitlesFromDuties(
    'شرکت در جلسات - کار با کامپیوتر - بازدید از کلیه سایت ها',
    'سرپرست HSE',
    true
  );
  assert.equal(split.splitActivityTitles.length, 3);
  assert.deepEqual(split.splitActivityTitles, [
    'شرکت در جلسات',
    'کار با کامپیوتر',
    'بازدید از کلیه سایت ها',
  ]);
});

test('buildPreviewJobItemFromRawForm excludes empty pre-printed rows, flags empty-name data rows, keeps evaluation verbatim, and omits PII', () => {
  const existingJobs: ExposureJobItem[] = [
    {
      id: 'EXP-JOB-001',
      complexId: 'CMP-ABN',
      unitId: 'UNT-ABN-009',
      title: 'سرپرست HSE',
      roleType: 'مدیریت/سرپرستی',
      workType: 'اداری و عملیاتی',
      workerCount: 1,
      createdAt: '2026-01-01',
    },
  ];

  const preview = buildPreviewJobItemFromRawForm({
    fileId: 'f1',
    fileName: 'سرپرست hse.pdf',
    existingJobsInUnit: existingJobs,
    harmfulAgents: [],
    splitByDash: false,
    raw: {
      jobTitle: 'سرپرست HSE',
      totalWorkers: '1 نفر',
      officialWorkers: '1 نفر',
      contractorWorkers: '--',
      subcontractorWorkers: '---',
      dailyWorkHours: '8 ساعت',
      weeklyWorkHours: '40 ساعت',
      dutiesText: 'شرکت در جلسات - کار با کامپیوتر - بازدید و بازرسی',
      physical: [
        {
          rowNumber: 1,
          agentName: 'صدا',
          durationText: '2 ساعت ناپیوسته',
          exposureAmount: '97 دسی بل',
          oelLimit: '85 دسی بل',
          evaluation: '1',
          existingControls: 'استفاده از گوشی حفاظتی EAR PLAG یا ایرماف',
          requiredControls: 'کاهش مدت زمان مواجهه',
        },
        {
          rowNumber: 2,
          agentName: 'روشنایی نامناسب',
          durationText: '..',
          exposureAmount: '',
          oelLimit: '',
          evaluation: '',
          existingControls: '',
          requiredControls: '',
        },
        {
          rowNumber: 11,
          agentName: '',
          durationText: '2 ساعت',
          exposureAmount: '15 lux',
          evaluation: 'مطلوب',
        },
      ],
      chemical: [
        {
          rowNumber: 1,
          agentName: 'سود سوز آور',
          durationText: '15 دقیقه',
          exposureAmount: '0/07 میلی گرم بر متر مکعب',
          oelLimit: '2 میلی گرم بر متر مکعب',
          evaluation: '3',
        },
      ],
      ergonomic: [
        {
          rowNumber: 9,
          agentName: 'نشستن طولانی',
          durationText: '4 ساعت ناپیوسته',
        },
        {
          rowNumber: 10,
          agentName: 'کار در محیط با فشار بالا/پایین',
          durationText: '--',
        },
        {
          rowNumber: 11,
          agentName: 'کار با کامپیوتر',
          durationText: '4 ساعت ناپیوسته',
        },
      ],
      biological: [
        { rowNumber: 1, agentName: 'باکتری', exposureType: '..' },
      ],
      ppeItems: ['گوشی حفاظتی: ایر پلاگ-ایر ماف', 'کفش ایمنی: معمولی'],
      preparedDate: '1402/2/30',
    },
  });

  assert.equal(preview.existingJobId, 'EXP-JOB-001');
  assert.equal(preview.existingJobWillReuse, true);
  assert.equal(preview.contractorWorkers, null);
  assert.equal(preview.dailyWorkHours, 8);
  assert.equal(preview.exposures.length, 5); // 2 physical (row1 + empty-name row11) + 1 chemical + 2 ergonomic; row2 phy, row10 erg, row1 bio dropped
  assert.equal(preview.categoryCounts.biological, 0);
  assert.equal(preview.flags.includes('نیازمند بازبینی'), true);
  assert.equal(preview.exposures[0].catalogKey, 'phy_noise');
  assert.equal(preview.exposures[0].evaluation, '1');
  assert.equal(preview.exposures[1].needsReview, true);
  assert.equal(preview.exposures[1].evaluation, 'مطلوب');
  assert.equal(preview.exposures[2].catalogKey, 'chem_naoh');
  assert.equal(preview.exposures[2].durationHours, 0.25);
  assert.equal(preview.exposures[3].isCustomAgent, true); // نشستن طولانی custom
  assert.equal(preview.exposures[4].catalogKey, 'erg_rosa'); // کار با کامپیوتر mapped
});

test('applyPreviewJobToJobRecord is idempotent on re-import and never overwrites existing workerCount', () => {
  const existingJob: ExposureJobItem = {
    id: 'EXP-JOB-001',
    complexId: 'CMP-ABN',
    unitId: 'UNT-ABN-009',
    title: 'کارشناس ارشد HSE',
    roleType: 'کارشناس/مهندس',
    workType: 'اداری و عملیاتی',
    workerCount: 5, // Existing seeded/edited count must NOT be overwritten by PDF's 1!
    activities: [
      {
        id: 'ACT-MANUAL-1',
        title: 'فعالیت دستی قبلی',
        taskType: 'روتین',
        frequency: 'روزانه',
        durationMinutes: 60,
        exposures: [],
        createdAt: '2026-01-01',
      },
    ],
    createdAt: '2026-01-01',
  };

  const preview = buildPreviewJobItemFromRawForm({
    fileId: 'f2',
    fileName: 'Sheet1.pdf',
    existingJobsInUnit: [existingJob],
    harmfulAgents: [],
    splitByDash: false,
    raw: {
      jobTitle: 'کارشناس ارشد HSE',
      totalWorkers: 1,
      officialWorkers: 1,
      contractorWorkers: 1,
      dailyWorkHours: '8 ساعت',
      dutiesText: 'شرکت در جلسات - انجام برنامه های آموزشی',
      physical: [{ rowNumber: 1, agentName: 'صدا', durationText: '2 ساعت', evaluation: '1' }],
    },
  });

  // Generic filename Sheet1 fell back to form title "کارشناس ارشد HSE" and matched existingJob!
  assert.equal(preview.usedFormTitleFallback, true);
  assert.equal(preview.existingJobId, 'EXP-JOB-001');

  const firstCommit = applyPreviewJobToJobRecord({
    item: preview,
    complexId: 'CMP-ABN',
    unitId: 'UNT-ABN-009',
    unitName: 'HSE',
    existingJob,
    splitByDash: false,
  });

  assert.equal(firstCommit.job.workerCount, 5); // Preserved!
  assert.equal(firstCommit.job.officialWorkerCount, 1);
  assert.equal(firstCommit.job.contractorWorkerCount, 1);
  assert.equal(firstCommit.job.activities?.length, 2); // 1 manual + 1 PDF
  assert.equal(firstCommit.itemReport.exposuresAdded, 1);

  // Re-import the same PDF -> idempotent update (still 2 activities, 1 updated, 0 added)
  const secondCommit = applyPreviewJobToJobRecord({
    item: preview,
    complexId: 'CMP-ABN',
    unitId: 'UNT-ABN-009',
    unitName: 'HSE',
    existingJob: firstCommit.job,
    splitByDash: false,
  });

  assert.equal(secondCommit.job.activities?.length, 2);
  assert.equal(secondCommit.activitiesUpdated, 1);
  assert.equal(secondCommit.itemReport.exposuresUpdated, 1);
  assert.equal(secondCommit.itemReport.exposuresAdded, 0);
});

test('filters zero-filled ergonomic rows, preserves psychosocial shift/lone-work rows, and strips asterisk-only accident placeholders', () => {
  const preview = buildPreviewJobItemFromRawForm({
    fileId: 'f3',
    fileName: 'نوبتکار اتاق کنترل اب صنعتی.pdf',
    existingJobsInUnit: [],
    harmfulAgents: [],
    splitByDash: false,
    raw: {
      jobTitle: 'نوبتکار اتاق کنترل واحد آب صنعتی',
      dutiesText: '',
      ergonomic: [
        {
          rowNumber: 1,
          agentName: 'برداشتن/حمل بار',
          durationText: '0',
          existingControls: '0',
          requiredControls: '0',
        },
        {
          rowNumber: 3,
          agentName: 'ایستادن/راه رفتن طولانی',
          durationText: '4 ساعت ناپیوسته',
          existingControls: 'آموزش نرمشهای مناسب کمر',
          requiredControls: 'ارزیابی جامع ارگونومی',
        },
      ],
      psychosocial: [
        {
          rowNumber: 1,
          agentName: 'کار انفرادی',
          durationText: '2 ساعت ناپیوسته',
        },
        {
          rowNumber: 2,
          agentName: 'نوبتکاری',
          durationText: '12 ساعته',
          existingControls: 'جاب روتیشن',
        },
        {
          rowNumber: 3,
          agentName: 'اقماری',
          durationText: '',
        },
        {
          rowNumber: 4,
          agentName: 'شبکاری دائم',
          durationText: '..',
        },
      ],
      mainAccidentFactor: '****',
    },
  });

  assert.equal(preview.activityTitle, 'نوبتکار اتاق کنترل اب صنعتی');
  assert.equal(preview.flags.includes('بدون شرح وظایف'), true);
  assert.equal(preview.categoryCounts.ergonomic, 1);
  assert.equal(preview.categoryCounts.psychosocial, 2);
  assert.equal(preview.metadata.mainAccidentFactor, undefined);
  const psyShift = preview.exposures.find(
    (e) => e.category === 'psychosocial' && e.agentName === 'نوبتکاری'
  );
  assert.ok(psyShift);
  assert.equal(psyShift.durationHours, 12);
  assert.equal(psyShift.existingControls, 'جاب روتیشن');
});
