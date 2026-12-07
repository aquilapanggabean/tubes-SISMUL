import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CheckCircle2,
  CircleDot,
  Eye,
  Loader2,
  RefreshCw,
  Save,
  ScanLine,
  SlidersHorizontal,
  Video,
} from 'lucide-react';
import { ApiError, scanFrame } from '../services/apiClient';
import type {
  CameraStatus,
  ResolutionPreset,
  ScanFrameResponse,
} from '../types/api';
import { formatMs, formatNumber, formatPercent } from '../utils/formatters';
import { CircularDetectionOverlay } from './CircularDetectionOverlay';
import { ErrorBanner, getLaymanRipenessSummary, RipenessStatusTag } from './UiStates';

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
  const [showCircleOverlay, setShowCircleOverlay] = useState(true);
  const [showTechnicalDetails, setShowTechnicalDetails] = useState(false);
  const [lastResult, setLastResult] = useState<ScanFrameResponse | null>(null);

  // Circular Background Boundary (Batasan Lingkaran Background)
  const [roiEnabled, setRoiEnabled] = useState<boolean>(true);
  const [roiRadiusPct, setRoiRadiusPct] = useState<number>(82);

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
          'Browser atau perangkat saat ini tidak mendukung akses kamera langsung.',
        );
        return;
      }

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
            'Izin kamera ditolak oleh browser. Izinkan akses kamera di pengaturan situs atau klik "Coba Contoh Foto Tomat".',
          );
        } else if (name === 'NotFoundError' || name === 'DevicesNotFoundError') {
          onCameraStatusChange('no-camera');
          setCameraError(
            'Tidak ada kamera terhubung. Klik tombol "Coba Contoh Foto Tomat" di bawah untuk langsung melihat simulasi deteksi bulat.',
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
      throw new Error('Frame kamera belum siap. Tunggu sesaat setelah kamera menyala.');
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Gagal membuat kanvas penangkap gambar.');
    }
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.92),
    );
    if (!blob) {
      throw new Error('Gagal mengubah tangkapan kamera ke format JPEG.');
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
            roiEnabled,
            roiRadiusRatio: roiRadiusPct / 100,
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
            roiEnabled,
            roiRadiusRatio: roiRadiusPct / 100,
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
      roiEnabled,
      roiRadiusPct,
    ],
  );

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
          roiEnabled,
          roiRadiusRatio: roiRadiusPct / 100,
        });
        setLastResult(res);
        if (res.savedId && onSavedToHistory) {
          onSavedToHistory(res.savedId);
        }
      } catch (err) {
        setScanError(err instanceof Error ? err.message : 'Gagal menyimpan hasil.');
      } finally {
        setIsSaving(false);
      }
    }
  };

  const activeRoi = {
    enabled: roiEnabled,
    centerX: 0.5,
    centerY: 0.5,
    radiusRatio: roiRadiusPct / 100,
  };

  const laymanSummary = lastResult
    ? getLaymanRipenessSummary(lastResult.classification.status)
    : null;

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-stretch">
      {/* Main Camera & Photo Preview Surface with Circular Boundary & Circular Detections */}
      <div className="flex flex-col overflow-hidden rounded-xl border border-[#E2E6DF] bg-white lg:col-span-7">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E7EB] px-4 py-3">
          <div className="flex items-center gap-2">
            <Video className="h-4 w-4 text-[#14532D]" aria-hidden="true" />
            <h2 className="font-display text-sm font-semibold text-[#111827]">
              Layar Kamera &amp; Identifikasi Bulat Kematangan
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2 text-xs text-[#4B5563]">
            <button
              type="button"
              onClick={() => setShowCircleOverlay((v) => !v)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                showCircleOverlay
                  ? 'border-[#14532D] bg-[#F0FDF4] text-[#14532D]'
                  : 'border-[#D1D5DB] bg-white text-[#374151]'
              }`}
            >
              <CircleDot className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{showCircleOverlay ? 'Lingkaran Deteksi: Aktif' : 'Lingkaran Deteksi: Nonaktif'}</span>
            </button>

            {lastResult && cameraStatus === 'ready' && (
              <button
                type="button"
                onClick={() => setShowMaskedOverlay((v) => !v)}
                className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  showMaskedOverlay
                    ? 'border-[#14532D] bg-[#14532D] text-white'
                    : 'border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F9FAFB]'
                }`}
              >
                <Eye className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{showMaskedOverlay ? 'Lihat Kamera' : 'Lihat Hasil Mask'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Viewfinder Box */}
        <div
          className={`relative flex flex-1 items-center justify-center bg-[#121614] ${
            compact ? 'min-h-[300px] sm:min-h-[350px]' : 'min-h-[350px] sm:min-h-[410px]'
          }`}
          data-testid="camera-viewfinder"
        >
          {/* Live Video + Circular Boundary Overlay */}
          <div
            className={`relative flex h-full w-full items-center justify-center ${
              cameraStatus === 'ready' && !showMaskedOverlay ? 'flex' : 'hidden'
            }`}
          >
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full max-h-[400px] w-full object-contain"
            />
            {showCircleOverlay && (
              <CircularDetectionOverlay
                roi={activeRoi}
                detections={lastResult?.detections ?? []}
                showRoiGuide={roiEnabled}
                showDetections={Boolean(lastResult)}
              />
            )}
          </div>

          {/* Captured / Sample Result Preview with Circular Markers */}
          {lastResult && (showMaskedOverlay || cameraStatus !== 'ready') && (
            <div className="relative flex h-full w-full flex-col items-center justify-center p-3">
              <div className="relative inline-block overflow-hidden rounded-lg">
                <img
                  src={lastResult.maskedPreviewDataUrl}
                  alt="Hasil identifikasi bulat kematangan tomat"
                  className="block max-h-[340px] w-auto object-contain"
                />
                {showCircleOverlay && (
                  <CircularDetectionOverlay
                    roi={lastResult.roi ?? activeRoi}
                    detections={lastResult.detections ?? []}
                    showRoiGuide={Boolean((lastResult.roi ?? activeRoi).enabled)}
                    showDetections={true}
                  />
                )}
              </div>
              <div className="mt-2 rounded-full bg-black/80 px-3.5 py-1 text-[11px] text-[#E5E7EB]">
                {lastWasSampleRef.current
                  ? 'Contoh Foto Tomat dengan Batasan Lingkaran & Identifikasi Bulat'
                  : `Hasil Tangkapan Kamera (${lastResult.stage1.outputWidth}×${lastResult.stage1.outputHeight})`}
              </div>
            </div>
          )}

          {/* Friendly Inactive / Empty State with Circular Guide Preview */}
          {cameraStatus !== 'ready' && !lastResult && (
            <div className="flex max-w-md flex-col items-center px-6 py-8 text-center">
              <div className="mb-3 flex h-16 w-16 items-center justify-center rounded-full border-2 border-dashed border-[#4B5563] bg-[#1A211D] text-[#D1D5DB]">
                {cameraStatus === 'requesting' ? (
                  <Loader2 className="h-6 w-6 animate-spin text-[#D1D5DB]" />
                ) : (
                  <CameraOff className="h-6 w-6" />
                )}
              </div>
              <p className="font-display text-sm font-semibold text-white">
                {cameraStatus === 'requesting'
                  ? 'Meminta izin akses kamera...'
                  : cameraStatus === 'permission-denied'
                    ? 'Izin Kamera Ditolak'
                    : cameraStatus === 'no-camera'
                      ? 'Kamera Tidak Terdeteksi'
                      : cameraStatus === 'error'
                        ? 'Koneksi Kamera Terputus'
                        : 'Langkah 1: Nyalakan Kamera atau Coba Contoh Foto'}
              </p>
              <p className="mt-1.5 text-xs leading-relaxed text-[#9CA3AF]">
                {cameraError ||
                  'Tempatkan buah tomat di dalam lingkaran pembatas agar latar belakang meja/keranjang tidak ikut terhitung, lalu sistem akan menandai tomat yang matang atau mentah dengan lingkaran bulat.'}
              </p>
            </div>
          )}
        </div>

        {/* Circular Background Boundary Slider Bar (Batasan Lingkaran Background) */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E7EB] bg-[#F8F9F7] px-4 py-2.5 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#111827]">
            <input
              type="checkbox"
              checked={roiEnabled}
              onChange={(e) => setRoiEnabled(e.target.checked)}
              className="h-3.5 w-3.5 rounded-full border-[#D1D5DB] text-[#14532D]"
            />
            <span>Batasi Latar Belakang dengan Lingkaran Fokus</span>
          </label>

          {roiEnabled && (
            <div className="flex items-center gap-2">
              <label htmlFor="roi-radius-slider" className="text-[#4B5563]">
                Ukuran Lingkaran:
              </label>
              <input
                id="roi-radius-slider"
                type="range"
                min={50}
                max={96}
                step={2}
                value={roiRadiusPct}
                onChange={(e) => setRoiRadiusPct(Number(e.target.value))}
                className="w-24 accent-[#14532D]"
              />
              <span className="w-9 font-mono-num font-semibold text-[#111827]">
                {roiRadiusPct}%
              </span>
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
                className="inline-flex h-9 items-center gap-2 rounded-full bg-[#14532D] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
              >
                <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {cameraStatus === 'requesting' ? 'Menghubungkan...' : '1. Aktifkan Kamera'}
                </span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => void runScan('camera', false)}
                  disabled={isScanning}
                  className="inline-flex h-9 items-center gap-2 rounded-full bg-[#14532D] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
                >
                  {isScanning ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isScanning ? 'Memproses...' : '2. Ambil & Cek Kematangan'}</span>
                </button>

                <button
                  type="button"
                  onClick={stopCamera}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-3.5 text-xs font-medium text-[#374151] transition-colors hover:bg-[#F3F4F6] whitespace-nowrap"
                >
                  <CameraOff className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Matikan Kamera</span>
                </button>
              </>
            )}

            <button
              type="button"
              onClick={() => void runScan('sample', false)}
              disabled={isScanning}
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#D1D5DB] bg-white px-3.5 text-xs font-semibold text-[#111827] transition-colors hover:bg-[#F3F4F6] disabled:opacity-50 whitespace-nowrap"
            >
              <ScanLine className="h-3.5 w-3.5 text-[#C83226]" aria-hidden="true" />
              <span>Coba Contoh Foto Tomat</span>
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
                className="h-9 max-w-[200px] rounded-full border border-[#D1D5DB] bg-white px-3 text-xs text-[#111827] focus:border-[#14532D] focus:outline-none"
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

      {/* Adjacent Control & Layman-Friendly Result Panel */}
      <div className="flex flex-col justify-between rounded-xl border border-[#E2E6DF] bg-white p-4 lg:col-span-5">
        <div className="space-y-4">
          <div className="flex items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
            <div>
              <h2 className="font-display text-sm font-semibold text-[#111827]">
                Hasil Identifikasi Kematangan Tomat
              </h2>
              <p className="mt-0.5 text-xs text-[#4B5563]">
                Ringkasan mudah untuk pengguna &amp; rincian teknis YCbCr.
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
                  Pindai Otomatis Tiap 2,5 Detik
                </p>
                <p className="text-[11px] text-[#6B7280]">
                  Mengambil 1 foto otomatis setiap 2,5 detik saat kamera aktif.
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
                <span className="sr-only">Aktifkan pemindaian berkala</span>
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
                  Ukuran Gambar (Stage 1)
                </label>
                <select
                  id="scan-preset"
                  value={preset}
                  onChange={(e) => setPreset(e.target.value as ResolutionPreset)}
                  className="mt-1 h-8 w-full rounded-md border border-[#D1D5DB] bg-white px-2 text-xs text-[#111827]"
                >
                  <option value="360p">360p (Cepat &amp; Ringan)</option>
                  <option value="720p">720p (Menengah)</option>
                  <option value="1080p">1080p (Tinggi)</option>
                  <option value="original">Resolusi Asli</option>
                </select>
              </div>

              <div>
                <label
                  htmlFor="scan-quality"
                  className="block text-[11px] font-medium text-[#374151]"
                >
                  Uji Kompresi JPEG ({lossyQuality}%)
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
                  Filter Bayangan Gelap (Y &lt; {lowThresh})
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
                  Filter Pantulan Silau (Y &gt; {highThresh})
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

          {/* Layman-Friendly Result & Circular Detection List */}
          {lastResult && laymanSummary ? (
            <div className="space-y-3">
              {/* Plain Indonesian Conclusion Banner */}
              <div className={`rounded-xl border p-3.5 ${laymanSummary.colorTone}`}>
                <p className="font-display text-sm font-bold">{laymanSummary.headline}</p>
                <p className="mt-1 text-xs leading-relaxed opacity-90">{laymanSummary.advice}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs font-medium">
                  <span>
                    Perkiraan Tahan Simpan:{' '}
                    <strong>{lastResult.classification.shelfLife.rangeLabel}</strong>
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    Waktu Proses:{' '}
                    <strong className="font-mono-num">
                      {formatMs(lastResult.metrics.latencyMs.totalMs)}
                    </strong>
                  </span>
                </div>
              </div>

              {/* Circular Detections List ("Mana yang Matang, Mana yang Mentah") */}
              {lastResult.detections && lastResult.detections.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-xs font-semibold text-[#111827]">
                    Lingkaran Tomat yang Terdeteksi di Foto ({lastResult.detections.length}):
                  </p>
                  <div className="space-y-1.5">
                    {lastResult.detections.map((det) => (
                      <div
                        key={det.id}
                        className="flex items-center justify-between gap-2 rounded-full border border-[#E2E6DF] bg-[#FAFBF9] px-3 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#14532D] font-mono-num text-[11px] font-bold text-white">
                            {det.id}
                          </span>
                          <span className="truncate font-medium text-[#111827]">
                            {det.summaryLabel}
                          </span>
                        </div>
                        <span className="font-mono-num text-[11px] text-[#4B5563] shrink-0">
                          Skor Merah Cr: {det.meanCr.toFixed(1)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Key Numbers with Friendly Labels */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-2.5">
                  <p className="text-[11px] text-[#6B7280]">Skor Kemerahan (Mean Cr)</p>
                  <p className="mt-0.5 font-mono-num text-base font-semibold text-[#111827]">
                    {formatNumber(lastResult.metrics.meanCr)}
                  </p>
                  <p className="text-[10px] text-[#6B7280]">&ge;150 Matang · &lt;132 Mentah</p>
                </div>
                <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-2.5">
                  <p className="text-[11px] text-[#6B7280]">Area Bersih Dalam Lingkaran</p>
                  <p className="mt-0.5 font-mono-num text-base font-semibold text-[#111827]">
                    {formatPercent(lastResult.stage2.validRatio)}
                  </p>
                  <p className="text-[10px] text-[#6B7280]">Bebas bayangan &amp; silau</p>
                </div>
              </div>

              {/* Collapsible Technical Details for Sismul Academic Review */}
              <div className="rounded-lg border border-[#E5E7EB] bg-white">
                <button
                  type="button"
                  onClick={() => setShowTechnicalDetails((v) => !v)}
                  className="flex w-full items-center justify-between px-3 py-2 text-left text-xs font-medium text-[#374151] hover:bg-[#FAFBF9]"
                >
                  <span className="inline-flex items-center gap-1.5">
                    <SlidersHorizontal className="h-3.5 w-3.5 text-[#14532D]" />
                    <span>Rincian Teknis Sistem Multimedia (YCbCr &amp; MSE)</span>
                  </span>
                  <span className="text-[11px] text-[#14532D]">
                    {showTechnicalDetails ? 'Sembunyikan' : 'Tampilkan'}
                  </span>
                </button>
                {showTechnicalDetails && (
                  <div className="space-y-1 border-t border-[#E5E7EB] px-3 py-2.5 text-xs text-[#374151]">
                    <div className="flex items-center justify-between">
                      <span className="text-[#6B7280]">Mean Cb (Biru-Kuning)</span>
                      <span className="font-mono-num">{formatNumber(lastResult.metrics.meanCb)}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#6B7280]">
                        Galat Kompresi Lossy (MSE Q{lastResult.metrics.lossyQuality ?? '—'})
                      </span>
                      <span className="font-mono-num">
                        {formatNumber(lastResult.metrics.totalChromaMse)}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[#6B7280]">Resolusi Stage 1</span>
                      <span className="font-mono-num">
                        {lastResult.stage1.outputWidth}×{lastResult.stage1.outputHeight} (
                        {lastResult.stage1.preset})
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3 rounded-xl border border-dashed border-[#D1D5DB] bg-[#FAFBF9] p-4">
              <p className="text-xs font-semibold text-[#111827]">
                Cara Membaca Hasil Identifikasi Bulat:
              </p>
              <div className="space-y-2 text-xs text-[#374151]">
                <div className="flex items-center gap-2.5">
                  <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-[#DC2626]" />
                  <span>
                    <strong>Lingkaran Merah (Matang):</strong> Tomat merah &amp; siap konsumsi (Cr &ge; 150).
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-[#D97706]" />
                  <span>
                    <strong>Lingkaran Oranye (Mengkal):</strong> Setengah matang, tahan 5–7 hari (Cr 132–149).
                  </span>
                </div>
                <div className="flex items-center gap-2.5">
                  <span className="h-3.5 w-3.5 shrink-0 rounded-full bg-[#16A34A]" />
                  <span>
                    <strong>Lingkaran Hijau (Mentah):</strong> Masih hijau, tahan simpan 10–14 hari (Cr &lt; 132).
                  </span>
                </div>
              </div>
              <p className="pt-1 text-[11px] text-[#6B7280]">
                Klik tombol <strong>&ldquo;Coba Contoh Foto Tomat&rdquo;</strong> di sebelah kiri untuk langsung melihat contoh identifikasi bulat.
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
                  <span>Tersimpan ke Riwayat</span>
                </span>
                {onOpenResult && (
                  <button
                    type="button"
                    onClick={() => onOpenResult(lastResult.savedId!)}
                    className="rounded-full border border-[#14532D] px-3.5 py-1.5 text-xs font-semibold text-[#14532D] transition-colors hover:bg-[#F0FDF4] whitespace-nowrap"
                  >
                    3. Lihat Detail &amp; Grafik Lengkap
                  </button>
                )}
              </div>
            ) : (
              <div className="flex w-full items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveLastFrame()}
                  disabled={isSaving}
                  className="inline-flex h-9 items-center gap-1.5 rounded-full border border-[#14532D] bg-white px-3.5 text-xs font-semibold text-[#14532D] transition-colors hover:bg-[#F0FDF4] disabled:opacity-50 whitespace-nowrap"
                >
                  {isSaving ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Save className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>{isSaving ? 'Menyimpan...' : 'Simpan Hasil ke Riwayat'}</span>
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
