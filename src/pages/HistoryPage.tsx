import { useMemo, useState } from 'react';
import { Search, Trash2 } from 'lucide-react';
import {
  EmptyState,
  ErrorBanner,
  RipenessStatusTag,
  TableSkeleton,
} from '../components/UiStates';
import { deleteAnalysis } from '../services/apiClient';
import type { AnalysisSummaryItem, RipenessStatus } from '../types/api';
import {
  formatDateTime,
  formatMs,
  formatNumber,
  formatSourceTypeLabel,
} from '../utils/formatters';

interface HistoryPageProps {
  items: AnalysisSummaryItem[];
  loading: boolean;
  error: string | null;
  onRefresh: () => void;
  onOpenDetail: (id: string) => void;
  onGoAnalyze: () => void;
}

const STATUS_FILTERS: Array<{ value: 'all' | RipenessStatus; label: string }> = [
  { value: 'all', label: 'Semua' },
  { value: 'Matang', label: 'Matang' },
  { value: 'Mengkal', label: 'Mengkal' },
  { value: 'Mentah', label: 'Mentah' },
];

export function HistoryPage({
  items,
  loading,
  error,
  onRefresh,
  onOpenDetail,
  onGoAnalyze,
}: HistoryPageProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | RipenessStatus>('all');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.sourceFilename.toLowerCase().includes(q) ||
        item.id.toLowerCase().includes(q) ||
        item.status.toLowerCase().includes(q)
      );
    });
  }, [items, search, statusFilter]);

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setActionError(null);
    try {
      await deleteAnalysis(id);
      onRefresh();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Gagal menghapus rekaman.');
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="space-y-4">
      {/* Search & Filter Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#E2E6DF] bg-white p-4">
        <div className="relative w-full sm:w-72">
          <Search
            className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[#6B7280]"
            aria-hidden="true"
          />
          <label htmlFor="history-search" className="sr-only">
            Cari riwayat analisis
          </label>
          <input
            id="history-search"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama file, ID, atau status..."
            className="h-9 w-full rounded-lg border border-[#D1D5DB] bg-white pr-3 pl-9 text-xs text-[#111827] placeholder:text-[#9CA3AF] focus:border-[#14532D] focus:outline-none"
          />
        </div>

        <div className="flex flex-wrap items-center gap-1 rounded-lg bg-[#F1F3EF] p-1" role="tablist" aria-label="Filter status kematangan">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              role="tab"
              aria-selected={statusFilter === f.value}
              onClick={() => setStatusFilter(f.value)}
              className={`rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                statusFilter === f.value
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {(error || actionError) && (
        <ErrorBanner message={actionError || error || ''} onRetry={onRefresh} />
      )}

      {/* History Data Table */}
      <div className="rounded-xl border border-[#E2E6DF] bg-white p-4">
        {loading ? (
          <TableSkeleton rows={5} />
        ) : filtered.length === 0 ? (
          <EmptyState
            title={
              items.length === 0
                ? 'Belum ada riwayat analisis tersimpan'
                : 'Tidak ada hasil yang cocok dengan filter'
            }
            description={
              items.length === 0
                ? 'Semua citra, video, dan snapshot kamera yang disimpan akan muncul di arsip SQLite ini.'
                : 'Ubah kata kunci pencarian atau pilih filter status lain.'
            }
            action={
              items.length === 0 ? (
                <button
                  type="button"
                  onClick={onGoAnalyze}
                  className="rounded-lg bg-[#14532D] px-3.5 py-2 text-xs font-semibold text-white transition-colors hover:bg-[#166534]"
                >
                  Jalankan Analisis Pertama
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[#6B7280]">
                  <th className="py-2 pr-3 font-medium">Sampel &amp; Waktu</th>
                  <th className="py-2 px-3 font-medium">Tipe</th>
                  <th className="py-2 px-3 font-medium">Resolusi</th>
                  <th className="py-2 px-3 font-medium">Status</th>
                  <th className="py-2 px-3 text-right font-medium">Mean Cr / Cb</th>
                  <th className="py-2 px-3 text-right font-medium">Chroma MSE</th>
                  <th className="py-2 px-3 text-right font-medium">Latensi</th>
                  <th className="py-2 pl-3 text-right font-medium">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2EE]">
                {filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FAFBF9]">
                    <td className="py-2.5 pr-3">
                      <div className="flex items-center gap-3">
                        <img
                          src={item.thumbnailUrl}
                          alt={`Thumbnail ${item.sourceFilename}`}
                          className="h-10 w-10 shrink-0 rounded-md border border-[#E5E7EB] bg-[#F3F4F6] object-cover"
                          referrerPolicy="no-referrer"
                        />
                        <div className="min-w-0">
                          <p className="max-w-[200px] truncate font-medium text-[#111827]">
                            {item.sourceFilename}
                          </p>
                          <p className="text-[11px] text-[#6B7280]">
                            {formatDateTime(item.createdAt)} ·{' '}
                            <span className="font-mono-num">{item.id}</span>
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="py-2.5 px-3 text-[#374151]">
                      {formatSourceTypeLabel(item.sourceType)}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-[#374151]">
                      {item.resolutionLabel}
                    </td>
                    <td className="py-2.5 px-3">
                      <RipenessStatusTag status={item.status} compact />
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#111827]">
                      {formatNumber(item.meanCr, 1)} / {formatNumber(item.meanCb, 1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#374151]">
                      {formatNumber(item.totalChromaMse)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#374151]">
                      {formatMs(item.latencyTotalMs)}
                    </td>
                    <td className="py-2.5 pl-3 text-right">
                      <div className="inline-flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onOpenDetail(item.id)}
                          className="rounded border border-[#D1D5DB] bg-white px-2.5 py-1 text-xs font-medium text-[#14532D] hover:bg-[#F0FDF4]"
                        >
                          Detail
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDelete(item.id)}
                          disabled={deletingId === item.id}
                          aria-label={`Hapus ${item.sourceFilename}`}
                          className="inline-flex h-7 w-7 items-center justify-center rounded border border-[#E5E7EB] text-[#6B7280] hover:border-[#FCA5A5] hover:bg-[#FEF2F2] hover:text-[#B91C1C] disabled:opacity-40"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
