import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ExternalLink,
  FileDown,
  GitCompare,
  SearchCode,
  X,
} from 'lucide-react';
import { apiFetch } from '../api';
import type {
  ComparisonCell,
  ComparisonSession,
  GapRecord,
  PaperRecord,
} from '../types';

interface ComparisonViewProps {
  preselectedPaperIds?: number[];
  activeComparisonId: number | null;
  onSelectComparison: (id: number | null) => void;
  onOpenPaperAtPage: (paperId: number, pageNumber: number) => void;
  onGoGaps: (comparisonId: number) => void;
  onGoExport: (comparisonId: number) => void;
}

interface SchemaChar {
  key: string;
  label: string;
}

export function ComparisonView({
  preselectedPaperIds = [],
  activeComparisonId,
  onSelectComparison,
  onOpenPaperAtPage,
  onGoGaps,
  onGoExport,
}: ComparisonViewProps) {
  const [papers, setPapers] = useState<PaperRecord[]>([]);
  const [schemaChars, setSchemaChars] = useState<SchemaChar[]>([]);
  const [sessions, setSessions] = useState<Array<{ id: number; title: string; created_at: string }>>([]);

  const [selectedPaperIds, setSelectedPaperIds] = useState<number[]>(preselectedPaperIds);
  const [selectedFields, setSelectedFields] = useState<string[]>([]);
  const [sessionTitle, setSessionTitle] = useState('');

  const [activeSession, setActiveSession] = useState<ComparisonSession | null>(null);
  const [activeGaps, setActiveGaps] = useState<GapRecord[]>([]);
  const [inspectedCell, setInspectedCell] = useState<{
    fieldLabel: string;
    cell: ComparisonCell;
  } | null>(null);

  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (preselectedPaperIds.length >= 2) {
      setSelectedPaperIds(preselectedPaperIds);
    }
  }, [preselectedPaperIds]);

  const loadSetup = async () => {
    setLoading(true);
    try {
      const [papersRes, schemaRes, compsRes] = await Promise.all([
        apiFetch<{ papers: PaperRecord[] }>('/api/papers'),
        apiFetch<{ characteristics: SchemaChar[] }>('/api/characteristics/schema'),
        apiFetch<{ comparisons: Array<{ id: number; title: string; created_at: string }> }>(
          '/api/comparisons'
        ),
      ]);
      const extracted = papersRes.papers.filter((p) => p.extraction_status === 'extracted');
      setPapers(extracted);
      setSchemaChars(schemaRes.characteristics);
      setSelectedFields((prev) =>
        prev.length > 0 ? prev : schemaRes.characteristics.map((c) => c.key)
      );
      setSessions(compsRes.comparisons);

      if (activeComparisonId) {
        await loadSession(activeComparisonId);
      } else if (compsRes.comparisons.length > 0 && preselectedPaperIds.length === 0) {
        await loadSession(compsRes.comparisons[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load comparison workspace.');
    } finally {
      setLoading(false);
    }
  };

  const loadSession = async (id: number) => {
    try {
      const res = await apiFetch<{ comparison: ComparisonSession; gaps: GapRecord[] }>(
        `/api/comparisons/${id}`
      );
      setActiveSession(res.comparison);
      setActiveGaps(res.gaps);
      onSelectComparison(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load comparison session.');
    }
  };

  useEffect(() => {
    loadSetup();
  }, []);

  const togglePaper = (id: number) => {
    setSelectedPaperIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleField = (key: string) => {
    setSelectedFields((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
    );
  };

  const handleRunComparison = async () => {
    if (selectedPaperIds.length < 2) {
      setError('Select at least 2 extracted research papers to compare.');
      return;
    }
    if (selectedFields.length === 0) {
      setError('Select at least 1 research characteristic to compare.');
      return;
    }
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<{ comparison: ComparisonSession; gaps: GapRecord[] }>(
        '/api/comparisons',
        {
          method: 'POST',
          body: JSON.stringify({
            title: sessionTitle.trim() || undefined,
            paperIds: selectedPaperIds,
            selectedFields,
          }),
        }
      );
      setActiveSession(res.comparison);
      setActiveGaps(res.gaps);
      onSelectComparison(res.comparison.id);
      const compsRes = await apiFetch<{
        comparisons: Array<{ id: number; title: string; created_at: string }>;
      }>('/api/comparisons');
      setSessions(compsRes.comparisons);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Comparison failed.');
    } finally {
      setRunning(false);
    }
  };

  if (loading) {
    return <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Evidence-Based Paper Comparison
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Compare extracted characteristics across multiple manuscripts. Click any cell in the matrix
            to trace its verbatim supporting passage and page number.
          </p>
        </div>

        {activeSession && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={() => onGoGaps(activeSession.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg whitespace-nowrap"
            >
              <SearchCode className="w-3.5 h-3.5" />
              Gap Analysis ({activeGaps.length})
            </button>
            <button
              type="button"
              onClick={() => onGoExport(activeSession.id)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg whitespace-nowrap"
            >
              <FileDown className="w-3.5 h-3.5" />
              Export Report
            </button>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Configuration Panel */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 pb-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Configure Comparison Session
          </h2>
          {sessions.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="session-history" className="text-xs text-slate-500 whitespace-nowrap">
                Saved Sessions:
              </label>
              <select
                id="session-history"
                value={activeSession?.id || ''}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  if (val) loadSession(val);
                }}
                className="text-xs bg-white border border-slate-300 rounded-lg px-2.5 py-1.5 max-w-xs truncate"
              >
                {sessions.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.title} ({s.created_at.slice(0, 10)})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {papers.length < 2 ? (
          <p className="text-sm text-slate-600">
            You need at least 2 extracted papers in your library to run a comparative analysis.
          </p>
        ) : (
          <>
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              {/* Select Papers */}
              <div className="lg:col-span-6 space-y-2.5">
                <p className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                  1. Select Papers ({selectedPaperIds.length} selected, min 2)
                </p>
                <div className="border border-slate-200 rounded-lg divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {papers.map((p) => {
                    const checked = selectedPaperIds.includes(p.id);
                    return (
                      <label
                        key={p.id}
                        className={`flex items-start gap-3 px-3.5 py-2.5 cursor-pointer text-sm ${
                          checked ? 'bg-blue-50/60' : 'hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => togglePaper(p.id)}
                          className="mt-1 rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                        />
                        <div className="min-w-0">
                          <p className="font-medium text-slate-900 leading-snug">{p.title}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {p.publication_year ?? 'Year N/A'} · {p.page_count} pp
                          </p>
                        </div>
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Select Characteristics */}
              <div className="lg:col-span-6 space-y-2.5">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-semibold text-slate-700 uppercase tracking-wide">
                    2. Select Characteristics ({selectedFields.length}/{schemaChars.length})
                  </p>
                  <div className="flex items-center gap-3 text-xs">
                    <button
                      type="button"
                      onClick={() => setSelectedFields(schemaChars.map((c) => c.key))}
                      className="text-blue-800 hover:underline"
                    >
                      Select All
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedFields([])}
                      className="text-slate-500 hover:underline"
                    >
                      Clear
                    </button>
                  </div>
                </div>
                <div className="border border-slate-200 rounded-lg p-3 max-h-60 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {schemaChars.map((ch) => (
                    <label key={ch.key} className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={selectedFields.includes(ch.key)}
                        onChange={() => toggleField(ch.key)}
                        className="rounded border-slate-300 text-blue-800 focus:ring-blue-800"
                      />
                      <span>{ch.label}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pt-2">
              <div className="flex-1 max-w-md">
                <label htmlFor="comp-title" className="block text-xs font-semibold text-slate-700 mb-1">
                  Comparison Title (optional)
                </label>
                <input
                  id="comp-title"
                  type="text"
                  value={sessionTitle}
                  onChange={(e) => setSessionTitle(e.target.value)}
                  placeholder="e.g., Literature Review: Evidence Grounding Approaches"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <button
                type="button"
                disabled={running || selectedPaperIds.length < 2 || selectedFields.length === 0}
                onClick={handleRunComparison}
                className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap"
              >
                <GitCompare className="w-4 h-4" />
                {running ? 'Running Comparison...' : 'Run Evidence-Based Comparison'}
              </button>
            </div>
          </>
        )}
      </section>

      {/* Active Comparison Results */}
      {activeSession && (
        <div className="space-y-6">
          {/* Quantitative Similarity Matrix & Transparent Explanation */}
          <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-slate-900">
                {activeSession.title}
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {activeSession.result.summary.totalSelectedFields} characteristics ·{' '}
                {activeSession.result.summary.fieldsWithSharedThemes} shared themes ·{' '}
                {activeSession.result.summary.fieldsWithMissingData} with missing reports
              </span>
            </div>

            <div className="p-4 rounded-lg border border-slate-200 bg-slate-50 text-sm sm:text-base text-slate-700 leading-relaxed">
              <strong className="text-slate-900">Executive Synthesis &amp; Similarity Metric:</strong>{' '}
              {activeSession.result.similarityExplanation}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeSession.result.pairwiseSimilarities.map((pair, idx) => (
                <div key={idx} className="p-4 border border-slate-200 rounded-lg">
                  <p className="text-xs font-medium text-slate-500">Pairwise Lexical Overlap</p>
                  <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                    {pair.cosineSimilarityPercent}%
                  </p>
                  <p className="text-sm font-medium text-slate-800 mt-1.5 line-clamp-2">
                    {pair.paperATitle} <span className="text-slate-400">vs.</span> {pair.paperBTitle}
                  </p>
                  <p className="text-xs sm:text-sm text-slate-500 mt-2">
                    Shared terms: {pair.sharedKeyTerms.join(', ') || 'Minimal overlap'}
                  </p>
                </div>
              ))}
            </div>

            {activeSession.result.commonLimitations &&
              activeSession.result.commonLimitations.length > 0 && (
                <div className="pt-2 space-y-3">
                  <h3 className="font-display text-base font-semibold text-slate-900">
                    Common Limitations Across Compared Papers
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {activeSession.result.commonLimitations.map((lim, i) => (
                      <div key={i} className="p-4 rounded-lg border border-amber-200 bg-amber-50/50 space-y-1.5">
                        <p className="text-sm font-bold text-slate-900">{lim.title}</p>
                        <p className="text-sm text-slate-700 leading-relaxed">{lim.description}</p>
                        <p className="text-xs font-medium text-slate-600">
                          Affected: {lim.affectedPapers.join('; ')}
                        </p>
                        {lim.evidenceQuotes.slice(0, 2).map((q, qi) => (
                          <p key={qi} className="text-xs text-slate-600 italic">
                            "{q}"
                          </p>
                        ))}
                      </div>
                    ))}
                  </div>
                </div>
              )}
          </section>

          {/* Structured Matrix Table */}
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900">
                Characteristic Comparison Matrix
              </h3>
              <span className="text-xs text-slate-500">Click any cell to inspect evidence</span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse min-w-[820px]">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-sm font-semibold text-slate-700">
                    <th className="py-3.5 px-4 w-52 sticky left-0 bg-slate-50 z-10 border-r border-slate-200">
                      Characteristic
                    </th>
                    {activeSession.result.rows[0]?.cells.map((c) => (
                      <th key={c.paperId} className="py-3.5 px-4 min-w-[260px]">
                        {c.paperTitle}
                      </th>
                    ))}
                    <th className="py-3.5 px-4 min-w-[280px]">Cross-Paper Synthesis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 text-sm sm:text-base align-top">
                  {activeSession.result.rows.map((row) => (
                    <tr key={row.fieldKey} className="hover:bg-slate-50/50">
                      <td className="py-4 px-4 font-semibold text-slate-900 sticky left-0 bg-white z-10 border-r border-slate-200">
                        <p className="text-sm sm:text-base">{row.fieldLabel}</p>
                        {row.fieldSimilarityScore !== null && (
                          <p className="font-mono text-xs font-normal text-slate-500 tabular-nums mt-1">
                            Overlap: {row.fieldSimilarityScore}%
                          </p>
                        )}
                      </td>

                      {row.cells.map((cell) => (
                        <td key={cell.paperId} className="p-0">
                          <button
                            type="button"
                            onClick={() =>
                              setInspectedCell({ fieldLabel: row.fieldLabel, cell })
                            }
                            className="w-full h-full text-left p-4 hover:bg-blue-50/50 transition-colors flex flex-col justify-between gap-2.5"
                          >
                            <p
                              className={`text-sm sm:text-[15px] leading-relaxed ${
                                cell.isMissing ? 'text-slate-500 italic' : 'text-slate-800'
                              }`}
                            >
                              {cell.extractedValue}
                            </p>
                            <div className="flex items-center justify-between gap-2 pt-1 font-mono text-xs text-slate-500 tabular-nums">
                              <span>
                                {cell.pageNumber ? `Page ${cell.pageNumber}` : 'No page ref'}
                                {typeof cell.confidenceScore === 'number' && cell.confidenceScore > 0
                                  ? ` · ${(cell.confidenceScore * 100).toFixed(0)}%`
                                  : ''}
                              </span>
                              <span
                                className={
                                  cell.verificationStatus === 'Supported' ||
                                  cell.verificationStatus === 'Verified'
                                    ? 'text-emerald-700 font-medium'
                                    : cell.verificationStatus === 'Needs Review'
                                    ? 'text-amber-700 font-medium'
                                    : 'text-slate-400'
                                }
                              >
                                {cell.verificationStatus}
                              </span>
                            </div>
                          </button>
                        </td>
                      ))}

                      <td className="py-4 px-4 text-sm sm:text-[15px] text-slate-700 leading-relaxed space-y-2.5">
                        {row.similarities.map((s, i) => (
                          <p key={`sim-${i}`}>
                            <strong className="text-slate-900">Similarity:</strong> {s}
                          </p>
                        ))}
                        {row.differences.slice(0, 3).map((d, i) => (
                          <p key={`diff-${i}`}>
                            <strong className="text-slate-900">Difference:</strong> {d}
                          </p>
                        ))}
                        {row.missingPapers.length > 0 && (
                          <p className="text-slate-500">
                            <strong>Missing (not treated as difference):</strong> Not reported in{' '}
                            {row.missingPapers.join(', ')}.
                          </p>
                        )}
                        {row.conflictingFindings.map((cf, i) => (
                          <p key={`cf-${i}`} className="text-amber-800 flex items-start gap-1.5">
                            <AlertTriangle className="w-4 h-4 mt-1 shrink-0" />
                            <span>{cf}</span>
                          </p>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {/* Cell Evidence Drawer Modal */}
      {inspectedCell && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full p-6 space-y-4 shadow-xl">
            <div className="flex items-start justify-between gap-4 pb-3 border-b border-slate-200">
              <div>
                <p className="text-xs font-medium text-blue-800">{inspectedCell.fieldLabel}</p>
                <h3 className="font-display text-base font-bold text-slate-900 mt-0.5">
                  {inspectedCell.cell.paperTitle}
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close evidence dialog"
                onClick={() => setInspectedCell(null)}
                className="p-1 text-slate-400 hover:text-slate-800"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-1.5">
              <h4 className="font-display text-lg font-bold text-slate-900">
                {inspectedCell.fieldLabel}
              </h4>
              <p className="text-base sm:text-[17px] text-slate-900 leading-relaxed">
                {inspectedCell.cell.extractedValue}
              </p>
            </div>

            <div className="space-y-2">
              <p className="text-sm font-semibold text-slate-800">
                Supporting Evidence
              </p>
              {inspectedCell.cell.supportingEvidence ? (
                <blockquote className="p-4 rounded-lg border border-slate-200 bg-slate-50 text-base text-slate-800 leading-relaxed">
                  "{inspectedCell.cell.supportingEvidence}"
                </blockquote>
              ) : (
                <p className="text-base text-slate-500 italic">No verbatim evidence found.</p>
              )}
              <p className="text-sm font-medium text-slate-700 pt-0.5">
                Source:{' '}
                {inspectedCell.cell.pageNumber
                  ? `Page ${inspectedCell.cell.pageNumber}${
                      inspectedCell.cell.sectionHeading
                        ? `. ${inspectedCell.cell.sectionHeading}`
                        : ''
                    }`
                  : 'Not located'}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100 text-xs">
              <div className="space-y-0.5">
                <p className="text-slate-600 inline-flex items-center gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700" />
                  Verification: {inspectedCell.cell.verificationStatus}
                  {typeof inspectedCell.cell.confidenceScore === 'number' &&
                    inspectedCell.cell.confidenceScore > 0 && (
                      <span className="font-mono font-semibold text-blue-800 ml-1">
                        · Confidence {(inspectedCell.cell.confidenceScore * 100).toFixed(0)}%
                      </span>
                    )}
                </p>
              </div>

              {inspectedCell.cell.pageNumber && (
                <button
                  type="button"
                  onClick={() => {
                    const pid = inspectedCell.cell.paperId;
                    const pg = inspectedCell.cell.pageNumber!;
                    setInspectedCell(null);
                    onOpenPaperAtPage(pid, pg);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Open Page {inspectedCell.cell.pageNumber} in PDF Viewer
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
