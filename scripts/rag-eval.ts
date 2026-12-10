import 'dotenv/config';
import { closeDbConnections } from '../src/db/index.ts';
import {
  evaluateGoldenItemMatch,
  loadGoldenEvalItems,
  searchBookChunksForRag,
  searchBookChunksTextOnly,
  type GoldenEvalItem,
} from '../src/services/bookIngestor.ts';
import { executeBookRagQuery } from '../src/services/bookRagService.ts';

interface SplitCounters {
  inBookTotal: number;
  inBookHit1: number;
  inBookHit3: number;
  outOfBookTotal: number;
  outOfBookCorrectNotFound: number;
  llmGroundedPassed: number;
}

function createCounters(): SplitCounters {
  return {
    inBookTotal: 0,
    inBookHit1: 0,
    inBookHit3: 0,
    outOfBookTotal: 0,
    outOfBookCorrectNotFound: 0,
    llmGroundedPassed: 0,
  };
}

function pct(num: number, den: number): number {
  return den > 0 ? Math.round((num / den) * 1000) / 10 : 0;
}

function formatPageText(
  bookPage: number | null | undefined,
  pageKind: 'exact' | 'section_start' | 'range_start' | null | undefined,
  sectionPage: number | null | undefined
): string {
  const effPage = bookPage ?? sectionPage ?? null;
  if (effPage === null) return 'ص نامشخص';
  if (pageKind === 'range_start') return `ص ${effPage} یا بعد از آن (شروع گروه جدول‌ها)`;
  return `ص ${effPage} (${pageKind ?? 'section_start'})`;
}

function printSplitSummary(label: string, c: SplitCounters, withLlm: boolean) {
  console.log(
    `  [${label}] پیدا شد صحیح — hit@1: ${c.inBookHit1}/${c.inBookTotal} (${pct(c.inBookHit1, c.inBookTotal)}%) | hit@3: ${c.inBookHit3}/${c.inBookTotal} (${pct(c.inBookHit3, c.inBookTotal)}%) | پیدا نشد صحیح: ${c.outOfBookCorrectNotFound}/${c.outOfBookTotal} (${pct(c.outOfBookCorrectNotFound, c.outOfBookTotal)}%)`
  );
  if (withLlm) {
    console.log(`  [${label}] ارزیابی پاسخ با LLM: ${c.llmGroundedPassed}/${c.inBookTotal}`);
  }
}

async function main() {
  const withLlm = process.argv.includes('--with-llm');
  const dataset = loadGoldenEvalItems();

  const totalCounters = createCounters();
  const bySplit: Record<'train' | 'test', SplitCounters> = {
    train: createCounters(),
    test: createCounters(),
  };

  console.log('====================================================================');
  console.log(`ارزیابی RAG کتاب دکتر جهانگیری (${withLlm ? 'Retrieval + LLM' : 'Retrieval-Only / بدون API'})`);
  console.log('====================================================================');

  for (const item of dataset) {
    const split: 'train' | 'test' = item.split === 'test' ? 'test' : 'train';
    const sc = bySplit[split];

    const res = await searchBookChunksForRag({
      query: item.q,
      limit: 12,
      chapterFilter: null,
      includeReferences: false,
    });

    const rawTop3 =
      res.chunks.length > 0
        ? res.chunks.slice(0, 3)
        : await searchBookChunksTextOnly({
            query: item.q,
            limit: 3,
            chapterFilter: null,
            includeReferences: false,
          });

    if (item.notFound) {
      totalCounters.outOfBookTotal += 1;
      sc.outOfBookTotal += 1;
      const passed = evaluateGoldenItemMatch(item, res, 3);
      if (passed) {
        totalCounters.outOfBookCorrectNotFound += 1;
        sc.outOfBookCorrectNotFound += 1;
      }
      console.log(
        `[${passed ? 'PASS' : 'FAIL'}] ${item.id} (${split}) | expected=در کتاب پیدا نشد | state=${res.resultState} | got=${res.belowThreshold ? 'در کتاب پیدا نشد' : `FOUND (topScore=${res.topScore})`} | belowThreshold=${res.belowThreshold} | topScore=${res.topScore}`
      );
      for (const c of rawTop3.slice(0, 3)) {
        const pageStr = formatPageText(c.bookPage, c.pageKind, c.sectionPage);
        console.log(
          `   * id=${c.id} (${c.chunkKey}) | فصل ${c.chapterNumber} | بخش=${c.sectionPath ?? '-'} | برچسب=${c.label ?? '-'} | ${pageStr} | score=${c.score} | idfCov=${c.idfCoverage} | rawCov=${c.rawCoverage}`
        );
      }
      if (res.closestSections.length > 0) {
        console.log(
          `   پیشنهاد ۳ بخش نزدیک: ${res.closestSections.map((s) => `فصل ${s.chapterNumber} (${s.sectionPath ?? s.sectionTitle ?? '-'})`).join(' | ')}`
        );
      }
    } else {
      totalCounters.inBookTotal += 1;
      sc.inBookTotal += 1;
      const top3 = res.chunks.slice(0, 3);
      const hit1Matched = evaluateGoldenItemMatch(item, res, 1);
      const hit3Matched = evaluateGoldenItemMatch(item, res, 3);

      if (hit1Matched) {
        totalCounters.inBookHit1 += 1;
        sc.inBookHit1 += 1;
      }
      if (hit3Matched) {
        totalCounters.inBookHit3 += 1;
        sc.inBookHit3 += 1;
      }

      console.log(
        `[${hit3Matched ? 'PASS' : 'FAIL'}] ${item.id} (${split}) | hit@1=${hit1Matched ? 'PASS' : 'FAIL'} | hit@3=${hit3Matched ? 'PASS' : 'FAIL'} | state=${res.resultState} | expected=فصل ${item.chapter ?? '-'} بخش ${item.section ?? '-'} ${item.label ?? ''} (ص ${item.page ?? '-'} ${item.page_kind ?? '-'}) | contains=${item.contains ?? '-'} | belowThreshold=${res.belowThreshold} | topScore=${res.topScore} | totalChunks=${res.chunks.length}`
      );
      for (const c of (top3.length > 0 ? top3 : rawTop3.slice(0, 3))) {
        const pageStr = formatPageText(c.bookPage, c.pageKind, c.sectionPage);
        console.log(
          `   * id=${c.id} (${c.chunkKey}) | فصل ${c.chapterNumber} | بخش=${c.sectionPath ?? '-'} | نوع=${c.chunkType} | برچسب=${c.label ?? '-'} | ${pageStr} | score=${c.score} | idfCov=${c.idfCoverage} | rawCov=${c.rawCoverage}`
        );
      }

      if (withLlm) {
        const ragRes = await executeBookRagQuery({
          query: item.q,
          chapterFilter: null,
          skipCache: true,
          skipLogging: true,
        });
        const okLlm = !ragRes.notFound && ragRes.citations.length > 0;
        if (okLlm) {
          totalCounters.llmGroundedPassed += 1;
          sc.llmGroundedPassed += 1;
        }
        console.log(
          `   [LLM] isGenerated=${ragRes.isGeneratedAnswer} | confidence=${ragRes.confidence} | citations=${ragRes.citations.length} | verified=${ragRes.citations.filter((x) => x.verified).length}`
        );
      }
    }
  }

  console.log('--------------------------------------------------------------------');
  console.log('خلاصه به تفکیک Train و Test:');
  printSplitSummary('Train', bySplit.train, withLlm);
  printSplitSummary('Test', bySplit.test, withLlm);
  console.log('--------------------------------------------------------------------');
  console.log(
    `پیدا شد صحیح (کل) — hit@1: ${totalCounters.inBookHit1}/${totalCounters.inBookTotal} (${pct(totalCounters.inBookHit1, totalCounters.inBookTotal)}%)`
  );
  console.log(
    `پیدا شد صحیح (کل) — hit@3: ${totalCounters.inBookHit3}/${totalCounters.inBookTotal} (${pct(totalCounters.inBookHit3, totalCounters.inBookTotal)}%)`
  );
  console.log(
    `پیدا نشد صحیح (کل) — دقت تشخیص خارج از کتاب: ${totalCounters.outOfBookCorrectNotFound}/${totalCounters.outOfBookTotal} (${pct(totalCounters.outOfBookCorrectNotFound, totalCounters.outOfBookTotal)}%)`
  );
  if (withLlm) {
    console.log(`ارزیابی پاسخ با LLM (کل): ${totalCounters.llmGroundedPassed}/${totalCounters.inBookTotal}`);
  }
  console.log('====================================================================');

  if (
    totalCounters.inBookHit3 < totalCounters.inBookTotal ||
    totalCounters.outOfBookCorrectNotFound < totalCounters.outOfBookTotal
  ) {
    process.exitCode = 1;
  }
}

main()
  .catch((err) => {
    console.error('[rag:eval ERROR]', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await Promise.race([
      closeDbConnections(),
      new Promise((resolve) => setTimeout(resolve, 1500)),
    ]);
    process.exit(process.exitCode ?? 0);
  });
