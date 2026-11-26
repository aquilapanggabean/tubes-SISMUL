import { CameraScanner } from '../components/CameraScanner';
import { PrototypeNotice } from '../components/UiStates';
import type { CameraStatus } from '../types/api';

interface LiveScanPageProps {
  cameraStatus: CameraStatus;
  onCameraStatusChange: (status: CameraStatus) => void;
  onSavedToHistory: (savedId: string) => void;
  onNavigate: (path: string) => void;
}

export function LiveScanPage({
  cameraStatus,
  onCameraStatusChange,
  onSavedToHistory,
  onNavigate,
}: LiveScanPageProps) {
  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-[#E2E6DF] bg-white px-4 py-3">
        <h2 className="font-display text-sm font-semibold text-[#111827]">
          Pemindaian Kamera &amp; Pengaturan Parameter Two-Stage Pipeline
        </h2>
        <p className="mt-0.5 text-xs text-[#4B5563]">
          Atur preset Stage 1 Spatial Downscaling, ambang Stage 2 Luminance Masking, dan simulasi kompresi JPEG lossy sebelum mengambil frame kamera atau menguji sampel bawaan.
        </p>
      </div>

      <CameraScanner
        showPipelineControls
        cameraStatus={cameraStatus}
        onCameraStatusChange={onCameraStatusChange}
        onSavedToHistory={onSavedToHistory}
        onOpenResult={(id) => onNavigate(`/results/${id}`)}
      />

      <PrototypeNotice title="Transparansi Pemindaian Kamera">
        Pemindaian mengirim frame JPEG tunggal secara eksplisit ke <code className="font-mono">POST /api/scan-frame</code> (atau tiap 2,5 detik jika mode sampling berkala diaktifkan, dengan kunci antrean tunggal). Sistem tidak mengklaim segmentasi objek tomat otomatis maupun pelacakan video kontinu.
      </PrototypeNotice>
    </div>
  );
}
