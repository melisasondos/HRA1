import { GoogleGenAI, LiveServerMessage, Modality } from '@google/genai';
import { WebSocketServer, WebSocket } from 'ws';
import type { Server } from 'http';
import {
  executeBookRagQuery,
  type BookRagQueryResult,
} from '../services/bookRagService.ts';

/**
 * Shared Server-Side Gemini Client Utility
 * Configured with User-Agent: 'aistudio-build' for telemetry as required by AI Studio guidelines.
 */
let cachedClient: GoogleGenAI | null = null;

export function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedClient;
}

/**
 * Standard Server-Side Content Generation (uses RAG_GENERATION_MODEL or configured Gemini model)
 */
export async function generateGeminiText({
  prompt,
  systemInstruction,
}: {
  prompt: string;
  systemInstruction?: string;
}): Promise<string> {
  const ai = getGeminiClient();
  const model = process.env.RAG_GENERATION_MODEL?.trim() || 'gemini-4-hydrogen';
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server');
  }

  const generatePromise = ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      systemInstruction: systemInstruction || undefined,
    },
  });

  const timeoutPromise = new Promise<never>((_, reject) =>
    setTimeout(() => reject(new Error('Gemini API request timed out after 10 seconds')), 10000)
  );

  const response = await Promise.race([generatePromise, timeoutPromise]);
  return response.text || '';
}

/**
 * Streaming Server-Side Content Generation
 */
export async function streamGeminiText({
  prompt,
  systemInstruction,
  onChunk,
}: {
  prompt: string;
  systemInstruction?: string;
  onChunk: (chunkText: string) => void;
}): Promise<string> {
  const ai = getGeminiClient();
  const model = process.env.RAG_GENERATION_MODEL?.trim() || 'gemini-4-hydrogen';
  if (!ai) {
    throw new Error('GEMINI_API_KEY is not configured on the server');
  }

  const responseStream = await ai.models.generateContentStream({
    model,
    contents: prompt,
    config: {
      systemInstruction: systemInstruction || undefined,
    },
  });

  let fullText = '';
  for await (const chunk of responseStream) {
    const text = chunk.text || '';
    if (text) {
      fullText += text;
      onChunk(text);
    }
  }

  return fullText;
}

/**
 * Server-Side RAG Execution for Dr. Jahangiri's Book (PostgreSQL-backed, zero manual fallback blocks)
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
 * Server-Side Streaming RAG Execution via SSE (runs verified single-call RAG and streams verified result)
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
 * Server-Side Gemini Live API WebSocket Bridge
 * Handles real-time voice and audio streaming over WebSocket with gemini-3.8-live.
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

  wss.on('connection', async (clientWs: WebSocket) => {
    console.log('[Gemini Live API] New WebSocket client connected');
    const ai = getGeminiClient();
    if (!ai) {
      clientWs.send(
        JSON.stringify({
          error: 'GEMINI_API_KEY is not configured on the server. Live audio requires a valid server key.',
        })
      );
      clientWs.close();
      return;
    }

    try {
      const session = await ai.live.connect({
        model: 'gemini-3.8-live',
        config: {
          responseModalities: [Modality.AUDIO],
          speechConfig: {
            voiceConfig: { prebuiltVoiceConfig: { voiceName: 'Zephyr' } },
          },
          systemInstruction:
            'You are an expert industrial occupational hygiene (HSE) AI assistant for Bandar Imam Petrochemical Refinery (BIPC). Respond concisely and professionally in Persian (or English if addressed in English).',
        },
        callbacks: {
          onmessage: (message: LiveServerMessage) => {
            for (const part of message.serverContent?.modelTurn?.parts ?? []) {
              if (part.inlineData?.data) {
                if (clientWs.readyState === WebSocket.OPEN) {
                  clientWs.send(JSON.stringify({ audio: part.inlineData.data }));
                }
              }
            }
            if (message.serverContent?.interrupted) {
              if (clientWs.readyState === WebSocket.OPEN) {
                clientWs.send(JSON.stringify({ interrupted: true }));
              }
            }
          },
        },
      });

      clientWs.on('message', (data) => {
        try {
          const parsed = JSON.parse(data.toString());
          if (parsed.audio) {
            session.sendRealtimeInput({
              audio: { data: parsed.audio, mimeType: 'audio/pcm;rate=16000' },
            });
          }
          if (parsed.text) {
            session.sendRealtimeInput({
              text: parsed.text,
            });
          }
        } catch (e) {
          console.error('[Live WebSocket] error handling client payload:', e);
        }
      });

      clientWs.on('close', () => {
        console.log('[Gemini Live API] Client disconnected');
        try {
          session.close();
        } catch (_) {}
      });

      // Confirm readiness to client
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(
          JSON.stringify({
            status: 'CONNECTED',
            model: 'gemini-3.8-live',
            message: 'اتصال زنده صوتی به سرور برقرار شد.',
          })
        );
      }
    } catch (err: any) {
      console.error('[Live WebSocket] Failed to connect to Gemini Live session:', err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.send(JSON.stringify({ error: err.message || 'خطا در ارتباط زنده با هوش مصنوعی' }));
        clientWs.close();
      }
    }
  });

  console.log('[Gemini Live API] WebSocket route registered at ws://localhost:PORT/live');
}
