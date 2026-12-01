import { useEffect, useState, type FormEvent } from 'react';
import { ExternalLink, FileSearch, GitCompare, Search, Sparkles, Trash2, Upload } from 'lucide-react';
import { apiFetch } from '../api';
import type { PaperRecord, SemanticSearchResult } from '../types';

interface LibraryViewProps {
  onOpenPaper: (paperId: number) => void;
  onStartComparisonWith: (paperIds: number[]) => void;
  onGoUpload: () => void;
}

export function LibraryView({
  onOpenPaper,
  onStartComparisonWith,
  onGoUpload,
}: LibraryViewProps) {
  const [papers, setPapers] = useState<PaperRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<'all' | 'extracted' | 'review' | 'sample'>('all');
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [semanticQuery, setSemanticQuery] = useState('');
  const [semanticSearching, setSemanticSearching] = useState(false);
  const [semanticResult, setSemanticResult] = useState<SemanticSearchResult | null>(null);
  const [indexingPaperId, setIndexingPaperId] = useState<number | null>(null);

  const loadPapers = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiFetch<{ papers: PaperRecord[] }>('/api/papers');
      setPapers(res.papers);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load library.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPapers();
  }, []);

  const toggleSelect = (id: number) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleDelete = async (id: number) => {
    try {
      await apiFetch(`/api/papers/${id}`, { method: 'DELETE' });
      setConfirmDeleteId(null);
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      await loadPapers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete paper.');
    }
  };

  const handleSemanticSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (semanticQuery.trim().length < 2) return;
    setSemanticSearching(true);
    setError(null);
    try {
      const res = await apiFetch<SemanticSearchResult>('/api/papers/semantic-search', {
        method: 'POST',
        body: JSON.stringify({ query: semanticQuery.trim() }),
      });
      setSemanticResult(res);
      await loadPapers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic File Search failed.');
    } finally {
      setSemanticSearching(false);
    }
  };

  const handleIndexPaper = async (paperId: number) => {
    setIndexingPaperId(paperId);
    setError(null);
    try {
      await apiFetch(`/api/papers/${paperId}/index`, { method: 'POST' });
      await loadPapers();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to index paper.');
    } finally {
      setIndexingPaperId(null);
    }
  };

  const filtered = papers.filter((p) => {
    const q = search.trim().toLowerCase();
    const matchesSearch =
      !q ||
      p.title.toLowerCase().includes(q) ||
      (p.authors || '').toLowerCase().includes(q) ||
      (p.domain || '').toLowerCase().includes(q);
    if (!matchesSearch) return false;
    if (filter === 'extracted') return p.extraction_status === 'extracted';
    if (filter === 'review') return p.metadata_needs_review === 1 || p.extraction_status !== 'extracted';
    if (filter === 'sample') return p.is_sample === 1;
    return true;
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Paper Library</h1>
          <p className="text-sm text-slate-600 mt-1">
            Manage uploaded manuscripts, review extraction coverage, or select two or more papers to compare.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          {selectedIds.length >= 2 && (
            <button
              type="button"
              onClick={() => onStartComparisonWith(selectedIds)}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors whitespace-nowrap"
            >
              <GitCompare className="w-4 h-4" />
              Compare Selected ({selectedIds.length})
            </button>
          )}
          <button
            type="button"
            onClick={onGoUpload}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
          >
            <Upload className="w-4 h-4" />
            Add Papers
          </button>
        </div>
      </div>

      {error && (
        <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Semantic Retrieval Across Library (Gemini File Search) */}
      {papers.some((p) => p.extraction_status === 'extracted') && (
        <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-800" />
              <h2 className="font-display text-base font-bold text-slate-900">
                Semantic Search Across Papers (Gemini File Search)
              </h2>
            </div>
            <span className="text-xs text-slate-500">
              Retrieves grounded passages &amp; PDF page citations across your library
            </span>
          </div>

          <form onSubmit={handleSemanticSearch} className="flex flex-col sm:flex-row gap-3">
            <input
              type="text"
              value={semanticQuery}
              onChange={(e) => setSemanticQuery(e.target.value)}
              placeholder="Ask by meaning: e.g., What datasets, proposed frameworks, or future work are reported?"
              className="flex-1 px-3.5 py-2 text-sm bg-slate-50 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
            />
            <button
              type="submit"
              disabled={semanticSearching || semanticQuery.trim().length < 2}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              {semanticSearching ? 'Searching File Store...' : 'Semantic Search'}
            </button>
          </form>

          {semanticResult && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="p-4 rounded-lg bg-blue-50/70 border border-blue-200 text-sm text-slate-900 leading-relaxed whitespace-pre-line">
                {semanticResult.answer}
              </div>
              {semanticResult.matches.length > 0 && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {semanticResult.matches.map((m, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 flex flex-col justify-between gap-2"
                    >
                      <div>
                        <p className="text-xs font-semibold text-slate-900 line-clamp-1">
                          {m.paperTitle}
                        </p>
                        <p className="font-mono text-xs text-slate-500 mt-0.5">
                          {m.pageNumber ? `Page ${m.pageNumber}` : 'Page N/A'} ·{' '}
                          <span className="text-blue-800 font-semibold">
                            {(m.confidenceScore * 100).toFixed(0)}% conf
                          </span>
                        </p>
                        <p className="text-xs text-slate-700 mt-1.5 line-clamp-3 leading-relaxed">
                          "{m.supportingText}"
                        </p>
                      </div>
                      {m.paperId && (
                        <button
                          type="button"
                          onClick={() => onOpenPaper(m.paperId!)}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-blue-800 hover:underline self-start"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open Paper
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Search & Filter Controls */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-2.5" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by title, author, or domain..."
            className="w-full pl-9 pr-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
          />
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start overflow-x-auto max-w-full">
          {(
            [
              { id: 'all', label: 'All Papers' },
              { id: 'extracted', label: 'Extracted' },
              { id: 'review', label: 'Needs Review' },
              { id: 'sample', label: 'Sample Corpus' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                filter === tab.id
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {loading ? (
        <div className="h-56 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : filtered.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <p className="font-display font-semibold text-slate-900">No matching papers found</p>
          <p className="text-sm text-slate-500 mt-1">
            Upload PDF manuscripts or load the demonstration corpus to begin analysis.
          </p>
          <button
            type="button"
            onClick={onGoUpload}
            className="mt-4 px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg"
          >
            Go to Upload
          </button>
        </div>
      ) : (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4 w-10">Select</th>
                  <th className="py-3 px-4">Paper & Metadata</th>
                  <th className="py-3 px-4 whitespace-nowrap">Pages</th>
                  <th className="py-3 px-4 whitespace-nowrap">Extraction Coverage</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filtered.map((p) => {
                  const canCompare = p.extraction_status === 'extracted';
                  const checked = selectedIds.includes(p.id);
                  return (
                    <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-4 align-top">
                        <input
                          type="checkbox"
                          disabled={!canCompare}
                          checked={checked}
                          onChange={() => toggleSelect(p.id)}
                          aria-label={`Select ${p.title} for comparison`}
                          className="w-4 h-4 mt-1 rounded border-slate-300 text-blue-800 focus:ring-blue-800 disabled:opacity-40"
                        />
                      </td>
                      <td className="py-3.5 px-4 max-w-md">
                        <button
                          type="button"
                          onClick={() => onOpenPaper(p.id)}
                          className="font-semibold text-slate-900 hover:text-blue-800 text-left"
                        >
                          {p.title}
                        </button>
                        <p className="text-xs text-slate-500 mt-1">
                          {p.authors || 'Authors not identified'} · {p.publication_year ?? 'Year N/A'} ·{' '}
                          {p.is_sample ? 'Sample Demonstration Paper' : 'User Upload'}
                        </p>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap align-top">
                        {p.page_count} pp
                      </td>
                      <td className="py-3.5 px-4 text-xs align-top whitespace-nowrap">
                        {p.extraction_status === 'extracted' ? (
                          <div className="space-y-0.5">
                            <p className="font-medium text-emerald-700">
                              <span className="font-mono tabular-nums">{p.supported_count ?? 0}</span> Supported
                            </p>
                            <p className="text-slate-500">
                              <span className="font-mono tabular-nums">{p.review_count ?? 0}</span> Review ·{' '}
                              <span className="font-mono tabular-nums">{p.missing_count ?? 0}</span> Not Found
                            </p>
                            <div className="pt-0.5">
                              {p.file_search_status === 'indexed' ? (
                                <span className="font-mono text-xs text-blue-800">File Search: Indexed</span>
                              ) : (
                                <button
                                  type="button"
                                  disabled={indexingPaperId === p.id}
                                  onClick={() => handleIndexPaper(p.id)}
                                  className="font-mono text-xs text-slate-600 hover:text-blue-800 underline"
                                >
                                  {indexingPaperId === p.id
                                    ? 'Indexing...'
                                    : `File Search: ${p.file_search_status || 'Index Now'}`}
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                          <span className="font-medium text-amber-700">
                            {p.extraction_status === 'scanned_image_only'
                              ? 'Scanned / OCR Needed'
                              : 'Extraction Failed'}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right align-top whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onOpenPaper(p.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-blue-800 hover:bg-blue-50 rounded-lg"
                          >
                            <FileSearch className="w-3.5 h-3.5" />
                            Inspect
                          </button>

                          {confirmDeleteId === p.id ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => handleDelete(p.id)}
                                className="px-2.5 py-1.5 text-xs font-semibold text-white bg-red-700 rounded-lg"
                              >
                                Confirm
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="px-2 py-1.5 text-xs text-slate-600 hover:text-slate-900"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Delete ${p.title}`}
                              onClick={() => setConfirmDeleteId(p.id)}
                              className="p-1.5 text-slate-400 hover:text-red-700 rounded-lg"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
