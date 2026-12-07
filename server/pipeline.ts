import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { promisify } from 'node:util';
import sharp from 'sharp';
import type {
  AnalysisMetrics,
  CircularDetection,
  CircularRoiConfig,
  ExperimentRunRow,
  HistogramSet,
  PrototypeClassification,
  ResolutionPreset,
  Stage1Metadata,
  Stage2Metadata,
  VideoFrameSummary,
} from './types.ts';
import {
  DEFAULT_CIRCULAR_ROI,
  applyLuminanceMaskOnBuffers,
  classifyRipenessPrototype,
  compute32BinHistograms,
  computeChrominanceMseFromBuffers,
  computeTargetDimensions,
  detectCircularTomatoRegions,
  renderChannelPreviewRgb,
  rgbBufferToYCbCr,
} from './ycbcrMath.ts';

const execFileAsync = promisify(execFile);

export interface PipelineOptions {
  preset?: ResolutionPreset;
  lowThresh?: number;
  highThresh?: number;
  lossyQuality?: number | null;
  includeArtifacts?: boolean;
  roiRadiusRatio?: number;
  roiEnabled?: boolean;
}

export interface PipelineArtifacts {
  downscaledWebp: Buffer;
  maskedWebp: Buffer;
  lossyWebp: Buffer | null;
  yChannelPng: Buffer;
  cbChannelPng: Buffer;
  crChannelPng: Buffer;
}

export interface PipelineOutput {
  stage1: Stage1Metadata;
  stage2: Stage2Metadata;
  metrics: AnalysisMetrics;
  classification: PrototypeClassification;
  histograms: HistogramSet;
  maskedPreviewDataUrl: string;
  roi: CircularRoiConfig;
  detections: CircularDetection[];
  artifacts?: PipelineArtifacts;
}

export async function analyzeImageBuffer(
  inputBuffer: Buffer,
  options: PipelineOptions = {},
): Promise<PipelineOutput> {
  const preset: ResolutionPreset = options.preset ?? '360p';
  const lowThresh = options.lowThresh ?? 35;
  const highThresh = options.highThresh ?? 220;
  const lossyQuality = options.lossyQuality === undefined ? 20 : options.lossyQuality;
  const includeArtifacts = options.includeArtifacts ?? true;

  const tStart = performance.now();

  // Stage 1: Decode + non-upscaling spatial downscaling
  const tS1Start = performance.now();
  const baseImage = sharp(inputBuffer).rotate();
  const meta = await baseImage.metadata();
  if (!meta.width || !meta.height) {
    throw new Error('Tidak dapat membaca dimensi citra input.');
  }

  const dims = computeTargetDimensions(meta.width, meta.height, preset);
  const needsResize = dims.outputWidth !== meta.width || dims.outputHeight !== meta.height;

  const resizedPipeline = needsResize
    ? sharp(inputBuffer)
        .rotate()
        .resize(dims.outputWidth, dims.outputHeight, {
          kernel: sharp.kernel.lanczos3,
          fit: 'fill',
        })
    : sharp(inputBuffer).rotate();

  const { data: stage1Rgb, info: stage1Info } = await resizedPipeline
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const width = stage1Info.width;
  const height = stage1Info.height;
  const pixelCount = width * height;
  const stage1Ms = Number((performance.now() - tS1Start).toFixed(2));

  const stage1: Stage1Metadata = {
    preset,
    inputWidth: meta.width,
    inputHeight: meta.height,
    outputWidth: width,
    outputHeight: height,
    upscaled: false,
    scaleFactor: dims.scaleFactor,
    interpolation: needsResize ? 'Lanczos/Area Downscaling (Non-Upscaling)' : 'Original (No Resize)',
  };

  const roi: CircularRoiConfig = {
    enabled: options.roiEnabled ?? DEFAULT_CIRCULAR_ROI.enabled,
    centerX: DEFAULT_CIRCULAR_ROI.centerX,
    centerY: DEFAULT_CIRCULAR_ROI.centerY,
    radiusRatio:
      options.roiRadiusRatio !== undefined
        ? Math.max(0.35, Math.min(1, options.roiRadiusRatio))
        : DEFAULT_CIRCULAR_ROI.radiusRatio,
  };

  // Stage 2: RGB -> YCbCr (ITU-R BT.601) + Luminance Masking + Circular Boundary
  const tS2Start = performance.now();
  const { y, cb, cr } = rgbBufferToYCbCr(stage1Rgb, pixelCount);
  const masked = applyLuminanceMaskOnBuffers(stage1Rgb, y, cb, cr, lowThresh, highThresh, {
    width,
    height,
    roi,
  });
  const detections = detectCircularTomatoRegions(
    width,
    height,
    cb,
    cr,
    masked.validMask,
    roi,
    y,
  );
  const stage2Ms = Number((performance.now() - tS2Start).toFixed(2));

  const stage2: Stage2Metadata = {
    colorSpace: 'YCbCr (ITU-R BT.601 Full-Range)',
    lowThresh,
    highThresh,
    totalPixels: masked.totalPixels,
    validPixels: masked.validPixels,
    shadowPixels: masked.shadowPixels,
    glarePixels: masked.glarePixels,
    validRatio: masked.validRatio,
  };

  // Lossy JPEG compression simulation + aligned Cb/Cr MSE
  const tLossyStart = performance.now();
  let lossyCb: Uint8Array | null = null;
  let lossyCr: Uint8Array | null = null;
  let lossyJpegBuf: Buffer | null = null;
  let mseCb: number | null = null;
  let mseCr: number | null = null;
  let totalChromaMse: number | null = null;
  let meanCbLossy: number | null = null;
  let meanCrLossy: number | null = null;
  let mseStatus: AnalysisMetrics['mseStatus'] = 'unavailable_no_reference';

  if (lossyQuality !== null) {
    const safeQuality = Math.max(1, Math.min(100, Math.round(lossyQuality)));
    lossyJpegBuf = await sharp(stage1Rgb, { raw: { width, height, channels: 3 } })
      .jpeg({ quality: safeQuality, chromaSubsampling: '4:2:0' })
      .toBuffer();

    const { data: lossyRgb, info: lossyInfo } = await sharp(lossyJpegBuf)
      .removeAlpha()
      .raw()
      .toBuffer({ resolveWithObject: true });

    if (lossyInfo.width === width && lossyInfo.height === height) {
      const lossyPlanes = rgbBufferToYCbCr(lossyRgb, pixelCount);
      lossyCb = lossyPlanes.cb;
      lossyCr = lossyPlanes.cr;
      const mseResult = computeChrominanceMseFromBuffers(
        cb,
        cr,
        lossyCb,
        lossyCr,
        masked.validMask,
      );
      mseCb = mseResult.mseCb;
      mseCr = mseResult.mseCr;
      totalChromaMse = mseResult.totalChromaMse;
      meanCbLossy = mseResult.meanCbLossy;
      meanCrLossy = mseResult.meanCrLossy;
      mseStatus = mseResult.status;
    }
  } else if (masked.validPixels === 0) {
    mseStatus = 'unavailable_no_valid_pixels';
  }

  const lossyMs = Number((performance.now() - tLossyStart).toFixed(2));

  // Feature extraction: 32-bin histograms & prototype rule-based classification
  const tFeatStart = performance.now();
  const histograms = compute32BinHistograms(y, cb, cr, masked.validMask, lossyCb, lossyCr);
  const classification = classifyRipenessPrototype(masked.meanCr);
  const featureMs = Number((performance.now() - tFeatStart).toFixed(2));

  const totalMs = Number((performance.now() - tStart).toFixed(2));

  const metrics: AnalysisMetrics = {
    meanY: masked.meanY,
    meanCb: masked.meanCb,
    meanCr: masked.meanCr,
    meanCbLossy,
    meanCrLossy,
    lossyQuality: lossyQuality === null ? null : Math.max(1, Math.min(100, Math.round(lossyQuality))),
    mseCb,
    mseCr,
    totalChromaMse,
    mseStatus,
    accuracyStatus: 'unavailable_no_ground_truth',
    latencyMs: {
      stage1Ms,
      stage2Ms,
      lossyMs,
      featureMs,
      totalMs,
    },
  };

  // Generate masked preview buffer (used for both fast live scan data URL and stored artifact)
  const maskedWebp = await sharp(masked.maskedRgb, { raw: { width, height, channels: 3 } })
    .webp({ quality: 82 })
    .toBuffer();

  const maskedPreviewDataUrl = `data:image/webp;base64,${maskedWebp.toString('base64')}`;

  if (!includeArtifacts) {
    return {
      stage1,
      stage2,
      metrics,
      classification,
      histograms,
      maskedPreviewDataUrl,
      roi,
      detections,
    };
  }

  const [downscaledWebp, lossyWebp, yChannelPng, cbChannelPng, crChannelPng] = await Promise.all([
    sharp(stage1Rgb, { raw: { width, height, channels: 3 } }).webp({ quality: 88 }).toBuffer(),
    lossyJpegBuf
      ? sharp(lossyJpegBuf).webp({ quality: 92 }).toBuffer()
      : Promise.resolve(null),
    sharp(renderChannelPreviewRgb(y, 'y'), { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer(),
    sharp(renderChannelPreviewRgb(cb, 'cb'), { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer(),
    sharp(renderChannelPreviewRgb(cr, 'cr'), { raw: { width, height, channels: 3 } })
      .png()
      .toBuffer(),
  ]);

  return {
    stage1,
    stage2,
    metrics,
    classification,
    histograms,
    maskedPreviewDataUrl,
    roi,
    detections,
    artifacts: {
      downscaledWebp,
      maskedWebp,
      lossyWebp,
      yChannelPng,
      cbChannelPng,
      crChannelPng,
    },
  };
}

export async function checkFfmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 3000 });
    return true;
  } catch {
    return false;
  }
}

export async function extractVideoFramesFfmpeg(
  videoPath: string,
  maxFrames = 6,
): Promise<Array<{ frameIndex: number; timestampSec: number; buffer: Buffer }>> {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ripen-vid-'));
  try {
    let durationSec = 0;
    try {
      const { stdout } = await execFileAsync(
        'ffprobe',
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=noprint_wrappers=1:nokey=1',
          videoPath,
        ],
        { timeout: 10000 },
      );
      const parsed = parseFloat(stdout.trim());
      if (Number.isFinite(parsed) && parsed > 0) {
        durationSec = parsed;
      }
    } catch {
      durationSec = 0;
    }

    const frames: Array<{ frameIndex: number; timestampSec: number; buffer: Buffer }> = [];

    if (durationSec > 0.2) {
      const count = Math.max(1, maxFrames);
      for (let idx = 0; idx < count; idx++) {
        const ts = Number((((idx + 0.5) / count) * durationSec).toFixed(3));
        const outPath = path.join(tempDir, `frame_${idx}.png`);
        try {
          await execFileAsync(
            'ffmpeg',
            ['-y', '-ss', String(ts), '-i', videoPath, '-frames:v', '1', outPath],
            { timeout: 15000 },
          );
          const buf = await fs.readFile(outPath);
          frames.push({ frameIndex: idx, timestampSec: ts, buffer: buf });
        } catch {
          // Skip unreadable tail frame
        }
      }
    }

    // Fallback if duration was unknown (e.g. WebM stream without duration header)
    if (frames.length === 0) {
      const outPattern = path.join(tempDir, 'seq_%03d.png');
      await execFileAsync(
        'ffmpeg',
        ['-y', '-i', videoPath, '-vf', 'fps=1', '-frames:v', String(maxFrames), outPattern],
        { timeout: 25000 },
      );
      const files = (await fs.readdir(tempDir))
        .filter((name) => name.startsWith('seq_') && name.endsWith('.png'))
        .sort();
      for (let i = 0; i < files.length && i < maxFrames; i++) {
        const buf = await fs.readFile(path.join(tempDir, files[i]));
        frames.push({ frameIndex: i, timestampSec: i, buffer: buf });
      }
    }

    if (frames.length === 0) {
      throw new Error('Tidak ada frame video yang berhasil diekstrak.');
    }

    return frames;
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function runExperimentMatrix(
  inputBuffer: Buffer,
  options: {
    resolutions: ResolutionPreset[];
    qualities: number[];
    lowThresh: number;
    highThresh: number;
  },
): Promise<ExperimentRunRow[]> {
  const rows: ExperimentRunRow[] = [];

  for (const preset of options.resolutions) {
    for (const quality of options.qualities) {
      const res = await analyzeImageBuffer(inputBuffer, {
        preset,
        lowThresh: options.lowThresh,
        highThresh: options.highThresh,
        lossyQuality: quality,
        includeArtifacts: false,
      });

      const baselineStatus = res.classification.status;
      const lossyClassification = classifyRipenessPrototype(res.metrics.meanCrLossy);

      rows.push({
        preset,
        outputWidth: res.stage1.outputWidth,
        outputHeight: res.stage1.outputHeight,
        lossyQuality: res.metrics.lossyQuality ?? quality,
        meanCb: res.metrics.meanCb,
        meanCr: res.metrics.meanCr,
        meanCbLossy: res.metrics.meanCbLossy,
        meanCrLossy: res.metrics.meanCrLossy,
        mseCb: res.metrics.mseCb,
        mseCr: res.metrics.mseCr,
        totalChromaMse: res.metrics.totalChromaMse,
        validRatio: res.stage2.validRatio,
        status: lossyClassification.status,
        baselineStatus,
        statusChanged:
          baselineStatus !== 'Unavailable' &&
          lossyClassification.status !== 'Unavailable' &&
          baselineStatus !== lossyClassification.status,
        latencyTotalMs: res.metrics.latencyMs.totalMs,
      });
    }
  }

  return rows;
}

export function aggregateVideoFrameMetrics(
  frameResults: Array<{
    frameIndex: number;
    timestampSec: number;
    output: PipelineOutput;
  }>,
): VideoFrameSummary[] {
  return frameResults.map(({ frameIndex, timestampSec, output }) => ({
    frameIndex,
    timestampSec,
    meanCb: output.metrics.meanCb,
    meanCr: output.metrics.meanCr,
    mseCb: output.metrics.mseCb,
    mseCr: output.metrics.mseCr,
    totalChromaMse: output.metrics.totalChromaMse,
    validRatio: output.stage2.validRatio,
    status: output.classification.status,
    latencyMs: output.metrics.latencyMs.totalMs,
  }));
}
