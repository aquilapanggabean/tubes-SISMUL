import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  Eye,
  Loader2,
  RefreshCw,
  Save,
  ScanLine,
  Video,
} from 'lucide-react';
import { ApiError, scanFrame } from '../services/apiClient';
import type {
  CameraStatus,
  ResolutionPreset,
  ScanFrameResponse,
} from '../types/api';
import { formatMs, formatNumber, formatPercent } from '../utils/formatters';
import { ErrorBanner, RipenessStatusTag } from './UiStates';

interface VideoDeviceOption {
  deviceId: string;
  label: string;
}

interface CameraScannerProps {
  cameraStatus: CameraStatus;
  onCameraStatusChange: (status: CameraStatus) => void;
  onSavedToHistory?: (savedId: string) => void;
  onOpenResult?: (id: string) => void;
  showPipelineControls?: boolean;
  compact?: boolean;
}

export function CameraScanner({
  cameraStatus,
  onCameraStatusChange,
  onSavedToHistory,
  onOpenResult,
  showPipelineControls = false,
  compact = false,
}: CameraScannerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const inFlightRef = useRef(false);
  const lastCapturedBlobRef = useRef<Blob | null>(null);
  const lastWasSampleRef = useRef(false);

  const [devices, setDevices] = useState<VideoDeviceOption[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isScanning, setIsScanning] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [periodicEnabled, setPeriodicEnabled] = useState(false);
  const [showMaskedOverlay, setShowMaskedOverlay] = useState(false);
  const [lastResult, setLastResult] = useState<ScanFrameResponse | null>(null);

  // Pipeline parameters
  const [preset, setPreset] = useState<ResolutionPreset>('360p');
  const [lowThresh, setLowThresh] = useState<number>(35);
  const [highThresh, setHighThresh] = useState<number>(220);
  const [lossyQuality, setLossyQuality] = useState<number>(20);

  const stopCamera = useCallback(() => {
    setPeriodicEnabled(false);
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    onCameraStatusChange('idle');
  }, [onCameraStatusChange]);

  // Mandatory track cleanup on unmount
  useEffect(() => {
    return () => {
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }
    };
  }, []);

  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list
        .filter((d) => d.kind === 'videoinput')
        .map((d, idx) => ({
          deviceId: d.deviceId,
          label: d.label || `Kamera ${idx + 1}`,
        }));
      setDevices(cams);
      if (cams.length > 0 && !selectedDeviceId) {
        setSelectedDeviceId(cams[0].deviceId);
      }
    } catch {
      // Ignore enumeration errors before permission is granted
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    void refreshDevices();
  }, [refreshDevices]);

  const startCamera = useCallback(
    async (explicitDeviceId?: string) => {
      setCameraError(null);
      setScanError(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        onCameraStatusChange('no-camera');
        setCameraError(
          'Browser atau konteks saat ini tidak mendukung akses kamera (MediaDevices API tidak tersedia).',
        );
        return;
      }

      // Clean up any existing stream before opening a new one
      if (streamRef.current) {
        for (const track of streamRef.current.getTracks()) {
          track.stop();
        }
        streamRef.current = null;
      }

      onCameraStatusChange('requesting');
      const targetDevice = explicitDeviceId ?? selectedDeviceId;

      try {
        const constraints: MediaStreamConstraints = {
          audio: false,
          video: targetDevice
            ? { deviceId: { exact: targetDevice }, width: { ideal: 1280 }, height: { ideal: 720 } }
            : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        };

        const stream = await navigator.mediaDevices.getUserMedia(constraints);
        streamRef.current = stream;

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }

        // Listen for physical disconnect
        const videoTrack = stream.getVideoTracks()[0];
        if (videoTrack) {
          videoTrack.onended = () => {
            stopCamera();
            setCameraError('Perangkat kamera terputus saat digunakan.');
            onCameraStatusChange('error');
          };
        }

        onCameraStatusChange('ready');
        await refreshDevices();
      } catch (err) {
        const name = err instanceof DOMException ? err.name : '';
        if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
          onCameraStatusChange('permission-denied');
          setCameraError(
            'Izin akses kamera ditolak oleh browser. Izinkan kamera pada pengaturan situs untuk memindai langsung.',
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          onCameraStatusChange('no-camera');
          setCameraError(
            'Tidak ditemukan perangkat kamera yang terhubung. Anda tetap dapat menguji pipeline dengan frame sampel bawaan.',
          );
        } else {
          onCameraStatusChange('error');
          setCameraError(
            err instanceof Error
              ? `Gagal mengaktifkan kamera: ${err.message}`
              : 'Kamera tidak dapat diakses.',
          );
        }
      }
    },
    [onCameraStatusChange, refreshDevices, selectedDeviceId, stopCamera],
  );

  const captureVideoBlob = useCallback(async (): Promise<Blob> => {
    const video = videoRef.current;
    if (!video || video.readyState < 2 || video.videoWidth === 0 || video.videoHeight === 0) {
      throw new Error('Frame video belum siap. Tunggu beberapa saat setelah kamera aktif.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Gagal membuat kanvas penangkap frame.');
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92),
    );
    if (!blob) {
      throw new Error('Gagal mengonversi frame kamera menjadi gambar JPEG.');
    }
    return blob;
  }, []);

  const runScan = useCallback(
    async (mode: 'camera' | 'sample', save = false) => {
      if (inFlightRef.current && !save) return;
      inFlightRef.current = true;
      if (save) {
        setIsSaving(true);
      } else {
        setIsScanning(true);
      }
      setScanError(null);

      try {
        let res: ScanFrameResponse;
        if (mode === 'sample') {
          res = await scanFrame({
            useSample: true,
            preset,
            lowThresh,
            highThresh,
            lossyQuality,
            save,
          });
          lastCapturedBlobRef.current = null;
          lastWasSampleRef.current = true;
        } else {
          const blob =
            save && lastCapturedBlobRef.current && cameraStatus !== 'ready'
              ? lastCapturedBlobRef.current
              : await captureVideoBlob();
          lastCapturedBlobRef.current = blob;
          lastWasSampleRef.current = false;
          res = await scanFrame({
            frameBlob: blob,
            preset,
            lowThresh,
            highThresh,
            lossyQuality,
            save,
          });
        }

        setLastResult(res);
        if (res.savedId && onSavedToHistory) {
          onSavedToHistory(res.savedId);
        }
      } catch (err) {
        const msg =
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : 'Pemindaian frame gagal.';
        setScanError(msg);
        if (err instanceof ApiError && err.isOffline) {
          setPeriodicEnabled(false);
        }
      } finally {
        inFlightRef.current = false;
        setIsScanning(false);
        setIsSaving(false);
      }
    },
    [
      cameraStatus,
      captureVideoBlob,
      highThresh,
      lossyQuality,
      lowThresh,
      onSavedToHistory,
      preset,
    ],
  );

  // Periodic sampling timer (strict single-in-flight protected)
  useEffect(() => {
    if (!periodicEnabled || cameraStatus !== 'ready') {
      return;
    }
    const id = window.setInterval(() => {
      if (!inFlightRef.current) {
        void runScan('camera', false);
      }
    }, 2500);
    return () => window.clearInterval(id);
  }, [cameraStatus, periodicEnabled, runScan]);

  const handleSaveLastFrame = async () => {
    if (!lastResult) return;
    if (lastWasSampleRef.current) {
      await runScan('sample', true);
    } else if (lastCapturedBlobRef.current) {
      setIsSaving(true);
      setScanError(null);
      try {
        const res = await scanFrame({
          frameBlob: lastCapturedBlobRef.current,
          preset,
          lowThresh,
          highThresh,
          lossyQuality,
          save: true,
        });
        setLastResult(res);
        if (res.savedId && onSavedToHistory) {
          onSavedToHistory(res.savedId);
        }
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Gagal menyimpan snapshot.');
      } finally {
        setIsSaving(false);
      }
    }
  };

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
      {/* Main Camera Preview Surface */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-[#E2E6DF] bg-white lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
          <div className="flex items-center gap-2">
            <Video className="h-4 w-4 text-[#14532D]" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-[#111827]">
              Pratinjau Pemindai Kamera
            </h2>
          </div>

          <div className="flex items-center gap-2 text-xs text-[#4B5563]">
            {lastResult && cameraStatus === 'ready' && (
              <button
                type="button"
                onClick={() => setShowMaskedOverlay((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  showMaskedOverlay
                    ? 'border-[#14532D] bg-[#14532D] text-white'
                    : 'border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F9FAFB]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showMaskedOverlay ? 'Lihat Feed Kamera' : 'Lihat Hasil Mask'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Viewfinder Box */}
        <div
          className={`relative flex flex-1 items-center justify-center bg-[#121614] ${
            compact ? 'min-h-[280px] sm:min-h-[340px]' : 'min-h-[340px] sm:min-h-[400px]'
          }`}
          data-testid="camera-viewfinder"
        >
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full max-h-[420px] w-full object-contain ${
              cameraStatus === 'ready' && !showMaskedOverlay ? 'block' : 'hidden'
            }`}
          />

          {/* Show Masked Result Preview ONLY when user captured/tested and toggles mask or camera is off */}
          {lastResult && (showMaskedOverlay || cameraStatus !== 'ready') && (
            <div className="relative flex h-full w-full flex-col items-center justify-center p-3">
              <img
                src={lastResult.maskedPreviewDataUrl}
                alt="Hasil Luminance Masking frame yang dipindai"
                className="max-h-[360px] w-auto rounded object-contain"
              />
              <div className="mt-2 rounded bg-black/75 px-3 py-1 text-[11px] text-[#E5E7EB]">
                {lastWasSampleRef.current
                  ? 'Pratinjau Luminance Mask dari Sampel Bawaan (Bukan feed kamera langsung)'
                  : `Pratinjau Luminance Mask frame terakhir (${lastResult.stage1.outputWidth}x${lastResult.stage1.outputHeight})`}
              </div>
            </div>
          )}

          {/* Honest Empty / Inactive / Error Viewfinder States (no fake static tomato photo) */}
          {cameraStatus !== 'ready' && !lastResult && (
            <div className="flex max-w-md flex-col items-center px-6 py-8 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-lg border border-[#2B332E] bg-[#1A211D] text-[#9CA3AF]">
                {cameraStatus === 'requesting' ? (
                  <Loader2 className="h-5 w-5 animate-spin text-[#D1D5DB]" />
                ) : (
                  <CameraOff className="h-5 w-5" />
                )}
              </div>
              <p className="font-display text-sm font-semibold text-white">
                {cameraStatus === 'requesting'
                  ? 'Meminta izin akses kamera...'
                  : cameraStatus === 'permission-denied'
                    ? 'Izin Kamera Ditolak'
                    : cameraStatus === 'no-camera'
                      ? 'Perangkat Kamera Tidak Tersedia'
                      : cameraStatus === 'error'
                        ? 'Koneksi Kamera Terputus'
                        : 'Kamera Belum Diaktifkan'}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#9CA3AF]">
                {cameraError ||
                  'Aktifkan kamera untuk mengambil frame langsung dan memprosesnya melalui pipeline YCbCr di backend, atau jalankan pengujian cepat pada frame sampel bawaan.'}
              </p>
            </div>
          )}
        </div>

        {/* Bottom Camera Action Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] bg-[#FAFBF9] px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            {cameraStatus !== 'ready' ? (
              <button
                type="button"
                onClick={() => void startCamera()}
                disabled={cameraStatus === 'requesting'}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#14532D] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {cameraStatus === 'requesting' ? 'Menghubungkan...' : 'Aktifkan Kamera'}
                </span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void runScan('camera', false)}
                  disabled={isScanning}
                  className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#14532D] px-3.5 text-xs font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                >
                  {isScanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isScanning ? 'Memindai...' : 'Ambil & Pindai Frame'}</span>
                </button>

                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#374151] transition-colors hover:bg-[#F3F4F6] whitespace-nowrap"
                >
                  <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Hentikan Kamera</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void runScan('sample', false)}
              disabled={isScanning}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 text-xs font-medium text-[#374151] transition-colors hover:bg-[#F3F4F6] disabled:opacity-50 whitespace-nowrap"
            >
              <ScanLine className="h-3.5 w-3.5 text-[#C83226]" aria-hidden="true" />
              <span>Uji Frame Sampel</span>
            </button>
          </div>

          {devices.length > 0 && (
            <div className="flex items-center gap-2">
              <label htmlFor="camera-device-select" className="sr-only">
                Pilih perangkat kamera
              </label>
              <select
                id="camera-device-select"
                value={selectedDeviceId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setSelectedDeviceId(nextId);
                  if (cameraStatus === 'ready') {
                    void startCamera(nextId);
                  }
                }}
                className="h-9 max-w-[200px] rounded-lg border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#111827] focus:border-[#14532D] focus:outline-none"
              >
                {devices.map((d) => (
                  <option key={d.deviceId} value={d.deviceId}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      </div>

      {/* Adjacent Control & Live Telemetry Panel */}
      <div className="flex flex-col justify-between rounded-xl border border-[#E2E6DF] bg-white p-4 lg:col-span-5">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Kontrol & Hasil Pemindaian Frame
              </h2>
              <p className="mt-0.5 text-xs text-[#4B5563]">
                Pemindaian mengirim frame tunggal ke <code className="font-mono text-[11px]">/api/scan-frame</code>.
              </p>
            </div>
            {lastResult && <RipenessStatusTag status={lastResult.classification.status} />}
          </div>

          {scanError && <ErrorBanner message={scanError} />}

          {/* Periodic sampling toggle when camera is active */}
          {cameraStatus === 'ready' && (
            <div className="flex items-center justify-between rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] px-3 py-2.5">
              <div>
                <p className="text-xs font-medium text-[#111827]">
                  Mode Sampling Berkala (2,5 detik)
                </p>
                <p className="text-[11px] text-[#6B7280]">
                  Mengirim 1 frame tiap 2,5 dtk secara bergantian (bukan pelacakan video kontinu).
                </p>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={periodicEnabled}
                onClick={() => setPeriodicEnabled((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
                  periodicEnabled ? 'bg-[#14532D]' : 'bg-[#D1D5DB]'
                }`}
              >
                <span className="sr-only">Aktifkan sampling berkala</span>
                <span
                  className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                    periodicEnabled ? 'translate-x-6' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>
          )}

          {/* Optional Stage 1 & Stage 2 controls (shown on Live Scan page) */}
          {showPipelineControls && (
            <div className="grid grid-cols-2 gap-3 rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
              <div>
                <label
                  htmlFor="scan-preset"
                  className="block text-[11px] font-medium text-[#374151]"
                >
                  Resolusi Stage 1
                </label>
                <select
                  id="scan-preset"
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as ResolutionPreset)}
                  className="mt-1 h-8 w-full rounded-md border border-[#D1D5DB] bg-white px-2 text-xs text-[#111827]"
                >
                  <option value="360p">360p (Non-upscaling)</option>
                  <option value="720p">720p (Non-upscaling)</option>
                  <option value="1080p">1080p (Non-upscaling)</option>
                  <option value="original">Original</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="scan-quality"
                  className="block text-[11px] font-medium text-[#374151]"
                >
                  Simulasi Lossy JPEG ({lossyQuality}%)
                </label>
                <input
                  id="scan-quality"
                  type="range"
                  min={5}
                  max={95}
                  step={5}
                  value={lossyQuality}
                  onChange={(e) => setLossyQuality(Number(e.target.value))}
                  className="mt-2 w-full accent-[#14532D]"
                />
              </div>

              <div>
                <label
                  htmlFor="scan-low-thresh"
                  className="block text-[11px] font-medium text-[#374151]"
                >
                  Batas Bayangan (Y &lt; {lowThresh})
                </label>
                <input
                  id="scan-low-thresh"
                  type="number"
                  min={0}
                  max={200}
                  value={lowThresh}
                  onChange={(e) => setLowThresh(Math.max(0, Math.min(200, Number(e.target.value))))}
                  className="mt-1 h-8 w-full rounded-md border border-[#D1D5DB] bg-white px-2 font-mono-num text-xs"
                />
              </div>

              <div>
                <label
                  htmlFor="scan-high-thresh"
                  className="block text-[11px] font-medium text-[#374151]"
                >
                  Batas Silau (Y &gt; {highThresh})
                </label>
                <input
                  id="scan-high-thresh"
                  type="number"
                  min={lowThresh + 1}
                  max={255}
                  value={highThresh}
                  onChange={(e) =>
                    setHighThresh(Math.max(lowThresh + 1, Math.min(255, Number(e.target.value))))
                  }
                  className="mt-1 h-8 w-full rounded-md border border-[#D1D5DB] bg-white px-2 font-mono-num text-xs"
                />
              </div>
            </div>
          )}

          {/* Scan Result Metrics */}
          {lastResult ? (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
                  <p className="text-[11px] text-[#6B7280]">Rata-rata Cr (Valid)</p>
                  <p className="mt-0.5 font-mono-num text-lg font-semibold text-[#111827]">
                    {formatNumber(lastResult.metrics.meanCr)}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
                  <p className="text-[11px] text-[#6B7280]">Rata-rata Cb (Valid)</p>
                  <p className="mt-0.5 font-mono-num text-lg font-semibold text-[#111827]">
                    {formatNumber(lastResult.metrics.meanCb)}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
                  <p className="text-[11px] text-[#6B7280]">
                    Total Chroma MSE (Q{lastResult.metrics.lossyQuality ?? '—'})
                  </p>
                  <p className="mt-0.5 font-mono-num text-base font-semibold text-[#111827]">
                    {formatNumber(lastResult.metrics.totalChromaMse)}
                  </p>
                </div>
                <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
                  <p className="text-[11px] text-[#6B7280]">Latensi Total Pipeline</p>
                  <p className="mt-0.5 font-mono-num text-base font-semibold text-[#111827]">
                    {formatMs(lastResult.metrics.latencyMs.totalMs)}
                  </p>
                </div>
              </div>

              <div className="space-y-1 rounded-lg border border-[#E5E7EB] px-3 py-2.5 text-xs text-[#374151]">
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Dimensi Stage 1</span>
                  <span className="font-mono-num">
                    {lastResult.stage1.outputWidth}×{lastResult.stage1.outputHeight} ({lastResult.stage1.preset})
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Rasio Piksel Valid Mask</span>
                  <span className="font-mono-num">{formatPercent(lastResult.stage2.validRatio)}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Metode Klasifikasi</span>
                  <span>Rule-Based mean_cr (Prototipe)</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-[#6B7280]">Estimasi Umur Simpan</span>
                  <span className="text-[#4B5563]">
                    {lastResult.classification.shelfLife.rangeLabel}
                  </span>
                </div>
              </div>

              <p className="text-[11px] leading-relaxed text-[#6B7280]">
                {lastResult.classification.shelfLife.disclaimer}
              </p>
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-[#D1D5DB] bg-[#FAFBF9] px-4 py-7 text-center">
              <p className="text-xs font-medium text-[#374151]">Belum ada frame yang dipindai</p>
              <p className="mt-1 text-[11px] text-[#6B7280]">
                Aktifkan kamera lalu tekan &ldquo;Ambil &amp; Pindai Frame&rdquo;, atau klik &ldquo;Uji Frame Sampel&rdquo; untuk melihat hasil ekstraksi YCbCr secara langsung.
              </p>
            </div>
          )}
        </div>

        {/* Save Snapshot / Open Detail Footer */}
        {lastResult && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E7EB] pt-3">
            {lastResult.savedId ? (
              <div className="flex w-full items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[#166534]">
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  <span>Tersimpan ke Riwayat SQLite</span>
                </span>
                {onOpenResult && (
                  <button
                    type="button"
                    onClick={() => onOpenResult(lastResult.savedId!)}
                    className="rounded-md border border-[#14532D] px-3 py-1.5 text-xs font-semibold text-[#14532D] transition-colors hover:bg-[#F0FDF4] whitespace-nowrap"
                  >
                    Buka Detail Hasil
                  </button>
                )}
              </div>
            ) : (
              <div className="flex w-full items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveLastFrame()}
                  disabled={isSaving}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-[#14532D] bg-white px-3 text-xs font-semibold text-[#14532D] transition-colors hover:bg-[#F0FDF4] disabled:opacity-50 whitespace-nowrap"
                >
                  {isSaving ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan Snapshot ke Riwayat'}</span>
                </button>
                <span className="font-mono-num text-[11px] text-[#6B7280]">
                  {new Date(lastResult.scannedAt).toLocaleTimeString('id-ID')}
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
