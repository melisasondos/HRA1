import 'dotenv/config';
import { closeDbConnections, checkpointDatabase } from '../src/db/index.ts';
import { initLocalPostgresDatabase } from '../src/db/postgresLocal.ts';
import { ensureRelationalCohraSchema } from '../src/db/relationalCohraSync.ts';
import { AGENT_CATALOG_BATCH_ID, rollbackAgentCatalogMigration } from '../src/server/agentCatalogService.ts';

async function main() {
  const batchArg = process.argv.find((a) => a.startsWith('--batch-id='));
  const batchId = batchArg ? batchArg.slice('--batch-id='.length) : AGENT_CATALOG_BATCH_ID;

  await initLocalPostgresDatabase();
  await ensureRelationalCohraSchema();

  const result = await rollbackAgentCatalogMigration(batchId);
  await checkpointDatabase();
  console.log(JSON.stringify({ ok: true, batchId, ...result }, null, 2));
}

main()
  .catch((err) => {
    console.error('[rollback-agent-catalog ERROR]', err);
    process.exitCode = 1;
  })
  .finally(() => closeDbConnections().catch(() => undefined));
