import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import {
  aggregateVideoFrameMetrics,
  analyzeImageBuffer,
  checkFfmpegAvailable,
  extractVideoFramesFfmpeg,
  runExperimentMatrix,
} from './server/pipeline.ts';
import {
  deleteAnalysisById,
  getAnalysisById,
  getDb,
  getDbCounts,
  getJobStatus,
  insertAnalysisRecord,
  insertExperimentSession,
  listAnalyses,
  listExperimentSessions,
  resolveArtifactFilePath,
  saveArtifactsToDisk,
  upsertJobStatus,
} from './server/storage.ts';
import type {
  AnalysisRecord,
  ExperimentSession,
  HealthResponse,
  ResolutionPreset,
  ScanFrameResponse,
  VideoJobStatus,
} from './server/types.ts';
import { classifyRipenessPrototype, compute32BinHistograms } from './server/ycbcrMath.ts';

const PORT = Number(process.env.PORT || 3000);
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_MB || 50);
const SAMPLE_IMAGE_PATH = path.resolve('public/sampel-tomat.jpg');

const VALID_PRESETS = new Set<ResolutionPreset>(['original', '1080p', '720p', '360p']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.avi', '.mkv']);

function parsePreset(raw: unknown, fallback: ResolutionPreset = '360p'): ResolutionPreset {
  if (typeof raw === 'string' && VALID_PRESETS.has(raw as ResolutionPreset)) {
    return raw as ResolutionPreset;
  }
  return fallback;
}

function parseIntClamped(raw: unknown, fallback: number, min: number, max: number): number {
  const n = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function parseNullableQuality(raw: unknown, fallback: number | null = 20): number | null {
  if (raw === null || raw === 'null' || raw === '' || raw === 'none') return null;
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(1, Math.min(100, Math.round(n)));
}

function isVideoUpload(file: Express.Multer.File): boolean {
  if (file.mimetype.startsWith('video/')) return true;
  const ext = path.extname(file.originalname || '').toLowerCase();
  return VIDEO_EXTS.has(ext);
}

function decodeBase64ImageDataUrl(dataUrl: string): Buffer {
  const match = /^data:image\/[a-zA-Z0-9+.-]+;base64,(.+)$/.exec(dataUrl);
  if (!match) {
    throw new Error('Format imageDataUrl tidak valid.');
  }
  return Buffer.from(match[1], 'base64');
}

function readSampleBuffer(): Buffer {
  if (!fs.existsSync(SAMPLE_IMAGE_PATH)) {
    throw new Error('File sampel bawaan (public/sampel-tomat.jpg) tidak ditemukan.');
  }
  return fs.readFileSync(SAMPLE_IMAGE_PATH);
}

async function processVideoJob(
  jobId: string,
  tempVideoPath: string,
  sourceFilename: string,
  options: {
    preset: ResolutionPreset;
    lowThresh: number;
    highThresh: number;
    lossyQuality: number | null;
  },
): Promise<void> {
  const now = () => new Date().toISOString();
  try {
    upsertJobStatus({
      jobId,
      status: 'processing',
      progressPct: 15,
      message: 'Mengekstrak hingga 6 frame berjarak merata menggunakan FFmpeg...',
      createdAt: now(),
      updatedAt: now(),
    });

    const frames = await extractVideoFramesFfmpeg(tempVideoPath, 6);
    const frameResults: Array<{
      frameIndex: number;
      timestampSec: number;
      output: Awaited<ReturnType<typeof analyzeImageBuffer>>;
    }> = [];

    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const includeArtifacts = i === 0;
      const out = await analyzeImageBuffer(f.buffer, {
        preset: options.preset,
        lowThresh: options.lowThresh,
        highThresh: options.highThresh,
        lossyQuality: options.lossyQuality,
        includeArtifacts,
      });
      frameResults.push({
        frameIndex: f.frameIndex,
        timestampSec: f.timestampSec,
        output: out,
      });

      const pct = Math.min(90, 25 + Math.round(((i + 1) / frames.length) * 60));
      upsertJobStatus({
        jobId,
        status: 'processing',
        progressPct: pct,
        message: `Memproses frame ${i + 1} dari ${frames.length}...`,
        createdAt: now(),
        updatedAt: now(),
      });
    }

    const primary = frameResults[0].output;
    const videoFrames = aggregateVideoFrameMetrics(frameResults);
    const validCrValues = frameResults
      .map((r) => r.output.metrics.meanCr)
      .filter((v): v is number => v !== null);
    const validCbValues = frameResults
      .map((r) => r.output.metrics.meanCb)
      .filter((v): v is number => v !== null);
    const validMseValues = frameResults
      .map((r) => r.output.metrics.totalChromaMse)
      .filter((v): v is number => v !== null);

    const avg = (arr: number[]) =>
      arr.length > 0 ? Number((arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(2)) : null;

    const avgCr = avg(validCrValues);
    const avgCb = avg(validCbValues);
    const avgMse = avg(validMseValues);
    const totalLatency = Number(
      frameResults.reduce((acc, r) => acc + r.output.metrics.latencyMs.totalMs, 0).toFixed(2),
    );

    const id = `vid_${crypto.randomUUID().slice(0, 12)}`;
    if (primary.artifacts) {
      saveArtifactsToDisk(id, primary.artifacts);
    }

    const record: AnalysisRecord = {
      id,
      createdAt: now(),
      sourceType: 'video',
      sourceFilename,
      stage1: primary.stage1,
      stage2: primary.stage2,
      metrics: {
        ...primary.metrics,
        meanCb: avgCb,
        meanCr: avgCr,
        totalChromaMse: avgMse,
        latencyMs: {
          ...primary.metrics.latencyMs,
          totalMs: totalLatency,
        },
      },
      classification: classifyRipenessPrototype(avgCr),
      histograms: primary.histograms,
      artifacts: {
        downscaled: `/api/artifacts/${id}/downscaled.webp`,
        masked: `/api/artifacts/${id}/masked.webp`,
        lossy: primary.artifacts?.lossyWebp ? `/api/artifacts/${id}/lossy.webp` : null,
        yChannel: `/api/artifacts/${id}/y_channel.png`,
        cbChannel: `/api/artifacts/${id}/cb_channel.png`,
        crChannel: `/api/artifacts/${id}/cr_channel.png`,
      },
      roi: primary.roi,
      detections: primary.detections,
      videoFrames,
      notes: `Sampling ${frameResults.length} frame berjarak merata dari video.`,
    };

    insertAnalysisRecord(record);

    upsertJobStatus({
      jobId,
      status: 'completed',
      progressPct: 100,
      message: `Selesai memproses ${frameResults.length} frame video.`,
      analysisId: id,
      createdAt: now(),
      updatedAt: now(),
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memproses video.';
    upsertJobStatus({
      jobId,
      status: 'failed',
      progressPct: 100,
      message: msg,
      error: msg,
      createdAt: now(),
      updatedAt: now(),
    });
  } finally {
    fs.promises.rm(tempVideoPath, { force: true }).catch(() => undefined);
  }
}

export async function createApp(): Promise<express.Express> {
  // Initialize SQLite tables on boot
  getDb();

  const app = express();
  app.use(express.json({ limit: '15mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
  });

  app.get('/api/health', async (_req, res) => {
    const [ffmpegAvailable, counts] = await Promise.all([
      checkFfmpegAvailable(),
      Promise.resolve(getDbCounts()),
    ]);
    const body: HealthResponse = {
      status: 'ok',
      timestamp: new Date().toISOString(),
      engine: 'Sharp (libvips) + ITU-R BT.601 YCbCr + SQLite',
      ffmpegAvailable,
      sampleAvailable: fs.existsSync(SAMPLE_IMAGE_PATH),
      totalAnalyses: counts.totalAnalyses,
      totalExperiments: counts.totalExperiments,
    };
    res.json(body);
  });

  // Fast camera/frame scanning endpoint (in-memory by default, optional SQLite save)
  app.post('/api/scan-frame', upload.single('frame'), async (req, res) => {
    try {
      const preset = parsePreset(req.body?.preset, '360p');
      const lowThresh = parseIntClamped(req.body?.lowThresh, 35, 0, 254);
      const highThresh = parseIntClamped(req.body?.highThresh, 220, lowThresh + 1, 255);
      const lossyQuality = parseNullableQuality(req.body?.lossyQuality, 20);
      const saveToHistory = req.body?.save === true || req.body?.save === 'true';
      const useSample = req.body?.useSample === true || req.body?.useSample === 'true';
      const roiEnabled =
        req.body?.roiEnabled === undefined
          ? true
          : req.body?.roiEnabled === true || req.body?.roiEnabled === 'true';
      const roiRadiusRatio = req.body?.roiRadiusRatio
        ? Math.max(0.35, Math.min(1, Number(req.body.roiRadiusRatio)))
        : 0.82;

      let frameBuffer: Buffer;
      let sourceType: AnalysisRecord['sourceType'] = 'camera';
      let sourceFilename = 'camera-frame.jpg';

      if (req.file) {
        frameBuffer = req.file.buffer;
        sourceFilename = req.file.originalname || 'camera-frame.jpg';
      } else if (typeof req.body?.imageDataUrl === 'string' && req.body.imageDataUrl.trim()) {
        frameBuffer = decodeBase64ImageDataUrl(req.body.imageDataUrl.trim());
      } else if (useSample) {
        frameBuffer = readSampleBuffer();
        sourceType = 'sample';
        sourceFilename = 'sampel-tomat.jpg';
      } else {
        res.status(400).json({ error: 'Frame kamera atau imageDataUrl wajib dikirim.' });
        return;
      }

      const result = await analyzeImageBuffer(frameBuffer, {
        preset,
        lowThresh,
        highThresh,
        lossyQuality,
        includeArtifacts: saveToHistory,
        roiEnabled,
        roiRadiusRatio,
      });

      let savedId: string | undefined;
      if (saveToHistory && result.artifacts) {
        savedId = `cam_${crypto.randomUUID().slice(0, 12)}`;
        saveArtifactsToDisk(savedId, result.artifacts);
        const record: AnalysisRecord = {
          id: savedId,
          createdAt: new Date().toISOString(),
          sourceType,
          sourceFilename,
          stage1: result.stage1,
          stage2: result.stage2,
          metrics: result.metrics,
          classification: result.classification,
          histograms: result.histograms,
          artifacts: {
            downscaled: `/api/artifacts/${savedId}/downscaled.webp`,
            masked: `/api/artifacts/${savedId}/masked.webp`,
            lossy: result.artifacts.lossyWebp ? `/api/artifacts/${savedId}/lossy.webp` : null,
            yChannel: `/api/artifacts/${savedId}/y_channel.png`,
            cbChannel: `/api/artifacts/${savedId}/cb_channel.png`,
            crChannel: `/api/artifacts/${savedId}/cr_channel.png`,
          },
          roi: result.roi,
          detections: result.detections,
          notes:
            sourceType === 'camera'
              ? 'Snapshot frame dari pemindai kamera.'
              : 'Pemindaian frame menggunakan citra sampel bawaan.',
        };
        insertAnalysisRecord(record);
      }

      const response: ScanFrameResponse = {
        scannedAt: new Date().toISOString(),
        stage1: result.stage1,
        stage2: result.stage2,
        metrics: result.metrics,
        classification: result.classification,
        histograms: result.histograms,
        maskedPreviewDataUrl: result.maskedPreviewDataUrl,
        roi: result.roi,
        detections: result.detections,
        savedId,
      };
      res.json(response);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memindai frame.';
      res.status(400).json({ error: msg });
    }
  });

  // Full analysis endpoint (image -> 201 Created, video -> 202 Accepted job)
  app.post('/api/analyses', upload.single('file'), async (req, res) => {
    try {
      const preset = parsePreset(req.body?.preset, '360p');
      const lowThresh = parseIntClamped(req.body?.lowThresh, 35, 0, 254);
      const highThresh = parseIntClamped(req.body?.highThresh, 220, lowThresh + 1, 255);
      const lossyQuality = parseNullableQuality(req.body?.lossyQuality, 20);
      const useSample = req.body?.useSample === true || req.body?.useSample === 'true';

      if (!req.file && !useSample) {
        res.status(400).json({ error: 'Unggah file gambar/video atau pilih sampel bawaan.' });
        return;
      }

      if (req.file && isVideoUpload(req.file)) {
        const ffmpegOk = await checkFfmpegAvailable();
        if (!ffmpegOk) {
          res.status(503).json({
            error: 'FFmpeg tidak tersedia di server untuk ekstraksi frame video.',
          });
          return;
        }

        const jobId = `job_${crypto.randomUUID().slice(0, 12)}`;
        const ext = path.extname(req.file.originalname || '.mp4') || '.mp4';
        const tempVideoPath = path.join(os.tmpdir(), `${jobId}${ext}`);
        await fs.promises.writeFile(tempVideoPath, req.file.buffer);

        const now = new Date().toISOString();
        const job: VideoJobStatus = {
          jobId,
          status: 'queued',
          progressPct: 5,
          message: 'Video diterima. Menunggu ekstraksi frame...',
          createdAt: now,
          updatedAt: now,
        };
        upsertJobStatus(job);

        void processVideoJob(jobId, tempVideoPath, req.file.originalname || 'video.mp4', {
          preset,
          lowThresh,
          highThresh,
          lossyQuality,
        });

        res.status(202).json(job);
        return;
      }

      const imageBuffer = req.file ? req.file.buffer : readSampleBuffer();
      const sourceType = req.file ? 'image' : 'sample';
      const sourceFilename = req.file ? req.file.originalname || 'upload.jpg' : 'sampel-tomat.jpg';

      const roiEnabled =
        req.body?.roiEnabled === undefined
          ? true
          : req.body?.roiEnabled === true || req.body?.roiEnabled === 'true';
      const roiRadiusRatio = req.body?.roiRadiusRatio
        ? Math.max(0.35, Math.min(1, Number(req.body.roiRadiusRatio)))
        : 0.82;

      const out = await analyzeImageBuffer(imageBuffer, {
        preset,
        lowThresh,
        highThresh,
        lossyQuality,
        includeArtifacts: true,
        roiEnabled,
        roiRadiusRatio,
      });

      const id = `img_${crypto.randomUUID().slice(0, 12)}`;
      if (out.artifacts) {
        saveArtifactsToDisk(id, out.artifacts);
      }

      const record: AnalysisRecord = {
        id,
        createdAt: new Date().toISOString(),
        sourceType,
        sourceFilename,
        stage1: out.stage1,
        stage2: out.stage2,
        metrics: out.metrics,
        classification: out.classification,
        histograms: out.histograms,
        artifacts: {
          downscaled: `/api/artifacts/${id}/downscaled.webp`,
          masked: `/api/artifacts/${id}/masked.webp`,
          lossy: out.artifacts?.lossyWebp ? `/api/artifacts/${id}/lossy.webp` : null,
          yChannel: `/api/artifacts/${id}/y_channel.png`,
          cbChannel: `/api/artifacts/${id}/cb_channel.png`,
          crChannel: `/api/artifacts/${id}/cr_channel.png`,
        },
        roi: out.roi,
        detections: out.detections,
      };

      insertAnalysisRecord(record);
      res.status(201).json(record);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjalankan analisis.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/jobs/:jobId', (req, res) => {
    const job = getJobStatus(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'Job pemrosesan video tidak ditemukan.' });
      return;
    }
    res.json(job);
  });

  app.get('/api/analyses', (req, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const status = typeof req.query.status === 'string' ? req.query.status : '';
    const items = listAnalyses(search, status);
    res.json({ items });
  });

  app.get('/api/analyses/:id', (req, res) => {
    const record = getAnalysisById(req.params.id);
    if (!record) {
      res.status(404).json({ error: 'Rekaman analisis tidak ditemukan.' });
      return;
    }
    res.json(record);
  });

  app.delete('/api/analyses/:id', (req, res) => {
    const deleted = deleteAnalysisById(req.params.id);
    if (!deleted) {
      res.status(404).json({ error: 'Rekaman analisis tidak ditemukan.' });
      return;
    }
    res.json({ deleted: true, id: req.params.id });
  });

  app.post('/api/experiments', upload.single('file'), async (req, res) => {
    try {
      const lowThresh = parseIntClamped(req.body?.lowThresh, 35, 0, 254);
      const highThresh = parseIntClamped(req.body?.highThresh, 220, lowThresh + 1, 255);
      const useSample = !req.file || req.body?.useSample === 'true' || req.body?.useSample === true;

      let resolutions: ResolutionPreset[] = ['360p', '720p', 'original'];
      if (req.body?.resolutions) {
        const parsed = Array.isArray(req.body.resolutions)
          ? req.body.resolutions
          : JSON.parse(String(req.body.resolutions));
        const filtered = (parsed as unknown[])
          .map((item) => parsePreset(item, '360p'))
          .filter((v, i, arr) => arr.indexOf(v) === i);
        if (filtered.length > 0) resolutions = filtered;
      }

      let qualities: number[] = [10, 20, 40, 60, 85];
      if (req.body?.qualities) {
        const parsed = Array.isArray(req.body.qualities)
          ? req.body.qualities
          : JSON.parse(String(req.body.qualities));
        const filtered = (parsed as unknown[])
          .map((q) => parseIntClamped(q, 20, 1, 100))
          .filter((v, i, arr) => arr.indexOf(v) === i)
          .sort((a, b) => a - b);
        if (filtered.length > 0) qualities = filtered;
      }

      const imageBuffer = req.file && !useSample ? req.file.buffer : readSampleBuffer();
      const sourceFilename = req.file && !useSample ? req.file.originalname || 'upload.jpg' : 'sampel-tomat.jpg';

      const rows = await runExperimentMatrix(imageBuffer, {
        resolutions,
        qualities,
        lowThresh,
        highThresh,
      });

      const session: ExperimentSession = {
        id: `exp_${crypto.randomUUID().slice(0, 12)}`,
        createdAt: new Date().toISOString(),
        sourceFilename,
        lowThresh,
        highThresh,
        resolutions,
        qualities,
        rows,
      };

      insertExperimentSession(session);
      res.status(201).json(session);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menjalankan matriks eksperimen.';
      res.status(400).json({ error: msg });
    }
  });

  app.get('/api/experiments', (_req, res) => {
    const sessions = listExperimentSessions();
    res.json({ sessions });
  });

  app.get('/api/artifacts/:id/:file', (req, res) => {
    const filePath = resolveArtifactFilePath(req.params.id, req.params.file);
    if (!filePath) {
      res.status(404).json({ error: 'Artifact tidak ditemukan.' });
      return;
    }
    res.sendFile(filePath);
  });

  // Unused import check prevention (compute32BinHistograms used in pipeline)
  void compute32BinHistograms;

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return app;
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename);

if (isDirectRun) {
  createApp()
    .then((app) => {
      app.listen(PORT, '0.0.0.0', () => {
        console.log(`RIPEN server listening on http://0.0.0.0:${PORT}`);
      });
    })
    .catch((err) => {
      console.error('Failed to start RIPEN server:', err);
      process.exit(1);
    });
}
