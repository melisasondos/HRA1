import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateNoiseQualitative4x4,
  calculateNoiseQualitative7x7,
  evaluateWshFullShift,
  evaluateWshShortTerm,
  evaluateWshEquationsDirect,
  evaluateHeatStressChecklist,
  isAllowedHeatTable8_1Score,
  evaluateVibrationExposure,
  type HeatChecklistSelections,
} from './physicalRiskCalculators.ts';
import type { ReferenceValueEntry } from '../types.ts';

describe('Physical Risk Calculators — Chapter 8 & Outside-Book Vibration', () => {
  describe('1. Noise Qualitative 4x4 (Tables 8-2..8-5, Fig 8-1)', () => {
    it('classifies A1/B2 as پایین -> پذیرفتنی without needing ALARP control check', () => {
      const res = calculateNoiseQualitative4x4({ consequence: 2, probability: 'B' });
      assert.equal(res.cellOrScore, 'B2');
      assert.equal(res.riskLevel, 'پایین');
      assert.equal(res.requiresAlarpControlCheck, false);
      assert.equal(res.alarpMapping.alarpStatus, 'پذیرفتنی');
      assert.equal(res.alarpMapping.isAppInternalMapping, true);
    });

    it('classifies C3 as متوسط and switches ALARP status by Fig 8-1 sufficiency check', () => {
      const unset = calculateNoiseQualitative4x4({ consequence: 3, probability: 'C', controlsSufficientAlarp: null });
      assert.equal(unset.riskLevel, 'متوسط');
      assert.equal(unset.alarpMapping.alarpStatus, null);

      const sufficient = calculateNoiseQualitative4x4({ consequence: 3, probability: 'C', controlsSufficientAlarp: true });
      assert.equal(sufficient.alarpMapping.alarpStatus, 'محدوده ALARP');

      const insufficient = calculateNoiseQualitative4x4({ consequence: 3, probability: 'C', controlsSufficientAlarp: false });
      assert.equal(insufficient.alarpMapping.alarpStatus, 'غیرقابل تحمل');
    });

    it('classifies A4 as بالا per Table 8-5', () => {
      const res = calculateNoiseQualitative4x4({ consequence: 4, probability: 'A', controlsSufficientAlarp: false });
      assert.equal(res.cellOrScore, 'A4');
      assert.equal(res.riskLevel, 'بالا');
      assert.equal(res.alarpMapping.alarpStatus, 'غیرقابل تحمل');
    });
  });

  describe('2. Noise Qualitative 7x7 (Tables 8-6..8-9, Fig 8-1)', () => {
    it('evaluates score bands 1-3 پایین, 4-6 متوسط, 7-15 بالا, 16-49 بسیار بالا', () => {
      assert.equal(calculateNoiseQualitative7x7({ consequence: 1, probability: 3 }).riskLevel, 'پایین');
      assert.equal(calculateNoiseQualitative7x7({ consequence: 2, probability: 3, controlsSufficientAlarp: true }).riskLevel, 'متوسط');
      assert.equal(calculateNoiseQualitative7x7({ consequence: 3, probability: 5, controlsSufficientAlarp: true }).riskLevel, 'بالا');
      assert.equal(calculateNoiseQualitative7x7({ consequence: 4, probability: 4, controlsSufficientAlarp: false }).riskLevel, 'بسیار بالا');
    });
  });

  describe('3. Noise WSH Singapore Full-Shift (Table 8-10)', () => {
    it('maps dBA boundaries (<80, 80-<85, 85-<90, 90-<100, >=100) and internal ALARP labels', () => {
      const r1 = evaluateWshFullShift({ equivalentLevelDba: 79.9 });
      assert.equal(r1.riskNumber, 1);
      assert.equal(r1.alarpMapping.alarpStatus, 'پذیرفتنی');

      const r2 = evaluateWshFullShift({ equivalentLevelDba: 80 });
      assert.equal(r2.riskNumber, 2);
      assert.equal(r2.alarpMapping.alarpStatus, 'قابل تحمل');

      const r3 = evaluateWshFullShift({ equivalentLevelDba: 85 });
      assert.equal(r3.riskNumber, 3);
      assert.equal(r3.alarpMapping.alarpStatus, 'محدوده ALARP');

      const r4 = evaluateWshFullShift({ equivalentLevelDba: 95 });
      assert.equal(r4.riskNumber, 4);
      assert.equal(r4.alarpMapping.alarpStatus, 'غیرقابل تحمل');

      const r5 = evaluateWshFullShift({ equivalentLevelDba: 100 });
      assert.equal(r5.riskNumber, 5);
      assert.equal(r5.alarpMapping.alarpStatus, 'غیرقابل تحمل');
    });

    it('marks optional dose% = 100 or 300 as تأییدنشده without computing dose from dBA', () => {
      const d100 = evaluateWshFullShift({ equivalentLevelDba: 86, dosePercent: 100 });
      assert.equal(d100.doseEvaluation.status, 'unverified_boundary');
      assert.equal(d100.doseEvaluation.riskLevel, 'تأییدنشده');
      assert.equal(d100.riskNumber, 3);

      const d300 = evaluateWshFullShift({ equivalentLevelDba: 89, dosePercent: 300 });
      assert.equal(d300.doseEvaluation.status, 'unverified_boundary');
    });
  });

  describe('4. Noise WSH Singapore Short-Term (Fig 8-2, Eq 8-1, Eq 8-2, Tables 8-11..8-14)', () => {
    it('reproduces book Example (Section 8.3.3): EDR=2, ECR=3 -> ER=2.5; ER=3.5, SR=4 -> RR=3.7 ≅ 4 (بالا)', () => {
      const eqRes = evaluateWshEquationsDirect(3.5, 4);
      assert.equal(eqRes.rrOneDecimal, 3.7);
      assert.equal(eqRes.rrRounded, 4);
      assert.equal(eqRes.riskLevel, 'بالا');

      const fullEx = evaluateWshShortTerm({ durationHours: 3, ecr: 3, noiseLevelDba: 92 });
      assert.equal(fullEx.edrBoundaryStatus, 'unambiguous');
      assert.equal(fullEx.scenarios.length, 1);
      assert.equal(fullEx.scenarios[0].edr, 2);
      assert.equal(fullEx.scenarios[0].er, 2.5);
      assert.equal(fullEx.scenarios[0].sr, 4);
    });

    it('flags EDR boundaries 2, 4, 6, 8 as unverified and computes BOTH results when choice is omitted', () => {
      const both = evaluateWshShortTerm({ durationHours: 4, ecr: 3, noiseLevelDba: 92 });
      assert.equal(both.edrBoundaryStatus, 'unverified_boundary');
      assert.equal(both.scenarios.length, 2);
      assert.equal(both.scenarios[0].edr, 2);
      assert.equal(both.scenarios[1].edr, 3);

      const upperOnly = evaluateWshShortTerm({
        durationHours: 4,
        ecr: 3,
        noiseLevelDba: 92,
        edrBoundaryChoice: 'upper',
      });
      assert.equal(upperOnly.scenarios.length, 1);
      assert.equal(upperOnly.scenarios[0].edr, 3);
      assert.equal(upperOnly.scenarios[0].er, 3);
    });

    it('marks RR with exact .5 fractional part as تأییدنشده (e.g., ER=2.5, SR=2.5 -> RR=2.5)', () => {
      const half = evaluateWshEquationsDirect(2.5, 2.5);
      assert.equal(half.rrExact, 2.5);
      assert.equal(half.rrRoundingStatus, 'unverified_exact_half');
      assert.equal(half.rrRounded, null);
      assert.equal(half.riskLevel, 'تأییدنشده');
    });

    it('keeps hearing protection strictly descriptive with zero numerical impact', () => {
      const a = evaluateWshShortTerm({ durationHours: 3, ecr: 3, noiseLevelDba: 92, hearingProtectionNote: 'بدون گوشی' });
      const b = evaluateWshShortTerm({ durationHours: 3, ecr: 3, noiseLevelDba: 92, hearingProtectionNote: 'ایزوله دوبل' });
      assert.deepEqual(a.scenarios[0].rrExact, b.scenarios[0].rrExact);
    });
  });

  describe('5. Heat Stress HSE Checklist (Section 8.2, Table 8-1)', () => {
    const baseSelections: HeatChecklistSelections = {
      airTemperature: 0,
      radiantTemperature: 0,
      airVelocity: 0,
      humidity: 0,
      clothing: 1,
      metabolism: 2,
    };

    it('rejects dark blocked cells from Table 8-1', () => {
      assert.equal(isAllowedHeatTable8_1Score('airTemperature', 5), false);
      assert.equal(isAllowedHeatTable8_1Score('humidity', 1), false);
      assert.equal(isAllowedHeatTable8_1Score('metabolism', 1), false);
      assert.equal(isAllowedHeatTable8_1Score('airVelocity', 6), false);
      assert.throws(() =>
        evaluateHeatStressChecklist({
          selections: { ...baseSelections, airTemperature: 5 },
        })
      );
    });

    it('returns پذیرفتنی (and NEVER قابل تحمل) when < 3 factors > 1, no 6, and no unknown', () => {
      const res = evaluateHeatStressChecklist({ selections: baseSelections, wbgtOptionalNoteCelsius: 35 });
      assert.equal(res.hasHeatStressWarning, false);
      assert.equal(res.alarpMapping.alarpStatus, 'پذیرفتنی');
      assert.notEqual(res.alarpMapping.alarpStatus, 'قابل تحمل');
      assert.equal(res.interpretationLabel, 'تفسیر');
    });

    it('triggers warning on >= 3 factors > 1', () => {
      const res = evaluateHeatStressChecklist({
        selections: { ...baseSelections, airTemperature: 2, radiantTemperature: 2, metabolism: 2 },
      });
      assert.equal(res.factorsAboveOne.length, 3);
      assert.equal(res.alarpMapping.alarpStatus, 'محدوده ALARP');
    });

    it('triggers physiological assessment warning ONLY on individual score 6 (> 5), not sum', () => {
      // Sum = 4 + 3 + 5 + 2 + 3 + 4 = 21 > 5, yet NO individual score > 5!
      const sumOnly = evaluateHeatStressChecklist({
        selections: {
          airTemperature: 4,
          radiantTemperature: 3,
          airVelocity: 5,
          humidity: 2,
          clothing: 3,
          metabolism: 4,
        },
      });
      assert.equal(sumOnly.requiresPhysiologicalAssessment, false);

      // Single score 6 triggers physiological assessment
      const singleSix = evaluateHeatStressChecklist({
        selections: { ...baseSelections, metabolism: 6 },
      });
      assert.equal(singleSix.requiresPhysiologicalAssessment, true);
      assert.equal(singleSix.alarpMapping.alarpStatus, 'محدوده ALARP');
    });

    it('flags unknown factors as requiring specialized assessment', () => {
      const res = evaluateHeatStressChecklist({
        selections: { ...baseSelections, humidity: 'unknown' },
      });
      assert.equal(res.requiresSpecializedAssessment, true);
      assert.equal(res.alarpMapping.alarpStatus, 'محدوده ALARP');
    });
  });

  describe('6. Outside-Book Vibration (chapter = 0, outsideBook = true)', () => {
    it('refuses numeric evaluation when admin reference limits are unverified or null', () => {
      const unverifiedRef: ReferenceValueEntry = {
        id: 'vib-hav',
        category: 'vibration',
        factorType: 'HAV',
        title: 'ارتعاش دست-بازو',
        actionLimit: null,
        oel: null,
        unit: 'm/s²',
        source: 'تأییدنشده',
        approvedDate: '',
        approvedBy: '',
        status: 'unverified',
        createdAt: '',
        updatedAt: '',
      };
      const res = evaluateVibrationExposure({ factorType: 'HAV', measuredA8Ms2: 3.2, referenceEntry: unverifiedRef });
      assert.equal(res.evaluationReady, false);
      assert.equal(res.alarpMapping.alarpStatus, null);
      assert.equal(res.citations[0].chapter, 0);
      assert.equal(res.citations[0].outsideBook, true);
    });

    it('evaluates < AL, AL..OEL, > OEL once admin_verified limits exist in DB', () => {
      const verifiedRef: ReferenceValueEntry = {
        id: 'vib-hav',
        category: 'vibration',
        factorType: 'HAV',
        title: 'ارتعاش دست-بازو',
        actionLimit: 2.5,
        oel: 5.0,
        unit: 'm/s²',
        source: 'استاندارد ثبت‌شده توسط مدیر',
        approvedDate: '۱۴۰۵/۰۹/۱۰',
        approvedBy: 'admin',
        status: 'admin_verified',
        createdAt: '',
        updatedAt: '',
      };
      assert.equal(evaluateVibrationExposure({ factorType: 'HAV', measuredA8Ms2: 1.8, referenceEntry: verifiedRef }).alarpMapping.alarpStatus, 'پذیرفتنی');
      assert.equal(evaluateVibrationExposure({ factorType: 'HAV', measuredA8Ms2: 3.1, referenceEntry: verifiedRef }).alarpMapping.alarpStatus, 'محدوده ALARP');
      assert.equal(evaluateVibrationExposure({ factorType: 'HAV', measuredA8Ms2: 5.4, referenceEntry: verifiedRef }).alarpMapping.alarpStatus, 'غیرقابل تحمل');
    });
  });
});
