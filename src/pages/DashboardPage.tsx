import { useMemo } from 'react';
import { ArrowRight, FlaskConical, ScanLine } from 'lucide-react';
import { CameraScanner } from '../components/CameraScanner';
import { DegradationChart } from '../components/DegradationChart';
import {
  EmptyState,
  ErrorBanner,
  PrototypeNotice,
  RipenessStatusTag,
  TableSkeleton,
} from '../components/UiStates';
import type {
  AnalysisSummaryItem,
  CameraStatus,
  ExperimentSession,
} from '../types/api';
import {
  computeDashboardKpis,
  formatDateTime,
  formatMs,
  formatNumber,
  formatSourceTypeLabel,
} from '../utils/formatters';

interface DashboardPageProps {
  analyses: AnalysisSummaryItem[];
  analysesLoading: boolean;
  analysesError: string | null;
  experiments: ExperimentSession[];
  cameraStatus: CameraStatus;
  onCameraStatusChange: (status: CameraStatus) => void;
  onRefreshData: () => void;
  onNavigate: (path: string) => void;
}

export function DashboardPage({
  analyses,
  analysesLoading,
  analysesError,
  experiments,
  cameraStatus,
  onCameraStatusChange,
  onRefreshData,
  onNavigate,
}: DashboardPageProps) {
  const kpis = useMemo(() => computeDashboardKpis(analyses), [analyses]);
  const recentItems = useMemo(() => analyses.slice(0, 6), [analyses]);
  const latestExperiment = experiments[0] ?? null;

  return (
    <div className="space-y-6">
      {/* 3-Step Layman-Friendly Operational Guide */}
      <div className="rounded-xl border border-[#E2E6DF] bg-white p-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#F0F2EE] pb-3">
          <div>
            <h2 className="font-display text-sm font-semibold text-[#111827]">
              3 Langkah Mudah Cek Kematangan Tomat
            </h2>
            <p className="text-xs text-[#6B7280]">
              Panduan cepat bagi pengguna umum — latar belakang disaring dengan lingkaran fokus dan tomat ditandai dengan lingkaran bulat.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onNavigate('/analyze')}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-3.5 text-xs font-semibold text-[#374151] transition-colors hover:bg-[#F3F4F6] whitespace-nowrap"
            >
              <ScanLine className="h-3.5 w-3.5 text-[#14532D]" aria-hidden="true" />
              <span>Unggah Foto / Video</span>
            </button>
            <button
              type="button"
              onClick={() => onNavigate('/experiments')}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-3.5 text-xs font-medium text-[#374151] transition-colors hover:bg-[#F3F4F6] whitespace-nowrap"
            >
              <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Uji Kompresi</span>
            </button>
          </div>
        </div>

        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="flex items-start gap-3 rounded-lg bg-[#FAFBF9] p-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#14532D] font-mono-num text-xs font-bold text-white">
              1
            </span>
            <div className="text-xs">
              <p className="font-semibold text-[#111827]">Posisikan di Dalam Lingkaran</p>
              <p className="mt-0.5 text-[#4B5563]">
                Arahkan tomat ke dalam lingkaran batas agar latar meja atau wadah di luar lingkaran tidak ikut terhitung.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-lg bg-[#FAFBF9] p-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#14532D] font-mono-num text-xs font-bold text-white">
              2
            </span>
            <div className="text-xs">
              <p className="font-semibold text-[#111827]">Ambil Foto atau Coba Contoh</p>
              <p className="mt-0.5 text-[#4B5563]">
                Klik <strong>&ldquo;Coba Contoh Foto Tomat&rdquo;</strong> atau nyalakan kamera untuk memindai warna tomat secara otomatis.
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3 rounded-lg bg-[#FAFBF9] p-3">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#14532D] font-mono-num text-xs font-bold text-white">
              3
            </span>
            <div className="text-xs">
              <p className="font-semibold text-[#111827]">Baca Lingkaran Bulat Hasil</p>
              <p className="mt-0.5 text-[#4B5563]">
                Lingkaran <strong className="text-[#B91C1C]">Merah = Matang</strong>,{' '}
                <strong className="text-[#B45309]">Oranye = Mengkal</strong>, dan{' '}
                <strong className="text-[#166534]">Hijau = Mentah</strong>.
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Main Focal Scan Workspace */}
      <CameraScanner
        compact
        cameraStatus={cameraStatus}
        onCameraStatusChange={onCameraStatusChange}
        onSavedToHistory={() => onRefreshData()}
        onOpenResult={(id) => onNavigate(`/results/${id}`)}
      />

      {/* Real Operational KPI Strip (strictly sourced from SQLite / API) */}
      <section aria-label="Metrik operasional">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <div className="rounded-xl border border-[#E2E6DF] bg-white p-4">
            <p className="text-xs text-[#6B7280]">Total Analisis Tersimpan</p>
            <p className="mt-1.5 font-mono-num text-2xl font-semibold text-[#111827]">
              {analysesLoading ? '—' : kpis.totalAnalyses}
            </p>
            <p className="mt-1 text-[11px] text-[#6B7280]">Sumber: Penyimpanan lokal</p>
          </div>

          <div className="rounded-xl border border-[#E2E6DF] bg-white p-4">
            <p className="text-xs text-[#6B7280]">Analisis Hari Ini</p>
            <p className="mt-1.5 font-mono-num text-2xl font-semibold text-[#111827]">
              {analysesLoading ? '—' : kpis.analysesToday}
            </p>
            <p className="mt-1 text-[11px] text-[#6B7280]">Sampel, unggahan &amp; snapshot kamera</p>
          </div>

          <div className="rounded-xl border border-[#E2E6DF] bg-white p-4">
            <p className="text-xs text-[#6B7280]">Rata-rata Latensi Pipeline</p>
            <p className="mt-1.5 font-mono-num text-2xl font-semibold text-[#111827]">
              {analysesLoading
                ? '—'
                : kpis.avgLatencyMs !== null
                  ? formatMs(kpis.avgLatencyMs)
                  : 'Unavailable'}
            </p>
            <p className="mt-1 text-[11px] text-[#6B7280]">
              {kpis.avgLatencyMs !== null
                ? 'Rata-rata Stage 1 + Stage 2 + MSE'
                : 'Belum ada rekaman terukur'}
            </p>
          </div>

          <div className="rounded-xl border border-[#E2E6DF] bg-white p-4">
            <p className="text-xs text-[#6B7280]">Status Hasil Terakhir</p>
            <div className="mt-2 flex items-center justify-between gap-2">
              {analysesLoading ? (
                <span className="font-mono-num text-lg font-semibold text-[#111827]">—</span>
              ) : kpis.latestStatus ? (
                <RipenessStatusTag status={kpis.latestStatus} />
              ) : (
                <span className="text-sm font-medium text-[#6B7280]">Belum ada hasil</span>
              )}
              {kpis.latestId && (
                <button
                  type="button"
                  onClick={() => onNavigate(`/results/${kpis.latestId}`)}
                  className="text-xs font-medium text-[#14532D] hover:underline whitespace-nowrap"
                >
                  Detail
                </button>
              )}
            </div>
            <p className="mt-1.5 truncate text-[11px] text-[#6B7280]">
              {kpis.latestTimestamp ? formatDateTime(kpis.latestTimestamp) : 'Jalankan pemindaian pertama'}
            </p>
          </div>
        </div>
      </section>

      {/* Lower Two-Column Operational Panels: Recent Activity + Experiment Insight */}
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
        {/* Recent Activity Table */}
        <section
          aria-label="Aktivitas analisis terbaru"
          className="rounded-xl border border-[#E2E6DF] bg-white p-4 xl:col-span-7"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Aktivitas Analisis Terbaru
              </h2>
              <p className="text-xs text-[#6B7280]">
                Rekaman citra, video, dan snapshot kamera tersimpan di SQLite.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/history')}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#14532D] hover:underline whitespace-nowrap"
            >
              <span>Semua Riwayat</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>

          {analysesError && <ErrorBanner message={analysesError} onRetry={onRefreshData} />}

          {analysesLoading ? (
            <TableSkeleton rows={4} />
          ) : recentItems.length === 0 ? (
            <EmptyState
              title="Belum ada aktivitas analisis tersimpan"
              description="Gunakan Pemindai Kamera di atas atau unggah gambar/video di halaman Analisis untuk mencatat hasil pertama."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('/analyze')}
                  className="rounded-lg bg-[#14532D] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#166534]"
                >
                  Analisis Sampel Sekarang
                </button>
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[540px] border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E7EB] text-[#6B7280]">
                    <th className="py-2 pr-3 font-medium">Sumber / File</th>
                    <th className="py-2 px-3 font-medium">Resolusi</th>
                    <th className="py-2 px-3 font-medium">Status</th>
                    <th className="py-2 px-3 text-right font-medium">Mean Cr</th>
                    <th className="py-2 px-3 text-right font-medium">Latensi</th>
                    <th className="py-2 pl-3 text-right font-medium">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F0F2EE]">
                  {recentItems.map((item) => (
                    <tr key={item.id} className="hover:bg-[#FAFBF9]">
                      <td className="py-2.5 pr-3">
                        <p className="max-w-[190px] truncate font-medium text-[#111827]">
                          {item.sourceFilename}
                        </p>
                        <p className="text-[11px] text-[#6B7280]">
                          {formatSourceTypeLabel(item.sourceType)} · {formatDateTime(item.createdAt)}
                        </p>
                      </td>
                      <td className="py-2.5 px-3 font-mono-num text-[#374151]">
                        {item.resolutionLabel}
                      </td>
                      <td className="py-2.5 px-3">
                        <RipenessStatusTag status={item.status} compact />
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#111827]">
                        {formatNumber(item.meanCr, 1)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono-num text-[#374151]">
                        {formatMs(item.latencyTotalMs)}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => onNavigate(`/results/${item.id}`)}
                          className="font-medium text-[#14532D] hover:underline whitespace-nowrap"
                        >
                          Detail
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {/* Experiment Insight Panel */}
        <section
          aria-label="Wawasan eksperimen kompresi"
          className="flex flex-col justify-between rounded-xl border border-[#E2E6DF] bg-white p-4 xl:col-span-5"
        >
          <div>
            <div className="mb-3 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display text-sm font-semibold text-[#111827]">
                  Wawasan Eksperimen Degradasi
                </h2>
                <p className="text-xs text-[#6B7280]">
                  Perbandingan MSE kromatisitas lintas preset resolusi &amp; kualitas lossy.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('/experiments')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#14532D] hover:underline whitespace-nowrap"
              >
                <span>Kelola</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </div>

            {latestExperiment ? (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-2 text-xs text-[#4B5563]">
                  <span className="font-medium text-[#111827]">
                    {latestExperiment.sourceFilename}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatDateTime(latestExperiment.createdAt)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-num">{latestExperiment.rows.length} kombinasi</span>
                </div>
                <DegradationChart rows={latestExperiment.rows} />
              </div>
            ) : (
              <EmptyState
                title="Belum ada sesi eksperimen dijalankan"
                description="Jalankan matriks eksperimen untuk mengukur efek kompresi JPEG lossy (Q10–Q85) dan downscaling (360p–Original) terhadap galat MSE Cb/Cr."
                action={
                  <button
                    type="button"
                    onClick={() => onNavigate('/experiments')}
                    className="rounded-lg border border-[#14532D] bg-white px-3.5 py-2 text-xs font-semibold text-[#14532D] transition-colors hover:bg-[#F0FDF4]"
                  >
                    Buat Eksperimen Baru
                  </button>
                }
              />
            )}
          </div>

          <div className="mt-4">
            <PrototypeNotice title="Integritas Pengukuran">
              Klasifikasi menggunakan aturan ambang <code className="font-mono">mean_cr</code> prototipe
              (&ge;150 Matang, &ge;132 Mengkal, &lt;132 Mentah). Akurasi berlabel ground-truth tidak tersedia
              tanpa dataset anotasi eksternal.
            </PrototypeNotice>
          </div>
        </section>
      </div>
    </div>
  );
}
