import { RESEARCH_CHARACTERISTICS, TfidfModel, tokenizeForNlp } from './nlpExtractor.ts';

export interface PaperComparisonInput {
  id: number;
  title: string;
  authors: string;
  publicationYear: number | null;
  fullText: string;
  characteristics: Array<{
    fieldKey: string;
    fieldLabel: string;
    extractedValue: string;
    supportingEvidence: string;
    pageNumber: number | null;
    sectionHeading: string | null;
    extractionMethod: string;
    isInferred: boolean;
    verificationStatus: string;
    confidenceScore?: number;
  }>;
}

export interface ComparisonCell {
  paperId: number;
  paperTitle: string;
  extractedValue: string;
  supportingEvidence: string;
  pageNumber: number | null;
  sectionHeading: string | null;
  extractionMethod: string;
  isInferred: boolean;
  verificationStatus: string;
  confidenceScore: number;
  isMissing: boolean;
}

export interface CommonLimitationCluster {
  title: string;
  description: string;
  affectedPapers: string[];
  evidenceQuotes: string[];
}

export interface ComparisonRow {
  fieldKey: string;
  fieldLabel: string;
  cells: ComparisonCell[];
  similarities: string[];
  differences: string[];
  missingPapers: string[];
  conflictingFindings: string[];
  fieldSimilarityScore: number | null;
}

export interface PairwiseSimilarity {
  paperAId: number;
  paperATitle: string;
  paperBId: number;
  paperBTitle: string;
  cosineSimilarityPercent: number;
  sharedKeyTerms: string[];
}

export interface ComparisonResult {
  similarityExplanation: string;
  pairwiseSimilarities: PairwiseSimilarity[];
  commonLimitations: CommonLimitationCluster[];
  rows: ComparisonRow[];
  summary: {
    totalSelectedFields: number;
    fieldsWithSharedThemes: number;
    fieldsWithDifferences: number;
    fieldsWithMissingData: number;
    potentialConflictsCount: number;
  };
}

export function isCharacteristicMissing(value: string, status: string): boolean {
  if (status === 'Not Found') return true;
  const lower = value.toLowerCase();
  return (
    lower.includes('not explicitly reported in the paper') ||
    lower.includes('could not be reliably extracted')
  );
}

function extractKeyTerms(tokens: string[], limit = 8): string[] {
  const freq = new Map<string, number>();
  for (const t of tokens) {
    freq.set(t, (freq.get(t) || 0) + 1);
  }
  return [...freq.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([term]) => term);
}

function detectPotentialConflict(values: Array<{ title: string; text: string }>): string[] {
  const conflicts: string[] = [];
  if (values.length < 2) return conflicts;

  const positivePatterns = /\b(outperforms|improves|higher accuracy|significant gain|effective|superior)\b/i;
  const negativePatterns = /\b(underperforms|degrades|no significant|lower accuracy|fails to|ineffective|does not improve)\b/i;

  const positives = values.filter((v) => positivePatterns.test(v.text));
  const negatives = values.filter((v) => negativePatterns.test(v.text));

  if (positives.length > 0 && negatives.length > 0) {
    conflicts.push(
      `Divergent outcome framing detected between "${positives[0].title}" (reports positive performance/gain) and "${negatives[0].title}" (reports limitations/lack of gain). Verify source passages directly.`
    );
  }
  return conflicts;
}

export function runPaperComparison(
  papers: PaperComparisonInput[],
  selectedFieldKeys: string[]
): ComparisonResult {
  const orderedSpecs = RESEARCH_CHARACTERISTICS.filter((spec) =>
    selectedFieldKeys.includes(spec.key)
  );

  // Compute full-document TF-IDF cosine similarity between selected papers
  const docTokens = papers.map((p) => tokenizeForNlp(p.fullText));
  const docTfidf = new TfidfModel(docTokens);
  const docVectors = docTokens.map((t) => docTfidf.vectorize(t));

  const pairwiseSimilarities: PairwiseSimilarity[] = [];
  for (let i = 0; i < papers.length; i++) {
    const termsA = new Set(docTokens[i]);
    for (let j = i + 1; j < papers.length; j++) {
      const sim = docTfidf.cosine(docVectors[i], docVectors[j]);
      const shared = docTokens[j].filter((t) => termsA.has(t));
      const topShared = extractKeyTerms(shared, 6);
      pairwiseSimilarities.push({
        paperAId: papers[i].id,
        paperATitle: papers[i].title,
        paperBId: papers[j].id,
        paperBTitle: papers[j].title,
        cosineSimilarityPercent: Number((sim * 100).toFixed(1)),
        sharedKeyTerms: topShared,
      });
    }
  }

  let fieldsWithSharedThemes = 0;
  let fieldsWithDifferences = 0;
  let fieldsWithMissingData = 0;
  let potentialConflictsCount = 0;

  const rows: ComparisonRow[] = orderedSpecs.map((spec) => {
    const cells: ComparisonCell[] = papers.map((paper) => {
      const found = paper.characteristics.find((c) => c.fieldKey === spec.key);
      if (!found) {
        return {
          paperId: paper.id,
          paperTitle: paper.title,
          extractedValue: 'Not explicitly reported in the paper.',
          supportingEvidence: '',
          pageNumber: null,
          sectionHeading: null,
          extractionMethod: 'not_found',
          isInferred: false,
          verificationStatus: 'Not Found',
          confidenceScore: 0,
          isMissing: true,
        };
      }
      const missing = isCharacteristicMissing(found.extractedValue, found.verificationStatus);
      return {
        paperId: paper.id,
        paperTitle: paper.title,
        extractedValue: found.extractedValue,
        supportingEvidence: found.supportingEvidence,
        pageNumber: found.pageNumber,
        sectionHeading: found.sectionHeading,
        extractionMethod: found.extractionMethod,
        isInferred: found.isInferred,
        verificationStatus: found.verificationStatus,
        confidenceScore: typeof found.confidenceScore === 'number' ? found.confidenceScore : (missing ? 0 : 0.85),
        isMissing: missing,
      };
    });

    const presentCells = cells.filter((c) => !c.isMissing);
    const missingPapers = cells.filter((c) => c.isMissing).map((c) => c.paperTitle);

    const similarities: string[] = [];
    const differences: string[] = [];
    let fieldSimilarityScore: number | null = null;

    if (presentCells.length >= 2) {
      const cellTokens = presentCells.map((c) =>
        tokenizeForNlp(c.extractedValue.replace(/\[Inferred[^\]]*\]\s*/g, ''))
      );
      const cellTfidf = new TfidfModel(cellTokens);
      const cellVecs = cellTokens.map((t) => cellTfidf.vectorize(t));

      let sumSim = 0;
      let pairCount = 0;
      const sharedTermsPool: string[] = [];
      for (let i = 0; i < presentCells.length; i++) {
        const setA = new Set(cellTokens[i]);
        for (let j = i + 1; j < presentCells.length; j++) {
          sumSim += cellTfidf.cosine(cellVecs[i], cellVecs[j]);
          pairCount++;
          for (const t of cellTokens[j]) {
            if (setA.has(t)) sharedTermsPool.push(t);
          }
        }
      }
      const avgSim = pairCount > 0 ? sumSim / pairCount : 0;
      fieldSimilarityScore = Number((avgSim * 100).toFixed(1));

      const commonTerms = extractKeyTerms(sharedTermsPool, 5);
      if (commonTerms.length > 0 && avgSim >= 0.12) {
        similarities.push(
          `Shared conceptual/terminological overlap (${fieldSimilarityScore}% average TF-IDF cosine similarity) around: ${commonTerms.join(', ')}.`
        );
      } else {
        similarities.push(
          `Minimal lexical overlap (${fieldSimilarityScore}% average cosine similarity) among reporting papers.`
        );
      }

      // Identify distinct emphasis per paper without treating missing papers as differences
      for (let i = 0; i < presentCells.length; i++) {
        const otherSet = new Set<string>();
        for (let j = 0; j < presentCells.length; j++) {
          if (i !== j) cellTokens[j].forEach((t) => otherSet.add(t));
        }
        const uniqueTerms = extractKeyTerms(
          cellTokens[i].filter((t) => !otherSet.has(t)),
          4
        );
        if (uniqueTerms.length > 0) {
          differences.push(
            `${presentCells[i].paperTitle} uniquely emphasizes: ${uniqueTerms.join(', ')}.`
          );
        }
      }
    } else if (presentCells.length === 1) {
      similarities.push(
        `Only "${presentCells[0].paperTitle}" reports this characteristic; cross-paper similarity cannot be established.`
      );
    } else {
      similarities.push('No selected paper explicitly reported this characteristic.');
    }

    const conflictingFindings =
      spec.key === 'experimental_results' || spec.key === 'key_findings'
        ? detectPotentialConflict(
            presentCells.map((c) => ({ title: c.paperTitle, text: c.extractedValue }))
          )
        : [];

    if (commonHasOverlap(similarities)) fieldsWithSharedThemes++;
    if (differences.length > 0) fieldsWithDifferences++;
    if (missingPapers.length > 0) fieldsWithMissingData++;
    potentialConflictsCount += conflictingFindings.length;

    return {
      fieldKey: spec.key,
      fieldLabel: spec.label,
      cells,
      similarities,
      differences,
      missingPapers,
      conflictingFindings,
      fieldSimilarityScore,
    };
  });

  // Extract baseline common limitations across papers
  const commonLimitations: CommonLimitationCluster[] = [];
  const limEntries = papers
    .map((p) => ({
      paper: p,
      lim: p.characteristics.find((c) => c.fieldKey === 'limitations'),
    }))
    .filter(
      (item): item is { paper: PaperComparisonInput; lim: NonNullable<typeof item.lim> } =>
        Boolean(item.lim) && !isCharacteristicMissing(item.lim!.extractedValue, item.lim!.verificationStatus)
    );
  if (limEntries.length >= 2) {
    commonLimitations.push({
      title: 'Shared Study Constraints Across Compared Papers',
      description: `${limEntries.length} of ${papers.length} papers report methodological, dataset, or scope limitations.`,
      affectedPapers: limEntries.map((e) => e.paper.title),
      evidenceQuotes: limEntries.map(
        (e) => `${e.paper.title}${e.lim.pageNumber ? ` (p. ${e.lim.pageNumber})` : ''}: ${e.lim.supportingEvidence || e.lim.extractedValue}`
      ),
    });
  }

  return {
    similarityExplanation:
      'Similarity scores represent TF-IDF cosine similarity (0–100%) measuring lexical and topical overlap between extracted texts. A higher percentage indicates shared terminology or domain focus — it is NOT a measure of research quality, novelty, or scientific validity.',
    pairwiseSimilarities,
    commonLimitations,
    rows,
    summary: {
      totalSelectedFields: orderedSpecs.length,
      fieldsWithSharedThemes,
      fieldsWithDifferences,
      fieldsWithMissingData,
      potentialConflictsCount,
    },
  };
}

function commonHasOverlap(similarities: string[]): boolean {
  return similarities.some((s) => s.startsWith('Shared conceptual'));
}
