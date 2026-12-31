# ResearchLens: A Comparative Analysis of Research Papers Using an Evidence-Based Framework
Live Demo of the project:- https://researchlens-jqx0.onrender.com
ResearchLens is a local-first academic literature analysis platform that extracts structured research characteristics from uploaded PDF manuscripts, traces every extracted claim to its exact verbatim passage and PDF page number, compares multiple papers systematically, identifies grounded research gaps, visualizes corpus patterns, and exports formatted academic reports.

## Main Features

1. **Secure Authentication & RBAC**: Scrypt-hashed email/password accounts, user-isolated libraries, login attempt logging, optional Google OAuth / SMTP hooks (never simulated), and role-restricted Administrator Audit dashboard.
2. **PDF Text & Layout Extraction**: Page-by-page extraction via `pdfjs-dist` with coordinate-based two-column reading-order reconstruction, hyphenation cleanup, metadata extraction with manual editing, and explicit scanned/image-only PDF detection.
3. **17-Characteristic Evidence-Based Extraction**: Combines academic section-heading segmentation, rule-based pattern matching, and TF-IDF cosine sentence scoring across 17 characteristics (Objective, Problem, Questions, Hypothesis, Methodology, Design, Dataset, Size, Collection, Algorithms, Tools, Metrics, Results, Findings, Contributions, Limitations, Future Directions).
4. **Evidence Verification & PDF Page Viewer**: Click any extracted characteristic to view its verbatim supporting passage, section heading, page number, verification status (`Supported` / `Needs Review` / `Verified` / `Not Found`), manual edit controls, and integrated PDF.js page viewer.
5. **Multi-Paper Comparison Engine**: Customizable comparison matrix with pairwise TF-IDF cosine similarity (explicitly framed as lexical overlap, not research quality), similarities, differences, divergent outcomes, and isolated missing-information tracking.
6. **4-Tier Research Gap Identification**: Separates explicitly stated gaps, recurring limitations, inferred suggestions (marked for human verification), and under-reported fields requiring further literature review.
7. **Chart.js Visualization Dashboard**: Real-data charts generated exclusively from stored SQLite records.
8. **Report Exports**: Downloadable PDF, CSV, and multi-sheet Excel (`.xlsx`) reports preserving full evidence traceability.

## Technology Stack

- **Backend**: Node.js, Express, TypeScript (`tsx`), SQLite (`better-sqlite3`), `pdfjs-dist`, `pdfkit`, `exceljs`, `multer`
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Chart.js (`react-chartjs-2`), Lucide Icons
- **Database**: Local persistent SQLite (`data/researchlens.db`)

## Prerequisites

- **Node.js 20+** and **npm** (or **bun**)
- **Google Chrome** (recommended browser)
- **Windows 10/11**, macOS, or Linux

## First-Time Setup & Installation

```bash
npm install
cp .env.example .env
```

Optional environment variables in `.env`:
- `ADMIN_PASSCODE`: Optional passcode for claiming administrator privileges. If left empty, the first registered user can claim initial admin access via **Profile & Settings**.
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`: Optional SMTP credentials for password-reset emails.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`: Optional Google OAuth credentials.

## Starting & Stopping on Windows

- **Start**: Double-click `start.bat` in the project root. It verifies Node.js, installs dependencies if `node_modules` is missing, checks `.env`, initializes directories, prevents duplicate instances on port 3000, launches the server, displays both the Local URL and your LAN IP URL, and opens Google Chrome.
- **Stop**: Double-click `stop.bat`. It safely stops only the process listening on ResearchLens's configured port (`3000` by default) while preserving `data/researchlens.db` and all uploaded PDFs.

## Mobile Access on the Same Wi-Fi Network

The server binds to `0.0.0.0:3000` and logs the laptop's LAN IPv4 address on startup (e.g., `http://192.168.1.42:3000`).

1. Connect your Android phone and Windows laptop to the same Wi-Fi network.
2. On Windows, allow inbound TCP traffic on port `3000` for **Private Networks** in Windows Defender Firewall (`New-NetFirewallRule -DisplayName "ResearchLens Port 3000" -Direction Inbound -LocalPort 3000 -Protocol TCP -Action Allow -Profile Private`).
3. Open Chrome on Android and navigate to the LAN URL shown in the terminal. Authentication and user-level isolation remain enforced for all network clients.
project can be seen 
## Database Location

- Persistent SQLite database: `data/researchlens.db`
- Uploaded PDFs: `data/uploads/`
- Generated exports: `data/results/`
- Sample demonstration corpus & manifest: `data/samples/` and `data/sample_manifest.csv`

## Running Tests

```bash
npm run lint
npm run build
npx tsx tests/e2e_api_test.ts

```

## Troubleshooting

- **Port 3000 already in use**: Run `stop.bat` or terminate the existing server process before restarting.
- **Scanned PDF warning**: If a PDF displays `OCR Required`, the document contains rasterized images with no embedded text layer. Run OCR (e.g., Tesseract / OCRmyPDF) locally before uploading.
