import { useState, type FormEvent } from 'react';
import { FlaskConical, Loader2, Play, Upload } from 'lucide-react';
import { DegradationChart } from '../components/DegradationChart';
import {
  EmptyState,
  ErrorBanner,
  PrototypeNotice,
  RipenessStatusTag,
} from '../components/UiStates';
import { ApiError, runExperiment } from '../services/apiClient';
import type { ExperimentSession, ResolutionPreset } from '../types/api';
import { formatDateTime, formatMs, formatNumber } from '../utils/formatters';

interface ExperimentsPageProps {
  sessions: ExperimentSession[];
  onExperimentCreated: (session: ExperimentSession) => void;
}

const ALL_PRESETS: ResolutionPreset[] = ['360p', '720p', '1080p', 'original'];
const ALL_QUALITIES = [10, 20, 40, 60, 85];

export function ExperimentsPage({
  sessions,
  onExperimentCreated,
}: ExperimentsPageProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [resolutions, setResolutions] = useState<ResolutionPreset[]>(['360p', '720p', 'original']);
  const [qualities, setQualities] = useState<number[]>([10, 20, 40, 60, 85]);
  const [lowThresh, setLowThresh] = useState<number>(35);
  const [highThresh, setHighThresh] = useState<number>(220);

  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [activeSessionId, setActiveSessionId] = useState<string | null>(
    sessions[0]?.id ?? null,
  );

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) ?? sessions[0] ?? null;

  const togglePreset = (preset: ResolutionPreset) => {
    setResolutions((prev) =>
      prev.includes(preset)
        ? prev.length > 1
          ? prev.filter((p) => p !== preset)
          : prev
        : [...prev, preset],
    );
  };

  const toggleQuality = (q: number) => {
    setQualities((prev) =>
      prev.includes(q)
        ? prev.length > 1
          ? prev.filter((v) => v !== q)
          : prev
        : [...prev, q].sort((a, b) => a - b),
    );
  };

  const handleRun = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setRunning(true);
    try {
      const session = await runExperiment({
        file: selectedFile ?? undefined,
        useSample: !selectedFile,
        resolutions,
        qualities,
        lowThresh,
        highThresh,
      });
      onExperimentCreated(session);
      setActiveSessionId(session.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menjalankan eksperimen.');
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Configuration Form */}
      <form
        onSubmit={handleRun}
        className="rounded-xl border border-[#E2E6DF] bg-white p-5 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E5E7EB] pb-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[#111827]">
              Matriks Eksperimen Degradasi Kompresi Lossy &amp; Resolusi
            </h2>
            <p className="mt-0.5 text-xs text-[#4B5563]">
              Bandingkan pengaruh kombinasi resolusi downscaling dan faktor kualitas JPEG terhadap MSE kromatisitas (Cb/Cr), pergeseran status prototipe, dan latensi.
            </p>
          </div>
          <span className="font-mono-num text-xs text-[#4B5563]">
            {resolutions.length * qualities.length} kombinasi uji
          </span>
        </div>

        {error && <ErrorBanner message={error} />}

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Input Image */}
          <div className="lg:col-span-4">
            <label className="block text-xs font-medium text-[#374151]">
              Sumber Citra Uji
            </label>
            <label
              htmlFor="exp-file-input"
              className="mt-1.5 flex h-[88px] cursor-pointer items-center gap-3 rounded-lg border border-dashed border-[#D1D5DB] bg-[#FAFBF9] px-3.5 hover:border-[#9CA3AF]"
            >
              <Upload className="h-4 w-4 shrink-0 text-[#14532D]" aria-hidden="true" />
              <div className="min-w-0">
                <p className="truncate text-xs font-medium text-[#111827]">
                  {selectedFile ? selectedFile.name : 'Default: sampel-tomat.jpg'}
                </p>
                <p className="text-[11px] text-[#6B7280]">
                  {selectedFile ? 'Klik untuk ganti file' : 'Klik untuk unggah citra kustom'}
                </p>
              </div>
              <input
                id="exp-file-input"
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => setSelectedFile(e.target.files?.[0] ?? null)}
              />
            </label>
          </div>

          {/* Resolutions */}
          <div className="lg:col-span-4">
            <p className="text-xs font-medium text-[#374151]">Variasi Resolusi Stage 1</p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {ALL_PRESETS.map((p) => {
                const active = resolutions.includes(p);
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => togglePreset(p)}
                    aria-pressed={active}
                    className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'border-[#14532D] bg-[#14532D] text-white'
                        : 'border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F3F4F6]'
                    }`}
                  >
                    {p}
                  </button>
                );
              })}
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div>
                <label htmlFor="exp-low" className="block text-[11px] text-[#6B7280]">
                  Shadow Y &lt;
                </label>
                <input
                  id="exp-low"
                  type="number"
                  min={0}
                  max={200}
                  value={lowThresh}
                  onChange={(e) => setLowThresh(Math.max(0, Math.min(200, Number(e.target.value))))}
                  className="mt-0.5 h-8 w-full rounded-md border border-[#D1D5DB] bg-white px-2 font-mono-num text-xs"
                />
              </div>
              <div>
                <label htmlFor="exp-high" className="block text-[11px] text-[#6B7280]">
                  Glare Y &gt;
                </label>
                <input
                  id="exp-high"
                  type="number"
                  min={lowThresh + 1}
                  max={255}
                  value={highThresh}
                  onChange={(e) =>
                    setHighThresh(Math.max(lowThresh + 1, Math.min(255, Number(e.target.value))))
                  }
                  className="mt-0.5 h-8 w-full rounded-md border border-[#D1D5DB] bg-white px-2 font-mono-num text-xs"
                />
              </div>
            </div>
          </div>

          {/* Lossy Qualities */}
          <div className="flex flex-col justify-between lg:col-span-4">
            <div>
              <p className="text-xs font-medium text-[#374151]">Variasi Kualitas JPEG Lossy</p>
              <div className="mt-1.5 flex flex-wrap gap-2">
                {ALL_QUALITIES.map((q) => {
                  const active = qualities.includes(q);
                  return (
                    <button
                      key={q}
                      type="button"
                      onClick={() => toggleQuality(q)}
                      aria-pressed={active}
                      className={`rounded-md border px-2.5 py-1.5 font-mono-num text-xs font-medium transition-colors ${
                        active
                          ? 'border-[#14532D] bg-[#14532D] text-white'
                          : 'border-[#D1D5DB] bg-white text-[#374151] hover:bg-[#F3F4F6]'
                      }`}
                    >
                      Q{q}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="mt-4 flex justify-end">
              <button
                type="submit"
                disabled={running}
                className="inline-flex h-9 items-center gap-2 rounded-lg bg-[#14532D] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#166534] disabled:opacity-50 whitespace-nowrap"
              >
                {running ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Play className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>{running ? 'Menjalankan Matriks...' : 'Jalankan Eksperimen'}</span>
              </button>
            </div>
          </div>
        </div>
      </form>

      {/* Active Experiment Results */}
      {activeSession ? (
        <div className="space-y-4 rounded-xl border border-[#E2E6DF] bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E7EB] pb-3">
            <div>
              <div className="flex items-center gap-2">
                <FlaskConical className="h-4 w-4 text-[#14532D]" aria-hidden="true" />
                <h3 className="font-display text-sm font-semibold text-[#111827]">
                  Hasil Sesi: {activeSession.sourceFilename}
                </h3>
              </div>
              <p className="mt-0.5 text-xs text-[#6B7280]">
                {formatDateTime(activeSession.createdAt)} · Ambang Y {activeSession.lowThresh}–
                {activeSession.highThresh} · {activeSession.rows.length} baris hasil
              </p>
            </div>

            {sessions.length > 1 && (
              <div className="flex items-center gap-2">
                <label htmlFor="exp-session-select" className="text-xs text-[#4B5563]">
                  Sesi tersimpan:
                </label>
                <select
                  id="exp-session-select"
                  value={activeSession.id}
                  onChange={(e) => setActiveSessionId(e.target.value)}
                  className="h-8 rounded-md border border-[#D1D5DB] bg-white px-2.5 text-xs text-[#111827]"
                >
                  {sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.sourceFilename} ({formatDateTime(s.createdAt)})
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <DegradationChart rows={activeSession.rows} />

          <div className="overflow-x-auto">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[#6B7280]">
                  <th className="py-2 pr-3 font-medium">Resolusi</th>
                  <th className="py-2 px-3 font-medium">Dimensi</th>
                  <th className="py-2 px-3 font-medium">Kualitas</th>
                  <th className="py-2 px-3 text-right font-medium">Mean Cr (Asli → Lossy)</th>
                  <th className="py-2 px-3 text-right font-medium">MSE Cb</th>
                  <th className="py-2 px-3 text-right font-medium">MSE Cr</th>
                  <th className="py-2 px-3 text-right font-medium">Total MSE</th>
                  <th className="py-2 px-3 font-medium">Status Pasca-Lossy</th>
                  <th className="py-2 pl-3 text-right font-medium">Latensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F0F2EE]">
                {activeSession.rows.map((row, idx) => (
                  <tr key={`${row.preset}-${row.lossyQuality}-${idx}`} className="hover:bg-[#FAFBF9]">
                    <td className="py-2.5 pr-3 font-medium text-[#111827]">{row.preset}</td>
                    <td className="py-2.5 px-3 font-mono-num text-[#374151]">
                      {row.outputWidth}×{row.outputHeight}
                    </td>
                    <td className="py-2.5 px-3 font-mono-num text-[#111827]">
                      Q{row.lossyQuality}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#374151]">
                      {formatNumber(row.meanCr, 1)} → {formatNumber(row.meanCrLossy, 1)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#374151]">
                      {formatNumber(row.mseCb)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num text-[#374151]">
                      {formatNumber(row.mseCr)}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono-num font-semibold text-[#111827]">
                      {formatNumber(row.totalChromaMse)}
                    </td>
                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <RipenessStatusTag status={row.status} compact />
                        {row.statusChanged && (
                          <span className="text-[11px] font-medium text-[#B45309]">
                            (Pergeseran dari {row.baselineStatus})
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-2.5 pl-3 text-right font-mono-num text-[#374151]">
                      {formatMs(row.latencyTotalMs)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <EmptyState
          title="Belum ada sesi eksperimen"
          description="Pilih kombinasi resolusi dan kualitas JPEG di atas lalu klik Jalankan Eksperimen untuk menghasilkan tabel perbandingan MSE dan latensi."
        />
      )}

      <PrototypeNotice title="Metodologi Pengukuran MSE">
        MSE dihitung khusus pada piksel valid di dalam rentang luminansi Stage 2 dengan membandingkan kanal Cb/Cr pra-kompresi dan pasca-kompresi JPEG pada resolusi yang sama.
      </PrototypeNotice>
    </div>
  );
}
