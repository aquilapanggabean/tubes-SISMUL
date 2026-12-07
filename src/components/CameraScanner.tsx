import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Eye, EyeOff, Loader2, Upload } from 'lucide-react';
import { scanFrame } from '../services/apiClient';
import type { CameraStatus, ResolutionPreset, ScanFrameResponse } from '../types/api';
import { formatMs, formatNumber, formatPercent } from '../utils/formatters';
import { CircularDetectionOverlay } from './CircularDetectionOverlay';

type SourceMode = 'sample-multi' | 'sample-single' | 'upload' | 'camera';

interface Props {
  cameraStatus: CameraStatus;
  onCameraStatusChange: (status: CameraStatus) => void;
  onResultChange?: (result: ScanFrameResponse) => void;
}

export function CameraScanner({
  cameraStatus,
  onCameraStatusChange,
  onResultChange,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [sourceMode, setSourceMode] = useState<SourceMode>('sample-multi');
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [showOverlay, setShowOverlay] = useState(true);
  const [result, setResult] = useState<ScanFrameResponse | null>(null);

  const [roiEnabled, setRoiEnabled] = useState(true);
  const [roiRadiusPct, setRoiRadiusPct] = useState(92);
  const [preset, setPreset] = useState<ResolutionPreset>('360p');
  const [lossyQuality, setLossyQuality] = useState(20);

  function matikanKamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    onCameraStatusChange('idle');
  }

  async function mulaiKamera() {
    setErrorMsg(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      onCameraStatusChange('no-camera');
      setErrorMsg('Browser ini tidak mendukung kamera.');
      return;
    }
    matikanKamera();
    onCameraStatusChange('requesting');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setSourceMode('camera');
      onCameraStatusChange('ready');
    } catch {
      onCameraStatusChange('error');
      setErrorMsg('Kamera gagal diakses. Gunakan foto sampel atau upload gambar.');
    }
  }

  async function ambilFrameVideo(): Promise<Blob> {
    const video = videoRef.current;
    if (!video || !video.videoWidth) throw new Error('Kamera belum siap.');
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext('2d')!.drawImage(video, 0, 0);
    const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/jpeg', 0.9));
    if (!blob) throw new Error('Gagal membaca frame video.');
    return blob;
  }

  async function prosesDeteksi(
    mode: SourceMode = sourceMode,
    fileOverride?: File | null,
    nextPreset = preset,
    nextQuality = lossyQuality,
    nextRadius = roiRadiusPct,
    nextRoiOn = roiEnabled,
  ) {
    setLoading(true);
    setErrorMsg(null);
    try {
      let frameBlob: Blob | undefined;
      if (mode === 'upload') {
        const f = fileOverride ?? uploadFile;
        if (!f) throw new Error('Pilih file foto terlebih dahulu.');
        frameBlob = f;
      } else if (mode === 'camera') {
        frameBlob = await ambilFrameVideo();
      }

      const res = await scanFrame({
        frameBlob,
        useSample: mode === 'sample-multi' || mode === 'sample-single',
        sampleVariant: mode === 'sample-multi' ? 'multi' : 'single',
        preset: nextPreset,
        lowThresh: 35,
        highThresh: 220,
        lossyQuality: nextQuality,
        roiEnabled: nextRoiOn,
        roiRadiusRatio: nextRadius / 100,
      });

      setSourceMode(mode);
      setResult(res);
      onResultChange?.(res);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Gagal memproses gambar.');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void prosesDeteksi('sample-multi');
    return () => matikanKamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (cameraStatus !== 'ready') return;
    const id = window.setInterval(() => {
      void prosesDeteksi('camera');
    }, 2000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraStatus, preset, lossyQuality, roiRadiusPct, roiEnabled]);

  const list = result?.detections ?? [];
  const jmlMatang = list.filter((d) => d.status === 'Matang').length;
  const jmlMengkal = list.filter((d) => d.status === 'Mengkal').length;
  const jmlMentah = list.filter((d) => d.status === 'Mentah').length;

  return (
    <div className="space-y-6">
      <div className="overflow-hidden rounded-3xl bg-[#1E2E1B] text-white shadow-sm">
        <div className="grid grid-cols-1 lg:grid-cols-12">
          {/* Kiri: Info & Hitungan Tomat */}
          <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-5">
            <div className="space-y-4">
              <p className="text-xs font-semibold tracking-wider text-[#B7D3A8]">
                DETEKSI RUANG WARNA YCbCr · TWO-STAGE PIPELINE
              </p>
              <h1 className="font-display text-2xl font-bold leading-tight sm:text-3xl">
                Kenali Kematangan Banyak Tomat dengan Mudah
              </h1>
              <p className="text-xs leading-relaxed text-[#D8E2D2] sm:text-sm">
                Overlay canvas otomatis menggambar batas elips pada setiap tomat di video atau foto lengkap dengan label warna kematangan.
              </p>

              <div className="grid grid-cols-3 gap-2.5 pt-2">
                <div className="rounded-2xl bg-white/10 p-3 text-center">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#DC2626] font-mono-num text-xs font-bold">
                    {jmlMatang}
                  </span>
                  <p className="mt-1.5 text-xs font-semibold">Matang</p>
                  <p className="text-[11px] text-[#FCA5A5]">Label Merah</p>
                </div>
                <div className="rounded-2xl bg-white/10 p-3 text-center">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#D97706] font-mono-num text-xs font-bold">
                    {jmlMengkal}
                  </span>
                  <p className="mt-1.5 text-xs font-semibold">Mengkal</p>
                  <p className="text-[11px] text-[#FDE68A]">Label Oranye</p>
                </div>
                <div className="rounded-2xl bg-white/10 p-3 text-center">
                  <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#16A34A] font-mono-num text-xs font-bold">
                    {jmlMentah}
                  </span>
                  <p className="mt-1.5 text-xs font-semibold">Mentah</p>
                  <p className="text-[11px] text-[#86EFAC]">Label Hijau</p>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-2.5 border-t border-white/15 pt-4">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-full bg-[#447A26] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#38661F]"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Upload Foto Tomat</span>
              </button>

              {cameraStatus !== 'ready' ? (
                <button
                  type="button"
                  onClick={() => void mulaiKamera()}
                  className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/25"
                >
                  <Camera className="h-3.5 w-3.5" />
                  <span>Buka Video Kamera</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={matikanKamera}
                  className="inline-flex items-center gap-2 rounded-full bg-[#DC2626] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#B91C1C]"
                >
                  <CameraOff className="h-3.5 w-3.5" />
                  <span>Matikan Kamera</span>
                </button>
              )}

              <input
                ref={fileRef}
                id="upload-foto-input"
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) {
                    if (cameraStatus === 'ready') matikanKamera();
                    setUploadFile(f);
                    void prosesDeteksi('upload', f);
                  }
                  e.target.value = '';
                }}
              />
            </div>
          </div>

          {/* Kanan: Video Feed / Foto + Overlay Canvas Elips */}
          <div className="flex min-h-[340px] flex-col items-center justify-center bg-[#121A11] p-4 sm:min-h-[410px] lg:col-span-7">
            <div className="mb-2.5 flex w-full items-center justify-between text-xs">
              <span className="text-[#D8E2D2]">
                {cameraStatus === 'ready'
                  ? 'Live Video Feed + Canvas Elips'
                  : sourceMode === 'sample-multi'
                    ? 'Contoh Keranjang Banyak Tomat'
                    : sourceMode === 'sample-single'
                      ? 'Contoh 1 Tomat Tunggal'
                      : `Foto Upload: ${uploadFile?.name || 'Gambar'}`}
              </span>

              <button
                type="button"
                onClick={() => setShowOverlay((v) => !v)}
                className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs font-medium text-white hover:bg-white/25"
              >
                {showOverlay ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                <span>{showOverlay ? 'Overlay Elips: Aktif' : 'Overlay Elips: Nonaktif'}</span>
              </button>
            </div>

            <div className="relative inline-block overflow-hidden rounded-2xl border border-white/15 bg-black">
              <video
                ref={videoRef}
                playsInline
                muted
                className={`max-h-[360px] w-auto object-contain ${
                  cameraStatus === 'ready' ? 'block' : 'hidden'
                }`}
              />

              {result && cameraStatus !== 'ready' && (
                <img
                  src={result.maskedPreviewDataUrl}
                  alt="Preview deteksi tomat"
                  className="block max-h-[360px] w-auto object-contain"
                />
              )}

              {!result && cameraStatus !== 'ready' && (
                <div className="flex h-64 w-96 flex-col items-center justify-center p-6 text-xs text-[#D8E2D2]">
                  <Loader2 className="mb-2 h-6 w-6 animate-spin" />
                  <span>Memuat deteksi elips tomat...</span>
                </div>
              )}

              {showOverlay && (
                <CircularDetectionOverlay
                  roi={
                    result?.roi ?? {
                      enabled: roiEnabled,
                      centerX: 0.5,
                      centerY: 0.5,
                      radiusRatio: roiRadiusPct / 100,
                    }
                  }
                  detections={list}
                  showRoiGuide={roiEnabled}
                  showDetections={Boolean(result)}
                  imageWidth={result?.stage1.outputWidth ?? 540}
                  imageHeight={result?.stage1.outputHeight ?? 360}
                />
              )}
            </div>

            {errorMsg && (
              <p className="mt-2 rounded-lg bg-[#DC2626]/90 px-3 py-1.5 text-xs text-white">
                {errorMsg}
              </p>
            )}
          </div>
        </div>
      </div>

      {/* Control Bar */}
      <div className="rounded-2xl border border-[#DCE2D5] bg-white p-4 shadow-xs">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4 md:items-center">
          <div className="md:border-r md:border-[#E5EAE0] md:pr-4">
            <label htmlFor="source-select" className="block text-[11px] text-[#6B7280]">
              Pilih Gambar / Video Uji
            </label>
            <select
              id="source-select"
              value={sourceMode}
              onChange={(e) => {
                const val = e.target.value as SourceMode;
                if (val === 'sample-multi' || val === 'sample-single') {
                  if (cameraStatus === 'ready') matikanKamera();
                  void prosesDeteksi(val);
                } else if (val === 'camera') {
                  void mulaiKamera();
                } else {
                  fileRef.current?.click();
                }
              }}
              className="mt-1 w-full bg-transparent text-xs font-semibold text-[#111827] focus:outline-none"
            >
              <option value="sample-multi">Keranjang Banyak Tomat (20 Tomat)</option>
              <option value="sample-single">Contoh 1 Tomat Tunggal</option>
              <option value="upload">Upload Foto dari Perangkat...</option>
              <option value="camera">Live Video Kamera</option>
            </select>
          </div>

          <div className="md:border-r md:border-[#E5EAE0] md:pr-4">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={roiEnabled}
                  onChange={(e) => {
                    const next = e.target.checked;
                    setRoiEnabled(next);
                    void prosesDeteksi(sourceMode, undefined, preset, lossyQuality, roiRadiusPct, next);
                  }}
                  className="h-3.5 w-3.5 rounded accent-[#3F7023]"
                />
                <span>Batas Elips Background</span>
              </label>
              <span className="font-mono-num font-semibold text-[#1E3518]">
                {roiEnabled ? `${roiRadiusPct}%` : 'Nonaktif'}
              </span>
            </div>
            <input
              type="range"
              min={50}
              max={98}
              step={2}
              disabled={!roiEnabled}
              value={roiRadiusPct}
              onChange={(e) => setRoiRadiusPct(Number(e.target.value))}
              onMouseUp={() =>
                void prosesDeteksi(sourceMode, undefined, preset, lossyQuality, roiRadiusPct, roiEnabled)
              }
              className="mt-1.5 w-full accent-[#3F7023]"
            />
          </div>

          <div className="md:border-r md:border-[#E5EAE0] md:pr-4">
            <div className="flex items-center justify-between text-[11px] text-[#6B7280]">
              <span>Stage 1 Downscaling &amp; JPEG</span>
              <span className="font-mono-num text-[#1E3518]">Q{lossyQuality}%</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <select
                value={preset}
                onChange={(e) => {
                  const next = e.target.value as ResolutionPreset;
                  setPreset(next);
                  void prosesDeteksi(sourceMode, undefined, next, lossyQuality, roiRadiusPct, roiEnabled);
                }}
                className="bg-transparent text-xs font-semibold text-[#111827] focus:outline-none"
              >
                <option value="360p">360p (Cepat)</option>
                <option value="720p">720p (HD)</option>
                <option value="original">Resolusi Asli</option>
              </select>
              <input
                type="range"
                min={10}
                max={90}
                step={10}
                value={lossyQuality}
                onChange={(e) => setLossyQuality(Number(e.target.value))}
                onMouseUp={() =>
                  void prosesDeteksi(sourceMode, undefined, preset, lossyQuality, roiRadiusPct, roiEnabled)
                }
                className="w-20 accent-[#3F7023]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <div className="text-xs">
              <p className="text-[11px] text-[#6B7280]">Mean Cr · MSE · Waktu</p>
              <p className="font-mono-num font-semibold text-[#111827]">
                {result
                  ? `${formatNumber(result.metrics.meanCr, 1)} · ${formatNumber(result.metrics.totalChromaMse, 1)} · ${formatMs(result.metrics.latencyMs.totalMs)}`
                  : '—'}
              </p>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void prosesDeteksi(sourceMode)}
              className="inline-flex h-10 shrink-0 items-center gap-2 rounded-full bg-[#3F7023] px-5 text-xs font-semibold text-white hover:bg-[#325A1B] disabled:opacity-50"
            >
              {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{loading ? 'Memproses...' : 'Pindai Ulang'}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Daftar Tomat Terdeteksi */}
      {result && list.length > 0 && (
        <div className="rounded-2xl border border-[#DCE2D5] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#EBF0E6] pb-3">
            <div>
              <h2 className="font-display text-base font-bold text-[#111827]">
                Daftar Elips Tomat Terdeteksi ({list.length} Buah)
              </h2>
              <p className="text-xs text-[#4B5563]">
                Nomor sesuai label elips pada canvas · Piksel valid Stage 2:{' '}
                <strong className="font-mono-num">{formatPercent(result.stage2.validRatio)}</strong>
              </p>
            </div>
            <div className="flex items-center gap-3 text-xs font-semibold">
              <span className="text-[#DC2626]">● Merah (Matang): {jmlMatang}</span>
              <span className="text-[#D97706]">● Oranye (Mengkal): {jmlMengkal}</span>
              <span className="text-[#16A34A]">● Hijau (Mentah): {jmlMentah}</span>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
            {list.map((det) => (
              <div
                key={det.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#E5EAE0] bg-[#F9FAF7] px-3 py-2 text-xs"
              >
                <div className="flex items-center gap-2">
                  <span
                    className={`flex h-6 w-6 items-center justify-center rounded-full font-mono-num text-[11px] font-bold text-white ${
                      det.status === 'Matang'
                        ? 'bg-[#DC2626]'
                        : det.status === 'Mengkal'
                          ? 'bg-[#D97706]'
                          : 'bg-[#16A34A]'
                    }`}
                  >
                    {det.id}
                  </span>
                  <span className="font-semibold text-[#111827]">{det.status}</span>
                </div>
                <span className="font-mono-num text-[11px] text-[#4B5563]">
                  Cr {det.meanCr.toFixed(0)} · Cb {det.meanCb.toFixed(0)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
