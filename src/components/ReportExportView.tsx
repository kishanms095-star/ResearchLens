import { useEffect, useState, type FormEvent } from 'react';
import { Archive, Download, FileDown } from 'lucide-react';
import { apiFetch, downloadAuthenticatedBlob } from '../api';
import type { GeneratedReport } from '../types';

interface ReportExportViewProps {
  activeComparisonId: number | null;
  onGoCompare: () => void;
}

export function ReportExportView({
  activeComparisonId,
  onGoCompare,
}: ReportExportViewProps) {
  const [comparisons, setComparisons] = useState<Array<{ id: number; title: string; created_at: string }>>([]);
  const [reports, setReports] = useState<GeneratedReport[]>([]);
  const [selectedCompId, setSelectedCompId] = useState<number | ''>(activeComparisonId || '');
  const [projectTitle, setProjectTitle] = useState('');
  const [format, setFormat] = useState<'pdf' | 'csv' | 'xlsx'>('pdf');
  const [exporting, setExporting] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadAll = async () => {
    setLoading(true);
    try {
      const [compsRes, repRes] = await Promise.all([
        apiFetch<{ comparisons: Array<{ id: number; title: string; created_at: string }> }>(
          '/api/comparisons'
        ),
        apiFetch<{ reports: GeneratedReport[] }>('/api/reports'),
      ]);
      setComparisons(compsRes.comparisons);
      setReports(repRes.reports);
      if (!selectedCompId && compsRes.comparisons.length > 0) {
        setSelectedCompId(activeComparisonId || compsRes.comparisons[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load export center.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [activeComparisonId]);

  const handleExport = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedCompId) return;
    setExporting(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ report: GeneratedReport }>('/api/reports/export', {
        method: 'POST',
        body: JSON.stringify({
          comparisonId: Number(selectedCompId),
          format,
          projectTitle: projectTitle.trim() || undefined,
        }),
      });
      await downloadAuthenticatedBlob(
        `/api/reports/${res.report.id}/download`,
        `ResearchLens_Report.${res.report.format}`
      );
      setNotice(`Generated and downloaded ${format.toUpperCase()} report.`);
      await loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Report export failed.');
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Academic Report Generation & Export
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Export full comparative matrices with verbatim evidence quotes, PDF page citations,
          similarity analysis, research gaps, and missing-information summaries.
        </p>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleExport}
          className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5"
        >
          <h2 className="font-display text-base font-semibold text-slate-900">
            Generate New Comparison Report
          </h2>

          {comparisons.length === 0 ? (
            <div className="py-6 text-sm text-slate-600 space-y-3">
              <p>You must run at least one paper comparison before exporting a report.</p>
              <button
                type="button"
                onClick={onGoCompare}
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-800 rounded-lg"
              >
                Create Comparison Session
              </button>
            </div>
          ) : (
            <>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Comparison Session
                </label>
                <select
                  required
                  value={selectedCompId}
                  onChange={(e) => setSelectedCompId(Number(e.target.value))}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  {comparisons.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.created_at.slice(0, 10)})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Report Title (optional override)
                </label>
                <input
                  type="text"
                  value={projectTitle}
                  onChange={(e) => setProjectTitle(e.target.value)}
                  placeholder="Comparative Literature Survey — Evidence Matrix"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <p className="block text-xs font-semibold text-slate-700 mb-2">Export Format</p>
                <div className="grid grid-cols-3 gap-3">
                  {(
                    [
                      { id: 'pdf', label: 'PDF Report', sub: 'Formatted academic layout' },
                      { id: 'xlsx', label: 'Excel (.xlsx)', sub: '4 structured sheets' },
                      { id: 'csv', label: 'CSV Table', sub: 'UTF-8 spreadsheet' },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setFormat(opt.id)}
                      className={`p-3 rounded-lg border text-left transition-colors ${
                        format === opt.id
                          ? 'border-blue-800 bg-blue-50 text-blue-950'
                          : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                      }`}
                    >
                      <p className="text-xs font-semibold">{opt.label}</p>
                      <p className="text-xs text-slate-500 mt-0.5">{opt.sub}</p>
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={exporting}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-50 rounded-lg"
              >
                <FileDown className="w-4 h-4" />
                {exporting ? 'Generating Report...' : `Generate & Download ${format.toUpperCase()}`}
              </button>
            </>
          )}
        </form>

        {/* Export History + Project ZIP Deliverable */}
        <div className="lg:col-span-6 space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Exported Report History
              </h2>
            </div>
            {reports.length === 0 ? (
              <div className="p-6 text-sm text-slate-500 text-center">No exported reports yet.</div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
                {reports.map((rep) => (
                  <div
                    key={rep.id}
                    className="px-5 py-3 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 truncate">{rep.title}</p>
                      <p className="font-mono text-xs text-slate-500 uppercase mt-0.5 tabular-nums">
                        {rep.format} · {rep.created_at}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        downloadAuthenticatedBlob(
                          `/api/reports/${rep.id}/download`,
                          `ResearchLens_${rep.id}.${rep.format}`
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

          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-3">
            <div className="flex items-start gap-3">
              <Archive className="w-5 h-5 text-blue-800 mt-0.5 shrink-0" />
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Complete ResearchLens Project Bundle (ZIP)
                </h2>
                <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                  Download <code className="font-mono">ResearchLens_Complete_Project.zip</code> containing
                  full application source code, documentation (<code className="font-mono">PROJECT_REPORT.md</code>,{' '}
                  <code className="font-mono">TECHNICAL_DOCUMENTATION.md</code>,{' '}
                  <code className="font-mono">EVALUATION_DOCUMENTATION.md</code>), automated tests, and
                  Windows <code className="font-mono">start.bat</code> / <code className="font-mono">stop.bat</code>{' '}
                  automation scripts.
                </p>
              </div>
            </div>
            <a
              href="/api/project-zip"
              download="ResearchLens_Complete_Project.zip"
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 hover:bg-slate-200 border border-slate-300 rounded-lg transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              Download ResearchLens_Complete_Project.zip
            </a>
          </section>
        </div>
      </div>
    </div>
  );
}
