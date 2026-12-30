import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  FileText,
  FileUp,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import * as pdfjsLib from 'pdfjs-dist';
import { ApiError, apiFetch, fetchAuthenticatedBuffer } from '../api';

pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url
).toString();

interface PdfPageViewerProps {
  paperId: number;
  initialPage?: number;
  highlightSnippet?: string;
  expectedFilename?: string;
  onSwitchToText?: () => void;
}

export function PdfPageViewer({
  paperId,
  initialPage = 1,
  highlightSnippet,
  expectedFilename,
  onSwitchToText,
}: PdfPageViewerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [pdfDoc, setPdfDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(Math.max(1, initialPage));
  const [numPages, setNumPages] = useState(0);
  const [scale, setScale] = useState(1.25);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isMissingFile, setIsMissingFile] = useState(false);
  const [missingFilename, setMissingFilename] = useState<string | undefined>(expectedFilename);
  const [reuploading, setReuploading] = useState(false);
  const [reuploadError, setReuploadError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    setPageNumber(Math.max(1, initialPage));
  }, [initialPage, paperId]);

  useEffect(() => {
    let cancelled = false;
    let loadedDoc: pdfjsLib.PDFDocumentProxy | null = null;

    async function load() {
      setLoading(true);
      setError(null);
      setIsMissingFile(false);
      setReuploadError(null);
      setPdfDoc(null);
      setNumPages(0);
      try {
        const buffer = await fetchAuthenticatedBuffer(`/api/papers/${paperId}/pdf?v=${reloadNonce}`);
        if (cancelled) return;
        const task = pdfjsLib.getDocument({ data: new Uint8Array(buffer) });
        loadedDoc = await task.promise;
        if (cancelled) {
          await loadedDoc.cleanup();
          return;
        }
        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setPageNumber((prev) => Math.min(Math.max(1, prev), loadedDoc!.numPages));
      } catch (err) {
        if (!cancelled) {
          if (err instanceof ApiError && (err.code === 'PDF_FILE_MISSING' || err.status === 404)) {
            setIsMissingFile(true);
            setMissingFilename(err.filename || expectedFilename);
            setError(err.message);
          } else {
            setError(err instanceof Error ? err.message : 'Unable to render PDF document.');
          }
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
      if (loadedDoc) {
        void loadedDoc.cleanup();
      }
    };
  }, [paperId, reloadNonce, expectedFilename]);

  useEffect(() => {
    let renderTask: pdfjsLib.RenderTask | null = null;
    let cancelled = false;

    async function renderPage() {
      if (!pdfDoc || !canvasRef.current) return;
      try {
        const page = await pdfDoc.getPage(pageNumber);
        if (cancelled) return;
        const viewport = page.getViewport({ scale });
        const canvas = canvasRef.current;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const outputScale = window.devicePixelRatio || 1;
        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${Math.floor(viewport.width)}px`;
        canvas.style.height = `${Math.floor(viewport.height)}px`;

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
        renderTask = page.render({
          canvas,
          canvasContext: ctx,
          viewport,
          transform,
        });
        await renderTask.promise;
      } catch {
        // Render cancellation on rapid page flips is expected
      }
    }

    renderPage();
    return () => {
      cancelled = true;
      if (renderTask) renderTask.cancel();
    };
  }, [pdfDoc, pageNumber, scale]);

  const handleReuploadPdf = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      setReuploadError('Please select a valid .pdf file.');
      return;
    }

    setReuploading(true);
    setReuploadError(null);
    try {
      const formData = new FormData();
      formData.append('file', file);
      await apiFetch<{ ok: boolean }>(`/api/papers/${paperId}/pdf`, {
        method: 'POST',
        body: formData,
      });
      setReloadNonce((n) => n + 1);
    } catch (err) {
      setReuploadError(err instanceof Error ? err.message : 'Failed to re-upload source PDF.');
    } finally {
      setReuploading(false);
    }
  };

  return (
    <div className="border border-slate-200 rounded-xl bg-slate-100 overflow-hidden">
      <div className="bg-white border-b border-slate-200 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={pageNumber <= 1 || !pdfDoc}
            onClick={() => setPageNumber((p) => Math.max(1, p - 1))}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            aria-label="Previous PDF page"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
          <span className="font-mono text-xs text-slate-700 tabular-nums px-2">
            Page {pageNumber} of {numPages || '—'}
          </span>
          <button
            type="button"
            disabled={numPages === 0 || pageNumber >= numPages}
            onClick={() => setPageNumber((p) => Math.min(numPages, p + 1))}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            aria-label="Next PDF page"
          >
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!pdfDoc}
            onClick={() => setScale((s) => Math.max(0.7, Number((s - 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            aria-label="Zoom out"
          >
            <ZoomOut className="w-4 h-4" />
          </button>
          <span className="font-mono text-xs text-slate-600 tabular-nums w-12 text-center">
            {Math.round(scale * 100)}%
          </span>
          <button
            type="button"
            disabled={!pdfDoc}
            onClick={() => setScale((s) => Math.min(2.2, Number((s + 0.15).toFixed(2))))}
            className="p-1.5 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-100 disabled:opacity-40"
            aria-label="Zoom in"
          >
            <ZoomIn className="w-4 h-4" />
          </button>
        </div>
      </div>

      {highlightSnippet && (
        <div className="bg-blue-50 border-b border-blue-100 px-4 py-2 text-xs text-blue-900">
          <span className="font-semibold">Locating Evidence Passage:</span> "{highlightSnippet.slice(0, 220)}
          {highlightSnippet.length > 220 ? '…' : ''}"
        </div>
      )}

      <div className="p-4 overflow-auto max-h-[760px] flex justify-center">
        {loading ? (
          <div className="py-24 text-sm text-slate-500">Rendering PDF document...</div>
        ) : isMissingFile ? (
          <div className="max-w-lg w-full my-10 bg-white border border-amber-200 rounded-xl p-6 space-y-4 text-center">
            <AlertTriangle className="w-8 h-8 text-amber-600 mx-auto" />
            <div className="space-y-1.5">
              <h3 className="font-display text-base font-bold text-slate-900">
                Source PDF Needs to Be Re-attached
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                {error}
              </p>
              {missingFilename && (
                <p className="font-mono text-xs text-slate-500 pt-1">
                  Original filename: {missingFilename}
                </p>
              )}
            </div>

            {reuploadError && (
              <div className="p-3 rounded-lg border border-red-200 bg-red-50 text-xs text-red-800">
                {reuploadError}
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
              <label className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg cursor-pointer transition-colors">
                <FileUp className="w-3.5 h-3.5" />
                {reuploading ? 'Restoring PDF...' : 'Re-upload Source PDF'}
                <input
                  type="file"
                  accept=".pdf,application/pdf"
                  disabled={reuploading}
                  onChange={handleReuploadPdf}
                  className="hidden"
                />
              </label>

              {onSwitchToText && (
                <button
                  type="button"
                  onClick={onSwitchToText}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors"
                >
                  <FileText className="w-3.5 h-3.5" />
                  View Extracted Page Text
                </button>
              )}
            </div>
          </div>
        ) : error ? (
          <div className="py-12 px-4 text-sm text-red-700">{error}</div>
        ) : (
          <canvas ref={canvasRef} className="shadow-sm bg-white max-w-full h-auto" />
        )}
      </div>
    </div>
  );
}
