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

    const manifestCount = (tableName: string): number => {
      const entry = manifest.tables.find((t) => t.table === tableName);
      assert.ok(entry, `Table ${tableName} must exist in seed manifest.json`);
      return entry.rowCount;
    };

    // Dynamic count assertions derived from manifest.json (no stale hardcoded totals)
    assert.equal(
      firstReport.countsByTable.risk_factor_results,
      manifestCount('risk_factor_results')
    );
    assert.equal(firstReport.countsByTable.risk_levels, manifestCount('risk_levels'));
    assert.equal(firstReport.countsByTable.book_chunks, manifestCount('book_chunks'));
    assert.equal(firstReport.countsByTable.exposure_jobs, manifestCount('exposure_jobs'));
    assert.equal(firstReport.countsByTable.exposure_units, manifestCount('exposure_units'));
    assert.equal(firstReport.countsByTable.exposure_complexes, manifestCount('exposure_complexes'));
    assert.equal(
      firstReport.countsByTable.exposure_job_activities,
      manifestCount('exposure_job_activities')
    );
    assert.equal(
      firstReport.countsByTable.exposure_activity_exposures,
      manifestCount('exposure_activity_exposures')
    );
    assert.equal(firstReport.countsByTable.harmful_agents, manifestCount('harmful_agents'));
    assert.equal(firstReport.countsByTable.control_rule, manifestCount('control_rule'));
    assert.equal(firstReport.countsByTable.mcdm_weight, manifestCount('mcdm_weight'));
    assert.equal(
      firstReport.countsByTable.org_summary_complex,
      manifestCount('org_summary_complex')
    );
    assert.equal(
      firstReport.countsByTable.org_summary_assessment,
      manifestCount('org_summary_assessment')
    );

    // 2. Verify BI views & RAG FTS work on seeded database
    const [activeRiskCount] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE is_demo = FALSE AND is_superseded = FALSE;`
    );
    const viewRiskCount = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM vw_fact_risk;`
    );
    assert.equal(Number(viewRiskCount[0]?.cnt), Number(activeRiskCount?.cnt));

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
    assert.equal(
      secondReport.countsByTable.risk_factor_results,
      manifestCount('risk_factor_results')
    );
    assert.equal(secondReport.countsByTable.book_chunks, manifestCount('book_chunks'));
  } finally {
    await closeDbConnections();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
