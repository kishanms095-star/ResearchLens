# ResearchLens: Project Report

## Abstract
ResearchLens is an evidence-based research-paper analysis and comparison platform designed to improve accuracy, citation traceability, and reproducibility in academic literature reviews. Unlike black-box PDF summarizers that frequently omit page references or invent unsupported claims, ResearchLens maps every extracted research characteristic directly to verbatim passages and PDF page coordinates stored in a persistent relational database.

## 1. Introduction & Problem Statement
Students and academic researchers must routinely synthesize objectives, datasets, models, evaluation metrics, experimental results, and limitations across multiple peer-reviewed papers. Manual comparison in spreadsheets is time-consuming, while generic AI summarizers risk hallucinating experimental findings or conflating absent fields with methodological differences.

## 2. Objectives
1. Extract page-preserved text from single- and two-column PDF manuscripts while flagging image-only scanned PDFs.
2. Extract 17 structured research characteristics backed by verbatim supporting passages and exact page citations.
3. Separate explicitly stated paper facts from semantic inferences and report absent fields honestly.
4. Provide multi-paper comparative matrices, four-tier research gap observations, real-data visualizations, and PDF/CSV/Excel academic report exports.

## 3. Existing vs. Proposed System
- **Existing Systems**: Reference managers store metadata without deep methodological comparison; generic summarizers lack sentence-level provenance and frequently fabricate citations when a paper omits details.
- **Proposed System (ResearchLens)**: Uses deterministic coordinate-based PDF reading-order reconstruction, section-heading alignment, TF-IDF cosine sentence scoring, interactive researcher verification, and strict anti-fabrication safeguards.

## 4. Methodology & System Architecture
ResearchLens implements a full-stack architecture using TypeScript, Express, React 19, Chart.js, `pdfjs-dist`, and SQLite (`better-sqlite3`). Every uploaded PDF undergoes magic-byte validation, SHA-256 deduplication, page-level extraction, sentence segmentation, and dual-stage characteristic matching (`section_rule` vs `semantic_tfidf`).

## 5. Results, Limitations & Future Scope
- **Automated Benchmark**: Executed via the built-in Evaluation Suite (`GET /api/evaluation/run`); measured metrics are reported directly in `EVALUATION_DOCUMENTATION.md` and the Evaluation UI.
- **Limitations**: Embedded text layers are required (image-only scanned PDFs are flagged as requiring external OCR); lexical TF-IDF matching can miss complex cross-domain paraphrases without manual verification.
- **Future Scope**: Optional local neural sentence-transformer reranking, OCRmyPDF preprocessing integration, and multi-annotator gold-standard benchmark expansion.

## 6. Conclusion
ResearchLens demonstrates that combining coordinate-aware PDF extraction with transparent NLP scoring and human-in-the-loop evidence verification yields an auditable, local-first academic comparison platform.
