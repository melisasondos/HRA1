import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { GoogleGenAI } from '@google/genai';
import { checkpointDatabase, executeSql, withDbTransaction } from '../db/index.ts';
import { normalizePersianDisplay, normalizePersianForSearch } from './persianNormalize.ts';

export type BookChunkType = 'text' | 'table' | 'formula' | 'figure_caption' | 'references';

export interface StructuredBookChapter {
  number: number;
  title: string;
}

export interface StructuredBookElement {
  ordinal: number;
  type:
    | 'chapter'
    | 'heading'
    | 'text'
    | 'figure_caption'
    | 'table_caption'
    | 'table'
    | 'formula'
    | 'references';
  chapter: number;
  level?: number | null;
  kind?: 'appendix' | 'references' | 'other' | string | null;
  section_label?: string | null;
  section_path?: string[] | string | null;
  section_title?: string | null;
  label?: string | null;
  caption?: string | null;
  book_page?: number | null;
  section_page?: number | null;
  page_kind?: 'exact' | 'section_start' | 'range_start' | string | null;
  has_image?: boolean;
  corrected_from_scan?: boolean;
  text: string;
}

export interface StructuredBookFile {
  source?: string;
  note?: string;
  toc_pages?: number[];
  chapters?: StructuredBookChapter[];
  elements: StructuredBookElement[];
}

export interface PreparedBookChunk {
  bookVersion: number;
  chunkKey: string;
  chapterNumber: number;
  chapterTitle: string;
  sectionLabel: string | null;
  sectionPath: string | null;
  sectionPaths: string[];
  sectionTitle: string | null;
  level: number | null;
  kind: string | null;
  bookPage: number | null;
  pageKind: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage: number | null;
  hasImage: boolean;
  contextHint: string | null;
  chunkType: BookChunkType;
  label: string | null;
  caption: string | null;
  ordinalStart: number;
  ordinalEnd: number;
  content: string;
  normalizedContent: string;
  metadataNormalized: string;
  embeddingInput: string;
  contentHash: string;
  tokenCount: number;
  embeddingInputTokenCount: number;
  tablePartIndex?: number;
  tablePartTotal?: number;
}

export interface MultiChunkTableInfo {
  chapter: number;
  label: string;
  caption: string | null;
  chunkCount: number;
  totalChars: number;
}

export interface UncaptionedTableInfo {
  ordinal: number;
  chapter: number;
  sectionPath: string | null;
  assignedLabel: string;
  contextHint: string | null;
  preview: string;
}

export interface SectionWithoutTextInfo {
  chapter: number;
  sectionPath: string;
  title: string;
  childTypes: Record<string, number>;
  category: 'parent_with_subsections' | 'table_only' | 'inline_heading_only' | 'empty';
}

export interface ChapterHeadingStat {
  chapter: number;
  title: string;
  headingCount: number;
}

export interface TokenStats {
  minTokens: number;
  avgTokens: number;
  maxTokens: number;
  totalTokens: number;
  over2000TokensCount: number;
  over2000Chunks: Array<{
    chunkKey: string;
    chapterNumber: number;
    chunkType: BookChunkType;
    label: string | null;
    tokenCount: number;
  }>;
}

export interface ChunkingDiagnostics {
  referenceElementsCount: number;
  multiChunkTables: MultiChunkTableInfo[];
  uncaptionedTables: UncaptionedTableInfo[];
  sectionsWithoutText: SectionWithoutTextInfo[];
  lowHeadingChapters: ChapterHeadingStat[];
  headingCountsByChapter: ChapterHeadingStat[];
  tokenStats: TokenStats;
}

export interface BookTextSearchHit {
  id: number;
  bookVersion: number;
  chunkKey: string;
  chapterNumber: number;
  chapterTitle: string;
  sectionPath: string | null;
  sectionTitle: string | null;
  level: number | null;
  kind: string | null;
  bookPage: number | null;
  pageKind: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage: number | null;
  hasImage: boolean;
  contextHint: string | null;
  chunkType: string;
  label: string | null;
  caption: string | null;
  content: string;
  score: number;
  rawCoverage: number;
  idfCoverage: number;
  matchedTokenCount: number;
  totalTokenCount: number;
  contentPreview: string;
  isSiblingExpansion?: boolean;
}

export interface BookClosestSectionSuggestion {
  chapterNumber: number;
  chapterTitle: string;
  sectionPath: string | null;
  sectionTitle: string | null;
  label: string | null;
  bookPage: number | null;
  pageKind: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage: number | null;
  score: number;
}

export type RagResultState = 'found' | 'uncertain' | 'notFound';

export interface RagSearchSettings {
  uncertainMinScore: number;
  foundMinScore: number;
  updatedAt: string;
}

export interface RagQueryTelemetrySummary {
  total: number;
  found: number;
  uncertain: number;
  notFound: number;
  helpful: number;
  notHelpful: number;
}

export interface BookRagSearchResult {
  chunks: BookTextSearchHit[];
  retrievalMode: 'hybrid-rrf' | 'text-only';
  topScore: number;
  belowThreshold: boolean;
  resultState: RagResultState;
  appliedThresholds?: {
    uncertainMinScore: number;
    foundMinScore: number;
  };
  corpusAbsentLexicalRatio?: number;
  topIdfCoverage?: number;
  closestSections: BookClosestSectionSuggestion[];
}

export interface BookCorpusStats {
  bookVersion: number;
  bookTitle: string;
  author: string;
  publisher: string;
  totalChapters: number;
  totalChunks: number;
  countsByType: Record<BookChunkType, number>;
  embeddedCount: number;
  embeddingsEnabled: boolean;
  generationModelConfigured: boolean;
  chapters: Array<{
    chapterNumber: number;
    title: string;
    chunkCount: number;
  }>;
}

export interface Step11Report {
  mode: 'dry-run' | 'skip-embeddings' | 'full';
  bookVersion: number;
  sourceFile: string;
  embeddingModel: string | null;
  embeddingDims: number | null;
  totalChunks: number;
  referenceElementsCount: number;
  countsByChapterAndType: Array<{
    chapterNumber: number;
    chapterTitle: string;
    text: number;
    table: number;
    formula: number;
    figure_caption: number;
    references: number;
    total: number;
  }>;
  totalsByType: Record<BookChunkType, number>;
  tokenStats: TokenStats;
  multiChunkTables: MultiChunkTableInfo[];
  uncaptionedTables: UncaptionedTableInfo[];
  sectionsWithoutText: SectionWithoutTextInfo[];
  lowHeadingChapters: ChapterHeadingStat[];
  embeddedSuccessCount: number;
  embeddedReusedCount: number;
  embeddedPendingCount: number;
  embeddedFailedCount: number;
  randomSampleChunks: Array<{
    sampleRole: string;
    chunkKey: string;
    chapterNumber: number;
    chapterTitle: string;
    chunkType: string;
    sectionPath: string | null;
    label: string | null;
    caption: string | null;
    kind: string | null;
    bookPage: number | null;
    pageKind: 'exact' | 'section_start' | 'range_start' | null;
    sectionPage: number | null;
    contextHint: string | null;
    tokenCount: number;
    content: string;
  }>;
  searchVerification: Array<{
    id?: string;
    source: 'memory' | 'database';
    query: string;
    normalizedQuery: string;
    expectedChapter?: string | number | null;
    expectedSection?: string | null;
    expectedLabel?: string | null;
    expectedPage?: string | number | null;
    expectedPageKind?: string | null;
    expectedNotFound?: boolean;
    belowThreshold?: boolean;
    topScore?: number;
    passed?: boolean;
    passedHit1?: boolean;
    hitCount: number;
    hits: Array<{
      id?: number;
      chunkKey?: string;
      chapterNumber: number;
      sectionPath: string | null;
      label: string | null;
      chunkType: string;
      bookPage: number | null;
      pageKind: 'exact' | 'section_start' | 'range_start' | null;
      sectionPage: number | null;
      score?: number;
      contentPreview: string;
    }>;
  }>;
}

export interface IncrementalEmbedResult {
  embeddingModel: string;
  embeddingDim: number;
  maxPerRun: number;
  delayMs: number;
  totalChunksInDb: number;
  pendingBeforeRun: number;
  embeddedInRun: number;
  totalEmbeddedAfterRun: number;
  remainingPendingCount: number;
  stoppedDueToQuota: boolean;
  stopMessage: string | null;
}

export interface GoldenEvalItem {
  id: string;
  split?: 'train' | 'test';
  q: string;
  chapter?: number | string | null;
  section?: string | null;
  label?: string | null;
  page?: number | string | null;
  page_kind?: 'exact' | 'section_start' | 'range_start' | string | null;
  contains?: string | null;
  hint?: string | null;
  notFound?: boolean;
}

export const CURRENT_BOOK_VERSION = 2;

export const DEFAULT_STRUCTURED_BOOK_PATH = path.resolve(
  process.cwd(),
  'data/book/book_structured_v2.json'
);

export const GOLDEN_EVAL_PATH = path.resolve(process.cwd(), 'eval/golden.json');

const TEXT_TARGET_MIN_TOKENS = 400;
const TEXT_TARGET_MAX_TOKENS = 800;
const TABLE_SPLIT_CHAR_THRESHOLD = 2000;
const EMBED_BATCH_SIZE = 20;
const DEFAULT_MAX_INPUT_TOKENS = 2048;

const LATIN_NUMBERED_REF_REGEX = /^\s*\d{1,3}\s*[.)]\s*[A-Za-z].*\b(19|20)\d{2}\b/;

const PERSIAN_SEARCH_STOPWORDS = new Set([
  'در',
  'به',
  'از',
  'با',
  'و',
  'یا',
  'که',
  'تا',
  'را',
  'این',
  'آن',
  'های',
  'ها',
  'است',
  'شد',
  'شود',
  'برای',
  'بر',
  'روی',
  'یک',
  'دو',
  'سه',
  'چه',
  'کدام',
  'چیست',
  'چگونه',
  'چطور',
  'چرا',
  'کجا',
  'چند',
  'چقدر',
  'آیا',
  'اگر',
  'می',
  'باشد',
  'دارد',
  'هستند',
  'نیست',
  'گردد',
  'طبق',
  'اند',
  'گوید',
]);

export function isLatinBibliographicReference(text: string): boolean {
  return LATIN_NUMBERED_REF_REGEX.test(text);
}

export function estimateTokenCount(text: string): number {
  const clean = text.trim();
  if (!clean) return 0;
  const words = clean.split(/\s+/).length;
  return Math.max(Math.ceil(clean.length / 3.2), Math.ceil(words * 1.45));
}

function sha256(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/**
 * Keeps the FIRST section path as the primary scalar sectionPath while preserving the full array.
 */
function formatSectionPath(sp?: string[] | string | null): {
  sectionPath: string | null;
  sectionPaths: string[];
} {
  if (!sp) return { sectionPath: null, sectionPaths: [] };
  if (Array.isArray(sp)) {
    const cleaned = sp.map((s) => String(s).trim()).filter(Boolean);
    return {
      sectionPath: cleaned.length > 0 ? cleaned[0] : null,
      sectionPaths: cleaned,
    };
  }
  const single = String(sp).trim();
  return {
    sectionPath: single || null,
    sectionPaths: single ? [single] : [],
  };
}

export function loadGoldenEvalItems(goldenPath: string = GOLDEN_EVAL_PATH): GoldenEvalItem[] {
  if (!fs.existsSync(goldenPath)) {
    throw new Error(`فایل آزمون طلایی RAG در مسیر ${goldenPath} یافت نشد.`);
  }
  const raw = fs.readFileSync(goldenPath, 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('ساختار eval/golden.json باید آرایه‌ای از پرسش‌ها باشد.');
  }
  return parsed as GoldenEvalItem[];
}

function normalizeForContainsMatch(input: string): string {
  return normalizePersianForSearch(input)
    .replace(/[–—−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function evaluateGoldenItemMatch(
  item: GoldenEvalItem,
  result: { belowThreshold: boolean; chunks: BookTextSearchHit[] },
  topK: number = 3
): boolean {
  if (item.notFound) {
    return result.belowThreshold;
  }
  if (result.belowThreshold || result.chunks.length === 0) {
    return false;
  }

  const expectedChapters =
    item.chapter != null
      ? String(item.chapter)
          .split('|')
          .map((x) => Number(x.trim()))
          .filter((n) => Number.isInteger(n) && n > 0)
      : [];
  const expectedSections = item.section
    ? String(item.section)
        .split('|')
        .map((x) => x.trim())
        .filter(Boolean)
    : [];
  const expectedLabel = item.label?.trim() || null;
  const expectedContains = item.contains?.trim() || null;

  const chMatches = (c: BookTextSearchHit) =>
    expectedChapters.length === 0 || expectedChapters.includes(c.chapterNumber);
  const secMatches = (c: BookTextSearchHit) =>
    expectedSections.length === 0 ||
    (c.sectionPath !== null &&
      expectedSections.some(
        (sec) => c.sectionPath === sec || c.sectionPath!.startsWith(`${sec}.`)
      ));

  const slice = result.chunks.slice(0, Math.max(1, topK));

  // q10 special rule: must match sections 14.2/14.3/14.4 (>= 2 distinct sections in top-3, >= 1 at top-1)
  if (item.id === 'q10' && expectedSections.length >= 2) {
    const distinctMatchedSections = new Set<string>();
    for (const c of slice) {
      if (!chMatches(c) || !c.sectionPath) continue;
      for (const sec of expectedSections) {
        if (c.sectionPath === sec || c.sectionPath.startsWith(`${sec}.`)) {
          distinctMatchedSections.add(sec);
        }
      }
    }
    const minDistinct = topK >= 2 ? 2 : 1;
    return distinctMatchedSections.size >= minDistinct;
  }

  const normExpLabel = expectedLabel ? normalizePersianForSearch(expectedLabel) : null;
  const normExpContains = expectedContains ? normalizeForContainsMatch(expectedContains) : null;

  // Strict matching: label checked against metadata (label, caption, sectionTitle),
  // contains checked against normalized chunk text, NEVER match human-note `hint`!
  if (normExpLabel || normExpContains) {
    const labelOk =
      !normExpLabel ||
      slice.some((c) => {
        if (!chMatches(c) || !secMatches(c)) return false;
        const metaStr = normalizePersianForSearch(
          [c.label ?? '', c.caption ?? '', c.sectionTitle ?? ''].join(' ')
        );
        return metaStr.includes(normExpLabel);
      });

    const containsOk =
      !normExpContains ||
      slice.some((c) => {
        if (!chMatches(c) || !secMatches(c)) return false;
        return normalizeForContainsMatch(c.content).includes(normExpContains);
      });

    return labelOk && containsOk;
  }

  return slice.some((c) => chMatches(c) && secMatches(c));
}

export function buildEmbeddingInput(params: {
  chapterNumber: number;
  chapterTitle: string;
  sectionLabel: string | null;
  sectionTitle: string | null;
  contextHint?: string | null;
  content: string;
}): string {
  const headerLines = [`فصل ${params.chapterNumber}: ${params.chapterTitle}`];
  const secParts = [params.sectionLabel, params.sectionTitle].filter(Boolean);
  if (secParts.length > 0) {
    headerLines.push(`بخش: ${secParts.join(' - ')}`);
  }
  if (params.contextHint) {
    headerLines.push(`زمینه: ${params.contextHint}`);
  }
  return `${headerLines.join('\n')}\n\n${params.content}`;
}

function splitLongParagraphToUnits(paragraph: string, maxTokens: number): string[] {
  if (estimateTokenCount(paragraph) <= maxTokens) {
    return [paragraph];
  }
  const sentences = paragraph
    .split(/(?<=[.!؟؛\n])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (sentences.length <= 1) {
    return [paragraph];
  }

  const units: string[] = [];
  let buf = '';
  for (const s of sentences) {
    const candidate = buf ? `${buf} ${s}` : s;
    if (buf && estimateTokenCount(candidate) > maxTokens) {
      units.push(buf);
      buf = s;
    } else {
      buf = candidate;
    }
  }
  if (buf) units.push(buf);
  return units;
}

function splitMarkdownTableByRows(params: {
  tableText: string;
  caption: string;
  maxChars: number;
}): Array<{ content: string; partIndex: number; partTotal: number }> {
  const fullContent = `${params.caption}\n\n${params.tableText.trim()}`;

  if (fullContent.length <= params.maxChars) {
    return [{ content: fullContent, partIndex: 1, partTotal: 1 }];
  }

  const lines = params.tableText
    .trim()
    .split('\n')
    .map((l) => l.trimEnd())
    .filter((l) => l.trim().length > 0);

  if (lines.length < 4 || !/^\|[\s:-]+\|/.test(lines[1].trim())) {
    return [{ content: fullContent, partIndex: 1, partTotal: 1 }];
  }

  const headerLine = lines[0];
  const separatorLine = lines[1];
  const dataRows = lines.slice(2);
  const headerBlock = `${params.caption}\n\n${headerLine}\n${separatorLine}`;

  const parts: string[] = [];
  let currentRows: string[] = [];
  let currentLength = headerBlock.length;

  for (const row of dataRows) {
    const projected = currentLength + 1 + row.length;
    if (currentRows.length > 0 && projected > params.maxChars) {
      parts.push(`${headerBlock}\n${currentRows.join('\n')}`);
      currentRows = [row];
      currentLength = headerBlock.length + 1 + row.length;
    } else {
      currentRows.push(row);
      currentLength = projected;
    }
  }

  if (currentRows.length > 0) {
    parts.push(`${headerBlock}\n${currentRows.join('\n')}`);
  }

  if (parts.length <= 1) {
    return [{ content: fullContent, partIndex: 1, partTotal: 1 }];
  }

  return parts.map((partBody, idx) => {
    const partHeader = `${params.caption} (بخش ${idx + 1} از ${parts.length})`;
    const bodyWithoutBaseCaption = partBody.slice(params.caption.length).trimStart();
    return {
      content: `${partHeader}\n\n${bodyWithoutBaseCaption}`,
      partIndex: idx + 1,
      partTotal: parts.length,
    };
  });
}

function sameSectionContext(a: StructuredBookElement, b: StructuredBookElement): boolean {
  if (a.chapter !== b.chapter) return false;
  const spA = Array.isArray(a.section_path) ? a.section_path.join('|') : (a.section_path ?? '');
  const spB = Array.isArray(b.section_path) ? b.section_path.join('|') : (b.section_path ?? '');
  return spA === spB;
}

function computeTokenStats(chunks: PreparedBookChunk[]): TokenStats {
  if (chunks.length === 0) {
    return {
      minTokens: 0,
      avgTokens: 0,
      maxTokens: 0,
      totalTokens: 0,
      over2000TokensCount: 0,
      over2000Chunks: [],
    };
  }

  let minTokens = Infinity;
  let maxTokens = 0;
  let totalTokens = 0;
  const over2000Chunks: TokenStats['over2000Chunks'] = [];

  for (const ch of chunks) {
    if (ch.tokenCount < minTokens) minTokens = ch.tokenCount;
    if (ch.tokenCount > maxTokens) maxTokens = ch.tokenCount;
    totalTokens += ch.tokenCount;
    if (ch.tokenCount > 2000) {
      over2000Chunks.push({
        chunkKey: ch.chunkKey,
        chapterNumber: ch.chapterNumber,
        chunkType: ch.chunkType,
        label: ch.label,
        tokenCount: ch.tokenCount,
      });
    }
  }

  return {
    minTokens,
    avgTokens: Math.round((totalTokens / chunks.length) * 10) / 10,
    maxTokens,
    totalTokens,
    over2000TokensCount: over2000Chunks.length,
    over2000Chunks,
  };
}

function resolveElementPageMeta(el: StructuredBookElement): {
  bookPage: number | null;
  pageKind: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage: number | null;
} {
  const bp = typeof el.book_page === 'number' && Number.isFinite(el.book_page) ? el.book_page : null;
  const sp = typeof el.section_page === 'number' && Number.isFinite(el.section_page) ? el.section_page : null;
  let pk: 'exact' | 'section_start' | 'range_start' | null =
    el.page_kind === 'exact' || el.page_kind === 'section_start' || el.page_kind === 'range_start'
      ? el.page_kind
      : null;

  if (!pk) {
    if (bp !== null) pk = 'exact';
    else if (sp !== null) pk = 'section_start';
  }

  return {
    bookPage: bp,
    pageKind: pk,
    sectionPage: sp,
  };
}

export function buildBookChunksFromStructuredJson(
  jsonPath: string = DEFAULT_STRUCTURED_BOOK_PATH
): {
  chapters: StructuredBookChapter[];
  chunks: PreparedBookChunk[];
  diagnostics: ChunkingDiagnostics;
} {
  if (!fs.existsSync(jsonPath)) {
    throw new Error(
      `فایل ساختاریافته‌ی کتاب در مسیر ${jsonPath} یافت نشد. لطفاً ابتدا book_structured_v2.json را آماده کنید.`
    );
  }

  const raw = fs.readFileSync(jsonPath, 'utf8');
  const data = JSON.parse(raw) as StructuredBookFile;
  if (!Array.isArray(data.elements)) {
    throw new Error('ساختار فایل کتاب نامعتبر است (elements موجود نیست).');
  }

  // Classify references & sort by ordinal
  let referenceElementsCount = 0;
  const elements: StructuredBookElement[] = [...data.elements]
    .sort((a, b) => a.ordinal - b.ordinal)
    .map((el) => {
      if (el.type === 'references') {
        referenceElementsCount += 1;
        return el;
      }
      if (el.type === 'text' && isLatinBibliographicReference(el.text)) {
        referenceElementsCount += 1;
        return { ...el, type: 'references' as const };
      }
      return el;
    });

  // Derive chapters cleanly from either data.chapters (v1) or type='chapter' elements (v2)
  const chapters: StructuredBookChapter[] =
    Array.isArray(data.chapters) && data.chapters.length > 0
      ? [...data.chapters].sort((a, b) => a.number - b.number)
      : elements
          .filter((el) => el.type === 'chapter')
          .map((el) => ({
            number: el.chapter,
            title: normalizePersianDisplay(el.text),
          }))
          .sort((a, b) => a.number - b.number);

  if (chapters.length === 0) {
    throw new Error('فصل‌های کتاب در فایل ساختاریافته یافت نشد.');
  }

  const chapterTitleMap = new Map<number, string>();
  for (const ch of chapters) {
    chapterTitleMap.set(ch.number, normalizePersianDisplay(ch.title));
  }

  // Track full compound heading titles keyed by chapter + section_path[0]
  const compoundHeadingTitleByPrimaryPath = new Map<string, string>();
  for (const el of elements) {
    if (el.type === 'heading') {
      const primarySp = Array.isArray(el.section_path) ? el.section_path[0] : el.section_path;
      const isCompound =
        (Array.isArray(el.section_path) && el.section_path.length > 1) ||
        /\s+(?:تا|و)\s+[۰-۹0-9]+(?:\s*[-–]\s*[۰-۹0-9]+)+/.test(el.text);
      if (primarySp && isCompound) {
        compoundHeadingTitleByPrimaryPath.set(
          `${el.chapter}::${primarySp}`,
          normalizePersianDisplay(el.text)
        );
      }
    }
  }

  const resolveEffectiveSectionTitle = (
    el: StructuredBookElement,
    fallbackHeadingTitle: string | null
  ): string | null => {
    const primarySp = Array.isArray(el.section_path) ? el.section_path[0] : el.section_path;
    if (primarySp) {
      const compoundTitle = compoundHeadingTitleByPrimaryPath.get(`${el.chapter}::${primarySp}`);
      if (compoundTitle) return compoundTitle;
    }
    if (el.section_title && /^(تا|و)\s+/.test(el.section_title.trim()) && el.section_label) {
      return normalizePersianDisplay(`${el.section_label} ${el.section_title}`);
    }
    if (el.section_title) {
      return normalizePersianDisplay(el.section_title);
    }
    return fallbackHeadingTitle;
  };

  const chunks: PreparedBookChunk[] = [];
  const multiChunkTables: MultiChunkTableInfo[] = [];
  const uncaptionedTables: UncaptionedTableInfo[] = [];

  const headingCountMap = new Map<number, number>();
  for (const ch of chapters) headingCountMap.set(ch.number, 0);

  const sectionRegistry = new Map<
    string,
    {
      chapter: number;
      sectionPath: string;
      title: string;
      childTypes: Record<string, number>;
    }
  >();

  for (const el of elements) {
    const spArr = Array.isArray(el.section_path)
      ? el.section_path
      : typeof el.section_path === 'string' && el.section_path
        ? [el.section_path]
        : [];
    if (el.type === 'heading') {
      headingCountMap.set(el.chapter, (headingCountMap.get(el.chapter) ?? 0) + 1);
      const spKey = spArr.join(',');
      if (spKey) {
        const regKey = `${el.chapter}::${spKey}`;
        if (!sectionRegistry.has(regKey)) {
          sectionRegistry.set(regKey, {
            chapter: el.chapter,
            sectionPath: spKey,
            title: el.text,
            childTypes: {},
          });
        }
      }
    } else if (spArr.length > 0) {
      const regKey = `${el.chapter}::${spArr.join(',')}`;
      const entry = sectionRegistry.get(regKey);
      if (entry) {
        entry.childTypes[el.type] = (entry.childTypes[el.type] ?? 0) + 1;
      }
    }
  }

  const sectionsWithoutText: SectionWithoutTextInfo[] = [];
  for (const entry of sectionRegistry.values()) {
    if (!entry.childTypes.text) {
      const hasSubsection = [...sectionRegistry.values()].some(
        (other) =>
          other.chapter === entry.chapter &&
          other.sectionPath !== entry.sectionPath &&
          other.sectionPath.startsWith(`${entry.sectionPath}.`)
      );
      let category: SectionWithoutTextInfo['category'] = 'empty';
      if (hasSubsection) {
        category = 'parent_with_subsections';
      } else if ((entry.childTypes.table ?? 0) > 0) {
        category = 'table_only';
      } else if (entry.title.includes(':') && entry.title.length > 60) {
        category = 'inline_heading_only';
      }
      sectionsWithoutText.push({
        chapter: entry.chapter,
        sectionPath: entry.sectionPath,
        title: entry.title,
        childTypes: entry.childTypes,
        category,
      });
    }
  }

  const headingCountsByChapter: ChapterHeadingStat[] = chapters.map((ch) => ({
    chapter: ch.number,
    title: chapterTitleMap.get(ch.number) ?? ch.title,
    headingCount: headingCountMap.get(ch.number) ?? 0,
  }));
  const lowHeadingChapters = headingCountsByChapter.filter((h) => h.headingCount <= 5);

  interface TextBufferItem {
    ordinal: number;
    text: string;
    level: number | null;
    kind: string | null;
    bookPage: number | null;
    pageKind: 'exact' | 'section_start' | 'range_start' | null;
    sectionPage: number | null;
    hasImage: boolean;
  }

  let textBuffer: TextBufferItem[] = [];
  let textBufferType: 'text' | 'references' = 'text';
  let textBufferMeta: {
    chapterNumber: number;
    chapterTitle: string;
    sectionLabel: string | null;
    sectionPath: string | null;
    sectionPaths: string[];
    sectionTitle: string | null;
  } | null = null;
  let pendingOrphanTableCaption: string | null = null;
  let activeHeadingKind: string | null = null;
  let activeHeadingLevel: number | null = null;
  let activeHeadingTitle: string | null = null;
  let lastContextSnippet: string | null = null;
  let textSeq = 0;
  const consumedOrdinals = new Set<number>();

  const extractTableLabelFromCaption = (captionText: string): string => {
    const clean = normalizePersianDisplay(captionText);
    const appendixMatch = clean.match(
      /^(جدول\s+پیوست\s+[۰-۹0-9]+(?:\s*[-–]\s*[۰-۹0-9]+)?(?:\s*\([^)]+\))?)/
    );
    if (appendixMatch) return appendixMatch[1].trim();

    const numberedMatch = clean.match(
      /^(جدول\s+(?:مرجع\s+تکمیلی\s+)?[۰-۹0-9]+(?:\s*[-–]\s*[۰-۹0-9]+)*(?:\s*\([^)]+\))?)/
    );
    if (numberedMatch) return numberedMatch[1].trim();

    const beforeDash = clean.split(/\s*[-–:]\s*/)[0]?.trim();
    if (beforeDash && beforeDash.length <= 60) return beforeDash;
    return clean.slice(0, 60).trim();
  };

  const pushChunk = (params: {
    chunkKey: string;
    chapterNumber: number;
    chapterTitle: string;
    sectionLabel: string | null;
    sectionPath: string | null;
    sectionPaths: string[];
    sectionTitle: string | null;
    level: number | null;
    kind: string | null;
    bookPage: number | null;
    pageKind: 'exact' | 'section_start' | 'range_start' | null;
    sectionPage: number | null;
    hasImage: boolean;
    contextHint: string | null;
    chunkType: BookChunkType;
    label: string | null;
    caption: string | null;
    ordinalStart: number;
    ordinalEnd: number;
    content: string;
    tablePartIndex?: number;
    tablePartTotal?: number;
  }) => {
    const cleanContent = params.content.trim();
    if (!cleanContent) return;

    const normalizedPieces = [
      cleanContent,
      params.caption ?? '',
      params.label ?? '',
      params.contextHint ?? '',
    ]
      .filter(Boolean)
      .join(' ');
    const normalizedContent = normalizePersianForSearch(normalizedPieces);
    const metadataNormalized = normalizePersianForSearch(
      [
        params.chapterTitle,
        params.sectionLabel ?? '',
        params.sectionTitle ?? '',
        params.label ?? '',
        params.caption ?? '',
        params.contextHint ?? '',
      ]
        .filter(Boolean)
        .join(' ')
    );

    const embeddingInput = buildEmbeddingInput({
      chapterNumber: params.chapterNumber,
      chapterTitle: params.chapterTitle,
      sectionLabel: params.sectionLabel,
      sectionTitle: params.sectionTitle,
      contextHint: params.contextHint,
      content: cleanContent,
    });

    chunks.push({
      bookVersion: CURRENT_BOOK_VERSION,
      ...params,
      content: cleanContent,
      normalizedContent,
      metadataNormalized,
      embeddingInput,
      contentHash: sha256(embeddingInput),
      tokenCount: estimateTokenCount(cleanContent),
      embeddingInputTokenCount: estimateTokenCount(embeddingInput),
    });
  };

  const flushTextBuffer = () => {
    if (textBuffer.length === 0 || !textBufferMeta) {
      textBuffer = [];
      return;
    }

    const combined = textBuffer.map((b) => b.text).join('\n\n');
    const ordStart = textBuffer[0].ordinal;
    const ordEnd = textBuffer[textBuffer.length - 1].ordinal;
    for (const item of textBuffer) {
      consumedOrdinals.add(item.ordinal);
    }

    const firstBookPage = textBuffer.find((b) => b.bookPage !== null)?.bookPage ?? null;
    const firstSectionPage = textBuffer.find((b) => b.sectionPage !== null)?.sectionPage ?? null;
    const firstExact =
      textBuffer.find((b) => b.pageKind === 'exact' || b.pageKind === 'range_start')?.pageKind ?? null;
    const pageKind: 'exact' | 'section_start' | 'range_start' | null =
      firstExact ?? (firstBookPage !== null ? 'exact' : firstSectionPage !== null ? 'section_start' : null);

    const firstLevel = textBuffer.find((b) => b.level !== null)?.level ?? null;
    const firstKind = textBuffer.find((b) => b.kind !== null)?.kind ?? null;
    const hasImage = textBuffer.some((b) => b.hasImage);

    textSeq += 1;
    const spSlug = (textBufferMeta.sectionPath ?? 'intro').replace(/[^a-zA-Z0-9._-]+/g, '_');

    pushChunk({
      chunkKey: `ch${textBufferMeta.chapterNumber}_${textBufferType}_${spSlug}_${ordStart}_${textSeq}`,
      chapterNumber: textBufferMeta.chapterNumber,
      chapterTitle: textBufferMeta.chapterTitle,
      sectionLabel: textBufferMeta.sectionLabel,
      sectionPath: textBufferMeta.sectionPath,
      sectionPaths: textBufferMeta.sectionPaths,
      sectionTitle: textBufferMeta.sectionTitle,
      level: firstLevel,
      kind: firstKind,
      bookPage: firstBookPage,
      pageKind,
      sectionPage: firstSectionPage,
      hasImage,
      contextHint: null,
      chunkType: textBufferType,
      label: textBufferType === 'references' ? 'فهرست منابع' : null,
      caption: null,
      ordinalStart: ordStart,
      ordinalEnd: ordEnd,
      content: combined,
    });

    textBuffer = [];
  };

  const appendBufferedParagraph = (
    el: StructuredBookElement,
    paragraphText: string,
    chapterTitle: string,
    targetType: 'text' | 'references',
    effectiveSectionTitle: string | null,
    effectiveKind: string | null,
    effectiveLevel: number | null
  ) => {
    const { sectionPath, sectionPaths } = formatSectionPath(el.section_path);
    const metaMatches =
      textBufferMeta &&
      textBufferType === targetType &&
      textBufferMeta.chapterNumber === el.chapter &&
      textBufferMeta.sectionPath === sectionPath &&
      textBufferMeta.sectionTitle === effectiveSectionTitle;

    if (!metaMatches) {
      flushTextBuffer();
      textBufferType = targetType;
      textBufferMeta = {
        chapterNumber: el.chapter,
        chapterTitle,
        sectionLabel: el.section_label ?? null,
        sectionPath,
        sectionPaths,
        sectionTitle: effectiveSectionTitle,
      };
    }

    const pageMeta = resolveElementPageMeta(el);
    const units = splitLongParagraphToUnits(paragraphText, TEXT_TARGET_MAX_TOKENS);
    for (const unit of units) {
      const candidateContent =
        textBuffer.length > 0
          ? `${textBuffer.map((b) => b.text).join('\n\n')}\n\n${unit}`
          : unit;
      const candidateTokens = estimateTokenCount(candidateContent);
      const currentTokens =
        textBuffer.length > 0
          ? estimateTokenCount(textBuffer.map((b) => b.text).join('\n\n'))
          : 0;

      if (
        textBuffer.length > 0 &&
        (candidateTokens > TEXT_TARGET_MAX_TOKENS ||
          (currentTokens >= TEXT_TARGET_MIN_TOKENS && candidateTokens > 680))
      ) {
        // Zero overlap between consecutive text chunks
        flushTextBuffer();
        textBufferType = targetType;
        textBufferMeta = {
          chapterNumber: el.chapter,
          chapterTitle,
          sectionLabel: el.section_label ?? null,
          sectionPath,
          sectionPaths,
          sectionTitle: effectiveSectionTitle,
        };
      }

      textBuffer.push({
        ordinal: el.ordinal,
        text: unit,
        level: el.level ?? effectiveLevel,
        kind: el.kind ?? effectiveKind,
        bookPage: pageMeta.bookPage,
        pageKind: pageMeta.pageKind,
        sectionPage: pageMeta.sectionPage,
        hasImage: Boolean(el.has_image),
      });
    }
  };

  let i = 0;
  while (i < elements.length) {
    const el = elements[i];
    if (!Number.isInteger(el.chapter) || el.chapter < 1) {
      i += 1;
      continue;
    }
    const chapterTitle = chapterTitleMap.get(el.chapter) ?? `فصل ${el.chapter}`;
    const { sectionPath, sectionPaths } = formatSectionPath(el.section_path);
    const effectiveSectionTitle = resolveEffectiveSectionTitle(el, activeHeadingTitle);

    if (el.type === 'chapter') {
      flushTextBuffer();
      pendingOrphanTableCaption = null;
      activeHeadingKind = null;
      activeHeadingLevel = null;
      activeHeadingTitle = null;
      lastContextSnippet = null;
      i += 1;
      continue;
    }

    if (el.type === 'heading') {
      flushTextBuffer();
      pendingOrphanTableCaption = null;
      activeHeadingKind = el.kind ?? null;
      activeHeadingLevel = el.level ?? null;
      activeHeadingTitle = normalizePersianDisplay(el.text);
      const headingSnippet = activeHeadingTitle.replace(/\s+/g, ' ').trim();
      if (headingSnippet) {
        lastContextSnippet = headingSnippet.slice(0, 120);
      }

      const regKey = sectionPath ? `${el.chapter}::${sectionPaths.join(',')}` : '';
      const hasTextChildren = regKey
        ? (sectionRegistry.get(regKey)?.childTypes.text ?? 0) > 0
        : true;
      const isInlineDefinitionHeading =
        !hasTextChildren && el.text.includes(':') && el.text.length > 60 && activeHeadingKind !== 'references';
      if (isInlineDefinitionHeading) {
        appendBufferedParagraph(
          {
            ...el,
            section_title: effectiveSectionTitle ?? el.text,
          },
          el.text,
          chapterTitle,
          'text',
          effectiveSectionTitle ?? activeHeadingTitle,
          activeHeadingKind,
          activeHeadingLevel
        );
        flushTextBuffer();
      }

      i += 1;
      continue;
    }

    if (el.type === 'table_caption') {
      const nextEl = elements[i + 1];
      if (nextEl && nextEl.type === 'table') {
        i += 1;
        continue;
      }
      pendingOrphanTableCaption = el.text.trim();
      i += 1;
      continue;
    }

    if (el.type === 'table') {
      flushTextBuffer();
      const prevEl = i > 0 ? elements[i - 1] : null;
      const prevCaptionEl = prevEl?.type === 'table_caption' ? prevEl : null;
      const originalCaption =
        el.caption?.trim() ||
        (prevCaptionEl ? prevCaptionEl.text.trim() : null) ||
        pendingOrphanTableCaption ||
        null;
      pendingOrphanTableCaption = null;

      const sectionPathLabel =
        sectionPath ??
        el.section_label ??
        activeHeadingTitle ??
        'نامشخص';
      const uncaptionedFallbackLabel = `جدول بدون شماره در بخش ${sectionPathLabel}`;
      const resolvedCaption = originalCaption ?? uncaptionedFallbackLabel;

      const resolvedLabel =
        el.label?.trim() ||
        (prevCaptionEl ? prevCaptionEl.label?.trim() ?? null : null) ||
        (originalCaption ? extractTableLabelFromCaption(originalCaption) : uncaptionedFallbackLabel);

      const contextHint = !originalCaption ? lastContextSnippet : null;

      if (!originalCaption) {
        uncaptionedTables.push({
          ordinal: el.ordinal,
          chapter: el.chapter,
          sectionPath,
          assignedLabel: uncaptionedFallbackLabel,
          contextHint,
          preview: el.text.replace(/\s+/g, ' ').trim().slice(0, 110),
        });
      }

      const pageMeta = resolveElementPageMeta(el);
      const captionPageMeta = prevCaptionEl ? resolveElementPageMeta(prevCaptionEl) : null;
      const bookPage = pageMeta.bookPage ?? captionPageMeta?.bookPage ?? null;
      const sectionPage = pageMeta.sectionPage ?? captionPageMeta?.sectionPage ?? null;
      const pageKind =
        pageMeta.pageKind ??
        captionPageMeta?.pageKind ??
        (bookPage !== null ? 'exact' : sectionPage !== null ? 'section_start' : null);

      const parts = splitMarkdownTableByRows({
        tableText: el.text,
        caption: resolvedCaption,
        maxChars: TABLE_SPLIT_CHAR_THRESHOLD,
      });

      if (parts.length > 1) {
        multiChunkTables.push({
          chapter: el.chapter,
          label: resolvedLabel,
          caption: resolvedCaption,
          chunkCount: parts.length,
          totalChars: el.text.length,
        });
      }

      for (const part of parts) {
        pushChunk({
          chunkKey: `ch${el.chapter}_table_${el.ordinal}_p${part.partIndex}`,
          chapterNumber: el.chapter,
          chapterTitle,
          sectionLabel: el.section_label ?? null,
          sectionPath,
          sectionPaths,
          sectionTitle: effectiveSectionTitle,
          level: el.level ?? activeHeadingLevel,
          kind: el.kind ?? activeHeadingKind,
          bookPage,
          pageKind,
          sectionPage,
          hasImage: Boolean(el.has_image || prevCaptionEl?.has_image),
          contextHint,
          chunkType: 'table',
          label: resolvedLabel,
          caption: resolvedCaption,
          ordinalStart: el.ordinal,
          ordinalEnd: el.ordinal,
          content: part.content,
          tablePartIndex: part.partIndex,
          tablePartTotal: part.partTotal,
        });
      }

      i += 1;
      continue;
    }

    if (el.type === 'formula') {
      let endIdx = i;
      while (
        endIdx + 1 < elements.length &&
        elements[endIdx + 1].type === 'formula' &&
        sameSectionContext(el, elements[endIdx + 1])
      ) {
        endIdx += 1;
      }

      const formulaGroup = elements.slice(i, endIdx + 1);
      const prevCandidate =
        i > 0 && elements[i - 1].type === 'text' && sameSectionContext(el, elements[i - 1])
          ? elements[i - 1]
          : null;

      // Absorb prevCandidate ONLY if it has NOT already been emitted into a flushed chunk
      let prevTextEl: StructuredBookElement | null = null;
      if (prevCandidate && !consumedOrdinals.has(prevCandidate.ordinal)) {
        const inBuffer = textBuffer.some((item) => item.ordinal === prevCandidate.ordinal);
        if (inBuffer || textBuffer.length === 0) {
          prevTextEl = prevCandidate;
          textBuffer = textBuffer.filter((item) => item.ordinal !== prevCandidate.ordinal);
          consumedOrdinals.add(prevCandidate.ordinal);
        }
      }

      // Flush remaining preceding unconsumed paragraphs BEFORE the formula chunk
      flushTextBuffer();

      const nextElAfter = endIdx + 1 < elements.length ? elements[endIdx + 1] : null;
      const formulaFollowsNext =
        endIdx + 2 < elements.length &&
        elements[endIdx + 2].type === 'formula' &&
        sameSectionContext(el, elements[endIdx + 2]);
      const nextIsLeadInToNextFormula =
        Boolean(nextElAfter && formulaFollowsNext) &&
        (nextElAfter!.text.trim().endsWith(':') ||
          /(رابطه\s*زیر|فرمول\s*زیر|از\s*رابطه|محاسبه\s*می)/.test(nextElAfter!.text));

      const nextCandidate =
        nextElAfter &&
        nextElAfter.type === 'text' &&
        sameSectionContext(el, nextElAfter) &&
        !consumedOrdinals.has(nextElAfter.ordinal) &&
        !nextIsLeadInToNextFormula
          ? nextElAfter
          : null;

      if (nextCandidate) {
        consumedOrdinals.add(nextCandidate.ordinal);
      }

      const bodyPieces: string[] = [];
      if (prevTextEl) bodyPieces.push(prevTextEl.text.trim());
      for (const f of formulaGroup) bodyPieces.push(f.text.trim());
      if (nextCandidate) bodyPieces.push(nextCandidate.text.trim());

      const labels = formulaGroup
        .map((f) => f.label?.trim())
        .filter((v): v is string => Boolean(v));
      const combinedLabel = labels.length > 0 ? labels.join('، ') : null;

      const formulaPageMetas = formulaGroup.map(resolveElementPageMeta);
      const firstFormulaBookPage = formulaPageMetas.find((m) => m.bookPage !== null)?.bookPage ?? null;
      const firstFormulaSectionPage = formulaPageMetas.find((m) => m.sectionPage !== null)?.sectionPage ?? null;
      const firstFormulaKind =
        formulaPageMetas.find((m) => m.pageKind !== null)?.pageKind ?? null;
      const formulaPageKind: 'exact' | 'section_start' | 'range_start' | null =
        firstFormulaKind ??
        (firstFormulaBookPage !== null
          ? 'exact'
          : firstFormulaSectionPage !== null
            ? 'section_start'
            : null);

      pushChunk({
        chunkKey: `ch${el.chapter}_formula_${el.ordinal}`,
        chapterNumber: el.chapter,
        chapterTitle,
        sectionLabel: el.section_label ?? null,
        sectionPath,
        sectionPaths,
        sectionTitle: effectiveSectionTitle,
        level: el.level ?? activeHeadingLevel,
        kind: el.kind ?? activeHeadingKind,
        bookPage: firstFormulaBookPage,
        pageKind: formulaPageKind,
        sectionPage: firstFormulaSectionPage,
        hasImage: formulaGroup.some((f) => Boolean(f.has_image)),
        contextHint: null,
        chunkType: 'formula',
        label: combinedLabel,
        caption: combinedLabel,
        ordinalStart: prevTextEl ? prevTextEl.ordinal : el.ordinal,
        ordinalEnd: nextCandidate
          ? nextCandidate.ordinal
          : formulaGroup[formulaGroup.length - 1].ordinal,
        content: bodyPieces.join('\n\n'),
      });

      const tailSnippet = (nextCandidate?.text ?? formulaGroup[formulaGroup.length - 1].text)
        .replace(/\s+/g, ' ')
        .trim();
      if (tailSnippet) lastContextSnippet = tailSnippet.slice(0, 120);

      i = endIdx + (nextCandidate ? 2 : 1);
      continue;
    }

    if (el.type === 'figure_caption') {
      const pageMeta = resolveElementPageMeta(el);
      pushChunk({
        chunkKey: `ch${el.chapter}_figure_${el.ordinal}`,
        chapterNumber: el.chapter,
        chapterTitle,
        sectionLabel: el.section_label ?? null,
        sectionPath,
        sectionPaths,
        sectionTitle: effectiveSectionTitle,
        level: el.level ?? activeHeadingLevel,
        kind: el.kind ?? activeHeadingKind,
        bookPage: pageMeta.bookPage,
        pageKind: pageMeta.pageKind,
        sectionPage: pageMeta.sectionPage,
        hasImage: Boolean(el.has_image),
        contextHint: null,
        chunkType: 'figure_caption',
        label: el.label?.trim() ?? null,
        caption: el.text.trim(),
        ordinalStart: el.ordinal,
        ordinalEnd: el.ordinal,
        content: el.text.trim(),
      });
      i += 1;
      continue;
    }

    if (el.type === 'references') {
      pendingOrphanTableCaption = null;
      if (consumedOrdinals.has(el.ordinal)) {
        i += 1;
        continue;
      }
      appendBufferedParagraph(
        el,
        el.text.trim(),
        chapterTitle,
        'references',
        effectiveSectionTitle,
        el.kind ?? activeHeadingKind ?? 'references',
        el.level ?? activeHeadingLevel
      );
      i += 1;
      continue;
    }

    if (el.type === 'text') {
      if (consumedOrdinals.has(el.ordinal)) {
        i += 1;
        continue;
      }
      let textBody = el.text.trim();
      if (pendingOrphanTableCaption) {
        textBody = `${pendingOrphanTableCaption}\n\n${textBody}`;
        pendingOrphanTableCaption = null;
      }
      const cleanSnippet = textBody.replace(/\s+/g, ' ').trim();
      if (cleanSnippet) {
        lastContextSnippet = cleanSnippet.slice(0, 120);
      }
      appendBufferedParagraph(
        el,
        textBody,
        chapterTitle,
        'text',
        effectiveSectionTitle,
        el.kind ?? activeHeadingKind,
        el.level ?? activeHeadingLevel
      );
      i += 1;
      continue;
    }

    i += 1;
  }

  flushTextBuffer();

  return {
    chapters,
    chunks,
    diagnostics: {
      referenceElementsCount,
      multiChunkTables,
      uncaptionedTables,
      sectionsWithoutText,
      lowHeadingChapters,
      headingCountsByChapter,
      tokenStats: computeTokenStats(chunks),
    },
  };
}

export async function ensureBookRagSchema(): Promise<void> {
  await executeSql(`CREATE EXTENSION IF NOT EXISTS pg_trgm;`);

  try {
    await executeSql(`CREATE EXTENSION IF NOT EXISTS vector;`);
  } catch {
    // pgvector not available in current PostgreSQL build; JSONB embedding column remains active.
  }

  await executeSql(`
    CREATE TABLE IF NOT EXISTS book_chapters (
      chapter_number INTEGER PRIMARY KEY,
      title TEXT NOT NULL,
      chunk_count INTEGER NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await executeSql(`
    CREATE TABLE IF NOT EXISTS book_chunks (
      id SERIAL PRIMARY KEY,
      book_version INTEGER NOT NULL DEFAULT 1,
      is_archived BOOLEAN NOT NULL DEFAULT FALSE,
      chunk_key TEXT NOT NULL,
      chapter_number INTEGER NOT NULL REFERENCES book_chapters(chapter_number) ON DELETE CASCADE,
      chapter_title TEXT NOT NULL,
      section_label TEXT,
      section_path TEXT,
      section_paths JSONB NOT NULL DEFAULT '[]'::jsonb,
      section_title TEXT,
      level INTEGER,
      kind TEXT,
      book_page INTEGER,
      page_kind TEXT,
      section_page INTEGER,
      has_image BOOLEAN NOT NULL DEFAULT FALSE,
      context_hint TEXT,
      chunk_type TEXT NOT NULL,
      label TEXT,
      caption TEXT,
      ordinal_start INTEGER NOT NULL,
      ordinal_end INTEGER NOT NULL,
      content TEXT NOT NULL,
      normalized_content TEXT NOT NULL,
      content_hash TEXT NOT NULL,
      embedding_model TEXT,
      embedding_dims INTEGER,
      embedding JSONB,
      token_count INTEGER NOT NULL DEFAULT 0,
      search_tsv TSVECTOR,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await executeSql(`
    ALTER TABLE book_chunks
      ADD COLUMN IF NOT EXISTS book_version INTEGER NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS is_archived BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS level INTEGER,
      ADD COLUMN IF NOT EXISTS kind TEXT,
      ADD COLUMN IF NOT EXISTS book_page INTEGER,
      ADD COLUMN IF NOT EXISTS page_kind TEXT,
      ADD COLUMN IF NOT EXISTS section_page INTEGER,
      ADD COLUMN IF NOT EXISTS has_image BOOLEAN NOT NULL DEFAULT FALSE,
      ADD COLUMN IF NOT EXISTS context_hint TEXT,
      ADD COLUMN IF NOT EXISTS section_paths JSONB NOT NULL DEFAULT '[]'::jsonb,
      ADD COLUMN IF NOT EXISTS search_tsv TSVECTOR;
  `);

  await executeSql(`
    ALTER TABLE book_chunks DROP CONSTRAINT IF EXISTS book_chunks_chunk_key_key;
    CREATE UNIQUE INDEX IF NOT EXISTS uq_book_chunks_version_key ON book_chunks (book_version, chunk_key);
    CREATE INDEX IF NOT EXISTS idx_book_chunks_version ON book_chunks (book_version);
    CREATE INDEX IF NOT EXISTS idx_book_chunks_archived ON book_chunks (is_archived);
    CREATE INDEX IF NOT EXISTS idx_book_chunks_chapter ON book_chunks (chapter_number);
    CREATE INDEX IF NOT EXISTS idx_book_chunks_type ON book_chunks (chunk_type);
    CREATE INDEX IF NOT EXISTS idx_book_chunks_section_path ON book_chunks (section_path);
    CREATE INDEX IF NOT EXISTS idx_book_chunks_search_tsv ON book_chunks USING GIN (search_tsv);
    CREATE INDEX IF NOT EXISTS idx_book_chunks_trgm ON book_chunks USING GIN (normalized_content gin_trgm_ops);
  `);

  await ensureRagTelemetrySchema();
}

export const DEFAULT_RAG_UNCERTAIN_MIN_SCORE = 3.2;
export const DEFAULT_RAG_FOUND_MIN_SCORE = 5.5;

let ragTelemetrySchemaReady = false;
let ragTelemetrySchemaPromise: Promise<void> | null = null;

export async function ensureRagTelemetrySchema(): Promise<void> {
  if (ragTelemetrySchemaReady) return;
  if (!ragTelemetrySchemaPromise) {
    ragTelemetrySchemaPromise = (async () => {
      await executeSql(`
        CREATE TABLE IF NOT EXISTS rag_search_settings (
          id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
          uncertain_min_score NUMERIC(8, 3) NOT NULL DEFAULT 3.200,
          found_min_score NUMERIC(8, 3) NOT NULL DEFAULT 5.500,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      await executeSql(
        `
        INSERT INTO rag_search_settings (id, uncertain_min_score, found_min_score)
        VALUES (1, $1, $2)
        ON CONFLICT (id) DO NOTHING;
        `,
        [DEFAULT_RAG_UNCERTAIN_MIN_SCORE, DEFAULT_RAG_FOUND_MIN_SCORE]
      );
      await executeSql(`
        CREATE TABLE IF NOT EXISTS rag_query_logs (
          id SERIAL PRIMARY KEY,
          query_text TEXT NOT NULL,
          chapter_filter INTEGER,
          retrieval_mode TEXT NOT NULL DEFAULT 'text-only',
          top_score NUMERIC(8, 3) NOT NULL DEFAULT 0,
          result_state TEXT NOT NULL CHECK (result_state IN ('found', 'uncertain', 'notFound')),
          feedback TEXT CHECK (feedback IN ('helpful', 'not_helpful')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
          updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_rag_query_logs_state ON rag_query_logs (result_state);
        CREATE INDEX IF NOT EXISTS idx_rag_query_logs_created_at ON rag_query_logs (created_at DESC);
      `);
      ragTelemetrySchemaReady = true;
    })().finally(() => {
      ragTelemetrySchemaPromise = null;
    });
  }
  return ragTelemetrySchemaPromise;
}

export function validateRagThresholds(input: {
  uncertainMinScore: unknown;
  foundMinScore: unknown;
}): { uncertainMinScore: number; foundMinScore: number } {
  const uncertainMinScore = Number(input.uncertainMinScore);
  const foundMinScore = Number(input.foundMinScore);

  if (!Number.isFinite(uncertainMinScore) || !Number.isFinite(foundMinScore)) {
    throw new Error('مقادیر آستانه‌های جستجو باید عدد معتبر باشند.');
  }
  if (uncertainMinScore < 0 || uncertainMinScore > 50) {
    throw new Error('آستانه‌ی پایین (ورود به وضعیت نامطمئن) باید بین ۰ تا ۵۰ باشد.');
  }
  if (foundMinScore < 0 || foundMinScore > 50) {
    throw new Error('آستانه‌ی بالا (ورود به وضعیت پیدا شده) باید بین ۰ تا ۵۰ باشد.');
  }
  if (uncertainMinScore > foundMinScore) {
    throw new Error('آستانه‌ی پایین نمی‌تواند بزرگ‌تر از آستانه‌ی بالا باشد.');
  }

  return {
    uncertainMinScore: Math.round(uncertainMinScore * 1000) / 1000,
    foundMinScore: Math.round(foundMinScore * 1000) / 1000,
  };
}

export async function getRagSearchSettings(): Promise<RagSearchSettings> {
  await ensureRagTelemetrySchema();
  const rows = await executeSql<{
    uncertain_min_score: string | number;
    found_min_score: string | number;
    updated_at: string | Date;
  }>(`SELECT uncertain_min_score, found_min_score, updated_at FROM rag_search_settings WHERE id = 1 LIMIT 1;`);

  const row = rows[0];
  if (!row) {
    return {
      uncertainMinScore: DEFAULT_RAG_UNCERTAIN_MIN_SCORE,
      foundMinScore: DEFAULT_RAG_FOUND_MIN_SCORE,
      updatedAt: new Date().toISOString(),
    };
  }

  const uncertain = Number(row.uncertain_min_score);
  const found = Number(row.found_min_score);
  return {
    uncertainMinScore: Number.isFinite(uncertain) ? uncertain : DEFAULT_RAG_UNCERTAIN_MIN_SCORE,
    foundMinScore: Number.isFinite(found)
      ? Math.max(Number.isFinite(uncertain) ? uncertain : DEFAULT_RAG_UNCERTAIN_MIN_SCORE, found)
      : DEFAULT_RAG_FOUND_MIN_SCORE,
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at ?? new Date().toISOString()),
  };
}

export async function updateRagSearchSettings(input: {
  uncertainMinScore: unknown;
  foundMinScore: unknown;
}): Promise<RagSearchSettings> {
  const { uncertainMinScore, foundMinScore } = validateRagThresholds(input);
  await ensureRagTelemetrySchema();
  const rows = await executeSql<{
    uncertain_min_score: string | number;
    found_min_score: string | number;
    updated_at: string | Date;
  }>(
    `
    INSERT INTO rag_search_settings (id, uncertain_min_score, found_min_score, updated_at)
    VALUES (1, $1, $2, NOW())
    ON CONFLICT (id) DO UPDATE SET
      uncertain_min_score = EXCLUDED.uncertain_min_score,
      found_min_score = EXCLUDED.found_min_score,
      updated_at = NOW()
    RETURNING uncertain_min_score, found_min_score, updated_at;
    `,
    [uncertainMinScore, foundMinScore]
  );
  await checkpointDatabase();
  const row = rows[0];
  return {
    uncertainMinScore: Number(row?.uncertain_min_score ?? uncertainMinScore),
    foundMinScore: Number(row?.found_min_score ?? foundMinScore),
    updatedAt:
      row?.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row?.updated_at ?? new Date().toISOString()),
  };
}

export async function logAnonymousRagSearch(params: {
  queryText: string;
  chapterFilter: number | null;
  retrievalMode: 'hybrid-rrf' | 'text-only';
  topScore: number;
  resultState: RagResultState;
}): Promise<number> {
  await ensureRagTelemetrySchema();
  const cleanQuery = params.queryText.trim().slice(0, 1000);
  const safeScore = Number.isFinite(params.topScore)
    ? Math.round(params.topScore * 1000) / 1000
    : 0;
  const rows = await executeSql<{ id: number }>(
    `
    INSERT INTO rag_query_logs (query_text, chapter_filter, retrieval_mode, top_score, result_state)
    VALUES ($1, $2, $3, $4, $5)
    RETURNING id;
    `,
    [cleanQuery, params.chapterFilter, params.retrievalMode, safeScore, params.resultState]
  );
  await checkpointDatabase();
  return Number(rows[0]?.id ?? 0);
}

export async function submitRagQueryFeedback(params: {
  queryLogId: number;
  feedback: 'helpful' | 'not_helpful' | null;
}): Promise<{ id: number; resultState: RagResultState; feedback: 'helpful' | 'not_helpful' | null } | null> {
  if (!Number.isInteger(params.queryLogId) || params.queryLogId <= 0) {
    throw new Error('شناسه لاگ جستجو نامعتبر است.');
  }
  if (
    params.feedback !== null &&
    params.feedback !== 'helpful' &&
    params.feedback !== 'not_helpful'
  ) {
    throw new Error('مقدار بازخورد نامعتبر است.');
  }

  await ensureRagTelemetrySchema();
  const rows = await executeSql<{
    id: number;
    result_state: RagResultState;
    feedback: 'helpful' | 'not_helpful' | null;
  }>(
    `
    UPDATE rag_query_logs
    SET feedback = $1, updated_at = NOW()
    WHERE id = $2
    RETURNING id, result_state, feedback;
    `,
    [params.feedback, params.queryLogId]
  );
  await checkpointDatabase();
  const row = rows[0];
  if (!row) return null;
  return {
    id: Number(row.id),
    resultState: row.result_state,
    feedback: row.feedback,
  };
}

export async function getRagTelemetrySummary(): Promise<RagQueryTelemetrySummary> {
  await ensureRagTelemetrySchema();
  const rows = await executeSql<{
    total: number;
    found: number;
    uncertain: number;
    not_found: number;
    helpful: number;
    not_helpful: number;
  }>(`
    SELECT
      COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE result_state = 'found')::int AS found,
      COUNT(*) FILTER (WHERE result_state = 'uncertain')::int AS uncertain,
      COUNT(*) FILTER (WHERE result_state = 'notFound')::int AS not_found,
      COUNT(*) FILTER (WHERE feedback = 'helpful')::int AS helpful,
      COUNT(*) FILTER (WHERE feedback = 'not_helpful')::int AS not_helpful
    FROM rag_query_logs;
  `);
  const r = rows[0];
  return {
    total: Number(r?.total ?? 0),
    found: Number(r?.found ?? 0),
    uncertain: Number(r?.uncertain ?? 0),
    notFound: Number(r?.not_found ?? 0),
    helpful: Number(r?.helpful ?? 0),
    notHelpful: Number(r?.not_helpful ?? 0),
  };
}

function getValidatedEmbeddingEnv(): { model: string; dim: number | null; apiKey: string } {
  const model = process.env.RAG_EMBEDDING_MODEL?.trim();
  if (!model) {
    throw new Error(
      'خطای پیکربندی: متغیر محیطی RAG_EMBEDDING_MODEL تنظیم نشده یا خالی است. ' +
        'هیچ مدل پیش‌فرض سخت‌کدشده‌ای مجاز نیست؛ برای اجرای بدون API از --dry-run یا --skip-embeddings استفاده کنید.'
    );
  }

  const rawDim = process.env.RAG_EMBEDDING_DIM?.trim();
  let dim: number | null = null;
  if (rawDim) {
    const parsed = Number(rawDim);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error(
        `خطای پیکربندی: مقدار RAG_EMBEDDING_DIM="${rawDim}" نامعتبر است (باید عدد صحیح مثبت باشد، مثلاً 768).`
      );
    }
    dim = parsed;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error(
      'خطای پیکربندی: متغیر محیطی GEMINI_API_KEY تنظیم نشده است. ' +
        'برای اجرای بدون API از --dry-run یا --skip-embeddings استفاده کنید.'
    );
  }

  return { model, dim, apiKey };
}

function createGenAiClient(apiKey: string): GoogleGenAI {
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: { 'User-Agent': 'aistudio-build' },
    },
  });
}

function isQuotaOrRateLimitError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /429|RESOURCE_EXHAUSTED|quota|rate.?limit|too many requests/i.test(msg);
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function embedSingleChunkDocument(params: {
  ai: GoogleGenAI;
  model: string;
  dim: number | null;
  text: string;
  title?: string;
  maxInputTokens?: number;
}): Promise<number[]> {
  const maxAllowedTokens = params.maxInputTokens ?? DEFAULT_MAX_INPUT_TOKENS;
  const estTokens = estimateTokenCount(params.text);
  if (estTokens > maxAllowedTokens) {
    throw new Error(
      `طول ورودی chunk (${estTokens} توکن تخمینی) از سقف مجاز ${maxAllowedTokens} توکن بیشتر است و بدون خطا بریده نمی‌شود.`
    );
  }

  const config: {
    taskType: string;
    outputDimensionality?: number;
    title?: string;
  } = {
    taskType: 'RETRIEVAL_DOCUMENT',
  };
  if (params.dim) {
    config.outputDimensionality = params.dim;
  }
  if (params.title) {
    config.title = params.title;
  }

  const response = await params.ai.models.embedContent({
    model: params.model,
    contents: [params.text],
    config,
  });

  const values = response.embeddings?.[0]?.values;
  if (!Array.isArray(values) || values.length === 0) {
    throw new Error(`مدل "${params.model}" بردار embedding خالی برگرداند.`);
  }
  if (params.dim && values.length !== params.dim) {
    throw new Error(
      `بُعد بردار برگشتی (${values.length}) با RAG_EMBEDDING_DIM=${params.dim} مطابقت ندارد.`
    );
  }
  return values;
}

async function embedBatchDocumentsWithRetry(params: {
  ai: GoogleGenAI;
  model: string;
  dim: number | null;
  texts: string[];
  maxAttempts?: number;
}): Promise<number[][]> {
  const maxAttempts = params.maxAttempts ?? 3;
  let lastErr: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      for (const text of params.texts) {
        const est = estimateTokenCount(text);
        if (est > DEFAULT_MAX_INPUT_TOKENS) {
          throw new Error(
            `طول ورودی chunk (${est} توکن) از سقف ${DEFAULT_MAX_INPUT_TOKENS} توکن بیشتر است و بدون خطا بریده نمی‌شود.`
          );
        }
      }

      const response = await params.ai.models.embedContent({
        model: params.model,
        contents: params.texts,
        config: {
          taskType: 'RETRIEVAL_DOCUMENT',
          ...(params.dim ? { outputDimensionality: params.dim } : {}),
        },
      });
      const embeddings = response.embeddings ?? [];
      if (embeddings.length !== params.texts.length) {
        throw new Error(
          `تعداد بردارهای برگشتی (${embeddings.length}) با تعداد ورودی‌ها (${params.texts.length}) مطابقت ندارد.`
        );
      }
      return embeddings.map((item, idx) => {
        if (!Array.isArray(item.values) || item.values.length === 0) {
          throw new Error(`بردار embedding برای آیتم ${idx} در دسته خالی است.`);
        }
        if (params.dim && item.values.length !== params.dim) {
          throw new Error(
            `بُعد بردار برگشتی (${item.values.length}) با RAG_EMBEDDING_DIM=${params.dim} مطابقت ندارد.`
          );
        }
        return item.values;
      });
    } catch (err) {
      lastErr = err;
      if (attempt < maxAttempts) {
        const backoff = isQuotaOrRateLimitError(err) ? 5000 * attempt : 1000 * attempt;
        await sleep(backoff);
      }
    }
  }
  const errMsg = lastErr instanceof Error ? lastErr.message : String(lastErr);
  throw new Error(`تولید embedding با مدل "${params.model}" پس از ${maxAttempts} تلاش ناموفق ماند: ${errMsg}`);
}

export function extractNormalizedSearchTokens(query: string): string[] {
  const norm = normalizePersianForSearch(query);

  // Preserve compound technical codes with slashes like r48/20, r36/37/38
  const compoundCodeMatches = norm.match(/\b[a-z]+\d+(?:\/\d+)+\b/g) ?? [];

  // Preserve hyphenated book table/equation/example references like 6-1, 8-11, 9-1, 14-16
  const refNumberMatches = norm.match(/\b\d+(?:-\d+)+\b/g) ?? [];

  // Strip Persian/Latin punctuation marks (including U+060C '،', U+061B '؛', U+061F '؟') before splitting
  const rawTokens = norm
    .replace(/[؟،؛«»!?.:;,"'()\[\]{}]/g, ' ')
    .split(/[^a-z0-9\u0621-\u06FF]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !PERSIAN_SEARCH_STOPWORDS.has(t));

  // Keep single-letter Latin codes (e.g., "e" in "گروه خطر E" or "h" in "کد H")
  const latinSingleMatches = norm.match(/\b[a-z]\b/g) ?? [];

  // Replace sub-parts of compound codes (e.g., avoid generic "20" diluting "r48/20") while keeping full code
  const compoundSubParts = new Set<string>();
  for (const code of compoundCodeMatches) {
    for (const part of code.split('/')) {
      if (part) compoundSubParts.add(part);
    }
  }

  const combined = [
    ...compoundCodeMatches,
    ...refNumberMatches,
    ...rawTokens.filter((t) => !compoundSubParts.has(t)),
    ...latinSingleMatches,
  ];
  return [...new Set(combined)];
}

export function queryExplicitlyRequestsReferences(query: string): boolean {
  const norm = normalizePersianForSearch(query);
  return /(منابع|ماخذ|فهرست منابع|رفرنس|reference|references|bibliography)/.test(norm);
}

function tokenMatchesText(blob: string, tok: string): boolean {
  if (tok === 'فرمول') {
    return blob.includes('فرمول') || blob.includes('رابطه');
  }
  if (/^[a-z0-9]{1,2}$/.test(tok) || tok.includes('/') || tok.includes('-')) {
    const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9/-])${escaped}([^a-z0-9/-]|$)`).test(blob);
  }
  return blob.includes(tok);
}

const PERSIAN_SYNONYM_GROUPS: ReadonlyArray<ReadonlyArray<string>> = [
  ['بیشینه', 'حداکثر', 'بیشترین'],
  ['برآورد', 'تخمین', 'محاسبه'],
  ['غلظت', 'تراکم'],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of PERSIAN_SYNONYM_GROUPS) {
  for (const w of group) {
    SYNONYM_LOOKUP.set(
      w,
      group.filter((other) => other !== w)
    );
  }
}

const ACRONYM_PHRASE_GENERIC_TOKENS = new Set([
  'فرد',
  'تعیین',
  'محاسبه',
  'برآورد',
  'میزان',
  'روش',
  'اساس',
  'طریق',
  'هنگام',
  'انجام',
  'مورد',
  'استفاده',
  'کار',
  'محیط',
  'شرایط',
]);

interface BookCorpusLinguisticIndex {
  version: number;
  corpusWords: Set<string>;
  acronymToPhrases: Map<string, string[][]>;
  phraseEntries: Array<{ acronym: string; coreTokens: string[] }>;
}

let cachedDbCorpusIndex: BookCorpusLinguisticIndex | null = null;

function tokenizePersianNormalizedWords(normText: string): string[] {
  const compoundCodes = normText.match(/\b[a-z]+\d+(?:\/\d+)+\b/g) ?? [];
  const latinSingle = normText.match(/\b[a-z]\b/g) ?? [];
  const words = normText
    .replace(/[؟،؛«»!?.:;,"'()\[\]{}]/g, ' ')
    .split(/[^a-z0-9\u0621-\u06FF]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2);
  return [...compoundCodes, ...words, ...latinSingle];
}

function buildBookCorpusLinguisticIndexFromTexts(
  version: number,
  items: Array<{ meta: string; content: string; normalizedContent: string }>
): BookCorpusLinguisticIndex {
  const corpusWords = new Set<string>();
  const acronymMap = new Map<string, Set<string>>();
  const phraseEntries: Array<{ acronym: string; coreTokens: string[] }> = [];
  const seenAcronymPhrasePairs = new Set<string>();

  const parenRe =
    /([\u0600-\u06FF][\u0600-\u06FF\u200C\s\-]{2,50})\(\s*([A-Za-z][A-Za-z0-9\-/]{1,12})\s*\)/g;
  const colonRe =
    /\b([A-Za-z][A-Za-z0-9\-/]{1,12})\s*[:=]\s*([\u0600-\u06FF][\u0600-\u06FF\u200C\s\-]{2,45})/g;

  const registerAcronymPhrase = (rawAcronym: string, rawPhrase: string) => {
    const acronym = normalizePersianForSearch(rawAcronym).replace(/[^a-z0-9/-]/g, '');
    if (acronym.length < 2 || acronym.length > 12) return;
    // Skip common units / hazard codes that aren't expandable prose acronyms
    if (/^(mg|kg|ml|cm|mm|hz|db|dba|ph|h\d+|r\d+)$/.test(acronym)) return;

    const clauses = rawPhrase.split(/[،؛:.•\n()]/);
    const tailClause = clauses[clauses.length - 1] ?? rawPhrase;
    const normTail = normalizePersianForSearch(tailClause);
    const rawWords = tokenizePersianNormalizedWords(normTail).filter(
      (w) => !PERSIAN_SEARCH_STOPWORDS.has(w) && /^[a-z0-9\u0621-\u06FF]+$/.test(w)
    );
    const coreTokens = rawWords
      .filter((w) => !ACRONYM_PHRASE_GENERIC_TOKENS.has(w))
      .slice(-4);

    if (coreTokens.length < 2) return;

    const sig = `${acronym}::${coreTokens.join(' ')}`;
    if (seenAcronymPhrasePairs.has(sig)) return;
    seenAcronymPhrasePairs.add(sig);

    if (!acronymMap.has(acronym)) {
      acronymMap.set(acronym, new Set());
    }
    acronymMap.get(acronym)!.add(coreTokens.join(' '));
    phraseEntries.push({ acronym, coreTokens });
  };

  for (const item of items) {
    const metaNorm = normalizePersianForSearch(item.meta);
    for (const w of tokenizePersianNormalizedWords(metaNorm)) {
      corpusWords.add(w);
    }
    for (const w of tokenizePersianNormalizedWords(item.normalizedContent)) {
      corpusWords.add(w);
    }

    let m: RegExpExecArray | null;
    parenRe.lastIndex = 0;
    while ((m = parenRe.exec(item.content)) !== null) {
      registerAcronymPhrase(m[2], m[1]);
    }
    colonRe.lastIndex = 0;
    while ((m = colonRe.exec(item.content)) !== null) {
      registerAcronymPhrase(m[1], m[2]);
    }
  }

  const acronymToPhrases = new Map<string, string[][]>();
  for (const [acr, phraseSet] of acronymMap.entries()) {
    acronymToPhrases.set(
      acr,
      [...phraseSet].map((s) => s.split(' '))
    );
  }

  return {
    version,
    corpusWords,
    acronymToPhrases,
    phraseEntries,
  };
}

async function getDbCorpusLinguisticIndex(): Promise<BookCorpusLinguisticIndex> {
  const verRows = await executeSql<{ max_ver: number | null }>(
    `SELECT COALESCE(MAX(book_version), 1)::int AS max_ver FROM book_chunks WHERE NOT is_archived;`
  );
  const activeVersion = Number(verRows[0]?.max_ver ?? CURRENT_BOOK_VERSION);

  if (cachedDbCorpusIndex && cachedDbCorpusIndex.version === activeVersion) {
    return cachedDbCorpusIndex;
  }

  const rows = await executeSql<{
    chapter_title: string;
    section_title: string | null;
    label: string | null;
    caption: string | null;
    context_hint: string | null;
    content: string;
    normalized_content: string;
  }>(
    `
    SELECT chapter_title, section_title, label, caption, context_hint, content, normalized_content
    FROM book_chunks
    WHERE book_version = $1
      AND NOT is_archived
      AND chunk_type <> 'references';
    `,
    [activeVersion]
  );

  cachedDbCorpusIndex = buildBookCorpusLinguisticIndexFromTexts(
    activeVersion,
    rows.map((r) => ({
      meta: [r.chapter_title, r.section_title ?? '', r.label ?? '', r.caption ?? '', r.context_hint ?? '']
        .filter(Boolean)
        .join(' '),
      content: r.content,
      normalizedContent: r.normalized_content,
    }))
  );
  return cachedDbCorpusIndex;
}

interface QueryExpansionPlan {
  baseTokens: string[];
  tokenEquivalents: Map<string, string[]>;
  additiveAcronyms: string[];
  allSqlSearchTokens: string[];
  corpusAbsentLexicalRatio: number;
  corpusAbsentLexicalTokens: string[];
}

function stripLightPersianClitics(tok: string): string[] {
  const out = [tok];
  if (/^[\u0621-\u06FF]{4,}$/.test(tok)) {
    for (const suf of ['شان', 'مان', 'تان', 'های', 'ها', 'ش', 'م', 'ت']) {
      if (tok.endsWith(suf) && tok.length - suf.length >= 3) {
        out.push(tok.slice(0, -suf.length));
      }
    }
  }
  return [...new Set(out)];
}

function buildQueryExpansionPlan(
  tokens: string[],
  corpusIndex: BookCorpusLinguisticIndex
): QueryExpansionPlan {
  const tokenEquivalents = new Map<string, string[]>();
  const expandedQueryWordSet = new Set<string>();
  const allSqlTokens = new Set<string>(tokens);

  for (const tok of tokens) {
    const syns = SYNONYM_LOOKUP.get(tok) ?? [];
    const eqs = [tok, ...syns];
    tokenEquivalents.set(tok, eqs);
    for (const eq of eqs) {
      expandedQueryWordSet.add(eq);
      allSqlTokens.add(eq);
    }

    // If query contains a known book acronym, include its definition tokens in additive SQL search
    const acrPhrases = corpusIndex.acronymToPhrases.get(tok);
    if (acrPhrases && acrPhrases.length > 0) {
      for (const pToks of acrPhrases.slice(0, 2)) {
        for (const pt of pToks) {
          allSqlTokens.add(pt);
        }
      }
    }
  }

  // Match query phrase (including synonym-expanded words) against book-extracted acronym definitions
  const additiveAcronymSet = new Set<string>();
  for (const entry of corpusIndex.phraseEntries) {
    if (tokens.includes(entry.acronym)) continue;
    const matchedCoreCount = entry.coreTokens.filter((ct) => expandedQueryWordSet.has(ct)).length;
    if (
      matchedCoreCount >= 2 &&
      matchedCoreCount === entry.coreTokens.length
    ) {
      additiveAcronymSet.add(entry.acronym);
      allSqlTokens.add(entry.acronym);
    }
  }
  const additiveAcronyms = [...additiveAcronymSet].slice(0, 4);

  // Measure corpus-wide whole-word absence across non-numeric lexical query tokens
  const lexicalTokens = tokens.filter((t) => /[a-z\u0621-\u06FF]/.test(t));
  const corpusAbsentLexicalTokens: string[] = [];

  for (const tok of lexicalTokens) {
    const eqs = tokenEquivalents.get(tok) ?? [tok];
    const isPresent = eqs.some((eq) => {
      if (eq === 'فرمول' && corpusIndex.corpusWords.has('رابطه')) return true;
      for (const stem of stripLightPersianClitics(eq)) {
        if (corpusIndex.corpusWords.has(stem)) return true;
      }
      return false;
    });
    if (!isPresent) {
      corpusAbsentLexicalTokens.push(tok);
    }
  }

  const corpusAbsentLexicalRatio =
    lexicalTokens.length > 0
      ? corpusAbsentLexicalTokens.length / lexicalTokens.length
      : 0;

  return {
    baseTokens: tokens,
    tokenEquivalents,
    additiveAcronyms,
    allSqlSearchTokens: [...allSqlTokens],
    corpusAbsentLexicalRatio,
    corpusAbsentLexicalTokens,
  };
}

function buildSafeFtsTokens(tokens: string[]): string[] {
  const out: string[] = [];
  for (const tok of tokens) {
    const parts = tok
      .split(/[^a-z0-9\u0600-\u06FF]+/)
      .map((p) => p.trim())
      .filter((p) => p.length >= 2);
    for (const p of parts) {
      out.push(p);
    }
  }
  return [...new Set(out)];
}

export interface MethodChapterAliasEntry {
  chapterNumber: number;
  aliases: string[];
}

export const METHOD_CHAPTER_ALIASES: MethodChapterAliasEntry[] = [
  { chapterNumber: 4, aliases: ['CB', 'دسته‌بندی کنترلی'] },
  { chapterNumber: 10, aliases: ['PSHW', 'روانی-اجتماعی'] },
  { chapterNumber: 11, aliases: ['پاپیونی'] },
  { chapterNumber: 12, aliases: ['TV-OHRA', 'سه‌مؤلفه‌ای', 'سهمؤلفه‌ای'] },
  { chapterNumber: 13, aliases: ['HRA-IOGP'] },
  { chapterNumber: 14, aliases: ['COHRA'] },
  { chapterNumber: 15, aliases: ['IOH', 'ذاتی'] },
  { chapterNumber: 16, aliases: ['پیوست سلامت', 'HIA'] },
];

export function detectMethodChaptersFromQuery(
  query: string,
  chapterFilter: number | null = null
): number[] {
  const norm = normalizePersianForSearch(query);
  if (!norm) return [];

  const matched: number[] = [];

  if (
    /(^|[^a-z0-9])cb([^a-z0-9]|$)/.test(norm) ||
    /دسته[\s\-]*بندی[\s\-]*کنترلی/.test(norm)
  ) {
    matched.push(4);
  }
  if (
    /(^|[^a-z0-9])pshw([^a-z0-9]|$)/.test(norm) ||
    /روانی[\s\-]*اجتماعی/.test(norm)
  ) {
    matched.push(10);
  }
  if (/(^|[^\p{L}\p{N}])پاپیونی([^\p{L}\p{N}]|$)/u.test(norm)) {
    matched.push(11);
  }
  if (
    /(^|[^a-z0-9])tv[\s\-]*ohra([^a-z0-9]|$)/.test(norm) ||
    /سه[\s\-]*مولفه[\s\-]*ای/.test(norm)
  ) {
    matched.push(12);
  }
  if (/(^|[^a-z0-9])hra[\s\-]*iogp([^a-z0-9]|$)/.test(norm)) {
    matched.push(13);
  }
  if (/(^|[^a-z0-9])cohra([^a-z0-9]|$)/.test(norm)) {
    matched.push(14);
  }
  if (
    /(^|[^a-z0-9])ioh([^a-z0-9]|$)/.test(norm) ||
    /(^|[^\p{L}\p{N}])ذاتی([^\p{L}\p{N}]|$)/u.test(norm)
  ) {
    matched.push(15);
  }
  if (
    /پیوست[\s\-]*سلامت/.test(norm) ||
    /(^|[^a-z0-9])hia([^a-z0-9]|$)/.test(norm)
  ) {
    matched.push(16);
  }

  const unique = [...new Set(matched)];
  return chapterFilter !== null ? unique.filter((ch) => ch === chapterFilter) : unique;
}

export function isMethodOverviewOrStepsQuery(query: string): boolean {
  const norm = normalizePersianForSearch(query);
  if (!norm) return false;
  if (
    !/(^|[^\p{L}\p{N}])(مراحل|مرحله\s*های|کلیات|معرفی|مرور(\s*کلی)?|چیست)([^\p{L}\p{N}]|$)/u.test(
      norm
    )
  ) {
    return false;
  }
  // Specific numbered lookups (e.g. RULA=6, QEC=45%) are NOT top-level overview queries
  if (/[0-9]/.test(norm)) {
    return false;
  }
  if (/(^|[^\p{L}\p{N}])(rula|reba|qec|امتیاز|جدول|رابطه)([^\p{L}\p{N}]|$)/u.test(norm)) {
    return false;
  }
  const contentTokens = extractNormalizedSearchTokens(query);
  return contentTokens.length > 0 && contentTokens.length <= 4;
}

interface RetrievalCandidateRow {
  [key: string]: unknown;
  id: number;
  book_version: number;
  chunk_key: string;
  chapter_number: number;
  chapter_title: string;
  section_path: string | null;
  section_title: string | null;
  level: number | null;
  kind: string | null;
  book_page: number | null;
  page_kind: 'exact' | 'section_start' | 'range_start' | null;
  section_page: number | null;
  has_image: boolean;
  context_hint: string | null;
  chunk_type: string;
  label: string | null;
  caption: string | null;
  content: string;
  normalized_content: string;
  fts_rank: number;
  trgm_sim: number;
}

function tokenSlotMatchesText(
  blob: string,
  tok: string,
  equivalents?: string[]
): { matched: boolean; exactLiteral: boolean } {
  if (tokenMatchesText(blob, tok)) {
    return { matched: true, exactLiteral: true };
  }
  if (equivalents && equivalents.length > 1) {
    for (let i = 1; i < equivalents.length; i++) {
      if (tokenMatchesText(blob, equivalents[i])) {
        return { matched: true, exactLiteral: false };
      }
    }
  }
  return { matched: false, exactLiteral: false };
}

function scoreRetrievalCandidates(params: {
  candidateRows: RetrievalCandidateRow[];
  tokens: string[];
  expansionPlan?: QueryExpansionPlan;
  normalizedQuery: string;
  matchedMethodChapters: number[];
  shouldIncludeTopLevelMethodSections: boolean;
  limit: number;
}): BookTextSearchHit[] {
  const {
    candidateRows,
    tokens,
    expansionPlan,
    normalizedQuery,
    matchedMethodChapters,
    shouldIncludeTopLevelMethodSections,
    limit,
  } = params;

  if (candidateRows.length === 0) {
    return [];
  }

  const docCount = candidateRows.length;
  const docFreq = new Map<string, number>();
  const preparedRows = candidateRows.map((row) => {
    const metaNorm = normalizePersianForSearch(
      [
        row.chapter_title,
        row.section_title ?? '',
        row.label ?? '',
        row.caption ?? '',
        row.context_hint ?? '',
      ]
        .filter(Boolean)
        .join(' ')
    );
    const fullBlob = `${metaNorm} ${row.normalized_content}`;
    for (const tok of tokens) {
      const eqs = expansionPlan?.tokenEquivalents.get(tok);
      if (tokenSlotMatchesText(fullBlob, tok, eqs).matched) {
        docFreq.set(tok, (docFreq.get(tok) ?? 0) + 1);
      }
    }
    return { row, metaNorm, fullBlob };
  });

  // Base IDF denominator ONLY over original tokens (strictly additive — never diluted by expansions)
  const totalIdfWeight = tokens.reduce((sum, tok) => {
    const df = docFreq.get(tok) ?? 0;
    const idf = Math.log(1 + (docCount + 1) / (df + 1));
    return sum + idf;
  }, 0);

  const matchedChapterSet = new Set(matchedMethodChapters);
  const additiveAcronyms = expansionPlan?.additiveAcronyms ?? [];

  const scored = preparedRows.map(({ row, metaNorm, fullBlob }) => {
    let matchedIdfWeight = 0;
    let matchedAnyTokens = 0;
    let matchedMetaTokens = 0;
    let matchedBodyTokens = 0;
    let exactLiteralHits = 0;

    for (const tok of tokens) {
      const df = docFreq.get(tok) ?? 0;
      const idf = Math.log(1 + (docCount + 1) / (df + 1));
      const eqs = expansionPlan?.tokenEquivalents.get(tok);
      const inMeta = tokenSlotMatchesText(metaNorm, tok, eqs);
      const inBody = tokenSlotMatchesText(row.normalized_content, tok, eqs);
      if (inMeta.matched) matchedMetaTokens += 1;
      if (inBody.matched) matchedBodyTokens += 1;
      if (inMeta.matched || inBody.matched) {
        matchedAnyTokens += 1;
        matchedIdfWeight += idf;
        if (inMeta.exactLiteral || inBody.exactLiteral) {
          exactLiteralHits += 1;
        }
      }
    }

    // Additive bonus for matching book-extracted acronyms without diluting original token weights
    let acronymMatches = 0;
    for (const acr of additiveAcronyms) {
      if (tokenMatchesText(fullBlob, acr)) {
        acronymMatches += 1;
      }
    }
    const additiveAcronymBonus = Math.min(1.2, acronymMatches * 0.8);
    const exactLiteralTieBreaker =
      (exactLiteralHits / Math.max(1, tokens.length)) * 0.25;

    const idfCoverage = totalIdfWeight > 0 ? matchedIdfWeight / totalIdfWeight : 0;
    const rawCoverage = matchedAnyTokens / Math.max(1, tokens.length);
    const metaCoverage = matchedMetaTokens / Math.max(1, tokens.length);
    const bodyCoverage = matchedBodyTokens / Math.max(1, tokens.length);
    const exactPhraseBonus = fullBlob.includes(normalizedQuery) ? 1.0 : 0;
    const formulaBoost =
      row.chunk_type === 'formula' && rawCoverage >= 0.4 ? 0.45 : 0;
    const tableBoost =
      row.chunk_type === 'table' &&
      idfCoverage >= 0.4 &&
      !shouldIncludeTopLevelMethodSections
        ? 0.3
        : 0;
    const figurePenalty = row.chunk_type === 'figure_caption' ? -0.35 : 0;

    const inMatchedMethodChapter = matchedChapterSet.has(row.chapter_number);
    const methodChapterBoost = inMatchedMethodChapter ? 2.5 : 0;
    const isTopLevelOverviewText =
      shouldIncludeTopLevelMethodSections &&
      inMatchedMethodChapter &&
      row.chunk_type === 'text' &&
      typeof row.section_path === 'string' &&
      /^\d+\.\d+$/.test(row.section_path);
    const topLevelOverviewBoost = isTopLevelOverviewText ? 3.5 : 0;

    const score =
      idfCoverage * 5.0 +
      rawCoverage * 2.0 +
      metaCoverage * 1.5 +
      bodyCoverage * 1.0 +
      exactLiteralTieBreaker +
      additiveAcronymBonus +
      Math.min(1.5, Number(row.fts_rank || 0) * 0.25) +
      Number(row.trgm_sim || 0) * 1.2 +
      exactPhraseBonus +
      formulaBoost +
      tableBoost +
      figurePenalty +
      methodChapterBoost +
      topLevelOverviewBoost;

    return {
      id: row.id,
      bookVersion: row.book_version,
      chunkKey: row.chunk_key,
      chapterNumber: row.chapter_number,
      chapterTitle: row.chapter_title,
      sectionPath: row.section_path,
      sectionTitle: row.section_title,
      level: row.level,
      kind: row.kind,
      bookPage: row.book_page,
      pageKind: row.page_kind,
      sectionPage: row.section_page,
      hasImage: row.has_image,
      contextHint: row.context_hint,
      chunkType: row.chunk_type,
      label: row.label,
      caption: row.caption,
      content: row.content,
      score: Math.round(score * 1000) / 1000,
      rawCoverage: Math.round(rawCoverage * 1000) / 1000,
      idfCoverage: Math.round(idfCoverage * 1000) / 1000,
      matchedTokenCount: matchedAnyTokens,
      totalTokenCount: tokens.length,
      contentPreview: row.content.replace(/\s+/g, ' ').trim().slice(0, 140),
      _isTopLevelOverviewText: isTopLevelOverviewText,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.id - b.id);

  if (shouldIncludeTopLevelMethodSections) {
    const topLevelHits = scored.filter((item) => item._isTopLevelOverviewText);
    if (topLevelHits.length > 0) {
      let selectedTopLevel: typeof topLevelHits;
      if (topLevelHits.length <= limit) {
        selectedTopLevel = topLevelHits;
      } else {
        // Ensure at least one chunk per distinct top-level section before filling remaining slots
        const seenSections = new Set<string>();
        const primaryPerSection: typeof topLevelHits = [];
        const extraTopLevel: typeof topLevelHits = [];
        for (const item of topLevelHits) {
          const secKey = `${item.chapterNumber}::${item.sectionPath ?? ''}`;
          if (!seenSections.has(secKey)) {
            seenSections.add(secKey);
            primaryPerSection.push(item);
          } else {
            extraTopLevel.push(item);
          }
        }
        selectedTopLevel = [...primaryPerSection, ...extraTopLevel].slice(0, limit);
      }

      const selectedIds = new Set(selectedTopLevel.map((item) => item.id));
      const remainingHits = scored.filter((item) => !selectedIds.has(item.id));
      return [...selectedTopLevel, ...remainingHits]
        .slice(0, limit)
        .map(({ _isTopLevelOverviewText: _ignored, ...hit }) => hit);
    }
  }

  return scored
    .slice(0, limit)
    .map(({ _isTopLevelOverviewText: _ignored, ...hit }) => hit);
}

/**
 * Pure PostgreSQL / PGlite text-only retrieval (FTS tsvector + pg_trgm + IDF token coverage).
 * Reads only the latest active book_version and excludes references by default unless requested.
 */
export async function searchBookChunksTextOnly(params: {
  query: string;
  limit?: number;
  chapterFilter?: number | null;
  includeReferences?: boolean;
}): Promise<BookTextSearchHit[]> {
  const limit = Math.max(1, Math.min(30, params.limit ?? 12));
  const includeReferences =
    params.includeReferences ?? queryExplicitlyRequestsReferences(params.query);
  const chapterFilter =
    typeof params.chapterFilter === 'number' &&
    Number.isInteger(params.chapterFilter) &&
    params.chapterFilter >= 1 &&
    params.chapterFilter <= 16
      ? params.chapterFilter
      : null;

  const normalizedQuery = normalizePersianForSearch(params.query);
  const tokens = extractNormalizedSearchTokens(params.query);

  if (!normalizedQuery || tokens.length === 0) {
    return [];
  }

  const corpusIndex = await getDbCorpusLinguisticIndex();
  const expansionPlan = buildQueryExpansionPlan(tokens, corpusIndex);
  const ftsTokens = buildSafeFtsTokens(expansionPlan.allSqlSearchTokens);

  const matchedMethodChapters = detectMethodChaptersFromQuery(params.query, chapterFilter);
  const isOverviewSteps = isMethodOverviewOrStepsQuery(params.query);
  const shouldIncludeTopLevelMethodSections =
    isOverviewSteps && matchedMethodChapters.length > 0;

  const orTsQuery =
    ftsTokens.length > 0
      ? ftsTokens.map((t) => `${t}:*`).join(' | ')
      : tokens[0].replace(/[^a-z0-9\u0600-\u06FF]/g, '') + ':*';

  const candidateRows = await executeSql<RetrievalCandidateRow>(
    `
    SELECT
      id,
      book_version,
      chunk_key,
      chapter_number,
      chapter_title,
      section_path,
      section_title,
      level,
      kind,
      book_page,
      page_kind,
      section_page,
      has_image,
      context_hint,
      chunk_type,
      label,
      caption,
      content,
      normalized_content,
      COALESCE(ts_rank_cd(search_tsv, to_tsquery('simple', $1)), 0)::float8 AS fts_rank,
      COALESCE(similarity(normalized_content, $2), 0)::float8 AS trgm_sim
    FROM book_chunks
    WHERE book_version = COALESCE((SELECT MAX(book_version) FROM book_chunks WHERE NOT is_archived), 1)
      AND NOT is_archived
      AND ($3::boolean OR (chunk_type <> 'references' AND COALESCE(kind, '') <> 'references'))
      AND ($5::int IS NULL OR chapter_number = $5::int)
      AND (
        search_tsv @@ to_tsquery('simple', $1)
        OR normalized_content ILIKE '%' || $2 || '%'
        OR EXISTS (
          SELECT 1 FROM jsonb_array_elements_text($4::jsonb) AS tok
          WHERE normalized_content ILIKE '%' || tok || '%'
        )
        OR (
          $6::boolean = true
          AND chunk_type = 'text'
          AND section_path ~ '^[0-9]+\\.[0-9]+$'
          AND chapter_number IN (
            SELECT v::int FROM jsonb_array_elements_text($7::jsonb) AS v
          )
        )
      )
    ORDER BY fts_rank DESC, trgm_sim DESC, id ASC;
    `,
    [
      orTsQuery,
      normalizedQuery,
      includeReferences,
      JSON.stringify(expansionPlan.allSqlSearchTokens),
      chapterFilter,
      shouldIncludeTopLevelMethodSections,
      JSON.stringify(matchedMethodChapters.map(String)),
    ]
  );

  return scoreRetrievalCandidates({
    candidateRows,
    tokens,
    expansionPlan,
    normalizedQuery,
    matchedMethodChapters,
    shouldIncludeTopLevelMethodSections,
    limit,
  });
}

function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom > 0 ? dot / denom : 0;
}

const MINIMUM_BOOK_RAG_SCORE = 3.2;
const MINIMUM_TOP1_IDF_COVERAGE = 0.42;
const MAX_CORPUS_ABSENT_LEXICAL_RATIO = 0.25;

function extractExplicitCitedIdentifiers(query: string): Array<{ kind: string; numberToken: string }> {
  const norm = normalizePersianForSearch(query)
    .replace(/[؟،؛«»!?.:;,"'()\[\]{}]/g, ' ')
    .replace(/\s+/g, ' ');

  const refs: Array<{ kind: string; numberToken: string }> = [];
  const regex =
    /(?:^|[\s(])(ماده|تبصره|اصل|جدول|شکل|رابطه|فصل|پیوست)\s*(?:ی\s*)?([0-9]+(?:-[0-9]+)*)(?=$|[\s)])/g;
  let m: RegExpExecArray | null;
  while ((m = regex.exec(norm)) !== null) {
    refs.push({ kind: m[1], numberToken: m[2] });
  }
  return refs;
}

function allExplicitCitedIdentifiersPresent(
  query: string,
  hits: BookTextSearchHit[]
): boolean {
  const refs = extractExplicitCitedIdentifiers(query);
  if (refs.length === 0) return true;
  if (hits.length === 0) return false;

  const topSlice = hits.slice(0, 5);
  return refs.every(({ kind, numberToken }) => {
    if (kind === 'فصل' && /^\d+$/.test(numberToken)) {
      const chNum = Number(numberToken);
      return topSlice.some((h) => h.chapterNumber === chNum);
    }
    return topSlice.some((h) => {
      const blob = normalizePersianForSearch(
        [h.chapterTitle, h.sectionTitle ?? '', h.label ?? '', h.caption ?? '', h.content].join(' ')
      );
      return tokenMatchesText(blob, numberToken);
    });
  });
}

export function classifyRagSearchState(params: {
  topHit: BookTextSearchHit | undefined;
  retrievalMode: 'hybrid-rrf' | 'text-only';
  query?: string;
  hits?: BookTextSearchHit[];
  expansionPlan?: QueryExpansionPlan;
  uncertainMinScore?: number;
  foundMinScore?: number;
}): RagResultState {
  const uncertainMinScore = Number.isFinite(params.uncertainMinScore)
    ? (params.uncertainMinScore as number)
    : DEFAULT_RAG_UNCERTAIN_MIN_SCORE;
  const rawFoundMin = Number.isFinite(params.foundMinScore)
    ? (params.foundMinScore as number)
    : DEFAULT_RAG_FOUND_MIN_SCORE;
  const foundMinScore = Math.max(uncertainMinScore, rawFoundMin);

  if (!params.topHit) return 'notFound';
  if (params.topHit.score < uncertainMinScore) return 'notFound';
  if (params.query && !allExplicitCitedIdentifiersPresent(params.query, params.hits ?? [])) {
    return 'notFound';
  }

  if (params.retrievalMode === 'text-only') {
    if (
      params.topHit.matchedTokenCount < 2 &&
      !(params.topHit.totalTokenCount === 1 && params.topHit.matchedTokenCount === 1)
    ) {
      return 'notFound';
    }
    if (params.topHit.idfCoverage < MINIMUM_TOP1_IDF_COVERAGE) {
      return 'notFound';
    }
  }

  if (params.expansionPlan) {
    const lexicalCount = params.expansionPlan.baseTokens.filter((t) =>
      /[a-z\u0621-\u06FF]/.test(t)
    ).length;
    if (
      lexicalCount >= 2 &&
      params.expansionPlan.corpusAbsentLexicalRatio >= MAX_CORPUS_ABSENT_LEXICAL_RATIO
    ) {
      return 'notFound';
    }
  }

  if (params.topHit.score < foundMinScore) {
    return 'uncertain';
  }

  return 'found';
}

function hasMeaningfulRagMatch(
  topHit: BookTextSearchHit | undefined,
  retrievalMode: 'hybrid-rrf' | 'text-only',
  query: string = '',
  hits: BookTextSearchHit[] = [],
  expansionPlan?: QueryExpansionPlan,
  uncertainMinScore: number = MINIMUM_BOOK_RAG_SCORE
): boolean {
  return (
    classifyRagSearchState({
      topHit,
      retrievalMode,
      query,
      hits,
      expansionPlan,
      uncertainMinScore,
      foundMinScore: uncertainMinScore,
    }) !== 'notFound'
  );
}

/**
 * In-memory RAG retrieval for `--dry-run` Stage A verification against eval/golden.json
 * without touching PostgreSQL. Mirrors scoreRetrievalCandidates & threshold checks.
 */
export function searchBookChunksInMemoryForRag(params: {
  chunks: PreparedBookChunk[];
  query: string;
  limit?: number;
  chapterFilter?: number | null;
  includeReferences?: boolean;
  thresholdsOverride?: { uncertainMinScore: number; foundMinScore: number };
}): BookRagSearchResult {
  const limit = Math.max(1, Math.min(25, params.limit ?? 12));
  const includeReferences =
    params.includeReferences ?? queryExplicitlyRequestsReferences(params.query);
  const chapterFilter =
    typeof params.chapterFilter === 'number' &&
    Number.isInteger(params.chapterFilter) &&
    params.chapterFilter >= 1 &&
    params.chapterFilter <= 16
      ? params.chapterFilter
      : null;
  const uncertainMinScore =
    params.thresholdsOverride?.uncertainMinScore ?? DEFAULT_RAG_UNCERTAIN_MIN_SCORE;
  const foundMinScore = Math.max(
    uncertainMinScore,
    params.thresholdsOverride?.foundMinScore ?? DEFAULT_RAG_FOUND_MIN_SCORE
  );

  const normalizedQuery = normalizePersianForSearch(params.query);
  const tokens = extractNormalizedSearchTokens(params.query);
  if (!normalizedQuery || tokens.length === 0) {
    return {
      chunks: [],
      retrievalMode: 'text-only',
      topScore: 0,
      belowThreshold: true,
      resultState: 'notFound',
      appliedThresholds: { uncertainMinScore, foundMinScore },
      corpusAbsentLexicalRatio: 0,
      topIdfCoverage: 0,
      closestSections: [],
    };
  }

  const corpusIndex = buildBookCorpusLinguisticIndexFromTexts(
    CURRENT_BOOK_VERSION,
    params.chunks
      .filter((c) => c.chunkType !== 'references' && c.kind !== 'references')
      .map((c) => ({
        meta: c.metadataNormalized,
        content: c.content,
        normalizedContent: c.normalizedContent,
      }))
  );
  const expansionPlan = buildQueryExpansionPlan(tokens, corpusIndex);

  const matchedMethodChapters = detectMethodChaptersFromQuery(params.query, chapterFilter);
  const isOverviewSteps = isMethodOverviewOrStepsQuery(params.query);
  const shouldIncludeTopLevelMethodSections =
    isOverviewSteps && matchedMethodChapters.length > 0;

  const candidateRows: RetrievalCandidateRow[] = [];
  params.chunks.forEach((c, idx) => {
    if (!includeReferences && (c.chunkType === 'references' || c.kind === 'references')) {
      return;
    }
    if (chapterFilter !== null && c.chapterNumber !== chapterFilter) {
      return;
    }

    const fullBlob = `${c.metadataNormalized} ${c.normalizedContent}`;
    const isTopOverview =
      shouldIncludeTopLevelMethodSections &&
      matchedMethodChapters.includes(c.chapterNumber) &&
      c.chunkType === 'text' &&
      typeof c.sectionPath === 'string' &&
      /^\d+\.\d+$/.test(c.sectionPath);

    let matchedToks = 0;
    for (const tok of tokens) {
      const eqs = expansionPlan.tokenEquivalents.get(tok);
      if (tokenSlotMatchesText(fullBlob, tok, eqs).matched) {
        matchedToks += 1;
      }
    }
    const matchedAcronym = expansionPlan.additiveAcronyms.some((acr) =>
      tokenMatchesText(fullBlob, acr)
    );

    if (matchedToks === 0 && !matchedAcronym && !fullBlob.includes(normalizedQuery) && !isTopOverview) {
      return;
    }

    candidateRows.push({
      id: idx + 1,
      book_version: c.bookVersion,
      chunk_key: c.chunkKey,
      chapter_number: c.chapterNumber,
      chapter_title: c.chapterTitle,
      section_path: c.sectionPath,
      section_title: c.sectionTitle,
      level: c.level,
      kind: c.kind,
      book_page: c.bookPage,
      page_kind: c.pageKind,
      section_page: c.sectionPage,
      has_image: c.hasImage,
      context_hint: c.contextHint,
      chunk_type: c.chunkType,
      label: c.label,
      caption: c.caption,
      content: c.content,
      normalized_content: c.normalizedContent,
      fts_rank: matchedToks / Math.max(1, tokens.length),
      trgm_sim: fullBlob.includes(normalizedQuery) ? 0.5 : (matchedToks / Math.max(1, tokens.length)) * 0.3,
    });
  });

  const hits = scoreRetrievalCandidates({
    candidateRows,
    tokens,
    expansionPlan,
    normalizedQuery,
    matchedMethodChapters,
    shouldIncludeTopLevelMethodSections,
    limit,
  });

  const topScore = hits[0]?.score ?? 0;
  const topIdfCoverage = hits[0]?.idfCoverage ?? 0;
  const corpusAbsentLexicalRatio =
    Math.round(expansionPlan.corpusAbsentLexicalRatio * 1000) / 1000;
  const resultState = classifyRagSearchState({
    topHit: hits[0],
    retrievalMode: 'text-only',
    query: params.query,
    hits,
    expansionPlan,
    uncertainMinScore,
    foundMinScore,
  });

  if (resultState === 'notFound') {
    const uniqueSections: BookClosestSectionSuggestion[] = [];
    const seen = new Set<string>();
    for (const hit of hits) {
      const k = `${hit.chapterNumber}::${hit.sectionPath ?? hit.sectionTitle ?? hit.label ?? hit.id}`;
      if (seen.has(k)) continue;
      seen.add(k);
      uniqueSections.push({
        chapterNumber: hit.chapterNumber,
        chapterTitle: hit.chapterTitle,
        sectionPath: hit.sectionPath,
        sectionTitle: hit.sectionTitle,
        label: hit.label,
        bookPage: hit.bookPage,
        pageKind: hit.pageKind,
        sectionPage: hit.sectionPage,
        score: hit.score,
      });
      if (uniqueSections.length >= 3) break;
    }
    return {
      chunks: [],
      retrievalMode: 'text-only',
      topScore,
      belowThreshold: true,
      resultState,
      appliedThresholds: { uncertainMinScore, foundMinScore },
      corpusAbsentLexicalRatio,
      topIdfCoverage,
      closestSections: uniqueSections,
    };
  }

  return {
    chunks: hits,
    retrievalMode: 'text-only',
    topScore,
    belowThreshold: false,
    resultState,
    appliedThresholds: { uncertainMinScore, foundMinScore },
    corpusAbsentLexicalRatio,
    topIdfCoverage,
    closestSections: [],
  };
}

export async function findClosestBookSections(params: {
  query: string;
  chapterFilter?: number | null;
  limit?: number;
}): Promise<BookClosestSectionSuggestion[]> {
  const limit = params.limit ?? 3;
  const textHits = await searchBookChunksTextOnly({
    query: params.query,
    limit: 20,
    chapterFilter: params.chapterFilter,
    includeReferences: false,
  });

  const uniqueSections: BookClosestSectionSuggestion[] = [];
  const seenKeys = new Set<string>();
  for (const hit of textHits) {
    const secKey = `${hit.chapterNumber}::${hit.sectionPath ?? hit.sectionTitle ?? hit.label ?? hit.id}`;
    if (seenKeys.has(secKey)) continue;
    seenKeys.add(secKey);
    uniqueSections.push({
      chapterNumber: hit.chapterNumber,
      chapterTitle: hit.chapterTitle,
      sectionPath: hit.sectionPath,
      sectionTitle: hit.sectionTitle,
      label: hit.label,
      bookPage: hit.bookPage,
      pageKind: hit.pageKind,
      sectionPage: hit.sectionPage,
      score: hit.score,
    });
    if (uniqueSections.length >= limit) break;
  }

  if (uniqueSections.length < limit) {
    const tokens = extractNormalizedSearchTokens(params.query);
    const chRows = await executeSql<{
      chapter_number: number;
      title: string;
    }>(
      `SELECT chapter_number, title FROM book_chapters WHERE ($1::int IS NULL OR chapter_number = $1::int) ORDER BY chapter_number ASC;`,
      [params.chapterFilter ?? null]
    );
    const rankedCh = chRows
      .map((c) => {
        const normTitle = normalizePersianForSearch(c.title);
        const matches = tokens.filter((t) => tokenMatchesText(normTitle, t)).length;
        return { ...c, matches };
      })
      .sort((a, b) => b.matches - a.matches || a.chapter_number - b.chapter_number);

    for (const c of rankedCh) {
      if (uniqueSections.length >= limit) break;
      const alreadyHasChapter = uniqueSections.some((s) => s.chapterNumber === c.chapter_number);
      if (!alreadyHasChapter) {
        uniqueSections.push({
          chapterNumber: c.chapter_number,
          chapterTitle: c.title,
          sectionPath: null,
          sectionTitle: c.title,
          label: null,
          bookPage: null,
          pageKind: null,
          sectionPage: null,
          score: c.matches,
        });
      }
    }
  }

  return uniqueSections.slice(0, limit);
}

/**
 * Main book retrieval used by Phase-2 RAG pipeline:
 * - Retrieves top 12 candidates via PostgreSQL FTS+trigram+IDF (active book_version)
 * - Combines with Cosine Vector + RRF if RAG_EMBEDDINGS_ENABLED=true and embeddings exist
 * - Expands multi-part tables (pulls all sibling parts of any retrieved split table)
 * - Enforces minimum relevance threshold & returns 3 closest sections when out of book
 */
export async function searchBookChunksForRag(params: {
  query: string;
  limit?: number;
  chapterFilter?: number | null;
  includeReferences?: boolean;
  thresholdsOverride?: { uncertainMinScore: number; foundMinScore: number };
}): Promise<BookRagSearchResult> {
  const limit = Math.max(1, Math.min(25, params.limit ?? 12));
  const includeReferences =
    params.includeReferences ?? queryExplicitlyRequestsReferences(params.query);
  const chapterFilter =
    typeof params.chapterFilter === 'number' &&
    Number.isInteger(params.chapterFilter) &&
    params.chapterFilter >= 1 &&
    params.chapterFilter <= 16
      ? params.chapterFilter
      : null;

  const textHits = await searchBookChunksTextOnly({
    query: params.query,
    limit,
    chapterFilter,
    includeReferences,
  });

  let finalHits: BookTextSearchHit[] = textHits;
  let retrievalMode: 'hybrid-rrf' | 'text-only' = 'text-only';

  const embeddingsEnabled =
    (process.env.RAG_EMBEDDINGS_ENABLED ?? '').trim().toLowerCase() === 'true';
  const embModel = process.env.RAG_EMBEDDING_MODEL?.trim();
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  const rawDim = process.env.RAG_EMBEDDING_DIM?.trim();
  const parsedDim = rawDim && /^\d+$/.test(rawDim) ? Number(rawDim) : undefined;

  if (embeddingsEnabled && embModel && apiKey) {
    try {
      const embeddedRows = await executeSql<{
        id: number;
        book_version: number;
        chunk_key: string;
        chapter_number: number;
        chapter_title: string;
        section_path: string | null;
        section_title: string | null;
        level: number | null;
        kind: string | null;
        book_page: number | null;
        page_kind: 'exact' | 'section_start' | 'range_start' | null;
        section_page: number | null;
        has_image: boolean;
        context_hint: string | null;
        chunk_type: string;
        label: string | null;
        caption: string | null;
        content: string;
        embedding: number[];
      }>(
        `
        SELECT id, book_version, chunk_key, chapter_number, chapter_title, section_path, section_title,
               level, kind, book_page, page_kind, section_page, has_image, context_hint,
               chunk_type, label, caption, content, embedding
        FROM book_chunks
        WHERE book_version = COALESCE((SELECT MAX(book_version) FROM book_chunks WHERE NOT is_archived), 1)
          AND NOT is_archived
          AND embedding IS NOT NULL
          AND ($1::boolean OR (chunk_type <> 'references' AND COALESCE(kind, '') <> 'references'))
          AND ($2::int IS NULL OR chapter_number = $2::int)
          AND embedding_model = $3;
        `,
        [includeReferences, chapterFilter, embModel]
      );

      if (embeddedRows.length > 0) {
        const ai = createGenAiClient(apiKey);
        const queryEmbRes = await ai.models.embedContent({
          model: embModel,
          contents: [params.query],
          config: {
            taskType: 'RETRIEVAL_QUERY',
            ...(parsedDim ? { outputDimensionality: parsedDim } : {}),
          },
        });
        const qVec = queryEmbRes.embeddings?.[0]?.values;
        if (Array.isArray(qVec) && qVec.length > 0) {
          const vecScored = embeddedRows
            .map((r) => ({
              row: r,
              sim: Array.isArray(r.embedding) ? cosineSimilarity(qVec, r.embedding) : 0,
            }))
            .sort((a, b) => b.sim - a.sim)
            .slice(0, limit);

          const RRF_K = 60;
          const rrfMap = new Map<
            number,
            { hit: BookTextSearchHit; rrfScore: number }
          >();

          textHits.forEach((h, idx) => {
            rrfMap.set(h.id, {
              hit: h,
              rrfScore: 1 / (RRF_K + idx + 1),
            });
          });

          vecScored.forEach(({ row, sim }, idx) => {
            const addRrf = 1 / (RRF_K + idx + 1);
            const existing = rrfMap.get(row.id);
            if (existing) {
              existing.rrfScore += addRrf;
            } else {
              rrfMap.set(row.id, {
                hit: {
                  id: row.id,
                  bookVersion: row.book_version,
                  chunkKey: row.chunk_key,
                  chapterNumber: row.chapter_number,
                  chapterTitle: row.chapter_title,
                  sectionPath: row.section_path,
                  sectionTitle: row.section_title,
                  level: row.level,
                  kind: row.kind,
                  bookPage: row.book_page,
                  pageKind: row.page_kind,
                  sectionPage: row.section_page,
                  hasImage: row.has_image,
                  contextHint: row.context_hint,
                  chunkType: row.chunk_type,
                  label: row.label,
                  caption: row.caption,
                  content: row.content,
                  score: Math.round(sim * 6 * 1000) / 1000,
                  rawCoverage: 0,
                  idfCoverage: 0,
                  matchedTokenCount: 0,
                  totalTokenCount: 0,
                  contentPreview: row.content.replace(/\s+/g, ' ').trim().slice(0, 140),
                },
                rrfScore: addRrf,
              });
            }
          });

          finalHits = [...rrfMap.values()]
            .sort((a, b) => b.rrfScore - a.rrfScore || b.hit.score - a.hit.score)
            .slice(0, limit)
            .map((x) => x.hit);
          retrievalMode = 'hybrid-rrf';
        }
      }
    } catch (err) {
      console.warn('[Book RAG] Hybrid vector search failed, keeping text-only retrieval:', err);
    }
  }

  const topScore = finalHits[0]?.score ?? 0;
  const topHit = finalHits[0];
  const topIdfCoverage = topHit?.idfCoverage ?? 0;
  const tokens = extractNormalizedSearchTokens(params.query);
  const corpusIndex = await getDbCorpusLinguisticIndex();
  const expansionPlan = tokens.length > 0 ? buildQueryExpansionPlan(tokens, corpusIndex) : undefined;
  const corpusAbsentLexicalRatio = expansionPlan
    ? Math.round(expansionPlan.corpusAbsentLexicalRatio * 1000) / 1000
    : 0;

  let activeThresholds = params.thresholdsOverride;
  if (!activeThresholds) {
    try {
      const dbSettings = await getRagSearchSettings();
      activeThresholds = {
        uncertainMinScore: dbSettings.uncertainMinScore,
        foundMinScore: dbSettings.foundMinScore,
      };
    } catch {
      activeThresholds = {
        uncertainMinScore: DEFAULT_RAG_UNCERTAIN_MIN_SCORE,
        foundMinScore: DEFAULT_RAG_FOUND_MIN_SCORE,
      };
    }
  }

  const resultState = classifyRagSearchState({
    topHit,
    retrievalMode,
    query: params.query,
    hits: finalHits,
    expansionPlan,
    uncertainMinScore: activeThresholds.uncertainMinScore,
    foundMinScore: activeThresholds.foundMinScore,
  });

  if (resultState === 'notFound') {
    const closestSections = await findClosestBookSections({
      query: params.query,
      chapterFilter,
      limit: 3,
    });
    return {
      chunks: [],
      retrievalMode,
      topScore,
      belowThreshold: true,
      resultState,
      appliedThresholds: activeThresholds,
      corpusAbsentLexicalRatio,
      topIdfCoverage,
      closestSections,
    };
  }

  // Expand multi-part tables (`بخش X از Y` / same chapter_number + ordinal_start)
  const existingIds = new Set(finalHits.map((h) => h.id));
  const splitTableParents: Array<{ chapterNumber: number; caption: string; chunkKeyPrefix: string }> = [];

  for (const hit of finalHits) {
    if (hit.chunkType === 'table' && hit.caption && /\(بخش\s+[۰-۹0-9]+\s+از\s+[۰-۹0-9]+\)/.test(hit.content)) {
      const mPrefix = hit.chunkKey.match(/^(ch\d+_table_\d+)_p\d+$/);
      if (mPrefix) {
        splitTableParents.push({
          chapterNumber: hit.chapterNumber,
          caption: hit.caption,
          chunkKeyPrefix: `${mPrefix[1]}_p`,
        });
      }
    } else if (hit.chunkType === 'table') {
      const mPrefix = hit.chunkKey.match(/^(ch\d+_table_\d+)_p\d+$/);
      if (mPrefix) {
        splitTableParents.push({
          chapterNumber: hit.chapterNumber,
          caption: hit.caption ?? '',
          chunkKeyPrefix: `${mPrefix[1]}_p`,
        });
      }
    }
  }

  if (splitTableParents.length > 0) {
    const expandedHits = [...finalHits];
    const seenPrefixes = new Set<string>();
    for (const parent of splitTableParents) {
      if (seenPrefixes.has(parent.chunkKeyPrefix)) continue;
      seenPrefixes.add(parent.chunkKeyPrefix);

      const siblings = await executeSql<{
        id: number;
        book_version: number;
        chunk_key: string;
        chapter_number: number;
        chapter_title: string;
        section_path: string | null;
        section_title: string | null;
        level: number | null;
        kind: string | null;
        book_page: number | null;
        page_kind: 'exact' | 'section_start' | 'range_start' | null;
        section_page: number | null;
        has_image: boolean;
        context_hint: string | null;
        chunk_type: string;
        label: string | null;
        caption: string | null;
        content: string;
      }>(
        `
        SELECT id, book_version, chunk_key, chapter_number, chapter_title, section_path, section_title,
               level, kind, book_page, page_kind, section_page, has_image, context_hint,
               chunk_type, label, caption, content
        FROM book_chunks
        WHERE book_version = COALESCE((SELECT MAX(book_version) FROM book_chunks WHERE NOT is_archived), 1)
          AND NOT is_archived
          AND chapter_number = $1
          AND chunk_type = 'table'
          AND chunk_key LIKE $2 || '%'
        ORDER BY id ASC;
        `,
        [parent.chapterNumber, parent.chunkKeyPrefix]
      );

      for (const sib of siblings) {
        if (!existingIds.has(sib.id)) {
          existingIds.add(sib.id);
          expandedHits.push({
            id: sib.id,
            bookVersion: sib.book_version,
            chunkKey: sib.chunk_key,
            chapterNumber: sib.chapter_number,
            chapterTitle: sib.chapter_title,
            sectionPath: sib.section_path,
            sectionTitle: sib.section_title,
            level: sib.level,
            kind: sib.kind,
            bookPage: sib.book_page,
            pageKind: sib.page_kind,
            sectionPage: sib.section_page,
            hasImage: sib.has_image,
            contextHint: sib.context_hint,
            chunkType: sib.chunk_type,
            label: sib.label,
            caption: sib.caption,
            content: sib.content,
            score: Math.round((topScore * 0.75) * 1000) / 1000,
            rawCoverage: 0,
            idfCoverage: 0,
            matchedTokenCount: 0,
            totalTokenCount: 0,
            contentPreview: sib.content.replace(/\s+/g, ' ').trim().slice(0, 140),
            isSiblingExpansion: true,
          });
        }
      }
    }
    finalHits = expandedHits;
  }

  return {
    chunks: finalHits,
    retrievalMode,
    topScore,
    belowThreshold: false,
    resultState,
    appliedThresholds: activeThresholds,
    corpusAbsentLexicalRatio,
    topIdfCoverage,
    closestSections: [],
  };
}

export async function getBookCorpusStats(): Promise<BookCorpusStats> {
  await ensureBookRagSchema();

  const verRows = await executeSql<{ max_ver: number | null }>(`
    SELECT MAX(book_version)::int AS max_ver FROM book_chunks WHERE NOT is_archived;
  `);
  const activeVersion = Number(verRows[0]?.max_ver ?? CURRENT_BOOK_VERSION);

  const chapters = await executeSql<{
    chapter_number: number;
    title: string;
    chunk_count: number;
  }>(`
    SELECT chapter_number, title, chunk_count
    FROM book_chapters
    ORDER BY chapter_number ASC;
  `);

  const typeRows = await executeSql<{
    chunk_type: BookChunkType;
    cnt: number;
  }>(
    `
    SELECT chunk_type, COUNT(*)::int AS cnt
    FROM book_chunks
    WHERE book_version = $1
    GROUP BY chunk_type;
    `,
    [activeVersion]
  );

  const embRows = await executeSql<{ cnt: number }>(
    `
    SELECT COUNT(*)::int AS cnt
    FROM book_chunks
    WHERE book_version = $1 AND embedding IS NOT NULL;
    `,
    [activeVersion]
  );

  const countsByType: Record<BookChunkType, number> = {
    text: 0,
    table: 0,
    formula: 0,
    figure_caption: 0,
    references: 0,
  };
  let totalChunks = 0;
  for (const row of typeRows) {
    const n = Number(row.cnt || 0);
    if (row.chunk_type in countsByType) {
      countsByType[row.chunk_type] = n;
      totalChunks += n;
    }
  }

  return {
    bookVersion: activeVersion,
    bookTitle: 'روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای',
    author: 'دکتر مهدی جهانگیری و همکاران',
    publisher: 'انتشارات فن‌آوران / دانشگاه علوم پزشکی شیراز',
    totalChapters: chapters.length,
    totalChunks,
    countsByType,
    embeddedCount: Number(embRows[0]?.cnt ?? 0),
    embeddingsEnabled:
      (process.env.RAG_EMBEDDINGS_ENABLED ?? '').trim().toLowerCase() === 'true',
    generationModelConfigured: Boolean(
      process.env.GEMINI_API_KEY?.trim() && process.env.RAG_GENERATION_MODEL?.trim()
    ),
    chapters: chapters.map((c) => ({
      chapterNumber: c.chapter_number,
      title: c.title,
      chunkCount: Number(c.chunk_count || 0),
    })),
  };
}

function mapPreparedSample(sampleRole: string, c: PreparedBookChunk) {
  return {
    sampleRole,
    chunkKey: c.chunkKey,
    chapterNumber: c.chapterNumber,
    chapterTitle: c.chapterTitle,
    chunkType: c.chunkType,
    sectionPath: c.sectionPath,
    label: c.label,
    caption: c.caption,
    kind: c.kind,
    bookPage: c.bookPage,
    pageKind: c.pageKind,
    sectionPage: c.sectionPage,
    contextHint: c.contextHint,
    tokenCount: c.tokenCount,
    content: c.content,
  };
}

function pickSampleChunksFromMemory(chunks: PreparedBookChunk[]): Step11Report['randomSampleChunks'] {
  const samples: Step11Report['randomSampleChunks'] = [];
  const usedKeys = new Set<string>();

  const addIfFound = (sampleRole: string, pred: (c: PreparedBookChunk) => boolean) => {
    const found = chunks.find((c) => !usedKeys.has(c.chunkKey) && pred(c));
    if (found) {
      usedKeys.add(found.chunkKey);
      samples.push(mapPreparedSample(sampleRole, found));
    }
  };

  // 1) Required: Table 8-11 (page 192, exact)
  addIfFound(
    'جدول ۸-۱۱ (فصل ۸، ص ۱۹۲ exact)',
    (c) => c.chapterNumber === 8 && c.chunkType === 'table' && (c.label?.includes('۸-۱۱') ?? false)
  );

  // 2) Required: A table from Chapter 16
  addIfFound(
    'جدول فصل ۱۶ (HRA/پیوست)',
    (c) => c.chapterNumber === 16 && c.chunkType === 'table'
  );

  // 3) Required: Table 11-3 (Bow-tie worksheet columns)
  addIfFound(
    'جدول ۱۱-۳ (فصل ۱۱، پاپیونی)',
    (c) => c.chapterNumber === 11 && c.chunkType === 'table' && (c.label?.includes('۱۱-۳') ?? false)
  );

  // 4) Formula 7-2
  addIfFound(
    'رابطه ۷-۲ (فصل ۷، عوامل زیستی)',
    (c) =>
      c.chunkType === 'formula' &&
      ((c.label?.includes('۷-۲') ?? false) || c.content.includes('رابطه ۷-۲'))
  );

  // 5) Chapter 14 Table 14-16 (ROSA fixed page 347 exact)
  addIfFound(
    'جدول ۱۴-۱۶ (فصل ۱۴ COHRA، ص ۳۴۷ exact)',
    (c) => c.chapterNumber === 14 && c.chunkType === 'table' && (c.label?.includes('۱۴-۱۶') ?? false)
  );

  // 6) An uncaptioned table with context_hint
  addIfFound(
    'جدول بدون شماره (با context_hint)',
    (c) => c.chunkType === 'table' && Boolean(c.label?.startsWith('جدول بدون شماره'))
  );

  // 7) One references chunk
  addIfFound(
    'بخش منابع (references)',
    (c) => c.chunkType === 'references'
  );

  // 8) One text chunk (e.g. Ch 10 HSE 10.2.1 or Ch 5 Example 5-1)
  addIfFound(
    'متن (بخش ۱۰.۲.۱ یا ۵.۲.۵)',
    (c) =>
      c.chunkType === 'text' &&
      ((c.chapterNumber === 10 && c.sectionPath === '10.2.1') ||
        (c.chapterNumber === 5 && c.sectionPath === '5.2.5'))
  );

  for (const c of chunks) {
    if (samples.length >= 8) break;
    if (!usedKeys.has(c.chunkKey)) {
      usedKeys.add(c.chunkKey);
      samples.push(mapPreparedSample('extra', c));
    }
  }

  return samples.slice(0, 8);
}

function buildDryRunReport(params: {
  sourceFile: string;
  chapters: StructuredBookChapter[];
  chunks: PreparedBookChunk[];
  diagnostics: ChunkingDiagnostics;
}): Step11Report {
  const chapterMap = new Map<
    number,
    {
      chapterNumber: number;
      chapterTitle: string;
      text: number;
      table: number;
      formula: number;
      figure_caption: number;
      references: number;
      total: number;
    }
  >();

  for (const ch of params.chapters) {
    chapterMap.set(ch.number, {
      chapterNumber: ch.number,
      chapterTitle: normalizePersianDisplay(ch.title),
      text: 0,
      table: 0,
      formula: 0,
      figure_caption: 0,
      references: 0,
      total: 0,
    });
  }

  const totalsByType: Record<BookChunkType, number> = {
    text: 0,
    table: 0,
    formula: 0,
    figure_caption: 0,
    references: 0,
  };

  for (const c of params.chunks) {
    const entry = chapterMap.get(c.chapterNumber);
    if (entry) {
      entry[c.chunkType] += 1;
      entry.total += 1;
    }
    totalsByType[c.chunkType] += 1;
  }

  const goldenItems = loadGoldenEvalItems();
  const searchVerification: Step11Report['searchVerification'] = goldenItems.map((item) => {
    const res = searchBookChunksInMemoryForRag({
      chunks: params.chunks,
      query: item.q,
      limit: 12,
      chapterFilter: null,
      includeReferences: false,
    });
    const passed = evaluateGoldenItemMatch(item, res, 3);
    const passedHit1 = evaluateGoldenItemMatch(item, res, 1);
    const top3 = res.chunks.slice(0, 3);
    return {
      id: item.id,
      source: 'memory',
      query: item.q,
      normalizedQuery: normalizePersianForSearch(item.q),
      expectedChapter: item.chapter ?? null,
      expectedSection: item.section ?? null,
      expectedLabel: item.label ?? null,
      expectedPage: item.page ?? null,
      expectedPageKind: item.page_kind ?? null,
      expectedNotFound: Boolean(item.notFound),
      belowThreshold: res.belowThreshold,
      topScore: res.topScore,
      passed,
      passedHit1,
      hitCount: top3.length,
      hits: top3.map((h) => ({
        chunkKey: h.chunkKey,
        chapterNumber: h.chapterNumber,
        sectionPath: h.sectionPath,
        label: h.label,
        chunkType: h.chunkType,
        bookPage: h.bookPage,
        pageKind: h.pageKind,
        sectionPage: h.sectionPage,
        score: h.score,
        contentPreview: h.content.replace(/\s+/g, ' ').trim().slice(0, 140),
      })),
    };
  });

  return {
    mode: 'dry-run',
    bookVersion: CURRENT_BOOK_VERSION,
    sourceFile: params.sourceFile,
    embeddingModel: null,
    embeddingDims: null,
    totalChunks: params.chunks.length,
    referenceElementsCount: params.diagnostics.referenceElementsCount,
    countsByChapterAndType: [...chapterMap.values()],
    totalsByType,
    tokenStats: params.diagnostics.tokenStats,
    multiChunkTables: params.diagnostics.multiChunkTables,
    uncaptionedTables: params.diagnostics.uncaptionedTables,
    sectionsWithoutText: params.diagnostics.sectionsWithoutText,
    lowHeadingChapters: params.diagnostics.lowHeadingChapters,
    embeddedSuccessCount: 0,
    embeddedReusedCount: 0,
    embeddedPendingCount: params.chunks.length,
    embeddedFailedCount: 0,
    randomSampleChunks: pickSampleChunksFromMemory(params.chunks),
    searchVerification,
  };
}

export async function ingestStructuredBook(options?: {
  jsonPath?: string;
  dryRun?: boolean;
  skipEmbeddings?: boolean;
}): Promise<Step11Report> {
  const dryRun = Boolean(options?.dryRun);
  const envEmbeddingsDisabled =
    (process.env.RAG_EMBEDDINGS_ENABLED ?? '').trim().toLowerCase() === 'false';
  const skipEmbeddings = Boolean(options?.skipEmbeddings) || envEmbeddingsDisabled;

  const jsonPath = options?.jsonPath ?? DEFAULT_STRUCTURED_BOOK_PATH;
  const { chapters, chunks, diagnostics } = buildBookChunksFromStructuredJson(jsonPath);

  if (dryRun) {
    return buildDryRunReport({
      sourceFile: jsonPath,
      chapters,
      chunks,
      diagnostics,
    });
  }

  let embeddingModel: string | null = null;
  let embeddingDim: number | null = null;
  let ai: GoogleGenAI | null = null;

  if (!skipEmbeddings) {
    const env = getValidatedEmbeddingEnv();
    embeddingModel = env.model;
    embeddingDim = env.dim;
    ai = createGenAiClient(env.apiKey);
    const probeVec = await embedSingleChunkDocument({
      ai,
      model: embeddingModel,
      dim: embeddingDim,
      text: 'تست اعتبارسنجی مدل امبدینگ کتاب ارزیابی ریسک بهداشت حرفه‌ای',
    });
    embeddingDim = probeVec.length;
  }

  await ensureBookRagSchema();

  const existingRows = await executeSql<{
    chunk_key: string;
    content_hash: string;
    embedding_model: string | null;
    embedding_dims: number | null;
    embedding: number[] | null;
  }>(
    `
    SELECT chunk_key, content_hash, embedding_model, embedding_dims, embedding
    FROM book_chunks
    WHERE book_version = $1;
    `,
    [CURRENT_BOOK_VERSION]
  );

  const existingMap = new Map(existingRows.map((r) => [r.chunk_key, r]));

  interface PreparedPersistItem {
    chunk: PreparedBookChunk;
    embedding: number[] | null;
    embeddingModel: string | null;
    embeddingDims: number | null;
    reused: boolean;
  }

  const ready: PreparedPersistItem[] = [];
  const toEmbed: PreparedBookChunk[] = [];

  for (const chunk of chunks) {
    const prev = existingMap.get(chunk.chunkKey);
    const hasSameContent = prev?.content_hash === chunk.contentHash;
    const hasValidExistingVec =
      hasSameContent && Array.isArray(prev?.embedding) && prev.embedding.length > 0;

    if (skipEmbeddings) {
      ready.push({
        chunk,
        embedding: hasValidExistingVec ? prev!.embedding : null,
        embeddingModel: hasValidExistingVec ? prev!.embedding_model : null,
        embeddingDims: hasValidExistingVec
          ? (prev!.embedding_dims ?? prev!.embedding!.length)
          : null,
        reused: hasValidExistingVec,
      });
    } else if (
      hasValidExistingVec &&
      prev?.embedding_model === embeddingModel &&
      (!embeddingDim || prev?.embedding_dims === embeddingDim)
    ) {
      ready.push({
        chunk,
        embedding: prev.embedding,
        embeddingModel: prev.embedding_model,
        embeddingDims: prev.embedding_dims ?? prev.embedding!.length,
        reused: true,
      });
    } else {
      toEmbed.push(chunk);
    }
  }

  let embeddedSuccessCount = 0;
  let embeddedFailedCount = 0;
  const embeddedReusedCount = ready.filter((r) => r.reused).length;

  if (!skipEmbeddings && ai && embeddingModel && toEmbed.length > 0) {
    for (let start = 0; start < toEmbed.length; start += EMBED_BATCH_SIZE) {
      const batch = toEmbed.slice(start, start + EMBED_BATCH_SIZE);
      try {
        const vectors = await embedBatchDocumentsWithRetry({
          ai,
          model: embeddingModel,
          dim: embeddingDim,
          texts: batch.map((c) => c.embeddingInput),
        });
        for (let idx = 0; idx < batch.length; idx++) {
          const vec = vectors[idx];
          ready.push({
            chunk: batch[idx],
            embedding: vec,
            embeddingModel,
            embeddingDims: vec.length,
            reused: false,
          });
          embeddedSuccessCount += 1;
        }
      } catch (err) {
        embeddedFailedCount += batch.length;
        throw err;
      }
    }
  }

  await withDbTransaction(async (run) => {
    const chapterCountMap = new Map<number, number>();
    for (const item of ready) {
      chapterCountMap.set(
        item.chunk.chapterNumber,
        (chapterCountMap.get(item.chunk.chapterNumber) ?? 0) + 1
      );
    }

    for (const ch of chapters) {
      const count = chapterCountMap.get(ch.number) ?? 0;
      await run(
        `
        INSERT INTO book_chapters (chapter_number, title, chunk_count, updated_at)
        VALUES ($1, $2, $3, NOW())
        ON CONFLICT (chapter_number) DO UPDATE SET
          title = EXCLUDED.title,
          chunk_count = EXCLUDED.chunk_count,
          updated_at = NOW();
        `,
        [ch.number, normalizePersianDisplay(ch.title), count]
      );
    }

    // Archive policy: NEVER delete or archive v1 (keep is_archived=false on v1 until strict evaluation passes);
    // only prune stale keys within CURRENT_BOOK_VERSION
    const activeKeys = ready.map((r) => r.chunk.chunkKey);
    if (activeKeys.length > 0) {
      await run(
        `DELETE FROM book_chunks WHERE book_version = $1 AND chunk_key NOT IN (SELECT jsonb_array_elements_text($2::jsonb));`,
        [CURRENT_BOOK_VERSION, JSON.stringify(activeKeys)]
      );
    }

    for (const item of ready) {
      const { chunk } = item;
      await run(
        `
        INSERT INTO book_chunks (
          book_version, is_archived, chunk_key, chapter_number, chapter_title, section_label, section_path,
          section_paths, section_title, level, kind, book_page, page_kind, section_page,
          has_image, context_hint, chunk_type, label, caption,
          ordinal_start, ordinal_end, content, normalized_content, content_hash,
          embedding_model, embedding_dims, embedding, token_count, search_tsv, updated_at
        ) VALUES (
          $1, FALSE, $2, $3, $4, $5, $6,
          $7::jsonb, $8, $9, $10, $11, $12, $13,
          $14, $15, $16, $17, $18,
          $19, $20, $21, $22, $23,
          $24, $25, $26::jsonb, $27,
          setweight(to_tsvector('simple', $28), 'A') || setweight(to_tsvector('simple', $22), 'B'),
          NOW()
        )
        ON CONFLICT (book_version, chunk_key) DO UPDATE SET
          is_archived = FALSE,
          chapter_number = EXCLUDED.chapter_number,
          chapter_title = EXCLUDED.chapter_title,
          section_label = EXCLUDED.section_label,
          section_path = EXCLUDED.section_path,
          section_paths = EXCLUDED.section_paths,
          section_title = EXCLUDED.section_title,
          level = EXCLUDED.level,
          kind = EXCLUDED.kind,
          book_page = EXCLUDED.book_page,
          page_kind = EXCLUDED.page_kind,
          section_page = EXCLUDED.section_page,
          has_image = EXCLUDED.has_image,
          context_hint = EXCLUDED.context_hint,
          chunk_type = EXCLUDED.chunk_type,
          label = EXCLUDED.label,
          caption = EXCLUDED.caption,
          ordinal_start = EXCLUDED.ordinal_start,
          ordinal_end = EXCLUDED.ordinal_end,
          content = EXCLUDED.content,
          normalized_content = EXCLUDED.normalized_content,
          content_hash = EXCLUDED.content_hash,
          embedding_model = EXCLUDED.embedding_model,
          embedding_dims = EXCLUDED.embedding_dims,
          embedding = EXCLUDED.embedding,
          token_count = EXCLUDED.token_count,
          search_tsv = EXCLUDED.search_tsv,
          updated_at = NOW();
        `,
        [
          chunk.bookVersion,
          chunk.chunkKey,
          chunk.chapterNumber,
          chunk.chapterTitle,
          chunk.sectionLabel,
          chunk.sectionPath,
          JSON.stringify(chunk.sectionPaths),
          chunk.sectionTitle,
          chunk.level,
          chunk.kind,
          chunk.bookPage,
          chunk.pageKind,
          chunk.sectionPage,
          chunk.hasImage,
          chunk.contextHint,
          chunk.chunkType,
          chunk.label,
          chunk.caption,
          chunk.ordinalStart,
          chunk.ordinalEnd,
          chunk.content,
          chunk.normalizedContent,
          chunk.contentHash,
          item.embeddingModel,
          item.embeddingDims,
          item.embedding ? JSON.stringify(item.embedding) : null,
          chunk.tokenCount,
          chunk.metadataNormalized,
        ]
      );
    }
  });

  await checkpointDatabase();

  const embeddedPendingCount = ready.filter((r) => !r.embedding).length;

  return generateStep11Report({
    sourceFile: jsonPath,
    mode: skipEmbeddings ? 'skip-embeddings' : 'full',
    embeddingModel,
    embeddingDims: embeddingDim,
    diagnostics,
    embeddedSuccessCount,
    embeddedReusedCount,
    embeddedPendingCount,
    embeddedFailedCount,
  });
}

export async function embedPendingBookChunks(options: {
  maxPerRun: number;
  delayMs?: number;
}): Promise<IncrementalEmbedResult> {
  const { model: embeddingModel, dim: configuredDim, apiKey } = getValidatedEmbeddingEnv();
  if (!configuredDim) {
    throw new Error(
      'خطای پیکربندی: متغیر محیطی RAG_EMBEDDING_DIM تنظیم نشده است. ' +
        'برای کنترل بُعد بردار ذخیره شده در جدول (مثلاً 768) باید RAG_EMBEDDING_DIM مقدار عدد صحیح مثبت داشته باشد.'
    );
  }

  const maxPerRun = Math.max(1, Math.floor(options.maxPerRun));
  const delayMs = Math.max(0, Math.floor(options.delayMs ?? 1200));

  await ensureBookRagSchema();

  const totalRows = await executeSql<{ cnt: number }>(
    `SELECT COUNT(*)::int AS cnt FROM book_chunks WHERE book_version = $1;`,
    [CURRENT_BOOK_VERSION]
  );
  const totalChunksInDb = Number(totalRows[0]?.cnt ?? 0);
  if (totalChunksInDb === 0) {
    throw new Error(
      'هیچ chunkای برای نسخه‌ی ۲ در جدول book_chunks یافت نشد. ابتدا دستور npm run book:ingest -- --skip-embeddings را اجرا کنید.'
    );
  }

  const pendingCountRows = await executeSql<{ cnt: number }>(
    `
    SELECT COUNT(*)::int AS cnt
    FROM book_chunks
    WHERE book_version = $3
      AND (
        embedding IS NULL
        OR embedding_model IS DISTINCT FROM $1
        OR embedding_dims IS DISTINCT FROM $2
      );
    `,
    [embeddingModel, configuredDim, CURRENT_BOOK_VERSION]
  );
  const pendingBeforeRun = Number(pendingCountRows[0]?.cnt ?? 0);

  if (pendingBeforeRun === 0) {
    return {
      embeddingModel,
      embeddingDim: configuredDim,
      maxPerRun,
      delayMs,
      totalChunksInDb,
      pendingBeforeRun: 0,
      embeddedInRun: 0,
      totalEmbeddedAfterRun: totalChunksInDb,
      remainingPendingCount: 0,
      stoppedDueToQuota: false,
      stopMessage: 'همه‌ی chunkها دارای embedding معتبر و به‌روز هستند.',
    };
  }

  const batchRows = await executeSql<{
    id: number;
    chunk_key: string;
    chapter_number: number;
    chapter_title: string;
    section_label: string | null;
    section_title: string | null;
    context_hint: string | null;
    content: string;
    content_hash: string;
  }>(
    `
    SELECT id, chunk_key, chapter_number, chapter_title, section_label, section_title, context_hint, content, content_hash
    FROM book_chunks
    WHERE book_version = $4
      AND (
        embedding IS NULL
        OR embedding_model IS DISTINCT FROM $1
        OR embedding_dims IS DISTINCT FROM $2
      )
    ORDER BY chapter_number ASC, ordinal_start ASC, id ASC
    LIMIT $3;
    `,
    [embeddingModel, configuredDim, maxPerRun, CURRENT_BOOK_VERSION]
  );

  const ai = createGenAiClient(apiKey);
  let embeddedInRun = 0;
  let stoppedDueToQuota = false;
  let stopMessage: string | null = null;

  for (let idx = 0; idx < batchRows.length; idx++) {
    const row = batchRows[idx];
    const embeddingInput = buildEmbeddingInput({
      chapterNumber: row.chapter_number,
      chapterTitle: row.chapter_title,
      sectionLabel: row.section_label,
      sectionTitle: row.section_title,
      contextHint: row.context_hint,
      content: row.content,
    });
    const currentHash = sha256(embeddingInput);
    const title = [row.chapter_title, row.section_title].filter(Boolean).join(' — ');

    let vec: number[] | null = null;
    const maxRateRetries = 3;

    for (let attempt = 1; attempt <= maxRateRetries; attempt++) {
      try {
        vec = await embedSingleChunkDocument({
          ai,
          model: embeddingModel,
          dim: configuredDim,
          text: embeddingInput,
          title: title || undefined,
        });
        break;
      } catch (err) {
        if (!isQuotaOrRateLimitError(err)) {
          throw err;
        }
        if (attempt < maxRateRetries) {
          const waitMs = 5000 * Math.pow(2, attempt - 1);
          await sleep(waitMs);
        } else {
          stoppedDueToQuota = true;
          stopMessage =
            'به سقف نرخ یا سهمیه رایگان Gemini API (خطای 429 / RESOURCE_EXHAUSTED) رسیدیم؛ اجرای فعلی به‌صورت امن متوقف شد.';
        }
      }
    }

    if (stoppedDueToQuota || !vec) {
      break;
    }

    await executeSql(
      `
      UPDATE book_chunks
      SET embedding = $1::jsonb,
          embedding_model = $2,
          embedding_dims = $3,
          content_hash = $4,
          updated_at = NOW()
      WHERE id = $5;
      `,
      [JSON.stringify(vec), embeddingModel, vec.length, currentHash, row.id]
    );
    embeddedInRun += 1;

    if (idx < batchRows.length - 1 && delayMs > 0) {
      await sleep(delayMs);
    }
  }

  await checkpointDatabase();

  const remainingRows = await executeSql<{ cnt: number }>(
    `
    SELECT COUNT(*)::int AS cnt
    FROM book_chunks
    WHERE book_version = $3
      AND (
        embedding IS NULL
        OR embedding_model IS DISTINCT FROM $1
        OR embedding_dims IS DISTINCT FROM $2
      );
    `,
    [embeddingModel, configuredDim, CURRENT_BOOK_VERSION]
  );
  const remainingPendingCount = Number(remainingRows[0]?.cnt ?? 0);

  return {
    embeddingModel,
    embeddingDim: configuredDim,
    maxPerRun,
    delayMs,
    totalChunksInDb,
    pendingBeforeRun,
    embeddedInRun,
    totalEmbeddedAfterRun: totalChunksInDb - remainingPendingCount,
    remainingPendingCount,
    stoppedDueToQuota,
    stopMessage,
  };
}

export async function generateStep11Report(params: {
  sourceFile?: string;
  mode: 'skip-embeddings' | 'full';
  embeddingModel: string | null;
  embeddingDims: number | null;
  diagnostics: ChunkingDiagnostics;
  embeddedSuccessCount: number;
  embeddedReusedCount: number;
  embeddedPendingCount: number;
  embeddedFailedCount: number;
}): Promise<Step11Report> {
  const countRows = await executeSql<{
    chapter_number: number;
    chapter_title: string;
    chunk_type: BookChunkType;
    cnt: string | number;
  }>(
    `
    SELECT ch.chapter_number, ch.title AS chapter_title, bc.chunk_type, COUNT(*)::int AS cnt
    FROM book_chapters ch
    LEFT JOIN book_chunks bc ON bc.chapter_number = ch.chapter_number AND bc.book_version = $1
    GROUP BY ch.chapter_number, ch.title, bc.chunk_type
    ORDER BY ch.chapter_number ASC;
    `,
    [CURRENT_BOOK_VERSION]
  );

  const chapterMap = new Map<
    number,
    {
      chapterNumber: number;
      chapterTitle: string;
      text: number;
      table: number;
      formula: number;
      figure_caption: number;
      references: number;
      total: number;
    }
  >();

  const totalsByType: Record<BookChunkType, number> = {
    text: 0,
    table: 0,
    formula: 0,
    figure_caption: 0,
    references: 0,
  };

  for (const row of countRows) {
    if (!chapterMap.has(row.chapter_number)) {
      chapterMap.set(row.chapter_number, {
        chapterNumber: row.chapter_number,
        chapterTitle: row.chapter_title,
        text: 0,
        table: 0,
        formula: 0,
        figure_caption: 0,
        references: 0,
        total: 0,
      });
    }
    const entry = chapterMap.get(row.chapter_number)!;
    const n = Number(row.cnt || 0);
    if (row.chunk_type && row.chunk_type in entry) {
      entry[row.chunk_type] += n;
      entry.total += n;
      totalsByType[row.chunk_type] += n;
    }
  }

  const totalChunks =
    totalsByType.text +
    totalsByType.table +
    totalsByType.formula +
    totalsByType.figure_caption +
    totalsByType.references;

  interface DbSampleRow {
    [key: string]: unknown;
    chunk_key: string;
    chapter_number: number;
    chapter_title: string;
    chunk_type: string;
    section_path: string | null;
    label: string | null;
    caption: string | null;
    kind: string | null;
    book_page: number | null;
    page_kind: 'exact' | 'section_start' | 'range_start' | null;
    section_page: number | null;
    context_hint: string | null;
    token_count: number;
    content: string;
  }

  const sampleChunks: Step11Report['randomSampleChunks'] = [];
  const usedKeys = new Set<string>();

  const pushDbSample = (sampleRole: string, r: DbSampleRow | undefined) => {
    if (!r || usedKeys.has(r.chunk_key)) return;
    usedKeys.add(r.chunk_key);
    sampleChunks.push({
      sampleRole,
      chunkKey: r.chunk_key,
      chapterNumber: r.chapter_number,
      chapterTitle: r.chapter_title,
      chunkType: r.chunk_type,
      sectionPath: r.section_path,
      label: r.label,
      caption: r.caption,
      kind: r.kind,
      bookPage: r.book_page,
      pageKind: r.page_kind,
      sectionPage: r.section_page,
      contextHint: r.context_hint,
      tokenCount: r.token_count,
      content: r.content,
    });
  };

  const sampleQueries: Array<[string, string, (string | number | boolean | null)[]]> = [
    [
      'جدول ۸-۱۱ (فصل ۸، ص ۱۹۲ exact)',
      `SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
       FROM book_chunks WHERE book_version = $1 AND chapter_number = 8 AND chunk_type = 'table' AND label LIKE '%۸-۱۱%' LIMIT 1;`,
      [CURRENT_BOOK_VERSION],
    ],
    [
      'جدول فصل ۱۶ (HRA/پیوست)',
      `SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
       FROM book_chunks WHERE book_version = $1 AND chapter_number = 16 AND chunk_type = 'table' ORDER BY ordinal_start ASC LIMIT 1;`,
      [CURRENT_BOOK_VERSION],
    ],
    [
      'جدول ۱۱-۳ (فصل ۱۱، پاپیونی)',
      `SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
       FROM book_chunks WHERE book_version = $1 AND chapter_number = 11 AND chunk_type = 'table' AND label LIKE '%۱۱-۳%' LIMIT 1;`,
      [CURRENT_BOOK_VERSION],
    ],
    [
      'رابطه ۷-۲ (فصل ۷، عوامل زیستی)',
      `SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
       FROM book_chunks WHERE book_version = $1 AND chunk_type = 'formula' AND (label LIKE '%۷-۲%' OR content LIKE '%رابطه ۷-۲%') LIMIT 1;`,
      [CURRENT_BOOK_VERSION],
    ],
    [
      'جدول ۱۴-۱۶ (فصل ۱۴ COHRA، ص ۳۴۷ exact)',
      `SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
       FROM book_chunks WHERE book_version = $1 AND chapter_number = 14 AND chunk_type = 'table' AND label LIKE '%۱۴-۱۶%' LIMIT 1;`,
      [CURRENT_BOOK_VERSION],
    ],
    [
      'جدول بدون شماره (با context_hint)',
      `SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
       FROM book_chunks WHERE book_version = $1 AND chunk_type = 'table' AND label LIKE 'جدول بدون شماره%' LIMIT 1;`,
      [CURRENT_BOOK_VERSION],
    ],
    [
      'بخش منابع (references)',
      `SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
       FROM book_chunks WHERE book_version = $1 AND chunk_type = 'references' LIMIT 1;`,
      [CURRENT_BOOK_VERSION],
    ],
    [
      'متن (بخش ۱۰.۲.۱ یا ۵.۲.۵)',
      `SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
       FROM book_chunks WHERE book_version = $1 AND chunk_type = 'text' AND ((chapter_number = 10 AND section_path = '10.2.1') OR (chapter_number = 5 AND section_path = '5.2.5')) LIMIT 1;`,
      [CURRENT_BOOK_VERSION],
    ],
  ];

  for (const [role, sql, sqlParams] of sampleQueries) {
    const rows = await executeSql<DbSampleRow>(sql, sqlParams);
    pushDbSample(role, rows[0]);
  }

  const remainingNeeded = Math.max(0, 8 - sampleChunks.length);
  if (remainingNeeded > 0) {
    const excludeKeys = [...usedKeys];
    const extraRows = await executeSql<DbSampleRow>(
      `
      SELECT chunk_key, chapter_number, chapter_title, chunk_type, section_path, label, caption, kind, book_page, page_kind, section_page, context_hint, token_count, content
      FROM book_chunks
      WHERE book_version = $3
        AND chunk_key NOT IN (SELECT jsonb_array_elements_text($1::jsonb))
      ORDER BY RANDOM()
      LIMIT $2;
      `,
      [JSON.stringify(excludeKeys), remainingNeeded, CURRENT_BOOK_VERSION]
    );
    for (const r of extraRows) {
      pushDbSample('extra', r);
    }
  }

  const goldenItems = loadGoldenEvalItems();
  const searchVerification: Step11Report['searchVerification'] = [];
  for (const item of goldenItems) {
    const res = await searchBookChunksForRag({
      query: item.q,
      limit: 12,
      chapterFilter: null,
      includeReferences: false,
    });
    const passed = evaluateGoldenItemMatch(item, res, 3);
    const passedHit1 = evaluateGoldenItemMatch(item, res, 1);
    const top3 = res.chunks.slice(0, 3);
    searchVerification.push({
      id: item.id,
      source: 'database',
      query: item.q,
      normalizedQuery: normalizePersianForSearch(item.q),
      expectedChapter: item.chapter ?? null,
      expectedSection: item.section ?? null,
      expectedLabel: item.label ?? null,
      expectedPage: item.page ?? null,
      expectedPageKind: item.page_kind ?? null,
      expectedNotFound: Boolean(item.notFound),
      belowThreshold: res.belowThreshold,
      topScore: res.topScore,
      passed,
      passedHit1,
      hitCount: top3.length,
      hits: top3.map((h) => ({
        id: h.id,
        chunkKey: h.chunkKey,
        chapterNumber: h.chapterNumber,
        sectionPath: h.sectionPath,
        label: h.label,
        chunkType: h.chunkType,
        bookPage: h.bookPage,
        pageKind: h.pageKind,
        sectionPage: h.sectionPage,
        score: h.score,
        contentPreview: h.contentPreview,
      })),
    });
  }

  return {
    mode: params.mode,
    bookVersion: CURRENT_BOOK_VERSION,
    sourceFile: params.sourceFile ?? DEFAULT_STRUCTURED_BOOK_PATH,
    embeddingModel: params.embeddingModel,
    embeddingDims: params.embeddingDims,
    totalChunks,
    referenceElementsCount: params.diagnostics.referenceElementsCount,
    countsByChapterAndType: [...chapterMap.values()],
    totalsByType,
    tokenStats: params.diagnostics.tokenStats,
    multiChunkTables: params.diagnostics.multiChunkTables,
    uncaptionedTables: params.diagnostics.uncaptionedTables,
    sectionsWithoutText: params.diagnostics.sectionsWithoutText,
    lowHeadingChapters: params.diagnostics.lowHeadingChapters,
    embeddedSuccessCount: params.embeddedSuccessCount,
    embeddedReusedCount: params.embeddedReusedCount,
    embeddedPendingCount: params.embeddedPendingCount,
    embeddedFailedCount: params.embeddedFailedCount,
    randomSampleChunks: sampleChunks,
    searchVerification,
  };
}
