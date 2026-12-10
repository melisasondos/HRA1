import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MDOSH_RR_THRESHOLDS,
  DEFAULT_TOXICITY_REFERENCES,
  calculateCoshhControlBand,
  calculateMdoshInhalationHr,
  calculateMdoshInhalationRisk,
  calculateQuantitativeChemicalRisk,
  convertConcentration,
  evaluateMdoshQuantCumulativeEr,
  resolveCoshhHazardBandFromPhrases,
} from './chemicalRiskCalculators';

// =============================================================================
// UNIT CONVERSIONS
// =============================================================================

test('convertConcentration: ug/m3 <-> mg/m3 exact factor 1000 (Ch 5 Example 5-2)', () => {
  const toMg = convertConcentration(150, 'ug/m3', 'mg/m3');
  assert.equal(toMg.value, 0.15);

  const toUg = convertConcentration(0.15, 'mg/m3', 'ug/m3');
  assert.equal(toUg.value, 150);
});

test('convertConcentration: ppm requires molar mass and converts cleanly', () => {
  const missingMw = convertConcentration(1, 'ppm', 'mg/m3');
  assert.equal(missingMw.value, null);
  assert.ok(missingMw.error);

  // Benzene MW = 78.11 g/mol at 25C, 1 atm -> 1 ppm ≈ 3.193 mg/m3 = 3193 ug/m3
  const benzene = convertConcentration(1, 'ppm', 'ug/m3', { molarMassGPerMol: 78.11 });
  assert.ok(benzene.value !== null);
  assert.ok(Math.abs(benzene.value - 3192.6) < 5);

  const roundTrip = convertConcentration(benzene.value!, 'ug/m3', 'ppm', { molarMassGPerMol: 78.11 });
  assert.ok(roundTrip.value !== null);
  assert.ok(Math.abs(roundTrip.value - 1) < 1e-9);
});

// =============================================================================
// CHAPTER 5: QUANTITATIVE RISK ASSESSMENT (EPA / RAIS)
// =============================================================================

test('Chapter 5 Example 5-1: Benzene + Ethylbenzene Outdoor Carcinogenic Risk (Eq 5-1, 5-3, 5-4)', () => {
  const res = calculateQuantitativeChemicalRisk(
    {
      scenario: 'outdoor',
      efDaysPerYear: 225,
      edYears: 25,
      etHoursPerDay: 4,
      ltYears: 70,
    },
    [
      {
        id: 'benz',
        chemicalName: 'بنزن (Benzene)',
        concentration: 100,
        concentrationUnit: 'ug/m3',
        iurPerUgM3: 7.8e-6,
        iurVerification: 'verified_book',
        rfcMgM3: null,
        targetOrgan: 'خون / مغز استخوان',
      },
      {
        id: 'ethbenz',
        chemicalName: 'اتیل‌بنزن (Ethylbenzene)',
        concentration: 200,
        concentrationUnit: 'ug/m3',
        iurPerUgM3: 2.5e-6,
        iurVerification: 'verified_book',
        rfcMgM3: null,
        targetOrgan: 'کبد / کلیه / شنوایی',
      },
    ]
  );

  const benz = res.substances[0];
  const eth = res.substances[1];

  // Book Example 5-1: CDI(Benzene) = 3.67 ug/m3, CDI(Ethylbenzene) = 7.34 ug/m3
  assert.ok(benz.cdiCarcinogenicUgM3 !== null);
  assert.ok(Math.abs(benz.cdiCarcinogenicUgM3 - 3.669276) < 0.01);
  assert.ok(eth.cdiCarcinogenicUgM3 !== null);
  assert.ok(Math.abs(eth.cdiCarcinogenicUgM3 - 7.33855) < 0.01);

  // Risk(Benzene) ≈ 2.86e-5, Risk(Ethylbenzene) ≈ 1.83e-5, Total ≈ 4.70e-5
  assert.ok(benz.inhalationCancerRisk !== null);
  assert.ok(Math.abs(benz.inhalationCancerRisk - 2.862e-5) < 1e-7);
  assert.ok(eth.inhalationCancerRisk !== null);
  assert.ok(Math.abs(eth.inhalationCancerRisk - 1.835e-5) < 1e-7);

  assert.ok(res.totalCancerRisk !== null);
  assert.ok(Math.abs(res.totalCancerRisk - 4.697e-5) < 1e-7);
  assert.equal(res.cancerRiskBand, 'caution');
});

test('Chapter 5 Eq 5-5 & 5-7 formula verification with ET=8 (Acetonitrile RfC = 6e-2 mg/m3)', () => {
  const res = calculateQuantitativeChemicalRisk(
    {
      scenario: 'indoor',
      efDaysPerYear: 250,
      edYears: 25,
      etHoursPerDay: 8,
      ltYears: 70,
    },
    [
      {
        id: 'acn',
        chemicalName: 'استونیتریل (Acetonitrile)',
        concentration: 150,
        concentrationUnit: 'ug/m3', // converted to 0.15 mg/m3
        iurPerUgM3: null,
        rfcMgM3: 6e-2,
        rfcVerification: 'verified_book',
        targetOrgan: 'سیستمیک',
      },
    ]
  );

  const acn = res.substances[0];
  assert.equal(acn.cMgM3, 0.15);
  assert.ok(acn.cdiNonCarcinogenicMgM3 !== null);
  // (0.15 * 250 * 25 * (8/24)) / (25 * 365) = 0.034246... ≈ 3.42e-2
  assert.ok(Math.abs(acn.cdiNonCarcinogenicMgM3 - 3.42465e-2) < 1e-4);
  assert.ok(acn.inhalationHq !== null);
  assert.ok(Math.abs(acn.inhalationHq - 0.5707) < 0.01);
  assert.equal(res.nonCancerStatus, 'acceptable');
});

test.skip(
  'معلق تا بررسی کتاب — مثال ۵-۲: در صورت مسئله ET=3 ساعت است ولی نتیجه کتاب (CDI=3.42e-2 و HQ=0.57) فقط با ET=8 به دست می‌آید (با ET=3 مقدار CDI=1.28e-2 و HQ=0.21 می‌شود)',
  () => {
    const res = calculateQuantitativeChemicalRisk(
      { scenario: 'indoor', efDaysPerYear: 250, edYears: 25, etHoursPerDay: 3, ltYears: 70 },
      [
        {
          id: 'acn',
          chemicalName: 'استونیتریل',
          concentration: 150,
          concentrationUnit: 'ug/m3',
          iurPerUgM3: null,
          rfcMgM3: 6e-2,
          targetOrgan: 'سیستمیک',
        },
      ]
    );
    assert.ok(Math.abs((res.substances[0].inhalationHq ?? 0) - 0.57) < 0.01);
  }
);

test('Chapter 5 HI groups only chemicals sharing the same specified target organ', () => {
  const res = calculateQuantitativeChemicalRisk(
    { scenario: 'indoor', efDaysPerYear: 250, edYears: 25, etHoursPerDay: 8, ltYears: 70 },
    [
      { id: 'a', chemicalName: 'ماده ۱', concentration: 1, concentrationUnit: 'mg/m3', iurPerUgM3: null, rfcMgM3: 1, targetOrgan: 'کبد' },
      { id: 'b', chemicalName: 'ماده ۲', concentration: 2, concentrationUnit: 'mg/m3', iurPerUgM3: null, rfcMgM3: 1, targetOrgan: 'کبد' },
      { id: 'c', chemicalName: 'ماده ۳', concentration: 3, concentrationUnit: 'mg/m3', iurPerUgM3: null, rfcMgM3: 1, targetOrgan: 'کلیه' },
      { id: 'd', chemicalName: 'ماده ۴', concentration: 4, concentrationUnit: 'mg/m3', iurPerUgM3: null, rfcMgM3: 1, targetOrgan: '' },
    ]
  );

  const liverGroup = res.targetOrganHiGroups.find((g) => g.targetOrgan === 'کبد');
  const kidneyGroup = res.targetOrganHiGroups.find((g) => g.targetOrgan === 'کلیه');
  const unspecGroup = res.targetOrganHiGroups.find((g) => !g.isOrganSpecified);

  assert.ok(liverGroup && kidneyGroup && unspecGroup);
  assert.deepEqual(liverGroup.substanceNames, ['ماده ۱', 'ماده ۲']);
  assert.deepEqual(kidneyGroup.substanceNames, ['ماده ۳']);
  assert.ok(liverGroup.hi < kidneyGroup.hi + liverGroup.hi);
  assert.ok(Math.abs(liverGroup.hi - (res.substances[0].inhalationHq! + res.substances[1].inhalationHq!)) < 1e-9);
});

test('Chapter 5 default toxicity library keeps only the 3 book examples verified', () => {
  const verified = DEFAULT_TOXICITY_REFERENCES.filter((t) => t.verificationStatus === 'verified_book');
  assert.equal(verified.length, 3);
  const others = DEFAULT_TOXICITY_REFERENCES.filter((t) => t.verificationStatus !== 'verified_book');
  for (const item of others) {
    assert.equal(item.iurPerUgM3, null);
    assert.equal(item.rfcMgM3, null);
    assert.equal(item.verificationStatus, 'unverified');
  }
});

// =============================================================================
// CHAPTER 3: MDOSH MALAYSIA SEMI-QUANTITATIVE
// =============================================================================

test('Chapter 3 Example 1: Potassium Cyanide inhalation HR = 5', () => {
  // Acute inhalation cat 2 (H330 lower_1B_2 -> 4), STOT-SE cat 1 (H370 -> 5), STOT-RE cat 1 (H372 -> 4)
  const hrRes = calculateMdoshInhalationHr({
    hCodes: [
      { hCode: 'H330', ghsCategory: 'lower_1B_2' },
      { hCode: 'H370' },
      { hCode: 'H372' },
    ],
  });
  assert.equal(hrRes.hr, 5);
});

test('Chapter 3 Example 2 & Table 3-3: Solvent AB (R48/20, R36/37/38, R43) -> HR = 3', () => {
  const hrRes = calculateMdoshInhalationHr({
    hCodes: [],
    rPhrases: [
      { rPhrase: 'R48/20' },
      { rPhrase: 'R36/37/38' },
      { rPhrase: 'R43' },
    ],
  });
  assert.equal(hrRes.hr, 3);
  assert.equal(hrRes.unmappedEntries.length, 0);
});

test('Chapter 3 Example 3 & Table 3-4: Diquat (LC50 = 0.64 mg/L dust/mist + H334 + H372 + H335) -> HR = 4', () => {
  const hrRes = calculateMdoshInhalationHr({
    hCodes: [
      { hCode: 'H334' }, // respiratory sensitizer cat 1 -> 4
      { hCode: 'H372' }, // STOT-RE cat 1 -> 4
      { hCode: 'H335' }, // STOT-SE cat 3 -> 2
    ],
    lc50: { value: 0.64, medium: 'dust_mist_mg_L' }, // 0.5 < 0.64 <= 1.0 -> 3
  });
  assert.equal(hrRes.hr, 4);
});

test('Chapter 3 ambiguous H-code defaults conservatively to higher class (HR=5) when unspecified', () => {
  const unspec = calculateMdoshInhalationHr({ hCodes: [{ hCode: 'H350', ghsCategory: 'unspecified' }] });
  assert.equal(unspec.hr, 5);
  const cat1B = calculateMdoshInhalationHr({ hCodes: [{ hCode: 'H350', ghsCategory: 'lower_1B_2' }] });
  assert.equal(cat1B.hr, 4);
});

test('Chapter 3 Eq 3-1 & Table 3-6: Cumulative CEI example (Toluene + MEK = 1.1 -> ER = 5)', () => {
  const cum = evaluateMdoshQuantCumulativeEr([
    { name: 'تولوئن', twa: 50, oel: 100 },
    { name: 'متیل اتیل کتون', twa: 120, oel: 200 },
  ]);
  assert.ok(cum.cei !== null && Math.abs(cum.cei - 1.1) < 1e-9);
  assert.equal(cum.er, 5);
});

test('Chapter 3 Tables 3-17 & 3-18: RR stays numeric without invented cutoffs; priority follows Table 3-18', () => {
  // 1) When RR boundary is unconfigured and user hasn't picked a band -> actionPriority is null
  const noBoundary = calculateMdoshInhalationRisk({
    hrMode: 'derived',
    hrInput: { hCodes: [{ hCode: 'H373' }] }, // HR = 3
    erMode: 'quantitative_single',
    quantSingle: { measuredX: 60, oel: 100 }, // 0.5 <= 0.6 < 0.75 -> ER = 3
    controlAdequacy: 'inadequate',
    userRiskLevelSelection: 'unset',
    orgThresholds: DEFAULT_MDOSH_RR_THRESHOLDS,
  });
  assert.equal(noBoundary.hr, 3);
  assert.equal(noBoundary.er, 3);
  assert.equal(noBoundary.rr, 9);
  assert.equal(noBoundary.effectiveRiskLevel, 'unset');
  assert.equal(noBoundary.actionPriority, null);

  // 2) When HR or ER is unset -> Table 3-18 sets actionPriority = 1
  const unsetHr = calculateMdoshInhalationRisk({
    hrMode: 'manual_unset',
    hrInput: { hCodes: [] },
    erMode: 'quantitative_single',
    quantSingle: { measuredX: 60, oel: 100 },
    controlAdequacy: 'adequate',
    userRiskLevelSelection: 'unset',
    orgThresholds: DEFAULT_MDOSH_RR_THRESHOLDS,
  });
  assert.equal(unsetHr.actionPriority, 1);

  // 3) Adequate controls -> Priority 3 regardless of high/medium/low band
  const adequateHigh = calculateMdoshInhalationRisk({
    hrMode: 'derived',
    hrInput: { hCodes: [{ hCode: 'H370' }] }, // HR=5
    erMode: 'quantitative_single',
    quantSingle: { measuredX: 120, oel: 100 }, // ER=5
    controlAdequacy: 'adequate',
    userRiskLevelSelection: 'بالا',
    orgThresholds: DEFAULT_MDOSH_RR_THRESHOLDS,
  });
  assert.equal(adequateHigh.rr, 25);
  assert.equal(adequateHigh.actionPriority, 3);

  // 4) Org-defined threshold classifies RR=9 -> متوسط + inadequate -> Priority 2
  const orgDefined = calculateMdoshInhalationRisk({
    hrMode: 'derived',
    hrInput: { hCodes: [{ hCode: 'H373' }] },
    erMode: 'quantitative_single',
    quantSingle: { measuredX: 60, oel: 100 },
    controlAdequacy: 'inadequate',
    userRiskLevelSelection: 'unset',
    orgThresholds: { configured: true, lowMax: 4, mediumMax: 12 },
  });
  assert.equal(orgDefined.effectiveRiskLevel, 'متوسط');
  assert.equal(orgDefined.actionPriority, 2);
});

// =============================================================================
// CHAPTER 4: COSHH ESSENTIALS CONTROL BANDING
// =============================================================================

test('Chapter 4 ambiguous/unmapped R-phrases (e.g. R48 alone) do not guess and require manual selection', () => {
  const ambig = resolveCoshhHazardBandFromPhrases({ rPhrases: ['R48', 'R22'] });
  assert.equal(ambig.resolvedBand, null);
  assert.equal(ambig.requiresManualSelection, true);
});

test('Chapter 4 Table 4-6: Waterlox satin finish -> Band C, Low volatility, Medium scale => Control Approach 2', () => {
  const res = calculateCoshhControlBand({
    chemicalName: 'براق‌کننده ساتن Waterlox',
    exclusions: [],
    hazardInputMode: 'r_phrase_auto',
    rPhrases: ['R22', 'R36/37/38', 'R48', 'R65', 'R67'],
    manualHazardBand: 'C', // from MSDS/R48 per book Table 4-6
    physicalState: 'liquid',
    scaleOfUse: 'متوسط', // 1.5 L * 6/day
    liquidTemperatureMode: 'above_room_temp', // book used Fig 4-3 for 105-199°C @ 25°C -> پایین
    manualVolatilityAboveRoom: 'پایین',
  });
  assert.equal(res.hazardBand, 'C');
  assert.equal(res.releaseLevel, 'پایین');
  assert.equal(res.controlApproach, 2);
});

test('Chapter 4 Table 4-7: Nano silver oxide powder -> Band C (MSDS), Dry powder, Medium scale => Control Approach 3', () => {
  const res = calculateCoshhControlBand({
    chemicalName: 'پودر اکسید نقره نانو (۲۰-۸ نانومتر)',
    exclusions: [],
    hazardInputMode: 'direct_band',
    rPhrases: [],
    manualHazardBand: 'C',
    physicalState: 'solid',
    solidDustiness: 'متوسط',
    scaleOfUse: 'متوسط', // 1 kg * 6 reactors
    liquidTemperatureMode: 'room_temp',
  });
  assert.equal(res.hazardBand, 'C');
  assert.equal(res.controlApproach, 3);
});

test('Chapter 4 Table 4-4: Hazard bands E and S always require Control Approach 4', () => {
  const resE = calculateCoshhControlBand({
    chemicalName: 'ماده سرطان‌زا',
    exclusions: [],
    hazardInputMode: 'r_phrase_auto',
    rPhrases: ['R45'],
    physicalState: 'liquid',
    scaleOfUse: 'کم',
    liquidTemperatureMode: 'room_temp',
    boilingPointC: 200,
  });
  assert.equal(resE.hazardBand, 'E');
  assert.equal(resE.controlApproach, 4);
});
