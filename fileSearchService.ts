import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import { PROCESSED_DIR, isPathInside } from './config.ts';
import { getDb, utcNowString } from './db.ts';
import {
  GeminiApiError,
  callModelWithRetryAndFallback,
  createGeminiClient,
} from './geminiService.ts';
import type { ExtractedPage } from './pdfExtractor.ts';
import {
  SemanticSearchResultZodSchema,
  type SemanticSearchResultValidated,
} from './schemas.ts';

function buildPageTaggedTranscript(title: string, paperId: number, pages: ExtractedPage[]): string {
  const header = `TITLE: ${title}\nPAPER_ID: ${paperId}\n`;
  const body = pages
    .filter((p) => p.hasText && p.cleanedText.trim().length > 0)
    .map((p) => `=== PAGE ${p.pageNumber} ===\n${p.cleanedText.trim()}`)
    .join('\n\n');
  return `${header}\n${body}`;
}

export async function getOrCreateUserFileSearchStore(
  userId: number,
  userEmail: string,
  aiClient?: GoogleGenAI
): Promise<string> {
  const db = await getDb();
  const row = await db.queryOne<{ file_search_store_name: string | null }>(
    `SELECT file_search_store_name FROM users WHERE id = ?`,
    [userId]
  );

  if (row?.file_search_store_name) {
    return row.file_search_store_name;
  }

  const ai = aiClient || createGeminiClient();
  const safeLabel = userEmail.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32);
  const store = await ai.fileSearchStores.create({
    config: {
      displayName: `researchlens_u${userId}_${safeLabel}`,
    },
  });

  if (!store?.name) {
    throw new GeminiApiError('Gemini File Search failed to create a document store.', 502);
  }

  await db.execute(`UPDATE users SET file_search_store_name = ? WHERE id = ?`, [store.name, userId]);
  return store.name;
}

const inFlightIndexing = new Map<
  number,
  Promise<{
    storeName: string;
    documentName: string | null;
    status: 'indexed' | 'indexing' | 'failed';
    error?: string;
  }>
>();

export async function indexPaperInFileSearch(params: {
  userId: number;
  userEmail: string;
  paperId: number;
  title: string;
  pages: ExtractedPage[];
  maxWaitMs?: number;
}): Promise<{
  storeName: string;
  documentName: string | null;
  status: 'indexed' | 'indexing' | 'failed';
  error?: string;
}> {
  const existing = inFlightIndexing.get(params.paperId);
  if (existing) {
    return existing;
  }

  const job = (async () => {
    const db = await getDb();
    const ai = createGeminiClient();
    const maxWaitMs = params.maxWaitMs ?? 15000;

    try {
      const storeName = await getOrCreateUserFileSearchStore(params.userId, params.userEmail, ai);
      const transcript = buildPageTaggedTranscript(params.title, params.paperId, params.pages);
      if (!transcript.trim()) {
        await db.execute(
          `UPDATE papers SET file_search_status = 'failed', file_search_error = ? WHERE id = ? AND user_id = ?`,
          ['No extractable text available for File Search indexing.', params.paperId, params.userId]
        );
        return { storeName, documentName: null, status: 'failed' as const, error: 'No extractable text.' };
      }

      const transcriptPath = path.resolve(PROCESSED_DIR, `paper_${params.userId}_${params.paperId}.txt`);
      if (!isPathInside(PROCESSED_DIR, transcriptPath)) {
        throw new Error('Invalid transcript output path.');
      }
      fs.writeFileSync(transcriptPath, transcript, 'utf8');

      await db.execute(
        `UPDATE papers SET file_search_status = 'indexing', file_search_error = NULL WHERE id = ? AND user_id = ?`,
        [params.paperId, params.userId]
      );

      let operation = await ai.fileSearchStores.uploadToFileSearchStore({
        file: transcriptPath,
        fileSearchStoreName: storeName,
        config: {
          displayName: `${params.title.slice(0, 90)} (Paper #${params.paperId})`,
          mimeType: 'text/plain',
          customMetadata: [
            { key: 'paper_id', numericValue: params.paperId },
            { key: 'user_id', numericValue: params.userId },
          ],
        },
      });

      const startTime = Date.now();
      while (!operation.done && Date.now() - startTime < maxWaitMs) {
        await new Promise((resolve) => setTimeout(resolve, 1200));
        operation = await ai.operations.get({ operation });
      }

      const documentName = operation.response?.documentName || operation.name || null;
      const finalStatus: 'indexed' | 'indexing' = operation.done ? 'indexed' : 'indexing';

      await db.execute(
        `UPDATE papers
         SET file_search_doc_name = ?, file_search_status = ?, file_search_error = NULL, updated_at = ?
         WHERE id = ? AND user_id = ?`,
        [documentName, finalStatus, utcNowString(), params.paperId, params.userId]
      );

      return { storeName, documentName, status: finalStatus };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'File Search indexing error.';
      await db.execute(
        `UPDATE papers SET file_search_status = 'failed', file_search_error = ? WHERE id = ? AND user_id = ?`,
        [msg, params.paperId, params.userId]
      );
      return { storeName: '', documentName: null, status: 'failed' as const, error: msg };
    }
  })();

  inFlightIndexing.set(params.paperId, job);
  try {
    return await job;
  } finally {
    inFlightIndexing.delete(params.paperId);
  }
}

export function queuePaperIndexingInBackground(params: {
  userId: number;
  userEmail: string;
  paperId: number;
  title: string;
  pages: ExtractedPage[];
}): void {
  setImmediate(async () => {
    try {
      const db = await getDb();
      await db.execute(
        `UPDATE papers SET file_search_status = 'indexing', file_search_error = NULL WHERE id = ? AND user_id = ?`,
        [params.paperId, params.userId]
      );
    } catch {
      // Non-fatal; semantic search will re-index on demand
    }
    await indexPaperInFileSearch({ ...params, maxWaitMs: 20000 }).catch(() => {
      // Status/error is persisted inside indexPaperInFileSearch
    });
  });
}

function parsePageNumberFromChunk(text: string): number | null {
  const m = text.match(/===\s*PAGE\s+(\d+)\s*===/i) || text.match(/\bPage\s+(\d+)\b/i);
  if (m) {
    const n = Number(m[1]);
    return Number.isInteger(n) && n >= 1 ? n : null;
  }
  return null;
}

function cleanChunkText(text: string): string {
  return text
    .replace(/TITLE:\s*[^\n]*\n?/i, '')
    .replace(/PAPER_ID:\s*\d+\n?/i, '')
    .replace(/===\s*PAGE\s+\d+\s*===/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export async function semanticSearchWithGemini(params: {
  userId: number;
  userEmail: string;
  query: string;
  paperId?: number;
}): Promise<SemanticSearchResultValidated> {
  const db = await getDb();
  const ai = createGeminiClient();
  const storeName = await getOrCreateUserFileSearchStore(params.userId, params.userEmail, ai);

  const userPapers = await db.queryAll<{
    id: number;
    title: string;
    extraction_status: string;
    file_search_status: string;
  }>(
    `SELECT id, title, extraction_status, file_search_status
     FROM papers
     WHERE user_id = ? AND extraction_status = 'extracted'
     ${params.paperId ? 'AND id = ?' : ''}`,
    params.paperId ? [params.userId, params.paperId] : [params.userId]
  );

  if (userPapers.length === 0) {
    throw new GeminiApiError(
      params.paperId
        ? 'Selected paper was not found or has no extracted text.'
        : 'No extracted papers found in your library to search.',
      404
    );
  }

  // Ensure any unindexed extracted papers in scope are uploaded to Gemini File Search first
  for (const p of userPapers) {
    if (p.file_search_status !== 'indexed') {
      const pageRows = await db.queryAll<{
        page_number: number;
        raw_text: string;
        cleaned_text: string;
        char_count: number;
        word_count: number;
        has_text: number;
      }>(`SELECT * FROM paper_pages WHERE paper_id = ? ORDER BY page_number ASC`, [p.id]);
      const mapped: ExtractedPage[] = pageRows.map((pg) => ({
        pageNumber: pg.page_number,
        rawText: pg.raw_text,
        cleanedText: pg.cleaned_text,
        charCount: pg.char_count,
        wordCount: pg.word_count,
        hasText: Boolean(pg.has_text),
      }));
      const idxRes = await indexPaperInFileSearch({
        userId: params.userId,
        userEmail: params.userEmail,
        paperId: p.id,
        title: p.title,
        pages: mapped,
        maxWaitMs: 20000,
      });
      if (idxRes.status === 'failed' && idxRes.error) {
        throw new GeminiApiError(`File Search indexing failed: ${idxRes.error}`, 502);
      }
    }
  }

  let rawAnswer = '';
  let groundingChunks: Array<{
    retrievedContext?: { text?: string; title?: string; uri?: string };
  }> = [];

  await callModelWithRetryAndFallback(async (modelName) => {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: `Answer this research question using ONLY the indexed paper passages retrieved via File Search. Cite exact page numbers (e.g. [Page 3]) and quote or reference the specific paper titles.

Question: ${params.query}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You are ResearchLens Semantic File Search.
Understand the user's intent contextually—not by exact heading keywords alone:
- Queries about aim/goal/purpose map to Research Objectives ("Aim of this study...", "This work seeks to develop...").
- Queries about method/framework/architecture map to Proposed Approach ("We propose a novel framework...").
- Queries about outcomes/results/takeaways map to Experimental Results & Key Findings ("Experimental findings demonstrate...", "Our findings indicate...").
- Queries about next steps/open work map to Future Scope & Research Gaps ("Further investigation is required...").
Provide a concise, evidence-grounded answer citing [Page N] and never invent findings not retrieved from File Search.`,
        tools: [
          {
            fileSearch: {
              fileSearchStoreNames: [storeName],
              topK: 8,
              ...(params.paperId ? { metadataFilter: `paper_id=${params.paperId}` } : {}),
            },
          },
        ],
      },
    });

    rawAnswer = (response.text || '').trim();
    groundingChunks =
      (response.candidates?.[0]?.groundingMetadata?.groundingChunks as typeof groundingChunks) || [];
    return rawAnswer || 'Search completed.';
  });

  const titleById = new Map(userPapers.map((p) => [p.id, p.title]));
  const matches: SemanticSearchResultValidated['matches'] = [];
  const seenSnippets = new Set<string>();

  for (let i = 0; i < groundingChunks.length; i++) {
    const ctx = groundingChunks[i]?.retrievedContext;
    if (!ctx?.text) continue;
    const rawText = ctx.text;
    const idMatch = rawText.match(/PAPER_ID:\s*(\d+)/i) || (ctx.title || '').match(/Paper #(\d+)/i);
    const resolvedPaperId = idMatch ? Number(idMatch[1]) : params.paperId || null;
    const resolvedTitle =
      (resolvedPaperId && titleById.get(resolvedPaperId)) ||
      (ctx.title ? ctx.title.replace(/\s*\(Paper #\d+\)$/i, '') : null) ||
      userPapers[0]?.title ||
      'Indexed Paper';

    const pageNum = parsePageNumberFromChunk(rawText);
    const cleaned = cleanChunkText(rawText).slice(0, 460);
    if (!cleaned || seenSnippets.has(cleaned.slice(0, 90))) continue;
    seenSnippets.add(cleaned.slice(0, 90));

    matches.push({
      paperId: resolvedPaperId,
      paperTitle: resolvedTitle,
      pageNumber: pageNum,
      supportingText: cleaned,
      confidenceScore: Number(Math.max(0.65, 0.94 - i * 0.04).toFixed(2)),
    });
  }

  return SemanticSearchResultZodSchema.parse({
    query: params.query.trim(),
    answer:
      rawAnswer ||
      'No directly matching passage was found in the indexed documents for that query.',
    storeName,
    matches,
  });
}
