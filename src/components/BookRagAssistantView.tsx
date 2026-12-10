import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  ThumbsUp,
  ThumbsDown,
  WifiOff,
  X,
  BookOpen,
  SlidersHorizontal,
} from 'lucide-react';
import { apiFetch } from '../services/authService';
import type { AuthUser } from '../types';

interface BookRagAssistantViewProps {
  currentUser?: AuthUser | null;
  onBack?: () => void;
  onNavigateToWorkflow?: (caseId?: string) => void;
  onNavigateToEncyclopedia?: (chapterNumber?: number) => void;
}

interface BookRagCitation {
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

interface BookRagRetrievedSource {
  id: number;
  chunkKey: string;
  chapterNumber: number;
  chapterTitle: string;
  sectionPath: string | null;
  sectionTitle: string | null;
  chunkType: string;
  label: string | null;
  caption: string | null;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage?: number | null;
  content: string;
  score: number;
  isSiblingExpansion?: boolean;
}

interface ClosestSectionSuggestion {
  chapterNumber: number;
  chapterTitle: string;
  sectionPath: string | null;
  sectionTitle: string | null;
  label: string | null;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage?: number | null;
  score: number;
}

interface BookRagQueryResponse {
  query: string;
  answer: string;
  isGeneratedAnswer: boolean;
  generationStatusLabel: string | null;
  notFound: boolean;
  resultState?: 'found' | 'uncertain' | 'notFound';
  topScore?: number;
  uncertainWarning?: string | null;
  queryLogId?: number | null;
  confidence: 'high' | 'medium' | 'low';
  citations: BookRagCitation[];
  retrievedChunks: BookRagRetrievedSource[];
  suggestedSections: ClosestSectionSuggestion[];
  retrievalMode: 'hybrid-rrf' | 'text-only';
  modelUsed: string | null;
  cached: boolean;
  latencyMs: number;
  timestamp: string;
}

interface RagSettingsData {
  uncertainMinScore: number;
  foundMinScore: number;
  updatedAt: string;
}

interface RagTelemetrySummary {
  total: number;
  found: number;
  uncertain: number;
  notFound: number;
  helpful: number;
  notHelpful: number;
}

interface CorpusStatsResponse {
  bookTitle: string;
  author: string;
  publisher: string;
  totalChapters: number;
  totalChunks: number;
  countsByType: {
    text: number;
    table: number;
    formula: number;
    figure_caption: number;
    references: number;
  };
  embeddedCount: number;
  embeddingsEnabled: boolean;
  generationModelConfigured: boolean;
  chapters: Array<{
    chapterNumber: number;
    title: string;
    chunkCount: number;
  }>;
}

interface ChatTurn {
  id: string;
  query: string;
  status: 'loading' | 'success' | 'network_error' | 'rate_limit';
  errorMessage?: string;
  response?: BookRagQueryResponse;
  feedback?: 'up' | 'down' | null;
}

const SAMPLE_QUERIES = [
  {
    title: 'رتبه ریسک مواجهه با عوامل زیستی (لژیونلا)',
    query: 'رتبه ریسک مواجهه با عوامل زیستی چگونه محاسبه می‌شود؟',
    chapter: 7 as number | null,
  },
  {
    title: 'معادل عبارت ریسک R48/20 در سیستم GHS',
    query: 'عبارت ریسک R48/20 در سیستم GHS معادل کدام عبارت خطر H است؟',
    chapter: null as number | null,
  },
  {
    title: 'گروه خطر E و سمیت حاد خوراکی LD50',
    query: 'گروه خطر E سمیت حاد خوراکی LD50 در جدول طبقه‌بندی خطرات چیست؟',
    chapter: 14 as number | null,
  },
  {
    title: 'مدت مواجهه EDR در ارزیابی ریسک صدا',
    query: 'مدت مواجهه EDR در ارزیابی ریسک صدا چگونه ارزش‌گذاری می‌شود؟',
    chapter: 8 as number | null,
  },
  {
    title: 'شاخص مواجهه مخلوط‌های شیمیایی در فصل ۶',
    query: 'نحوه محاسبه شاخص مواجهه تجمعی مخلوط‌های شیمیایی و حد آستانه آن چیست؟',
    chapter: null as number | null,
  },
  {
    title: 'مفهوم نسبت عدم تناسب ناخالص (GDR) در ALARP',
    query: 'مفهوم نسبت عدم تناسب ناخالص GDR در اثبات اصل ALARP چیست؟',
    chapter: 16 as number | null,
  },
];

function toFaDigits(input: string | number): string {
  const map: Record<string, string> = {
    '0': '۰',
    '1': '۱',
    '2': '۲',
    '3': '۳',
    '4': '۴',
    '5': '۵',
    '6': '۶',
    '7': '۷',
    '8': '۸',
    '9': '۹',
  };
  return String(input).replace(/[0-9]/g, (d) => map[d] ?? d);
}

function normalizeForMatch(input: string): string {
  return input
    .replace(/\u064A|\u0649/g, 'ی')
    .replace(/\u0643/g, 'ک')
    .replace(/[۰-۹]/g, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/[\u200C\u200D\u200E\u200F]/g, ' ')
    .replace(/[|،؛:«»"'\(\)\[\]\{\}\-–—]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function formatPrintedPageLabel(cit: {
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage?: number | null;
}): string | null {
  const effective = cit.bookPage ?? cit.sectionPage ?? null;
  if (effective == null) return null;
  if (cit.pageKind === 'exact' && cit.bookPage != null) {
    return `ص ${toFaDigits(effective)}`;
  }
  if (cit.pageKind === 'range_start') {
    return `ص ${toFaDigits(effective)} یا بعد از آن (شروع گروه جدول‌ها)`;
  }
  return `ص ${toFaDigits(effective)} (شروع بخش)`;
}

function formatCitationDotRef(cit: {
  chapter: number;
  sectionPath: string | null;
  label: string | null;
  bookPage?: number | null;
  pageKind?: 'exact' | 'section_start' | 'range_start' | null;
  sectionPage?: number | null;
}): string {
  const parts = [`فصل ${toFaDigits(cit.chapter)}`];
  if (cit.sectionPath) {
    parts.push(`بخش ${toFaDigits(cit.sectionPath)}`);
  }
  if (cit.label) {
    parts.push(toFaDigits(cit.label));
  }
  const pageText = formatPrintedPageLabel(cit);
  if (pageText) {
    parts.push(pageText);
  }
  return parts.join(' · ');
}

function isLtrFormulaLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed) return false;
  const latinChars = (trimmed.match(/[A-Za-z]/g) ?? []).length;
  const persianChars = (trimmed.match(/[\u0600-\u06FF]/g) ?? []).length;
  const hasEquationChars = /[=^*/]|log10|sqrt|\^/.test(trimmed);
  return (latinChars >= 2 && persianChars <= 4 && hasEquationChars) || (latinChars > persianChars * 2 && latinChars >= 4);
}

/**
 * Splits mixed Persian/English inline text so Latin formulas/terms get dir="ltr" isolation.
 */
function renderMixedInlineText(text: string): React.ReactNode {
  const tokenRegex = /([A-Za-z][A-Za-z0-9_./+\-^×*()³² ]*[A-Za-z0-9)])/g;
  const parts: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let keyIdx = 0;

  while ((match = tokenRegex.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index));
    }
    const rawSegment = match[0];
    // Preserve trailing spaces outside the LTR span
    const trimmed = rawSegment.trim();
    const leadingSpace = rawSegment.startsWith(' ') ? ' ' : '';
    const trailingSpace = rawSegment.endsWith(' ') ? ' ' : '';
    if (leadingSpace) parts.push(leadingSpace);

    const looksLikeFormulaPill = /[=^*/()]/.test(trimmed) && trimmed.length >= 6;
    parts.push(
      <span
        key={`ltr-${keyIdx++}`}
        dir="ltr"
        style={{ unicodeBidi: 'isolate' }}
        className={
          looksLikeFormulaPill
            ? 'inline-block font-mono text-[12px] bg-slate-100 text-slate-800 px-2 py-0.5 rounded-md border border-slate-200 mx-1 align-middle'
            : 'inline-block font-mono text-[0.92em] text-slate-800'
        }
      >
        {trimmed}
      </span>
    );
    if (trailingSpace) parts.push(trailingSpace);
    lastIndex = tokenRegex.lastIndex;
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex));
  }
  return parts.length > 0 ? parts : text;
}

type ContentBlock =
  | { type: 'paragraph'; text: string }
  | { type: 'formula_group'; lines: string[] }
  | { type: 'table'; headers: string[]; rows: string[][] };

function parseMarkdownTableRow(line: string): string[] {
  const clean = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return clean.split('|').map((cell) => cell.trim());
}

function isMarkdownSeparatorLine(line: string): boolean {
  const trimmed = line.trim();
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

function parseSourceBlocks(content: string): ContentBlock[] {
  const lines = content.split('\n');
  const blocks: ContentBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Markdown table block
    if (
      trimmed.startsWith('|') &&
      i + 1 < lines.length &&
      isMarkdownSeparatorLine(lines[i + 1])
    ) {
      const headers = parseMarkdownTableRow(lines[i]);
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith('|')) {
        rows.push(parseMarkdownTableRow(lines[i]));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Formula block (lines like "رابطه ۷-۱:   ER = ..." or pure math/Latin equation lines)
    const formulaPrefixedMatch = trimmed.match(/^(رابطه\s+[۰-۹0-9]+[-–][۰-۹0-9]+\s*:\s*)(.+)$/);
    if (formulaPrefixedMatch || isLtrFormulaLine(trimmed)) {
      const fLines: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (!cur) {
          // Check if next non-empty line is also a formula line
          const next = lines[i + 1]?.trim() ?? '';
          if (
            next &&
            (/^(رابطه\s+[۰-۹0-9]+[-–][۰-۹0-9]+\s*:\s*)/.test(next) || isLtrFormulaLine(next))
          ) {
            i += 1;
            continue;
          }
          break;
        }
        const m = cur.match(/^(رابطه\s+[۰-۹0-9]+[-–][۰-۹0-9]+\s*:\s*)(.+)$/);
        if (m) {
          fLines.push(m[2].trim());
          i += 1;
        } else if (isLtrFormulaLine(cur)) {
          fLines.push(cur);
          i += 1;
        } else {
          break;
        }
      }
      if (fLines.length > 0) {
        blocks.push({ type: 'formula_group', lines: fLines });
        continue;
      }
    }

    // Regular paragraph (accumulate consecutive non-table, non-formula lines)
    const pLines: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const cur = lines[i].trim();
      if (!cur) break;
      if (cur.startsWith('|') && i + 1 < lines.length && isMarkdownSeparatorLine(lines[i + 1])) {
        break;
      }
      if (/^(رابطه\s+[۰-۹0-9]+[-–][۰-۹0-9]+\s*:\s*)/.test(cur) || isLtrFormulaLine(cur)) {
        break;
      }
      pLines.push(cur);
      i += 1;
    }
    blocks.push({ type: 'paragraph', text: pLines.join('\n') });
  }

  return blocks;
}

function getSplitTableGroupPrefix(chunkKey: string): string | null {
  const m = chunkKey.match(/^(ch\d+_table_\d+)_p\d+$/);
  return m ? m[1] : null;
}

function extractTablePartLabel(chunk: BookRagRetrievedSource, idx: number, total: number): string {
  const m = chunk.content.match(/\(بخش\s+([۰-۹0-9]+)\s+از\s+([۰-۹0-9]+)\)/);
  if (m) {
    return `بخش ${toFaDigits(m[1])} از ${toFaDigits(m[2])}`;
  }
  return `بخش ${toFaDigits(idx + 1)} از ${toFaDigits(total)}`;
}

export const BookRagAssistantView: React.FC<BookRagAssistantViewProps> = ({
  currentUser,
  onBack,
}) => {
  const [queryInput, setQueryInput] = useState('');
  const [chapterFilter, setChapterFilter] = useState<string>('all');
  const [includeReferences, setIncludeReferences] = useState(false);
  const [corpusStats, setCorpusStats] = useState<CorpusStatsResponse | null>(null);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [isSending, setIsSending] = useState(false);

  // Admin three-state threshold settings & anonymous aggregate counts
  const isAdmin = Boolean(currentUser?.isAdmin);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [uncertainThresholdInput, setUncertainThresholdInput] = useState('3.2');
  const [foundThresholdInput, setFoundThresholdInput] = useState('5.5');
  const [telemetrySummary, setTelemetrySummary] = useState<RagTelemetrySummary | null>(null);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [settingsNotice, setSettingsNotice] = useState<string | null>(null);
  const [settingsError, setSettingsError] = useState<string | null>(null);

  // Active source panel state
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const [selectedChunkId, setSelectedChunkId] = useState<number | null>(null);
  const [activeQuoteHighlight, setActiveQuoteHighlight] = useState<string>('');
  const [isSourcePanelOpen, setIsSourcePanelOpen] = useState(true);
  const [copiedTurnId, setCopiedTurnId] = useState<string | null>(null);
  const [copiedRefDone, setCopiedRefDone] = useState(false);

  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const loadSettingsAndSummary = () => {
    apiFetch('/api/rag/settings')
      .then((res) => (res.ok ? res.json() : null))
      .then(
        (
          data: {
            settings?: RagSettingsData;
            summary?: RagTelemetrySummary | null;
          } | null
        ) => {
          if (data?.settings) {
            setUncertainThresholdInput(String(data.settings.uncertainMinScore));
            setFoundThresholdInput(String(data.settings.foundMinScore));
          }
          if (data?.summary) {
            setTelemetrySummary(data.summary);
          }
        }
      )
      .catch(() => {});
  };

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/rag/corpus')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: CorpusStatsResponse | null) => {
        if (!cancelled && data && Array.isArray(data.chapters)) {
          setCorpusStats(data);
        }
      })
      .catch(() => {});

    if (isAdmin) {
      loadSettingsAndSummary();
    }

    return () => {
      cancelled = true;
    };
  }, [isAdmin]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns.length]);

  const sendQuery = async (
    rawQuery: string,
    options?: { chapterOverride?: number | null; replaceTurnId?: string }
  ) => {
    const trimmed = rawQuery.trim();
    if (!trimmed || isSending) return;

    const effectiveChapter =
      options?.chapterOverride !== undefined
        ? options.chapterOverride
        : chapterFilter === 'all'
          ? null
          : Number(chapterFilter);

    const turnId = options?.replaceTurnId || `turn-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;

    setIsSending(true);
    setTurns((prev) => {
      const existingIdx = prev.findIndex((t) => t.id === turnId);
      const loadingTurn: ChatTurn = { id: turnId, query: trimmed, status: 'loading' };
      if (existingIdx >= 0) {
        const copy = [...prev];
        copy[existingIdx] = loadingTurn;
        return copy;
      }
      return [...prev, loadingTurn];
    });
    if (!options?.replaceTurnId) {
      setQueryInput('');
    }

    try {
      const res = await apiFetch('/api/rag/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: trimmed,
          chapterFilter: effectiveChapter,
          includeReferences,
        }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.status === 429) {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  status: 'rate_limit',
                  errorMessage:
                    data?.message ||
                    'محدودیت تعداد پرسش‌ها فعال شده است. لطفاً چند لحظه دیگر مجدداً تلاش کنید.',
                }
              : t
          )
        );
        return;
      }

      if (!res.ok) {
        setTurns((prev) =>
          prev.map((t) =>
            t.id === turnId
              ? {
                  ...t,
                  status: 'network_error',
                  errorMessage: data?.message || data?.error || 'خطا در دریافت پاسخ از سرور.',
                }
              : t
          )
        );
        return;
      }

      const ragResult = data as BookRagQueryResponse;
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? { ...t, status: 'success', response: ragResult, feedback: null }
            : t
        )
      );

      if (ragResult.retrievedChunks.length > 0) {
        setActiveTurnId(turnId);
        const firstCitedId = ragResult.citations[0]?.chunkId;
        const initialChunk =
          ragResult.retrievedChunks.find((c) => c.id === firstCitedId) ||
          ragResult.retrievedChunks[0];
        setSelectedChunkId(initialChunk.id);
        setActiveQuoteHighlight(ragResult.citations[0]?.quote ?? '');
        setIsSourcePanelOpen(true);
      }
    } catch {
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId
            ? {
                ...t,
                status: 'network_error',
                errorMessage: 'خطای شبکه یا عدم دسترسی به سرور. اتصال خود را بررسی کرده و دوباره تلاش کنید.',
              }
            : t
        )
      );
    } finally {
      setIsSending(false);
    }
  };

  // Determine active turn & active source chunk for the "متن منبع" panel
  const activeTurn = useMemo(() => {
    if (activeTurnId) {
      const found = turns.find((t) => t.id === activeTurnId && t.response && t.response.retrievedChunks.length > 0);
      if (found) return found;
    }
    return [...turns].reverse().find((t) => t.response && t.response.retrievedChunks.length > 0) ?? null;
  }, [turns, activeTurnId]);

  const retrievedChunks = activeTurn?.response?.retrievedChunks ?? [];

  const activeSourceChunk = useMemo(() => {
    if (retrievedChunks.length === 0) return null;
    return retrievedChunks.find((c) => c.id === selectedChunkId) ?? retrievedChunks[0];
  }, [retrievedChunks, selectedChunkId]);

  // Multi-part sibling tabs for split tables (e.g., بخش ۱ از ۲، بخش ۲ از ۲)
  const siblingTableParts = useMemo(() => {
    if (!activeSourceChunk || activeSourceChunk.chunkType !== 'table') return [];
    const prefix = getSplitTableGroupPrefix(activeSourceChunk.chunkKey);
    if (!prefix) return [];
    return retrievedChunks
      .filter((c) => c.chunkType === 'table' && getSplitTableGroupPrefix(c.chunkKey) === prefix)
      .sort((a, b) => a.id - b.id);
  }, [activeSourceChunk, retrievedChunks]);

  const activeChunkIndex = useMemo(() => {
    if (!activeSourceChunk || retrievedChunks.length === 0) return -1;
    return retrievedChunks.findIndex((c) => c.id === activeSourceChunk.id);
  }, [activeSourceChunk, retrievedChunks]);

  const handleCitationClick = (turnId: string, cit: BookRagCitation) => {
    setActiveTurnId(turnId);
    setSelectedChunkId(cit.chunkId);
    setActiveQuoteHighlight(cit.quote || '');
    setIsSourcePanelOpen(true);
  };

  const handleNextSource = () => {
    if (retrievedChunks.length <= 1 || activeChunkIndex < 0) return;
    const nextIdx = (activeChunkIndex + 1) % retrievedChunks.length;
    setSelectedChunkId(retrievedChunks[nextIdx].id);
    setActiveQuoteHighlight('');
  };

  const handleCopyAnswer = (turnId: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedTurnId(turnId);
    setTimeout(() => setCopiedTurnId(null), 2000);
  };

  const handleCopyReference = () => {
    if (!activeSourceChunk) return;
    const refText = formatCitationDotRef({
      chapter: activeSourceChunk.chapterNumber,
      sectionPath: activeSourceChunk.sectionPath,
      label: activeSourceChunk.label,
      bookPage: activeSourceChunk.bookPage,
      pageKind: activeSourceChunk.pageKind,
      sectionPage: activeSourceChunk.sectionPage,
    });
    navigator.clipboard.writeText(`${refText} — ${activeSourceChunk.chapterTitle}`);
    setCopiedRefDone(true);
    setTimeout(() => setCopiedRefDone(false), 2000);
  };

  const handleFeedback = async (turnId: string, vote: 'up' | 'down') => {
    const targetTurn = turns.find((t) => t.id === turnId);
    if (!targetTurn) return;
    const prevVote = targetTurn.feedback ?? null;
    const nextVote: 'up' | 'down' | null = prevVote === vote ? null : vote;

    setTurns((prev) =>
      prev.map((t) => (t.id === turnId ? { ...t, feedback: nextVote } : t))
    );

    const queryLogId = targetTurn.response?.queryLogId;
    if (typeof queryLogId === 'number' && queryLogId > 0) {
      try {
        const apiFeedback =
          nextVote === 'up' ? 'helpful' : nextVote === 'down' ? 'not_helpful' : null;
        const res = await apiFetch('/api/rag/feedback', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ queryLogId, feedback: apiFeedback }),
        });
        if (!res.ok) {
          setTurns((prev) =>
            prev.map((t) => (t.id === turnId ? { ...t, feedback: prevVote } : t))
          );
        } else if (isAdmin) {
          loadSettingsAndSummary();
        }
      } catch {
        setTurns((prev) =>
          prev.map((t) => (t.id === turnId ? { ...t, feedback: prevVote } : t))
        );
      }
    }
  };

  const handleSaveThresholds = async (e: React.FormEvent) => {
    e.preventDefault();
    setSettingsNotice(null);
    setSettingsError(null);
    const uncertainMinScore = Number(uncertainThresholdInput);
    const foundMinScore = Number(foundThresholdInput);

    if (!Number.isFinite(uncertainMinScore) || !Number.isFinite(foundMinScore)) {
      setSettingsError('لطفاً مقادیر عددی معتبر وارد کنید.');
      return;
    }
    if (uncertainMinScore < 0 || foundMinScore < uncertainMinScore || foundMinScore > 50) {
      setSettingsError('آستانه پایین باید بین ۰ تا آستانه بالا، و آستانه بالا حداکثر ۵۰ باشد.');
      return;
    }

    setSettingsSaving(true);
    try {
      const res = await apiFetch('/api/rag/settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ uncertainMinScore, foundMinScore }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setSettingsError(data?.error || 'خطا در ذخیره آستانه‌های جستجو');
        return;
      }
      if (data?.settings) {
        setUncertainThresholdInput(String(data.settings.uncertainMinScore));
        setFoundThresholdInput(String(data.settings.foundMinScore));
      }
      if (data?.summary) {
        setTelemetrySummary(data.summary);
      }
      setSettingsNotice('آستانه‌های سه‌حالته با موفقیت در پایگاه داده ذخیره شدند.');
    } catch {
      setSettingsError('خطای شبکه در ذخیره‌سازی تنظیمات.');
    } finally {
      setSettingsSaving(false);
    }
  };

  const renderSourcePanel = (isMobileBottom = false) => {
    if (!isSourcePanelOpen) return null;

    const blocks = activeSourceChunk ? parseSourceBlocks(activeSourceChunk.content) : [];
    const normHighlight = activeQuoteHighlight ? normalizeForMatch(activeQuoteHighlight) : '';
    let hasHighlightedBlock = false;

    const lineMatchesHighlight = (candidateText: string): boolean => {
      if (!normHighlight || normHighlight.length < 6) return false;
      const normCand = normalizeForMatch(candidateText);
      if (!normCand) return false;
      if (normCand.includes(normHighlight) || normHighlight.includes(normCand)) {
        hasHighlightedBlock = true;
        return true;
      }
      const words = normHighlight.split(' ').filter((w) => w.length >= 3);
      if (words.length >= 3) {
        const hitCount = words.filter((w) => normCand.includes(w)).length;
        if (hitCount / words.length >= 0.65) {
          hasHighlightedBlock = true;
          return true;
        }
      }
      return false;
    };

    return (
      <aside
        className={`bg-white border border-purple-200/90 rounded-3xl flex flex-col overflow-hidden shadow-sm ${
          isMobileBottom ? 'mt-4 lg:hidden' : 'hidden lg:flex lg:sticky lg:top-4 lg:max-h-[calc(100vh-8.5rem)]'
        }`}
      >
        {/* Source Panel Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 flex items-center justify-between gap-3">
          <h2 className="text-sm font-black text-slate-900">متن منبع</h2>
          <button
            type="button"
            onClick={() => setIsSourcePanelOpen(false)}
            aria-label="بستن پنل متن منبع"
            className="w-7 h-7 rounded-full border border-slate-200 text-slate-500 hover:text-slate-800 hover:bg-slate-50 flex items-center justify-center transition"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Source Panel Body */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {!activeSourceChunk ? (
            <div className="py-12 text-center space-y-2">
              <BookOpen className="w-8 h-8 text-purple-300 mx-auto" />
              <p className="text-xs font-bold text-slate-600">
                پس از ارسال پرسش یا کلیک روی هر ارجاع، متن کامل همان بخش کتاب در اینجا نمایش داده می‌شود.
              </p>
            </div>
          ) : (
            <>
              {/* Metadata Header */}
              <div className="space-y-1">
                <h3 className="text-sm font-black text-slate-900 leading-snug">
                  فصل {toFaDigits(activeSourceChunk.chapterNumber)} · {activeSourceChunk.chapterTitle}
                </h3>
                <p className="text-xs text-slate-500 font-medium">
                  {[
                    activeSourceChunk.sectionPath ? `بخش ${toFaDigits(activeSourceChunk.sectionPath)}` : null,
                    activeSourceChunk.sectionTitle ? activeSourceChunk.sectionTitle : null,
                    activeSourceChunk.label ? toFaDigits(activeSourceChunk.label) : null,
                    formatPrintedPageLabel(activeSourceChunk),
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>

              {/* Multi-part table tabs ("بخش X از Y") */}
              {siblingTableParts.length > 1 && (
                <div className="flex flex-wrap items-center gap-1.5 bg-slate-50 p-1.5 rounded-xl border border-slate-200">
                  {siblingTableParts.map((part, idx) => {
                    const isPartActive = part.id === activeSourceChunk.id;
                    return (
                      <button
                        key={part.id}
                        type="button"
                        onClick={() => setSelectedChunkId(part.id)}
                        className={`px-3 py-1 rounded-lg text-xs font-bold transition whitespace-nowrap ${
                          isPartActive
                            ? 'bg-purple-700 text-white shadow-sm'
                            : 'text-slate-600 hover:bg-white hover:text-slate-900'
                        }`}
                      >
                        {extractTablePartLabel(part, idx, siblingTableParts.length)}
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Rendered Content Blocks */}
              <div className="space-y-3 text-xs sm:text-[13px] leading-7 text-slate-800">
                {blocks.map((block, bIdx) => {
                  if (block.type === 'formula_group') {
                    return (
                      <div
                        key={bIdx}
                        dir="ltr"
                        className="bg-slate-50 border border-slate-200 rounded-2xl p-3 space-y-1.5 font-mono text-xs text-slate-800"
                      >
                        {block.lines.map((line, lIdx) => {
                          const isHi = lineMatchesHighlight(line);
                          return (
                            <div
                              key={lIdx}
                              className={
                                isHi
                                  ? 'bg-amber-100/90 border border-amber-300/70 rounded-lg px-2.5 py-1 text-slate-900 font-semibold'
                                  : 'px-2.5 py-0.5'
                              }
                            >
                              {line}
                            </div>
                          );
                        })}
                      </div>
                    );
                  }

                  if (block.type === 'table') {
                    return (
                      <div
                        key={bIdx}
                        className="overflow-x-auto rounded-2xl border border-slate-200 bg-white"
                      >
                        <table className="w-full text-right border-collapse text-xs">
                          <thead className="bg-purple-50/80 text-slate-900 border-b border-purple-100">
                            <tr>
                              {block.headers.map((h, hIdx) => (
                                <th
                                  key={hIdx}
                                  className="px-3 py-2 font-bold border-l last:border-l-0 border-slate-200 whitespace-nowrap"
                                >
                                  {renderMixedInlineText(h)}
                                </th>
                              ))}
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100">
                            {block.rows.map((row, rIdx) => {
                              const rowHighlighted = lineMatchesHighlight(row.join(' '));
                              return (
                                <tr
                                  key={rIdx}
                                  className={
                                    rowHighlighted
                                      ? 'bg-amber-100/80'
                                      : rIdx % 2 === 1
                                        ? 'bg-slate-50/50'
                                        : 'bg-white'
                                  }
                                >
                                  {row.map((cell, cIdx) => (
                                    <td
                                      key={cIdx}
                                      className="px-3 py-2 align-top border-l last:border-l-0 border-slate-100 tabular-nums"
                                    >
                                      {renderMixedInlineText(cell)}
                                    </td>
                                  ))}
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    );
                  }

                  const paraHighlighted = lineMatchesHighlight(block.text);
                  return (
                    <p
                      key={bIdx}
                      className={
                        paraHighlighted
                          ? 'bg-amber-100/75 border border-amber-300/70 rounded-xl px-3 py-2 text-slate-900 whitespace-pre-line'
                          : 'whitespace-pre-line text-slate-700'
                      }
                    >
                      {renderMixedInlineText(block.text)}
                    </p>
                  );
                })}
              </div>

              {hasHighlightedBlock && (
                <p className="text-[11px] text-slate-500 leading-relaxed pt-1">
                  بخش هایلایت‌شده همان جمله‌ای است که پاسخ به آن استناد کرده است.
                </p>
              )}
            </>
          )}
        </div>

        {/* Source Panel Footer */}
        {activeSourceChunk && (
          <div className="px-5 py-3 border-t border-slate-100 bg-slate-50/40 flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleCopyReference}
              className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition"
            >
              {copiedRefDone ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedRefDone ? 'کپی شد' : 'کپی ارجاع'}</span>
            </button>

            <button
              type="button"
              onClick={handleNextSource}
              disabled={retrievedChunks.length <= 1}
              className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 disabled:opacity-40 text-slate-700 text-xs font-bold flex items-center gap-1 transition"
            >
              <span>بخش بعدی</span>
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </aside>
    );
  };

  const isSmartAnswerMode = Boolean(corpusStats?.generationModelConfigured);

  return (
    <div dir="rtl" className="min-h-[calc(100vh-5.5rem)] flex flex-col gap-4 pb-4 text-slate-800">
      {/* ۱) Top Bar */}
      <header className="bg-white border border-slate-200 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs">
        {/* Right side (Start in RTL): Back, Title, Corpus Pill, Mode Pill */}
        <div className="flex flex-wrap items-center gap-2.5">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-xs font-bold text-slate-700 transition whitespace-nowrap shrink-0"
            >
              <ChevronRight className="w-3.5 h-3.5" />
              <span>بازگشت</span>
            </button>
          )}

          <h1 className="text-sm sm:text-base font-black text-slate-900 whitespace-nowrap">
            دستیار هوشمند کتاب ارزیابی ریسک بهداشت حرفه‌ای
          </h1>

          <span className="px-3 py-1 rounded-full bg-purple-50 border border-purple-200 text-purple-700 text-xs font-bold whitespace-nowrap tabular-nums">
            {corpusStats
              ? `${toFaDigits(corpusStats.totalChapters)} فصل · ${toFaDigits(corpusStats.totalChunks)} قطعه ایندکس‌شده`
              : '۱۶ فصل · در حال بارگذاری...'}
          </span>

          <span
            className={`px-3 py-1 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap ${
              isSmartAnswerMode
                ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                : 'bg-slate-100 border-slate-200 text-slate-700'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${
                isSmartAnswerMode ? 'bg-emerald-500' : 'bg-slate-400'
              }`}
              aria-hidden="true"
            />
            <span>{isSmartAnswerMode ? 'پاسخ هوشمند' : 'فقط جستجو'}</span>
          </span>
        </div>

        {/* Left side (End in RTL): Chapter Filter + Include References Checkbox */}
        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="فیلتر فصل کتاب"
            value={chapterFilter}
            onChange={(e) => setChapterFilter(e.target.value)}
            className="bg-white border border-slate-200 hover:border-purple-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-700 focus:outline-none focus:ring-2 focus:ring-purple-500 max-w-[230px]"
          >
            <option value="all">همه‌ی فصل‌ها</option>
            {(
              corpusStats?.chapters ??
              Array.from({ length: 16 }, (_, idx) => ({
                chapterNumber: idx + 1,
                title: `فصل ${toFaDigits(idx + 1)}`,
                chunkCount: 0,
              }))
            ).map((ch) => (
              <option key={ch.chapterNumber} value={String(ch.chapterNumber)}>
                فصل {toFaDigits(ch.chapterNumber)} · {ch.title}
              </option>
            ))}
          </select>

          <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 cursor-pointer text-xs font-bold text-slate-700 select-none whitespace-nowrap">
            <input
              type="checkbox"
              checked={includeReferences}
              onChange={(e) => setIncludeReferences(e.target.checked)}
              className="rounded border-slate-300 text-purple-600 focus:ring-purple-500 w-3.5 h-3.5"
            />
            <span>شامل فهرست منابع</span>
          </label>

          {isAdmin && (
            <button
              type="button"
              onClick={() => {
                setIsSettingsOpen((prev) => !prev);
                setSettingsNotice(null);
                setSettingsError(null);
                loadSettingsAndSummary();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-bold transition whitespace-nowrap ${
                isSettingsOpen
                  ? 'bg-purple-700 border-purple-700 text-white'
                  : 'bg-white border-slate-200 hover:bg-slate-50 text-slate-700'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>تنظیمات آستانه‌ها</span>
            </button>
          )}
        </div>
      </header>

      {/* Admin-Only Two-Threshold Settings & Anonymous Aggregate Summary Panel */}
      {isAdmin && isSettingsOpen && (
        <section className="bg-white border border-purple-200 rounded-2xl p-4 sm:p-5 space-y-4 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-black text-slate-900">
                تنظیمات آستانه‌های سه‌حالته‌ی جستجو (ویژه مدیر)
              </h2>
              <p className="text-xs text-slate-500">
                جستجو بر اساس امتیاز بازیابی و دو آستانه به سه وضعیت «پیدا شده»، «نامطمئن (ممکن است مرتبط نباشد)» و «در کتاب پیدا نشد» تقسیم می‌شود.
              </p>
            </div>
            {telemetrySummary && (
              <div className="flex flex-wrap items-center gap-2 text-[11px] font-bold">
                <span className="px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 tabular-nums">
                  کل جستجوها: {toFaDigits(telemetrySummary.total)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 tabular-nums">
                  پیدا شده: {toFaDigits(telemetrySummary.found)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 tabular-nums">
                  نامطمئن: {toFaDigits(telemetrySummary.uncertain)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-rose-50 text-rose-700 tabular-nums">
                  پیدا نشد: {toFaDigits(telemetrySummary.notFound)}
                </span>
                <span className="px-2.5 py-1 rounded-lg bg-purple-50 text-purple-700 tabular-nums">
                  مفید: {toFaDigits(telemetrySummary.helpful)} · نبود: {toFaDigits(telemetrySummary.notHelpful)}
                </span>
              </div>
            )}
          </div>

          <form onSubmit={handleSaveThresholds} className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <label className="space-y-1 block">
              <span className="text-xs font-bold text-slate-700 block">
                آستانه پایین (حداقل امتیاز ورود به نامطمئن)
              </span>
              <input
                type="number"
                step="0.1"
                min="0"
                max="50"
                dir="ltr"
                value={uncertainThresholdInput}
                onChange={(e) => setUncertainThresholdInput(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </label>

            <label className="space-y-1 block">
              <span className="text-xs font-bold text-slate-700 block">
                آستانه بالا (حداقل امتیاز پیدا شده قطعی)
              </span>
              <input
                type="number"
                step="0.1"
                min="0"
                max="50"
                dir="ltr"
                value={foundThresholdInput}
                onChange={(e) => setFoundThresholdInput(e.target.value)}
                className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono text-slate-900 focus:outline-none focus:ring-2 focus:ring-purple-500"
              />
            </label>

            <button
              type="submit"
              disabled={settingsSaving}
              className="bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white px-4 py-2 rounded-xl text-xs font-bold transition h-[34px]"
            >
              {settingsSaving ? 'در حال ذخیره...' : 'ذخیره‌ی آستانه‌ها'}
            </button>
          </form>

          {settingsError && (
            <p className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {settingsError}
            </p>
          )}
          {settingsNotice && (
            <p className="text-xs font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
              {settingsNotice}
            </p>
          )}
        </section>
      )}

      {/* ۲) Two-Column Desktop Layout (Conversation on Right, Source Panel on Left) */}
      <div
        className={`grid grid-cols-1 gap-5 flex-1 items-start ${
          isSourcePanelOpen ? 'lg:grid-cols-12' : ''
        }`}
      >
        {/* Conversation Column (Right in RTL) */}
        <section
          className={`${
            isSourcePanelOpen ? 'lg:col-span-8' : 'w-full max-w-4xl mx-auto'
          } flex flex-col justify-between min-h-[calc(100vh-11.5rem)] space-y-5`}
        >
          {/* Scrollable Messages or Empty State */}
          <div className="space-y-5 flex-1">
            {turns.length === 0 ? (
              /* ۳) Empty State with 6 Clickable Sample Questions */
              <div className="bg-white border border-slate-200 rounded-3xl p-6 sm:p-8 space-y-6">
                <div className="space-y-2 max-w-2xl">
                  <h2 className="text-base sm:text-lg font-black text-slate-900">
                    از متن کامل کتاب «روش‌های ارزیابی ریسک‌های بهداشت حرفه‌ای» بپرسید
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
                    پاسخ‌ها صرفاً بر پایه‌ی متن، جدول‌ها و روابط ۱۶ فصل کتاب دکتر مهدی جهانگیری استخراج می‌شوند. برای شروع یکی از پرسش‌های نمونه را انتخاب کنید یا پرسش خود را پایین صفحه بنویسید:
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {SAMPLE_QUERIES.map((sq, idx) => (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        const nextCh = sq.chapter !== null ? String(sq.chapter) : 'all';
                        setChapterFilter(nextCh);
                        sendQuery(sq.query, { chapterOverride: sq.chapter });
                      }}
                      className="text-right p-4 rounded-2xl border border-purple-200/80 bg-purple-50/40 hover:bg-purple-50 hover:border-purple-400 transition group space-y-1"
                    >
                      <div className="text-xs font-black text-purple-800 group-hover:text-purple-900">
                        {sq.title}
                      </div>
                      <div className="text-[11px] text-slate-600 leading-relaxed">
                        {sq.query}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              turns.map((turn) => {
                const res = turn.response;

                return (
                  <div key={turn.id} className="space-y-3">
                    {/* User Question Bubble (Right-aligned in RTL) */}
                    <div className="flex justify-start">
                      <div className="bg-purple-700 text-white rounded-2xl rounded-tr-sm px-4 py-2.5 text-xs sm:text-sm font-bold max-w-[90%] sm:max-w-[78%] shadow-xs">
                        {turn.query}
                      </div>
                    </div>

                    {/* Loading Skeleton State (۶) */}
                    {turn.status === 'loading' && (
                      <div className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3 animate-pulse">
                        <div className="h-3.5 bg-slate-200 rounded w-5/6" />
                        <div className="h-3.5 bg-slate-200 rounded w-4/6" />
                        <div className="h-3.5 bg-slate-200 rounded w-3/6" />
                        <div className="flex gap-2 pt-2">
                          <div className="h-7 bg-purple-100 rounded-full w-36" />
                          <div className="h-7 bg-purple-100 rounded-full w-32" />
                        </div>
                      </div>
                    )}

                    {/* Rate-Limit / Quota Error State (۶) */}
                    {turn.status === 'rate_limit' && (
                      <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 sm:p-5 space-y-3">
                        <div className="flex items-center gap-2 text-amber-950 font-black text-xs sm:text-sm">
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
                          <span>محدودیت سهمیه یا سقف درخواست</span>
                        </div>
                        <p className="text-xs text-amber-900 leading-relaxed">
                          {turn.errorMessage}
                        </p>
                        <button
                          type="button"
                          onClick={() => sendQuery(turn.query, { replaceTurnId: turn.id })}
                          className="px-3.5 py-1.5 rounded-xl bg-white border border-amber-300 text-amber-900 hover:bg-amber-100 text-xs font-bold transition"
                        >
                          تلاش مجدد
                        </button>
                      </div>
                    )}

                    {/* Network Error State (۶) */}
                    {turn.status === 'network_error' && (
                      <div className="bg-rose-50 border border-rose-200 rounded-2xl p-4 sm:p-5 space-y-3">
                        <div className="flex items-center gap-2 text-rose-900 font-black text-xs sm:text-sm">
                          <WifiOff className="w-4 h-4 text-rose-600 shrink-0" />
                          <span>خطای شبکه در ارتباط با سرور</span>
                        </div>
                        <p className="text-xs text-rose-800 leading-relaxed">
                          {turn.errorMessage}
                        </p>
                        <button
                          type="button"
                          onClick={() => sendQuery(turn.query, { replaceTurnId: turn.id })}
                          className="px-3.5 py-1.5 rounded-xl bg-white border border-rose-300 text-rose-900 hover:bg-rose-100 text-xs font-bold transition"
                        >
                          ارسال دوباره
                        </button>
                      </div>
                    )}

                    {/* Success State */}
                    {turn.status === 'success' && res && (
                      <>
                        {res.notFound || res.resultState === 'notFound' ? (
                          /* Not Found Card with 3 Suggested Sections & Anonymous Feedback */
                          <div className="bg-amber-50/90 border border-amber-200 rounded-2xl p-5 space-y-3">
                            <p className="text-xs sm:text-sm text-amber-950 leading-relaxed">
                              <strong className="font-black">در کتاب پیدا نشد.</strong>{' '}
                              این موضوع در متن کتاب نیامده و پاسخی از خارج کتاب نمی‌دهم. نزدیک‌ترین بخش‌ها:
                            </p>

                            {res.suggestedSections.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {res.suggestedSections.slice(0, 3).map((sec, sIdx) => (
                                  <button
                                    key={sIdx}
                                    type="button"
                                    onClick={() => setChapterFilter(String(sec.chapterNumber))}
                                    className="px-3.5 py-1.5 rounded-full bg-purple-50 hover:bg-purple-100 border border-purple-200 text-purple-700 text-xs font-bold transition"
                                  >
                                    {[
                                      `فصل ${toFaDigits(sec.chapterNumber)}`,
                                      sec.sectionPath ? `بخش ${toFaDigits(sec.sectionPath)}` : null,
                                      sec.sectionTitle || sec.label || sec.chapterTitle,
                                      formatPrintedPageLabel(sec),
                                    ]
                                      .filter(Boolean)
                                      .join(' · ')}
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="pt-2 border-t border-amber-200/70 flex flex-wrap items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => handleFeedback(turn.id, 'up')}
                                className={`px-3 py-1 rounded-full border text-[11px] font-bold inline-flex items-center gap-1 transition ${
                                  turn.feedback === 'up'
                                    ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                    : 'border-amber-200 bg-white hover:bg-amber-100/50 text-slate-700'
                                }`}
                              >
                                <ThumbsUp className="w-3 h-3" />
                                <span>مفید بود</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleFeedback(turn.id, 'down')}
                                className={`px-3 py-1 rounded-full border text-[11px] font-bold inline-flex items-center gap-1 transition ${
                                  turn.feedback === 'down'
                                    ? 'bg-rose-50 border-rose-300 text-rose-800'
                                    : 'border-amber-200 bg-white hover:bg-amber-100/50 text-slate-700'
                                }`}
                              >
                                <ThumbsDown className="w-3 h-3" />
                                <span>مفید نبود</span>
                              </button>
                            </div>
                          </div>
                        ) : (
                          /* Grounded Answer or Offline / Retrieval-Only Card */
                          <div className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-5 space-y-4">
                            {/* Uncertain State Warning ("ممکن است مرتبط نباشد") */}
                            {res.resultState === 'uncertain' && (
                              <div className="bg-amber-50 border border-amber-300 rounded-xl px-3.5 py-2.5 flex items-start gap-2 text-xs text-amber-950">
                                <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                <div className="leading-relaxed">
                                  <strong className="font-black">ممکن است مرتبط نباشد.</strong>{' '}
                                  <span className="text-amber-900">
                                    امتیاز تطابق این نتیجه در بازه‌ی میانی قرار دارد؛ پیش از استناد، متن منبع کتاب را بررسی کنید.
                                  </span>
                                </div>
                              </div>
                            )}

                            {/* Explicit Offline / Non-Generated Notice */}
                            {!res.isGeneratedAnswer && (
                              <div className="bg-slate-100 border border-slate-200 rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                                <span className="font-black text-slate-900">
                                  پاسخ تولیدشده نیست
                                </span>
                                <span className="text-slate-600">
                                  فقط قطعه‌های بازیابی‌شده از متن کتاب نمایش داده می‌شوند.
                                </span>
                              </div>
                            )}

                            {/* Answer Body */}
                            {res.isGeneratedAnswer ? (
                              <div className="text-xs sm:text-sm leading-7 text-slate-800 whitespace-pre-line">
                                {renderMixedInlineText(res.answer)}
                              </div>
                            ) : (
                              <div className="text-xs sm:text-sm leading-7 text-slate-700">
                                {res.answer}
                              </div>
                            )}

                            {/* Clickable Citation Chips ("فصل · بخش · برچسب") */}
                            {res.citations.length > 0 && (
                              <div className="flex flex-wrap items-center gap-2">
                                {res.citations.map((cit, cIdx) => {
                                  const isSelected =
                                    activeTurn?.id === turn.id &&
                                    selectedChunkId === cit.chunkId &&
                                    isSourcePanelOpen;
                                  return (
                                    <button
                                      key={cIdx}
                                      type="button"
                                      onClick={() => handleCitationClick(turn.id, cit)}
                                      className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs font-bold border transition ${
                                        isSelected
                                          ? 'bg-purple-700 text-white border-purple-700 shadow-xs'
                                          : 'bg-purple-50 text-purple-700 border-purple-200 hover:bg-purple-100'
                                      }`}
                                    >
                                      <span>{formatCitationDotRef(cit)}</span>
                                      {!cit.verified && (
                                        <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black inline-flex items-center gap-0.5">
                                          <AlertTriangle className="w-2.5 h-2.5" />
                                          تأییدنشده
                                        </span>
                                      )}
                                    </button>
                                  );
                                })}
                              </div>
                            )}

                            {/* Footer Row: Confidence Badge + Copy + Helpful/Not Helpful */}
                            <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2">
                              {/* Confidence & Verification Status */}
                              {(() => {
                                const allVerified =
                                  res.citations.length > 0 &&
                                  res.citations.every((c) => c.verified);
                                const confLabel =
                                  res.confidence === 'high'
                                    ? 'بالا'
                                    : res.confidence === 'medium'
                                      ? 'متوسط'
                                      : 'پایین';

                                if (!res.isGeneratedAnswer) {
                                  return (
                                    <span className="px-3 py-1 rounded-full bg-slate-100 border border-slate-200 text-slate-700 text-[11px] font-bold">
                                      حالت بازیابی مستقیم · {toFaDigits(res.retrievedChunks.length)} سند کتاب
                                    </span>
                                  );
                                }

                                return (
                                  <span
                                    className={`px-3 py-1 rounded-full border text-[11px] font-bold ${
                                      res.confidence === 'high' && allVerified
                                        ? 'bg-emerald-50 border-emerald-200 text-emerald-700'
                                        : 'bg-amber-50 border-amber-200 text-amber-800'
                                    }`}
                                  >
                                    اطمینان: {confLabel} ·{' '}
                                    {allVerified ? 'ارجاع‌ها تأیید شد' : 'نیاز به بررسی ارجاع تأییدنشده'}
                                  </span>
                                );
                              })()}

                              {/* Copy & Feedback Actions */}
                              <div className="flex flex-wrap items-center gap-1.5">
                                {!isSourcePanelOpen && res.retrievedChunks.length > 0 && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveTurnId(turn.id);
                                      setSelectedChunkId(res.retrievedChunks[0].id);
                                      setIsSourcePanelOpen(true);
                                    }}
                                    className="px-3 py-1 rounded-full border border-purple-200 bg-purple-50 hover:bg-purple-100 text-purple-700 text-[11px] font-bold inline-flex items-center gap-1 transition"
                                  >
                                    <BookOpen className="w-3 h-3" />
                                    <span>متن منبع</span>
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleCopyAnswer(turn.id, res.answer)}
                                  className="px-3 py-1 rounded-full border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[11px] font-bold inline-flex items-center gap-1 transition"
                                >
                                  {copiedTurnId === turn.id ? (
                                    <Check className="w-3 h-3 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-3 h-3" />
                                  )}
                                  <span>{copiedTurnId === turn.id ? 'کپی شد' : 'کپی'}</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleFeedback(turn.id, 'up')}
                                  className={`px-3 py-1 rounded-full border text-[11px] font-bold inline-flex items-center gap-1 transition ${
                                    turn.feedback === 'up'
                                      ? 'bg-emerald-50 border-emerald-300 text-emerald-800'
                                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <ThumbsUp className="w-3 h-3" />
                                  <span>مفید بود</span>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleFeedback(turn.id, 'down')}
                                  className={`px-3 py-1 rounded-full border text-[11px] font-bold inline-flex items-center gap-1 transition ${
                                    turn.feedback === 'down'
                                      ? 'bg-rose-50 border-rose-300 text-rose-800'
                                      : 'border-slate-200 bg-white hover:bg-slate-50 text-slate-700'
                                  }`}
                                >
                                  <ThumbsDown className="w-3 h-3" />
                                  <span>مفید نبود</span>
                                </button>
                              </div>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Bottom Question Input & Disclaimer */}
          <div className="space-y-2 pt-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendQuery(queryInput);
              }}
              className="bg-white border border-purple-200 focus-within:border-purple-500 focus-within:ring-2 focus-within:ring-purple-100 rounded-2xl p-2 flex items-center gap-2 shadow-xs transition"
            >
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="پرسش خود را درباره‌ی کتاب بنویسید..."
                className="flex-1 bg-transparent px-3 py-2 text-xs sm:text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none"
              />
              <button
                type="submit"
                disabled={isSending || !queryInput.trim()}
                className="bg-purple-700 hover:bg-purple-800 disabled:opacity-50 text-white px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 transition shrink-0"
              >
                <span>{isSending ? 'در حال ارسال...' : 'ارسال'}</span>
                <ArrowLeft className="w-4 h-4" />
              </button>
            </form>

            {/* ۵) Fixed Disclaimer Footer */}
            <p className="text-center text-[11px] sm:text-xs text-slate-500">
              پاسخ‌ها بر پایه‌ی متن کتاب‌اند؛ برای تصمیم‌های ایمنی به خود کتاب مراجعه کنید.
            </p>
          </div>

          {/* Mobile Bottom Source Panel (۲) */}
          {renderSourcePanel(true)}
        </section>

        {/* Desktop Source Panel Column (Left in RTL, ২) */}
        {isSourcePanelOpen && (
          <div className="lg:col-span-4">{renderSourcePanel(false)}</div>
        )}
      </div>
    </div>
  );
};
