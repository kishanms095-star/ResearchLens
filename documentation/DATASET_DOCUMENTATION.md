# ResearchLens Dataset Documentation

## Sample Manifest Schema (`data/sample_manifest.csv`)

Each sample entry records:
- `paper_id`: Unique demonstration identifier (`RL-SAMPLE-001` – `RL-SAMPLE-004`)
- `paper_title`: Full manuscript title
- `authors`: Demonstration author list
- `publication_year`: Year of publication
- `research_domain`: Scientific subdomain
- `pdf_filename`: Generated multi-page PDF filename in `data/samples/`
- `source_url`: Local provenance URI
- `license_information`: `CC BY 4.0 (ResearchLens Open Demonstration Corpus)`

## User-Uploaded Manuscripts
User-uploaded PDFs are stored strictly inside `data/uploads/` with SHA-256 deduplication scoped per user ID (`UNIQUE(user_id, file_hash)`), ensuring complete user-level isolation and zero cross-account exposure.
