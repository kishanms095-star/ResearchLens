# ResearchLens Technical Documentation

## 1. System Architecture

ResearchLens follows a layered modular architecture separating HTTP routing, authentication/RBAC, PDF layout parsing, NLP characteristic extraction, comparative synthesis, gap analysis, and report generation:

- `server/config.ts`: Environment variables, storage path constants, file-size limits, and path-confinement utilities (`isPathInside`).
- `server/db.ts`: SQLite WAL-mode initialization with 10 normalized relational tables, foreign-key constraints, and query indexes.
- `server/auth.ts`: Scrypt password hashing (`16-byte` salt, `64-byte` derived key, timing-safe comparison), HMAC-SHA256 session token verification, and role-based administrator middleware.
- `server/pdfExtractor.ts`: Coordinate-aware page-by-page PDF text extractor using `pdfjs-dist`, including two-column reading-order reconstruction, hyphenation cleanup, metadata heuristics, and scanned/image-only detection.
- `server/nlpExtractor.ts`: 17-characteristic extraction engine combining academic heading segmentation, explicit linguistic patterns, and sentence-level TF-IDF cosine similarity.
- `server/comparisonEngine.ts`: Multi-paper comparative engine computing pairwise TF-IDF document overlap, field-level similarity/difference synthesis, divergent finding alerts, and missing-data isolation.
- `server/gapAnalyzer.ts`: Four-tier research gap analyzer (`explicit`, `recurring_limitation`, `inferred`, `needs_literature_review`).
- `server/reportExporter.ts`: Multi-format exporter generating PDF (`pdfkit`), UTF-8 BOM CSV, and multi-worksheet Excel (`.xlsx` via `exceljs`) reports.
- `server/evaluationRunner.ts`: Automated benchmark evaluator computing field-level Precision, Recall, F1, page-citation accuracy, and missing-field detection accuracy.

## 2. Database Schema

Core tables in `data/researchlens.db`:
- `users`: `id`, `full_name`, `email` (unique), `password_hash`, `role` (`user`/`admin`), `status`, `created_at`, `last_login_at`.
- `sessions`: `token_hash`, `user_id` (FK), `expires_at`.
- `login_logs` & `activity_logs`: Audit trail of authentication outcomes and workspace mutations.
- `papers`: `id`, `user_id` (FK), `filename`, `stored_path`, `file_hash` (unique per user), `extraction_status`, `page_count`, `title`, `authors`, `publication_year`, `abstract`, `domain`.
- `paper_pages`: `paper_id` (FK), `page_number`, `raw_text`, `cleaned_text`, `char_count`, `word_count`, `has_text`.
- `characteristics`: `paper_id` (FK), `field_key`, `field_label`, `extracted_value`, `supporting_evidence`, `page_number`, `section_heading`, `extraction_method`, `is_inferred`, `verification_status`, `confidence_score`, `manually_edited`.
- `comparisons`, `research_gaps`, `generated_reports`: Persistent comparison matrices, gap records, and exported report references.

## 3. API Endpoints

- `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`, `POST /api/auth/forgot-password`, `POST /api/auth/admin-bootstrap`
- `GET /api/dashboard`
- `GET /api/samples`, `POST /api/samples/load`
- `GET /api/papers`, `POST /api/papers/upload`, `GET /api/papers/:id`, `GET /api/papers/:id/pdf`, `PATCH /api/papers/:id/metadata`, `POST /api/papers/:id/reanalyze`, `DELETE /api/papers/:id`
- `PATCH /api/characteristics/:id`
- `GET /api/comparisons`, `POST /api/comparisons`, `GET /api/comparisons/:id`, `DELETE /api/comparisons/:id`, `PATCH /api/gaps/:id/verify`
- `GET /api/visualizations`
- `GET /api/reports`, `POST /api/reports/export`, `GET /api/reports/:id/download`
- `GET /api/evaluation/run`
- `GET /api/admin/overview`, `PATCH /api/admin/users/:id/status`, `PATCH /api/admin/users/:id/role`
