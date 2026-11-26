export function MethodologyPage() {
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <section className="rounded-xl border border-[#E2E6DF] bg-white p-5">
        <p className="text-xs font-medium text-[#14532D]">Referensi Teknis Akademik</p>
        <h2 className="mt-1 font-display text-lg font-semibold leading-snug text-[#111827]">
          Analisis Degradasi Ruang Warna YCbCr pada Transmisi Video Kompresi Rendah (Lossy) untuk Pemilahan Kematangan Tomat Pasca-Panen Berbasis Two-Stage Pipeline
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-[#4B5563]">
          Sistem dirancang untuk menguji ketahanan ekstraksi fitur warna kromatisitas tomat (Cb dan Cr) ketika citra atau video melewati penurunan resolusi spasial dan kompresi lossy JPEG, sambil menyaring distorsi pencahayaan ekstrem (bayangan gelap dan silau cahaya).
        </p>
      </section>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
        <section className="rounded-xl border border-[#E2E6DF] bg-white p-5">
          <h3 className="font-display text-sm font-semibold text-[#111827]">
            01. Arsitektur Two-Stage Pipeline
          </h3>
          <ol className="mt-3 space-y-2.5 text-xs leading-relaxed text-[#374151]">
            <li>
              <span className="font-semibold text-[#111827]">Stage 1 — Spatial Downscaling:</span>{' '}
              Menyesuaikan tinggi citra ke preset target (<code className="font-mono">1080p</code>,{' '}
              <code className="font-mono">720p</code>, <code className="font-mono">360p</code>) secara non-upscaling untuk menekan ukuran matriks piksel sebelum pemrosesan warna.
            </li>
            <li>
              <span className="font-semibold text-[#111827]">Stage 2 — Transformasi YCbCr &amp; Luminance Masking:</span>{' '}
              Konversi RGB/BGR ke ruang warna YCbCr ITU-R BT.601 full-range (0–255, titik netral Cb/Cr = 128), lalu menyaring piksel di luar rentang luminansi valid (default <code className="font-mono">35 ≤ Y ≤ 220</code>) untuk mengeliminasi shadow dan glare.
            </li>
            <li>
              <span className="font-semibold text-[#111827]">Ekstraksi Fitur &amp; Degradasi:</span>{' '}
              Menghitung rata-rata Cb/Cr, histogram 32-bin, galat rekonstruksi Mean Squared Error (MSE) pada kanal Cb/Cr terhadap referensi pra-kompresi, serta latensi eksekusi per tahap.
            </li>
          </ol>
        </section>

        <section className="rounded-xl border border-[#E2E6DF] bg-white p-5">
          <h3 className="font-display text-sm font-semibold text-[#111827]">
            02. Persamaan &amp; Aturan Klasifikasi Prototipe
          </h3>
          <div className="mt-3 space-y-2.5 text-xs text-[#374151]">
            <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3 font-mono text-[11px] leading-relaxed text-[#111827]">
              Y = 0.299·R + 0.587·G + 0.114·B
              <br />
              Cr = (R − Y) · 0.713 + 128
              <br />
              Cb = (B − Y) · 0.564 + 128
            </div>
            <p className="leading-relaxed">
              Klasifikasi kematangan saat ini menggunakan aturan ambang batas prototipe (rule-based, bukan model AI/ML):
            </p>
            <ul className="space-y-1 font-mono-num text-[11px] text-[#374151]">
              <li>• mean_cr &ge; 150 → Matang (Demo estimasi umur simpan: 2–3 hari)</li>
              <li>• 132 &le; mean_cr &lt; 150 → Mengkal (Demo estimasi umur simpan: 5–7 hari)</li>
              <li>• mean_cr &lt; 132 → Mentah (Demo estimasi umur simpan: 10–14 hari)</li>
            </ul>
          </div>
        </section>
      </div>

      <section className="rounded-xl border border-[#E2E6DF] bg-white p-5">
        <h3 className="font-display text-sm font-semibold text-[#111827]">
          03. Keselarasan SDGs &amp; Batasan Sistem Saat Ini
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3.5 text-xs">
            <p className="font-semibold text-[#111827]">SDG 2 — Zero Hunger</p>
            <p className="mt-1 leading-relaxed text-[#4B5563]">
              Menjaga konsistensi mutu sortasi komoditas hortikultura pasca-panen di sepanjang rantai pasok.
            </p>
          </div>
          <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3.5 text-xs">
            <p className="font-semibold text-[#111827]">SDG 12 — Responsible Consumption</p>
            <p className="mt-1 leading-relaxed text-[#4B5563]">
              Mendukung distribusi FEFO (First-Expired, First-Out) untuk menekan susut pangan pasca-panen.
            </p>
          </div>
          <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3.5 text-xs">
            <p className="font-semibold text-[#111827]">SDG 9 — Industry &amp; Innovation</p>
            <p className="mt-1 leading-relaxed text-[#4B5563]">
              Menerapkan pemrosesan citra digital ringan yang tetap terukur meski melalui transmisi video terkompresi.
            </p>
          </div>
        </div>

        <div className="mt-4 rounded-lg border border-[#FDE68A] bg-[#FFFBEB] p-3.5 text-xs leading-relaxed text-[#92400E]">
          <p className="font-semibold">Batasan Prototipe yang Harus Diketahui:</p>
          <ul className="mt-1 list-disc space-y-1 pl-4">
            <li>Belum ada segmentasi objek tomat otomatis; piksel latar belakang yang berada dalam rentang luminansi valid ikut memengaruhi nilai rata-rata Cb/Cr.</li>
            <li>Estimasi umur simpan (shelf-life) bersifat uncalibrated demo estimate, bukan hasil regresi empiris terkalibrasi laboratorium.</li>
            <li>Akurasi klasifikasi bernilai Unavailable karena belum tersedia dataset berlabel ground-truth tervalidasi.</li>
          </ul>
        </div>
      </section>
    </div>
  );
}
