# RIPEN: Analisis Degradasi Ruang Warna YCbCr Kematangan Tomat Pasca-Panen

Platform web dan pipeline pemrosesan citra/video untuk proyek Sistem Multimedia:

**Analisis Degradasi Ruang Warna YCbCr pada Transmisi Video Kompresi Rendah (Lossy) untuk Pemilahan Kematangan Tomat Pasca-Panen Berbasis Two-Stage Pipeline (Spatial Downscaling & Luminance Masking) Terintegrasi Web Dashboard.**

## Struktur Proyek

```text
.
├── .env.example            # Contoh variabel konfigurasi tanpa secret
├── image_processor.py      # Script CLI yang memanggil pipeline inti
├── requirements.txt        # Dependensi Python
├── sampel-tomat.jpg        # Sampel citra tomat bawaan
├── backend/
│   ├── config.py           # Konfigurasi environment, batas upload, path storage
│   ├── pipeline.py         # Stage 1 downscaling, Stage 2 YCbCr & masking, MSE, histogram
│   ├── storage.py          # Penyimpanan SQLite + snapshot WebP/JPEG
│   ├── main.py             # REST API FastAPI + background task video
│   └── test_pipeline.py    # Unit test dan handler test pytest
└── frontend/
    ├── index.html
    ├── package.json
    └── src/
        ├── styles/tokens.css
        ├── types/api.ts
        ├── services/apiClient.ts
        ├── components/     # AppShell, UiStates, RealtimeScanner, ChannelViewer, HistogramChart, DegradationChart
        └── pages/          # Dashboard, Analyze, ResultDetail, Experiments, History, Methodology, About
```

## Cara Menjalankan Aplikasi

### 1. Backend (Python 3.12 + FastAPI)

Dengan `uv` (atau Python 3.12+ biasa):

```powershell
uv venv .venv --python 3.12
uv pip install --python .venv/Scripts/python.exe -r requirements.txt
.venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000
```

Atau jalankan versi CLI langsung:

```powershell
.venv\Scripts\python.exe image_processor.py
```

### 2. Frontend (React + Vite + TypeScript)

```powershell
cd frontend
npm install
npm run dev
```

Buka `http://localhost:5173`. Vite mem-proxy permintaan `/api/*` ke `http://127.0.0.1:8000` (atau set `VITE_API_BASE_URL` di `frontend/.env` bila host berbeda).

### 3. Pengujian Otomatis

```powershell
.venv\Scripts\python.exe -m pytest backend/test_pipeline.py -v
cd frontend; npm run build
```

## Arsitektur & Alur Data

`Input (Gambar / Video)` -> `Stage 1: Spatial Downscaling (INTER_AREA)` -> `Stage 2: BGR ke YCbCr (BT.601) + Luminance Masking` -> `Feature Extraction (Histogram, MSE Cb/Cr, Latency, Rule-Based Cr)` -> `Storage (SQLite + Snapshot WebP/JPEG)` -> `Web Dashboard`

- **Konvensi Ruang Warna**: OpenCV `cv2.cvtColor(..., cv2.COLOR_BGR2YCrCb)` (ITU-R BT.601 full-range `0-255`, titik netral kromatisitas `Cb = 128`, `Cr = 128`).
- **Stage 1 Non-Upscaling**: Preset `original`, `1080p`, `720p`, dan `360p` menjaga resolusi asli bila tinggi input lebih kecil dari target.
- **Stage 2 Luminance Masking**: Default `low_thresh = 35` (shadow) dan `high_thresh = 220` (glare). Jika seluruh piksel tersaring, nilai rata-rata dan MSE ditandai `Unavailable` (bukan `NaN`).
- **Ekstraksi Video**: Menggunakan OpenCV `VideoCapture` dengan sampling hingga `6` frame berjarak merata secara asinkron (`202 Accepted` + polling `/api/jobs/{job_id}`).

## Dokumentasi Endpoint API

| Method | Endpoint | Deskripsi |
|---|---|---|
| `GET` | `/api/health` | Status backend, versi OpenCV/NumPy, dan ketersediaan sampel bawaan |
| `POST` | `/api/scan-frame` | Pemindaian frame kamera secara cepat di memori tanpa menulis ke disk |
| `POST` | `/api/analyses` | Jalankan pipeline pada gambar (`201`) atau video (`202` async job) |
| `GET` | `/api/jobs/{job_id}` | Cek status pemrosesan video |
| `GET` | `/api/analyses` | Daftar riwayat analisis dari SQLite (mendukung query `?search=`) |
| `GET` | `/api/analyses/{id}` | Detail lengkap hasil, kanal YCbCr, histogram, dan metrik |
| `DELETE` | `/api/analyses/{id}` | Hapus rekaman analisis dan file artifact terkait |
| `POST` | `/api/experiments` | Jalankan matriks perbandingan variasi resolusi dan kualitas kompresi |
| `GET` | `/api/experiments` | Daftar sesi eksperimen tersimpan |
| `GET` | `/api/artifacts/{id}/{file}` | Stream aman file artifact dan snapshot WebP/JPEG |

## Batasan & Status Fitur

- **Implemented**: Dashboard langsung di `/` dengan mode **Scan Kamera Realtime** (`getUserMedia` + `POST /api/scan-frame` + simpan snapshot) dan mode unggah gambar/video, Stage 1 downscaling tanpa upscaling, Stage 2 BGR-to-YCbCr & luminance masking overlay, histogram 32-bin Y/Cb/Cr, perhitungan MSE Cb/Cr dengan verifikasi dimensi, latensi terukur per tahap, matriks eksperimen resolusi x kualitas JPEG, arsip SQLite + snapshot WebP/JPEG, ekstraksi video async, serta halaman metodologi 9 poin akademik & SDG 2/12/9.
- **Prototype / Belum Terkalibrasi**: Klasifikasi kematangan masih memakai threshold aturan rata-rata `Cr` dari [image_processor.py](file:///c:/Users/altai/Downloads/sismul-tomato-ripeness-ycbcr-main/sismul-tomato-ripeness-ycbcr-main/image_processor.py), dan estimasi sisa umur simpan (shelf-life) diberi label eksplisit sebagai *Prototype / Demo Estimate (Uncalibrated)*.
- **Placeholder `[TODO]`**: Nama anggota tim pada halaman `Methodology` menggunakan `[Nama Anggota 1/2/3 - TODO]`, dan logo header memakai `[LOGO]` sesuai arahan sesi.
- **Keterbatasan**: Tanpa segmentasi latar belakang tomat, piksel latar dalam rentang luminansi valid ikut masuk ke rata-rata kromatisitas; pemindaian kamera realtime bekerja dengan mengirim frame berkala ke backend (`/api/scan-frame`) dan memerlukan izin kamera browser (HTTPS atau localhost).
