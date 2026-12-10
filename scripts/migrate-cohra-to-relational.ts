import dotenv from 'dotenv';
import { localDb } from '../src/db/localDb.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import {
  closeDbConnections,
  executeSql,
  getDatabaseDriverInfo,
} from '../src/db/index.ts';
import { runIdempotentCohraMigration } from '../src/db/relationalCohraSync.ts';

dotenv.config();

interface ViewCountRow {
  [key: string]: unknown;
  cnt: string | number;
}

async function main(): Promise<void> {
  const driverInfo = getDatabaseDriverInfo();
  console.log(`[Migrate COHRA] Database driver: ${driverInfo.engine} (${driverInfo.storageLocation})`);

  await localDb.init();
  await initLocalPostgresDatabase();

  const hierarchy = localDb.getExposureHierarchy();
  const actions = localDb.getAllCorrectiveActions();

  const report = await runIdempotentCohraMigration({
    complexes: hierarchy.complexes,
    units: hierarchy.units,
    jobs: hierarchy.jobs,
    correctiveActions: actions,
  });

  const [dimOrgRows, factRiskRows, factActionRows, dimDateRows] = await Promise.all([
    executeSql<ViewCountRow>('SELECT COUNT(*) AS cnt FROM vw_dim_org;'),
    executeSql<ViewCountRow>('SELECT COUNT(*) AS cnt FROM vw_fact_risk;'),
    executeSql<ViewCountRow>('SELECT COUNT(*) AS cnt FROM vw_fact_actions;'),
    executeSql<ViewCountRow>('SELECT COUNT(*) AS cnt FROM vw_dim_date;'),
  ]);

  const summary = {
    driver: driverInfo.mode,
    ...report,
    views: {
      vw_dim_org: Number(dimOrgRows[0]?.cnt ?? 0),
      vw_fact_risk: Number(factRiskRows[0]?.cnt ?? 0),
      vw_fact_actions: Number(factActionRows[0]?.cnt ?? 0),
      vw_dim_date: Number(dimDateRows[0]?.cnt ?? 0),
    },
  };

  console.log('[Migrate COHRA] Report:');
  console.log(JSON.stringify(summary, null, 2));

  if (!report.countsMatch) {
    console.error(
      `[Migrate COHRA] Count mismatch: worksheetsFound=${report.worksheetsFound}, dbDistinctJobsWithAssessments=${report.dbDistinctJobsWithAssessments}`
    );
    process.exitCode = 1;
  }
}

main()
  .catch((err: unknown) => {
    console.error('[Migrate COHRA] Fatal error:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
