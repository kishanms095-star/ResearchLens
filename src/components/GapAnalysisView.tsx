import { useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, ExternalLink, SearchCode } from 'lucide-react';
import { apiFetch } from '../api';
import type { ComparisonSession, GapRecord } from '../types';

interface GapAnalysisViewProps {
  activeComparisonId: number | null;
  onSelectComparison: (id: number) => void;
  onOpenPaperAtPage: (paperId: number, pageNumber: number) => void;
  onGoCompare: () => void;
}

interface GapEvidenceRef {
  paperId: number;
  paperTitle: string;
  pageNumber: number | null;
  sectionHeading: string | null;
  quote: string;
}

export function GapAnalysisView({
  activeComparisonId,
  onSelectComparison,
  onOpenPaperAtPage,
  onGoCompare,
}: GapAnalysisViewProps) {
  const [comparisons, setComparisons] = useState<Array<{ id: number; title: string; created_at: string }>>([]);
  const [gaps, setGaps] = useState<GapRecord[]>([]);
  const [activeTitle, setActiveTitle] = useState('');
  const [filterType, setFilterType] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = async (compId: number | null) => {
    setLoading(true);
    setError(null);
    try {
      const listRes = await apiFetch<{
        comparisons: Array<{ id: number; title: string; created_at: string }>;
      }>('/api/comparisons');
      setComparisons(listRes.comparisons);

      const targetId = compId || listRes.comparisons[0]?.id || null;
      if (targetId) {
        onSelectComparison(targetId);
        const detail = await apiFetch<{ comparison: ComparisonSession; gaps: GapRecord[] }>(
          `/api/comparisons/${targetId}`
        );
        setActiveTitle(detail.comparison.title);
        setGaps(detail.gaps);
      } else {
        setGaps([]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load gap analysis.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(activeComparisonId);
  }, [activeComparisonId]);

  const toggleVerify = async (gap: GapRecord) => {
    try {
      const res = await apiFetch<{ gap: GapRecord }>(`/api/gaps/${gap.id}/verify`, {
        method: 'PATCH',
        body: JSON.stringify({ verified: gap.verified_by_user !== 1 }),
      });
      setGaps((prev) => prev.map((g) => (g.id === gap.id ? res.gap : g)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update verification.');
    }
  };

  const labelForType = (t: GapRecord['gap_type']) => {
    switch (t) {
      case 'explicit':
        return 'Explicitly Stated Gap / Future Work';
      case 'recurring_limitation':
        return 'Recurring Limitation Across Papers';
      case 'inferred':
        return 'Inferred Observation (Requires Verification)';
      case 'needs_literature_review':
        return 'Requires Further Literature Review';
    }
  };

  const filteredGaps =
    filterType === 'all' ? gaps : gaps.filter((g) => g.gap_type === filterType);

  if (loading) {
    return <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Research Gap & Pattern Identification
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Separates author-stated gaps and recurring limitations from inferred cross-paper suggestions
            that require researcher verification.
          </p>
        </div>

        {comparisons.length > 0 && (
          <select
            value={activeComparisonId || comparisons[0].id}
            onChange={(e) => loadData(Number(e.target.value))}
            className="text-sm bg-white border border-slate-300 rounded-lg px-3 py-2 max-w-xs"
          >
            {comparisons.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && (
        <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {comparisons.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <SearchCode className="w-8 h-8 text-blue-800 mx-auto mb-3" />
          <p className="font-display text-lg font-semibold text-slate-900">
            No Comparison Session Selected
          </p>
          <p className="text-sm text-slate-500 mt-1">
            Run a multi-paper comparison first to identify grounded research gaps and recurring limitations.
          </p>
          <button
            type="button"
            onClick={onGoCompare}
            className="mt-4 px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg"
          >
            Go to Paper Comparison
          </button>
        </div>
      ) : (
        <>
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <p className="text-sm font-medium text-slate-700">
              Session: <span className="font-semibold text-slate-900">{activeTitle}</span>
            </p>
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto max-w-full">
              {[
                { id: 'all', label: `All (${gaps.length})` },
                { id: 'explicit', label: 'Explicit' },
                { id: 'recurring_limitation', label: 'Recurring Limitations' },
                { id: 'inferred', label: 'Inferred' },
                { id: 'needs_literature_review', label: 'Needs Review' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setFilterType(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
                    filterType === t.id
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4">
            {filteredGaps.map((gap) => {
              const evidenceList = JSON.parse(gap.evidence_json) as GapEvidenceRef[];
              return (
                <article
                  key={gap.id}
                  className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-3">
                        <p
                          className={`text-sm font-semibold ${
                            gap.gap_type === 'explicit'
                              ? 'text-emerald-700'
                              : gap.gap_type === 'inferred'
                              ? 'text-amber-700'
                              : 'text-blue-800'
                          }`}
                        >
                          {labelForType(gap.gap_type)}
                        </p>
                        {typeof gap.confidence_score === 'number' && gap.confidence_score > 0 && (
                          <span className="font-mono text-xs font-semibold text-blue-800">
                            Confidence {(gap.confidence_score * 100).toFixed(0)}%
                          </span>
                        )}
                      </div>
                      <h2 className="font-display text-xl font-bold text-slate-900 mt-1">
                        {gap.title}
                      </h2>
                    </div>

                    <button
                      type="button"
                      onClick={() => toggleVerify(gap)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border shrink-0 transition-colors ${
                        gap.verified_by_user === 1
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                          : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                      }`}
                    >
                      {gap.verified_by_user === 1 ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Verified by Researcher
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-3.5 h-3.5" />
                          Mark Human Verified
                        </>
                      )}
                    </button>
                  </div>

                  <p className="text-base sm:text-[17px] text-slate-800 leading-relaxed">{gap.description}</p>

                  <div className="border-t border-slate-100 pt-4 space-y-2.5">
                    <p className="text-xs font-semibold text-slate-500 uppercase">
                      Supporting Evidence & Paper References
                    </p>
                    {evidenceList.map((ev, idx) => (
                      <div
                        key={idx}
                        className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900">
                            {ev.paperTitle}{' '}
                            <span className="font-mono font-normal text-slate-500">
                              · {ev.pageNumber ? `Page ${ev.pageNumber}` : 'Page not located'}
                              {ev.sectionHeading ? ` (${ev.sectionHeading})` : ''}
                            </span>
                          </p>
                          <p className="text-sm sm:text-base text-slate-700 mt-1.5 italic leading-relaxed">"{ev.quote}"</p>
                        </div>
                        {ev.pageNumber && (
                          <button
                            type="button"
                            onClick={() => onOpenPaperAtPage(ev.paperId, ev.pageNumber!)}
                            className="inline-flex items-center gap-1 text-sm font-semibold text-blue-800 hover:underline shrink-0"
                          >
                            <ExternalLink className="w-4 h-4" />
                            Page {ev.pageNumber}
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
