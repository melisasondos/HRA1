import 'dotenv/config';
import { closeDbConnections } from '../src/db/index.ts';
import { embedPendingBookChunks } from '../src/services/bookIngestor.ts';

function parseEmbedArgs(argv: string[]): { maxPerRun: number; delayMs: number } {
  let maxPerRun = 50;
  let delayMs = 1200;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--max-per-run=')) {
      const val = Number(arg.split('=')[1]);
      if (!Number.isInteger(val) || val <= 0) {
        throw new Error(`مقدار --max-per-run نامعتبر است: ${arg}`);
      }
      maxPerRun = val;
    } else if (arg === '--max-per-run' && argv[i + 1]) {
      const val = Number(argv[i + 1]);
      if (!Number.isInteger(val) || val <= 0) {
        throw new Error(`مقدار --max-per-run نامعتبر است: ${argv[i + 1]}`);
      }
      maxPerRun = val;
      i += 1;
    } else if (arg.startsWith('--delay-ms=')) {
      const val = Number(arg.split('=')[1]);
      if (!Number.isInteger(val) || val < 0) {
        throw new Error(`مقدار --delay-ms نامعتبر است: ${arg}`);
      }
      delayMs = val;
    } else if (arg === '--delay-ms' && argv[i + 1]) {
      const val = Number(argv[i + 1]);
      if (!Number.isInteger(val) || val < 0) {
        throw new Error(`مقدار --delay-ms نامعتبر است: ${argv[i + 1]}`);
      }
      delayMs = val;
      i += 1;
    }
  }

  return { maxPerRun, delayMs };
}

async function main() {
  try {
    const { maxPerRun, delayMs } = parseEmbedArgs(process.argv.slice(2));
    const result = await embedPendingBookChunks({ maxPerRun, delayMs });

    console.log('====================================================================');
    console.log('گزارش اجرای تدریجی Embedding (npm run book:embed)');
    console.log('====================================================================');
    console.log(`مدل: ${result.embeddingModel} | بُعد ثبت‌شده: ${result.embeddingDim}`);
    console.log(`سقف این اجرا (--max-per-run): ${result.maxPerRun} | فاصله درخواست‌ها: ${result.delayMs}ms`);
    console.log(`کل chunkها در دیتابیس: ${result.totalChunksInDb}`);
    console.log(`در انتظار قبل از اجرا: ${result.pendingBeforeRun}`);
    console.log(`تکمیل‌شده در این اجرا: ${result.embeddedInRun}`);
    console.log(`مجموع دارای embedding پس از اجرا: ${result.totalEmbeddedAfterRun}`);
    console.log(`باقیمانده بدون embedding: ${result.remainingPendingCount}`);
    if (result.stoppedDueToQuota && result.stopMessage) {
      console.log(`وضعیت توقف: ${result.stopMessage}`);
    } else if (result.stopMessage) {
      console.log(`وضعیت: ${result.stopMessage}`);
    }
    console.log('====================================================================');
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`\n[book:embed ERROR] ${message}\n`);
    process.exitCode = 1;
  } finally {
    await Promise.race([
      closeDbConnections(),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
    process.exit(process.exitCode ?? 0);
  }
}

main();
