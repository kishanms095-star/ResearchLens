import type { ExtractedPage } from './pdfExtractor.ts';

export interface CharacteristicSpec {
  key: string;
  label: string;
  sectionSynonyms: string[];
  explicitPatterns: RegExp[];
  semanticPrototype: string;
  preferQuantitative?: boolean;
}

export interface ExtractedCharacteristicRecord {
  fieldKey: string;
  fieldLabel: string;
  extractedValue: string;
  supportingEvidence: string;
  pageNumber: number | null;
  sectionHeading: string | null;
  extractionMethod: 'section_rule' | 'semantic_tfidf' | 'gemini_ai' | 'manual_edit' | 'not_found';
  isInferred: boolean;
  verificationStatus: 'Supported' | 'Needs Review' | 'Verified' | 'Not Found';
  confidenceScore: number;
}

export const RESEARCH_CHARACTERISTICS: CharacteristicSpec[] = [
  {
    key: 'research_objective',
    label: 'Research Objective',
    sectionSynonyms: ['objective', 'objectives', 'aim', 'aims', 'purpose', 'goal', 'introduction', 'abstract'],
    explicitPatterns: [
      /\b(the (main |primary )?(objective|aim|goal|purpose) of (this|our) (study|paper|research|work))\b/i,
      /\b(aim of this study is to investigate|this work seeks to develop|this (paper|study|work) aims to|we aim to|our goal is to|we seek to|we investigate)\b/i,
      /\b(in this (paper|study), we propose|specifically, we focus on)\b/i,
    ],
    semanticPrototype:
      'research objective study aim purpose goal investigate develop propose framework examine evaluate primary target',
  },
  {
    key: 'research_problem',
    label: 'Research Problem',
    sectionSynonyms: ['problem', 'problem statement', 'motivation', 'background', 'introduction', 'challenge'],
    explicitPatterns: [
      /\b(problem statement|core problem|key challenge|major challenge|gap in existing)\b/i,
      /\b(however, existing (methods|systems|approaches|models) (suffer|fail|lack|struggle))\b/i,
      /\b(despite (recent )?advances|remains an open (problem|challenge)|challenging due to)\b/i,
    ],
    semanticPrototype:
      'problem statement challenge issue bottleneck limitation existing methods fail struggle motivation gap',
  },
  {
    key: 'research_questions',
    label: 'Research Questions',
    sectionSynonyms: ['research question', 'research questions', 'questions', 'methodology', 'introduction'],
    explicitPatterns: [
      /\b(research question(s)?|RQ\s*[1-9]|RQs)\b/i,
      /\b(specifically, we ask|this study addresses the following question|we seek to answer)\b/i,
      /\?\s*$/,
    ],
    semanticPrototype:
      'research question RQ1 RQ2 RQ3 address answer investigate whether how does impact compare',
  },
  {
    key: 'research_hypothesis',
    label: 'Research Hypothesis',
    sectionSynonyms: ['hypothesis', 'hypotheses', 'theoretical framework', 'proposition', 'methodology'],
    explicitPatterns: [
      /\b(hypothes[ie]s|null hypothesis|alternative hypothesis|H[0-9]\s*:)\b/i,
      /\b(we hypothesize that|we posit that|our central hypothesis)\b/i,
    ],
    semanticPrototype:
      'hypothesis hypothesize null alternative posit proposition H1 H0 expected relationship significantly',
  },
  {
    key: 'research_methodology',
    label: 'Research Methodology',
    sectionSynonyms: ['methodology', 'method', 'methods', 'approach', 'proposed framework', 'proposed method', 'system architecture'],
    explicitPatterns: [
      /\b(methodology|proposed (method|approach|framework|pipeline|architecture)|mixed-methods|qualitative|quantitative)\b/i,
      /\b(we propose a novel framework|our pipeline consists of|we employ a|we adopt a|the proposed workflow)\b/i,
    ],
    semanticPrototype:
      'methodology proposed approach framework pipeline architecture systematic steps workflow qualitative quantitative empirical',
  },
  {
    key: 'research_design',
    label: 'Research Design',
    sectionSynonyms: ['research design', 'experimental design', 'study design', 'experimental setup', 'methodology', 'evaluation setup'],
    explicitPatterns: [
      /\b(research design|experimental design|study design|cross-validation|k-fold|ablation study|randomized|control group)\b/i,
      /\b(train-validation-test|split into|compared against baselines|within-subject|between-subject)\b/i,
    ],
    semanticPrototype:
      'experimental design study setup cross validation train test split baseline comparison ablation protocol controlled trial',
  },
  {
    key: 'dataset_used',
    label: 'Dataset Used',
    sectionSynonyms: ['dataset', 'datasets', 'data', 'corpus', 'materials', 'experimental setup'],
    explicitPatterns: [
      /\b(dataset(s)?|corpus|benchmark|corpus of|evaluated on|trained on)\b/i,
      /\b(MNIST|CIFAR|ImageNet|SQuAD|PubMed|arXiv|GLUE|IMDB|MIMIC|CORD-19|ACL|IEEE|Scopus|Kaggle|UCI)\b/i,
    ],
    semanticPrototype:
      'dataset corpus benchmark collection public open-access repository evaluation set training data',
  },
  {
    key: 'dataset_size',
    label: 'Dataset Size',
    sectionSynonyms: ['dataset', 'datasets', 'data', 'corpus', 'experimental setup', 'participants'],
    explicitPatterns: [
      /\b\d{1,3}(?:,\d{3})+\s+(?:samples|instances|records|papers|documents|articles|images|sentences|tokens|participants|patients|rows|annotations)\b/i,
      /\b\d+(?:\.\d+)?\s*(?:k|million|billion|M|K)\s+(?:samples|instances|records|papers|documents|images|sentences|tokens|participants)\b/i,
      /\b(total of|consists of|contains|comprises)\s+\d+(?:,\d{3})*\s+\w+/i,
    ],
    semanticPrototype:
      'dataset size total number samples instances records documents papers images participants annotations split',
    preferQuantitative: true,
  },
  {
    key: 'data_collection_method',
    label: 'Data Collection Method',
    sectionSynonyms: ['data collection', 'data acquisition', 'sampling', 'annotation', 'dataset', 'preprocessing', 'materials'],
    explicitPatterns: [
      /\b(data (collection|acquisition|gathering|curation)|collected (from|via|using)|scraped|queried|survey|questionnaire|interviews)\b/i,
      /\b(manually annotated|inter-annotator|crowdsourced|sampled from|retrieved via API)\b/i,
    ],
    semanticPrototype:
      'data collection acquisition sampling annotation recruitment survey API scraping filtering curation preprocessing',
  },
  {
    key: 'algorithms_models',
    label: 'Algorithms or Models Used',
    sectionSynonyms: ['model', 'models', 'algorithm', 'algorithms', 'methodology', 'architecture', 'baselines', 'implementation'],
    explicitPatterns: [
      /\b(BERT|RoBERTa|SciBERT|GPT|Transformer|LSTM|BiLSTM|CNN|ResNet|Random Forest|SVM|XGBoost|Logistic Regression|Naive Bayes|K-Means|TF-IDF|BM25|Word2Vec|Sentence-BERT|SBERT|GNN|MLP)\b/i,
      /\b(algorithm(s)?|classifier|neural network|regression model|clustering|embedding model|decision tree)\b/i,
    ],
    semanticPrototype:
      'algorithm model architecture neural network transformer classifier regression clustering embedding baseline TF-IDF BERT',
  },
  {
    key: 'tools_technologies',
    label: 'Tools and Technologies',
    sectionSynonyms: ['implementation', 'tools', 'environment', 'software', 'experimental setup', 'system'],
    explicitPatterns: [
      /\b(Python|PyTorch|TensorFlow|Keras|Scikit-learn|scikit-learn|Hugging Face|SpaCy|NLTK|PyMuPDF|Flask|SQLite|PostgreSQL|CUDA|GPU|NVIDIA|Docker|RStudio|MATLAB|WEKA)\b/i,
      /\b(implemented in|built using|library|framework|hardware|NVIDIA\s+[A-Z0-9]+)\b/i,
    ],
    semanticPrototype:
      'software tools programming language library framework Python PyTorch TensorFlow scikit-learn hardware GPU environment',
  },
  {
    key: 'evaluation_metrics',
    label: 'Evaluation Metrics',
    sectionSynonyms: ['evaluation', 'metrics', 'evaluation metrics', 'performance', 'experiments', 'results'],
    explicitPatterns: [
      /\b(accuracy|precision|recall|F1[- ]score|macro[- ]F1|micro[- ]F1|AUC|ROC|RMSE|MAE|MSE|BLEU|ROUGE|BERTScore|perplexity|mAP|IoU|Cohen'?s kappa|p-value)\b/i,
      /\b(evaluation metric(s)?|measured using|evaluated using|performance metric(s)?)\b/i,
    ],
    semanticPrototype:
      'evaluation metrics accuracy precision recall F1 score AUC ROC RMSE MAE BLEU ROUGE Cohen kappa statistical significance',
  },
  {
    key: 'experimental_results',
    label: 'Experimental Results',
    sectionSynonyms: ['results', 'experimental results', 'experiments', 'evaluation', 'findings', 'performance'],
    explicitPatterns: [
      /\b(achieves?|achieved|outperforms?|attains?|obtained|yields?|reaches?|experimental findings demonstrate)\b.*\b\d+(?:\.\d+)?\s*%|\b(?:F1|accuracy|precision|recall|AUC|RMSE)\s*(?:of|=|:)\s*\d+(?:\.\d+)?/i,
      /\b(experimental findings demonstrate|Table\s+\d+\s+(?:shows|presents|reports|summarizes)|statistically significant improvement)\b/i,
    ],
    semanticPrototype:
      'experimental results demonstrate achieved accuracy F1 score outperforms baseline table performance improvement percentage error rate',
    preferQuantitative: true,
  },
  {
    key: 'key_findings',
    label: 'Key Findings',
    sectionSynonyms: ['findings', 'key findings', 'discussion', 'conclusion', 'conclusions', 'results'],
    explicitPatterns: [
      /\b(key finding(s)?|main finding(s)?|our findings indicate|our results (demonstrate|show|indicate|reveal)|we find that|these findings suggest)\b/i,
      /\b(empirically confirms|demonstrates that|reveals a strong)\b/i,
    ],
    semanticPrototype:
      'key findings demonstrate reveal show indicate confirm observation insight implication correlation',
  },
  {
    key: 'research_contributions',
    label: 'Research Contributions',
    sectionSynonyms: ['contribution', 'contributions', 'introduction', 'conclusion', 'conclusions'],
    explicitPatterns: [
      /\b((main |key |primary )?contributions? (of this (paper|work|study)|are|include))\b/i,
      /\b(we make the following contributions|our contributions are threefold|novelty of this work)\b/i,
    ],
    semanticPrototype:
      'research contributions novel framework benchmark dataset methodology empirical analysis summary of contributions',
  },
  {
    key: 'strengths',
    label: 'Strengths & Key Advantages',
    sectionSynonyms: ['strength', 'strengths', 'advantages', 'benefits', 'discussion', 'evaluation', 'conclusion'],
    explicitPatterns: [
      /\b(key strength(s)?|major strength(s)?|primary advantage(s)?|notable advantage(s)?|superiority|robustness)\b/i,
      /\b(outperforms existing|significantly improves|high interpretability|low computational overhead|strong generalization)\b/i,
    ],
    semanticPrototype:
      'strengths advantages benefits robust scalable interpretable accurate efficient superior generalizability',
  },
  {
    key: 'limitations',
    label: 'Limitations',
    sectionSynonyms: ['limitation', 'limitations', 'threats to validity', 'discussion', 'weaknesses', 'constraints'],
    explicitPatterns: [
      /\b(limitation(s)?|threats to validity|drawback(s)?|shortcoming(s)?|caveat(s)?|constrained by)\b/i,
      /\b(a key limitation|one limitation|we acknowledge that|does not generalize|restricted to)\b/i,
    ],
    semanticPrototype:
      'limitations threats to validity drawbacks constraints generalization bias small sample scope assumption',
  },
  {
    key: 'future_directions',
    label: 'Future Research Directions',
    sectionSynonyms: ['future work', 'future research', 'future directions', 'future scope', 'conclusion', 'conclusions', 'recommendations'],
    explicitPatterns: [
      /\b(future (work|research|scope|direction(s)?|studies|enhancements)|in future work|promising avenue)\b/i,
      /\b(further investigation is required|we plan to extend|remains for future investigation|worth exploring in the future)\b/i,
    ],
    semanticPrototype:
      'future work scope research directions further investigation required extend explore next step recommendations open questions',
  },
];

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'been', 'have', 'has',
  'had', 'not', 'but', 'can', 'will', 'would', 'could', 'should', 'into', 'than', 'then', 'also',
  'such', 'these', 'those', 'their', 'there', 'which', 'when', 'where', 'while', 'using', 'used',
  'based', 'study', 'paper', 'research', 'results', 'show', 'between', 'among', 'within', 'more',
  'most', 'other', 'each', 'both', 'over', 'under', 'only', 'very', 'well', 'much', 'many',
  'however', 'although', 'because', 'since', 'through', 'during', 'about', 'after', 'before',
]);

export interface IndexedSentence {
  text: string;
  pageNumber: number;
  sectionHeading: string;
  tokens: string[];
}

export function tokenizeForNlp(text: string): string[] {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s-]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w));
  return words;
}

function isLikelyHeading(line: string): string | null {
  const trimmed = line.trim();
  if (trimmed.length < 3 || trimmed.length > 90) return null;
  if (/[.;?!]$/.test(trimmed)) return null;

  // Numbered headings: "1. Introduction", "3.2 Dataset Collection", "IV. Methodology"
  const numbered = trimmed.match(/^(?:[IVXLC]+|\d+(?:\.\d+)*)\.?\s+([A-Za-z][A-Za-z0-9\s/&,-]{2,70})$/);
  if (numbered) {
    return trimmed;
  }

  // Known standalone academic section headings
  const knownHeading = trimmed.match(
    /^(abstract|introduction|background|related work|literature review|problem statement|research objective[s]?|study objective[s]?|research questions?|methodology|methods|research design|experimental setup|experimental design|dataset[s]?|data collection|proposed (?:method|framework|approach|system)|implementation|evaluation|evaluation metrics|experiments|experimental results|results|discussion|key findings|contributions?|limitations?|threats to validity|future work|future research(?: directions)?|conclusion[s]?|references)$/i
  );
  if (knownHeading) {
    return trimmed;
  }

  // ALL CAPS short headings
  if (/^[A-Z][A-Z\s&-]{3,55}$/.test(trimmed) && trimmed.split(/\s+/).length <= 7) {
    return trimmed;
  }

  return null;
}

export function segmentPagesIntoSentences(pages: ExtractedPage[]): IndexedSentence[] {
  const sentences: IndexedSentence[] = [];
  let currentHeading = 'Front Matter / Abstract';

  for (const page of pages) {
    if (!page.hasText || !page.cleanedText) continue;
    const lines = page.cleanedText.split('\n');
    let paragraphBuffer: string[] = [];

    const flushParagraph = () => {
      if (paragraphBuffer.length === 0) return;
      const para = paragraphBuffer.join(' ').replace(/\s+/g, ' ').trim();
      paragraphBuffer = [];
      if (para.length < 25) return;

      // Split paragraph into sentences while avoiding splitting on common abbreviations or decimals
      const rawSents = para
        .replace(/\b(e\.g|i\.e|et al|Fig|Eq|Sec|No|Vol|Dr|Prof)\./gi, '$1<DOT>')
        .replace(/(\d)\.(\d)/g, '$1<DOT>$2')
        .split(/(?<=[.!?])\s+(?=[A-Z0-9("'])/);

      for (const rs of rawSents) {
        const cleanSent = rs.replace(/<DOT>/g, '.').trim();
        if (cleanSent.length >= 28 && cleanSent.length <= 950) {
          // Skip pure reference bibliography entries
          if (/^\[\d+\]\s+[A-Z]/.test(cleanSent) && /\b(19|20)\d{2}\b/.test(cleanSent) && cleanSent.length < 220) {
            continue;
          }
          sentences.push({
            text: cleanSent,
            pageNumber: page.pageNumber,
            sectionHeading: currentHeading,
            tokens: tokenizeForNlp(cleanSent),
          });
        }
      }
    };

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        flushParagraph();
        continue;
      }
      const detectedHeading = isLikelyHeading(trimmed);
      if (detectedHeading) {
        flushParagraph();
        currentHeading = detectedHeading;
        // Stop ingesting after References section heading
        if (/^(references|bibliography|acknowledgments?)$/i.test(detectedHeading.replace(/^[\d.]+\s*/, ''))) {
          // Still continue in case appendices follow, but tag heading
          currentHeading = detectedHeading;
        }
        continue;
      }
      paragraphBuffer.push(trimmed);
    }
    flushParagraph();
  }

  return sentences;
}

export class TfidfModel {
  private idf = new Map<string, number>();
  private docCount = 0;

  constructor(documentsTokens: string[][]) {
    this.docCount = Math.max(1, documentsTokens.length);
    const df = new Map<string, number>();
    for (const tokens of documentsTokens) {
      const unique = new Set(tokens);
      for (const term of unique) {
        df.set(term, (df.get(term) || 0) + 1);
      }
    }
    for (const [term, count] of df.entries()) {
      this.idf.set(term, Math.log((1 + this.docCount) / (1 + count)) + 1);
    }
  }

  vectorize(tokens: string[]): Map<string, number> {
    const tf = new Map<string, number>();
    for (const t of tokens) {
      tf.set(t, (tf.get(t) || 0) + 1);
    }
    const vec = new Map<string, number>();
    const total = Math.max(1, tokens.length);
    for (const [t, count] of tf.entries()) {
      const idfVal = this.idf.get(t) ?? Math.log(1 + this.docCount) + 1;
      vec.set(t, (count / total) * idfVal);
    }
    return vec;
  }

  cosine(a: Map<string, number>, b: Map<string, number>): number {
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (const [term, valA] of a.entries()) {
      normA += valA * valA;
      const valB = b.get(term);
      if (valB !== undefined) dot += valA * valB;
    }
    for (const valB of b.values()) {
      normB += valB * valB;
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / (Math.sqrt(normA) * Math.sqrt(normB));
  }
}

function summarizeMatchedEvidence(text: string, maxLen = 360): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  const cut = cleaned.slice(0, maxLen);
  const lastPeriod = cut.lastIndexOf('.');
  if (lastPeriod > maxLen * 0.55) {
    return cut.slice(0, lastPeriod + 1);
  }
  return cut.trim() + '...';
}

export function extractResearchCharacteristics(
  pages: ExtractedPage[]
): ExtractedCharacteristicRecord[] {
  const sentences = segmentPagesIntoSentences(pages);
  const nonRefSentences = sentences.filter(
    (s) => !/^(references|bibliography)\b/i.test(s.sectionHeading.replace(/^[\d.]+\s*/, ''))
  );
  const workingSentences = nonRefSentences.length > 0 ? nonRefSentences : sentences;

  if (workingSentences.length === 0) {
    return RESEARCH_CHARACTERISTICS.map((spec) => ({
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
    }));
  }

  const tfidf = new TfidfModel(workingSentences.map((s) => s.tokens));
  const sentenceVectors = workingSentences.map((s) => tfidf.vectorize(s.tokens));

  return RESEARCH_CHARACTERISTICS.map((spec) => {
    const queryVec = tfidf.vectorize(tokenizeForNlp(spec.semanticPrototype));

    let bestIdx = -1;
    let bestTotalScore = 0;
    let bestExplicitScore = 0;
    let bestSemanticScore = 0;
    let bestPatternHits = 0;
    let bestSectionMatch = false;

    const scoredCandidates: Array<{
      idx: number;
      total: number;
      explicit: number;
      semantic: number;
    }> = [];

    for (let i = 0; i < workingSentences.length; i++) {
      const sent = workingSentences[i];
      const headingLower = sent.sectionHeading.toLowerCase();

      const sectionMatched = spec.sectionSynonyms.some((syn) => headingLower.includes(syn));
      let patternHits = 0;
      for (const rx of spec.explicitPatterns) {
        if (rx.test(sent.text)) patternHits++;
      }

      const semantic = tfidf.cosine(sentenceVectors[i], queryVec);
      const quantBonus =
        spec.preferQuantitative && /\b\d+(?:\.\d+)?\s*(%|k|million|samples|instances|F1)\b/i.test(sent.text)
          ? 0.14
          : 0;

      const sectionScore = sectionMatched ? 0.25 : 0;
      const patternScore = Math.min(0.5, patternHits * 0.28);
      const explicit = sectionScore + patternScore + quantBonus;
      const total = explicit + semantic * 0.85;

      scoredCandidates.push({ idx: i, total, explicit, semantic });

      if (total > bestTotalScore) {
        bestTotalScore = total;
        bestIdx = i;
        bestExplicitScore = explicit;
        bestSemanticScore = semantic;
        bestPatternHits = patternHits;
        bestSectionMatch = sectionMatched;
      }
    }

    // Strict verification thresholds — never invent content or low-signal false positives
    const hasExplicitSupport =
      bestIdx >= 0 &&
      (bestPatternHits >= 1 && (bestSectionMatch || bestSemanticScore >= 0.08)) &&
      bestTotalScore >= 0.42;

    const hasSemanticInference =
      !hasExplicitSupport &&
      bestIdx >= 0 &&
      (bestTotalScore >= 0.27 || (bestSectionMatch && bestSemanticScore >= 0.14));

    if (hasExplicitSupport) {
      const primary = workingSentences[bestIdx];
      // Include at most 1 adjacent supporting sentence from the same page/section if also relevant
      const nextCand = scoredCandidates.find(
        (c) =>
          c.idx === bestIdx + 1 &&
          workingSentences[c.idx].pageNumber === primary.pageNumber &&
          workingSentences[c.idx].sectionHeading === primary.sectionHeading &&
          c.total >= 0.25
      );
      const passage = nextCand
        ? `${primary.text} ${workingSentences[nextCand.idx].text}`
        : primary.text;

      return {
        fieldKey: spec.key,
        fieldLabel: spec.label,
        extractedValue: summarizeMatchedEvidence(passage, 380),
        supportingEvidence: passage,
        pageNumber: primary.pageNumber,
        sectionHeading: primary.sectionHeading,
        extractionMethod: 'section_rule',
        isInferred: false,
        verificationStatus: 'Supported',
        confidenceScore: Number(Math.min(0.98, bestTotalScore).toFixed(3)),
      };
    }

    if (hasSemanticInference) {
      const primary = workingSentences[bestIdx];
      return {
        fieldKey: spec.key,
        fieldLabel: spec.label,
        extractedValue: `[Inferred from semantic similarity — verify] ${summarizeMatchedEvidence(primary.text, 340)}`,
        supportingEvidence: primary.text,
        pageNumber: primary.pageNumber,
        sectionHeading: primary.sectionHeading,
        extractionMethod: 'semantic_tfidf',
        isInferred: true,
        verificationStatus: 'Needs Review',
        confidenceScore: Number(Math.min(0.74, bestTotalScore).toFixed(3)),
      };
    }

    // Clearly distinguish absent fields without inventing anything
    const hasSectionHeadingAnywhere = workingSentences.some((s) =>
      spec.sectionSynonyms.some((syn) => s.sectionHeading.toLowerCase().includes(syn))
    );
    const missingText = hasSectionHeadingAnywhere
      ? 'Not explicitly reported in the paper.'
      : 'Could not be reliably extracted. Manual verification required.';

    return {
      fieldKey: spec.key,
      fieldLabel: spec.label,
      extractedValue: missingText,
      supportingEvidence: '',
      pageNumber: null,
      sectionHeading: null,
      extractionMethod: 'not_found',
      isInferred: false,
      verificationStatus: 'Not Found',
      confidenceScore: 0,
    };
  });
}
