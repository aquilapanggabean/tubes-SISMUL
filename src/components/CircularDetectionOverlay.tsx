import { useEffect, useRef } from 'react';
import type { CircularDetection, CircularRoiConfig, RipenessStatus } from '../types/api';

const WARNA_STATUS: Record<
  RipenessStatus,
  { stroke: string; fill: string; badge: string; label: string }
> = {
  Matang: {
    stroke: '#EF4444',
    fill: 'rgba(239, 68, 68, 0.18)',
    badge: '#DC2626',
    label: 'Matang',
  },
  Mengkal: {
    stroke: '#F59E0B',
    fill: 'rgba(245, 158, 11, 0.18)',
    badge: '#D97706',
    label: 'Mengkal',
  },
  Mentah: {
    stroke: '#22C55E',
    fill: 'rgba(34, 197, 94, 0.18)',
    badge: '#16A34A',
    label: 'Mentah',
  },
  Unavailable: {
    stroke: '#9CA3AF',
    fill: 'rgba(156, 163, 175, 0.15)',
    badge: '#4B5563',
    label: 'N/A',
  },
};

interface Props {
  roi?: CircularRoiConfig;
  detections?: CircularDetection[];
  showRoiGuide?: boolean;
  showDetections?: boolean;
  imageWidth?: number;
  imageHeight?: number;
}

export function CircularDetectionOverlay({
  roi = { enabled: true, centerX: 0.5, centerY: 0.5, radiusRatio: 0.9 },
  detections = [],
  showRoiGuide = true,
  showDetections = true,
  imageWidth = 640,
  imageHeight = 426,
}: Props) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const w = Math.max(320, imageWidth || 640);
    const h = Math.max(240, imageHeight || 426);
    canvas.width = w;
    canvas.height = h;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, w, h);

    // Batas elips fokus background
    if (showRoiGuide && roi.enabled) {
      const ratio = Math.max(0.3, Math.min(0.98, roi.radiusRatio));
      const rx = (w / 2) * ratio;
      const ry = (h / 2) * ratio;

      ctx.save();
      ctx.beginPath();
      ctx.rect(0, 0, w, h);
      ctx.ellipse(roi.centerX * w, roi.centerY * h, rx, ry, 0, 0, Math.PI * 2, true);
      ctx.fillStyle = 'rgba(15, 22, 16, 0.45)';
      ctx.fill('evenodd');

      ctx.beginPath();
      ctx.ellipse(roi.centerX * w, roi.centerY * h, rx, ry, 0, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
      ctx.lineWidth = 2;
      ctx.setLineDash([8, 6]);
      ctx.stroke();
      ctx.restore();
    }

    if (!showDetections || detections.length === 0) return;

    const minDim = Math.min(w, h);
    const banyakTomat = detections.length > 5;

    // Gambar batas elips untuk tiap tomat + label warna status
    for (const det of detections) {
      const style = WARNA_STATUS[det.status] || WARNA_STATUS.Unavailable;
      const cx = det.cx * w;
      const cy = det.cy * h;
      const r = Math.max(minDim * 0.045, Math.min(minDim * 0.4, det.r * minDim));
      const rx = r * 1.12;
      const ry = r * 0.94;

      ctx.save();
      ctx.beginPath();
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = style.fill;
      ctx.fill();
      ctx.lineWidth = Math.max(2, minDim * 0.006);
      ctx.strokeStyle = style.stroke;
      ctx.stroke();
      ctx.restore();

      // Label teks di atas elips
      ctx.save();
      const fontSize = banyakTomat ? 11 : 13;
      ctx.font = `bold ${fontSize}px sans-serif`;
      const text = banyakTomat
        ? `#${det.id} ${style.label}`
        : `#${det.id} ${style.label} (Cr ${det.meanCr.toFixed(0)})`;

      const boxW = ctx.measureText(text).width + 12;
      const boxH = fontSize + 7;
      const rawX = cx - boxW / 2;
      const rawY = cy - ry - boxH - 3 >= 4 ? cy - ry - boxH - 3 : cy - boxH / 2;
      const boxX = Math.max(4, Math.min(w - boxW - 4, rawX));
      const boxY = Math.max(4, Math.min(h - boxH - 4, rawY));

      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, boxH / 2);
      ctx.fillStyle = style.badge;
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#fff';
      ctx.stroke();

      ctx.fillStyle = '#fff';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(text, boxX + boxW / 2, boxY + boxH / 2 + 0.5);
      ctx.restore();
    }
  }, [roi, detections, showRoiGuide, showDetections, imageWidth, imageHeight]);

  return (
    <canvas
      ref={canvasRef}
      data-testid="tomato-ellipse-canvas"
      className="pointer-events-none absolute inset-0 h-full w-full"
    />
  );
}
