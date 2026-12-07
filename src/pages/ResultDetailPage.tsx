import { useEffect, useState } from 'react';
import { ArrowLeft, Trash2 } from 'lucide-react';
import { ChannelViewer } from '../components/ChannelViewer';
import { HistogramChart } from '../components/HistogramChart';
import {
  ErrorBanner,
  getLaymanRipenessSummary,
  PrototypeNotice,
  RipenessStatusTag,
  TableSkeleton,
} from '../components/UiStates';
import { deleteAnalysis, fetchAnalysisDetail } from '../services/apiClient';
import type { AnalysisRecord } from '../types/api';
import {
  formatDateTime,
  formatMs,
  formatNumber,
  formatPercent,
  formatSourceTypeLabel,
} from '../utils/formatters';

interface ResultDetailPageProps {
  analysisId: string;
  onBack: () => void;
  onDeleted: () => void;
}

export function ResultDetailPage({
  analysisId,
  onBack,
  onDeleted,
}: ResultDetailPageProps) {
  const [record, setRecord] = useState<AnalysisRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await fetchAnalysisDetail(analysisId);
      setRecord(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memuat detail analisis.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [analysisId]);

  const handleDelete = async () => {
    setDeleting(true);
    try {
      await deleteAnalysis(analysisId);
      onDeleted();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghapus rekaman.');
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="rounded-xl border border-[#E2E6DF] bg-white p-5">
        <TableSkeleton rows={6} />
      </div>
    );
  }

  if (error || !record) {
    return (
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#374151] hover:text-[#111827]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Kembali</span>
        </button>
        <ErrorBanner message={error || 'Rekaman tidak ditemukan.'} onRetry={() => void load()} />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Top Action & Header Summary */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E6DF] bg-white px-4 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs font-medium text-[#374151] hover:bg-[#F3F4F6]"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kembali</span>
          </button>

          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                {record.sourceFilename}
              </h2>
              <RipenessStatusTag status={record.classification.status} compact />
            </div>
            <p className="mt-0.5 text-xs text-[#6B7280]">
              {formatSourceTypeLabel(record.sourceType)} · {formatDateTime(record.createdAt)} · ID{' '}
              <span className="font-mono-num">{record.id}</span>
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void handleDelete()}
          disabled={deleting}
          className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#FCA5A5] bg-white px-3.5 text-xs font-medium text-[#B91C1C] transition-colors hover:bg-[#FEF2F2] disabled:opacity-50 whitespace-nowrap"
        >
          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{deleting ? 'Menghapus...' : 'Hapus Rekaman'}</span>
        </button>
      </div>

      {/* Layman-Friendly Conclusion Banner */}
      {(() => {
        const summary = getLaymanRipenessSummary(record.classification.status);
        return (
          <div className={`rounded-xl border p-4 ${summary.colorTone}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide opacity-80">
                  Kesimpulan Mudah untuk Pengguna
                </p>
                <h3 className="mt-0.5 font-display text-base font-bold">{summary.headline}</h3>
                <p className="mt-1 text-xs leading-relaxed opacity-90">{summary.advice}</p>
              </div>
              <div className="flex flex-wrap items-center gap-3 rounded-lg bg-white/80 px-3.5 py-2 text-xs text-[#111827]">
                <div>
                  <span className="text-[#6B7280]">Perkiraan Tahan Simpan: </span>
                  <strong>{record.classification.shelfLife.rangeLabel}</strong>
                </div>
                <span aria-hidden="true">·</span>
                <div>
                  <span className="text-[#6B7280]">Area Tomat Terdeteksi: </span>
                  <strong>{record.detections?.length ?? 1} Lingkaran</strong>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Main Two-Column Inspection Grid */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        {/* Visual Channels & Circular Identification Viewer */}
        <section className="rounded-xl border border-[#E2E6DF] bg-white p-4 lg:col-span-6">
          <h3 className="mb-3 font-display text-sm font-semibold text-[#111827]">
            Foto Hasil &amp; Identifikasi Lingkaran Bulat (Matang vs Mentah)
          </h3>
          <ChannelViewer
            artifacts={record.artifacts}
            stage2={record.stage2}
            roi={record.roi}
            detections={record.detections}
          />
        </section>

        {/* Quantitative Metrics & Classification */}
        <section className="space-y-4 rounded-xl border border-[#E2E6DF] bg-white p-4 lg:col-span-6">
          <h3 className="font-display text-sm font-semibold text-[#111827]">
            Metrik Kuantitatif Pipeline
          </h3>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
              <p className="text-[11px] text-[#6B7280]">Mean Cr (Valid)</p>
              <p className="mt-0.5 font-mono-num text-lg font-semibold text-[#111827]">
                {formatNumber(record.metrics.meanCr)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
              <p className="text-[11px] text-[#6B7280]">Mean Cb (Valid)</p>
              <p className="mt-0.5 font-mono-num text-lg font-semibold text-[#111827]">
                {formatNumber(record.metrics.meanCb)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
              <p className="text-[11px] text-[#6B7280]">Mean Y (Valid)</p>
              <p className="mt-0.5 font-mono-num text-lg font-semibold text-[#111827]">
                {formatNumber(record.metrics.meanY)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
              <p className="text-[11px] text-[#6B7280]">MSE Cb</p>
              <p className="mt-0.5 font-mono-num text-base font-semibold text-[#111827]">
                {formatNumber(record.metrics.mseCb)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
              <p className="text-[11px] text-[#6B7280]">MSE Cr</p>
              <p className="mt-0.5 font-mono-num text-base font-semibold text-[#111827]">
                {formatNumber(record.metrics.mseCr)}
              </p>
            </div>
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
              <p className="text-[11px] text-[#6B7280]">Total Chroma MSE</p>
              <p className="mt-0.5 font-mono-num text-base font-semibold text-[#111827]">
                {formatNumber(record.metrics.totalChromaMse)}
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#F0F2EE] rounded-lg border border-[#E5E7EB] px-3.5 text-xs">
            <div className="flex items-center justify-between py-2">
              <span className="text-[#6B7280]">Stage 1 Resolusi</span>
              <span className="font-mono-num text-[#111827]">
                {record.stage1.inputWidth}×{record.stage1.inputHeight} →{' '}
                {record.stage1.outputWidth}×{record.stage1.outputHeight} ({record.stage1.preset})
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#6B7280]">Stage 2 Piksel Valid</span>
              <span className="font-mono-num text-[#111827]">
                {record.stage2.validPixels.toLocaleString('id-ID')} /{' '}
                {record.stage2.totalPixels.toLocaleString('id-ID')} ({formatPercent(record.stage2.validRatio)})
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#6B7280]">Tersaring Shadow / Glare</span>
              <span className="font-mono-num text-[#374151]">
                {record.stage2.shadowPixels.toLocaleString('id-ID')} shadow ·{' '}
                {record.stage2.glarePixels.toLocaleString('id-ID')} glare
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#6B7280]">Klasifikasi Prototipe</span>
              <span className="text-[#111827]">
                {record.classification.status} ({record.classification.ruleApplied})
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#6B7280]">Estimasi Umur Simpan (Prototipe)</span>
              <span className="text-[#374151]">{record.classification.shelfLife.rangeLabel}</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#6B7280]">Akurasi Ground-Truth</span>
              <span className="text-[#6B7280]">Unavailable (tanpa label ground-truth)</span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#6B7280]">Rincian Latensi</span>
              <span className="font-mono-num text-[#111827]">
                S1 {formatMs(record.metrics.latencyMs.stage1Ms)} · S2{' '}
                {formatMs(record.metrics.latencyMs.stage2Ms)} · Total{' '}
                {formatMs(record.metrics.latencyMs.totalMs)}
              </span>
            </div>
          </div>

          <PrototypeNotice title="Disclaimer Prototipe">
            {record.classification.shelfLife.disclaimer}
          </PrototypeNotice>
        </section>
      </div>

      {/* Histogram Panel */}
      <section className="rounded-xl border border-[#E2E6DF] bg-white p-4">
        <h3 className="mb-3 font-display text-sm font-semibold text-[#111827]">
          Histogram 32-Bin Ruang Warna YCbCr
        </h3>
        <HistogramChart histograms={record.histograms} />
      </section>

      {/* Video Frame Breakdown (only for video inputs) */}
      {record.videoFrames && record.videoFrames.length > 0 && (
        <section className="rounded-xl border border-[#E2E6DF] bg-white p-4">
          <h3 className="mb-3 font-display text-sm font-semibold text-[#111827]">
            Ringkasan Per Frame Video ({record.videoFrames.length} Frame Tersampel)
          </h3>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[#6B7280]">
                  <th className="py-2 pr-3 font-medium">Frame</th>
                  <th className="py-2 px-3 font-medium">Waktu</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 text-right font-medium">Mean Cr</th>
                  <th className="py-2 px-3 text-right font-medium">Mean Cb</th>
                  <th className="py-2 px-3 text-right font-medium">Chroma MSE</th>
                  <th className="py-2 pl-3 text-right font-medium">Latensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2EE]">
                {record.videoFrames.map((f) => (
                  <tr key={f.frameIndex}>
                    <td className="py-2 pr-3 font-mono-num">#{f.frameIndex + 1}</td>
                    <td className="py-2 px-3 font-mono-num">{f.timestampSec.toFixed(2)}s</td>
                    <td className="py-2 px-3">
                      <RipenessStatusTag status={f.status} compact />
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num">
                      {formatNumber(f.meanCr)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num">
                      {formatNumber(f.meanCb)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono-num">
                      {formatNumber(f.totalChromaMse)}
                    </td>
                    <td className="py-2 pl-3 text-right font-mono-num">
                      {formatMs(f.latencyMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
