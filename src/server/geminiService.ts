import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import {
  executeBookRagQuery,
  type BookRagQueryResult,
} from '../services/bookRagService.ts';

/**
 * Server-Side Offline RAG Execution for Dr. Jahangiri's Book
 * Runs 100% locally via PostgreSQL FTS + BM25 (zero LLM/external API calls).
 */
export async function executeServerRag({
  query,
  chapterFilter = null,
  includeReferences = false,
}: {
  query: string;
  chapterFilter?: number | null;
  includeReferences?: boolean;
}): Promise<BookRagQueryResult> {
  return executeBookRagQuery({
    query,
    chapterFilter,
    includeReferences,
  });
}

/**
 * Server-Side Streaming RAG Execution via SSE (runs local retrieval and streams result)
 */
export async function streamServerRag({
  query,
  chapterFilter = null,
  includeReferences = false,
  onMetadata,
  onChunk,
  onDone,
}: {
  query: string;
  chapterFilter?: number | null;
  includeReferences?: boolean;
  onMetadata: (metadata: unknown) => void;
  onChunk: (text: string) => void;
  onDone: (finalResult: BookRagQueryResult) => void;
}) {
  const result = await executeBookRagQuery({
    query,
    chapterFilter,
    includeReferences,
  });

  onMetadata({
    query: result.query,
    retrievedChunks: result.retrievedChunks,
    citations: result.citations,
    suggestedSections: result.suggestedSections,
    notFound: result.notFound,
    resultState: result.resultState,
    topScore: result.topScore,
    uncertainWarning: result.uncertainWarning,
    queryLogId: result.queryLogId,
    isGeneratedAnswer: result.isGeneratedAnswer,
    generationStatusLabel: result.generationStatusLabel,
    retrievalMode: result.retrievalMode,
    modelTarget: result.modelUsed,
  });

  if (result.answer) {
    onChunk(result.answer);
  }

  onDone(result);
}

/**
 * Local Offline WebSocket Endpoint (/live)
 * Responds strictly with local offline status (zero external network or Gemini Live connection).
 */
export function setupLiveApiWebSocket(httpServer: Server) {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const pathname = request.url?.split('?')[0];
    if (pathname === '/live' || pathname === '/api/live') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    }
  });

  wss.on('connection', (clientWs: WebSocket) => {
    if (clientWs.readyState === WebSocket.OPEN) {
      clientWs.send(
        JSON.stringify({
          status: 'OFFLINE',
          message: 'سامانه در حالت کاملاً آفلاین پالایشگاهی اجرا می‌شود و از موتور محلی استفاده می‌کند.',
        })
      );
      clientWs.close();
    }
  });
}
