import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { closeDbConnections, executeSql } from '../db/index.ts';
import { seedDatabaseFromCompressedFiles } from '../../scripts/db-seed.ts';
import { SEED_DIR, type SeedManifest } from '../../scripts/db-export-seed.ts';
import { searchBookChunksForRag } from './bookIngestor.ts';

test('db:seed restores empty PostgreSQL database from data/seed/*.json.gz with exact matching row counts and working views/RAG', async () => {
  const manifestPath = path.join(SEED_DIR, 'manifest.json');
  assert.equal(fs.existsSync(manifestPath), true, 'data/seed/manifest.json must exist');
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as SeedManifest;

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-seed-test-'));
  const targetPgliteDir = path.join(tmpDir, 'pg_empty');

  try {
    // 1. Seed into a completely empty directory
    const firstReport = await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir,
    });

    assert.equal(firstReport.verifiedExactMatch, true, `Mismatches: ${JSON.stringify(firstReport.mismatches)}`);
    assert.equal(firstReport.tablesRestored, manifest.totalTables);
    assert.equal(firstReport.totalRowsRestored, manifest.totalRows);

    // Explicit user-requested count assertions
    assert.equal(firstReport.countsByTable.risk_factor_results, 6040);
    assert.equal(firstReport.countsByTable.risk_levels, 5);
    assert.equal(firstReport.countsByTable.book_chunks, 664);
    assert.equal(firstReport.countsByTable.exposure_jobs, 1323);
    assert.equal(firstReport.countsByTable.exposure_units, 179);
    assert.equal(firstReport.countsByTable.exposure_complexes, 10);
    assert.equal(firstReport.countsByTable.exposure_job_activities, 663);
    assert.equal(firstReport.countsByTable.exposure_activity_exposures, 6347);
    assert.equal(firstReport.countsByTable.harmful_agents, 13);
    assert.equal(firstReport.countsByTable.control_rule, 6);
    assert.equal(firstReport.countsByTable.mcdm_weight, 6);
    assert.equal(firstReport.countsByTable.org_summary_complex, 8);
    assert.equal(firstReport.countsByTable.org_summary_assessment, 807);

    // 2. Verify BI views & RAG FTS work on seeded database
    const viewRiskCount = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM vw_fact_risk;`
    );
    assert.equal(Number(viewRiskCount[0]?.cnt), 6040);

    const ragResult = await searchBookChunksForRag({
      query: 'بنزن ارزیابی ریسک',
      limit: 5,
      includeReferences: false,
    });
    assert.ok(ragResult.chunks.length > 0, 'Book RAG search must work immediately on seeded book_chunks');

    // 3. Re-run seed a second time on the same DB to verify repeatability / idempotency
    const secondReport = await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
    });
    assert.equal(secondReport.verifiedExactMatch, true);
    assert.equal(secondReport.totalRowsRestored, manifest.totalRows);
    assert.equal(secondReport.countsByTable.risk_factor_results, 6040);
    assert.equal(secondReport.countsByTable.book_chunks, 664);
  } finally {
    await closeDbConnections();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
