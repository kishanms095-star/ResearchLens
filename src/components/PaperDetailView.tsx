import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  ExternalLink,
  FileText,
  HelpCircle,
  RefreshCw,
  Search,
} from 'lucide-react';
import { apiFetch } from '../api';
import type {
  CharacteristicRecord,
  PaperPageRecord,
  PaperRecord,
  SemanticSearchResult,
} from '../types';
import { PdfPageViewer } from './PdfPageViewer';

interface PaperDetailViewProps {
  paperId: number | null;
  initialPdfPage?: number;
  onSelectAnotherPaper: (id: number) => void;
  onComparePaper: (paperId: number) => void;
}

export function PaperDetailView({
  paperId,
  initialPdfPage,
  onSelectAnotherPaper,
  onComparePaper,
}: PaperDetailViewProps) {
  const [papersList, setPapersList] = useState<PaperRecord[]>([]);
  const [paper, setPaper] = useState<PaperRecord | null>(null);
  const [pages, setPages] = useState<PaperPageRecord[]>([]);
  const [characteristics, setCharacteristics] = useState<CharacteristicRecord[]>([]);
  const [activeCharId, setActiveCharId] = useState<number | null>(null);
  const [subTab, setSubTab] = useState<'evidence' | 'search' | 'pages' | 'pdf' | 'metadata'>('evidence');
  const [evidenceViewMode, setEvidenceViewMode] = useState<'inspector' | 'full'>('inspector');
  const [pdfTargetPage, setPdfTargetPage] = useState<number>(initialPdfPage || 1);
  const [pdfHighlight, setPdfHighlight] = useState<string>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Edit Evidence Form State
  const [editingEvidence, setEditingEvidence] = useState(false);
  const [editValue, setEditValue] = useState('');
  const [editQuote, setEditQuote] = useState('');
  const [editPage, setEditPage] = useState('');
  const [editSection, setEditSection] = useState('');
  const [editStatus, setEditStatus] = useState<'Supported' | 'Needs Review' | 'Verified' | 'Not Found'>('Verified');
  const [savingChar, setSavingChar] = useState(false);

  // Edit Metadata Form State
  const [metaTitle, setMetaTitle] = useState('');
  const [metaAuthors, setMetaAuthors] = useState('');
  const [metaYear, setMetaYear] = useState('');
  const [metaDomain, setMetaDomain] = useState('');
  const [metaAbstract, setMetaAbstract] = useState('');
  const [savingMeta, setSavingMeta] = useState(false);
  const [reanalyzing, setReanalyzing] = useState(false);

  // Gemini File Search State
  const [indexingSearch, setIndexingSearch] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchResult, setSearchResult] = useState<SemanticSearchResult | null>(null);

  useEffect(() => {
    apiFetch<{ papers: PaperRecord[] }>('/api/papers')
      .then((res) => {
        setPapersList(res.papers);
        if (!paperId && res.papers.length > 0) {
          onSelectAnotherPaper(res.papers[0].id);
        }
      })
      .catch(() => {});
  }, [paperId, onSelectAnotherPaper]);

  const loadPaperDetails = async (id: number) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        paper: PaperRecord;
        pages: PaperPageRecord[];
        characteristics: CharacteristicRecord[];
      }>(`/api/papers/${id}`);
      setPaper(res.paper);
      setPages(res.pages);
      setCharacteristics(res.characteristics);
      if (res.characteristics.length > 0) {
        setActiveCharId(res.characteristics[0].id);
      }
      setMetaTitle(res.paper.title);
      setMetaAuthors(res.paper.authors || '');
      setMetaYear(res.paper.publication_year ? String(res.paper.publication_year) : '');
      setMetaDomain(res.paper.domain || '');
      setMetaAbstract(res.paper.abstract || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load paper details.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (paperId) {
      loadPaperDetails(paperId);
      if (initialPdfPage) {
        setPdfTargetPage(initialPdfPage);
        setSubTab('pdf');
      }
    } else {
      setLoading(false);
    }
  }, [paperId, initialPdfPage]);

  const activeChar = characteristics.find((c) => c.id === activeCharId) || null;

  const beginEditChar = (ch: CharacteristicRecord) => {
    setEditValue(ch.extracted_value);
    setEditQuote(ch.supporting_evidence || '');
    setEditPage(ch.page_number ? String(ch.page_number) : '');
    setEditSection(ch.section_heading || '');
    setEditStatus(ch.verification_status === 'Not Found' ? 'Verified' : ch.verification_status);
    setEditingEvidence(true);
  };

  const handleSaveChar = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChar) return;
    setSavingChar(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ characteristic: CharacteristicRecord }>(
        `/api/characteristics/${activeChar.id}`,
        {
          method: 'PATCH',
          body: JSON.stringify({
            extractedValue: editValue,
            supportingEvidence: editQuote,
            pageNumber: editPage ? Number(editPage) : null,
            sectionHeading: editSection,
            verificationStatus: editStatus,
          }),
        }
      );
      setCharacteristics((prev) =>
        prev.map((c) => (c.id === res.characteristic.id ? res.characteristic : c))
      );
      setEditingEvidence(false);
      setNotice(`Updated evidence verification for "${res.characteristic.field_label}".`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update characteristic.');
    } finally {
      setSavingChar(false);
    }
  };

  const handleSaveMetadata = async (e: FormEvent) => {
    e.preventDefault();
    if (!paper) return;
    setSavingMeta(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ paper: PaperRecord }>(`/api/papers/${paper.id}/metadata`, {
        method: 'PATCH',
        body: JSON.stringify({
          title: metaTitle,
          authors: metaAuthors,
          publicationYear: metaYear ? Number(metaYear) : null,
          domain: metaDomain,
          abstract: metaAbstract,
        }),
      });
      setPaper(res.paper);
      setNotice('Paper metadata updated and verified.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update metadata.');
    } finally {
      setSavingMeta(false);
    }
  };

  const handleReanalyze = async () => {
    if (!paper) return;
    setReanalyzing(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{ characteristics: CharacteristicRecord[] }>(
        `/api/papers/${paper.id}/reanalyze`,
        { method: 'POST' }
      );
      setCharacteristics(res.characteristics);
      if (res.characteristics.length > 0) setActiveCharId(res.characteristics[0].id);
      setNotice('Re-ran NLP section and semantic evidence extraction on extracted pages.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to reanalyze paper.');
    } finally {
      setReanalyzing(false);
    }
  };

  const handleIndexFileSearch = async () => {
    if (!paper) return;
    setIndexingSearch(true);
    setError(null);
    setNotice(null);
    try {
      const res = await apiFetch<{
        fileSearchStatus: 'indexed' | 'indexing' | 'failed';
        fileSearchDocName: string | null;
        error: string | null;
      }>(`/api/papers/${paper.id}/index`, { method: 'POST' });
      setPaper((prev) =>
        prev
          ? {
              ...prev,
              file_search_status: res.fileSearchStatus,
              file_search_doc_name: res.fileSearchDocName,
              file_search_error: res.error,
            }
          : prev
      );
      if (res.fileSearchStatus === 'failed') {
        setError(res.error || 'File Search indexing failed.');
      } else {
        setNotice(
          res.fileSearchStatus === 'indexed'
            ? 'Document indexed in Gemini File Search and ready for semantic retrieval.'
            : 'Document submitted to Gemini File Search and indexing in background.'
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to index paper in File Search.');
    } finally {
      setIndexingSearch(false);
    }
  };

  const handleSemanticSearch = async (e: FormEvent) => {
    e.preventDefault();
    if (!paper || searchQuery.trim().length < 2) return;
    setSearching(true);
    setError(null);
    try {
      const res = await apiFetch<SemanticSearchResult>('/api/papers/semantic-search', {
        method: 'POST',
        body: JSON.stringify({ query: searchQuery.trim(), paperId: paper.id }),
      });
      setSearchResult(res);
      setPaper((prev) => (prev ? { ...prev, file_search_status: 'indexed' } : prev));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Semantic File Search failed.');
    } finally {
      setSearching(false);
    }
  };

  const openPageInViewer = (pageNum: number | null, quote?: string | null) => {
    setPdfTargetPage(pageNum || 1);
    setPdfHighlight(quote || '');
    setSubTab('pdf');
  };

  if (!paperId && papersList.length === 0 && !loading) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <p className="font-display text-lg font-semibold text-slate-900">No Papers Available</p>
        <p className="text-sm text-slate-500 mt-1">
          Upload a research PDF or load the open-access sample corpus first.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Paper Switcher & Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-3 mb-2">
            <label htmlFor="paper-switcher" className="text-xs font-medium text-slate-500 shrink-0">
              Active Paper:
            </label>
            <select
              id="paper-switcher"
              value={paperId || ''}
              onChange={(e) => onSelectAnotherPaper(Number(e.target.value))}
              className="text-sm bg-white border border-slate-300 rounded-lg px-3 py-1.5 max-w-md truncate focus:outline-none focus:ring-2 focus:ring-blue-800"
            >
              {papersList.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
          {paper && (
            <>
              <h1 className="font-display text-xl lg:text-2xl font-bold text-slate-900">
                {paper.title}
              </h1>
              <p className="text-sm text-slate-600 mt-1">
                {paper.authors || 'Authors not identified'} · {paper.publication_year ?? 'Year N/A'} ·{' '}
                <span className="font-mono tabular-nums">{paper.page_count} pages</span> ·{' '}
                {paper.is_sample ? 'Sample Demonstration Paper' : 'User Upload'}
              </p>
            </>
          )}
        </div>

        {paper && (
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={handleReanalyze}
              disabled={reanalyzing || paper.extraction_status !== 'extracted'}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${reanalyzing ? 'animate-spin' : ''}`} />
              {reanalyzing ? 'Analyzing with AI...' : 'Re-Run AI Analysis'}
            </button>
            <button
              type="button"
              onClick={() => onComparePaper(paper.id)}
              disabled={paper.extraction_status !== 'extracted'}
              className="px-3.5 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-50 rounded-lg whitespace-nowrap"
            >
              Compare With Others
            </button>
          </div>
        )}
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

      {paper && paper.extraction_status === 'scanned_image_only' && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-950">
          <strong>Scanned / Image-Only PDF Detected:</strong> {paper.extraction_error}
        </div>
      )}

      {paper && paper.metadata_needs_review === 1 && (
        <div className="p-4 rounded-xl border border-amber-200 bg-amber-50 text-sm text-amber-950 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <span>
            Automatic metadata extraction flagged uncertainty for title, authors, year, or abstract.
          </span>
          <button
            type="button"
            onClick={() => setSubTab('metadata')}
            className="text-xs font-semibold underline shrink-0"
          >
            Review & Correct Metadata
          </button>
        </div>
      )}

      {/* Segmented Sub-Navigation */}
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg self-start overflow-x-auto max-w-full">
        {(
          [
            { id: 'evidence', label: `Extraction & Evidence (${characteristics.length || 18})` },
            { id: 'search', label: 'Semantic File Search' },
            { id: 'pages', label: `Page-by-Page Text (${pages.length})` },
            { id: 'pdf', label: 'PDF Page Viewer' },
            { id: 'metadata', label: 'Edit Metadata' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setSubTab(t.id)}
            className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
              subTab === t.id
                ? 'bg-white text-slate-900 shadow-sm'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
      ) : (
        <>
          {/* TAB 1: Characteristics + Evidence Verification Split */}
          {subTab === 'evidence' && (
            <div className="space-y-4">
              {characteristics.length > 0 && (
                <div className="flex items-center justify-between">
                  <p className="text-xs text-slate-500">
                    Structured analysis generated with Gemini AI &amp; page-level verification
                  </p>
                  <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                    <button
                      type="button"
                      onClick={() => setEvidenceViewMode('inspector')}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        evidenceViewMode === 'inspector'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      Split Inspector
                    </button>
                    <button
                      type="button"
                      onClick={() => setEvidenceViewMode('full')}
                      className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                        evidenceViewMode === 'full'
                          ? 'bg-white text-slate-900 shadow-sm'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      All Findings View
                    </button>
                  </div>
                </div>
              )}

              {evidenceViewMode === 'full' ? (
                <div className="space-y-4">
                  {characteristics.map((ch) => (
                    <article
                      key={ch.id}
                      className="bg-white border border-slate-200 rounded-xl p-6 space-y-4"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="space-y-1.5 flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-3">
                            <h2 className="font-display text-xl font-bold text-slate-900">
                              {ch.field_label}
                            </h2>
                            {ch.confidence_score > 0 && (
                              <span className="font-mono text-xs font-semibold text-blue-800">
                                Confidence: {(ch.confidence_score * 100).toFixed(0)}%
                              </span>
                            )}
                          </div>
                          <p className="text-base sm:text-lg text-slate-900 leading-relaxed">
                            {ch.extracted_value}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveCharId(ch.id);
                            setEvidenceViewMode('inspector');
                            beginEditChar(ch);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                          Verify / Edit
                        </button>
                      </div>

                      <div className="pt-3 border-t border-slate-100 space-y-2">
                        <p className="text-sm font-semibold text-slate-800">Supporting Evidence</p>
                        {ch.supporting_evidence ? (
                          <blockquote className="p-4 rounded-lg border border-slate-200 bg-slate-50 text-base text-slate-800 leading-relaxed">
                            "{ch.supporting_evidence}"
                          </blockquote>
                        ) : (
                          <p className="text-base text-slate-500 italic">
                            No supporting sentence located in the extracted text.
                          </p>
                        )}
                        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                          <p className="text-sm font-medium text-slate-700">
                            Source:{' '}
                            {ch.page_number
                              ? `Page ${ch.page_number}${ch.section_heading ? `. ${ch.section_heading}` : ''}`
                              : 'Not located in paper'}
                          </p>
                          {ch.page_number && (
                            <button
                              type="button"
                              onClick={() => openPageInViewer(ch.page_number, ch.supporting_evidence)}
                              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-800 hover:underline"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Open Page {ch.page_number}
                            </button>
                          )}
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
              {/* Characteristic Selector List */}
              <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-4 py-3 border-b border-slate-200 bg-slate-50">
                  <p className="text-xs font-semibold text-slate-700">
                    Click any characteristic to inspect source evidence
                  </p>
                </div>
                {characteristics.length === 0 ? (
                  <div className="p-6 text-sm text-slate-500">
                    No characteristics extracted (PDF lacks extractable text).
                  </div>
                ) : (
                  <div className="divide-y divide-slate-100 max-h-[680px] overflow-y-auto">
                    {characteristics.map((ch) => {
                      const active = ch.id === activeCharId;
                      return (
                        <button
                          key={ch.id}
                          type="button"
                          onClick={() => {
                            setActiveCharId(ch.id);
                            setEditingEvidence(false);
                          }}
                          className={`w-full text-left px-4 py-3 transition-colors ${
                            active ? 'bg-blue-50/80' : 'hover:bg-slate-50'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm font-semibold text-slate-900">
                              {ch.field_label}
                            </span>
                            <span
                              className={`text-xs font-medium shrink-0 inline-flex items-center gap-1 ${
                                ch.verification_status === 'Supported' ||
                                ch.verification_status === 'Verified'
                                  ? 'text-emerald-700'
                                  : ch.verification_status === 'Needs Review'
                                  ? 'text-amber-700'
                                  : 'text-slate-500'
                              }`}
                            >
                              {ch.verification_status === 'Supported' ||
                              ch.verification_status === 'Verified' ? (
                                <CheckCircle2 className="w-3.5 h-3.5" />
                              ) : ch.verification_status === 'Needs Review' ? (
                                <AlertCircle className="w-3.5 h-3.5" />
                              ) : (
                                <HelpCircle className="w-3.5 h-3.5" />
                              )}
                              {ch.verification_status}
                            </span>
                          </div>
                          <p className="text-sm text-slate-600 mt-1 line-clamp-2 leading-snug">
                            {ch.extracted_value}
                          </p>
                          <div className="flex items-center justify-between gap-2 font-mono text-xs text-slate-500 mt-1.5 tabular-nums">
                            <span className="truncate">
                              {ch.page_number ? `Page ${ch.page_number}` : 'No page reference'}
                              {ch.section_heading ? ` · ${ch.section_heading}` : ''}
                            </span>
                            {ch.confidence_score > 0 && (
                              <span className="shrink-0 font-semibold text-blue-800">
                                {(ch.confidence_score * 100).toFixed(0)}% conf
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right Side: Evidence Display & Verification Inspector */}
              <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6">
                {!activeChar ? (
                  <p className="text-sm text-slate-500">Select a characteristic on the left.</p>
                ) : editingEvidence ? (
                  <form onSubmit={handleSaveChar} className="space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-slate-200">
                      <h2 className="font-display text-lg font-bold text-slate-900">
                        Verify & Correct: {activeChar.field_label}
                      </h2>
                      <button
                        type="button"
                        onClick={() => setEditingEvidence(false)}
                        className="text-xs text-slate-500 hover:text-slate-900"
                      >
                        Cancel
                      </button>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Extracted Information
                      </label>
                      <textarea
                        rows={3}
                        required
                        value={editValue}
                        onChange={(e) => setEditValue(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">
                        Supporting Evidence (Verbatim Passage from Paper)
                      </label>
                      <textarea
                        rows={3}
                        value={editQuote}
                        onChange={(e) => setEditQuote(e.target.value)}
                        className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
                      />
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          PDF Page Number
                        </label>
                        <input
                          type="number"
                          min={1}
                          value={editPage}
                          onChange={(e) => setEditPage(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Section Heading
                        </label>
                        <input
                          type="text"
                          value={editSection}
                          onChange={(e) => setEditSection(e.target.value)}
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold text-slate-700 mb-1">
                          Verification Status
                        </label>
                        <select
                          value={editStatus}
                          onChange={(e) =>
                            setEditStatus(
                              e.target.value as 'Supported' | 'Needs Review' | 'Verified' | 'Not Found'
                            )
                          }
                          className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                        >
                          <option value="Verified">Verified</option>
                          <option value="Supported">Supported</option>
                          <option value="Needs Review">Needs Review</option>
                          <option value="Not Found">Not Found</option>
                        </select>
                      </div>
                    </div>

                    <div className="flex justify-end gap-3 pt-2">
                      <button
                        type="submit"
                        disabled={savingChar}
                        className="px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg"
                      >
                        {savingChar ? 'Saving...' : 'Save Verification'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 pb-4 border-b border-slate-200">
                      <div className="space-y-2">
                        <h2 className="font-display text-xl font-bold text-slate-900">
                          {activeChar.field_label}
                        </h2>
                        <p className="text-base sm:text-lg text-slate-900 leading-relaxed">
                          {activeChar.extracted_value}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => beginEditChar(activeChar)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg shrink-0"
                      >
                        <Edit3 className="w-3.5 h-3.5" />
                        Verify / Edit
                      </button>
                    </div>

                    <div className="space-y-2">
                      <p className="text-sm font-semibold text-slate-800">
                        Supporting Evidence
                      </p>
                      {activeChar.supporting_evidence ? (
                        <blockquote className="p-4 rounded-lg border border-slate-200 bg-slate-50 text-base sm:text-[17px] text-slate-800 leading-relaxed">
                          "{activeChar.supporting_evidence}"
                        </blockquote>
                      ) : (
                        <p className="text-base text-slate-500 italic">
                          No supporting sentence located in the extracted text.
                        </p>
                      )}
                      <p className="text-base font-medium text-slate-700 pt-1">
                        Source:{' '}
                        {activeChar.page_number
                          ? `Page ${activeChar.page_number}${
                              activeChar.section_heading ? `. ${activeChar.section_heading}` : ''
                            }`
                          : 'Not located in paper'}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-4 pt-3 border-t border-slate-100">
                      <div className="space-y-0.5">
                        <p
                          className={`text-sm font-semibold ${
                            activeChar.verification_status === 'Supported' ||
                            activeChar.verification_status === 'Verified'
                              ? 'text-emerald-700'
                              : activeChar.verification_status === 'Needs Review'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          Status: {activeChar.verification_status}
                          {activeChar.confidence_score > 0 && (
                            <span className="font-mono text-sm font-semibold text-blue-800 ml-2.5 tabular-nums">
                              Confidence: {(activeChar.confidence_score * 100).toFixed(0)}%
                            </span>
                          )}
                        </p>
                        <p className="text-xs text-slate-500">
                          Method: <span className="font-mono">{activeChar.extraction_method}</span>
                          {activeChar.is_inferred === 1 && ' · Implied (verify manually)'}
                          {activeChar.manually_edited === 1 && ' · Manually verified'}
                        </p>
                      </div>

                      {activeChar.page_number && (
                        <button
                          type="button"
                          onClick={() =>
                            openPageInViewer(activeChar.page_number, activeChar.supporting_evidence)
                          }
                          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open Page {activeChar.page_number} in PDF Viewer
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
              )}
            </div>
          )}

          {/* TAB 2: Gemini File Search Semantic Retrieval */}
          {subTab === 'search' && paper && (
            <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-200">
                <div>
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Semantic File Search (Gemini File Search Store)
                  </h2>
                  <p className="text-sm text-slate-600 mt-0.5">
                    Ask natural-language questions about this manuscript. Retrieval matches semantic
                    meaning (e.g., objectives, proposed approach, findings, limitations) with page citations.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono text-xs px-2.5 py-1 rounded border border-slate-200 bg-slate-50 text-slate-700">
                    Index: {paper.file_search_status || 'not_indexed'}
                  </span>
                  <button
                    type="button"
                    onClick={handleIndexFileSearch}
                    disabled={indexingSearch || paper.extraction_status !== 'extracted'}
                    className="px-3.5 py-2 text-xs font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 disabled:opacity-50 rounded-lg"
                  >
                    {indexingSearch ? 'Indexing...' : 'Re-Index Document'}
                  </button>
                </div>
              </div>

              <form onSubmit={handleSemanticSearch} className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="e.g., What framework is proposed and what limitations require future investigation?"
                  className="flex-1 px-3.5 py-2.5 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
                />
                <button
                  type="submit"
                  disabled={searching || searchQuery.trim().length < 2 || paper.extraction_status !== 'extracted'}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-50 rounded-lg whitespace-nowrap"
                >
                  <Search className="w-4 h-4" />
                  {searching ? 'Searching...' : 'Search Paper'}
                </button>
              </form>

              {searchResult && (
                <div className="space-y-4 pt-2">
                  <div className="p-4 rounded-lg border border-blue-200 bg-blue-50/70">
                    <p className="text-xs font-semibold text-blue-900 uppercase tracking-wide mb-1.5">
                      Grounded Answer
                    </p>
                    <p className="text-base text-slate-900 leading-relaxed whitespace-pre-line">
                      {searchResult.answer}
                    </p>
                  </div>

                  <div className="space-y-2.5">
                    <p className="text-xs font-semibold text-slate-600 uppercase tracking-wide">
                      Retrieved Supporting Passages ({searchResult.matches.length})
                    </p>
                    {searchResult.matches.length === 0 ? (
                      <p className="text-sm text-slate-500">
                        No retrieved chunks returned for this query.
                      </p>
                    ) : (
                      searchResult.matches.map((m, i) => (
                        <div
                          key={i}
                          className="p-4 rounded-lg border border-slate-200 bg-slate-50 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="font-mono text-xs text-slate-600">
                              {m.pageNumber ? `Page ${m.pageNumber}` : 'Page not specified'} ·{' '}
                              <span className="font-semibold text-blue-800">
                                Confidence {(m.confidenceScore * 100).toFixed(0)}%
                              </span>
                            </p>
                            <p className="text-sm text-slate-800 mt-1 leading-relaxed">
                              "{m.supportingText}"
                            </p>
                          </div>
                          {m.pageNumber && (
                            <button
                              type="button"
                              onClick={() => openPageInViewer(m.pageNumber, m.supportingText)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-blue-800 bg-white border border-slate-300 hover:bg-blue-50 rounded-lg shrink-0"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Open Page {m.pageNumber}
                            </button>
                          )}
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: Page-by-Page Text */}
          {subTab === 'pages' && (
            <div className="space-y-4">
              {pages.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-xl p-8 text-sm text-slate-500">
                  No extracted text pages recorded.
                </div>
              ) : (
                pages.map((pg) => (
                  <div key={pg.id} className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <div className="px-5 py-3 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                        <FileText className="w-4 h-4 text-blue-800" />
                        <span className="font-mono tabular-nums">Page {pg.page_number}</span>
                      </div>
                      <div className="flex items-center gap-4 text-xs text-slate-500 font-mono tabular-nums">
                        <span>{pg.word_count} words</span>
                        <button
                          type="button"
                          onClick={() => openPageInViewer(pg.page_number)}
                          className="font-sans font-medium text-blue-800 hover:underline"
                        >
                          View PDF Page
                        </button>
                      </div>
                    </div>
                    <pre className="p-5 text-sm sm:text-base font-sans text-slate-800 whitespace-pre-wrap leading-relaxed">
                      {pg.cleaned_text || '[No extractable text on this page]'}
                    </pre>
                  </div>
                ))
              )}
            </div>
          )}

          {/* TAB 3: Integrated PDF Viewer */}
          {subTab === 'pdf' && paper && (
            <PdfPageViewer
              paperId={paper.id}
              initialPage={pdfTargetPage}
              highlightSnippet={pdfHighlight}
              expectedFilename={paper.filename}
              onSwitchToText={() => setSubTab('pages')}
            />
          )}

          {/* TAB 4: Metadata Editor */}
          {subTab === 'metadata' && (
            <form
              onSubmit={handleSaveMetadata}
              className="bg-white border border-slate-200 rounded-xl p-6 max-w-3xl space-y-4"
            >
              <h2 className="font-display text-lg font-bold text-slate-900">
                Correct & Verify Paper Metadata
              </h2>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Paper Title</label>
                <input
                  type="text"
                  required
                  value={metaTitle}
                  onChange={(e) => setMetaTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Authors</label>
                  <input
                    type="text"
                    value={metaAuthors}
                    onChange={(e) => setMetaAuthors(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Publication Year
                  </label>
                  <input
                    type="number"
                    min={1900}
                    max={2100}
                    value={metaYear}
                    onChange={(e) => setMetaYear(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg font-mono"
                  />
                </div>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Research Domain
                </label>
                <input
                  type="text"
                  value={metaDomain}
                  onChange={(e) => setMetaDomain(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Abstract</label>
                <textarea
                  rows={5}
                  value={metaAbstract}
                  onChange={(e) => setMetaAbstract(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>
              <div className="flex justify-end">
                <button
                  type="submit"
                  disabled={savingMeta}
                  className="px-5 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg"
                >
                  {savingMeta ? 'Saving...' : 'Save Metadata'}
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </div>
  );
}
