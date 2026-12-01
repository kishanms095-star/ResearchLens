import { useEffect, useState } from 'react';
import { ArrowRight, BookOpen, Download, FileText, GitCompare, Upload } from 'lucide-react';
import { apiFetch, downloadAuthenticatedBlob } from '../api';
import type { AppView } from '../types';

interface DashboardData {
  stats: {
    totalPapers: number;
    analyzedPapers: number;
    totalComparisons: number;
    totalReports: number;
  };
  recentPapers: Array<{
    id: number;
    title: string;
    authors: string | null;
    publication_year: number | null;
    page_count: number;
    extraction_status: string;
    is_sample: number;
    created_at: string;
  }>;
  recentComparisons: Array<{
    id: number;
    title: string;
    paper_ids_json: string;
    created_at: string;
  }>;
  recentReports: Array<{
    id: number;
    comparison_id: number;
    title: string;
    format: string;
    created_at: string;
  }>;
  recentActivity: Array<{
    id: number;
    action: string;
    entity_type: string;
    details: string | null;
    created_at: string;
  }>;
}

interface DashboardViewProps {
  onNavigate: (view: AppView) => void;
  onOpenPaper: (paperId: number) => void;
  onOpenComparison: (comparisonId: number) => void;
}

export function DashboardView({
  onNavigate,
  onOpenPaper,
  onOpenComparison,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const fetchDashboard = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<DashboardData>('/api/dashboard');
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load dashboard.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDashboard();
  }, []);

  const handleLoadSamples = async () => {
    setLoadingSamples(true);
    setNotice(null);
    setError(null);
    try {
      const res = await apiFetch<{ loaded: Array<{ id: number; title: string }>; skipped: string[] }>(
        '/api/samples/load',
        { method: 'POST', body: JSON.stringify({}) }
      );
      setNotice(
        res.loaded.length > 0
          ? `Loaded and extracted ${res.loaded.length} open-access demonstration papers.`
          : 'All 4 demonstration papers are already in your library.'
      );
      await fetchDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sample corpus.');
    } finally {
      setLoadingSamples(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="h-64 bg-white border border-slate-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Research Overview</h1>
          <p className="text-sm text-slate-600 mt-1">
            Live summary of your uploaded manuscripts, evidence extractions, and comparison sessions.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate('upload')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Upload Papers
          </button>
          <button
            type="button"
            onClick={() => onNavigate('compare')}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <GitCompare className="w-4 h-4" />
            Compare Papers
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-4 rounded-lg border border-emerald-200 bg-emerald-50 text-sm text-emerald-900">
          {notice}
        </div>
      )}

      {/* Real Database KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Total Uploaded Papers</p>
          <p className="font-mono text-3xl font-semibold text-slate-900 tabular-nums mt-2">
            {data?.stats.totalPapers ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Analyzed Papers</p>
          <p className="font-mono text-3xl font-semibold text-slate-900 tabular-nums mt-2">
            {data?.stats.analyzedPapers ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Comparison Sessions</p>
          <p className="font-mono text-3xl font-semibold text-slate-900 tabular-nums mt-2">
            {data?.stats.totalComparisons ?? 0}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <p className="text-xs font-medium text-slate-500">Generated Reports</p>
          <p className="font-mono text-3xl font-semibold text-slate-900 tabular-nums mt-2">
            {data?.stats.totalReports ?? 0}
          </p>
        </div>
      </div>

      {/* Onboarding CTA when library is empty */}
      {(data?.stats.totalPapers ?? 0) === 0 && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900">
              Start with your PDFs or load the Open-Access Sample Corpus
            </h2>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">
              Your database is empty. Upload at least two research-paper PDFs to run page-level
              characteristic extraction and multi-paper comparison, or load our 4 curated demonstration
              papers immediately.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            <button
              type="button"
              disabled={loadingSamples}
              onClick={handleLoadSamples}
              className="px-4 py-2.5 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap"
            >
              {loadingSamples ? 'Extracting Sample Corpus...' : 'Load 4 Sample Papers'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('upload')}
              className="px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap"
            >
              Upload Custom PDFs
            </button>
          </div>
        </div>
      )}

      {/* Two-Column Main Activity Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Recently Uploaded Papers */}
        <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Recently Uploaded Papers
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('library')}
              className="text-xs font-medium text-blue-800 hover:underline inline-flex items-center gap-1"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {!data?.recentPapers.length ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No papers uploaded yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentPapers.map((paper) => (
                <button
                  key={paper.id}
                  type="button"
                  onClick={() => onOpenPaper(paper.id)}
                  className="w-full text-left px-5 py-3.5 hover:bg-slate-50 transition-colors flex items-start justify-between gap-4"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-900 truncate">{paper.title}</p>
                    <p className="text-xs text-slate-500 mt-1 truncate">
                      {paper.authors || 'Authors pending verification'} ·{' '}
                      {paper.publication_year ?? 'Year N/A'} ·{' '}
                      <span className="font-mono tabular-nums">{paper.page_count} pp</span>
                      {paper.is_sample ? ' · Sample Corpus' : ''}
                    </p>
                  </div>
                  <span
                    className={`text-xs font-medium shrink-0 ${
                      paper.extraction_status === 'extracted'
                        ? 'text-emerald-700'
                        : paper.extraction_status === 'scanned_image_only'
                        ? 'text-amber-700'
                        : 'text-red-700'
                    }`}
                  >
                    {paper.extraction_status === 'extracted'
                      ? 'Extracted'
                      : paper.extraction_status === 'scanned_image_only'
                      ? 'OCR Required'
                      : 'Failed'}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>

        {/* Recent Comparisons & Reports */}
        <div className="lg:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Recent Comparison Sessions
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('compare')}
                className="text-xs font-medium text-blue-800 hover:underline"
              >
                New Comparison
              </button>
            </div>
            {!data?.recentComparisons.length ? (
              <div className="p-6 text-sm text-slate-500 text-center">
                No comparisons created yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentComparisons.map((comp) => {
                  const ids = JSON.parse(comp.paper_ids_json) as number[];
                  return (
                    <button
                      key={comp.id}
                      type="button"
                      onClick={() => onOpenComparison(comp.id)}
                      className="w-full text-left px-5 py-3 hover:bg-slate-50 transition-colors flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{comp.title}</p>
                        <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                          {ids.length} papers · {comp.created_at.slice(0, 10)}
                        </p>
                      </div>
                      <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Recent Exported Reports
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="text-xs font-medium text-blue-800 hover:underline"
              >
                Export Center
              </button>
            </div>
            {!data?.recentReports.length ? (
              <div className="p-6 text-sm text-slate-500 text-center">
                No reports exported yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {data.recentReports.map((rep) => (
                  <div
                    key={rep.id}
                    className="px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{rep.title}</p>
                      <p className="text-xs text-slate-500 font-mono uppercase mt-0.5">
                        {rep.format} · {rep.created_at.slice(0, 10)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedBlob(
                          `/api/reports/${rep.id}/download`,
                          `ResearchLens_Report.${rep.format}`
                        )
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-50 rounded-lg shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>

      {/* Recent Activity Log */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Recent Research Activity
          </h2>
          <div className="flex items-center gap-4 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1">
              <FileText className="w-3.5 h-3.5" /> Stored locally in SQLite
            </span>
            <button
              type="button"
              onClick={handleLoadSamples}
              disabled={loadingSamples}
              className="inline-flex items-center gap-1 text-blue-800 font-medium hover:underline"
            >
              <BookOpen className="w-3.5 h-3.5" />
              {loadingSamples ? 'Loading Samples...' : 'Ensure Sample Papers Loaded'}
            </button>
          </div>
        </div>
        {!data?.recentActivity.length ? (
          <div className="p-6 text-sm text-slate-500 text-center">No activity logged yet.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {data.recentActivity.map((act) => (
              <div
                key={act.id}
                className="px-5 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-sm"
              >
                <span className="text-slate-800">{act.details || act.action}</span>
                <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                  {act.created_at}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
