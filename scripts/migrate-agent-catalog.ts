import 'dotenv/config';
import { closeDbConnections, checkpointDatabase, executeSql } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../src/db/relationalCohraSync.ts';
import { AGENT_CATALOG_BATCH_ID, buildAndSyncAgentCatalog } from '../src/server/agentCatalogService.ts';

async function main() {
  const batchArg = process.argv.find((a) => a.startsWith('--batch-id='));
  const batchId = batchArg ? batchArg.slice('--batch-id='.length) : AGENT_CATALOG_BATCH_ID;

  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const [beforeRfr] = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE is_demo = FALSE AND is_superseded = FALSE;`
  );
  const [beforeEae] = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM exposure_activity_exposures;`
  );

  const report = await buildAndSyncAgentCatalog({
    batchId,
    actorRole: 'system_migration',
  });

  const [afterRfr] = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM risk_factor_results WHERE is_demo = FALSE AND is_superseded = FALSE;`
  );
  const [afterEae] = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM exposure_activity_exposures;`
  );

  await checkpointDatabase();

  console.log(
    JSON.stringify(
      {
        ...report,
        preservationCheck: {
          riskFactorResultsBefore: Number(beforeRfr?.cnt ?? 0),
          riskFactorResultsAfter: Number(afterRfr?.cnt ?? 0),
          exposureActivityExposuresBefore: Number(beforeEae?.cnt ?? 0),
          exposureActivityExposuresAfter: Number(afterEae?.cnt ?? 0),
          exactMatch:
            Number(beforeRfr?.cnt ?? 0) === Number(afterRfr?.cnt ?? 0) &&
            Number(beforeEae?.cnt ?? 0) === Number(afterEae?.cnt ?? 0),
        },
      },
      null,
      2
    )
  );
}

main()
  .catch((err) => {
    console.error('[migrate-agent-catalog ERROR]', err);
    process.exitCode = 1;
  })
  .finally(() => closeDbConnections().catch(() => undefined));
