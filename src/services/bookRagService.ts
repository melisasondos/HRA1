import { normalizePersianForSearch } from './persianNormalize.ts';
import {
  logAnonymousRagSearch,
  searchBookChunksForRag,
  type BookClosestSectionSuggestion,
  type BookTextSearchHit,
  type RagResultState,
} from './bookIngestor.ts';

export interface BookRagCitation {
  chunkId: number;
  chunkKey: string;
  chapter: number;
  sectionPath: string | null;
  label: string | null;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage?: number | null;
  displayRef: string;
  quote: string;
  verified: boolean;
}

export interface BookRagRetrievedSource {
  id: number;
  chunkKey: string;
  chapterNumber: number;
  chapterTitle: string;
  sectionPath: string | null;
  sectionTitle: string | null;
  chunkType: string;
  label: string | null;
  caption: string | null;
  bookPage: number | null;
  pageKind: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage: number | null;
  content: string;
  score: number;
  isSiblingExpansion?: boolean;
}

export interface BookRagQueryResult {
  query: string;
  answer: string;
  isGeneratedAnswer: boolean;
  generationStatusLabel: string | null;
  notFound: boolean;
  resultState: RagResultState;
  topScore: number;
  uncertainWarning: string | null;
  queryLogId: number | null;
  confidence: 'high' | 'medium' | 'low';
  citations: BookRagCitation[];
  retrievedChunks: BookRagRetrievedSource[];
  suggestedSections: BookClosestSectionSuggestion[];
  retrievalMode: 'hybrid-rrf' | 'text-only';
  modelUsed: string | null;
  cached: boolean;
  latencyMs: number;
  timestamp: string;
}

interface CacheEntry {
  expiresAt: number;
  value: BookRagQueryResult;
}

const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const MAX_CACHE_ENTRIES = 300;
const ragResponseCache = new Map<string, CacheEntry>();

export function clearRagResponseCache(): void {
  ragResponseCache.clear();
}

const RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const RATE_LIMIT_MAX_REQUESTS = 30;
const userRateBuckets = new Map<string, number[]>();

export function checkRagUserRateLimit(userKey: string): {
  allowed: boolean;
  remaining: number;
  retryAfterSec: number;
} {
  const now = Date.now();
  const windowStart = now - RATE_LIMIT_WINDOW_MS;
  const timestamps = (userRateBuckets.get(userKey) ?? []).filter((t) => t > windowStart);

  if (timestamps.length >= RATE_LIMIT_MAX_REQUESTS) {
    const oldest = timestamps[0] ?? now;
    const retryAfterSec = Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000));
    userRateBuckets.set(userKey, timestamps);
    return { allowed: false, remaining: 0, retryAfterSec };
  }

  timestamps.push(now);
  userRateBuckets.set(userKey, timestamps);
  return {
    allowed: true,
    remaining: Math.max(0, RATE_LIMIT_MAX_REQUESTS - timestamps.length),
    retryAfterSec: 0,
  };
}

export function formatPersianCitationRef(params: {
  chapter: number;
  sectionPath: string | null;
  label: string | null;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage?: number | null;
}): string {
  const parts = [`فصل ${params.chapter}`];
  if (params.sectionPath) {
    parts.push(`بخش ${params.sectionPath}`);
  }
  if (params.label) {
    parts.push(params.label);
  }
  const effectivePage = params.bookPage ?? params.sectionPage ?? null;
  if (effectivePage != null) {
    if (params.pageKind === 'exact' && params.bookPage != null) {
      parts.push(`ص ${effectivePage}`);
    } else if (params.pageKind === 'range_start') {
      parts.push(`ص ${effectivePage} یا بعد از آن (شروع گروه جدول‌ها)`);
    } else {
      parts.push(`ص ${effectivePage} (شروع بخش)`);
    }
  }
  return parts.join('، ');
}

function buildFallbackSnippetQuote(content: string): string {
  const clean = content
    .replace(/\|/g, ' ')
    .replace(/[-]{3,}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const words = clean.split(' ').filter(Boolean);
  return words.slice(0, 26).join(' ');
}

function buildRetrievalOnlyCitations(chunks: BookTextSearchHit[]): BookRagCitation[] {
  return chunks.slice(0, 6).map((ch) => ({
    chunkId: ch.id,
    chunkKey: ch.chunkKey,
    chapter: ch.chapterNumber,
    sectionPath: ch.sectionPath,
    label: ch.label,
    bookPage: ch.bookPage,
    pageKind: ch.pageKind,
    sectionPage: ch.sectionPage,
    displayRef: formatPersianCitationRef({
      chapter: ch.chapterNumber,
      sectionPath: ch.sectionPath,
      label: ch.label,
      bookPage: ch.bookPage,
      pageKind: ch.pageKind,
      sectionPage: ch.sectionPage,
    }),
    quote: buildFallbackSnippetQuote(ch.content),
    verified: true,
  }));
}

function buildLocalGroundedAnswer(chunks: BookTextSearchHit[]): string {
  const top = chunks.slice(0, 3);
  if (top.length === 0) return 'در کتاب پیدا نشد';

  const lines: string[] = [
    'مستندات مرتبط مستقیماً از پایگاه داده محلی کتاب دکتر مهدی جهانگیری بازیابی شد:',
  ];

  top.forEach((ch, idx) => {
    const refLabel = formatPersianCitationRef({
      chapter: ch.chapterNumber,
      sectionPath: ch.sectionPath,
      label: ch.label,
      bookPage: ch.bookPage,
      pageKind: ch.pageKind,
      sectionPage: ch.sectionPage,
    });
    const snippet = ch.content
      .replace(/\|/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 260);
    lines.push(
      `${idx + 1}. **${refLabel}** (${ch.chapterTitle}):\n${snippet}${ch.content.length > 260 ? '…' : ''}`
    );
  });

  return lines.join('\n\n');
}

function mapRetrievedSources(chunks: BookTextSearchHit[]): BookRagRetrievedSource[] {
  return chunks.map((ch) => ({
    id: ch.id,
    chunkKey: ch.chunkKey,
    chapterNumber: ch.chapterNumber,
    chapterTitle: ch.chapterTitle,
    sectionPath: ch.sectionPath,
    sectionTitle: ch.sectionTitle,
    chunkType: ch.chunkType,
    label: ch.label,
    caption: ch.caption,
    bookPage: ch.bookPage,
    pageKind: ch.pageKind,
    sectionPage: ch.sectionPage,
    content: ch.content,
    score: ch.score,
    isSiblingExpansion: ch.isSiblingExpansion,
  }));
}

async function safeLogAnonymousQuery(params: {
  skipLogging?: boolean;
  queryText: string;
  chapterFilter: number | null;
  retrievalMode: 'hybrid-rrf' | 'text-only';
  topScore: number;
  resultState: RagResultState;
}): Promise<number | null> {
  if (params.skipLogging) return null;
  try {
    const id = await logAnonymousRagSearch({
      queryText: params.queryText,
      chapterFilter: params.chapterFilter,
      retrievalMode: params.retrievalMode,
      topScore: params.topScore,
      resultState: params.resultState,
    });
    return id > 0 ? id : null;
  } catch (err) {
    console.warn('[Book RAG] Failed to record anonymous search log:', err);
    return null;
  }
}

export async function executeBookRagQuery(params: {
  query: string;
  chapterFilter?: number | null;
  includeReferences?: boolean;
  skipCache?: boolean;
  skipLogging?: boolean;
}): Promise<BookRagQueryResult> {
  const startTime = Date.now();
  const cleanQuery = params.query.trim();
  const chapterFilter =
    typeof params.chapterFilter === 'number' &&
    Number.isInteger(params.chapterFilter) &&
    params.chapterFilter >= 1 &&
    params.chapterFilter <= 16
      ? params.chapterFilter
      : null;
  const includeReferences = Boolean(params.includeReferences);

  const cacheKey = JSON.stringify({
    q: normalizePersianForSearch(cleanQuery),
    ch: chapterFilter,
    ref: includeReferences,
    gen: 'offline-fts-bm25',
  });

  if (!params.skipCache) {
    const cached = ragResponseCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      const logId = await safeLogAnonymousQuery({
        skipLogging: params.skipLogging,
        queryText: cleanQuery,
        chapterFilter,
        retrievalMode: cached.value.retrievalMode,
        topScore: cached.value.topScore,
        resultState: cached.value.resultState,
      });
      return {
        ...cached.value,
        queryLogId: logId,
        cached: true,
        latencyMs: Date.now() - startTime,
        timestamp: new Date().toISOString(),
      };
    }
  }

  const retrieval = await searchBookChunksForRag({
    query: cleanQuery,
    limit: 12,
    chapterFilter,
    includeReferences,
  });

  const resultState: RagResultState =
    retrieval.resultState === 'uncertain' || retrieval.resultState === 'found'
      ? retrieval.resultState
      : 'notFound';
  const uncertainWarning =
    resultState === 'uncertain' ? 'ممکن است مرتبط نباشد' : null;

  // Below relevance threshold -> "در کتاب پیدا نشد"
  if (resultState === 'notFound' || retrieval.belowThreshold || retrieval.chunks.length === 0) {
    const logId = await safeLogAnonymousQuery({
      skipLogging: params.skipLogging,
      queryText: cleanQuery,
      chapterFilter,
      retrievalMode: retrieval.retrievalMode,
      topScore: retrieval.topScore,
      resultState: 'notFound',
    });

    const notFoundResult: BookRagQueryResult = {
      query: cleanQuery,
      answer: 'در کتاب پیدا نشد',
      isGeneratedAnswer: false,
      generationStatusLabel: null,
      notFound: true,
      resultState: 'notFound',
      topScore: retrieval.topScore,
      uncertainWarning: null,
      queryLogId: logId,
      confidence: 'low',
      citations: [],
      retrievedChunks: [],
      suggestedSections: retrieval.closestSections,
      retrievalMode: retrieval.retrievalMode,
      modelUsed: 'offline-local-fts',
      cached: false,
      latencyMs: Date.now() - startTime,
      timestamp: new Date().toISOString(),
    };

    if (!params.skipCache) {
      if (ragResponseCache.size >= MAX_CACHE_ENTRIES) {
        const firstKey = ragResponseCache.keys().next().value;
        if (firstKey) ragResponseCache.delete(firstKey);
      }
      ragResponseCache.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        value: { ...notFoundResult, queryLogId: null },
      });
    }
    return notFoundResult;
  }

  const retrievedSources = mapRetrievedSources(retrieval.chunks);
  const logId = await safeLogAnonymousQuery({
    skipLogging: params.skipLogging,
    queryText: cleanQuery,
    chapterFilter,
    retrievalMode: retrieval.retrievalMode,
    topScore: retrieval.topScore,
    resultState,
  });

  const offlineResult: BookRagQueryResult = {
    query: cleanQuery,
    answer: buildLocalGroundedAnswer(retrieval.chunks),
    isGeneratedAnswer: false,
    generationStatusLabel: 'جستجوی محلی (آفلاین)',
    notFound: false,
    resultState,
    topScore: retrieval.topScore,
    uncertainWarning,
    queryLogId: logId,
    confidence: resultState === 'found' ? 'high' : 'medium',
    citations: buildRetrievalOnlyCitations(retrieval.chunks),
    retrievedChunks: retrievedSources,
    suggestedSections: [],
    retrievalMode: retrieval.retrievalMode,
    modelUsed: 'offline-local-fts',
    cached: false,
    latencyMs: Date.now() - startTime,
    timestamp: new Date().toISOString(),
  };

  if (!params.skipCache) {
    if (ragResponseCache.size >= MAX_CACHE_ENTRIES) {
      const firstKey = ragResponseCache.keys().next().value;
      if (firstKey) ragResponseCache.delete(firstKey);
    }
    ragResponseCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      value: { ...offlineResult, queryLogId: null },
    });
  }

  return offlineResult;
}
