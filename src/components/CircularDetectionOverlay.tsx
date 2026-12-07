import type { CircularDetection, CircularRoiConfig, RipenessStatus } from '../types/api';

function getCirclePalette(status: RipenessStatus): {
  stroke: string;
  fill: string;
  badgeBg: string;
  label: string;
} {
  switch (status) {
    case 'Matang':
      return {
        stroke: '#EF4444',
        fill: 'rgba(239, 68, 68, 0.16)',
        badgeBg: '#B91C1C',
        label: 'Matang (Siap Konsumsi)',
      };
    case 'Mengkal':
      return {
        stroke: '#F59E0B',
        fill: 'rgba(245, 158, 11, 0.16)',
        badgeBg: '#B45309',
        label: 'Mengkal (Setengah Matang)',
      };
    case 'Mentah':
      return {
        stroke: '#22C55E',
        fill: 'rgba(34, 197, 94, 0.16)',
        badgeBg: '#15803D',
        label: 'Mentah (Tahan Simpan)',
      };
    default:
      return {
        stroke: '#9CA3AF',
        fill: 'rgba(156, 163, 175, 0.14)',
        badgeBg: '#4B5563',
        label: 'Belum Terdeteksi',
      };
  }
}

interface CircularDetectionOverlayProps {
  roi?: CircularRoiConfig;
  detections?: CircularDetection[];
  showRoiGuide?: boolean;
  showDetections?: boolean;
}

/**
 * Renders:
 * 1) Circular Background Boundary (Batasan Lingkaran Background) that dims background outside the circle.
 * 2) Circular Tomato Identification markers ("identifikasi bulat-bulat") indicating Matang, Mengkal, or Mentah.
 */
export function CircularDetectionOverlay({
  roi = { enabled: true, centerX: 0.5, centerY: 0.5, radiusRatio: 0.82 },
  detections = [],
  showRoiGuide = true,
  showDetections = true,
}: CircularDetectionOverlayProps) {
  const roiR = Math.max(15, Math.min(49, (roi.radiusRatio * 100) / 2));
  const roiCx = roi.centerX * 100;
  const roiCy = roi.centerY * 100;

  return (
    <svg
      viewBox="0 0 100 100"
      preserveAspectRatio="xMidYMid slice"
      className="pointer-events-none absolute inset-0 h-full w-full"
      aria-label="Overlay batasan lingkaran background dan identifikasi bulat kematangan tomat"
    >
      <defs>
        <mask id="ripen-circular-roi-mask">
          <rect x="0" y="0" width="100" height="100" fill="white" />
          <circle cx={roiCx} cy={roiCy} r={roiR} fill="black" />
        </mask>
      </defs>

      {/* Circular Background Boundary (Batasan Area Foto) */}
      {showRoiGuide && roi.enabled && (
        <g>
          <rect
            x="0"
            y="0"
            width="100"
            height="100"
            fill="rgba(10, 14, 12, 0.52)"
            mask="url(#ripen-circular-roi-mask)"
          />
          <circle
            cx={roiCx}
            cy={roiCy}
            r={roiR}
            fill="none"
            stroke="#E5E7EB"
            strokeWidth="0.6"
            strokeDasharray="2.2 1.6"
          />
          <text
            x={roiCx}
            y={Math.max(5, roiCy - roiR - 1.8)}
            textAnchor="middle"
            className="fill-white text-[3.1px] font-medium"
          >
            Batasan Lingkaran Fokus (Latar Luar Diabaikan)
          </text>
        </g>
      )}

      {/* Circular Tomato Identifications ("Identifikasi Bulat-Bulat") */}
      {showDetections &&
        detections.map((det) => {
          const palette = getCirclePalette(det.status);
          const cx = det.cx * 100;
          const cy = det.cy * 100;
          const r = Math.max(8, Math.min(42, det.r * 100));
          const preferredY = cy - r >= 12 ? cy - r - 3.2 : cy + r <= 88 ? cy + r + 4.2 : cy - r + 5.5;
          const labelY = Math.max(6.5, Math.min(93.5, preferredY));
          const labelX = Math.max(22, Math.min(78, cx));

          return (
            <g key={det.id}>
              {/* Outer circular marker */}
              <circle
                cx={cx}
                cy={cy}
                r={r}
                fill={palette.fill}
                stroke={palette.stroke}
                strokeWidth="1.2"
              />
              {/* Inner dashed circular ring */}
              <circle
                cx={cx}
                cy={cy}
                r={Math.max(3, r - 2.2)}
                fill="none"
                stroke="#FFFFFF"
                strokeOpacity="0.85"
                strokeWidth="0.45"
                strokeDasharray="1.8 1.4"
              />
              {/* Center target point */}
              <circle cx={cx} cy={cy} r="1.3" fill={palette.stroke} stroke="#FFFFFF" strokeWidth="0.45" />

              {/* Circular pill badge */}
              <g transform={`translate(${labelX}, ${labelY})`}>
                <rect
                  x="-21"
                  y="-3.4"
                  width="42"
                  height="6.4"
                  rx="3.2"
                  fill={palette.badgeBg}
                  stroke="#FFFFFF"
                  strokeWidth="0.4"
                />
                <text
                  x="0"
                  y="0.9"
                  textAnchor="middle"
                  className="fill-white text-[3.1px] font-semibold"
                >
                  #{det.id} {det.status} (Cr {det.meanCr.toFixed(0)})
                </text>
              </g>
            </g>
          );
        })}
    </svg>
  );
}
