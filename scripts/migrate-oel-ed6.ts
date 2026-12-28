import { closeDbConnections } from '../src/db/index.ts';
import {
  OEL_ED6_BATCH_ID,
  applyOelEd6Migration,
  getOelEd6SummaryStats,
} from '../src/server/oelEd6Service.ts';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

async function main() {
  const batchId = getArg('batch-id') || OEL_ED6_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-migrate-oel-ed6';

  const report = await applyOelEd6Migration({
    batchId,
    actor: { roleKey: 'system', username: actorUsername },
  });
  const stats = await getOelEd6SummaryStats();

  console.log(JSON.stringify({ report, stats }, null, 2));
}

main()
  .catch((err) => {
    console.error('[migrate-oel-ed6 ERROR]:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
