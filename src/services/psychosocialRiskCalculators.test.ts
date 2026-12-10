import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  APP_INTERNAL_ALARP_BADGE,
  APP_INTERNAL_MAX_RS_BADGE,
  HSE_COMBINE_INFERRED_BADGE,
  HSE_DIMENSIONS,
  HSE_ITEMS,
  HSE_MIN_RESPONDENTS_INTERNAL_BADGE,
  MATRIX_5X5_FACTORS,
  SEC_10_2_1_CITATION,
  SEC_10_2_4_CITATION,
  TABLE_10_16_CITATION,
  TABLE_10_19_CITATION,
  TABLE_10_4_CITATION,
  TABLE_10_5_CITATION,
  TABLE_14_20_CITATION,
  classifyHseResponseRate,
  classifyTable10_19,
  computePercentileInc,
  convertMatrixScoreToCohraLevel,
  evaluateHseGroup,
  evaluateMatrix5x5Assessment,
  evaluateMatrix5x5Factor,
  generateHseCsvTemplate,
  parseHseRespondentsCsv,
  scoreHseItem,
  type HseLikertRawValue,
  type HseRespondentInput,
} from './psychosocialRiskCalculators.ts';

function buildUniformAnswers(value: HseLikertRawValue): Record<number, HseLikertRawValue> {
  const answers: Record<number, HseLikertRawValue> = {};
  for (let i = 1; i <= 35; i++) {
    answers[i] = value;
  }
  return answers;
}

describe('Psychosocial Book Citations & Verbatim Datasets', () => {
  it('stores exact user-confirmed printed book pages and omits transcriber notes', () => {
    assert.equal(SEC_10_2_1_CITATION.bookPage, 220);
    assert.equal(TABLE_10_4_CITATION.bookPage, 222);
    assert.equal(TABLE_10_5_CITATION.bookPage, 223);
    assert.equal(SEC_10_2_4_CITATION.bookPage, 234);
    assert.equal(TABLE_10_16_CITATION.bookPage, 241);
    assert.equal(TABLE_10_19_CITATION.bookPage, 248);
    assert.equal(TABLE_14_20_CITATION.bookPage, 349);

    const serialized = JSON.stringify([MATRIX_5X5_FACTORS, HSE_DIMENSIONS, HSE_ITEMS]);
    assert.equal(serialized.includes('به اشتباه هشت بعد'), false);
  });

  it('contains exact counts: 8 Matrix 5x5 factors (35 hazard Qs, 38 control Qs) & 35 HSE items across 7 dimensions', () => {
    assert.equal(MATRIX_5X5_FACTORS.length, 8);
    const totalHazQs = MATRIX_5X5_FACTORS.reduce((s, f) => s + f.hazardQuestions.length, 0);
    const totalCtrlQs = MATRIX_5X5_FACTORS.reduce((s, f) => s + f.controlQuestions.length, 0);
    assert.equal(totalHazQs, 35);
    assert.equal(totalCtrlQs, 38);

    assert.equal(HSE_DIMENSIONS.length, 7);
    assert.equal(HSE_ITEMS.length, 35);
    assert.equal(
      HSE_DIMENSIONS.reduce((s, d) => s + d.totalItems, 0),
      35
    );
  });
});

describe('Tab 1: Semi-Quantitative 5x5 Matrix & Table 14-20 COHRA', () => {
  it('classifies Table 10-19 risk ranges and Table 14-20 COHRA levels across all boundaries', () => {
    assert.equal(classifyTable10_19(1)?.riskLevel, 'خیلی مطلوب');
    assert.equal(classifyTable10_19(3)?.colorCode, 'سبز');
    assert.equal(classifyTable10_19(4)?.riskLevel, 'مطلوب');
    assert.equal(classifyTable10_19(9)?.colorCode, 'آبی');
    assert.equal(classifyTable10_19(10)?.riskLevel, 'نامطلوب');
    assert.equal(classifyTable10_19(15)?.colorCode, 'نارنجی');
    assert.equal(classifyTable10_19(16)?.riskLevel, 'خیلی نامطلوب');
    assert.equal(classifyTable10_19(25)?.colorCode, 'قرمز');

    assert.equal(convertMatrixScoreToCohraLevel(1), 'ناچیز');
    assert.equal(convertMatrixScoreToCohraLevel(2), 'پایین');
    assert.equal(convertMatrixScoreToCohraLevel(3), 'پایین');
    assert.equal(convertMatrixScoreToCohraLevel(4), 'متوسط');
    assert.equal(convertMatrixScoreToCohraLevel(9), 'متوسط');
    assert.equal(convertMatrixScoreToCohraLevel(10), 'بالا');
    assert.equal(convertMatrixScoreToCohraLevel(15), 'بالا');
    assert.equal(convertMatrixScoreToCohraLevel(16), 'خیلی بالا');
    assert.equal(convertMatrixScoreToCohraLevel(25), 'خیلی بالا');
  });

  it('keeps checkmark counts purely advisory and evaluates each factor independently', () => {
    const res = evaluateMatrix5x5Factor({
      factorKey: 'demands',
      presentHazardQuestionNumbers: [1, 2, 3, 4, 5, 999],
      missingControlQuestionNumbers: [1, 2, 888],
      severity: 2,
      likelihood: 1,
    });
    assert.equal(res.presentHazardCount, 5);
    assert.equal(res.missingControlCount, 2);
    assert.equal(res.riskScore, 2);
    assert.equal(res.cohraLevel, 'پایین');
    assert.equal(res.alarpMapping.alarpStatus, 'پذیرفتنی');
    assert.equal(res.alarpMapping.mappingBadgeLabel, APP_INTERNAL_ALARP_BADGE);

    const incomplete = evaluateMatrix5x5Factor({
      factorKey: 'external',
      presentHazardQuestionNumbers: [32, 33, 34, 35],
      missingControlQuestionNumbers: [36, 37, 38],
      severity: 4,
      likelihood: null,
    });
    assert.equal(incomplete.isComplete, false);
    assert.equal(incomplete.riskScore, null);
    assert.equal(incomplete.cohraLevel, null);
    assert.equal(incomplete.alarpMapping.alarpStatus, null);
  });

  it('reports separate per-factor results and labels max(SxL) explicitly as internal non-book summary', () => {
    const assessment = evaluateMatrix5x5Assessment([
      {
        factorKey: 'demands',
        presentHazardQuestionNumbers: [1, 3],
        missingControlQuestionNumbers: [1],
        severity: 3,
        likelihood: 3,
      },
      {
        factorKey: 'external',
        presentHazardQuestionNumbers: [34],
        missingControlQuestionNumbers: [37],
        severity: 4,
        likelihood: 3,
      },
    ]);

    assert.equal(assessment.factors.length, 8);
    assert.equal(assessment.evaluatedCount, 2);
    assert.equal(assessment.factors[0].riskScore, 9);
    assert.equal(assessment.factors[0].cohraLevel, 'متوسط');
    assert.equal(assessment.factors[7].riskScore, 12);
    assert.equal(assessment.factors[7].cohraLevel, 'بالا');
    assert.equal(assessment.internalMaxSummary.maxRiskScore, 12);
    assert.equal(assessment.internalMaxSummary.maxCohraLevel, 'بالا');
    assert.equal(assessment.internalMaxSummary.summaryBadgeLabel, APP_INTERNAL_MAX_RS_BADGE);
    assert.equal(assessment.internalMaxSummary.internalAlarpMapping.alarpStatus, 'غیرقابل تحمل');
  });
});

describe('Tab 2: HSE Group Indicator Tool (Sec 10.2.1, Tables 10-2 to 10-5)', () => {
  it('reverses scoring for demands & relationships (12 items) and keeps direct scoring for 23 favorable items', () => {
    // Item 3 belongs to demands (unfavorable): Always(5) => 1, Never(1) => 5
    assert.equal(scoreHseItem(3, 5), 1);
    assert.equal(scoreHseItem(3, 1), 5);
    // Item 14 belongs to relationships (unfavorable): Often(4) => 2
    assert.equal(scoreHseItem(14, 4), 2);
    // Item 2 belongs to control (favorable): Always(5) => 5, Never(1) => 1
    assert.equal(scoreHseItem(2, 5), 5);
    assert.equal(scoreHseItem(2, 1), 1);
    // Invalid / blank values return null
    assert.equal(scoreHseItem(2, null), null);
    assert.equal(scoreHseItem(2, 6), null);
  });

  it('omits dimension score and individual total score when Table 10-4 minimum responses are not met', () => {
    const partialAnswers = buildUniformAnswers(4);
    // Change dimension has items [26, 28, 32] and minRequired = 2. Remove 2 items -> only 1 remains!
    delete partialAnswers[26];
    delete partialAnswers[28];

    const res = evaluateHseGroup({
      respondents: [{ id: 'r1', label: 'نفر ۱', answers: partialAnswers }],
      totalTargetEmployees: 10,
      minRespondents: 2,
    });

    const resp = res.respondents[0];
    assert.equal(resp.dimensionScores.change.answeredCount, 1);
    assert.equal(resp.dimensionScores.change.isValid, false);
    assert.equal(resp.dimensionScores.change.meanScore, null);
    assert.equal(resp.dimensionScores.demands.isValid, true);
    assert.equal(resp.dimensionScores.demands.meanScore, 2); // 6 - 4 = 2
    assert.equal(resp.totalScore, null);
    assert.equal(resp.classificationStatus, 'incomplete_dimensions');
    assert.equal(res.validTotalScoreCount, 0);
  });

  it('supports both mean_of_dimensions (default) and mean_of_items (admin) total score calculation', () => {
    const answers = buildUniformAnswers(5);
    // Favorable items score 5, unfavorable items (demands & relationships) score 6 - 5 = 1
    const resp: HseRespondentInput[] = [{ id: 'r1', answers }];

    const byDims = evaluateHseGroup({
      respondents: resp,
      totalTargetEmployees: 20,
      combinationMethod: 'mean_of_dimensions',
      minRespondents: 10,
    });
    // 5 favorable dims * 5 + 2 unfavorable dims * 1 = 27 / 7 = 3.8571428...
    assert.ok(Math.abs((byDims.respondents[0].totalScore as number) - 27 / 7) < 1e-9);
    assert.equal(byDims.combinationBadgeLabel, HSE_COMBINE_INFERRED_BADGE);

    const byItems = evaluateHseGroup({
      respondents: resp,
      totalTargetEmployees: 20,
      combinationMethod: 'mean_of_items',
      minRespondents: 10,
    });
    // 23 favorable items * 5 + 12 unfavorable items * 1 = 127 / 35 = 3.6285714...
    assert.ok(Math.abs((byItems.respondents[0].totalScore as number) - 127 / 35) < 1e-9);
  });

  it('computes exact Excel PERCENTILE.INC cutoffs and flags exact P20/P50/P80 hits as unverified boundary', () => {
    // 11 scores [1..11]:
    // P20: 0.20 * 10 = index 2 -> value 3
    // P50: 0.50 * 10 = index 5 -> value 6
    // P80: 0.80 * 10 = index 8 -> value 9
    const sample = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
    assert.equal(computePercentileInc(sample, 0.2), 3);
    assert.equal(computePercentileInc(sample, 0.5), 6);
    assert.equal(computePercentileInc(sample, 0.8), 9);

    // Non-integer index check: 10 scores [1..10], P20 = 0.2 * 9 = 1.8 -> 2 + 0.8*(3-2) = 2.8
    assert.ok(Math.abs((computePercentileInc([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.2) as number) - 2.8) < 1e-9);
  });

  it('blocks Table 10-5 risk issuance below minRespondents (default 10 & N=1), and issues distribution + ambiguity flags at N>=10', () => {
    const makeRespWithUniform = (id: string, val: HseLikertRawValue, tweakItem2?: HseLikertRawValue): HseRespondentInput => {
      const a = buildUniformAnswers(val);
      if (tweakItem2 !== undefined) a[2] = tweakItem2;
      return { id, label: id, answers: a };
    };

    // N = 1 -> never issues risk levels
    const single = evaluateHseGroup({
      respondents: [makeRespWithUniform('single', 3)],
      totalTargetEmployees: 25,
    });
    assert.equal(single.canIssueRiskLevels, false);
    assert.equal(single.cutoffs.p50, null);
    assert.equal(single.respondents[0].classificationStatus, 'not_issued_insufficient_sample');
    assert.equal(single.respondents[0].riskLevel, null);
    assert.equal(single.minRespondentsBadgeLabel, HSE_MIN_RESPONDENTS_INTERNAL_BADGE);

    // N = 11 -> builds distinct scores so P20, P50, P80 fall strictly on respondents 2, 5, 8!
    // Use item 2 (control, favorable) tweak or varying responses so we get 11 distinct ordered scores:
    const eleven: HseRespondentInput[] = Array.from({ length: 11 }, (_, idx) => {
      // Base 3 across all items (3.000), adjust favorable items progressively so scores increase monotonically
      const a = buildUniformAnswers(3);
      // Control items: 2, 10, 15, 19, 25, 30. Set first k of [2, 10, 15, 19, 25, 30, 8, 23, 29, 33] to 5 and item 1 to 1 if idx=0
      const boostItems = [2, 10, 15, 19, 25, 30, 8, 23, 29, 33];
      for (let b = 0; b < idx; b++) {
        a[boostItems[b]] = 5;
      }
      return { id: `n-${idx + 1}`, label: `کاربر ${idx + 1}`, answers: a };
    });

    const groupRes = evaluateHseGroup({
      respondents: eleven,
      totalTargetEmployees: 12,
      minRespondents: 10,
    });

    assert.equal(groupRes.canIssueRiskLevels, true);
    assert.ok(groupRes.cutoffs.p20 !== null);
    assert.ok(groupRes.cutoffs.p50 !== null);
    assert.ok(groupRes.cutoffs.p80 !== null);
    // Index 0 & 1 < P20 => خیلی نامطلوب
    assert.equal(groupRes.respondents[0].riskLevel, 'خیلی نامطلوب');
    assert.equal(groupRes.respondents[0].alarpMapping.alarpStatus, 'غیرقابل تحمل');
    // Index 2 === P20 => unverified_boundary!
    assert.equal(groupRes.respondents[2].classificationStatus, 'unverified_boundary');
    assert.equal(groupRes.respondents[2].matchedBoundaryCutoff, 'P20');
    assert.equal(groupRes.respondents[2].alarpMapping.alarpStatus, null);
    // Index 3 & 4 > P20 & < P50 => نامطلوب
    assert.equal(groupRes.respondents[3].riskLevel, 'نامطلوب');
    assert.equal(groupRes.respondents[3].alarpMapping.alarpStatus, 'محدوده ALARP');
    // Index 5 === P50 => unverified_boundary!
    assert.equal(groupRes.respondents[5].classificationStatus, 'unverified_boundary');
    assert.equal(groupRes.respondents[5].matchedBoundaryCutoff, 'P50');
    // Index 6 & 7 > P50 & < P80 => مطلوب
    assert.equal(groupRes.respondents[6].riskLevel, 'مطلوب');
    assert.equal(groupRes.respondents[6].alarpMapping.alarpStatus, 'قابل تحمل');
    // Index 8 === P80 => unverified_boundary!
    assert.equal(groupRes.respondents[8].classificationStatus, 'unverified_boundary');
    assert.equal(groupRes.respondents[8].matchedBoundaryCutoff, 'P80');
    // Index 9 & 10 > P80 => خیلی مطلوب
    assert.equal(groupRes.respondents[9].riskLevel, 'خیلی مطلوب');
    assert.equal(groupRes.respondents[9].alarpMapping.alarpStatus, 'پذیرفتنی');

    assert.equal(groupRes.responseRate.status, 'very_good_above_80');
  });

  it('classifies response rate thresholds strictly according to book rules', () => {
    assert.equal(classifyHseResponseRate(4, 10).status, 'warning_below_50');
    assert.equal(classifyHseResponseRate(4, 10).isRepresentativeWarning, true);
    assert.equal(classifyHseResponseRate(5, 10).status, 'boundary_50');
    assert.equal(classifyHseResponseRate(55, 100).status, 'acceptable_50_60');
    assert.equal(classifyHseResponseRate(65, 100).status, 'desirable_60_70');
    assert.equal(classifyHseResponseRate(75, 100).status, 'good_70_80');
    assert.equal(classifyHseResponseRate(85, 100).status, 'very_good_above_80');
    assert.equal(classifyHseResponseRate(12, 10).status, 'invalid_total');
  });

  it('parses CSV respondents supporting both numeric 1..5 and Persian Likert labels plus missing values', () => {
    const template = generateHseCsvTemplate();
    const parsedTemplate = parseHseRespondentsCsv(template);
    assert.equal(parsedTemplate.errors.length, 0);
    assert.equal(parsedTemplate.respondents.length, 1);

    const header = ['نام_یا_شناسه', ...Array.from({ length: 35 }, (_, i) => `Q${i + 1}`)].join(',');
    const cells = [
      'احمدی',
      'همواره',
      'اغلب',
      'بعضی اوقات',
      'گاهی',
      'به ندرت',
      'هرگز',
      '',
      ...Array.from({ length: 28 }, () => '4'),
    ].join(',');
    const parsedCustom = parseHseRespondentsCsv(`${header}\n${cells}`);
    assert.equal(parsedCustom.errors.length, 0);
    assert.equal(parsedCustom.respondents[0].label, 'احمدی');
    assert.equal(parsedCustom.respondents[0].answers[1], 5);
    assert.equal(parsedCustom.respondents[0].answers[2], 4);
    assert.equal(parsedCustom.respondents[0].answers[3], 3);
    assert.equal(parsedCustom.respondents[0].answers[4], 3);
    assert.equal(parsedCustom.respondents[0].answers[5], 2);
    assert.equal(parsedCustom.respondents[0].answers[6], 1);
    assert.equal(parsedCustom.respondents[0].answers[7], null);
  });
});
