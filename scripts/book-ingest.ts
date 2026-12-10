import 'dotenv/config';
import { closeDbConnections } from '../src/db/index.ts';
import { ingestStructuredBook, type Step11Report } from '../src/services/bookIngestor.ts';

function parseCliFlags(argv: string[]): { dryRun: boolean; skipEmbeddings: boolean } {
  return {
    dryRun: argv.includes('--dry-run'),
    skipEmbeddings: argv.includes('--skip-embeddings'),
  };
}

function formatPageBadge(
  bookPage: number | null | undefined,
  pageKind: 'exact' | 'section_start' | 'range_start' | null | undefined,
  sectionPage: number | null | undefined
): string {
  const effective = bookPage ?? sectionPage ?? null;
  if (effective === null) return 'صفحه=ندارد';
  if (pageKind === 'exact') return `ص ${effective} (exact)`;
  if (pageKind === 'range_start') return `ص ${effective} یا بعد از آن (شروع گروه جدول‌ها)`;
  return `ص ${effective} (${pageKind ?? 'section_start'})`;
}

function formatStep11Report(report: Step11Report): string {
  const lines: string[] = [];
  lines.push('====================================================================');
  lines.push(
    `گزارش ایندکس کتاب دکتر جهانگیری [نسخه: v${report.bookVersion} | حالت: ${report.mode}]`
  );
  lines.push(`فایل منبع: ${report.sourceFile}`);
  lines.push('====================================================================');
  lines.push(
    report.embeddingModel
      ? `مدل embedding: ${report.embeddingModel} (ابعاد بردار: ${report.embeddingDims ?? 'نامشخص'})`
      : 'مدل embedding: غیرفعال (بدون فراخوانی API)'
  );
  lines.push(`کل chunkها: ${report.totalChunks}`);
  lines.push(
    `تعداد عناصر منابع شناسایی‌شده (element_type='references'): ${report.referenceElementsCount}`
  );
  lines.push('');

  lines.push('۱) تعداد chunk به تفکیک فصل و نوع:');
  for (const row of report.countsByChapterAndType) {
    lines.push(
      `  فصل ${row.chapterNumber} (${row.chapterTitle}): مجموع=${row.total} | text=${row.text}, table=${row.table}, formula=${row.formula}, figure_caption=${row.figure_caption}, references=${row.references}`
    );
  }
  lines.push(
    `  جمع کل: text=${report.totalsByType.text}, table=${report.totalsByType.table}, formula=${report.totalsByType.formula}, figure_caption=${report.totalsByType.figure_caption}, references=${report.totalsByType.references} (کل=${report.totalChunks})`
  );
  lines.push('');

  lines.push('۲) آمار توکن chunkها:');
  lines.push(
    `  - کمترین: ${report.tokenStats.minTokens} | میانگین: ${report.tokenStats.avgTokens} | بیشترین: ${report.tokenStats.maxTokens} | مجموع: ${report.tokenStats.totalTokens}`
  );
  lines.push(`  - تعداد chunkهای بالای ۲۰۰۰ توکن: ${report.tokenStats.over2000TokensCount}`);
  if (report.tokenStats.over2000Chunks.length > 0) {
    for (const oc of report.tokenStats.over2000Chunks) {
      lines.push(
        `    ! ${oc.chunkKey} | فصل ${oc.chapterNumber} | ${oc.chunkType} | ${oc.label ?? '-'} -> ${oc.tokenCount} توکن`
      );
    }
  }
  lines.push('');

  lines.push(`۳) جدول‌های split‌شده به بیش از ۱ chunk (${report.multiChunkTables.length} جدول):`);
  for (const t of report.multiChunkTables) {
    lines.push(
      `  - فصل ${t.chapter} | ${t.label} -> ${t.chunkCount} chunk (${t.totalChars} کاراکتر)`
    );
  }
  lines.push(`  جدول‌های بدون عنوان (${report.uncaptionedTables.length} جدول):`);
  for (const u of report.uncaptionedTables) {
    lines.push(
      `  - ordinal=${u.ordinal} | فصل ${u.chapter} | بخش=${u.sectionPath ?? '-'} | برچسب=${u.assignedLabel} | context_hint=${u.contextHint ? u.contextHint.slice(0, 70) : 'ندارد'}`
    );
  }
  lines.push('');

  lines.push('۴) وضعیت Embedding:');
  lines.push(`  - جدید/به‌روزشده موفق: ${report.embeddedSuccessCount}`);
  lines.push(`  - بازاستفاده: ${report.embeddedReusedCount}`);
  lines.push(`  - بدون embedding (در انتظار): ${report.embeddedPendingCount}`);
  lines.push(`  - ناموفق: ${report.embeddedFailedCount}`);
  lines.push('');

  lines.push(`۵) نمونه‌ی کامل ۸ chunk (${report.randomSampleChunks.length} نمونه):`);
  report.randomSampleChunks.forEach((sc, idx) => {
    lines.push(`  --- نمونه ${idx + 1}: [${sc.sampleRole}] ---`);
    lines.push(
      `  key=${sc.chunkKey} | فصل ${sc.chapterNumber} (${sc.chapterTitle}) | بخش=${sc.sectionPath ?? '-'} | نوع=${sc.chunkType} | kind=${sc.kind ?? '-'} | برچسب=${sc.label ?? '-'} | ${formatPageBadge(sc.bookPage, sc.pageKind, sc.sectionPage)} | توکن=${sc.tokenCount}`
    );
    if (sc.contextHint) {
      lines.push(`  context_hint: ${sc.contextHint}`);
    }
    lines.push('  [متن کامل chunk]:');
    lines.push(sc.content);
    lines.push('');
  });

  const inBookItems = report.searchVerification.filter((sv) => !sv.expectedNotFound);
  const outOfBookItems = report.searchVerification.filter((sv) => sv.expectedNotFound);
  const inBookHit1 = inBookItems.filter((sv) => sv.passedHit1).length;
  const inBookHit3 = inBookItems.filter((sv) => sv.passed).length;
  const outOfBookPass = outOfBookItems.filter((sv) => sv.passed).length;
  const passedCount = report.searchVerification.filter((sv) => sv.passed).length;
  lines.push(
    `۶) آزمون‌های بازیابی متنی روی eval/golden.json (کل=${passedCount}/${report.searchVerification.length} | پیدا شد صحیح hit@1=${inBookHit1}/${inBookItems.length} | hit@3=${inBookHit3}/${inBookItems.length} | پیدا نشد صحیح=${outOfBookPass}/${outOfBookItems.length}):`
  );
  for (const sv of report.searchVerification) {
    const status = sv.passed ? 'PASS' : 'FAIL';
    const expectedSummary = sv.expectedNotFound
      ? 'expected=notFound'
      : `expected=فصل ${sv.expectedChapter ?? '-'} | بخش=${sv.expectedSection ?? '-'} | برچسب=${sv.expectedLabel ?? '-'} | ص ${sv.expectedPage ?? '-'} (${sv.expectedPageKind ?? '-'})`;
    const hit1Tag = sv.expectedNotFound ? '' : ` | hit@1=${sv.passedHit1 ? 'PASS' : 'FAIL'}`;
    lines.push(
      `  [${status}] ${sv.id ?? '-'} (${sv.source}) | ${expectedSummary} | belowThreshold=${sv.belowThreshold} | topScore=${sv.topScore ?? 0}${hit1Tag}`
    );
    lines.push(`    کوئری: "${sv.query}"`);
    for (const hit of sv.hits) {
      lines.push(
        `    * id=${hit.id ?? '-'} | key=${hit.chunkKey ?? '-'} | فصل ${hit.chapterNumber} | بخش=${hit.sectionPath ?? '-'} | نوع=${hit.chunkType} | برچسب=${hit.label ?? '-'} | ${formatPageBadge(hit.bookPage, hit.pageKind, hit.sectionPage)} | امتیاز=${hit.score ?? '-'} | ${hit.contentPreview}`
      );
    }
  }
  lines.push('====================================================================');

  return lines.join('\n');
}

async function main() {
  const flags = parseCliFlags(process.argv.slice(2));
  try {
    const report = await ingestStructuredBook({
      dryRun: flags.dryRun,
      skipEmbeddings: flags.skipEmbeddings,
    });
    console.log(formatStep11Report(report));
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`\n[book:ingest ERROR] ${message}\n`);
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
