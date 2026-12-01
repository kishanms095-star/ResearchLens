import { useEffect, useState } from 'react';
import { CheckCircle2, Play, XCircle } from 'lucide-react';
import { apiFetch } from '../api';

interface EvaluationReport {
  evaluationType: string;
  executedAt: string;
  datasetDescription: string;
  metrics: {
    fieldExtractionPrecision: number;
    fieldExtractionRecall: number;
    fieldExtractionF1: number;
    evidenceCitationPageAccuracy: number;
    evidenceSpanMatchAccuracy: number;
    missingFieldDetectionAccuracy: number;
    manualAnnotationAgreement: number;
  };
  counts: {
    truePositives: number;
    falsePositives: number;
    falseNegatives: number;
    trueNegativesMissing: number;
    citationCorrect: number;
    citationEvaluated: number;
  };
  fieldBreakdown: Array<{
    fieldKey: string;
    fieldLabel: string;
    expectedPresent: boolean;
    extractedStatus: string;
    extractedPage: number | null;
    expectedPage: number | null;
    matchedExpectation: boolean;
  }>;
}

export function EvaluationView() {
  const [report, setReport] = useState<EvaluationReport | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runBenchmark = async () => {
    setRunning(true);
    setError(null);
    try {
      const res = await apiFetch<{ evaluation: EvaluationReport }>('/api/evaluation/run');
      setReport(res.evaluation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Evaluation benchmark failed.');
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    runBenchmark();
  }, []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-slate-900">
            Academic Evaluation Framework
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Live execution of the NLP extractor against a ground-truth annotated benchmark. Clearly
            distinguishes automated benchmark runs from large-scale human annotation studies.
          </p>
        </div>
        <button
          type="button"
          onClick={runBenchmark}
          disabled={running}
          className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 disabled:opacity-50 rounded-lg whitespace-nowrap self-start"
        >
          <Play className="w-4 h-4" />
          {running ? 'Running Benchmark...' : 'Re-Run Benchmark'}
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
          {error}
        </div>
      )}

      <div className="bg-white border border-slate-200 rounded-xl p-5 text-xs text-slate-700 leading-relaxed space-y-1.5">
        <p>
          <strong>Evaluation Scope Transparency:</strong> The metrics below are computed live on an
          annotated 3-page ground-truth sample (13 present characteristics + 1 deliberately omitted
          characteristic). Large-scale multi-domain human annotation across external corpora remains
          marked as <strong>Planned / Pending External Annotation</strong>.
        </p>
      </div>

      {report && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Precision</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {report.metrics.fieldExtractionPrecision}%
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Recall</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {report.metrics.fieldExtractionRecall}%
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">F1 Score</p>
              <p className="font-mono text-2xl font-semibold text-blue-800 tabular-nums mt-1">
                {report.metrics.fieldExtractionF1}%
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Page Citation Acc.</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {report.metrics.evidenceCitationPageAccuracy}%
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Missing-Field Acc.</p>
              <p className="font-mono text-2xl font-semibold text-emerald-700 tabular-nums mt-1">
                {report.metrics.missingFieldDetectionAccuracy}%
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-4">
              <p className="text-xs text-slate-500">Annotation Agreement</p>
              <p className="font-mono text-2xl font-semibold text-slate-900 tabular-nums mt-1">
                {report.metrics.manualAnnotationAgreement}%
              </p>
            </div>
          </div>

          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Field-Level Evaluation Breakdown
              </h2>
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                TP: {report.counts.truePositives} · FP: {report.counts.falsePositives} · FN:{' '}
                {report.counts.falseNegatives} · TN (Missing): {report.counts.trueNegativesMissing}
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                    <th className="py-3 px-4">Characteristic</th>
                    <th className="py-3 px-4">Ground Truth</th>
                    <th className="py-3 px-4">Extractor Status</th>
                    <th className="py-3 px-4">Page (Pred / Exp)</th>
                    <th className="py-3 px-4">Match</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {report.fieldBreakdown.map((row) => (
                    <tr key={row.fieldKey}>
                      <td className="py-3 px-4 font-medium text-slate-900">{row.fieldLabel}</td>
                      <td className="py-3 px-4 text-xs text-slate-600">
                        {row.expectedPresent ? 'Present in Paper' : 'Deliberately Omitted'}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700">{row.extractedStatus}</td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums">
                        {row.extractedPage ?? '—'} / {row.expectedPage ?? '—'}
                      </td>
                      <td className="py-3 px-4">
                        {row.matchedExpectation ? (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" /> Pass
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-xs font-medium text-red-700">
                            <XCircle className="w-3.5 h-3.5" /> Miss
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
