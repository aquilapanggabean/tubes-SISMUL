import type { AnalysisSummaryItem, CameraStatus, InputSourceType, RipenessStatus } from '../types/api';

export interface DashboardKpis {
  totalAnalyses: number;
  analysesToday: number;
  avgLatencyMs: number | null;
  latestStatus: RipenessStatus | null;
  latestTimestamp: string | null;
  latestId: string | null;
}

export function computeDashboardKpis(
  items: AnalysisSummaryItem[],
  referenceDate: Date = new Date(),
): DashboardKpis {
  if (items.length === 0) {
    return {
      totalAnalyses: 0,
      analysesToday: 0,
      avgLatencyMs: null,
      latestStatus: null,
      latestTimestamp: null,
      latestId: null,
    };
  }

  const year = referenceDate.getFullYear();
  const month = referenceDate.getMonth();
  const day = referenceDate.getDate();

  let analysesToday = 0;
  let latencySum = 0;

  for (const item of items) {
    latencySum += item.latencyTotalMs;
    const d = new Date(item.createdAt);
    if (
      !Number.isNaN(d.getTime()) &&
      d.getFullYear() === year &&
      d.getMonth() === month &&
      d.getDate() === day
    ) {
      analysesToday++;
    }
  }

  const latest = items[0];
  return {
    totalAnalyses: items.length,
    analysesToday,
    avgLatencyMs: Number((latencySum / items.length).toFixed(1)),
    latestStatus: latest.status,
    latestTimestamp: latest.createdAt,
    latestId: latest.id,
  };
}

export function formatNumber(val: number | null | undefined, decimals = 2): string {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return 'Unavailable';
  }
  return val.toFixed(decimals);
}

export function formatMs(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) {
    return 'Unavailable';
  }
  return `${val.toFixed(1)} ms`;
}

export function formatPercent(ratio: number | null | undefined): string {
  if (ratio === null || ratio === undefined || Number.isNaN(ratio)) {
    return 'Unavailable';
  }
  return `${(ratio * 100).toFixed(1)}%`;
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatSourceTypeLabel(source: InputSourceType): string {
  switch (source) {
    case 'camera':
      return 'Kamera';
    case 'video':
      return 'Video';
    case 'sample':
      return 'Sampel';
    case 'image':
    default:
      return 'Citra';
  }
}

export function getRipenessStyle(status: RipenessStatus): {
  textClass: string;
  bgClass: string;
  borderClass: string;
  dotClass: string;
  description: string;
} {
  switch (status) {
    case 'Matang':
      return {
        textClass: 'text-[#B91C1C]',
        bgClass: 'bg-[#FEF2F2]',
        borderClass: 'border-[#FECACA]',
        dotClass: 'bg-[#DC2626]',
        description: 'mean_cr >= 150 (Aturan Prototipe)',
      };
    case 'Mengkal':
      return {
        textClass: 'text-[#B45309]',
        bgClass: 'bg-[#FFFBEB]',
        borderClass: 'border-[#FDE68A]',
        dotClass: 'bg-[#D97706]',
        description: '132 <= mean_cr < 150 (Aturan Prototipe)',
      };
    case 'Mentah':
      return {
        textClass: 'text-[#166534]',
        bgClass: 'bg-[#F0FDF4]',
        borderClass: 'border-[#BBF7D0]',
        dotClass: 'bg-[#16A34A]',
        description: 'mean_cr < 132 (Aturan Prototipe)',
      };
    case 'Unavailable':
    default:
      return {
        textClass: 'text-[#4B5563]',
        bgClass: 'bg-[#F3F4F6]',
        borderClass: 'border-[#D1D5DB]',
        dotClass: 'bg-[#6B7280]',
        description: 'Piksel valid tidak mencukupi',
      };
  }
}

export function getCameraStatusLabel(status: CameraStatus): {
  label: string;
  tone: 'neutral' | 'success' | 'warning' | 'error';
} {
  switch (status) {
    case 'ready':
      return { label: 'Kamera Aktif', tone: 'success' };
    case 'requesting':
      return { label: 'Meminta Izin', tone: 'warning' };
    case 'permission-denied':
      return { label: 'Izin Ditolak', tone: 'error' };
    case 'no-camera':
      return { label: 'Tidak Ada Kamera', tone: 'warning' };
    case 'error':
      return { label: 'Kamera Bermasalah', tone: 'error' };
    case 'idle':
    default:
      return { label: 'Kamera Nonaktif', tone: 'neutral' };
  }
}
