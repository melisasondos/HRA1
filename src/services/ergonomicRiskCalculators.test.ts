import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TABLE_14_16_CITATION,
  EQ_9_1_CITATION,
  classifyTable94Energy,
  classifyTable94HeartRate,
  classifyTable94Vo2,
  convertGeneralErgoScoreToCohra,
  evaluateNioshRnle,
  evaluatePhysiologicalLoad,
  parseNioshCmCsv,
  parseNioshFmCsv,
} from './ergonomicRiskCalculators.ts';
import type { NioshReferenceTableRecord } from '../types.ts';

describe('Ergonomics Chapter 14 Table 14-16 Conversions', () => {
  it('verifies ROSA boundaries (1..10) per Table 14-16 printed page 347', () => {
    assert.equal(TABLE_14_16_CITATION.bookPage, 347);
    assert.equal(TABLE_14_16_CITATION.pageKind, 'exact');

    assert.equal(convertGeneralErgoScoreToCohra('rosa', 1).cohraLevel, 'ناچیز');
    assert.equal(convertGeneralErgoScoreToCohra('rosa', 2).cohraLevel, 'پایین');
    assert.equal(convertGeneralErgoScoreToCohra('rosa', 3).cohraLevel, 'پایین');
    assert.equal(convertGeneralErgoScoreToCohra('rosa', 4).cohraLevel, 'متوسط');
    assert.equal(convertGeneralErgoScoreToCohra('rosa', 5).cohraLevel, 'بالا');
    assert.equal(convertGeneralErgoScoreToCohra('rosa', 7).cohraLevel, 'بالا');
    assert.equal(convertGeneralErgoScoreToCohra('rosa', 8).cohraLevel, 'خیلی بالا');
    assert.equal(convertGeneralErgoScoreToCohra('rosa', 10).cohraLevel, 'خیلی بالا');

    for (const invalid of [0, -1, 11, 2.5, null]) {
      const res = convertGeneralErgoScoreToCohra('rosa', invalid);
      assert.equal(res.isValid, false);
      assert.equal(res.cohraLevel, null);
    }
  });

  it('verifies QEC ranges and explicit boundary gaps (20..21, 40..41, 50..51)', () => {
    assert.equal(convertGeneralErgoScoreToCohra('qec', 0).cohraLevel, 'ناچیز');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 20).cohraLevel, 'ناچیز');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 21).cohraLevel, 'پایین');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 40).cohraLevel, 'پایین');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 41).cohraLevel, 'متوسط');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 50).cohraLevel, 'متوسط');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 51).cohraLevel, 'بالا');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 70).cohraLevel, 'بالا');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 70.5).cohraLevel, 'خیلی بالا');
    assert.equal(convertGeneralErgoScoreToCohra('qec', 100).cohraLevel, 'خیلی بالا');

    for (const gapVal of [20.5, 40.5, 50.2]) {
      const gap = convertGeneralErgoScoreToCohra('qec', gapVal);
      assert.equal(gap.isUnverified, true);
      assert.equal(gap.cohraLevel, null);
      assert.equal(gap.riskLevelLabel, 'خارج از بازه‌ی صریح جدول / تأییدنشده');
    }
  });

  it('verifies REBA (1..15) and RULA (>=1) final score conversions', () => {
    assert.equal(convertGeneralErgoScoreToCohra('reba', 1).cohraLevel, 'ناچیز');
    assert.equal(convertGeneralErgoScoreToCohra('reba', 2).cohraLevel, 'پایین');
    assert.equal(convertGeneralErgoScoreToCohra('reba', 7).cohraLevel, 'متوسط');
    assert.equal(convertGeneralErgoScoreToCohra('reba', 8).cohraLevel, 'بالا');
    assert.equal(convertGeneralErgoScoreToCohra('reba', 15).cohraLevel, 'خیلی بالا');
    assert.equal(convertGeneralErgoScoreToCohra('reba', 0).isValid, false);
    assert.equal(convertGeneralErgoScoreToCohra('reba', 16).isValid, false);

    assert.equal(convertGeneralErgoScoreToCohra('rula', 1).cohraLevel, 'ناچیز');
    assert.equal(convertGeneralErgoScoreToCohra('rula', 2).cohraLevel, 'پایین');
    assert.equal(convertGeneralErgoScoreToCohra('rula', 3).cohraLevel, 'متوسط');
    assert.equal(convertGeneralErgoScoreToCohra('rula', 6).cohraLevel, 'بالا');
    assert.equal(convertGeneralErgoScoreToCohra('rula', 7).cohraLevel, 'خیلی بالا');
    assert.equal(convertGeneralErgoScoreToCohra('rula', 0).isValid, false);
  });
});

describe('NIOSH RNLE Outside-Book Calculator & CSV Parsers', () => {
  it('blocks RWL and LI when FM or CM tables are missing or unverified', () => {
    const blocked = evaluateNioshRnle(
      {
        loadWeightKg: 20,
        hDistCm: 30,
        vDistCm: 75,
        dTravelCm: 25,
        angleDeg: 0,
        freqLiftsPerMin: 2,
        durationCategory: 'short',
        coupling: 'good',
      },
      null,
      null
    );
    assert.equal(blocked.chapterNumber, 0);
    assert.equal(blocked.outsideBook, true);
    assert.equal(blocked.evaluationReady, false);
    assert.equal(blocked.rwlKg, null);
    assert.equal(blocked.liftingIndex, null);
  });

  it('parses CSV FM and CM tables and computes raw RWL & LI without LI>2.0 cutoff', () => {
    const fmCsv = [
      'freq_lifts_per_min,duration_category,v_region,fm_value',
      '2,short,v_ge_75,0.91',
      '6,moderate,v_lt_75,0.50',
    ].join('\n');
    const cmCsv = [
      'coupling_type,v_region,cm_value',
      'good,v_ge_75,1.00',
      'fair,v_lt_75,0.95',
    ].join('\n');

    const fmRecord: NioshReferenceTableRecord = {
      id: 'FM',
      tableType: 'FM',
      title: 'FM',
      source: 'NIOSH Applications Manual 1994',
      approvedDate: '1405/09/10',
      approvedBy: 'admin',
      status: 'admin_verified',
      csvText: fmCsv,
      rows: parseNioshFmCsv(fmCsv),
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };
    const cmRecord: NioshReferenceTableRecord = {
      id: 'CM',
      tableType: 'CM',
      title: 'CM',
      source: 'NIOSH Applications Manual 1994',
      approvedDate: '1405/09/10',
      approvedBy: 'admin',
      status: 'admin_verified',
      csvText: cmCsv,
      rows: parseNioshCmCsv(cmCsv),
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
    };

    const ready = evaluateNioshRnle(
      {
        loadWeightKg: 25,
        hDistCm: 25,
        vDistCm: 75,
        dTravelCm: 25,
        angleDeg: 0,
        freqLiftsPerMin: 2,
        durationCategory: 'short',
        coupling: 'good',
      },
      fmRecord,
      cmRecord
    );
    assert.equal(ready.evaluationReady, true);
    // RWL = 23 * 1 * 1 * 1 * 1 * 0.91 * 1.00 = 20.93
    assert.equal(ready.rwlKg, 20.93);
    assert.equal(ready.liftingIndex, 1.19);
    assert.ok(ready.riskLevel.includes('تأییدنشده'));
    assert.equal(ready.alarpMapping.alarpStatus, null);
  });
});

describe('Chapter 9 Section 9.3 Physiological Evaluation', () => {
  it('computes Eq 9-1 PWC (page 207) compatible with ~33% MEE at 480 min, Eq 9-2, Eq 9-3', () => {
    assert.equal(EQ_9_1_CITATION.bookPage, 207);
    assert.equal(EQ_9_1_CITATION.pageKind, 'exact');

    const res = evaluatePhysiologicalLoad({
      ageYears: 30,
      rhrBpm: 70,
      whrBpm: 120,
      vo2maxLPerMin: 3.0, // MEE = 15 kcal/min
      workDurationMinutes: 480,
      workEnergyKcalPerMin: 4.5,
      workVo2LPerMin: 0.9,
    });
    assert.equal(res.mhrBpm, 190);
    // MWHR = 190/3 + 70 = 133.33
    assert.equal(res.mwhrBpm, 133.33);
    assert.equal(res.meeKcalPerMin, 15);
    // (log10(5700) - log10(480))/3.1 = 1.0746 / 3.1 ≈ 0.3466 -> * 15 ≈ 5.20
    assert.ok(res.pwcKcalPerMin !== null && Math.abs(res.pwcKcalPerMin - 5.2) < 0.05);
    assert.equal(res.vo2Percent, 30);
    assert.ok(res.pwcJudgment?.startsWith('مطلوب'));
    assert.ok(res.hrJudgment?.startsWith('مطلوب'));
  });

  it('flags Table 9-4 boundary overlaps and exact WHR/PWC equalities as تأییدنشده', () => {
    for (const hr of [110, 130, 150, 175]) {
      const a = classifyTable94HeartRate(hr);
      assert.equal(a.isBoundaryAmbiguity, true);
      assert.equal(a.intensityLabel, 'تأییدنشده (ابهام مرزی کتاب)');
    }
    for (const vo2 of [0.2, 0.5, 1.0, 1.5, 2.0]) {
      const a = classifyTable94Vo2(vo2);
      assert.equal(a.isBoundaryAmbiguity, true);
    }
    for (const en of [5.005, 7.505]) {
      const a = classifyTable94Energy(en);
      assert.equal(a.isBoundaryAmbiguity, true);
    }

    const eqHr = evaluatePhysiologicalLoad({
      ageYears: 40, // MHR = 180 -> MHR/3 = 60
      rhrBpm: 70, // MWHR = 130
      whrBpm: 130, // WHR == MWHR
      vo2maxLPerMin: null,
      workDurationMinutes: null,
      workEnergyKcalPerMin: null,
      workVo2LPerMin: null,
    });
    assert.equal(eqHr.hrAmbiguous, true);
    assert.equal(eqHr.hrJudgment, 'تأییدنشده (ابهام مرزی کتاب)');

    const probePwc = evaluatePhysiologicalLoad({
      ageYears: null,
      rhrBpm: null,
      whrBpm: null,
      vo2maxLPerMin: 3.0,
      workDurationMinutes: 480,
      workEnergyKcalPerMin: null,
      workVo2LPerMin: null,
    }).pwcKcalPerMin!;

    const eqEnergy = evaluatePhysiologicalLoad({
      ageYears: null,
      rhrBpm: null,
      whrBpm: null,
      vo2maxLPerMin: 3.0,
      workDurationMinutes: 480,
      workEnergyKcalPerMin: probePwc,
      workVo2LPerMin: null,
    });
    assert.equal(eqEnergy.pwcAmbiguous, true);
    assert.equal(eqEnergy.pwcJudgment, 'تأییدنشده (ابهام مرزی کتاب)');
  });

  it.skip('مثال عددی حل‌شده بخش ۹.۳ — معلق (کتاب مثال عددی ندارد)', () => {
    // بخش ۹.۳ کتاب مرجع فاقد مثال عددی حل‌شده برای مقایسه مستقیم است.
  });
});
