import { useEffect, useRef, useState } from 'react';
import { Camera, CameraOff, Eye, EyeOff, Upload } from 'lucide-react';
import {
  gambarOverlayElips,
  prosesGambarYCbCr,
  type HasilDeteksi,
  type ResolusiPreset,
} from './deteksiYCbCr';

type ModeSumber = 'banyak' | 'tunggal' | 'upload' | 'kamera';

export default function App() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [sumber, setSumber] = useState<ModeSumber>('banyak');
  const [fileUpload, setFileUpload] = useState<File | null>(null);
  const [kameraAktif, setKameraAktif] = useState(false);
  const [tampilElips, setTampilElips] = useState(true);
  const [tampilJson, setTampilJson] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasil, setHasil] = useState<HasilDeteksi | null>(null);

  const [batasElipsBg, setBatasElipsBg] = useState(true);
  const [radiusBgPct, setRadiusBgPct] = useState(92);
  const [preset, setPreset] = useState<ResolusiPreset>('360p');
  const [kualitasJpeg, setKualitasJpeg] = useState(20);

  function matikanKamera() {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) videoRef.current.srcObject = null;
    setKameraAktif(false);
  }

  async function bukaKamera() {
    matikanKamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => undefined);
      }
      setSumber('kamera');
      setKameraAktif(true);
    } catch {
      setSumber('banyak');
    }
  }

  async function jalankanDeteksi(
    mode: ModeSumber = sumber,
    customFile?: File | null,
    p = preset,
    q = kualitasJpeg,
    bgOn = batasElipsBg,
    bgRad = radiusBgPct,
  ) {
    setLoading(true);
    try {
      let blob: Blob;
      if (mode === 'upload') {
        const f = customFile ?? fileUpload;
        if (!f) return;
        blob = f;
      } else if (mode === 'kamera') {
        const v = videoRef.current;
        if (!v || !v.videoWidth) return;
        const c = document.createElement('canvas');
        c.width = v.videoWidth;
        c.height = v.videoHeight;
        c.getContext('2d')!.drawImage(v, 0, 0);
        const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
        if (!b) return;
        blob = b;
      } else {
        const url = mode === 'banyak' ? '/sampel-banyak-tomat.jpg' : '/sampel-tomat.jpg';
        blob = await (await fetch(url)).blob();
      }

      const res = await prosesGambarYCbCr(blob, p, q, bgOn, bgRad);
      setSumber(mode);
      setHasil(res);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void jalankanDeteksi('banyak');
    return () => matikanKamera();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!kameraAktif) return;
    const id = window.setInterval(() => void jalankanDeteksi('kamera'), 1800);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kameraAktif, preset, kualitasJpeg, batasElipsBg, radiusBgPct]);

  useEffect(() => {
    if (!canvasRef.current || !hasil) return;
    if (!tampilElips) {
      const ctx = canvasRef.current.getContext('2d');
      ctx?.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);
      return;
    }
    gambarOverlayElips(
      canvasRef.current,
      hasil.width,
      hasil.height,
      hasil.tomat,
      batasElipsBg,
      radiusBgPct,
    );
  }, [hasil, tampilElips, batasElipsBg, radiusBgPct]);

  const list = hasil?.tomat ?? [];
  const jmlMatang = list.filter((t) => t.status === 'Matang').length;
  const jmlMengkal = list.filter((t) => t.status === 'Mengkal').length;
  const jmlMentah = list.filter((t) => t.status === 'Mentah').length;

  return (
    <div className="min-h-screen bg-[#F4F6F0] text-[#111827]">
      {/* Navbar */}
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-5 sm:px-6">
        <span className="font-display text-2xl font-bold tracking-tight text-[#1E3518]">
          ripen
        </span>
        <div className="flex items-center gap-3">
          <span className="hidden text-xs text-[#4B5563] sm:inline">
            Tubes Sistem Multimedia · YCbCr 2-Tahap
          </span>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-full bg-[#3F7023] px-4 py-2 text-xs font-semibold text-white hover:bg-[#325A1B]"
          >
            <Upload className="h-3.5 w-3.5" />
            <span>Upload Foto</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 pb-14 sm:px-6">
        {/* Hero Box */}
        <div className="overflow-hidden rounded-3xl bg-[#1E2E1B] text-white shadow-sm">
          <div className="grid grid-cols-1 lg:grid-cols-12">
            <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-5">
              <div className="space-y-4">
                <p className="text-xs font-semibold tracking-wider text-[#B7D3A8]">
                  DETEKSI KEMATANGAN TOMAT · RUANG WARNA YCbCr
                </p>
                <h1 className="font-display text-2xl font-bold leading-tight sm:text-3xl">
                  Deteksi Elips Kematangan Tomat
                </h1>
                <p className="text-xs leading-relaxed text-[#D8E2D2] sm:text-sm">
                  Canvas di atas video/foto menggambar batas elips otomatis dengan label merah (Matang), oranye (Mengkal), dan hijau (Mentah).
                </p>

                <div className="grid grid-cols-3 gap-2.5 pt-2">
                  <div className="rounded-2xl bg-white/10 p-3 text-center">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#DC2626] font-mono-num text-xs font-bold">
                      {jmlMatang}
                    </span>
                    <p className="mt-1.5 text-xs font-semibold">Matang</p>
                    <p className="text-[11px] text-[#FCA5A5]">Cr &ge; 150</p>
                  </div>
                  <div className="rounded-2xl bg-white/10 p-3 text-center">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#D97706] font-mono-num text-xs font-bold">
                      {jmlMengkal}
                    </span>
                    <p className="mt-1.5 text-xs font-semibold">Mengkal</p>
                    <p className="text-[11px] text-[#FDE68A]">Cr 132–149</p>
                  </div>
                  <div className="rounded-2xl bg-white/10 p-3 text-center">
                    <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-[#16A34A] font-mono-num text-xs font-bold">
                      {jmlMentah}
                    </span>
                    <p className="mt-1.5 text-xs font-semibold">Mentah</p>
                    <p className="text-[11px] text-[#86EFAC]">Cr &lt; 132</p>
                  </div>
                </div>
              </div>

              <div className="mt-6 flex flex-wrap gap-2.5 border-t border-white/15 pt-4">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-full bg-[#447A26] px-4 py-2.5 text-xs font-semibold text-white hover:bg-[#38661F]"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Upload Foto</span>
                </button>

                {!kameraAktif ? (
                  <button
                    type="button"
                    onClick={() => void bukaKamera()}
                    className="inline-flex items-center gap-2 rounded-full bg-white/15 px-4 py-2.5 text-xs font-semibold text-white hover:bg-white/25"
                  >
                    <Camera className="h-3.5 w-3.5" />
                    <span>Buka Kamera</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={matikanKamera}
                    className="inline-flex items-center gap-2 rounded-full bg-[#DC2626] px-4 py-2.5 text-xs font-semibold text-white"
                  >
                    <CameraOff className="h-3.5 w-3.5" />
                    <span>Matikan Kamera</span>
                  </button>
                )}

                <input
                  ref={fileRef}
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) {
                      if (kameraAktif) matikanKamera();
                      setFileUpload(f);
                      void jalankanDeteksi('upload', f);
                    }
                    e.target.value = '';
                  }}
                />
              </div>
            </div>

            {/* Area Video / Gambar + Overlay Canvas Elips */}
            <div className="flex min-h-[340px] flex-col items-center justify-center bg-[#121A11] p-4 lg:col-span-7">
              <div className="mb-2 flex w-full items-center justify-between text-xs text-[#D8E2D2]">
                <span>Total Terdeteksi: {list.length} Tomat</span>
                <button
                  type="button"
                  onClick={() => setTampilElips((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-xs text-white"
                >
                  {tampilElips ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                  <span>{tampilElips ? 'Elips: Aktif' : 'Elips: Nonaktif'}</span>
                </button>
              </div>

              <div className="relative inline-block overflow-hidden rounded-2xl border border-white/15 bg-black">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`max-h-[360px] w-auto ${kameraAktif ? 'block' : 'hidden'}`}
                />
                {hasil && !kameraAktif && (
                  <img
                    src={hasil.previewUrl}
                    alt="Deteksi tomat"
                    className="block max-h-[360px] w-auto object-contain"
                  />
                )}
                <canvas
                  ref={canvasRef}
                  data-testid="tomato-ellipse-canvas"
                  className="pointer-events-none absolute inset-0 h-full w-full"
                />
              </div>
            </div>
          </div>
        </div>

        {/* Bar Pengaturan Simpel */}
        <div className="grid grid-cols-1 gap-4 rounded-2xl border border-[#DCE2D5] bg-white p-4 md:grid-cols-4 md:items-center">
          <div>
            <label className="block text-[11px] text-[#6B7280]">Pilih Contoh / Sumber</label>
            <select
              value={sumber}
              onChange={(e) => {
                const v = e.target.value as ModeSumber;
                if (v === 'banyak' || v === 'tunggal') {
                  if (kameraAktif) matikanKamera();
                  void jalankanDeteksi(v);
                } else if (v === 'kamera') {
                  void bukaKamera();
                } else {
                  fileRef.current?.click();
                }
              }}
              className="mt-1 w-full bg-transparent text-xs font-semibold"
            >
              <option value="banyak">Keranjang Banyak Tomat (20 Buah)</option>
              <option value="tunggal">Contoh 1 Tomat Tunggal</option>
              <option value="upload">Upload Foto Sendiri...</option>
              <option value="kamera">Live Kamera</option>
            </select>
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-[#6B7280]">
              <label className="inline-flex items-center gap-1.5">
                <input
                  type="checkbox"
                  checked={batasElipsBg}
                  onChange={(e) => {
                    setBatasElipsBg(e.target.checked);
                    void jalankanDeteksi(sumber, undefined, preset, kualitasJpeg, e.target.checked, radiusBgPct);
                  }}
                  className="accent-[#3F7023]"
                />
                <span>Batas Elips Background</span>
              </label>
              <span className="font-mono-num font-semibold">{radiusBgPct}%</span>
            </div>
            <input
              type="range"
              min={50}
              max={98}
              disabled={!batasElipsBg}
              value={radiusBgPct}
              onChange={(e) => setRadiusBgPct(Number(e.target.value))}
              onMouseUp={() =>
                void jalankanDeteksi(sumber, undefined, preset, kualitasJpeg, batasElipsBg, radiusBgPct)
              }
              className="mt-1 w-full accent-[#3F7023]"
            />
          </div>

          <div>
            <div className="flex justify-between text-[11px] text-[#6B7280]">
              <span>Stage 1 Resolusi &amp; JPEG</span>
              <span className="font-mono-num">Q{kualitasJpeg}%</span>
            </div>
            <div className="mt-1 flex items-center gap-2">
              <select
                value={preset}
                onChange={(e) => {
                  const p = e.target.value as ResolusiPreset;
                  setPreset(p);
                  void jalankanDeteksi(sumber, undefined, p, kualitasJpeg, batasElipsBg, radiusBgPct);
                }}
                className="bg-transparent text-xs font-semibold"
              >
                <option value="360p">360p</option>
                <option value="720p">720p</option>
                <option value="original">Asli</option>
              </select>
              <input
                type="range"
                min={10}
                max={90}
                step={10}
                value={kualitasJpeg}
                onChange={(e) => setKualitasJpeg(Number(e.target.value))}
                onMouseUp={() =>
                  void jalankanDeteksi(sumber, undefined, preset, kualitasJpeg, batasElipsBg, radiusBgPct)
                }
                className="w-24 accent-[#3F7023]"
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <div className="text-xs">
              <p className="text-[11px] text-[#6B7280]">Cr · MSE · Waktu</p>
              <p className="font-mono-num font-semibold">
                {hasil ? `${hasil.meanCr} · ${hasil.mseChroma} · ${hasil.waktuMs}ms` : '—'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setTampilJson((v) => !v)}
              className="rounded-full border border-[#DCE2D5] px-3 py-2 text-xs font-semibold hover:bg-[#F4F6F0]"
            >
              {tampilJson ? 'Tutup JSON' : 'Data JSON'}
            </button>
          </div>
        </div>

        {tampilJson && hasil && (
          <pre className="max-h-64 overflow-auto rounded-2xl bg-[#121A11] p-4 font-mono-num text-xs text-[#D8E2D2]">
            {JSON.stringify(
              {
                resolusi: `${hasil.width}x${hasil.height}`,
                meanYCbCr: { Y: hasil.meanY, Cb: hasil.meanCb, Cr: hasil.meanCr },
                mseChroma: hasil.mseChroma,
                jumlah: { Matang: jmlMatang, Mengkal: jmlMengkal, Mentah: jmlMentah },
                tomat: hasil.tomat,
              },
              null,
              2,
            )}
          </pre>
        )}

        {/* Daftar Elips Tomat */}
        {hasil && (
          <div className="rounded-2xl border border-[#DCE2D5] bg-white p-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-[#EBF0E6] pb-3">
              <h2 className="font-display text-base font-bold">
                Hasil Deteksi ({list.length} Tomat · Piksel Valid {hasil.validPct}%)
              </h2>
              <span className="text-xs text-[#6B7280]">
                {loading ? 'Memproses...' : `Resolusi Stage 1: ${hasil.width}×${hasil.height} px`}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {list.map((t) => (
                <div
                  key={t.id}
                  className="flex items-center justify-between rounded-xl border border-[#E5EAE0] bg-[#F9FAF7] px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2">
                    <span
                      className={`flex h-6 w-6 items-center justify-center rounded-full font-mono-num text-[11px] font-bold text-white ${
                        t.status === 'Matang'
                          ? 'bg-[#DC2626]'
                          : t.status === 'Mengkal'
                            ? 'bg-[#D97706]'
                            : 'bg-[#16A34A]'
                      }`}
                    >
                      {t.id}
                    </span>
                    <span className="font-semibold">{t.status}</span>
                  </div>
                  <span className="font-mono-num text-[11px] text-[#4B5563]">Cr {t.cr}</span>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
