import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ragQueryLogs, ragSearchSettings } from '../db/schema.ts';
import {
  DEFAULT_RAG_FOUND_MIN_SCORE,
  DEFAULT_RAG_UNCERTAIN_MIN_SCORE,
  DEFAULT_STRUCTURED_BOOK_PATH,
  buildBookChunksFromStructuredJson,
  classifyRagSearchState,
  validateRagThresholds,
  type BookTextSearchHit,
} from './bookIngestor.ts';

function makeHit(overrides: Partial<BookTextSearchHit> = {}): BookTextSearchHit {
  return {
    id: 1,
    bookVersion: 2,
    chunkKey: 'ch8_table_839_p1',
    chapterNumber: 8,
    chapterTitle: 'فصل هشتم',
    sectionPath: '8.3.3',
    sectionTitle: 'ارزیابی ریسک صدا',
    level: 3,
    kind: null,
    bookPage: 192,
    pageKind: 'exact',
    sectionPage: null,
    hasImage: false,
    contextHint: null,
    chunkType: 'table',
    label: 'جدول ۸-۱۱',
    caption: 'درجه مدت مواجهه',
    content: 'مدت مواجهه ۵ ساعت درجه EDR برابر ۳ است',
    score: 8.5,
    rawCoverage: 1,
    idfCoverage: 0.85,
    matchedTokenCount: 4,
    totalTokenCount: 4,
    contentPreview: 'مدت مواجهه ۵ ساعت',
    ...overrides,
  };
}

describe('Book RAG Three-State Classification, Thresholds & Zero-PII Schema', () => {
  it('classifies search hits into found / uncertain / notFound according to two thresholds and lexical guards', () => {
    assert.equal(DEFAULT_RAG_UNCERTAIN_MIN_SCORE, 3.2);
    assert.equal(DEFAULT_RAG_FOUND_MIN_SCORE, 5.5);

    // No hit -> notFound
    assert.equal(
      classifyRagSearchState({
        topHit: undefined,
        retrievalMode: 'text-only',
      }),
      'notFound'
    );

    // Below uncertainMinScore -> notFound
    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 3.19 }),
        retrievalMode: 'text-only',
        uncertainMinScore: 3.2,
        foundMinScore: 5.5,
      }),
      'notFound'
    );

    // Between uncertainMinScore and foundMinScore -> uncertain
    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 3.2 }),
        retrievalMode: 'text-only',
        uncertainMinScore: 3.2,
        foundMinScore: 5.5,
      }),
      'uncertain'
    );

    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 5.499 }),
        retrievalMode: 'text-only',
        uncertainMinScore: 3.2,
        foundMinScore: 5.5,
      }),
      'uncertain'
    );

    // At or above foundMinScore -> found
    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 5.5 }),
        retrievalMode: 'text-only',
        uncertainMinScore: 3.2,
        foundMinScore: 5.5,
      }),
      'found'
    );

    // Custom admin thresholds shift boundaries immediately
    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 6.1 }),
        retrievalMode: 'text-only',
        uncertainMinScore: 4.5,
        foundMinScore: 7.0,
      }),
      'uncertain'
    );

    // Guards force notFound even if score >= foundMinScore
    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 9.0, idfCoverage: 0.419 }),
        retrievalMode: 'text-only',
      }),
      'notFound'
    );

    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 9.0, matchedTokenCount: 1, totalTokenCount: 4 }),
        retrievalMode: 'text-only',
      }),
      'notFound'
    );

    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 7.0 }),
        retrievalMode: 'text-only',
        expansionPlan: {
          baseTokens: ['قانون', 'مالیات', 'ارزش', 'افزوده'],
          tokenEquivalents: new Map(),
          additiveAcronyms: [],
          allSqlSearchTokens: [],
          corpusAbsentLexicalRatio: 0.25,
          corpusAbsentLexicalTokens: ['مالیات'],
        },
      }),
      'notFound'
    );

    // Missing explicit cited identifier ('ماده ۹۱') -> notFound
    assert.equal(
      classifyRagSearchState({
        topHit: makeHit({ score: 6.8 }),
        retrievalMode: 'text-only',
        query: 'ماده‌ی ۹۱ قانون کار ایران چه می‌گوید؟',
        hits: [makeHit({ score: 6.8, content: 'قانون کار و ایمنی کارگران' })],
      }),
      'notFound'
    );
  });

  it('validates admin search thresholds cleanly and rejects invalid bounds', () => {
    const valid = validateRagThresholds({ uncertainMinScore: '3.25', foundMinScore: 6.1234 });
    assert.deepEqual(valid, { uncertainMinScore: 3.25, foundMinScore: 6.123 });

    assert.throws(() => validateRagThresholds({ uncertainMinScore: 6, foundMinScore: 5 }));
    assert.throws(() => validateRagThresholds({ uncertainMinScore: -0.1, foundMinScore: 5 }));
    assert.throws(() => validateRagThresholds({ uncertainMinScore: 3, foundMinScore: 55 }));
    assert.throws(() => validateRagThresholds({ uncertainMinScore: 'abc', foundMinScore: 5 }));
  });

  it('preserves range_start and updated Chapter 8 pages from extracted book_structured_v2.json', () => {
    const { chunks } = buildBookChunksFromStructuredJson(DEFAULT_STRUCTURED_BOOK_PATH);
    assert.equal(chunks.length, 664);

    const expectedRangeStartPages: Array<[string, number]> = [
      ['ch8_table_813_p1', 187],
      ['ch8_table_815_p1', 187],
      ['ch8_table_817_p1', 187],
      ['ch8_table_819_p1', 187],
      ['ch8_table_822_p1', 188],
      ['ch8_table_824_p1', 188],
      ['ch8_table_826_p1', 188],
    ];
    for (const [key, expectedPage] of expectedRangeStartPages) {
      const chunk = chunks.find((c) => c.chunkKey === key);
      assert.ok(chunk, `Expected chunk ${key}`);
      assert.equal(chunk.pageKind, 'range_start');
      assert.equal(chunk.bookPage, expectedPage);
    }

    const t89 = chunks.find((c) => c.chunkKey === 'ch8_table_828_p1');
    assert.ok(t89);
    assert.equal(t89.bookPage, 190);
    assert.equal(t89.pageKind, 'exact');

    const t814 = chunks.find((c) => c.chunkKey === 'ch8_table_845_p1');
    assert.ok(t814);
    assert.equal(t814.bookPage, 193);
    assert.equal(t814.pageKind, 'exact');
  });

  it('stores zero PII columns in rag_query_logs and exposes two threshold columns in rag_search_settings', () => {
    const logCols = Object.keys(ragQueryLogs);
    const forbiddenPiiCols = [
      'userId',
      'user_id',
      'username',
      'email',
      'ipAddress',
      'ip_address',
      'workerName',
      'worker_name',
      'personnelCode',
      'nationalId',
      'phone',
      'role',
    ];
    for (const piiCol of forbiddenPiiCols) {
      assert.equal(logCols.includes(piiCol), false, `Unexpected PII column in ragQueryLogs: ${piiCol}`);
    }

    assert.ok(logCols.includes('queryText'));
    assert.ok(logCols.includes('topScore'));
    assert.ok(logCols.includes('resultState'));
    assert.ok(logCols.includes('feedback'));

    const settingsCols = Object.keys(ragSearchSettings);
    assert.ok(settingsCols.includes('uncertainMinScore'));
    assert.ok(settingsCols.includes('foundMinScore'));
  });
});
