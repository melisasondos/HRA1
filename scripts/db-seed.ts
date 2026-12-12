import 'dotenv/config';
import path from 'path';
import { fileURLToPath } from 'url';
import { closeDbConnections } from '../src/db/index.ts';
import {
  seedDatabaseFromCompressedFiles,
  type SeedExecutionReport,
} from '../src/db/seedRestore.ts';

export { seedDatabaseFromCompressedFiles, type SeedExecutionReport };

function isExecutedDirectly(): boolean {
  const entry = process.argv[1] ? path.resolve(process.argv[1]) : '';
  return (
    path.basename(entry) === 'db-seed.ts' &&
    entry === path.resolve(fileURLToPath(import.meta.url))
  );
}

if (isExecutedDirectly()) {
  const argTarget = process.argv.find((a) => a.startsWith('--target-dir='));
  const targetPgliteDir = argTarget ? argTarget.slice('--target-dir='.length) : undefined;

  seedDatabaseFromCompressedFiles({ targetPgliteDir })
    .then(async (report) => {
      console.log(
        `[db:seed] Restored ${report.totalRowsRestored} rows across ${report.tablesRestored} tables in ${report.durationMs} ms.`
      );
      console.log(
        `[db:seed] Core checks: risk_factor_results=${report.countsByTable.risk_factor_results}, book_chunks=${report.countsByTable.book_chunks}, exposure_jobs=${report.countsByTable.exposure_jobs}, exposure_units=${report.countsByTable.exposure_units}`
      );
      if (!report.verifiedExactMatch) {
        console.error('[db:seed] Row count mismatches:', report.mismatches);
        process.exitCode = 1;
      }
      await closeDbConnections();
    })
    .catch(async (err) => {
      console.error('[db:seed ERROR]', err);
      await closeDbConnections().catch(() => undefined);
      process.exitCode = 1;
    });
}
