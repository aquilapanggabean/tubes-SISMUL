import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import multer from 'multer';
import { analyzeImageBuffer } from './server/pipeline.ts';
import type { ResolutionPreset, ScanFrameResponse } from './server/types.ts';

const PORT = Number(process.env.PORT || 3000);
const SAMPLE_SINGLE = path.resolve('public/sampel-tomat.jpg');
const SAMPLE_MULTI = path.resolve('public/sampel-banyak-tomat.jpg');
const PRESETS = new Set<ResolutionPreset>(['original', '1080p', '720p', '360p']);

function getSampleBuffer(variant: 'single' | 'multi'): Buffer {
  if (variant === 'multi' && fs.existsSync(SAMPLE_MULTI)) {
    return fs.readFileSync(SAMPLE_MULTI);
  }
  return fs.readFileSync(SAMPLE_SINGLE);
}

export async function createApp(): Promise<express.Express> {
  const app = express();
  app.use(express.json({ limit: '15mb' }));
  const upload = multer({ storage: multer.memoryStorage() });

  app.get('/api/health', (_req, res) => {
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      engine: 'Two-Stage YCbCr Pipeline',
    });
  });

  app.post('/api/scan-frame', upload.single('frame'), async (req, res) => {
    try {
      const rawPreset = req.body?.preset as ResolutionPreset;
      const preset: ResolutionPreset = PRESETS.has(rawPreset) ? rawPreset : '360p';
      const lowThresh = Number(req.body?.lowThresh ?? 35);
      const highThresh = Number(req.body?.highThresh ?? 220);
      const lossyQuality =
        req.body?.lossyQuality === 'null' || req.body?.lossyQuality === null
          ? null
          : Number(req.body?.lossyQuality ?? 20);
      const roiEnabled = req.body?.roiEnabled !== 'false' && req.body?.roiEnabled !== false;
      const roiRadiusRatio = Number(req.body?.roiRadiusRatio ?? 0.9);
      const variant = req.body?.sampleVariant === 'multi' ? 'multi' : 'single';

      const buffer = req.file ? req.file.buffer : getSampleBuffer(variant);

      const result = await analyzeImageBuffer(buffer, {
        preset,
        lowThresh,
        highThresh,
        lossyQuality,
        includeArtifacts: false,
        roiEnabled,
        roiRadiusRatio,
      });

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
      };
      res.json(response);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Gagal memproses gambar.',
      });
    }
  });

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve('dist');
    app.use(express.static(distDir));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) return next();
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
  createApp().then((app) => {
    app.listen(PORT, '0.0.0.0', () => {
      console.log(`Server berjalan di http://0.0.0.0:${PORT}`);
    });
  });
}
