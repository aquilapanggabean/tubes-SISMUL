import type { ReactNode } from 'react';
import { AlertCircle, AlertTriangle, Info } from 'lucide-react';
import type { RipenessStatus } from '../types/api';
import { getRipenessStyle } from '../utils/formatters';

export function RipenessStatusTag({
  status,
  compact = false,
}: {
  status: RipenessStatus;
  compact?: boolean;
}) {
  const style = getRipenessStyle(status);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border font-semibold whitespace-nowrap shrink-0 ${
        compact ? 'px-2.5 py-0.5 text-xs' : 'px-3 py-1 text-xs'
      } ${style.bgClass} ${style.textClass} ${style.borderClass}`}
    >
      <span className={`h-2 w-2 rounded-full ${style.dotClass}`} aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}

export function getLaymanRipenessSummary(status: RipenessStatus): {
  headline: string;
  advice: string;
  colorTone: string;
} {
  switch (status) {
    case 'Matang':
      return {
        headline: 'Tomat Matang (Merah — Siap Konsumsi / Jual)',
        advice: 'Warna merah dominan. Cocok langsung dipasarkan atau dikonsumsi dalam 2–3 hari.',
        colorTone: 'border-[#FECACA] bg-[#FEF2F2] text-[#991B1B]',
      };
    case 'Mengkal':
      return {
        headline: 'Tomat Mengkal (Oranye — Setengah Matang)',
        advice: 'Masih proses pematangan. Cocok untuk pengiriman jarak menengah (tahan 5–7 hari).',
        colorTone: 'border-[#FDE68A] bg-[#FFFBEB] text-[#92400E]',
      };
    case 'Mentah':
      return {
        headline: 'Tomat Mentah (Hijau — Tahan Simpan Lama)',
        advice: 'Belum matang. Cocok untuk penyimpanan gudang atau pengiriman jauh (10–14 hari).',
        colorTone: 'border-[#BBF7D0] bg-[#F0FDF4] text-[#166534]',
      };
    default:
      return {
        headline: 'Area Tomat Belum Terbaca Jelas',
        advice: 'Pastikan tomat berada di dalam lingkaran pembatas dengan pencahayaan cukup.',
        colorTone: 'border-[#E5E7EB] bg-[#F9FAFB] text-[#374151]',
      };
  }
}

export function PrototypeNotice({
  title = 'Catatan Metodologi & Prototipe',
  children,
}: {
  title?: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-lg border border-[#E2E6DF] bg-[#F8F9F7] px-4 py-3 text-xs leading-relaxed text-[#374151]">
      <div className="flex items-start gap-2.5">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4B5563]" aria-hidden="true" />
        <div>
          <p className="font-semibold text-[#111827]">{title}</p>
          <div className="mt-0.5 text-[#4B5563]">{children}</div>
        </div>
      </div>
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-sm text-[#991B1B]"
    >
      <div className="flex items-center gap-2.5">
        <AlertCircle className="h-4 w-4 shrink-0 text-[#DC2626]" aria-hidden="true" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-md border border-[#FCA5A5] bg-white px-3 py-1.5 text-xs font-medium text-[#991B1B] transition-colors hover:bg-[#FEE2E2] whitespace-nowrap shrink-0"
        >
          Coba Lagi
        </button>
      )}
    </div>
  );
}

export function WarningBanner({ message }: { message: string }) {
  return (
    <div
      role="status"
      className="flex items-start gap-2.5 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 text-xs leading-relaxed text-[#92400E]"
    >
      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-[#D1D5DB] bg-[#FAFBF9] px-6 py-10 text-center">
      <p className="font-display text-sm font-semibold text-[#111827]">{title}</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-[#4B5563]">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function TableSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="divide-y divide-[#E5E7EB]" aria-busy="true" aria-label="Memuat data">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4 py-3">
          <div className="h-4 w-40 rounded bg-[#E5E7EB]" />
          <div className="h-4 w-24 rounded bg-[#ECEEEB]" />
          <div className="h-4 w-20 rounded bg-[#ECEEEB]" />
          <div className="h-4 w-16 rounded bg-[#E5E7EB]" />
        </div>
      ))}
    </div>
  );
}
