import { useEffect, useState, type FormEvent } from 'react';
import { FileVideo, Image as ImageIcon, Loader2, Play, SlidersHorizontal, Upload } from 'lucide-react';
import { CircularDetectionOverlay } from '../components/CircularDetectionOverlay';
import { ErrorBanner, PrototypeNotice } from '../components/UiStates';
import { ApiError, fetchVideoJob, submitAnalysis } from '../services/apiClient';
import type { ResolutionPreset, VideoJobStatus } from '../types/api';

interface AnalyzePageProps {
  sampleAvailable: boolean;
  ffmpegAvailable: boolean;
  onCompleted: (analysisId: string) => void;
}

export function AnalyzePage({
  sampleAvailable,
  ffmpegAvailable,
  onCompleted,
}: AnalyzePageProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [useSample, setUseSample] = useState<boolean>(true);
  const [roiEnabled, setRoiEnabled] = useState<boolean>(true);
  const [roiRadiusPct, setRoiRadiusPct] = useState<number>(82);

  const [showAdvanced, setShowAdvanced] = useState<boolean>(false);
  const [preset, setPreset] = useState<ResolutionPreset>('360p');
  const [lowThresh, setLowThresh] = useState<number>(35);
  const [highThresh, setHighThresh] = useState<number>(220);
  const [enableLossy, setEnableLossy] = useState<boolean>(true);
  const [lossyQuality, setLossyQuality] = useState<number>(20);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [videoJob, setVideoJob] = useState<VideoJobStatus | null>(null);

  useEffect(() => {
    if (!selectedFile) {
      setPreviewUrl(null);
      return;
    }
    if (selectedFile.type.startsWith('image/')) {
      const url = URL.createObjectURL(selectedFile);
      setPreviewUrl(url);
      return () => URL.revokeObjectURL(url);
    }
    setPreviewUrl(null);
  }, [selectedFile]);

  // Poll active video background job
  useEffect(() => {
    if (!videoJob || videoJob.status === 'completed' || videoJob.status === 'failed') {
      return;
    }
    const timer = window.setInterval(async () => {
      try {
        const next = await fetchVideoJob(videoJob.jobId);
        setVideoJob(next);
        if (next.status === 'completed' && next.analysisId) {
          onCompleted(next.analysisId);
        } else if (next.status === 'failed') {
          setError(next.error || 'Pemrosesan video gagal.');
          setSubmitting(false);
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal memeriksa status job video.');
        setSubmitting(false);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [videoJob, onCompleted]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!selectedFile && !useSample) {
      setError('Pilih file gambar/video terlebih dahulu atau gunakan citra sampel bawaan.');
      return;
    }

    setError(null);
    setVideoJob(null);
    setSubmitting(true);

    try {
      const res = await submitAnalysis({
        file: useSample ? undefined : selectedFile ?? undefined,
        useSample,
        preset,
        lowThresh,
        highThresh,
        lossyQuality: enableLossy ? lossyQuality : null,
        roiEnabled,
        roiRadiusRatio: roiRadiusPct / 100,
      });

      if (res.kind === 'analysis') {
        onCompleted(res.data.id);
      } else {
        setVideoJob(res.data);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menjalankan analisis.');
      setSubmitting(false);
    }
  };

  const activePreviewSrc = useSample ? '/sampel-tomat.jpg' : previewUrl;

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-[#E2E6DF] bg-white p-5 space-y-5"
      >
        <div className="border-b border-[#E5E7EB] pb-3">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Cek Kematangan Tomat dari Foto atau Video (3 Langkah Mudah)
          </h2>
          <p className="mt-0.5 text-xs text-[#4B5563]">
            Pilih foto tomat, atur batasan lingkaran agar latar belakang terpotong rapi, lalu klik tombol proses untuk melihat lingkaran identifikasi mana yang matang dan mentah.
          </p>
        </div>

        {error && <ErrorBanner message={error} />}

        {/* Step 1: Input Source Selection */}
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#14532D] font-mono-num text-[11px] font-bold text-white">
              1
            </span>
            <h3 className="font-display text-xs font-semibold text-[#111827]">
              Pilih Sumber Foto atau Video Tomat
            </h3>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <label
              htmlFor="media-file-input"
              className={`flex cursor-pointer flex-col items-center justify-center rounded-xl border border-dashed p-5 text-center transition-colors ${
                selectedFile && !useSample
                  ? 'border-[#14532D] bg-[#F0FDF4]/60'
                  : 'border-[#D1D5DB] bg-[#FAFBF9] hover:border-[#9CA3AF]'
              }`}
            >
              <Upload className="mb-2 h-6 w-6 text-[#14532D]" aria-hidden="true" />
              <span className="text-xs font-semibold text-[#111827]">
                {selectedFile && !useSample ? selectedFile.name : 'Unggah Foto atau Video Sendiri'}
              </span>
              <span className="mt-1 text-[11px] text-[#6B7280]">
                Format Foto (JPG, PNG, WebP) atau Video (MP4, WebM){' '}
                {ffmpegAvailable ? '' : '· Diproses di browser'}
              </span>
              <input
                id="media-file-input"
                type="file"
                accept="image/*,video/*"
                className="sr-only"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  setSelectedFile(file);
                  if (file) setUseSample(false);
                }}
              />
            </label>

            <button
              type="button"
              disabled={!sampleAvailable}
              onClick={() => {
                setUseSample(true);
                setSelectedFile(null);
              }}
              className={`flex items-center gap-4 rounded-xl border p-4 text-left transition-colors ${
                useSample
                  ? 'border-[#14532D] bg-[#F0FDF4]/60'
                  : 'border-[#E5E7EB] bg-[#FAFBF9] hover:border-[#9CA3AF]'
              } disabled:opacity-50`}
            >
              <img
                src="/sampel-tomat.jpg"
                alt="Sampel Tomat Bawaan"
                className="h-16 w-16 shrink-0 rounded-full border-2 border-[#14532D] object-cover"
              />
              <div className="min-w-0">
                <p className="text-xs font-semibold text-[#111827]">
                  Gunakan Contoh Foto Tomat Bawaan
                </p>
                <p className="mt-0.5 text-[11px] text-[#4B5563]">
                  Langsung siap diuji tanpa perlu unggah file (<code className="font-mono">sampel-tomat.jpg</code>).
                </p>
                <p className="mt-1 text-[11px] font-semibold text-[#14532D]">
                  {useSample ? '✓ Terpilih sebagai foto uji' : 'Klik untuk memakai contoh ini'}
                </p>
              </div>
            </button>
          </div>
        </div>

        {/* Step 2: Circular Background Boundary Preview */}
        <div className="space-y-2.5 rounded-xl border border-[#E5E7EB] bg-[#FAFBF9] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-[#14532D] font-mono-num text-[11px] font-bold text-white">
                2
              </span>
              <div>
                <h3 className="font-display text-xs font-semibold text-[#111827]">
                  Atur Batasan Lingkaran Background (Fokus Area Tomat)
                </h3>
                <p className="text-[11px] text-[#4B5563]">
                  Area gelap di luar lingkaran tidak akan dihitung agar warna meja/latar belakang tidak mengganggu hasil.
                </p>
              </div>
            </div>

            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-[#111827]">
              <input
                type="checkbox"
                checked={roiEnabled}
                onChange={(e) => setRoiEnabled(e.target.checked)}
                className="h-3.5 w-3.5 rounded-full border-[#D1D5DB] text-[#14532D]"
              />
              <span>Aktifkan Batasan Lingkaran</span>
            </label>
          </div>

          {activePreviewSrc && (
            <div className="flex flex-col items-center gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative inline-block overflow-hidden rounded-lg border border-[#D1D5DB] bg-[#141916]">
                <img
                  src={activePreviewSrc}
                  alt="Pratinjau batasan lingkaran"
                  className="block h-44 w-44 object-cover sm:h-48 sm:w-48"
                />
                <CircularDetectionOverlay
                  roi={{
                    enabled: roiEnabled,
                    centerX: 0.5,
                    centerY: 0.5,
                    radiusRatio: roiRadiusPct / 100,
                  }}
                  showRoiGuide={roiEnabled}
                  showDetections={false}
                />
              </div>

              <div className="flex-1 space-y-3 text-xs">
                <div>
                  <div className="flex items-center justify-between">
                    <label htmlFor="analyze-roi-slider" className="font-medium text-[#374151]">
                      Ukuran Lingkaran Pembatas Background:
                    </label>
                    <span className="font-mono-num font-semibold text-[#14532D]">
                      {roiEnabled ? `${roiRadiusPct}%` : 'Nonaktif'}
                    </span>
                  </div>
                  <input
                    id="analyze-roi-slider"
                    type="range"
                    min={50}
                    max={96}
                    step={2}
                    disabled={!roiEnabled}
                    value={roiRadiusPct}
                    onChange={(e) => setRoiRadiusPct(Number(e.target.value))}
                    className="mt-2 w-full accent-[#14532D] disabled:opacity-40"
                  />
                  <p className="mt-1 text-[11px] text-[#6B7280]">
                    Kecilkan persentase jika foto memiliki banyak latar belakang meja/keranjang di tepi gambar.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Collapsible Advanced Multimedia Parameters */}
        <div className="rounded-xl border border-[#E5E7EB] bg-white">
          <button
            type="button"
            onClick={() => setShowAdvanced((v) => !v)}
            className="flex w-full items-center justify-between px-4 py-3 text-left text-xs font-medium text-[#374151] hover:bg-[#FAFBF9]"
          >
            <span className="inline-flex items-center gap-2">
              <SlidersHorizontal className="h-4 w-4 text-[#14532D]" />
              <span>
                Pengaturan Lanjutan Sistem Multimedia (Resolusi Stage 1, Filter Cahaya Y &amp; Kompresi Lossy)
              </span>
            </span>
            <span className="text-xs font-semibold text-[#14532D]">
              {showAdvanced ? 'Sembunyikan' : 'Atur Parameter'}
            </span>
          </button>

          {showAdvanced && (
            <div className="grid grid-cols-1 gap-4 border-t border-[#E5E7EB] bg-[#FAFBF9] p-4 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="analyze-preset" className="block text-xs font-medium text-[#374151]">
                  Stage 1: Target Resolusi
                </label>
                <select
                  id="analyze-preset"
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as ResolutionPreset)}
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#111827]"
                >
                  <option value="360p">360p (Cepat &amp; Ringan)</option>
                  <option value="720p">720p (Menengah)</option>
                  <option value="1080p">1080p (Tinggi)</option>
                  <option value="original">Original (Resolusi asli)</option>
                </select>
              </div>

              <div>
                <label htmlFor="analyze-low" className="block text-xs font-medium text-[#374151]">
                  Stage 2: Batas Bayangan (Y)
                </label>
                <input
                  id="analyze-low"
                  type="number"
                  min={0}
                  max={200}
                  value={lowThresh}
                  onChange={(e) => setLowThresh(Math.max(0, Math.min(200, Number(e.target.value))))}
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 font-mono-num text-xs text-[#111827]"
                />
              </div>

              <div>
                <label htmlFor="analyze-high" className="block text-xs font-medium text-[#374151]">
                  Stage 2: Batas Silau (Y)
                </label>
                <input
                  id="analyze-high"
                  type="number"
                  min={lowThresh + 1}
                  max={255}
                  value={highThresh}
                  onChange={(e) =>
                    setHighThresh(Math.max(lowThresh + 1, Math.min(255, Number(e.target.value))))
                  }
                  className="mt-1.5 h-9 w-full rounded-lg border border-[#D1D5DB] bg-white px-2.5 font-mono-num text-xs text-[#111827]"
                />
              </div>

              <div>
                <div className="flex items-center justify-between">
                  <label htmlFor="analyze-quality" className="text-xs font-medium text-[#374151]">
                    Kompresi Lossy JPEG
                  </label>
                  <input
                    type="checkbox"
                    aria-label="Aktifkan simulasi kompresi JPEG lossy"
                    checked={enableLossy}
                    onChange={(e) => setEnableLossy(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#14532D]"
                  />
                </div>
                <div className="mt-2 flex items-center gap-2">
                  <input
                    id="analyze-quality"
                    type="range"
                    min={5}
                    max={95}
                    step={5}
                    disabled={!enableLossy}
                    value={lossyQuality}
                    onChange={(e) => setLossyQuality(Number(e.target.value))}
                    className="w-full accent-[#14532D] disabled:opacity-40"
                  />
                  <span className="w-10 text-right font-mono-num text-xs font-medium text-[#111827]">
                    {enableLossy ? `${lossyQuality}%` : 'Off'}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Async Video Job Progress */}
        {videoJob && (
          <div className="rounded-lg border border-[#E2E6DF] bg-[#F8F9F7] p-4">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-2 font-medium text-[#111827]">
                <FileVideo className="h-4 w-4 text-[#14532D]" aria-hidden="true" />
                <span>{videoJob.message}</span>
              </span>
              <span className="font-mono-num text-[#374151]">{videoJob.progressPct}%</span>
            </div>
            <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E5E7EB]">
              <div
                className="h-full bg-[#14532D] transition-all"
                style={{ width: `${videoJob.progressPct}%` }}
              />
            </div>
          </div>
        )}

        {/* Step 3: Run Button */}
        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-xs text-[#6B7280]">
            <ImageIcon className="h-4 w-4" aria-hidden="true" />
            <span>
              Hasil akan menampilkan lingkaran bulat pada area tomat yang matang maupun mentah.
            </span>
          </div>

          <button
            type="submit"
            disabled={submitting || (!selectedFile && !useSample)}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-[#14532D] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            <span>
              {submitting ? 'Memproses Identifikasi...' : '3. Cek Kematangan Sekarang'}
            </span>
          </button>
        </div>
      </form>

      <PrototypeNotice title="Cara Kerja Batasan Lingkaran & Identifikasi Bulat">
        Stage 1 mengecilkan ukuran citra tanpa upscaling, lalu Stage 2 membatasi latar belakang di luar lingkaran fokus, menyaring bayangan/silau ({lowThresh}–{highThresh}), dan mengelompokkan area tomat dengan penanda lingkaran bulat berdasarkan skor kemerahan <code className="font-mono">Cr</code>.
      </PrototypeNotice>
    </div>
  );
}
