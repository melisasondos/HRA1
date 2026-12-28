import { closeDbConnections } from '../src/db/index.ts';
import { OEL_ED6_BATCH_ID, rollbackOelEd6Migration } from '../src/server/oelEd6Service.ts';

function getArg(name: string): string | undefined {
  const prefix = `--${name}=`;
  const hit = process.argv.find((a) => a.startsWith(prefix));
  return hit ? hit.slice(prefix.length).trim() : undefined;
}

async function main() {
  const batchId = getArg('batch-id') || OEL_ED6_BATCH_ID;
  const actorUsername = getArg('actor') || 'cli-rollback-oel-ed6';

  const result = await rollbackOelEd6Migration(batchId, {
    roleKey: 'system',
    username: actorUsername,
  });

  console.log(JSON.stringify({ rollback: result }, null, 2));
}

main()
  .catch((err) => {
    console.error('[rollback-oel-ed6 ERROR]:', err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closeDbConnections();
  });
