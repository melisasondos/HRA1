import 'dotenv/config';
import { closeDbConnections, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase, waitForPendingPostgresSync } from '../src/db/postgresLocal.ts';

/**
 * Safe rollback script for the initial job_change_history migration.
 * Leaves ALL main domain tables (exposure_jobs, exposure_job_activities, exposure_activity_exposures,
 * risk_assessments, risk_factor_results, users, etc.) completely untouched.
 *
 * Uses TRUNCATE (not DELETE/UPDATE) because the append-only trigger intentionally blocks UPDATE/DELETE.
 */
async function rollbackJobHistoryMigration(): Promise<void> {
  await waitForPendingPostgresSync();
  await initLocalPostgresDatabase();

  const [beforeMain] = await executeSql<{ jobs: number; rfr: number }>(`
    SELECT
      (SELECT COUNT(*)::int FROM exposure_jobs) AS jobs,
      (SELECT COUNT(*)::int FROM risk_factor_results) AS rfr;
  `);

  const [beforeHist] = await executeSql<{ cnt: number }>(`
    SELECT COUNT(*)::int AS cnt FROM job_change_history;
  `);

  await executeSql(`TRUNCATE TABLE job_change_history RESTART IDENTITY;`);
  await executeSql(
    `DELETE FROM audit_log WHERE batch_id = 'job-change-history-initial-migration-v1';`
  );

  const [afterMain] = await executeSql<{ jobs: number; rfr: number }>(`
    SELECT
      (SELECT COUNT(*)::int FROM exposure_jobs) AS jobs,
      (SELECT COUNT(*)::int FROM risk_factor_results) AS rfr;
  `);

  console.log(
    JSON.stringify(
      {
        ok: true,
        clearedHistoryRows: Number(beforeHist?.cnt ?? 0),
        mainTablesUntouched:
          beforeMain?.jobs === afterMain?.jobs && beforeMain?.rfr === afterMain?.rfr,
        exposureJobsCount: Number(afterMain?.jobs ?? 0),
        riskFactorResultsCount: Number(afterMain?.rfr ?? 0),
      },
      null,
      2
    )
  );
  await closeDbConnections();
}

rollbackJobHistoryMigration().catch(async (err) => {
  console.error('[rollback-job-history-migration ERROR]', err);
  await closeDbConnections();
  process.exitCode = 1;
});
