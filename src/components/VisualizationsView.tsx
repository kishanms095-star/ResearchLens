import { useEffect, useState } from 'react';
import {
  ArcElement,
  BarElement,
  CategoryScale,
  Chart as ChartJS,
  Legend,
  LinearScale,
  Tooltip,
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';
import { BarChart3 } from 'lucide-react';
import { apiFetch } from '../api';
import type { VisualizationData } from '../types';

ChartJS.register(CategoryScale, LinearScale, BarElement, ArcElement, Tooltip, Legend);

interface VisualizationsViewProps {
  onGoUpload: () => void;
}

export function VisualizationsView({ onGoUpload }: VisualizationsViewProps) {
  const [data, setData] = useState<VisualizationData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<VisualizationData>('/api/visualizations')
      .then((res) => setData(res))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load charts.'))
      .finally(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="h-80 bg-white border border-slate-200 rounded-xl animate-pulse" />;
  }

  if (error) {
    return (
      <div className="p-4 rounded-lg border border-red-200 bg-red-50 text-sm text-red-800">
        {error}
      </div>
    );
  }

  if (!data || data.totalPapers === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
        <BarChart3 className="w-8 h-8 text-blue-800 mx-auto mb-3" />
        <p className="font-display text-lg font-semibold text-slate-900">
          No Extracted Data to Visualize
        </p>
        <p className="text-sm text-slate-500 mt-1">
          All charts are generated strictly from real stored papers. Upload PDFs or load sample papers first.
        </p>
        <button
          type="button"
          onClick={onGoUpload}
          className="mt-4 px-4 py-2 text-sm font-semibold text-white bg-blue-800 hover:bg-blue-900 rounded-lg"
        >
          Upload Papers
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="font-display text-2xl font-bold text-slate-900">
          Research Corpus Visualizations
        </h1>
        <p className="text-sm text-slate-600 mt-1">
          Every chart below reflects actual extracted characteristics and metadata stored in your
          SQLite workspace ({data.totalPapers} paper{data.totalPapers === 1 ? '' : 's'}).
        </p>
      </div>

      {/* 1. Characteristic Coverage Across All 18 Fields */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
          Research Characteristic Coverage & Verification Breakdown
        </h2>
        <p className="text-xs text-slate-500 mb-5">
          Count of papers with Supported/Verified evidence vs Needs Review (inferred) vs Not Found.
        </p>
        <div className="h-[440px]">
          <Bar
            data={{
              labels: data.characteristicCoverage.map((c) => c.label),
              datasets: [
                {
                  label: 'Supported / Verified',
                  data: data.characteristicCoverage.map((c) => c.supported),
                  backgroundColor: '#15803d',
                },
                {
                  label: 'Needs Review (Inferred)',
                  data: data.characteristicCoverage.map((c) => c.needsReview),
                  backgroundColor: '#d97706',
                },
                {
                  label: 'Not Found / Missing',
                  data: data.characteristicCoverage.map((c) => c.notFound),
                  backgroundColor: '#cbd5e1',
                },
              ],
            }}
            options={{
              indexAxis: 'y',
              responsive: true,
              maintainAspectRatio: false,
              scales: {
                x: { stacked: true, ticks: { precision: 0 } },
                y: { stacked: true },
              },
              plugins: {
                legend: { position: 'top' },
              },
            }}
          />
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* 2. Algorithm Usage */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
            Algorithms & Models Identified
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Frequency across extracted "Algorithms or Models Used" fields.
          </p>
          {data.algorithmUsage.length === 0 ? (
            <p className="text-sm text-slate-500 py-12 text-center">
              No recognized model names extracted yet.
            </p>
          ) : (
            <div className="h-64">
              <Bar
                data={{
                  labels: data.algorithmUsage.map((a) => a.name),
                  datasets: [
                    {
                      label: 'Papers Reporting Model',
                      data: data.algorithmUsage.map((a) => a.count),
                      backgroundColor: '#1e40af',
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
                  plugins: { legend: { display: false } },
                }}
              />
            </div>
          )}
        </section>

        {/* 3. Evaluation Metric Distribution */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
            Evaluation Metrics Distribution
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Metrics observed in extracted "Evaluation Metrics" passages.
          </p>
          {data.metricUsage.length === 0 ? (
            <p className="text-sm text-slate-500 py-12 text-center">
              No evaluation metrics extracted yet.
            </p>
          ) : (
            <div className="h-64">
              <Bar
                data={{
                  labels: data.metricUsage.map((m) => m.name),
                  datasets: [
                    {
                      label: 'Papers Using Metric',
                      data: data.metricUsage.map((m) => m.count),
                      backgroundColor: '#0f766e',
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
                  plugins: { legend: { display: false } },
                }}
              />
            </div>
          )}
        </section>

        {/* 4. Methodology Distribution */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
            Research Methodology Distribution
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Grouped from extracted "Research Methodology" characteristics.
          </p>
          {data.methodologyDistribution.length === 0 ? (
            <p className="text-sm text-slate-500 py-12 text-center">
              Insufficient methodology data extracted yet.
            </p>
          ) : (
            <div className="h-64 flex items-center justify-center">
              <Doughnut
                data={{
                  labels: data.methodologyDistribution.map((m) => m.name),
                  datasets: [
                    {
                      data: data.methodologyDistribution.map((m) => m.count),
                      backgroundColor: ['#1e40af', '#0f766e', '#b45309', '#475569'],
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  plugins: { legend: { position: 'bottom' } },
                }}
              />
            </div>
          )}
        </section>

        {/* 5. Publication Timeline */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
            Publication Year Timeline
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Papers grouped by verified or extracted publication year.
          </p>
          {data.timeline.length === 0 ? (
            <p className="text-sm text-slate-500 py-12 text-center">
              No publication years available in paper metadata.
            </p>
          ) : (
            <div className="h-64">
              <Bar
                data={{
                  labels: data.timeline.map((t) => String(t.year)),
                  datasets: [
                    {
                      label: 'Papers Published',
                      data: data.timeline.map((t) => t.count),
                      backgroundColor: '#334155',
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
                  plugins: { legend: { display: false } },
                }}
              />
            </div>
          )}
        </section>

        {/* 6. Common Limitations */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
            Common Limitation Themes
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            Recurring limitation categories detected in paper texts.
          </p>
          {data.commonLimitations.length === 0 ? (
            <p className="text-sm text-slate-500 py-12 text-center">
              No limitations extracted across papers yet.
            </p>
          ) : (
            <div className="h-64">
              <Bar
                data={{
                  labels: data.commonLimitations.map((l) => l.name),
                  datasets: [
                    {
                      label: 'Papers Reporting Theme',
                      data: data.commonLimitations.map((l) => l.count),
                      backgroundColor: '#b45309',
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true, ticks: { precision: 0 } } },
                  plugins: { legend: { display: false } },
                }}
              />
            </div>
          )}
        </section>

        {/* 7. Latest Comparison Pairwise Similarity */}
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="font-display text-base font-semibold text-slate-900 mb-1">
            Pairwise Lexical Similarity (Latest Comparison)
          </h2>
          <p className="text-xs text-slate-500 mb-4">
            TF-IDF cosine overlap (%) — measures topical terminology overlap only, not research quality.
          </p>
          {data.latestSimilarities.length === 0 ? (
            <p className="text-sm text-slate-500 py-12 text-center">
              Run a multi-paper comparison to plot pairwise similarity scores.
            </p>
          ) : (
            <div className="h-64">
              <Bar
                data={{
                  labels: data.latestSimilarities.map((s) => s.pairLabel),
                  datasets: [
                    {
                      label: 'Cosine Overlap (%)',
                      data: data.latestSimilarities.map((s) => s.similarity),
                      backgroundColor: '#1d4ed8',
                    },
                  ],
                }}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  scales: { y: { beginAtZero: true, max: 100 } },
                  plugins: { legend: { display: false } },
                }}
              />
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
