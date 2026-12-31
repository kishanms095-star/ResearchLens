import { extractResearchCharacteristics } from './nlpExtractor.ts';
import { isCharacteristicMissing } from './comparisonEngine.ts';
import type { ExtractedPage } from './pdfExtractor.ts';

export interface AnnotatedBenchmarkItem {
  fieldKey: string;
  expectedPresent: boolean;
  expectedKeywords: string[];
  expectedPage: number | null;
}

export interface EvaluationReport {
  evaluationType: 'Automated Benchmark Run (Ground-Truth Annotated Sample)';
  executedAt: string;
  datasetDescription: string;
  metrics: {
    fieldExtractionPrecision: number;
    fieldExtractionRecall: number;
    fieldExtractionF1: number;
    evidenceCitationPageAccuracy: number;
    evidenceSpanMatchAccuracy: number;
    missingFieldDetectionAccuracy: number;
    manualAnnotationAgreement: number;
  };
  counts: {
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    trueNegativesMissing: number;
    citationCorrect: number;
    citationEvaluated: number;
  };
  fieldBreakdown: Array<{
    fieldKey: string;
    fieldLabel: string;
    expectedPresent: boolean;
    extractedStatus: string;
    extractedPage: number | null;
    expectedPage: number | null;
    matchedExpectation: boolean;
  }>;
}

const BENCHMARK_PAGES: ExtractedPage[] = [
  {
    pageNumber: 1,
    rawText: '',
    cleanedText: [
      'Automated Evidence Traceability in Clinical NLP Surveys',
      'Abstract',
      'The primary objective of this study is to evaluate sentence-level evidence grounding for clinical literature extraction.',
      'However, existing automated summarizers fail to link extracted claims back to exact PDF page numbers.',
      'We address the following research question: RQ1: Can TF-IDF cosine ranking paired with heading rules accurately retrieve verifiable clinical dataset descriptions?',
    ].join('\n'),
    charCount: 410,
    wordCount: 62,
    hasText: true,
  },
  {
    pageNumber: 2,
    rawText: '',
    cleanedText: [
      '2. Methodology and Dataset',
      'We adopt a quantitative experimental design using five-fold cross-validation.',
      'All experiments are evaluated on the MIMIC-III clinical notes corpus consisting of 12,400 de-identified discharge summaries.',
      'We compare Random Forest, BiLSTM, and SciBERT classifiers implemented in Python using Scikit-learn and PyTorch.',
      'Evaluation metrics include macro-F1, precision, recall, and ROC-AUC.',
    ].join('\n'),
    charCount: 420,
    wordCount: 58,
    hasText: true,
  },
  {
    pageNumber: 3,
    rawText: '',
    cleanedText: [
      '3. Experimental Results and Limitations',
      'SciBERT achieved 88.5% macro-F1, outperforming the BiLSTM baseline (81.2% macro-F1).',
      'Our key findings indicate that combining section headings with sentence scoring reduces unsupported extractions.',
      'A key limitation is that the corpus is restricted to English intensive-care notes and does not generalize to outpatient records.',
      'In future work, we plan to extend the evaluation to multilingual clinical repositories.',
    ].join('\n'),
    charCount: 445,
    wordCount: 63,
    hasText: true,
  },
];

// Notice: research_hypothesis is deliberately ABSENT from BENCHMARK_PAGES to test missing-field detection!
const GROUND_TRUTH: AnnotatedBenchmarkItem[] = [
  { fieldKey: 'research_objective', expectedPresent: true, expectedKeywords: ['evaluate', 'evidence'], expectedPage: 1 },
  { fieldKey: 'research_problem', expectedPresent: true, expectedKeywords: ['fail', 'page'], expectedPage: 1 },
  { fieldKey: 'research_questions', expectedPresent: true, expectedKeywords: ['RQ1', 'retrieve'], expectedPage: 1 },
  { fieldKey: 'research_hypothesis', expectedPresent: false, expectedKeywords: [], expectedPage: null },
  { fieldKey: 'research_design', expectedPresent: true, expectedKeywords: ['cross-validation', 'experimental'], expectedPage: 2 },
  { fieldKey: 'dataset_used', expectedPresent: true, expectedKeywords: ['MIMIC-III'], expectedPage: 2 },
  { fieldKey: 'dataset_size', expectedPresent: true, expectedKeywords: ['12,400'], expectedPage: 2 },
  { fieldKey: 'algorithms_models', expectedPresent: true, expectedKeywords: ['SciBERT', 'Random Forest'], expectedPage: 2 },
  { fieldKey: 'tools_technologies', expectedPresent: true, expectedKeywords: ['Python', 'Scikit-learn'], expectedPage: 2 },
  { fieldKey: 'evaluation_metrics', expectedPresent: true, expectedKeywords: ['macro-F1', 'ROC-AUC'], expectedPage: 2 },
  { fieldKey: 'experimental_results', expectedPresent: true, expectedKeywords: ['88.5%'], expectedPage: 3 },
  { fieldKey: 'key_findings', expectedPresent: true, expectedKeywords: ['findings', 'headings'], expectedPage: 3 },
  { fieldKey: 'limitations', expectedPresent: true, expectedKeywords: ['limitation', 'English'], expectedPage: 3 },
  { fieldKey: 'future_directions', expectedPresent: true, expectedKeywords: ['future work', 'multilingual'], expectedPage: 3 },
];

export function runAcademicEvaluationBenchmark(): EvaluationReport {
  const extracted = extractResearchCharacteristics(BENCHMARK_PAGES);

  let tp = 0;
  let fp = 0;
  let fn = 0;
  let tn = 0;
  let citationCorrect = 0;
  let citationEvaluated = 0;
  let spanMatches = 0;
  let agreementMatches = 0;

  const breakdown = GROUND_TRUTH.map((gt) => {
    const pred = extracted.find((e) => e.fieldKey === gt.fieldKey)!;
    const predMissing = isCharacteristicMissing(pred.extractedValue, pred.verificationStatus);
    const predPresent = !predMissing;

    let matched = false;
    if (gt.expectedPresent && predPresent) {
      const combined = `${pred.extractedValue} ${pred.supportingEvidence}`.toLowerCase();
      const kwHit = gt.expectedKeywords.some((kw) => combined.includes(kw.toLowerCase()));
      if (kwHit) {
        tp++;
        matched = true;
        spanMatches++;
        agreementMatches++;
      } else {
        fp++;
      }
      if (gt.expectedPage !== null) {
        citationEvaluated++;
        if (pred.pageNumber === gt.expectedPage) {
          citationCorrect++;
        }
      }
    } else if (!gt.expectedPresent && !predPresent) {
      tn++;
      matched = true;
      agreementMatches++;
    } else if (!gt.expectedPresent && predPresent) {
      fp++;
    } else if (gt.expectedPresent && !predPresent) {
      fn++;
    }

    return {
      fieldKey: gt.fieldKey,
      fieldLabel: pred.fieldLabel,
      expectedPresent: gt.expectedPresent,
      extractedStatus: pred.verificationStatus,
      extractedPage: pred.pageNumber,
      expectedPage: gt.expectedPage,
      matchedExpectation: matched,
    };
  });

  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const expectedMissingTotal = GROUND_TRUTH.filter((g) => !g.expectedPresent).length;

  return {
    evaluationType: 'Automated Benchmark Run (Ground-Truth Annotated Sample)',
    executedAt: new Date().toISOString(),
    datasetDescription:
      '3-page annotated ground-truth evaluation benchmark with 13 present fields and 1 deliberately omitted field (Research Hypothesis).',
    metrics: {
      fieldExtractionPrecision: Number((precision * 100).toFixed(1)),
      fieldExtractionRecall: Number((recall * 100).toFixed(1)),
      fieldExtractionF1: Number((f1 * 100).toFixed(1)),
      evidenceCitationPageAccuracy:
        citationEvaluated > 0 ? Number(((citationCorrect / citationEvaluated) * 100).toFixed(1)) : 0,
      evidenceSpanMatchAccuracy:
        tp + fn > 0 ? Number(((spanMatches / (tp + fn)) * 100).toFixed(1)) : 0,
      missingFieldDetectionAccuracy:
        expectedMissingTotal > 0 ? Number(((tn / expectedMissingTotal) * 100).toFixed(1)) : 100,
      manualAnnotationAgreement: Number(((agreementMatches / GROUND_TRUTH.length) * 100).toFixed(1)),
    },
    counts: {
      truePositives: tp,
      falsePositives: fp,
      falseNegatives: fn,
      trueNegativesMissing: tn,
      citationCorrect,
      citationEvaluated,
    },
    fieldBreakdown: breakdown,
  };
}
