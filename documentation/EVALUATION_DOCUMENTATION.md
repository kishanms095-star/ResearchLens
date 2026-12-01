# Dataset & Evaluation Documentation

## 1. Sample Open-Access Demonstration Corpus (`data/sample_manifest.csv`)

ResearchLens includes 4 structured demonstration PDFs in the domain of **Scientific NLP & Automated Document Understanding** (`RL-SAMPLE-001` through `RL-SAMPLE-004`), licensed under **CC BY 4.0 (ResearchLens Open Demonstration Corpus)**. These files are clearly flagged (`is_sample = 1`) in the database and UI so they are never confused with user-uploaded manuscripts.

This demonstration corpus is designed strictly for functional verification of multi-paper extraction, comparison, gap clustering, and reporting—it does not claim statistical representativeness across all scientific disciplines.

## 2. Academic Evaluation Framework

ResearchLens provides an executable evaluation benchmark (`server/evaluationRunner.ts`, accessible via `GET /api/evaluation/run` and the **Evaluation Suite** view) measuring:

1. **Field-Level Extraction Precision, Recall, and F1 Score**: Compares extracted characteristics against annotated expected keywords.
2. **Evidence Citation-Span Accuracy**: Verifies that the returned `page_number` and passage align with the ground-truth source page.
3. **Agreement with Manual Annotations**: Overall percentage agreement across present and omitted fields.
4. **Missing-Field Detection**: Verifies that deliberately omitted fields (e.g., `research_hypothesis` in the benchmark) are flagged as `Not Found` rather than fabricated.
5. **Semantic Similarity Evaluation**: Uses TF-IDF cosine similarity transparently defined as lexical overlap (`0–100%`), explicitly documented as not measuring scientific validity.

### Evaluation Status Distinction
- **Automated Functional & Benchmark Tests**: Executed live against the running server (`tests/e2e_api_test.ts` and `/api/evaluation/run`).
- **Large-Scale External Human Annotation Study**: Marked as **Pending External Annotation** until multi-reviewer domain datasets are annotated by users.
