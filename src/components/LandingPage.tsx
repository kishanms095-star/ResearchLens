import { useState } from 'react';
import { ArrowRight, BookOpen, CheckCircle2, FileSearch, GitCompare, ShieldCheck } from 'lucide-react';

interface LandingPageProps {
  onNavigateLogin: () => void;
  onNavigateRegister: () => void;
  isAuthenticated: boolean;
  onEnterWorkspace: () => void;
}

export function LandingPage({
  onNavigateLogin,
  onNavigateRegister,
  isAuthenticated,
  onEnterWorkspace,
}: LandingPageProps) {
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [deskImgFailed, setDeskImgFailed] = useState(false);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="border-b border-slate-200 bg-white">
        <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between gap-8">
          <a
            href="#top"
            className="font-display text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0"
          >
            ResearchLens
          </a>

          <nav className="hidden md:flex items-center gap-7 text-sm font-medium text-slate-600">
            <a href="#workflow" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Workflow
            </a>
            <a href="#evidence" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Evidence Engine
            </a>
            <a href="#comparison" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Comparison
            </a>
            <a href="#deliverables" className="hover:text-slate-900 transition-colors whitespace-nowrap shrink-0">
              Deliverables
            </a>
          </nav>

          <div className="flex items-center shrink-0">
            <button
              type="button"
              onClick={isAuthenticated ? onEnterWorkspace : onNavigateLogin}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-800"
            >
              {isAuthenticated ? 'Open Workspace' : 'Sign In'}
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <main id="top" className="flex-1">
        <section className="max-w-7xl mx-auto px-6 pt-12 pb-16 lg:pt-16 lg:pb-24">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-between py-2">
              <div>
                <p className="text-xs font-medium tracking-wide text-slate-500 mb-4">
                  Evidence-Based Academic Literature Platform
                </p>
                <h1
                  className="font-display font-bold tracking-tight text-slate-900 leading-[1.12] mb-6"
                  style={{ fontSize: 'clamp(2.25rem, 3.8vw, 3.5rem)', textWrap: 'balance' }}
                >
                  Compare research papers with verifiable page-level evidence.
                </h1>
                <p className="text-base lg:text-lg text-slate-600 leading-relaxed max-w-xl mb-8">
                  Upload multi-column PDF manuscripts, extract 18 structured research characteristics,
                  inspect verbatim supporting quotes tied to exact PDF pages, identify grounded
                  research gaps, and export academic comparison reports without fabricated citations.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <button
                  type="button"
                  onClick={isAuthenticated ? onEnterWorkspace : onNavigateRegister}
                  className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {isAuthenticated ? 'Go to Dashboard' : 'Create Researcher Account'}
                  <ArrowRight className="w-4 h-4" />
                </button>
                {!isAuthenticated && (
                  <button
                    type="button"
                    onClick={onNavigateLogin}
                    className="inline-flex items-center gap-2 px-5 py-3 text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Sign In to Existing Library
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-6">
              <div className="h-full min-h-[300px] lg:min-h-[400px] rounded-xl border border-slate-200 bg-white overflow-hidden">
                {!heroImgFailed ? (
                  <img
                    src="/src/assets/images/hero_research_archive_1795566278599.jpg"
                    alt="University research desk with printed academic manuscripts and comparative analysis table"
                    referrerPolicy="no-referrer"
                    onError={() => setHeroImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-slate-100 text-slate-600">
                    <BookOpen className="w-10 h-10 mb-3 text-blue-800" />
                    <p className="font-display font-semibold text-slate-900">ResearchLens Analysis Suite</p>
                    <p className="text-sm text-slate-500 mt-1">Structured PDF comparison and evidence traceability</p>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* Grounded Platform Guarantees Row */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-6 mt-12 pt-10 border-t border-slate-200">
            <div>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">18</p>
              <p className="text-sm text-slate-600 mt-1">Structured research characteristics extracted per paper</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">100%</p>
              <p className="text-sm text-slate-600 mt-1">Page-indexed verbatim evidence traceability</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">4-Tier</p>
              <p className="text-sm text-slate-600 mt-1">Explicit, recurring, inferred, and review gap taxonomy</p>
            </div>
            <div>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums">3 Formats</p>
              <p className="text-sm text-slate-600 mt-1">Academic PDF, CSV, and Excel report exports</p>
            </div>
          </div>
        </section>

        {/* Workflow Capabilities */}
        <section id="workflow" className="border-t border-slate-200 bg-white py-16">
          <div className="max-w-7xl mx-auto px-6">
            <div className="max-w-2xl mb-12">
              <h2 className="font-display text-2xl lg:text-3xl font-bold text-slate-900 tracking-tight">
                Designed for systematic, reproducible literature synthesis.
              </h2>
              <p className="text-slate-600 mt-3 leading-relaxed">
                Every stage separates explicit author statements from automated semantic inferences and
                reports missing fields honestly instead of filling blanks.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="p-6 border border-slate-200 rounded-xl bg-slate-50">
                <p className="font-mono text-xs font-medium text-blue-800 mb-2">01. PDF Layout Extraction</p>
                <h3 className="font-display text-lg font-semibold text-slate-900 mb-2">
                  Page-Preserved Two-Column Reconstruction
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Reconstructs reading order across single and two-column IEEE/ACM layouts while preserving
                  page numbers and detecting image-only scanned PDFs that require OCR.
                </p>
              </div>

              <div id="evidence" className="p-6 border border-slate-200 rounded-xl bg-slate-50">
                <p className="font-mono text-xs font-medium text-blue-800 mb-2">02. Evidence Grounding</p>
                <h3 className="font-display text-lg font-semibold text-slate-900 mb-2">
                  Click-to-Verify Source Citations
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Every extracted objective, dataset, algorithm, metric, and limitation displays its verbatim
                  supporting passage, section heading, page number, and direct PDF page preview.
                </p>
              </div>

              <div id="comparison" className="p-6 border border-slate-200 rounded-xl bg-slate-50">
                <p className="font-mono text-xs font-medium text-blue-800 mb-2">03. Comparative Engine</p>
                <h3 className="font-display text-lg font-semibold text-slate-900 mb-2">
                  Multi-Paper Matrix & Lexical Similarity
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Select multiple papers and customizable characteristics to inspect shared themes,
                  distinct methodologies, divergent outcomes, and isolated missing-field summaries.
                </p>
              </div>

              <div id="deliverables" className="p-6 border border-slate-200 rounded-xl bg-slate-50">
                <p className="font-mono text-xs font-medium text-blue-800 mb-2">04. Gap & Report Pipeline</p>
                <h3 className="font-display text-lg font-semibold text-slate-900 mb-2">
                  Verifiable Gaps & Academic Exports
                </h3>
                <p className="text-sm text-slate-600 leading-relaxed">
                  Distinguishes stated future directions from inferred observations requiring human review,
                  visualizes stored corpus distributions with Chart.js, and exports PDF/CSV/XLSX reports.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* Proof & Evidence Architecture Split */}
        <section className="border-t border-slate-200 bg-slate-50 py-16">
          <div className="max-w-7xl mx-auto px-6 grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
            <div className="lg:col-span-5">
              <div className="h-full min-h-[260px] rounded-xl border border-slate-200 bg-white overflow-hidden">
                {!deskImgFailed ? (
                  <img
                    src="/src/assets/images/evidence_annotation_desk_1795566279306.jpg"
                    alt="Annotated peer-reviewed research papers with margin verification notes"
                    referrerPolicy="no-referrer"
                    onError={() => setDeskImgFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-slate-100 text-slate-600">
                    <FileSearch className="w-10 h-10 mb-3 text-blue-800" />
                    <p className="font-display font-semibold text-slate-900">Source-Grounded Verification</p>
                  </div>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-col justify-center">
              <h2 className="font-display text-2xl font-bold text-slate-900 mb-4">
                Zero fabricated citations. Local-first privacy.
              </h2>
              <p className="text-slate-600 leading-relaxed mb-6">
                ResearchLens operates locally on your SQLite workspace without requiring paid LLM APIs or
                mandatory cloud sign-ins. When a characteristic is absent from a manuscript, it is marked
                explicitly as unreported rather than guessed.
              </p>
              <ul className="space-y-3 text-sm text-slate-700">
                <li className="flex items-start gap-2.5">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 mt-0.5 shrink-0" />
                  <span>User-isolated paper libraries protected by scrypt password hashing and Bearer sessions</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <GitCompare className="w-4 h-4 text-blue-800 mt-0.5 shrink-0" />
                  <span>Built-in 4-paper open-access demonstration corpus ready for immediate testing</span>
                </li>
                <li className="flex items-start gap-2.5">
                  <ShieldCheck className="w-4 h-4 text-slate-700 mt-0.5 shrink-0" />
                  <span>Includes automated precision/recall/F1 evaluation benchmark and downloadable project ZIP</span>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-slate-200 bg-white py-8">
        <div className="max-w-7xl mx-auto px-6 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-slate-500">
          <p>ResearchLens — Evidence-Based Comparative Research Paper Analysis</p>
          <div className="flex items-center gap-6">
            <a href="/api/project-zip" className="hover:text-slate-900 transition-colors">
              Download Project ZIP
            </a>
            <button type="button" onClick={onNavigateLogin} className="hover:text-slate-900 transition-colors">
              Sign In
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
