import { useEffect, useState, type FormEvent } from 'react';
import { FileVideo, Image as ImageIcon, Loader2, Play, Upload } from 'lucide-react';
import { ApiError, fetchVideoJob, submitAnalysis } from '../services/apiClient';
import type { ResolutionPreset, VideoJobStatus } from '../types/api';
import { ErrorBanner, PrototypeNotice } from '../components/UiStates';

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
  const [useSample, setUseSample] = useState<boolean>(false);
  const [preset, setPreset] = useState<ResolutionPreset>('360p');
  const [lowThresh, setLowThresh] = useState<number>(35);
  const [highThresh, setHighThresh] = useState<number>(220);
  const [enableLossy, setEnableLossy] = useState<boolean>(true);
  const [lossyQuality, setLossyQuality] = useState<number>(20);

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [videoJob, setVideoJob] = useState<VideoJobStatus | null>(null);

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

  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <form
        onSubmit={handleSubmit}
        className="rounded-xl border border-[#E2E6DF] bg-white p-5 space-y-5"
      >
        <div className="border-b border-[#E5E7EB] pb-3">
          <h2 className="font-display text-base font-semibold text-[#111827]">
            Analisis Citra atau Video Tomat (Two-Stage Pipeline)
          </h2>
          <p className="mt-0.5 text-xs text-[#4B5563]">
            Unggah foto atau rekaman video (maks. 6 frame berjarak merata), lalu jalankan Stage 1 Downscaling dan Stage 2 YCbCr Luminance Masking.
          </p>
        </div>

        {error && <ErrorBanner message={error} />}

        {/* Input Source Selection */}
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
              {selectedFile && !useSample ? selectedFile.name : 'Pilih File Gambar atau Video'}
            </span>
            <span className="mt-1 text-[11px] text-[#6B7280]">
              JPG, PNG, WebP · Video MP4, WebM, MOV {ffmpegAvailable ? '(FFmpeg siap)' : '(FFmpeg tidak tersedia)'}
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
              className="h-16 w-16 shrink-0 rounded-lg border border-[#E5E7EB] object-cover"
            />
            <div className="min-w-0">
              <p className="text-xs font-semibold text-[#111827]">
                Gunakan Sampel Tomat Bawaan
              </p>
              <p className="mt-0.5 text-[11px] text-[#4B5563]">
                Citra uji <code className="font-mono">sampel-tomat.jpg</code> (448×448 px) tersimpan di server lokal.
              </p>
              <p className="mt-1 text-[11px] font-medium text-[#14532D]">
                {useSample ? 'Terpilih sebagai input' : 'Klik untuk memilih sampel'}
              </p>
            </div>
          </button>
        </div>

        {/* Pipeline Parameter Controls */}
        <div className="grid grid-cols-1 gap-4 rounded-xl border border-[#E5E7EB] bg-[#FAFBF9] p-4 sm:grid-cols-2 lg:grid-cols-4">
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
              <option value="360p">360p (Tanpa upscaling)</option>
              <option value="720p">720p (Tanpa upscaling)</option>
              <option value="1080p">1080p (Tanpa upscaling)</option>
              <option value="original">Original (Resolusi asli)</option>
            </select>
          </div>

          <div>
            <label htmlFor="analyze-low" className="block text-xs font-medium text-[#374151]">
              Stage 2: Ambang Shadow (Y)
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
              Stage 2: Ambang Glare (Y)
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

        <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
          <div className="flex items-center gap-2 text-xs text-[#6B7280]">
            <ImageIcon className="h-4 w-4" aria-hidden="true" />
            <span>Hasil &amp; snapshot WebP/PNG disimpan ke SQLite untuk inspeksi detail.</span>
          </div>

          <button
            type="submit"
            disabled={submitting || (!selectedFile && !useSample)}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-[#14532D] px-5 text-xs font-semibold text-white transition-colors hover:bg-[#166534] disabled:cursor-not-allowed disabled:opacity-50 whitespace-nowrap"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <Play className="h-4 w-4" aria-hidden="true" />
            )}
            <span>{submitting ? 'Memproses Pipeline...' : 'Jalankan Analisis'}</span>
          </button>
        </div>
      </form>

      <PrototypeNotice title="Aturan Stage 1 & Stage 2">
        Stage 1 tidak melakukan upscaling apabila tinggi input lebih kecil dari preset target. Stage 2 menghitung metrik Cb/Cr dan MSE hanya pada piksel dalam rentang luminansi valid ({lowThresh}–{highThresh}); jika seluruh piksel tersaring, metrik ditandai sebagai <code className="font-mono">Unavailable</code>.
      </PrototypeNotice>
    </div>
  );
}
