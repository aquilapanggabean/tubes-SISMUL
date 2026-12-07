import { useState } from 'react';
import { Upload } from 'lucide-react';
import { CameraScanner } from './components/CameraScanner';
import type { CameraStatus, ScanFrameResponse } from './types/api';
import { formatMs, formatNumber, formatPercent } from './utils/formatters';

const LANGKAH_PIPELINE = [
  {
    no: '01',
    judul: 'Stage 1: Spatial Downscaling',
    isi: 'Ukuran frame video atau foto diperkecil (misal 360p) dan diuji terhadap kompresi lossy JPEG agar proses tetap ringan.',
  },
  {
    no: '02',
    judul: 'Stage 2: Konversi YCbCr & Masking',
    isi: 'Citra RGB diubah ke ruang warna YCbCr (ITU-R BT.601). Bayangan gelap, silau cahaya, dan area di luar elips background disaring.',
  },
  {
    no: '03',
    judul: 'Overlay Canvas Elips Kematangan',
    isi: 'Canvas di atas video feed menggambar batas elips pada tiap tomat lengkap dengan label warna: hijau (mentah), oranye (mengkal), dan merah (matang).',
  },
];

export default function App() {
  const [cameraStatus, setCameraStatus] = useState<CameraStatus>('idle');
  const [scanResult, setScanResult] = useState<ScanFrameResponse | null>(null);

  const list = scanResult?.detections ?? [];
  const matang = list.filter((d) => d.status === 'Matang').length;
  const mengkal = list.filter((d) => d.status === 'Mengkal').length;
  const mentah = list.filter((d) => d.status === 'Mentah').length;

  const kartuKategori = [
    {
      judul: 'Tomat Matang',
      sub: 'Dominan pigmen merah likopen',
      badge: 'Label Elips Merah',
      badgeClass: 'bg-[#FEE2E2] text-[#B91C1C]',
      warnaTeks: 'text-[#DC2626]',
      warnaBulat: 'bg-[#DC2626]',
      ambang: 'Mean Cr ≥ 150',
      jumlah: matang,
    },
    {
      judul: 'Tomat Mengkal',
      sub: 'Fase transisi kuning-oranye',
      badge: 'Label Elips Oranye',
      badgeClass: 'bg-[#FEF3C7] text-[#B45309]',
      warnaTeks: 'text-[#D97706]',
      warnaBulat: 'bg-[#D97706]',
      ambang: '132 ≤ Cr < 150',
      jumlah: mengkal,
    },
    {
      judul: 'Tomat Mentah',
      sub: 'Dominan klorofil hijau',
      badge: 'Label Elips Hijau',
      badgeClass: 'bg-[#DCFCE7] text-[#15803D]',
      warnaTeks: 'text-[#16A34A]',
      warnaBulat: 'bg-[#16A34A]',
      ambang: 'Mean Cr < 132',
      jumlah: mentah,
    },
  ];

  return (
    <div className="min-h-screen bg-[#F4F6F0] text-[#111827]">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <a href="#deteksi" className="font-display text-2xl font-bold tracking-tight text-[#1E3518]">
          ripen
        </a>

        <nav className="hidden items-center gap-7 text-xs font-medium text-[#374151] md:flex">
          <a href="#deteksi" className="font-semibold text-[#1E3518]">
            Deteksi Elips
          </a>
          <a href="#kanal-ycbcr" className="hover:text-[#1E3518]">
            Klasifikasi YCbCr
          </a>
          <a href="#cara-kerja" className="hover:text-[#1E3518]">
            Cara Kerja 2-Tahap
          </a>
        </nav>

        <div className="flex items-center gap-3">
          <span className="hidden text-xs font-medium text-[#4B5563] sm:inline">Tubes Sismul</span>
          <button
            type="button"
            onClick={() => document.getElementById('upload-foto-input')?.click()}
            className="inline-flex items-center gap-2 rounded-full bg-[#3F7023] px-4 py-2 text-xs font-semibold text-white hover:bg-[#325A1B]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Foto Tomat</span>
          </button>
        </div>
      </header>

      <main id="deteksi" className="mx-auto max-w-6xl px-4 pb-12 sm:px-6">
        <CameraScanner
          cameraStatus={cameraStatus}
          onCameraStatusChange={setCameraStatus}
          onResultChange={setScanResult}
        />
      </main>

      <section id="kanal-ycbcr" className="bg-[#EAEFE4] py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-[11px] font-semibold tracking-wider text-[#3F7023] uppercase">
                ANALISIS KROMINANSI RUANG WARNA YCbCr
              </p>
              <h2 className="mt-1 font-display text-2xl font-bold text-[#111827] sm:text-3xl">
                Status Kematangan &amp; Kanal Warna.
              </h2>
              <p className="mt-1 text-xs text-[#4B5563] sm:text-sm">
                Pemisahan warna tomat menggunakan nilai krominansi merah (Cr) dan biru (Cb) setelah penyaringan bayangan &amp; silau.
              </p>
            </div>

            {scanResult && (
              <div className="inline-flex items-center self-start rounded-full border border-[#C5D1B8] bg-white px-4 py-2 text-xs font-semibold text-[#1E3518]">
                Total Terdeteksi: {list.length} Tomat
              </div>
            )}
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
            {kartuKategori.map((k) => (
              <div
                key={k.judul}
                className="rounded-2xl border border-[#DCE2D5] bg-white p-5 shadow-2xs"
              >
                <div className="flex items-center justify-between">
                  <span className={`rounded-md px-2.5 py-1 text-[11px] font-semibold ${k.badgeClass}`}>
                    {k.badge}
                  </span>
                  <span className="font-mono-num text-xs font-semibold text-[#6B7280]">
                    {k.ambang}
                  </span>
                </div>

                <div className="mt-4 flex items-baseline justify-between border-b border-[#EBF0E6] pb-4">
                  <div>
                    <p className={`font-display text-3xl font-bold tabular-nums ${k.warnaTeks}`}>
                      {k.jumlah} Buah
                    </p>
                    <h3 className="mt-1 font-display text-base font-bold text-[#111827]">
                      {k.judul}
                    </h3>
                    <p className="text-xs text-[#6B7280]">{k.sub}</p>
                  </div>
                  <span className={`h-10 w-10 rounded-full border-2 border-white shadow-xs ${k.warnaBulat}`} />
                </div>

                <div className="mt-3 flex items-center justify-between text-xs text-[#4B5563]">
                  <span>Ambang Krominansi</span>
                  <span className="font-mono-num font-semibold text-[#111827]">{k.ambang}</span>
                </div>
              </div>
            ))}
          </div>

          {scanResult && (
            <div className="mt-6 grid grid-cols-2 gap-3 rounded-2xl border border-[#DCE2D5] bg-white p-4 sm:grid-cols-5">
              <div>
                <p className="text-[11px] text-[#6B7280]">Resolusi Stage 1</p>
                <p className="mt-0.5 font-mono-num text-sm font-bold text-[#111827]">
                  {scanResult.stage1.outputWidth}&times;{scanResult.stage1.outputHeight} px
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#6B7280]">Rata-rata Y / Cb / Cr</p>
                <p className="mt-0.5 font-mono-num text-sm font-bold text-[#111827]">
                  {formatNumber(scanResult.metrics.meanY, 0)} /{' '}
                  {formatNumber(scanResult.metrics.meanCb, 0)} /{' '}
                  {formatNumber(scanResult.metrics.meanCr, 0)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#6B7280]">Piksel Valid (Stage 2)</p>
                <p className="mt-0.5 font-mono-num text-sm font-bold text-[#111827]">
                  {formatPercent(scanResult.stage2.validRatio)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#6B7280]">Degradasi MSE Krominansi</p>
                <p className="mt-0.5 font-mono-num text-sm font-bold text-[#111827]">
                  {formatNumber(scanResult.metrics.totalChromaMse, 2)}
                </p>
              </div>
              <div>
                <p className="text-[11px] text-[#6B7280]">Waktu Proses Pipeline</p>
                <p className="mt-0.5 font-mono-num text-sm font-bold text-[#111827]">
                  {formatMs(scanResult.metrics.latencyMs.totalMs)}
                </p>
              </div>
            </div>
          )}
        </div>
      </section>

      <section id="cara-kerja" className="bg-[#F4F6F0] py-14">
        <div className="mx-auto max-w-6xl px-4 sm:px-6">
          <div className="text-center">
            <p className="text-[11px] font-semibold tracking-wider text-[#3F7023] uppercase">
              TWO-STAGE MULTIMEDIA PIPELINE
            </p>
            <h2 className="mt-1 font-display text-2xl font-bold text-[#111827] sm:text-3xl">
              Cara kerja deteksi tomat, dibuat simpel.
            </h2>
          </div>

          <div className="mt-8 grid grid-cols-1 gap-5 md:grid-cols-3">
            {LANGKAH_PIPELINE.map((item) => (
              <div key={item.no} className="rounded-2xl border border-[#E2E7DC] bg-white p-6">
                <span className="font-display text-2xl font-bold text-[#3F7023]">{item.no}</span>
                <h3 className="mt-3 font-display text-base font-bold text-[#111827]">
                  {item.judul}
                </h3>
                <p className="mt-1.5 text-xs leading-relaxed text-[#4B5563]">{item.isi}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <footer className="bg-[#1A2916] py-10 text-white">
        <div className="mx-auto flex max-w-6xl flex-col justify-between gap-6 px-4 sm:flex-row sm:items-center sm:px-6">
          <div>
            <p className="font-display text-xl font-bold tracking-tight">ripen</p>
            <p className="mt-1 text-xs text-[#B7C6B0]">
              Tugas Besar Sistem Multimedia · Deteksi Kematangan Tomat 2-Tahap (YCbCr)
            </p>
          </div>
          <div className="flex flex-wrap gap-6 text-xs text-[#B7C6B0]">
            <a href="#deteksi" className="hover:text-white">Deteksi Elips</a>
            <a href="#kanal-ycbcr" className="hover:text-white">Klasifikasi YCbCr</a>
            <a href="#cara-kerja" className="hover:text-white">Cara Kerja</a>
          </div>
        </div>
      </footer>
    </div>
  );
}
