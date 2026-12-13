import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateRealCohraFactorAssessment,
  computeChapter14ER,
  convertUnitToTarget,
  parseMeasurementText,
} from './cohraExposureCalculator.ts';
import {
  isGarbageOrControlAgentName,
  matchAgentToCatalog,
} from './hseFormPdfImportService.ts';

test('computeChapter14ER handles industrial and office noise thresholds accurately', () => {
  // Industrial noise (OEL = 85 dB -> AL = 82 dB)
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 66.9, oel: 85 }), {
    er: 1,
    al: 82,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 67, oel: 85 }), {
    er: 2,
    al: 82,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 77, oel: 85 }), {
    er: 3,
    al: 82,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 82, oel: 85 }), {
    er: 4,
    al: 82,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 85, oel: 85 }), {
    er: 4,
    al: 82,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 85.1, oel: 85 }), {
    er: 5,
    al: 82,
  });

  // Office / control room noise (OEL <= 65 dB)
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 64.9, oel: 65 }), {
    er: 1,
    al: 65,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 65, oel: 65 }), {
    er: 4,
    al: 65,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 75, oel: 65 }), {
    er: 4,
    al: 65,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_noise', measured: 75.1, oel: 65 }), {
    er: 5,
    al: 65,
  });
});

test('computeChapter14ER handles WBGT, lighting (inverted), vibration, and chemical Chapter 14 tables', () => {
  // WBGT (Table 14-13)
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_wbgt', measured: 22.9, oel: 28 }), {
    er: 1,
    al: 26,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_wbgt', measured: 23, oel: 28 }), {
    er: 2,
    al: 26,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_wbgt', measured: 26, oel: 28 }), {
    er: 3,
    al: 26,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_wbgt', measured: 29, oel: 28 }), {
    er: 4,
    al: 26,
  });
  assert.deepEqual(computeChapter14ER({ category: 'physical', catalogKey: 'phy_wbgt', measured: 30.1, oel: 28 }), {
    er: 5,
    al: 26,
  });

  // Inverted Lighting (Table 14-14)
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_lighting', measured: 300, oel: 300 }).er, 1);
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_lighting', measured: 240, oel: 300 }).er, 2);
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_lighting', measured: 150, oel: 300 }).er, 3);
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_lighting', measured: 75, oel: 300 }).er, 4);
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_lighting', measured: 60, oel: 300 }).er, 5);

  // Vibration (Table 14-12)
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_wbv', measured: 0.2, oel: 1 }).er, 1);
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_wbv', measured: 0.25, oel: 1 }).er, 2);
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_hav', measured: 0.5, oel: 1 }).er, 3);
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_hav', measured: 0.75, oel: 1 }).er, 4);
  assert.equal(computeChapter14ER({ category: 'physical', catalogKey: 'phy_hav', measured: 1.05, oel: 1 }).er, 5);

  // Chemical (Table 14-5)
  assert.equal(computeChapter14ER({ category: 'chemical', catalogKey: 'chem_h2so4', measured: 0.05, oel: 1 }).er, 1);
  assert.equal(computeChapter14ER({ category: 'chemical', catalogKey: 'chem_h2so4', measured: 0.49, oel: 1 }).er, 2);
  assert.equal(computeChapter14ER({ category: 'chemical', catalogKey: 'chem_h2so4', measured: 0.5, oel: 1 }).er, 3);
  assert.equal(computeChapter14ER({ category: 'chemical', catalogKey: 'chem_h2so4', measured: 0.946, oel: 1 }).er, 4);
  assert.equal(computeChapter14ER({ category: 'chemical', catalogKey: 'chem_h2so4', measured: 1.0, oel: 1 }).er, 4);
  assert.equal(computeChapter14ER({ category: 'chemical', catalogKey: 'chem_h2so4', measured: 1.01, oel: 1 }).er, 5);
});

test('parseMeasurementText and convertUnitToTarget handle OCR quirks, unit conversions, and invalid/duration strings', () => {
  // Unit conversions
  assert.equal(convertUnitToTarget(500, 'ppb', 'ppm'), 0.5);
  assert.equal(convertUnitToTarget(200, 'ug_m3', 'mg_m3'), 0.2);
  assert.equal(convertUnitToTarget(100, 'ut', 'mt'), 0.1);
  assert.equal(convertUnitToTarget(500, 'v_m', 'kv_m'), 0.5);
  assert.equal(convertUnitToTarget(500, 'ppm', 'mg_m3'), null);

  // OCR edge tokens
  const tempC0 = parseMeasurementText('36.6 C0');
  assert.equal(tempC0.value, 36.6);
  assert.equal(tempC0.unit, 'degc');

  const tempAttached = parseMeasurementText('34c');
  assert.equal(tempAttached.value, 34);
  assert.equal(tempAttached.unit, 'degc');

  const truncNoise = parseMeasurementText('90d', { catalogKey: 'phy_noise' });
  assert.equal(truncNoise.value, 90);
  assert.equal(truncNoise.unit, 'db');

  const dotSlashPpm = parseMeasurementText('./33PPM');
  assert.equal(dotSlashPpm.value, 0.33);
  assert.equal(dotSlashPpm.unit, 'ppm');

  const corruptedUnit = parseMeasurementText('5mw/cm3');
  assert.equal(corruptedUnit.unit, 'invalid');
  assert.equal(corruptedUnit.isControlOrInvalidText, true);

  const durationOnly = parseMeasurementText('6h');
  assert.equal(durationOnly.isDurationOnly, true);
  assert.equal(durationOnly.value, null);

  const durationPersian = parseMeasurementText('6 ساعت');
  assert.equal(durationPersian.isDurationOnly, true);
  assert.equal(durationPersian.value, null);
});

test('matchAgentToCatalog and isGarbageOrControlAgentName enforce strict exact alias matching', () => {
  assert.equal(matchAgentToCatalog('chemical', 'H2S').catalogKey, 'chem_h2s');
  assert.equal(matchAgentToCatalog('chemical', 'CL').catalogKey, 'chem_cl2');
  assert.equal(matchAgentToCatalog('chemical', 'کلر').catalogKey, 'chem_cl2');
  assert.equal(matchAgentToCatalog('chemical', 'co').catalogKey, 'chem_co');
  assert.equal(matchAgentToCatalog('chemical', 'اسید سولفوریک').catalogKey, 'chem_h2so4');

  // Strict non-collision checks
  assert.equal(matchAgentToCatalog('chemical', 'اتیلن دی کلراید').catalogKey, undefined);
  assert.equal(matchAgentToCatalog('chemical', 'اتیل بنزن').catalogKey, undefined);
  assert.equal(matchAgentToCatalog('chemical', 'روغن').catalogKey, undefined);
  assert.equal(matchAgentToCatalog('chemical', 'روغن وگریس').catalogKey, undefined);
  assert.equal(matchAgentToCatalog('psychosocial', 'n').catalogKey, undefined);
  assert.equal(matchAgentToCatalog('chemical', 'رنگ').catalogKey, undefined);

  assert.equal(isGarbageOrControlAgentName('استفاده از گوشی حفاظتی'), true);
  assert.equal(matchAgentToCatalog('chemical', 'no').catalogKey, undefined);
  assert.equal(isGarbageOrControlAgentName('n'), true);
  assert.equal(isGarbageOrControlAgentName('بنزن'), false);
});

test('calculateRealCohraFactorAssessment computes real risk, converts units, separates defaults, and preserves manual edits', () => {
  // Real industrial noise exceeding OEL -> ER=5, HR=4 (catalog NIHL) -> ceil(sqrt(20)) = R=5
  const highNoise = calculateRealCohraFactorAssessment({
    category: 'physical',
    agentName: 'صدا',
    exposures: [{ id: 'e1', category: 'physical', agentName: 'صدا', exposureAmount: '91 dB', oelLimit: '85 dB' }],
  });
  assert.equal(highNoise.levelSource, 'measured');
  assert.equal(highNoise.initialEr, 5);
  assert.equal(highNoise.initialHr, 4);
  assert.equal(highNoise.initialScore, 5);
  assert.equal(highNoise.initialLevelRank, 5);
  assert.equal(highNoise.initialLevelFa, 'خیلی بالا');

  // Chemical ppb vs ppm conversion (500 ppb = 0.5 ppm vs 0.5 ppm OEL -> ratio = 1.0 -> ER = 4, HR = 5 (carcinogen) -> R = 5)
  const benzeneConverted = calculateRealCohraFactorAssessment({
    category: 'chemical',
    agentName: 'بنزن',
    exposures: [{ id: 'e2', category: 'chemical', agentName: 'بنزن', exposureAmount: '500 ppb', oelLimit: '0.5 ppm' }],
  });
  assert.equal(benzeneConverted.levelSource, 'measured');
  assert.equal(benzeneConverted.measuredValue, 0.5);
  assert.equal(benzeneConverted.oel, 0.5);
  assert.equal(benzeneConverted.initialEr, 4);
  assert.equal(benzeneConverted.initialHr, 5);
  assert.equal(benzeneConverted.initialLevelRank, 5);

  // Zero measured without OEL -> unassessed
  const zeroNoOel = calculateRealCohraFactorAssessment({
    category: 'physical',
    agentName: 'صدا',
    exposures: [{ id: 'e3', category: 'physical', agentName: 'صدا', exposureAmount: '0', oelLimit: '' }],
  });
  assert.equal(zeroNoOel.levelSource, 'catalog_default');
  assert.equal(zeroNoOel.initialLevelRank, null);
  assert.equal(zeroNoOel.initialLevelFa, 'ارزیابی‌نشده');

  // Ergonomic / Biological / Psychosocial without manual worksheet -> unassessed with defaults populated
  const ergoUnassessed = calculateRealCohraFactorAssessment({
    category: 'ergonomic',
    agentName: 'برداشتن/حمل بار',
    exposures: [{ id: 'e4', category: 'ergonomic', agentName: 'برداشتن/حمل بار', exposureDurationHours: 2 }],
  });
  assert.equal(ergoUnassessed.levelSource, 'catalog_default');
  assert.equal(ergoUnassessed.initialLevelRank, null);
  assert.equal(ergoUnassessed.initialLevelFa, 'ارزیابی‌نشده');
  assert.equal(ergoUnassessed.initialErDefault, 4);
  assert.equal(ergoUnassessed.initialHrDefault, 4);

  // Manual assessment -> strictly preserved
  const manualErgo = calculateRealCohraFactorAssessment({
    category: 'ergonomic',
    agentName: 'برداشتن/حمل بار',
    savedValues: {
      isManualAssessment: true,
      levelSource: 'manual',
      levelBasis: 'ارزیابی دستی NIOSH در کاربرگ',
      initialER: 5,
      initialHR: 4,
      initialRR: 5,
    },
  });
  assert.equal(manualErgo.levelSource, 'manual');
  assert.equal(manualErgo.initialEr, 5);
  assert.equal(manualErgo.initialHr, 4);
  assert.equal(manualErgo.initialLevelRank, 5);
  assert.equal(manualErgo.initialLevelFa, 'خیلی بالا');
  assert.equal(manualErgo.levelBasis, 'ارزیابی دستی NIOSH در کاربرگ');
});
