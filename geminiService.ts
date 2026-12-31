import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { ComparisonResult, PaperComparisonInput } from './comparisonEngine.ts';
import type { IdentifiedResearchGap } from './gapAnalyzer.ts';
import {
  RESEARCH_CHARACTERISTICS,
  type ExtractedCharacteristicRecord,
} from './nlpExtractor.ts';
import type { ExtractedPage } from './pdfExtractor.ts';
import {
  ComparisonSynthesisZodSchema,
  PaperExtractionZodSchema,
  ResearchGapListZodSchema,
} from './schemas.ts';

export class GeminiApiError extends Error {
  statusCode: number;

  constructor(message: string, statusCode = 500) {
    super(message);
    this.name = 'GeminiApiError';
    this.statusCode = statusCode;
  }
}

const PRIMARY_MODEL = 'gemini-4-hydrogen';
const FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export function getGeminiApiKey(): string {
  const raw = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  const key = raw.replace(/^['"]|['"]$/g, '').trim();
  if (!key || key === 'MY_GEMINI_API_KEY' || key === 'paste-your-actual-gemini-api-key-here') {
    throw new GeminiApiError(
      'Gemini API key is not configured. Add a valid GEMINI_API_KEY in Settings > Secrets (or in your local .env file, then restart npm run dev).',
      400
    );
  }
  return key;
}

export function createGeminiClient(): GoogleGenAI {
  const apiKey = getGeminiApiKey();
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

function extractCleanUpstreamMessage(rawMsg: string): string {
  const trimmed = rawMsg.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(trimmed) as { error?: { message?: string } };
      if (parsed?.error?.message) return parsed.error.message;
    } catch {
      // Ignore parse failure
    }
  }
  const jsonStart = trimmed.indexOf('{"error"');
  if (jsonStart >= 0) {
    try {
      const parsed = JSON.parse(trimmed.slice(jsonStart)) as { error?: { message?: string } };
      if (parsed?.error?.message) return parsed.error.message;
    } catch {
      // Ignore parse failure
    }
  }
  return trimmed;
}

function classifyGeminiError(err: unknown): GeminiApiError {
  if (err instanceof GeminiApiError) return err;

  const rawMsg = err instanceof Error ? err.message : String(err);
  const cleanMsg = extractCleanUpstreamMessage(rawMsg);
  const statusMatch = rawMsg.match(/\b(400|401|403|404|429|500|502|503|504)\b/);
  const status = statusMatch ? Number(statusMatch[1]) : 502;

  if (status === 403 || /PERMISSION_DENIED/i.test(rawMsg) || status === 401) {
    return new GeminiApiError(
      'Gemini API permission denied (403). Verify your GEMINI_API_KEY in Settings > Secrets (or in your local .env file, then restart npm run dev).',
      403
    );
  }
  if (
    (status === 400 && /API_KEY_INVALID|API key not valid/i.test(rawMsg)) ||
    /API_KEY_INVALID|API key not valid/i.test(rawMsg)
  ) {
    return new GeminiApiError(
      'The configured GEMINI_API_KEY is invalid. Replace it with a valid key from Google AI Studio in Settings > Secrets (or in your local .env file, then restart npm run dev).',
      400
    );
  }
  if (status === 429 || /RESOURCE_EXHAUSTED/i.test(rawMsg)) {
    return new GeminiApiError(
      'Gemini API quota or rate limit exceeded (429). Please wait a moment and try again, or check your key quota in Settings > Secrets.',
      429
    );
  }
  if (status === 404 || /NOT_FOUND/i.test(rawMsg)) {
    return new GeminiApiError(
      `Gemini model was not found or is unavailable for this API key (404): ${cleanMsg}`,
      404
    );
  }
  if (status === 503 || /UNAVAILABLE|high demand/i.test(rawMsg)) {
    return new GeminiApiError(
      'Gemini AI is temporarily experiencing high demand (503). Please wait a few seconds and retry your upload or analysis.',
      503
    );
  }

  return new GeminiApiError(`Gemini analysis request failed: ${cleanMsg}`, status >= 400 ? status : 502);
}

export async function callModelWithRetryAndFallback(
  fn: (modelName: string) => Promise<string | undefined>
): Promise<string | undefined> {
  const modelsToTry = [PRIMARY_MODEL, FALLBACK_MODEL];
  let lastError: GeminiApiError | null = null;

  for (let mIdx = 0; mIdx < modelsToTry.length; mIdx++) {
    const modelName = modelsToTry[mIdx];
    const maxAttempts = mIdx === modelsToTry.length - 1 ? 2 : 1;
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        return await fn(modelName);
      } catch (err) {
        const classified = classifyGeminiError(err);
        lastError = classified;

        if (classified.statusCode === 400 || classified.statusCode === 401 || classified.statusCode === 403) {
          throw classified;
        }

        const retryable =
          classified.statusCode === 503 ||
          classified.statusCode === 429 ||
          classified.statusCode >= 500;

        if (!retryable) {
          break;
        }

        if (attempt < maxAttempts - 1) {
          const jitter = Math.floor(Math.random() * 200);
          const delayMs = 450 + jitter;
          await new Promise((resolve) => setTimeout(resolve, delayMs));
        }
      }
    }
  }

  throw lastError || new GeminiApiError('Gemini analysis failed.', 502);
}

function formatPagesForPrompt(pages: ExtractedPage[], maxChars = 40000): string {
  const blocks = pages
    .filter((p) => p.hasText && p.cleanedText.trim().length > 0)
    .map((p) => `=== PAGE ${p.pageNumber} ===\n${p.cleanedText.trim()}`);

  const full = blocks.join('\n\n');
  if (full.length <= maxChars) return full;

  // Preserve beginning (objectives/problem), middle (methodology/datasets), and end (results/strengths/limitations/future scope)
  const headLen = Math.floor(maxChars * 0.35);
  const midLen = Math.floor(maxChars * 0.35);
  const tailLen = maxChars - headLen - midLen;
  const midStart = Math.max(headLen, Math.floor((full.length - midLen) / 2));

  return [
    full.slice(0, headLen),
    '[... intermediate text condensed ...]',
    full.slice(midStart, midStart + midLen),
    '[... intermediate text condensed ...]',
    full.slice(-tailLen),
  ].join('\n\n');
}

function parseJsonRaw(raw: string | undefined): unknown {
  if (!raw) throw new GeminiApiError('Gemini returned an empty structured response.', 502);
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/i, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    throw new GeminiApiError('Gemini structured JSON output could not be parsed cleanly.', 502);
  }
}

export interface PaperMetadataResult {
  title: string;
  authors: string;
  publicationYear: number | null;
  abstract: string;
  needsReview: boolean;
}

export async function extractPaperWithGemini(
  pages: ExtractedPage[],
  fallbackMeta: PaperMetadataResult
): Promise<{
  metadata: PaperMetadataResult;
  characteristics: ExtractedCharacteristicRecord[];
}> {
  const ai = createGeminiClient();
  const docText = formatPagesForPrompt(pages);

  if (!docText) {
    return {
      metadata: fallbackMeta,
      characteristics: RESEARCH_CHARACTERISTICS.map((spec) => ({
        fieldKey: spec.key,
        fieldLabel: spec.label,
        extractedValue: 'Could not be reliably extracted. Manual verification required.',
        supportingEvidence: '',
        pageNumber: null,
        sectionHeading: null,
        extractionMethod: 'not_found',
        isInferred: false,
        verificationStatus: 'Not Found',
        confidenceScore: 0,
      })),
    };
  }

  const fieldDefinitions = RESEARCH_CHARACTERISTICS.map(
    (s) => `- ${s.key} (${s.label})`
  ).join('\n');

  const responseText = await callModelWithRetryAndFallback(async (modelName) => {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: `Analyze this research paper ("${fallbackMeta.title}") and return:
1. Verified bibliographic metadata (title, authors, publicationYear, abstract).
2. All ${RESEARCH_CHARACTERISTICS.length} structured research characteristics listed below.

CHARACTERISTIC KEYS:
${fieldDefinitions}

PAPER TEXT BY PAGE:
${docText}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You are ResearchLens, an evidence-grounded academic paper analyzer.
CRITICAL CONTEXTUAL UNDERSTANDING RULES:
- Understand research meaning by semantic context, NOT only predefined section headings! Even if a paper lacks explicit headings like "Objectives", "Methodology", "Strengths", or "Future Work", recognize rhetorical cues anywhere in the text:
  • "Aim of this study is to investigate...", "This work seeks to develop...", "We investigate..." -> research_objective
  • "We propose a novel framework...", "Our architecture integrates...", "We employ..." -> research_methodology
  • "Experimental findings demonstrate...", "Achieves X% accuracy..." -> experimental_results
  • "Our findings indicate...", "These observations reveal..." -> key_findings
  • Advantages, strong generalization, interpretability, computational efficiency -> strengths
  • Drawbacks, small sample, domain scope constraints -> limitations
  • "Further investigation is required...", "In future work...", open research gaps -> future_directions

Return verified metadata and all ${RESEARCH_CHARACTERISTICS.length} characteristic keys:
- Metadata: Extract title, comma-separated authors (empty string if absent), 4-digit publicationYear (0 if absent), and abstract (empty string if absent).
- Characteristics: For each key:
  1. extractedValue: write 1–2 clear, complete academic synthesis sentences stating the finding directly (for example: "The primary objective of this research is to investigate...", "The proposed methodology integrates...", "The key findings indicate..."). Do not repeat the field title or leave sentence fragments.
  2. supportingEvidence: extract an EXACT verbatim quote from the paper text (1–2 sentences) that substantiates extractedValue (or empty string if Not Found).
  3. pageNumber: exact integer page number from === PAGE N === where the supporting evidence appears (or 0 if Not Found).
  4. sectionHeading: actual section heading or contextual section name from the paper (e.g., "Abstract", "Introduction", "Methodology", "Experimental Results", "Discussion", "Conclusion"; empty string if unknown).
  5. verificationStatus: "Supported" if explicitly backed by verbatim text, "Needs Review" if partially implied, or "Not Found" if absent ("Not explicitly reported in the paper.").
  6. confidenceScore: calibrated number between 0.0 and 1.0 reflecting evidence grounding strength.
  7. Never fabricate numbers, datasets, models, or citations not in the paper.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            metadata: {
              type: Type.OBJECT,
              properties: {
                title: { type: Type.STRING },
                authors: { type: Type.STRING },
                publicationYear: { type: Type.INTEGER },
                abstract: { type: Type.STRING },
              },
              required: ['title', 'authors', 'publicationYear', 'abstract'],
            },
            characteristics: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  fieldKey: { type: Type.STRING },
                  extractedValue: { type: Type.STRING },
                  supportingEvidence: { type: Type.STRING },
                  pageNumber: { type: Type.INTEGER },
                  sectionHeading: { type: Type.STRING },
                  verificationStatus: {
                    type: Type.STRING,
                    enum: ['Supported', 'Needs Review', 'Not Found'],
                  },
                  confidenceScore: { type: Type.NUMBER },
                },
                required: [
                  'fieldKey',
                  'extractedValue',
                  'supportingEvidence',
                  'pageNumber',
                  'sectionHeading',
                  'verificationStatus',
                  'confidenceScore',
                ],
              },
            },
          },
          required: ['metadata', 'characteristics'],
        },
      },
    });
    return response.text;
  });

  const validated = PaperExtractionZodSchema.safeParse(parseJsonRaw(responseText));
  if (!validated.success) {
    throw new GeminiApiError(
      `Structured extraction schema validation failed: ${validated.error.issues[0]?.message || 'Invalid JSON structure'}`,
      502
    );
  }

  const parsed = validated.data;
  const meta = parsed.metadata;
  const cleanTitle = meta.title.trim() || fallbackMeta.title;
  const cleanAuthors = meta.authors.trim() || fallbackMeta.authors;
  const cleanYear =
    meta.publicationYear >= 1950 && meta.publicationYear <= 2035
      ? meta.publicationYear
      : fallbackMeta.publicationYear;
  const cleanAbstract = meta.abstract.trim() || fallbackMeta.abstract;

  const refinedMeta: PaperMetadataResult = {
    title: cleanTitle,
    authors: cleanAuthors,
    publicationYear: cleanYear,
    abstract: cleanAbstract,
    needsReview:
      !cleanAuthors ||
      cleanAuthors.startsWith('Not explicitly identified') ||
      !cleanYear ||
      !cleanAbstract ||
      cleanAbstract.startsWith('Abstract not automatically isolated'),
  };

  const byKey = new Map(parsed.characteristics.map((it) => [it.fieldKey, it]));

  const characteristics: ExtractedCharacteristicRecord[] = RESEARCH_CHARACTERISTICS.map((spec) => {
    const hit = byKey.get(spec.key);
    if (!hit || hit.verificationStatus === 'Not Found' || !hit.extractedValue.trim()) {
      return {
        fieldKey: spec.key,
        fieldLabel: spec.label,
        extractedValue: 'Not explicitly reported in the paper.',
        supportingEvidence: '',
        pageNumber: null,
        sectionHeading: null,
        extractionMethod: 'not_found',
        isInferred: false,
        verificationStatus: 'Not Found',
        confidenceScore: 0,
      };
    }

    const validPage =
      hit.pageNumber >= 1 && hit.pageNumber <= pages.length ? hit.pageNumber : null;

    const isInferred = hit.verificationStatus === 'Needs Review';
    const score = Math.max(0, Math.min(0.99, Number(hit.confidenceScore || (isInferred ? 0.68 : 0.92))));

    return {
      fieldKey: spec.key,
      fieldLabel: spec.label,
      extractedValue: hit.extractedValue.trim(),
      supportingEvidence: hit.supportingEvidence.trim(),
      pageNumber: validPage,
      sectionHeading: hit.sectionHeading.trim() || null,
      extractionMethod: 'gemini_ai',
      isInferred,
      verificationStatus: hit.verificationStatus,
      confidenceScore: Number(score.toFixed(3)),
    };
  });

  return { metadata: refinedMeta, characteristics };
}

export async function extractCharacteristicsWithGemini(
  pages: ExtractedPage[],
  paperTitle?: string
): Promise<ExtractedCharacteristicRecord[]> {
  const res = await extractPaperWithGemini(pages, {
    title: paperTitle || 'Research Paper',
    authors: '',
    publicationYear: null,
    abstract: '',
    needsReview: false,
  });
  return res.characteristics;
}

export async function synthesizeComparisonWithGemini(
  papers: PaperComparisonInput[],
  baseResult: ComparisonResult
): Promise<ComparisonResult> {
  const ai = createGeminiClient();

  const matrixContext = baseResult.rows.map((row) => ({
    fieldKey: row.fieldKey,
    fieldLabel: row.fieldLabel,
    fieldSimilarityScore: row.fieldSimilarityScore,
    missingPapers: row.missingPapers,
    entries: row.cells.map((c) => ({
      paperTitle: c.paperTitle,
      isMissing: c.isMissing,
      pageNumber: c.pageNumber,
      confidenceScore: c.confidenceScore,
      extractedValue: c.extractedValue,
      supportingEvidence: c.supportingEvidence,
    })),
  }));

  const responseText = await callModelWithRetryAndFallback(async (modelName) => {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: `Synthesize a rigorous, evidence-grounded comparative analysis across these ${papers.length} research papers.

PAPERS:
${papers.map((p) => `- [ID ${p.id}] ${p.title} (${p.publicationYear ?? 'Year N/A'})`).join('\n')}

EXTRACTED CHARACTERISTIC MATRIX:
${JSON.stringify(matrixContext, null, 2)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You are an academic literature synthesis expert.
Produce:
1. executiveSummary: a crisp 2-3 sentence high-level synthesis comparing the papers overall.
2. commonLimitations: 1-4 clusters identifying shared limitations, constraints, or threats to validity across >= 2 papers (each with title, description, affectedPapers, and evidenceQuotes citing page numbers when present).
3. rowSyntheses: for each characteristic row:
   - similarities: 1-2 clear statements explaining substantive methodological, dataset, or conceptual commonalities ONLY among papers where isMissing is false.
   - differences: 1-3 concrete contrasts highlighting how reporting papers differ in methods, scale, metrics, strengths, or findings. Never treat a missing paper (isMissing: true) as a methodological difference.
   - conflictingFindings: direct empirical or conceptual contradictions between reporting papers (empty array if none).`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            executiveSummary: { type: Type.STRING },
            commonLimitations: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  title: { type: Type.STRING },
                  description: { type: Type.STRING },
                  affectedPapers: { type: Type.ARRAY, items: { type: Type.STRING } },
                  evidenceQuotes: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['title', 'description', 'affectedPapers', 'evidenceQuotes'],
              },
            },
            rowSyntheses: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  fieldKey: { type: Type.STRING },
                  similarities: { type: Type.ARRAY, items: { type: Type.STRING } },
                  differences: { type: Type.ARRAY, items: { type: Type.STRING } },
                  conflictingFindings: { type: Type.ARRAY, items: { type: Type.STRING } },
                },
                required: ['fieldKey', 'similarities', 'differences', 'conflictingFindings'],
              },
            },
          },
          required: ['executiveSummary', 'commonLimitations', 'rowSyntheses'],
        },
      },
    });
    return response.text;
  });

  const validated = ComparisonSynthesisZodSchema.safeParse(parseJsonRaw(responseText));
  if (!validated.success) {
    throw new GeminiApiError(
      `Comparison synthesis validation failed: ${validated.error.issues[0]?.message || 'Invalid JSON structure'}`,
      502
    );
  }

  const parsed = validated.data;
  const synthMap = new Map(parsed.rowSyntheses.map((r) => [r.fieldKey, r]));

  let fieldsWithSharedThemes = 0;
  let fieldsWithDifferences = 0;
  let fieldsWithMissingData = 0;
  let potentialConflictsCount = 0;

  const enhancedRows = baseResult.rows.map((row) => {
    const synth = synthMap.get(row.fieldKey);
    const presentCount = row.cells.filter((c) => !c.isMissing).length;

    const similarities =
      presentCount >= 2 && synth?.similarities?.length
        ? synth.similarities
        : row.similarities;
    const differences =
      presentCount >= 2 && synth?.differences?.length
        ? synth.differences
        : row.differences;
    const conflictingFindings =
      synth?.conflictingFindings && synth.conflictingFindings.length > 0
        ? synth.conflictingFindings
        : row.conflictingFindings;

    if (presentCount >= 2 && similarities.length > 0) fieldsWithSharedThemes++;
    if (differences.length > 0) fieldsWithDifferences++;
    if (row.missingPapers.length > 0) fieldsWithMissingData++;
    potentialConflictsCount += conflictingFindings.length;

    return {
      ...row,
      similarities,
      differences,
      conflictingFindings,
    };
  });

  const executive = parsed.executiveSummary.trim();
  const combinedExplanation = executive
    ? `${executive} — Quantitative scores below reflect TF-IDF cosine similarity (0–100%) measuring lexical overlap alongside Gemini semantic synthesis.`
    : baseResult.similarityExplanation;

  return {
    ...baseResult,
    similarityExplanation: combinedExplanation,
    commonLimitations:
      parsed.commonLimitations.length > 0
        ? parsed.commonLimitations
        : baseResult.commonLimitations,
    rows: enhancedRows,
    summary: {
      totalSelectedFields: enhancedRows.length,
      fieldsWithSharedThemes,
      fieldsWithDifferences,
      fieldsWithMissingData,
      potentialConflictsCount,
    },
  };
}

export async function analyzeGapsWithGemini(
  papers: PaperComparisonInput[]
): Promise<IdentifiedResearchGap[]> {
  const ai = createGeminiClient();

  const paperSummaries = papers.map((p) => ({
    paperId: p.id,
    paperTitle: p.title,
    characteristics: p.characteristics
      .filter((c) => c.verificationStatus !== 'Not Found')
      .map((c) => ({
        fieldKey: c.fieldKey,
        fieldLabel: c.fieldLabel,
        extractedValue: c.extractedValue,
        supportingEvidence: c.supportingEvidence,
        pageNumber: c.pageNumber,
        sectionHeading: c.sectionHeading,
        confidenceScore: c.confidenceScore,
      })),
  }));

  const responseText = await callModelWithRetryAndFallback(async (modelName) => {
    const response = await ai.models.generateContent({
      model: modelName,
      contents: `Identify grounded research gaps, recurring limitations, cross-study methodological gaps, and areas needing further literature review across these ${papers.length} papers.

PAPER EVIDENCE DATA:
${JSON.stringify(paperSummaries, null, 2)}`,
      config: {
        thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        systemInstruction: `You are an academic research gap analyst.
Produce 4 to 8 well-structured research gap observations categorized strictly as:
- "explicit": Gaps or future research directions explicitly stated by the authors (ground in future_directions / limitations / contextual cues like "Further investigation is required").
- "recurring_limitation": Limitations or constraints shared by >= 2 papers.
- "inferred": Cross-paper methodological, dataset, or evaluation gaps inferred from comparing the papers (requiresVerification: true).
- "needs_literature_review": Areas where some papers omit key reporting so broader literature review is warranted rather than assuming a field gap.

Every gap MUST include a calibrated confidenceScore (0.0 to 1.0) and evidence items referencing an actual paperId and paperTitle from the input, with its real pageNumber (or 0 if absent), sectionHeading, and verbatim quote.`,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              gapType: {
                type: Type.STRING,
                enum: ['explicit', 'recurring_limitation', 'inferred', 'needs_literature_review'],
              },
              title: { type: Type.STRING },
              description: { type: Type.STRING },
              supportingPapers: { type: Type.ARRAY, items: { type: Type.STRING } },
              requiresVerification: { type: Type.BOOLEAN },
              confidenceScore: { type: Type.NUMBER },
              evidence: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    paperId: { type: Type.INTEGER },
                    paperTitle: { type: Type.STRING },
                    pageNumber: { type: Type.INTEGER },
                    sectionHeading: { type: Type.STRING },
                    quote: { type: Type.STRING },
                  },
                  required: ['paperId', 'paperTitle', 'pageNumber', 'sectionHeading', 'quote'],
                },
              },
            },
            required: [
              'gapType',
              'title',
              'description',
              'supportingPapers',
              'requiresVerification',
              'confidenceScore',
              'evidence',
            ],
          },
        },
      },
    });
    return response.text;
  });

  const validated = ResearchGapListZodSchema.safeParse(parseJsonRaw(responseText));
  if (!validated.success) {
    throw new GeminiApiError(
      `Research gap schema validation failed: ${validated.error.issues[0]?.message || 'Invalid JSON structure'}`,
      502
    );
  }

  const parsed = validated.data;
  const validPaperIds = new Set(papers.map((p) => p.id));

  return parsed
    .filter((g) => g.title && g.description)
    .map((g) => ({
      gapType: g.gapType,
      title: g.title.trim(),
      description: g.description.trim(),
      supportingPapers: g.supportingPapers,
      requiresVerification:
        g.gapType === 'inferred' || g.gapType === 'needs_literature_review'
          ? true
          : Boolean(g.requiresVerification),
      confidenceScore: Number(Math.max(0, Math.min(0.99, g.confidenceScore)).toFixed(3)),
      evidence: g.evidence
        .filter((ev) => validPaperIds.has(ev.paperId))
        .map((ev) => ({
          paperId: ev.paperId,
          paperTitle: ev.paperTitle,
          pageNumber: ev.pageNumber > 0 ? ev.pageNumber : null,
          sectionHeading: ev.sectionHeading.trim() || null,
          quote: ev.quote.trim() || 'Referenced from extracted paper evidence.',
        })),
    }));
}
