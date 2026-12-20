import test from 'node:test';
import assert from 'node:assert/strict';
import {
  classifyHighRiskOelGroup,
  classifyOelSuspect,
  classifyUnassessedBucket,
  detectConflictingOelAgentKeys,
} from './oelSuspectClassifier.ts';
import {
  computeOrgSummaryPercentages,
  computeOrgSummaryTotals,
  type OrgSummaryComplexRowDto,
} from './orgSummaryService.ts';

test('classifyOelSuspect flags NH3, amines, HCl, H2S ug, and version conflicts accurately', () => {
  const sampleRows = [
    { factorName: 'بنزن', oel: 0.02 },
    { factorName: 'بنزن', oel: 0.5 },
    { factorName: 'استایرن', oel: 10 },
    { factorName: 'استایرن', oel: 20 },
    { factorName: 'اتیلن', oel: 1 },
    { factorName: 'اتیلن', oel: 200 },
    { factorName: 'اتیلن دی کلراید', oel: 5 },
    { factorName: 'اتیلن دی کلراید', oel: 10 },
    { factorName: 'کلر', oel: 0.1 },
  ];
  const conflicts = detectConflictingOelAgentKeys(sampleRows);

  assert.equal(conflicts.has('benzene'), true);
  assert.equal(conflicts.has('styrene'), true);
  assert.equal(conflicts.has('ethylene'), true);
  assert.equal(conflicts.has('edc'), true);
  assert.equal(conflicts.has('chlorine'), false); // only 1 distinct OEL value

  assert.equal(
    classifyOelSuspect({ factorName: 'آمونیاک', oel: 1187, unitOfMeasure: 'ppm' }, conflicts).ruleKey,
    'nh3_wrong_oel'
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'آمونیاک', oel: 287, unitOfMeasure: 'ppm' }, conflicts).ruleKey,
    'nh3_wrong_oel'
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'آمونیاک', oel: 25, unitOfMeasure: 'ppm' }, conflicts).isSuspect,
    false
  );

  assert.equal(
    classifyOelSuspect({ factorName: 'سیکلو هگزیل آمین', oel: 475, unitOfMeasure: 'ppm' }, conflicts).ruleKey,
    'amine_wrong_oel'
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'مورفولین', oel: 950, unitOfMeasure: 'ppm' }, conflicts).ruleKey,
    'amine_wrong_oel'
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'مورفولین', oel: 230, unitOfMeasure: 'ppm' }, conflicts).ruleKey,
    'amine_wrong_oel'
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'سیکلو هگزیل آمین', oel: 115, unitOfMeasure: 'ppm' }, conflicts).ruleKey,
    'amine_wrong_oel'
  );

  assert.equal(
    classifyOelSuspect({ factorName: 'اسید کلریدریک', oel: 95, unitOfMeasure: 'ppm' }, conflicts).ruleKey,
    'hcl_wrong_oel'
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'اسید کلریدریک', oel: 2, unitOfMeasure: 'ppm' }, conflicts).isSuspect,
    false
  );

  assert.equal(
    classifyOelSuspect({ factorName: 'H2S', oel: 0.1, unitOfMeasure: 'µg', measuredText: '0/17 PPM' }, conflicts).ruleKey,
    'h2s_unit_ug'
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'H2S', oel: 1, unitOfMeasure: 'ppm', measuredText: '0/17 PPM' }, conflicts).isSuspect,
    false
  );

  assert.equal(
    classifyOelSuspect({ factorName: 'بنزن', oel: 0.02, unitOfMeasure: 'ppm' }, conflicts).ruleKey,
    'oel_version_conflict'
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'اتیل بنزن', oel: 20, unitOfMeasure: 'ppm' }, conflicts).isSuspect,
    false
  );
  assert.equal(
    classifyOelSuspect({ factorName: 'کلر', oel: 0.1, unitOfMeasure: 'ppm' }, conflicts).isSuspect,
    false
  );
});

test('classifyUnassessedBucket and classifyHighRiskOelGroup split cleanly', () => {
  assert.equal(
    classifyUnassessedBucket({ category: 'ergonomic', measuredValue: null, oel: null }),
    'non_cohra_category'
  );
  assert.equal(
    classifyUnassessedBucket({ category: 'psychosocial', measuredValue: null, oel: null }),
    'non_cohra_category'
  );
  assert.equal(
    classifyUnassessedBucket({ category: 'biological', measuredValue: null, oel: null }),
    'non_cohra_category'
  );
  assert.equal(
    classifyUnassessedBucket({ category: 'physical', measuredValue: null, oel: 85 }),
    'missing_measurement'
  );
  assert.equal(
    classifyUnassessedBucket({ category: 'chemical', measuredValue: 1.3, oel: 2 }),
    'unknown_agent_or_missing_oel'
  );
  assert.equal(
    classifyUnassessedBucket({ category: 'chemical', measuredValue: 1.3, oel: null }),
    'unknown_agent_or_missing_oel'
  );

  assert.equal(classifyHighRiskOelGroup({ measuredValue: 90, oel: 85 }), 'above_oel');
  assert.equal(classifyHighRiskOelGroup({ measuredValue: 85, oel: 85 }), 'near_oel');
  assert.equal(classifyHighRiskOelGroup({ measuredValue: 0.3, oel: 0.5 }), 'near_oel');
});

test('computeOrgSummaryTotals computes exact sum and percentages including levelSumDiff handling', () => {
  const mkRow = (id: number, complex: string, jobsUpdated: number, risksTotal: number, acceptable: number, low: number, medium: number): OrgSummaryComplexRowDto => {
    const levelSum = acceptable + low + medium;
    return {
      id,
      complex,
      matchedComplexId: null,
      jobsUpdated,
      risksTotal,
      acceptable,
      low,
      medium,
      levelSum,
      levelSumDiff: levelSum - risksTotal,
      ...computeOrgSummaryPercentages({ acceptable, low, medium, risksTotal }),
      source: null,
      updatedAt: null,
    };
  };

  const totals = computeOrgSummaryTotals([
    mkRow(1, 'ستادی بندرامام', 173, 1032, 763, 221, 48),
    mkRow(2, 'آب نیرو', 112, 899, 708, 191, 0),
    mkRow(3, 'بسپاران', 171, 1388, 668, 720, 0),
    mkRow(4, 'فرآورش 1', 38, 313, 196, 109, 8),
    mkRow(5, 'فرآورش2', 69, 706, 507, 199, 0),
    mkRow(6, 'پشتیبانی خدمات', 60, 305, 271, 50, 6),
    mkRow(7, 'پشتیبانی تعمیرات', 119, 1007, 888, 116, 3),
    mkRow(8, 'کیمیا', 65, 1697, 1384, 313, 0),
  ]);

  assert.equal(totals.risksTotal, 7347);
  assert.equal(totals.acceptable, 5385);
  assert.equal(totals.low, 1919);
  assert.equal(totals.medium, 65);
  assert.equal(totals.levelSum, 7369);
  assert.equal(totals.levelSumDiff, 22);
  assert.equal(totals.jobsUpdated, 807);
  assert.equal(totals.complexCount, 8);
});
