import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';

// Isolated temp PGlite directory (safety guard)
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petrohra-agent-catalog-test-'));
process.env.PGLITE_DATA_DIR = path.join(tmpRoot, 'pg');
process.env.NODE_ENV = 'test';
delete process.env.PETROHRA_DEV_DEFAULT_ADMIN;

import {
  assertIsolatedTestDatabase,
  checkpointDatabase,
  closeDbConnections,
  executeSql,
} from '../db/index.ts';
import { seedDatabaseFromCompressedFiles } from '../../scripts/db-seed.ts';
import { resetPostgresInitStateForTest } from '../db/postgresLocal.ts';
import { resetRelationalSchemaReadyForTest } from '../db/relationalCohraSync.ts';
import { resetRagTelemetrySchemaStateForTest } from '../services/bookIngestor.ts';
import {
  SEED_DIR,
  SEED_TABLE_ALLOWLIST,
  exportDatabaseToCompressedSeed,
} from '../../scripts/db-export-seed.ts';
import {
  FULL_BACKUP_TABLE_ORDER,
  createDatabaseBackupArchive,
} from '../../scripts/db-backup.ts';
import { restoreDatabaseFromBackupArchive } from '../../scripts/db-restore.ts';
import {
  AGENT_CATALOG_BATCH_ID,
  AgentCatalogError,
  buildAndSyncAgentCatalog,
  createAgentCatalogItem,
  getAgentCatalogById,
  listAgentCatalog,
  listLegacyCompatibleHarmfulAgents,
  normalizeAgentName,
  setAgentCatalogActiveStatus,
  updateAgentCatalogItem,
} from './agentCatalogService.ts';

describe('Stage 3 Unified Agent Catalog (Schema, Migration, Linking, RBAC, Backup/Seed)', () => {
  let rfrCountBefore = 0;
  let eaeCountBefore = 0;
  let rawNamesBefore = new Set<string>();
  let firstReport: Awaited<ReturnType<typeof buildAndSyncAgentCatalog>>;

  before(async () => {
    assertIsolatedTestDatabase('agentCatalog.test.ts');
    await seedDatabaseFromCompressedFiles({
      seedDir: SEED_DIR,
      targetPgliteDir: path.join(tmpRoot, 'pg'),
    });

    const [rfrCnt] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const [eaeCnt] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM exposure_activity_exposures;`
    );
    rfrCountBefore = Number(rfrCnt?.cnt ?? 0);
    eaeCountBefore = Number(eaeCnt?.cnt ?? 0);

    const rawRows = await executeSql<{ name: string }>(
      `SELECT DISTINCT factor_name AS name FROM risk_factor_results;`
    );
    rawNamesBefore = new Set(rawRows.map((r) => r.name));

    firstReport = await buildAndSyncAgentCatalog({
      batchId: AGENT_CATALOG_BATCH_ID,
      actorRole: 'system_test',
    });
  });

  after(async () => {
    await closeDbConnections().catch(() => undefined);
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  });

  it('normalizes Persian/Arabic variants, digits, ZWNJ, and chemical prefix', () => {
    assert.equal(normalizeAgentName('عوامل زیان آور شیمیایی(آمونیاک)'), 'آمونیاک');
    assert.equal(normalizeAgentName('سود سوز آور'), normalizeAgentName('سود سوز\u200cآور'));
    assert.equal(normalizeAgentName('كربن'), normalizeAgentName('کربن'));
    assert.equal(normalizeAgentName('يادداشت'), normalizeAgentName('یادداشت'));
    assert.equal(normalizeAgentName('۱,۳-بوتادین'), normalizeAgentName('1,3-بوتادین'));
  });

  it('is strictly idempotent and preserves all rows and raw names untouched', async () => {
    const secondReport = await buildAndSyncAgentCatalog({
      batchId: AGENT_CATALOG_BATCH_ID,
      actorRole: 'system_test',
    });
    assert.equal(secondReport.totalAgents, firstReport.totalAgents);
    assert.equal(secondReport.totalAliases, firstReport.totalAliases);
    assert.equal(secondReport.riskRowsLinked, firstReport.riskRowsLinked);
    assert.equal(secondReport.riskRowsUnlinked, firstReport.riskRowsUnlinked);
    assert.equal(secondReport.exposureRowsLinked, firstReport.exposureRowsLinked);
    assert.equal(secondReport.exposureRowsUnlinked, firstReport.exposureRowsUnlinked);
    assert.equal(secondReport.virusCategoryFixedRows, 0);

    const [rfrAfter] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results;`
    );
    const [eaeAfter] = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM exposure_activity_exposures;`
    );
    assert.equal(Number(rfrAfter?.cnt ?? 0), rfrCountBefore);
    assert.equal(Number(eaeAfter?.cnt ?? 0), eaeCountBefore);

    const rawRowsAfter = await executeSql<{ name: string }>(
      `SELECT DISTINCT factor_name AS name FROM risk_factor_results;`
    );
    const afterSet = new Set(rawRowsAfter.map((r) => r.name));
    assert.equal(afterSet.size, rawNamesBefore.size);
    for (const nm of rawNamesBefore) {
      assert.equal(afterSet.has(nm), true, `Raw name lost: ${nm}`);
    }
  });

  it('contains all 5 categories, 16 book-sourced agents with no invented OEL, and synonym merges', async () => {
    assert.ok(firstReport.totalAgents >= 150);
    assert.equal(firstReport.countsBySource.book, 16);

    const bookRows = await executeSql<{
      id: string;
      in_use: boolean;
      oel_status: string;
      oel_twa: string | null;
      oel_stel: string | null;
      oel_c: string | null;
    }>(`SELECT id, in_use, oel_status, oel_twa, oel_stel, oel_c FROM agent_catalog WHERE source = 'book';`);
    assert.equal(bookRows.length, 16);
    for (const b of bookRows) {
      assert.equal(b.in_use, false);
      assert.equal(b.oel_status, 'none');
      assert.equal(b.oel_twa, null);
      assert.equal(b.oel_stel, null);
      assert.equal(b.oel_c, null);
    }

    // Conflicting OEL must stay empty with conflict status
    const h2so4 = await getAgentCatalogById('chem_h2so4');
    assert.ok(h2so4);
    assert.equal(h2so4.oelStatus, 'conflict');
    assert.equal(h2so4.oelTwa, null);
    assert.equal(h2so4.needsExpertReview, true);

    // Non-conflicting OEL from oel_reference gets provisional status
    const naoh = await getAgentCatalogById('chem_naoh');
    assert.ok(naoh);
    assert.equal(naoh.oelStatus, 'provisional');
    assert.equal(naoh.oelTwa, 2);

    // Synonym checks in linked risk_factor_results
    const h2so4Links = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE is_demo = FALSE AND is_superseded = FALSE AND agent_id = 'chem_h2so4' AND TRIM(factor_name) IN ('اسید سولفوریک', 'H2SO4', 'h2so4');`
    );
    assert.ok(Number(h2so4Links[0]?.cnt ?? 0) > 100);

    // HAV separated from WBV & undifferentiated vibration
    const havLinks = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE is_demo = FALSE AND is_superseded = FALSE AND agent_id = 'phys_hav' AND TRIM(factor_name) = 'ارتعاش (دست و بازو)';`
    );
    assert.equal(Number(havLinks[0]?.cnt ?? 0), 1);
  });

  it('keeps ambiguous and invalid noise items in review queue with agent_id = NULL', async () => {
    const ambiguousChecks = await executeSql<{ factor_name: string; agent_id: string | null }>(
      `
      SELECT factor_name, agent_id
      FROM risk_factor_results
      WHERE is_demo = FALSE AND is_superseded = FALSE
        AND (
          (category = 'psychosocial' AND LOWER(TRIM(factor_name)) = 'n')
          OR TRIM(factor_name) LIKE '%ffp2%'
          OR TRIM(factor_name) IN ('آب ژاول (کلر)', 'LMP', 'پودر رخشا', 'شوینده ها', 'آب صابون', 'آب و صابون', 'اسپری CRC', 'اسپری crc')
          OR (category = 'physical' AND TRIM(factor_name) = 'ارتعاش')
        );
      `
    );
    assert.ok(ambiguousChecks.length > 0);
    for (const row of ambiguousChecks) {
      assert.equal(row.agent_id, null, `Ambiguous/noise row must stay NULL: ${row.factor_name}`);
    }
    assert.equal(
      firstReport.reviewQueue.some((q) => q.label === 'داده نامعتبر' && q.rawName === 'n'),
      true
    );
    assert.equal(
      firstReport.reviewQueue.some((q) => q.label === 'داده نامعتبر' && q.rawName.includes('ffp2')),
      true
    );
  });

  it('fixed ویروس category ergonomic -> biological with audit_log and job_change_history entries', async () => {
    const remainingErgVirus = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE is_demo = FALSE AND is_superseded = FALSE AND category = 'ergonomic' AND TRIM(factor_name) = 'ویروس';`
    );
    assert.equal(Number(remainingErgVirus[0]?.cnt ?? 0), 0);

    const bioVirus = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE is_demo = FALSE AND is_superseded = FALSE AND category = 'biological' AND agent_id = 'bio_virus' AND TRIM(factor_name) = 'ویروس';`
    );
    assert.ok(Number(bioVirus[0]?.cnt ?? 0) >= 20);

    const auditFix = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_log WHERE batch_id = $1 AND action = 'fix_category';`,
      [AGENT_CATALOG_BATCH_ID]
    );
    assert.ok(Number(auditFix[0]?.cnt ?? 0) >= 10);

    const historyFix = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM job_change_history WHERE batch_id = $1;`,
      [AGENT_CATALOG_BATCH_ID]
    );
    assert.ok(Number(historyFix[0]?.cnt ?? 0) >= 10);

    // Structural agent_id linking wrote ONE summary audit_log entry
    const summaryAudit = await executeSql<{ cnt: number }>(
      `SELECT COUNT(*)::int AS cnt FROM audit_log WHERE batch_id = $1 AND entity = 'agent_catalog' AND action = 'build_and_link';`,
      [AGENT_CATALOG_BATCH_ID]
    );
    assert.ok(Number(summaryAudit[0]?.cnt ?? 0) >= 1);
  });

  it('supports search, category filter, inUseOnly toggle, pagination, and legacy adapter', async () => {
    const onlyInUse = await listAgentCatalog({ inUseOnly: true, pageSize: 20 });
    const allItems = await listAgentCatalog({ inUseOnly: false, pageSize: 200 });
    assert.ok(onlyInUse.total > 0);
    assert.ok(allItems.total > onlyInUse.total);
    assert.ok(onlyInUse.items.every((i) => i.inUse));

    const searchAlias = await listAgentCatalog({ q: 'جوهر نمک', inUseOnly: false });
    assert.equal(searchAlias.items.some((i) => i.id === 'chem_hcl'), true);

    const searchEn = await listAgentCatalog({ q: 'benzene', inUseOnly: false });
    assert.equal(searchEn.items.some((i) => i.id === 'chem_benzene'), true);

    const legacy = await listLegacyCompatibleHarmfulAgents();
    assert.ok(legacy.length >= 150);
  });

  it('enforces duplicate rejection, OEL RBAC level 3, audit_log, and soft-deactivation', async () => {
    // Duplicate rejected even with variant spelling/ZWNJ
    await assert.rejects(
      () =>
        createAgentCatalogItem(
          { category: 'chemical', nameFa: 'سود سوز\u200cآور' },
          { roleKey: 'hse_manager', username: 'tester', canEditOel: false }
        ),
      (err: unknown) => err instanceof AgentCatalogError && err.statusCode === 409
    );

    // User without oel_reference >= 3 cannot set OEL values
    await assert.rejects(
      () =>
        createAgentCatalogItem(
          { category: 'chemical', nameFa: 'عامل آزمایشی او ای ال', oelTwa: 5, oelStatus: 'provisional' },
          { roleKey: 'hse_expert', username: 'tester', canEditOel: false }
        ),
      (err: unknown) => err instanceof AgentCatalogError && err.statusCode === 403
    );

    // Valid create without OEL succeeds for oel_reference >= 2
    const created = await createAgentCatalogItem(
      {
        category: 'chemical',
        nameFa: 'ترکیب آزمایشی واحد سه',
        nameEn: 'Stage3 Test Compound',
        aliases: ['ترکیب تستی ۳'],
      },
      { roleKey: 'hse_expert', username: 'tester', canEditOel: false }
    );
    assert.equal(created.source, 'manual');
    assert.equal(created.isActive, true);

    // Changing OEL without level 3 is forbidden
    await assert.rejects(
      () =>
        updateAgentCatalogItem(
          created.id,
          { oelTwa: 10, oelStatus: 'verified' },
          { roleKey: 'hse_expert', username: 'tester', canEditOel: false }
        ),
      (err: unknown) => err instanceof AgentCatalogError && err.statusCode === 403
    );

    // Changing OEL WITH level 3 succeeds and writes audit_log
    const updated = await updateAgentCatalogItem(
      created.id,
      { oelTwa: 10, oelStatus: 'verified', oelSourceRef: 'test_ref' },
      { roleKey: 'admin', username: 'tester_admin', canEditOel: true }
    );
    assert.equal(updated.oelTwa, 10);
    assert.equal(updated.oelStatus, 'verified');

    // Soft-deactivate preserves row in DB
    const deactivated = await setAgentCatalogActiveStatus(created.id, false, {
      roleKey: 'admin',
      username: 'tester_admin',
    });
    assert.equal(deactivated.isActive, false);
    const stillExists = await getAgentCatalogById(created.id);
    assert.ok(stillExists);
    assert.equal(stillExists.isActive, false);

    const mutationAudits = await executeSql<{ action: string }>(
      `SELECT action FROM audit_log WHERE entity = 'agent_catalog' AND entity_id = $1 ORDER BY id;`,
      [created.id]
    );
    assert.deepEqual(
      mutationAudits.map((r) => r.action),
      ['create', 'update', 'deactivate']
    );
  });

  it('includes agent_catalog and agent_catalog_alias in seed and backup allowlists and round-trips cleanly', async () => {
    assert.equal(SEED_TABLE_ALLOWLIST.includes('agent_catalog'), true);
    assert.equal(SEED_TABLE_ALLOWLIST.includes('agent_catalog_alias'), true);
    assert.equal(FULL_BACKUP_TABLE_ORDER.includes('agent_catalog'), true);
    assert.equal(FULL_BACKUP_TABLE_ORDER.includes('agent_catalog_alias'), true);

    assert.ok(
      SEED_TABLE_ALLOWLIST.indexOf('agent_catalog') <
        SEED_TABLE_ALLOWLIST.indexOf('risk_factor_results')
    );
    assert.ok(
      FULL_BACKUP_TABLE_ORDER.indexOf('agent_catalog') <
        FULL_BACKUP_TABLE_ORDER.indexOf('exposure_activity_exposures')
    );

    // Full backup -> restore into empty temp DB
    await checkpointDatabase();
    const backupFile = path.join(tmpRoot, 'test-backup.json.gz');
    const backupMeta = await createDatabaseBackupArchive(backupFile);

    const restoreDir = path.join(tmpRoot, 'pg_restore_test');
    const prevDir = process.env.PGLITE_DATA_DIR;
    await closeDbConnections();
    process.env.PGLITE_DATA_DIR = restoreDir;
    resetPostgresInitStateForTest();
    resetRelationalSchemaReadyForTest();
    resetRagTelemetrySchemaStateForTest();
    try {
      const restoreReport = await restoreDatabaseFromBackupArchive(backupFile);
      assert.equal(restoreReport.totalRowsRestored, backupMeta.totalRows);

      const [catAfterRestore] = await executeSql<{ cnt: number }>(
        `SELECT COUNT(*)::int AS cnt FROM agent_catalog;`
      );
      assert.equal(Number(catAfterRestore?.cnt ?? 0), firstReport.totalAgents + 1);

      // Export seed into temp dir and verify round-trip
      const tmpSeedDir = path.join(tmpRoot, 'seed_out');
      await closeDbConnections();
      const exported = await exportDatabaseToCompressedSeed(tmpSeedDir, restoreDir);
      const catEntry = exported.tables.find((t) => t.table === 'agent_catalog');
      const aliasEntry = exported.tables.find((t) => t.table === 'agent_catalog_alias');
      assert.equal(catEntry?.rowCount, firstReport.totalAgents + 1);
      assert.ok((aliasEntry?.rowCount ?? 0) >= firstReport.totalAliases);

      const reseedDir = path.join(tmpRoot, 'pg_reseed_test');
      const reseedReport = await seedDatabaseFromCompressedFiles({
        seedDir: tmpSeedDir,
        targetPgliteDir: reseedDir,
      });
      assert.equal(reseedReport.verifiedExactMatch, true);
      assert.equal(reseedReport.countsByTable.agent_catalog, catEntry?.rowCount);
      assert.equal(reseedReport.countsByTable.agent_catalog_alias, aliasEntry?.rowCount);
    } finally {
      await closeDbConnections();
      process.env.PGLITE_DATA_DIR = prevDir;
    }
  });
});
