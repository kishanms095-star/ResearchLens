import { tokenizeForNlp } from './nlpExtractor.ts';
import type { PaperComparisonInput } from './comparisonEngine.ts';
import { isCharacteristicMissing } from './comparisonEngine.ts';

export interface GapEvidenceRef {
  paperId: number;
  paperTitle: string;
  pageNumber: number | null;
  sectionHeading: string | null;
  quote: string;
}

export interface IdentifiedResearchGap {
  gapType: 'explicit' | 'recurring_limitation' | 'inferred' | 'needs_literature_review';
  title: string;
  description: string;
  supportingPapers: string[];
  evidence: GapEvidenceRef[];
  requiresVerification: boolean;
  confidenceScore?: number;
}

function findChar(paper: PaperComparisonInput, key: string) {
  return paper.characteristics.find((c) => c.fieldKey === key);
}

export function analyzeResearchGaps(papers: PaperComparisonInput[]): IdentifiedResearchGap[] {
  const gaps: IdentifiedResearchGap[] = [];

  // 1. Explicitly Stated Gaps / Future Research Directions directly grounded in the papers
  for (const paper of papers) {
    const futureChar = findChar(paper, 'future_directions');
    if (futureChar && !isCharacteristicMissing(futureChar.extractedValue, futureChar.verificationStatus)) {
      gaps.push({
        gapType: 'explicit',
        title: `Explicitly Stated Future Direction in "${paper.title}"`,
        description: `The authors explicitly identify an open research direction: ${futureChar.extractedValue.replace(/\[Inferred[^\]]*\]\s*/g, '')}`,
        supportingPapers: [paper.title],
        evidence: [
          {
            paperId: paper.id,
            paperTitle: paper.title,
            pageNumber: futureChar.pageNumber,
            sectionHeading: futureChar.sectionHeading,
            quote: futureChar.supportingEvidence || futureChar.extractedValue,
          },
        ],
        requiresVerification: futureChar.isInferred,
      });
    }
  }

  // 2. Recurring Limitations across >= 2 papers (matched by shared limitation concepts)
  const limitationEntries = papers
    .map((p) => ({ paper: p, char: findChar(p, 'limitations') }))
    .filter(
      (item): item is { paper: PaperComparisonInput; char: NonNullable<typeof item.char> } =>
        Boolean(item.char) &&
        !isCharacteristicMissing(item.char!.extractedValue, item.char!.verificationStatus)
    );

  if (limitationEntries.length >= 2) {
    const themeClusters: Array<{
      themeLabel: string;
      keywords: RegExp;
    }> = [
      {
        themeLabel: 'Generalizability & Domain / Dataset Scope Constraints',
        keywords: /\b(generaliz|domain|single dataset|small sample|limited data|restricted to|cross-domain|external validity)\b/i,
      },
      {
        themeLabel: 'Computational Cost, Latency, or Scalability Constraints',
        keywords: /\b(computational|latency|memory|scalab|runtime|expensive|resource|training time|gpu)\b/i,
      },
      {
        themeLabel: 'Annotation Quality, Bias, or Noise Sensitivity',
        keywords: /\b(noise|bias|annotat|label|subjective|manual|ambiguity|ocr|formatting)\b/i,
      },
    ];

    let clusteredAny = false;
    for (const cluster of themeClusters) {
      const matched = limitationEntries.filter((e) =>
        cluster.keywords.test(`${e.char.extractedValue} ${e.char.supportingEvidence}`)
      );
      if (matched.length >= 2) {
        clusteredAny = true;
        gaps.push({
          gapType: 'recurring_limitation',
          title: `Recurring Limitation: ${cluster.themeLabel}`,
          description: `${matched.length} of ${papers.length} compared papers explicitly report constraints related to ${cluster.themeLabel.toLowerCase()}.`,
          supportingPapers: matched.map((m) => m.paper.title),
          evidence: matched.map((m) => ({
            paperId: m.paper.id,
            paperTitle: m.paper.title,
            pageNumber: m.char.pageNumber,
            sectionHeading: m.char.sectionHeading,
            quote: m.char.supportingEvidence || m.char.extractedValue,
          })),
          requiresVerification: true,
        });
      }
    }

    if (!clusteredAny) {
      gaps.push({
        gapType: 'recurring_limitation',
        title: 'Multiple Reported Limitations Across Selected Studies',
        description: `${limitationEntries.length} selected papers document distinct methodological or experimental limitations that merit combined mitigation in future work.`,
        supportingPapers: limitationEntries.map((m) => m.paper.title),
        evidence: limitationEntries.map((m) => ({
          paperId: m.paper.id,
          paperTitle: m.paper.title,
          pageNumber: m.char.pageNumber,
          sectionHeading: m.char.sectionHeading,
          quote: m.char.supportingEvidence || m.char.extractedValue,
        })),
        requiresVerification: true,
      });
    }
  }

  // 3. Inferred Pattern Gaps (strictly labeled as suggestions requiring human verification)
  // 3a. Evaluation metric divergence across papers
  const metricEntries = papers
    .map((p) => ({ paper: p, char: findChar(p, 'evaluation_metrics') }))
    .filter(
      (item): item is { paper: PaperComparisonInput; char: NonNullable<typeof item.char> } =>
        Boolean(item.char) &&
        !isCharacteristicMissing(item.char!.extractedValue, item.char!.verificationStatus)
    );

  if (metricEntries.length >= 2) {
    const tokenSets = metricEntries.map((m) => new Set(tokenizeForNlp(m.char.extractedValue)));
    const first = tokenSets[0];
    const commonMetrics = [...first].filter((t) => tokenSets.every((s) => s.has(t)));
    if (commonMetrics.length <= 1) {
      gaps.push({
        gapType: 'inferred',
        title: 'Inferred Gap (Needs Verification): Non-Standardized Evaluation Metrics',
        description:
          'Automatically inferred suggestion requiring human verification: The compared papers report largely disjoint evaluation metrics, which limits direct quantitative benchmarking across studies.',
        supportingPapers: metricEntries.map((m) => m.paper.title),
        evidence: metricEntries.map((m) => ({
          paperId: m.paper.id,
          paperTitle: m.paper.title,
          pageNumber: m.char.pageNumber,
          sectionHeading: m.char.sectionHeading,
          quote: m.char.supportingEvidence || m.char.extractedValue,
        })),
        requiresVerification: true,
      });
    }
  }

  // 3b. Dataset overlap vs single-dataset dependency
  const datasetEntries = papers
    .map((p) => ({ paper: p, char: findChar(p, 'dataset_used') }))
    .filter(
      (item): item is { paper: PaperComparisonInput; char: NonNullable<typeof item.char> } =>
        Boolean(item.char) &&
        !isCharacteristicMissing(item.char!.extractedValue, item.char!.verificationStatus)
    );
  if (datasetEntries.length >= 2) {
    gaps.push({
      gapType: 'inferred',
      title: 'Inferred Observation (Needs Verification): Cross-Benchmark Validation Opportunity',
      description:
        'Automatically inferred suggestion requiring human verification: Evaluate whether the algorithms reported in each paper have been tested on the datasets introduced by the other compared papers.',
      supportingPapers: datasetEntries.map((d) => d.paper.title),
      evidence: datasetEntries.map((d) => ({
        paperId: d.paper.id,
        paperTitle: d.paper.title,
        pageNumber: d.char.pageNumber,
        sectionHeading: d.char.sectionHeading,
        quote: d.char.supportingEvidence || d.char.extractedValue,
      })),
      requiresVerification: true,
    });
  }

  // 4. Area Requiring Further Literature Review (NOT falsely claiming a gap merely from omission)
  const keyChecks = [
    { key: 'research_hypothesis', label: 'Formal Research Hypotheses' },
    { key: 'limitations', label: 'Explicit Limitation Disclosures' },
    { key: 'dataset_size', label: 'Dataset Size Specifications' },
  ];

  for (const check of keyChecks) {
    const missingPapers = papers.filter((p) => {
      const ch = findChar(p, check.key);
      return !ch || isCharacteristicMissing(ch.extractedValue, ch.verificationStatus);
    });
    if (missingPapers.length >= 1 && missingPapers.length < papers.length) {
      gaps.push({
        gapType: 'needs_literature_review',
        title: `Requires Literature Review: Partial Reporting of ${check.label}`,
        description: `${missingPapers.length} of ${papers.length} papers did not yield an explicit "${check.label}" entry. Absence in a single paper does not prove a field-wide research gap; manual PDF review and broader literature search are recommended.`,
        supportingPapers: missingPapers.map((p) => p.title),
        evidence: missingPapers.map((p) => ({
          paperId: p.id,
          paperTitle: p.title,
          pageNumber: null,
          sectionHeading: null,
          quote: 'Not explicitly reported in automated extraction — manual verification required.',
        })),
        requiresVerification: true,
      });
    }
  }

  return gaps;
}
