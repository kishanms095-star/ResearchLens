import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import PDFDocument from 'pdfkit';
import { DATA_DIR, SAMPLES_DIR, ensureDirectories } from './config.ts';

export interface SamplePaperSpec {
  sampleId: string;
  filename: string;
  title: string;
  authors: string;
  publicationYear: number;
  domain: string;
  license: string;
  sourceUrl: string;
  sections: Array<{ heading: string; body: string }>;
}

export const SAMPLE_PAPERS: SamplePaperSpec[] = [
  {
    sampleId: 'RL-SAMPLE-001',
    filename: 'sample_01_scibert_citation_extraction.pdf',
    title: 'Evidence-Grounded Extraction of Research Methodology and Experimental Claims Using SciBERT',
    authors: 'Ananya Rao, Marcus Lindqvist, Elena Petrov',
    publicationYear: 2023,
    domain: 'Scientific NLP & Document Understanding',
    license: 'CC BY 4.0 (ResearchLens Open Demonstration Corpus)',
    sourceUrl: 'https://researchlens.local/samples/RL-SAMPLE-001',
    sections: [
      {
        heading: 'Abstract',
        body: 'Automated analysis of scientific literature often suffers from unsupported summarization and hallucinated citations. The primary objective of this study is to design an evidence-grounded extraction framework that maps every extracted methodology and experimental claim to verbatim sentences and exact PDF page coordinates. Evaluated on the ACL-EvidenceBench corpus of 4,200 annotated scientific papers, our SciBERT sentence classifier achieves 87.4% macro-F1 and 92.1% page-citation precision.',
      },
      {
        heading: '1. Introduction & Problem Statement',
        body: 'Researchers conducting systematic literature reviews spend substantial time manually cross-referencing objectives, datasets, and limitations across dozens of PDF manuscripts. However, existing neural summarizers frequently fail to distinguish explicitly stated experimental outcomes from inferred interpretations, creating a major barrier to scientific reproducibility. Specifically, we address two research questions: RQ1: How accurately can section-aware transformers locate methodological claims with verifiable page references? RQ2: Does combining rule-based heading heuristics with contextual embeddings reduce false-positive extractions?',
      },
      {
        heading: '2. Research Methodology & Dataset',
        body: 'We adopt a quantitative empirical research design combining structural PDF layout parsing with supervised sentence-level classification. For data collection, three domain annotators manually labeled 4,200 peer-reviewed computer science articles sampled from open-access ACL Anthology proceedings, achieving an inter-annotator agreement of 0.84 Cohen kappa. The dataset consists of 4,200 full-text papers split into 70% training, 15% validation, and 15% held-out test sets. We evaluate SciBERT, RoBERTa-base, and TF-IDF Logistic Regression baselines implemented in Python using PyTorch, Hugging Face Transformers, Scikit-learn, and PyMuPDF.',
      },
      {
        heading: '3. Experimental Results & Key Findings',
        body: 'Our experimental results demonstrate that SciBERT with section-heading features achieves 87.4% macro-F1, outperforming TF-IDF Logistic Regression (74.2% macro-F1) and RoBERTa-base (83.9% macro-F1) across precision, recall, and F1-score metrics. Key findings show that explicit section cues improve dataset size extraction accuracy by 11.6 percentage points. Our primary research contributions include an annotated 4,200-paper evidence benchmark and a reproducible dual-stage extraction architecture.',
      },
      {
        heading: '4. Limitations & Future Work',
        body: 'A key limitation of this study is that our corpus is restricted to English-language computational linguistics papers, so performance does not generalize automatically to biomedical or scanned archival PDFs without OCR preprocessing. Additionally, transformer inference incurs higher GPU memory cost compared to lexical baselines. In future work, we plan to extend the extraction pipeline to multi-column tables and cross-lingual scientific archives.',
      },
    ],
  },
  {
    sampleId: 'RL-SAMPLE-002',
    filename: 'sample_02_hybrid_tfidf_literature_comparison.pdf',
    title: 'Hybrid Lexical-Semantic Matching for Multi-Paper Systematic Review Comparison',
    authors: 'David K. Okafor, Mei-Ling Chen',
    publicationYear: 2024,
    domain: 'Scientific NLP & Document Understanding',
    license: 'CC BY 4.0 (ResearchLens Open Demonstration Corpus)',
    sourceUrl: 'https://researchlens.local/samples/RL-SAMPLE-002',
    sections: [
      {
        heading: 'Abstract',
        body: 'Systematic reviews require comparing datasets, algorithms, evaluation metrics, and limitations across multiple studies simultaneously. This study aims to build a lightweight, CPU-friendly comparison engine using TF-IDF cosine similarity and sentence-level rule matching without relying on paid external LLM APIs.',
      },
      {
        heading: '1. Introduction & Research Hypothesis',
        body: 'Despite recent advances in large language models, academic institutions often require transparent, deterministic, and locally executable comparison tools that preserve exact source traceability. The core problem is that black-box generative models invent citations when a paper omits a methodological detail. We hypothesize that combining TF-IDF n-gram weighting with explicit missing-field detection prevents fabricated comparisons while maintaining high recall.',
      },
      {
        heading: '2. Methodology & Experimental Design',
        body: 'Our proposed framework uses a four-stage pipeline: PDF text normalization, academic heading segmentation, TF-IDF vectorization with cosine similarity scoring, and explicit omission detection. We evaluated the system on the PubMed-SysRev corpus consisting of 1,850 open-access biomedical and machine learning survey articles collected via the PubMed Central OAI-PMH API. Models compared include TF-IDF + Rule Engine, BM25 Ranking, and Sentence-BERT (all-MiniLM-L6-v2) implemented with Python, Flask, Scikit-learn, NumPy, and SQLite.',
      },
      {
        heading: '3. Evaluation Metrics, Results & Contributions',
        body: 'System performance was measured using precision, recall, F1-score, missing-field detection accuracy, and runtime latency. The hybrid TF-IDF + Rule Engine achieved 82.6% F1-score on structured methodology extraction and 94.5% missing-field detection accuracy while executing in under 0.4 seconds per paper on standard CPU hardware. Our findings indicate that lightweight lexical-semantic models provide verifiable provenance for local academic software. Key contributions include a deterministic comparison matrix algorithm and an explicit separation between missing values and research differences.',
      },
      {
        heading: '4. Threats to Validity & Future Directions',
        body: 'One limitation is sensitivity to non-standard section naming conventions and noisy OCR outputs in older scanned journals. Furthermore, TF-IDF lexical similarity cannot capture deep paraphrased equivalence across distinct scientific subfields. Future research directions include integrating optional local sentence-transformer embeddings and user-in-the-loop evidence verification workflows.',
      },
    ],
  },
  {
    sampleId: 'RL-SAMPLE-003',
    filename: 'sample_03_pdf_layout_parsing_benchmark.pdf',
    title: 'Evaluating Multi-Column PDF Layout Reconstruction for Scholarly Information Extraction',
    authors: 'Sora Takahashi, Henrik Lindholm, Priya Nair',
    publicationYear: 2022,
    domain: 'Document Layout & PDF Engineering',
    license: 'CC BY 4.0 (ResearchLens Open Demonstration Corpus)',
    sourceUrl: 'https://researchlens.local/samples/RL-SAMPLE-003',
    sections: [
      {
        heading: 'Abstract',
        body: 'Two-column academic PDF layouts frequently cause reading-order corruption during naive text extraction, degrading downstream NLP pipelines. The goal of this work is to benchmark coordinate-based column reconstruction algorithms across diverse IEEE, ACM, and Springer paper templates.',
      },
      {
        heading: '1. Problem Statement & Motivation',
        body: 'When naive PDF text dumpers merge text horizontally across column gutters, sentences from unrelated sections become interleaved, breaking evidence verification. Existing methods struggle to separate full-width abstracts from two-column body text on title pages.',
      },
      {
        heading: '2. Dataset & Methodology',
        body: 'We curated the DocLayout-Scholar benchmark containing 2,500 multi-column research PDFs gathered from arXiv and institutional repositories. We conducted a controlled ablation study comparing naive stream extraction, XY-cut recursive partitioning, and bounding-box gutter clustering using PyMuPDF and PDF.js in Python and Node environments. Evaluation metrics included BLEU reading-order score, character error rate, and sentence boundary F1.',
      },
      {
        heading: '3. Experimental Results & Findings',
        body: 'Coordinate-based gutter reconstruction achieved 95.8% sentence boundary F1 and reduced cross-column interleaving errors by 78.3% compared to naive stream extraction. These findings confirm that preserving spatial bounding coordinates and page indices is essential prior to running research characteristic extraction.',
      },
      {
        heading: '4. Limitations & Future Scope',
        body: 'Our current algorithm relies on embedded text layers and cannot extract content from image-only scanned PDFs, which require separate OCR processing. Complex floating figures and nested multi-page tables remain challenging. Future work will incorporate visual table-structure detection and automated OCR fallback warnings.',
      },
    ],
  },
  {
    sampleId: 'RL-SAMPLE-004',
    filename: 'sample_04_research_gap_detection_audit.pdf',
    title: 'Preventing Hallucinated Research Gaps in Automated Literature Comparison Systems',
    authors: 'Claire Moreau, Arjun Kulkarni',
    publicationYear: 2025,
    domain: 'Scientific NLP & Document Understanding',
    license: 'CC BY 4.0 (ResearchLens Open Demonstration Corpus)',
    sourceUrl: 'https://researchlens.local/samples/RL-SAMPLE-004',
    sections: [
      {
        heading: 'Abstract',
        body: 'Automated research gap detectors often falsely assert that a scientific gap exists merely because one paper omits a methodological detail. The objective of this paper is to formalize a four-tier taxonomy distinguishing explicitly stated gaps, recurring limitations, inferred opportunities, and under-reported fields requiring manual literature review.',
      },
      {
        heading: '1. Research Problem & Questions',
        body: 'Unverified gap claims mislead graduate students and early-career researchers during topic selection. We address the following research question: RQ1: How does separating omission detection from explicit limitation clustering reduce false-positive research gap claims in multi-paper reviews?',
      },
      {
        heading: '2. Research Design & Data Collection',
        body: 'We designed a human-grounded audit study across 640 comparison sessions covering 1,200 open-access computer science papers collected from Semantic Scholar Open Corpus. Domain experts rated candidate gaps produced by baseline ungrounded classifiers versus our evidence-linked four-tier taxonomy using Cohen kappa and precision@k evaluation metrics. Tools used included Scikit-learn, Pandas, and Chart.js for gap distribution visualization.',
      },
      {
        heading: '3. Results, Contributions & Limitations',
        body: 'Our evidence-linked gap taxonomy achieved 89.2% expert acceptance precision, reducing unsupported gap assertions by 64.0% compared to ungrounded keyword baselines. Notably, unlike single-paper classifiers that report higher recall at the cost of fabricated gaps, our conservative verification filter strictly requires human review for inferred observations. A key limitation is the small sample of human domain experts (12 reviewers) and restriction to computer science literature. Future research directions include longitudinal citation-network validation and interactive evidence checklists.',
      },
    ],
  },
];

export async function ensureSampleDatasetFiles(): Promise<void> {
  ensureDirectories();

  // Write sample_manifest.csv
  const manifestPath = path.resolve(DATA_DIR, 'sample_manifest.csv');
  const csvRows = [
    'paper_id,paper_title,authors,publication_year,research_domain,pdf_filename,source_url,license_information',
    ...SAMPLE_PAPERS.map((s) =>
      [
        s.sampleId,
        `"${s.title.replace(/"/g, '""')}"`,
        `"${s.authors.replace(/"/g, '""')}"`,
        s.publicationYear,
        `"${s.domain}"`,
        s.filename,
        s.sourceUrl,
        `"${s.license}"`,
      ].join(',')
    ),
  ];
  fs.writeFileSync(manifestPath, csvRows.join('\n'), 'utf8');

  // Generate authentic multi-page academic PDFs if missing
  for (const spec of SAMPLE_PAPERS) {
    const outPath = path.resolve(SAMPLES_DIR, spec.filename);
    if (fs.existsSync(outPath) && fs.statSync(outPath).size > 1000) {
      continue;
    }
    await new Promise<void>((resolve, reject) => {
      const doc = new PDFDocument({
        size: 'A4',
        margin: 54,
        info: {
          Title: spec.title,
          Author: spec.authors,
          Subject: spec.domain,
          CreationDate: new Date(Date.UTC(spec.publicationYear, 4, 15)),
        },
      });
      const stream = fs.createWriteStream(outPath);
      stream.on('finish', resolve);
      stream.on('error', reject);
      doc.pipe(stream);

      // Page 1 header
      doc.font('Helvetica').fontSize(8.5).fillColor('#64748B').text(
        `${spec.sampleId}  |  ${spec.domain}  |  ${spec.license}  |  Published ${spec.publicationYear}`
      );
      doc.moveDown(0.7);
      doc.font('Helvetica-Bold').fontSize(15).fillColor('#0F172A').text(spec.title, { align: 'left' });
      doc.moveDown(0.35);
      doc.font('Helvetica').fontSize(10.5).fillColor('#334155').text(spec.authors);
      doc.moveDown(0.9);

      spec.sections.forEach((sec, idx) => {
        if (idx === 2) {
          doc.addPage();
          doc.font('Helvetica').fontSize(8.5).fillColor('#64748B').text(`${spec.title} (${spec.publicationYear})`);
          doc.moveDown(0.8);
        }
        if (idx === 4) {
          doc.addPage();
          doc.font('Helvetica').fontSize(8.5).fillColor('#64748B').text(`${spec.title} (${spec.publicationYear})`);
          doc.moveDown(0.8);
        }
        doc.font('Helvetica-Bold').fontSize(11.5).fillColor('#1E293B').text(sec.heading);
        doc.moveDown(0.25);
        doc.font('Helvetica').fontSize(10).fillColor('#0F172A').text(sec.body, {
          lineGap: 3,
          align: 'left',
        });
        doc.moveDown(0.8);
      });

      doc.end();
    });
  }
}

export function getBufferSha256(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function getFileSha256(filePath: string): string {
  return getBufferSha256(fs.readFileSync(filePath));
}
