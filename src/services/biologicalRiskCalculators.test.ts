import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BR_CLAMP_UNVERIFIED_LABEL,
  BR_ROUNDING_UNVERIFIED_LABEL,
  CH7_INTRO_CITATION,
  CSA_LEVEL_ZERO_COHRA_UNVERIFIED_LABEL,
  CSA_WHEEL_UNVERIFIED_LABEL,
  SCENARIO_RISK_MATRIX,
  SEC_7_2_3_4_CITATION,
  SEC_7_2_CITATION,
  SEC_7_3_1_CITATION,
  SEC_7_3_2_CITATION,
  SEC_7_4_CITATION,
  TABLE_14_19_BIOLOGICAL,
  TABLE_14_19_CITATION,
  TABLE_7_1_RISK_GROUPS,
  TABLE_7_2_AGENTS,
  TABLE_7_3_LIKELIHOOD,
  TABLE_7_4_SEVERITY,
  TABLE_7_5_LAB_EXAMPLE,
  TABLE_7_6_DECISIONS,
  TABLE_7_7_CITATION,
  TABLE_7_7_WATER_PLANT_CASES,
  TABLE_CSA_2_3_7,
  evaluateCsaControlBanding,
  evaluateExposureApproach,
  evaluateScenarioApproach,
  mapBioCohraToInternalAlarp,
} from './biologicalRiskCalculators.ts';

describe('Biological Risk Book Citations & Verbatim Datasets (Ch. 7 & Table 14-19)', () => {
  it('uses exact Chapter 7 and Table 14-19 page citations (never Chapter 13)', () => {
    assert.equal(CH7_INTRO_CITATION.chapter, 7);
    assert.equal(CH7_INTRO_CITATION.bookPage, 149);
    assert.equal(SEC_7_2_CITATION.bookPage, 151);
    assert.equal(SEC_7_2_3_4_CITATION.bookPage, 155);
    assert.equal(SEC_7_3_1_CITATION.bookPage, 157);
    assert.equal(SEC_7_3_2_CITATION.bookPage, 162);
    assert.equal(SEC_7_4_CITATION.bookPage, 164);
    assert.equal(TABLE_7_7_CITATION.bookPage, 165);
    assert.equal(TABLE_14_19_CITATION.chapter, 14);
    assert.equal(TABLE_14_19_CITATION.bookPage, 348);
  });

  it('contains all 29 valid agents from Table 7-2 without empty dash rows or CFU/L units', () => {
    assert.equal(TABLE_7_1_RISK_GROUPS.length, 4);
    assert.equal(TABLE_7_2_AGENTS.length, 29);

    const legionella = TABLE_7_2_AGENTS.find((a) => a.key === 'legionella');
    assert.ok(legionella);
    assert.equal(legionella.name, 'لژیونلا');
    assert.equal(legionella.hazardRating, 2);

    const covid = TABLE_7_2_AGENTS.find((a) => a.key === 'covid_19');
    assert.ok(covid);
    assert.equal(covid.name, 'کووید-۱۹');
    assert.equal(covid.hazardRating, 3);

    const serialized = JSON.stringify([
      TABLE_7_1_RISK_GROUPS,
      TABLE_7_2_AGENTS,
      TABLE_7_3_LIKELIHOOD,
      TABLE_7_4_SEVERITY,
      TABLE_7_6_DECISIONS,
      TABLE_CSA_2_3_7,
      TABLE_14_19_BIOLOGICAL,
    ]);
    assert.equal(serialized.includes('CFU/L'), false);
    assert.equal(serialized.includes('بایوساید'), false);
    assert.equal(TABLE_7_2_AGENTS.some((a) => a.name.trim() === '—'), false);
  });
});

describe('Tab 1: Exposure-Based Approach (Formulas 7-1 & 7-2, p. 155)', () => {
  it('matches the book worked example (Legionella HR=2, 3000 CFU/m³, RL=1000 -> ER=3, BR≈2.45 -> 3 متوسط)', () => {
    const res = evaluateExposureApproach({
      agentName: 'لژیونلا',
      hr: 2,
      measuredCfuM3: 3000,
      recommendedLimitCfuM3: 1000,
    });

    assert.equal(res.status, 'evaluated');
    assert.equal(res.er, 3);
    assert.ok(res.brRaw !== null);
    assert.ok(Math.abs(res.brRaw - Math.sqrt(6)) < 1e-12);
    assert.equal(res.brRaw.toFixed(2), '2.45');
    assert.equal(res.wasClamped, false);
    assert.equal(res.brRoundedUp, 3);
    assert.equal(res.cohraLevel, 'متوسط');
    assert.equal(res.suggestedAlarp, 'محدوده ALARP');
    assert.ok(res.unverifiedNotes.includes(BR_ROUNDING_UNVERIFIED_LABEL));
  });

  it('requires explicit RL without defaulting to 1000 when RL is empty', () => {
    const res = evaluateExposureApproach({
      agentName: 'لژیونلا',
      hr: 2,
      measuredCfuM3: 3000,
      recommendedLimitCfuM3: null,
    });
    assert.equal(res.status, 'incomplete');
    assert.equal(res.brRaw, null);
    assert.equal(res.cohraLevel, null);
  });

  it('clamps out-of-range BR to [1, 5] and attaches explicit unverified clamp label', () => {
    const low = evaluateExposureApproach({
      agentName: 'لژیونلا',
      hr: 2,
      measuredCfuM3: 100,
      recommendedLimitCfuM3: 1000,
    });
    assert.equal(low.status, 'evaluated');
    assert.ok(low.brRaw !== null && low.brRaw < 1);
    assert.equal(low.wasClamped, true);
    assert.equal(low.clampDirection, 'below_1');
    assert.equal(low.brClamped, 1);
    assert.equal(low.brRoundedUp, 1);
    assert.equal(low.cohraLevel, 'ناچیز');
    assert.ok(low.unverifiedNotes.includes(BR_CLAMP_UNVERIFIED_LABEL));

    const high = evaluateExposureApproach({
      agentName: 'آبله',
      hr: 4,
      measuredCfuM3: 10000,
      recommendedLimitCfuM3: 500,
    });
    assert.equal(high.status, 'evaluated');
    assert.ok(high.brRaw !== null && high.brRaw > 5);
    assert.equal(high.wasClamped, true);
    assert.equal(high.clampDirection, 'above_5');
    assert.equal(high.brClamped, 5);
    assert.equal(high.brRoundedUp, 5);
    assert.equal(high.cohraLevel, 'خیلی بالا');
    assert.equal(high.suggestedAlarp, 'غیرقابل تحمل');
    assert.ok(high.unverifiedNotes.includes(BR_CLAMP_UNVERIFIED_LABEL));
  });
});

describe('Tab 2: Scenario-Based Approach (Tables 7-3..7-7, pp. 157-165)', () => {
  it('verifies all 10 rows of Table 7-7 (Water Treatment Plant Covid-19 example, p. 165)', () => {
    assert.equal(TABLE_7_7_WATER_PLANT_CASES.length, 10);
    for (const row of TABLE_7_7_WATER_PLANT_CASES) {
      const res = evaluateScenarioApproach({
        likelihood: row.likelihoodLevel,
        severity: row.severityLevel,
      });
      assert.equal(res.status, 'evaluated');
      assert.equal(res.matrixRiskLevel, row.expectedMatrixRisk, `Mismatch for ${row.area}`);
      assert.equal(res.cohraLevel, row.expectedMatrixRisk);
    }
  });

  it('verifies Table 7-5 lab homogenization context and extreme matrix corners with lexical Table 14-19 flags', () => {
    assert.equal(TABLE_7_5_LAB_EXAMPLE.bookRiskLevel, 'متوسط تا زیاد');
    assert.equal(SCENARIO_RISK_MATRIX[5][5], 'بسیار بالا');

    const negligible = evaluateScenarioApproach({ likelihood: 1, severity: 1 });
    assert.equal(negligible.matrixRiskLevel, 'ناچیز');
    assert.equal(negligible.cohraLevel, 'ناچیز');
    assert.equal(negligible.cohraLexicalAdaptationUsed, true);
    assert.equal(negligible.suggestedAlarp, 'پذیرفتنی');

    const veryHigh = evaluateScenarioApproach({ likelihood: 5, severity: 5 });
    assert.equal(veryHigh.matrixRiskLevel, 'بسیار بالا');
    assert.equal(veryHigh.cohraLevel, 'خیلی بالا');
    assert.equal(veryHigh.cohraLexicalAdaptationUsed, true);
    assert.equal(veryHigh.suggestedAlarp, 'غیرقابل تحمل');
  });
});

describe('Tab 3: CSA Control Banding (Sec 7.3.2, p. 162 & Table 14-19, p. 348)', () => {
  it('does NOT guess combined (R, G, C) output when figure wheel level is not explicitly read', () => {
    const res = evaluateCsaControlBanding({
      riskGroupR: 3,
      bioaerosolRateG: 2,
      controlLevelC: 1,
      manualWheelLevel: null,
    });
    assert.equal(res.status, 'unverified_combination');
    assert.equal(res.wheelStatusLabel, 'تأییدنشده');
    assert.equal(res.cohraLevel, null);
    assert.equal(res.cohraDisplayLabel, 'تأییدنشده');
    assert.equal(res.suggestedAlarp, null);
    assert.equal(res.unverifiedReason, CSA_WHEEL_UNVERIFIED_LABEL);
  });

  it('keeps level 0 COHRA mapping unverified because Table 14-19 has "—" for ناچیز', () => {
    const res = evaluateCsaControlBanding({
      riskGroupR: 1,
      bioaerosolRateG: 1,
      controlLevelC: 4,
      manualWheelLevel: 0,
    });
    assert.equal(res.status, 'unverified_cohra_level_0');
    assert.equal(res.cohraLevel, null);
    assert.equal(res.cohraDisplayLabel, 'تأییدنشده');
    assert.equal(res.suggestedAlarp, null);
    assert.equal(res.unverifiedReason, CSA_LEVEL_ZERO_COHRA_UNVERIFIED_LABEL);
  });

  it('maps manual wheel levels 1..4 to Table 14-19 COHRA and internal ALARP', () => {
    const expected: Array<[1 | 2 | 3 | 4, string, string]> = [
      [1, 'پایین', 'پذیرفتنی'],
      [2, 'متوسط', 'محدوده ALARP'],
      [3, 'بالا', 'غیرقابل تحمل'],
      [4, 'خیلی بالا', 'غیرقابل تحمل'],
    ];
    for (const [lvl, cohra, alarp] of expected) {
      const res = evaluateCsaControlBanding({
        riskGroupR: 2,
        bioaerosolRateG: 2,
        controlLevelC: 2,
        manualWheelLevel: lvl,
      });
      assert.equal(res.status, 'mapped_from_wheel');
      assert.equal(res.cohraLevel, cohra);
      assert.equal(res.suggestedAlarp, alarp);
    }
  });
});

describe('Internal ALARP mapping', () => {
  it('maps COHRA levels to internal ALARP and returns null for null COHRA', () => {
    assert.equal(mapBioCohraToInternalAlarp('ناچیز'), 'پذیرفتنی');
    assert.equal(mapBioCohraToInternalAlarp('پایین'), 'پذیرفتنی');
    assert.equal(mapBioCohraToInternalAlarp('متوسط'), 'محدوده ALARP');
    assert.equal(mapBioCohraToInternalAlarp('بالا'), 'غیرقابل تحمل');
    assert.equal(mapBioCohraToInternalAlarp('خیلی بالا'), 'غیرقابل تحمل');
    assert.equal(mapBioCohraToInternalAlarp(null), null);
  });
});
