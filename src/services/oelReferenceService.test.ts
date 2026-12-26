import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  buildOelReferenceSuggestionsFromRows,
  detectOelBasis,
  formatOelReferenceCsv,
  generateAndSaveOelReference,
  type ControlActionAgentEntry,
  type ControlActionAliasEntry,
  type ExposureOelSourceRow,
} from '../server/oelReferenceService.ts';
import { closeDbConnections, executeSql } from '../db/index.ts';
import { seedDatabaseFromCompressedFiles } from '../../scripts/db-seed.ts';
import { SEED_DIR, type SeedManifest } from '../../scripts/db-export-seed.ts';

test('detectOelBasis extracts TWA/STEL when present and returns نامشخص otherwise', () => {
  assert.equal(detectOelBasis('25 ppm TWA'), 'TWA');
  assert.equal(detectOelBasis('15 ppm STEL'), 'STEL');
  assert.equal(detectOelBasis('3 میلی گرم بر متر مکعب'), 'نامشخص');
  assert.equal(detectOelBasis(null), 'نامشخص');
});

test('buildOelReferenceSuggestionsFromRows picks most frequent OEL/unit, flags conflicts, and formats CSV cleanly', () => {
  const agents: ControlActionAgentEntry[] = [
    { key: 'chem_h2so4', category: 'chemical', canonicalName: 'اسید سولفوریک' },
    { key: 'chem_naoh', category: 'chemical', canonicalName: 'سود سوزآور' },
    { key: 'chem_dust', category: 'chemical', canonicalName: 'گردوغبار' },
  ];
  const aliases: ControlActionAliasEntry[] = [
    { agentKey: 'chem_h2so4', aliasNorm: 'اسید سولفوریک' },
    { agentKey: 'chem_naoh', aliasNorm: 'سود سوز اور' },
    { agentKey: 'chem_dust', aliasNorm: 'گردوغبار کلی' },
  ];

  const exposures: ExposureOelSourceRow[] = [
    // Sulfuric acid: 3 mg/m³ (4 rows) vs 0.2 ppm (3 rows) -> conflict
    ...Array.from({ length: 4 }, () => ({
      category: 'chemical',
      catalogKey: 'chem_h2so4',
      agentName: 'اسید سولفوریک',
      normalizedAgentName: 'اسید سولفوریک',
      oelLimit: '3 میلی گرم بر متر مکعب',
      unitOfMeasure: null,
    })),
    ...Array.from({ length: 3 }, () => ({
      category: 'chemical',
      catalogKey: 'chem_h2so4',
      agentName: 'اسید سولفوریک',
      normalizedAgentName: 'اسید سولفوریک',
      oelLimit: '0/2 ppm',
      unitOfMeasure: null,
    })),
    // NaOH: 2 mg/m³ (5 rows) + 2 unitless (1 row) -> no conflict, winning unit mg/m³
    ...Array.from({ length: 5 }, () => ({
      category: 'chemical',
      catalogKey: 'chem_naoh',
      agentName: 'سود سوز اور',
      normalizedAgentName: 'سود سوز اور',
      oelLimit: '2 میلی گرم بر متر مکعب',
      unitOfMeasure: null,
    })),
    {
      category: 'chemical',
      catalogKey: 'chem_naoh',
      agentName: 'سود سوز اور',
      normalizedAgentName: 'سود سوز اور',
      oelLimit: '2',
      unitOfMeasure: null,
    },
    // Dust: 10 unitless (9 rows) + 10 ppm (1 row = 10% < 30%) -> unit remains null (not hijacked by stray ppm typo)
    ...Array.from({ length: 9 }, () => ({
      category: 'chemical',
      catalogKey: null,
      agentName: 'گردوغبار کلی',
      normalizedAgentName: 'گردوغبار کلی',
      oelLimit: '10',
      unitOfMeasure: null,
    })),
    {
      category: 'chemical',
      catalogKey: null,
      agentName: 'گردوغبار کلی',
      normalizedAgentName: 'گردوغبار کلی',
      oelLimit: '10 PPM',
      unitOfMeasure: null,
    },
  ];

  const suggestions = buildOelReferenceSuggestionsFromRows({ agents, aliases, exposures });
  assert.equal(suggestions.length, 3);

  const dust = suggestions.find((r) => r.agentKey === 'chem_dust')!;
  assert.equal(dust.oelValue, 10);
  assert.equal(dust.unit, null);
  assert.equal(dust.conflict, false);
  assert.equal(dust.sourceRowCount, 10);

  const h2so4 = suggestions.find((r) => r.agentKey === 'chem_h2so4')!;
  assert.equal(h2so4.oelValue, 3);
  assert.equal(h2so4.unit, 'mg/m³');
  assert.equal(h2so4.conflict, true);
  assert.ok(h2so4.conflictCandidates?.includes('0.2'));
  assert.ok(h2so4.conflictCandidates?.includes('3'));

  const naoh = suggestions.find((r) => r.agentKey === 'chem_naoh')!;
  assert.equal(naoh.oelValue, 2);
  assert.equal(naoh.unit, 'mg/m³');
  assert.equal(naoh.conflict, false);
  assert.equal(naoh.basis, 'نامشخص');

  const csv = formatOelReferenceCsv(suggestions);
  assert.ok(csv.includes('agent_key,canonical_name'));
  assert.ok(csv.includes('chem_h2so4'));
  assert.ok(csv.includes('conflict'));
});

test('generateAndSaveOelReference populates oel_reference idempotently from real data without touching risk_factor_results', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-oelref-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg');

  try {
    await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir,
    });

    const manifest = JSON.parse(
      fs.readFileSync(path.join(SEED_DIR, 'manifest.json'), 'utf8')
    ) as SeedManifest;
    const expectedRiskRows =
      manifest.tables.find((t) => t.table === 'risk_factor_results')?.rowCount ?? 0;
    assert.ok(expectedRiskRows > 0);

    const first = await generateAndSaveOelReference();
    assert.ok(first.totalReferenceRows >= 25);
    assert.equal(first.riskFactorResultsCountBefore, expectedRiskRows);
    assert.equal(first.riskFactorResultsCountAfter, expectedRiskRows);

    const h2so4 = first.rows.find((r) => r.agentKey === 'chem_h2so4');
    assert.ok(h2so4);
    assert.equal(h2so4.conflict, true);
    assert.ok(h2so4.distinctOels.some((d) => d.value === 0.2));
    assert.ok(h2so4.distinctOels.some((d) => d.value === 3 && d.unit === 'mg/m³'));

    const second = await generateAndSaveOelReference();
    assert.equal(second.totalReferenceRows, first.totalReferenceRows);

    const dbCount = await executeSql<{ cnt: number }>(`SELECT COUNT(*)::int AS cnt FROM oel_reference;`);
    assert.equal(Number(dbCount[0]?.cnt), first.totalReferenceRows);
  } finally {
    await closeDbConnections();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
