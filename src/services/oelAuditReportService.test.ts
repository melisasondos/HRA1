import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildOelAuditStage2And3Report,
  normalizeSubstanceIdentity,
  type ExposureAuditInputRow,
} from './oelAuditReportService.ts';

function makeRow(partial: Partial<ExposureAuditInputRow>): ExposureAuditInputRow {
  return {
    id: partial.id ?? 'EXP-1',
    category: partial.category ?? 'chemical',
    catalogKey: partial.catalogKey ?? null,
    agentName: partial.agentName ?? 'تولوئن',
    normalizedAgentName: partial.normalizedAgentName ?? 'تولوئن',
    exposureAmount: partial.exposureAmount ?? '5',
    oelLimit: partial.oelLimit ?? '20ppm',
    unitOfMeasure: partial.unitOfMeasure ?? null,
    exposureDurationText: partial.exposureDurationText ?? '8 ساعت',
    complexName: partial.complexName ?? 'فرآورش ۱',
    unitName: partial.unitName ?? 'الفین',
    jobTitle: partial.jobTitle ?? 'نوبتکار',
  };
}

test('normalizeSubstanceIdentity normalizes chemical aliases at substance level without collapsing distinct solvents', () => {
  assert.equal(
    normalizeSubstanceIdentity({ category: 'chemical', catalogKey: 'chem_h2so4', agentName: 'H2SO4' })
      .substanceName,
    'اسید سولفوریک (H2SO4)'
  );
  assert.equal(
    normalizeSubstanceIdentity({ category: 'chemical', catalogKey: null, agentName: 'تولوئن' })
      .substanceName,
    'تولوئن'
  );
  assert.equal(
    normalizeSubstanceIdentity({ category: 'chemical', catalogKey: null, agentName: 'STYRENE' })
      .substanceName,
    'استایرن'
  );
  assert.equal(
    normalizeSubstanceIdentity({ category: 'physical', catalogKey: 'phy_noise', agentName: 'صدا' })
      .fixedPhysicalUnit,
    'dB'
  );
});

test('Stage 2 & 3 does not flag variable physical OELs as conflicts and detects suspicious + unitless groups', () => {
  const exposures: ExposureAuditInputRow[] = [
    // Noise variable OELs (not a conflict)
    makeRow({ id: 'N1', category: 'physical', catalogKey: 'phy_noise', agentName: 'صدا', exposureAmount: '89', oelLimit: '85 دسی بل' }),
    makeRow({ id: 'N2', category: 'physical', catalogKey: 'phy_noise', agentName: 'صدا', exposureAmount: '90', oelLimit: '94 دسیبل' }),
    // EMF with wrong °C
    makeRow({ id: 'E1', category: 'physical', catalogKey: 'phy_electric', agentName: 'میدانهای الکتریکی', exposureAmount: '34c', oelLimit: '29c' }),
    // H2SO4 with ppm + mg/m3 (conflict -> Group ب)
    makeRow({ id: 'S1', category: 'chemical', catalogKey: 'chem_h2so4', agentName: 'اسید سولفوریک', exposureAmount: './01PPM', oelLimit: './2PPM' }),
    makeRow({ id: 'S2', category: 'chemical', catalogKey: 'chem_h2so4', agentName: 'H2SO4', exposureAmount: '0.1', oelLimit: '3 میلی گرم بر متر مکعب' }),
    // Toluene unanimous 20 ppm -> Group الف
    makeRow({ id: 'T1', category: 'chemical', catalogKey: null, agentName: 'تولوئن', exposureAmount: '1.2', oelLimit: '20ppm' }),
    makeRow({ id: 'T2', category: 'chemical', catalogKey: null, agentName: 'تولوئن', exposureAmount: '2', oelLimit: '20' }),
    // Ethanol no_unit -> Group ج
    makeRow({ id: 'ET1', category: 'chemical', catalogKey: null, agentName: 'اتانول', exposureAmount: '10', oelLimit: '1000' }),
  ];

  const report = buildOelAuditStage2And3Report({ exposures, officialRows: [] });
  assert.equal(report.oelOfficialRowCount, 0);
  assert.equal(report.oelOfficialStatusMessage, 'منتظر فایل فهرست رسمی');

  const noise = report.substanceSummary.find((s) => s.substanceName === 'صدا')!;
  assert.equal(noise.unitUniqueness, 'unanimous');
  assert.equal(noise.hasValueConflict, false);

  const emf = report.suspiciousFindings.find((f) => f.issueCode === 'emf_degc')!;
  assert.equal(emf.rowCount, 1);

  const h2so4Ppm = report.suspiciousFindings.find((f) => f.issueCode === 'h2so4_ppm')!;
  assert.equal(h2so4Ppm.rowCount, 1);

  const tolUnitless = report.unitlessBySubstance.find((u) => u.substanceName === 'تولوئن')!;
  assert.equal(tolUnitless.group, 'الف');

  const h2so4Unitless = report.unitlessBySubstance.find((u) => u.substanceName === 'اسید سولفوریک (H2SO4)')!;
  assert.equal(h2so4Unitless.group, 'ب');

  const ethUnitless = report.unitlessBySubstance.find((u) => u.substanceName === 'اتانول')!;
  assert.equal(ethUnitless.group, 'ج');

  assert.ok(report.csv.includes('تصمیم کارشناس'));
});
