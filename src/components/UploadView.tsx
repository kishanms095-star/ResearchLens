import { useEffect, useState, type ChangeEvent, type DragEvent } from 'react';
import { AlertTriangle, BookOpen, CheckCircle2, FileUp, Trash2, UploadCloud } from 'lucide-react';
import { apiFetch, getApiToken } from '../api';

interface SampleItem {
  sampleId: string;
  filename: string;
  title: string;
  authors: string;
  publicationYear: number;
  domain: string;
  license: string;
  alreadyLoaded: boolean;
}

interface UploadHighlightItem {
  fieldKey: string;
  fieldLabel: string;
  extractedValue: string;
  supportingEvidence: string;
  pageNumber: number | null;
  sectionHeading: string | null;
  confidenceScore: number;
  verificationStatus: string;
}

interface UploadResultItem {
  filename: string;
  status: 'created' | 'duplicate' | 'error';
  paperId?: number;
  paperTitle?: string;
  extractionStatus?: string;
  message: string;
  highlights?: UploadHighlightItem[];
}

interface UploadViewProps {
  onOpenPaper: (paperId: number) => void;
  onGoLibrary: () => void;
}

export function UploadView({ onOpenPaper, onGoLibrary }: UploadViewProps) {
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [domain, setDomain] = useState('');
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [results, setResults] = useState<UploadResultItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const [samples, setSamples] = useState<SampleItem[]>([]);
  const [loadingSamples, setLoadingSamples] = useState(false);
  const [sampleMessage, setSampleMessage] = useState<string | null>(null);

  const fetchSamples = async () => {
    try {
      const res = await apiFetch<{ samples: SampleItem[] }>('/api/samples');
      setSamples(res.samples);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    fetchSamples();
  }, []);

  const addFiles = (incoming: FileList | null) => {
    if (!incoming) return;
    setError(null);
    const arr = Array.from(incoming);
    const next: File[] = [...selectedFiles];
    for (const file of arr) {
      if (!file.name.toLowerCase().endsWith('.pdf')) {
        setError(`Skipped "${file.name}": only .pdf files are supported.`);
        continue;
      }
      if (file.size > 25 * 1024 * 1024) {
        setError(`Skipped "${file.name}": exceeds 25 MB per-file limit.`);
        continue;
      }
      if (!next.some((f) => f.name === file.name && f.size === file.size)) {
        next.push(file);
      }
    }
    setSelectedFiles(next);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragging(false);
    addFiles(e.dataTransfer.files);
  };

  const handleFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    addFiles(e.target.files);
    e.target.value = '';
  };

  const [statusMessage, setStatusMessage] = useState('');

  const uploadSingleFile = (
    file: File,
    index: number,
    onProgress: (index: number, value: number) => void,
    onStatus: (msg: string) => void
  ): Promise<UploadResultItem[]> => {
    return new Promise((resolve, reject) => {
      const formData = new FormData();
      if (domain.trim()) {
        formData.append('domain', domain.trim());
      }
      formData.append('files', file);

      const xhr = new XMLHttpRequest();
      xhr.open('POST', '/api/papers/upload');
      const token = getApiToken();
      if (token) {
        xhr.setRequestHeader('Authorization', `Bearer ${token}`);
      }

      xhr.upload.onprogress = (evt) => {
        if (evt.lengthComputable) {
          onProgress(index, (evt.loaded / evt.total) * 0.35);
        }
      };

      xhr.upload.onload = () => {
        onProgress(index, 0.5);
        onStatus(`Analyzing "${file.name}" with Gemini AI...`);
      };

      xhr.onload = () => {
        try {
          const parsed = JSON.parse(xhr.responseText);
          if (xhr.status >= 200 && xhr.status < 300) {
            onProgress(index, 1);
            resolve(parsed.results || []);
          } else {
            reject(new Error(parsed.error || `Upload failed for "${file.name}".`));
          }
        } catch {
          reject(new Error(`Unexpected response from server for "${file.name}".`));
        }
      };

      xhr.onerror = () => {
        reject(new Error(`Network error while uploading "${file.name}".`));
      };

      xhr.send(formData);
    });
  };

  const handleUpload = async () => {
    if (selectedFiles.length === 0) return;
    setUploading(true);
    setProgress(2);
    setError(null);
    setResults([]);

    const files = [...selectedFiles];
    const total = files.length;
    const perFileProgress = new Array<number>(total).fill(0);
    const accumulated: UploadResultItem[] = [];
    let completed = 0;
    let nextIndex = 0;
    const CONCURRENCY = Math.min(3, total);

    const updateProgress = (index: number, value: number) => {
      perFileProgress[index] = Math.max(perFileProgress[index], value);
      const avg = perFileProgress.reduce((sum, v) => sum + v, 0) / total;
      setProgress(Math.max(2, Math.round(avg * 100)));
    };

    try {
      setStatusMessage(
        total === 1
          ? `Uploading "${files[0].name}"...`
          : `Uploading and analyzing ${total} papers (${CONCURRENCY} at a time)...`
      );

      const worker = async () => {
        while (nextIndex < total) {
          const i = nextIndex++;
          const file = files[i];
          try {
            const fileResults = await uploadSingleFile(file, i, updateProgress, (msg) => {
              if (completed < total) {
                setStatusMessage(
                  total === 1 ? msg : `${msg} (${completed}/${total} completed)`
                );
              }
            });
            accumulated.push(...fileResults);
          } catch (err) {
            perFileProgress[i] = 1;
            accumulated.push({
              filename: file.name,
              status: 'error',
              message: err instanceof Error ? err.message : `Upload failed for "${file.name}".`,
            });
          } finally {
            completed++;
            updateProgress(i, 1);
            setResults([...accumulated]);
          }
        }
      };

      await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
      setSelectedFiles([]);
      setProgress(100);
      setStatusMessage('All papers processed. File Search indexing continues in the background.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  };

  const handleLoadSamples = async (sampleIds?: string[]) => {
    setLoadingSamples(true);
    setSampleMessage(null);
    setError(null);
    try {
      const res = await apiFetch<{ loaded: Array<{ id: number; title: string }>; skipped: string[] }>(
        '/api/samples/load',
        { method: 'POST', body: JSON.stringify(sampleIds ? { sampleIds } : {}) }
      );
      if (res.loaded.length > 0) {
        setSampleMessage(`Successfully extracted ${res.loaded.length} demonstration paper(s).`);
      } else {
        setSampleMessage('Selected demonstration paper(s) are already in your library.');
      }
      await fetchSamples();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load sample papers.');
    } finally {
      setLoadingSamples(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">Upload Research Papers</h1>
          <p className="text-sm text-slate-600 mt-1">
            Upload multiple academic PDFs (up to 25 MB each). Files are checked for PDF integrity,
            duplicates, column layout, and extractable text layers.
          </p>
        </div>
        <button
          type="button"
          onClick={onGoLibrary}
          className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap self-start"
        >
          Open Paper Library
        </button>
      </div>

      {error && (
        <div role="alert" className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      {/* Upload Dropzone Card */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={handleDrop}
          className={`border-2 border-dashed rounded-xl p-8 text-center transition-colors ${
            dragging ? 'border-blue-700 bg-blue-50/50' : 'border-slate-300 bg-slate-50'
          }`}
        >
          <UploadCloud className="w-9 h-9 text-blue-800 mx-auto mb-3" />
          <p className="font-display text-base font-semibold text-slate-900">
            Drop research PDF files here, or browse from your computer
          </p>
          <p className="text-xs text-slate-500 mt-1">
            Supports multi-file selection · Max 10 files per batch · 25 MB per file
          </p>
          <label className="mt-4 inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg cursor-pointer transition-colors">
            <FileUp className="w-4 h-4" />
            Select PDF Files
            <input
              type="file"
              accept=".pdf,application/pdf"
              multiple
              onChange={handleFileInput}
              className="hidden"
            />
          </label>
        </div>

        <div>
          <label htmlFor="upload-domain" className="block text-sm font-medium text-slate-700 mb-1.5">
            Research Domain Label (optional)
          </label>
          <input
            id="upload-domain"
            type="text"
            value={domain}
            onChange={(e) => setDomain(e.target.value)}
            placeholder="e.g., Clinical NLP, Computer Vision, Renewable Energy Systems"
            className="w-full sm:max-w-md px-3 py-2 text-sm border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-800"
          />
        </div>

        {selectedFiles.length > 0 && (
          <div className="border border-slate-200 rounded-lg overflow-hidden">
            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700">
                Queued Files ({selectedFiles.length})
              </span>
              <button
                type="button"
                onClick={() => setSelectedFiles([])}
                className="text-xs text-slate-500 hover:text-slate-900"
              >
                Clear Queue
              </button>
            </div>
            <ul className="divide-y divide-slate-100">
              {selectedFiles.map((f, idx) => (
                <li key={`${f.name}-${idx}`} className="px-4 py-2.5 flex items-center justify-between gap-4 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-900 truncate">{f.name}</p>
                    <p className="font-mono text-xs text-slate-500 tabular-nums">
                      {(f.size / 1024).toFixed(1)} KB
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${f.name}`}
                    onClick={() => setSelectedFiles((prev) => prev.filter((_, i) => i !== idx))}
                    className="p-1.5 text-slate-400 hover:text-red-700"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {uploading && (
          <div className="space-y-2">
            <div className="flex justify-between text-sm font-medium text-slate-700">
              <span>{statusMessage || 'Uploading & running PDF + Gemini AI extraction pipeline...'}</span>
              <span className="font-mono tabular-nums">{progress}%</span>
            </div>
            <div className="h-2 bg-slate-200 rounded-full overflow-hidden">
              <div
                className="h-full bg-blue-800 transition-all duration-200"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex justify-end">
          <button
            type="button"
            disabled={selectedFiles.length === 0 || uploading}
            onClick={handleUpload}
            className="px-5 py-2.5 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-50 rounded-lg transition-colors"
          >
            {uploading ? 'Processing PDFs...' : `Upload & Analyze (${selectedFiles.length})`}
          </button>
        </div>

        {results && results.length > 0 && (
          <div className="border-t border-slate-200 pt-5 space-y-4">
            <h3 className="text-base font-semibold text-slate-900">Batch Extraction Report</h3>
            {results.map((r, i) => (
              <div key={i} className="space-y-3">
                <div
                  className={`p-4 rounded-lg border text-sm sm:text-base flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                    r.status === 'created' && r.extractionStatus === 'extracted'
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-950'
                      : r.status === 'duplicate' || r.extractionStatus === 'scanned_image_only'
                      ? 'border-amber-200 bg-amber-50 text-amber-950'
                      : 'border-red-200 bg-red-50 text-red-900'
                  }`}
                >
                  <div className="flex items-start gap-2.5">
                    {r.status === 'created' && r.extractionStatus === 'extracted' ? (
                      <CheckCircle2 className="w-5 h-5 text-emerald-700 mt-0.5 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
                    )}
                    <div>
                      <p className="font-semibold">{r.paperTitle || r.filename}</p>
                      <p className="text-sm mt-0.5 opacity-90">{r.message}</p>
                    </div>
                  </div>
                  {r.paperId && (
                    <button
                      type="button"
                      onClick={() => onOpenPaper(r.paperId!)}
                      className="text-sm font-semibold underline shrink-0"
                    >
                      Inspect Full Paper &amp; PDF
                    </button>
                  )}
                </div>

                {r.highlights && r.highlights.length > 0 && (
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
                      <p className="font-display text-base font-bold text-slate-900">
                        Structured Research Analysis ({r.highlights.length} Verified Fields)
                      </p>
                      {r.paperId && (
                        <button
                          type="button"
                          onClick={() => onOpenPaper(r.paperId!)}
                          className="text-xs font-semibold text-blue-800 hover:underline"
                        >
                          Open Interactive Evidence &amp; File Search →
                        </button>
                      )}
                    </div>

                    <div className="space-y-6">
                      {r.highlights.map((h) => (
                        <article
                          key={h.fieldKey}
                          className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
                        >
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <h4 className="font-display text-lg font-bold text-slate-900">
                                {h.fieldLabel}
                              </h4>
                              {h.confidenceScore > 0 && (
                                <span className="font-mono text-xs font-semibold text-blue-800">
                                  Confidence: {(h.confidenceScore * 100).toFixed(0)}%
                                </span>
                              )}
                            </div>
                            <p className="text-base text-slate-900 leading-relaxed mt-1.5">
                              {h.extractedValue}
                            </p>
                          </div>

                          {h.supportingEvidence && (
                            <div className="pt-2 border-t border-slate-100 space-y-1.5">
                              <p className="text-sm font-semibold text-slate-800">
                                Supporting Evidence
                              </p>
                              <blockquote className="text-base text-slate-700 italic leading-relaxed">
                                "{h.supportingEvidence}"
                              </blockquote>
                              <p className="text-sm font-medium text-slate-600">
                                Source:{' '}
                                {h.pageNumber
                                  ? `Page ${h.pageNumber}${h.sectionHeading ? `. ${h.sectionHeading}` : ''}`
                                  : h.sectionHeading || 'Extracted text'}
                              </p>
                            </div>
                          )}
                        </article>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Open-Access Demonstration Corpus */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Sample Open-Access Demonstration Corpus
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Clearly distinguished from user-uploaded PDFs · Domain: Scientific NLP & Document Layout
            </p>
          </div>
          <button
            type="button"
            disabled={loadingSamples}
            onClick={() => handleLoadSamples()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap self-start"
          >
            <BookOpen className="w-3.5 h-3.5" />
            {loadingSamples ? 'Loading All...' : 'Load All 4 Sample Papers'}
          </button>
        </div>

        {sampleMessage && (
          <div className="mx-6 mt-4 p-3 rounded-lg border border-blue-200 bg-blue-50 text-xs text-blue-900">
            {sampleMessage}
          </div>
        )}

        <div className="divide-y divide-slate-100">
          {samples.map((s) => (
            <div
              key={s.sampleId}
              className="px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="min-w-0">
                <p className="text-xs font-mono text-slate-500">
                  {s.sampleId} · {s.publicationYear} · {s.license}
                </p>
                <p className="text-sm font-semibold text-slate-900 mt-0.5">{s.title}</p>
                <p className="text-xs text-slate-600 mt-0.5">{s.authors}</p>
              </div>
              <button
                type="button"
                disabled={s.alreadyLoaded || loadingSamples}
                onClick={() => handleLoadSamples([s.sampleId])}
                className={`px-3.5 py-2 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 ${
                  s.alreadyLoaded
                    ? 'bg-slate-100 text-slate-500 cursor-default'
                    : 'bg-blue-50 text-blue-800 hover:bg-blue-100'
                }`}
              >
                {s.alreadyLoaded ? 'In Library' : 'Load Sample'}
              </button>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
