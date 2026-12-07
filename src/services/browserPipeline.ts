import {
  DEFAULT_CIRCULAR_ROI,
  applyLuminanceMaskOnBuffers,
  classifyRipenessPrototype,
  compute32BinHistograms,
  computeChrominanceMseFromBuffers,
  computeTargetDimensions,
  detectCircularTomatoRegions,
  renderChannelPreviewRgb,
  rgbaToRgbBuffer,
  rgbBufferToYCbCr,
  rgbToRgbaBuffer,
} from '../shared/ycbcrMath';
import type {
  AnalysisMetrics,
  AnalysisRecord,
  ArtifactUrls,
  CircularDetection,
  CircularRoiConfig,
  ExperimentRunRow,
  ExperimentSession,
  HistogramSet,
  InputSourceType,
  PrototypeClassification,
  ResolutionPreset,
  ScanFrameResponse,
  Stage1Metadata,
  Stage2Metadata,
  VideoFrameSummary,
} from '../types/api';
import { saveBrowserAnalysis, saveBrowserExperiment } from './browserStorage';

function createRandomId(prefix: string): string {
  const raw =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 12)
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  return `${prefix}_${raw}`;
}

async function blobToCanvas(
  blob: Blob,
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Tidak dapat membuat konteks Canvas 2D.');
  }
  ctx.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { canvas, width: canvas.width, height: canvas.height };
}

function rgbBufferToDataUrl(
  rgb: Uint8Array,
  width: number,
  height: number,
  mime: 'image/webp' | 'image/png' = 'image/webp',
): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const rgba = rgbToRgbaBuffer(rgb, width * height);
  const imgData = new ImageData(new Uint8ClampedArray(rgba), width, height);
  ctx.putImageData(imgData, 0, 0);
  return canvas.toDataURL(mime, 0.88);
}

async function canvasToJpegBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  const q = Math.max(0.01, Math.min(1, quality / 100));
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', q),
  );
  if (!blob) {
    throw new Error('Gagal melakukan encoding JPEG di browser.');
  }
  return blob;
}

export async function loadSampleBlobFromPublic(): Promise<Blob> {
  const res = await fetch('/sampel-tomat.jpg');
  if (!res.ok) {
    throw new Error('Gagal memuat sampel citra bawaan (/sampel-tomat.jpg).');
  }
  return res.blob();
}

interface BrowserPipelineResult {
  stage1: Stage1Metadata;
  stage2: Stage2Metadata;
  metrics: AnalysisMetrics;
  classification: PrototypeClassification;
  histograms: HistogramSet;
  maskedPreviewDataUrl: string;
  roi: CircularRoiConfig;
  detections: CircularDetection[];
  artifacts?: ArtifactUrls;
}

export async function analyzeBlobInBrowser(
  inputBlob: Blob,
  options: {
    preset?: ResolutionPreset;
    lowThresh?: number;
    highThresh?: number;
    lossyQuality?: number | null;
    includeArtifacts?: boolean;
    roiEnabled?: boolean;
    roiRadiusRatio?: number;
  } = {},
): Promise<BrowserPipelineResult> {
  const preset: ResolutionPreset = options.preset ?? '360p';
  const lowThresh = options.lowThresh ?? 35;
  const highThresh = options.highThresh ?? 220;
  const lossyQuality = options.lossyQuality === undefined ? 20 : options.lossyQuality;
  const includeArtifacts = options.includeArtifacts ?? true;

  const tStart = performance.now();

  // Stage 1: Decode & non-upscaling spatial downscaling on Canvas
  const tS1Start = performance.now();
  const bitmap = await createImageBitmap(inputBlob);
  const inputWidth = bitmap.width;
  const inputHeight = bitmap.height;
  const dims = computeTargetDimensions(inputWidth, inputHeight, preset);

  const stage1Canvas = document.createElement('canvas');
  stage1Canvas.width = dims.outputWidth;
  stage1Canvas.height = dims.outputHeight;
  const ctx = stage1Canvas.getContext('2d');
  if (!ctx) {
    bitmap.close();
    throw new Error('Tidak dapat membuat Canvas 2D untuk Stage 1.');
  }
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, dims.outputWidth, dims.outputHeight);
  bitmap.close();

  const width = dims.outputWidth;
  const height = dims.outputHeight;
  const pixelCount = width * height;
  const imageData = ctx.getImageData(0, 0, width, height);
  const stage1Rgb = rgbaToRgbBuffer(imageData.data, pixelCount);
  const stage1Ms = Number((performance.now() - tS1Start).toFixed(2));

  const stage1: Stage1Metadata = {
    preset,
    inputWidth,
    inputHeight,
    outputWidth: width,
    outputHeight: height,
    upscaled: false,
    scaleFactor: dims.scaleFactor,
    interpolation:
      width !== inputWidth || height !== inputHeight
        ? 'Canvas Bicubic/Area Downscaling (Non-Upscaling)'
        : 'Original (No Resize)',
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

  // Stage 2: RGB -> YCbCr (BT.601) & Luminance Masking + Circular Boundary
  const tS2Start = performance.now();
  const { y, cb, cr } = rgbBufferToYCbCr(stage1Rgb, pixelCount);
  const masked = applyLuminanceMaskOnBuffers(stage1Rgb, y, cb, cr, lowThresh, highThresh, {
    width,
    height,
    roi,
  });
  const detections = detectCircularTomatoRegions(width, height, cb, cr, masked.validMask, roi);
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

  // Lossy JPEG compression simulation via native browser encoder + Cb/Cr MSE
  const tLossyStart = performance.now();
  let lossyCb: Uint8Array | null = null;
  let lossyCr: Uint8Array | null = null;
  let lossyDataUrl: string | null = null;
  let mseCb: number | null = null;
  let mseCr: number | null = null;
  let totalChromaMse: number | null = null;
  let meanCbLossy: number | null = null;
  let meanCrLossy: number | null = null;
  let mseStatus: AnalysisMetrics['mseStatus'] = 'unavailable_no_reference';

  if (lossyQuality !== null) {
    const safeQuality = Math.max(1, Math.min(100, Math.round(lossyQuality)));
    const jpegBlob = await canvasToJpegBlob(stage1Canvas, safeQuality);
    const decoded = await blobToCanvas(jpegBlob);
    if (decoded.width === width && decoded.height === height) {
      const lCtx = decoded.canvas.getContext('2d');
      if (lCtx) {
        const lossyImgData = lCtx.getImageData(0, 0, width, height);
        const lossyRgb = rgbaToRgbBuffer(lossyImgData.data, pixelCount);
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

        if (includeArtifacts) {
          lossyDataUrl = decoded.canvas.toDataURL('image/webp', 0.9);
        }
      }
    }
  } else if (masked.validPixels === 0) {
    mseStatus = 'unavailable_no_valid_pixels';
  }
  const lossyMs = Number((performance.now() - tLossyStart).toFixed(2));

  // Feature extraction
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
    lossyQuality:
      lossyQuality === null ? null : Math.max(1, Math.min(100, Math.round(lossyQuality))),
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

  const maskedPreviewDataUrl = rgbBufferToDataUrl(masked.maskedRgb, width, height, 'image/webp');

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

  const artifacts: ArtifactUrls = {
    downscaled: stage1Canvas.toDataURL('image/webp', 0.88),
    masked: maskedPreviewDataUrl,
    lossy: lossyDataUrl,
    yChannel: rgbBufferToDataUrl(renderChannelPreviewRgb(y, 'y'), width, height, 'image/png'),
    cbChannel: rgbBufferToDataUrl(renderChannelPreviewRgb(cb, 'cb'), width, height, 'image/png'),
    crChannel: rgbBufferToDataUrl(renderChannelPreviewRgb(cr, 'cr'), width, height, 'image/png'),
  };

  return {
    stage1,
    stage2,
    metrics,
    classification,
    histograms,
    maskedPreviewDataUrl,
    roi,
    detections,
    artifacts,
  };
}

export async function scanFrameInBrowser(params: {
  frameBlob?: Blob;
  useSample?: boolean;
  preset: ResolutionPreset;
  lowThresh: number;
  highThresh: number;
  lossyQuality: number | null;
  save?: boolean;
  roiEnabled?: boolean;
  roiRadiusRatio?: number;
}): Promise<ScanFrameResponse> {
  const blob = params.frameBlob
    ? params.frameBlob
    : params.useSample
      ? await loadSampleBlobFromPublic()
      : null;

  if (!blob) {
    throw new Error('Frame kamera atau sampel tidak tersedia.');
  }

  const result = await analyzeBlobInBrowser(blob, {
    preset: params.preset,
    lowThresh: params.lowThresh,
    highThresh: params.highThresh,
    lossyQuality: params.lossyQuality,
    includeArtifacts: Boolean(params.save),
    roiEnabled: params.roiEnabled,
    roiRadiusRatio: params.roiRadiusRatio,
  });

  let savedId: string | undefined;
  if (params.save && result.artifacts) {
    savedId = createRandomId(params.useSample ? 'smp' : 'cam');
    const sourceType: InputSourceType = params.useSample ? 'sample' : 'camera';
    const record: AnalysisRecord = {
      id: savedId,
      createdAt: new Date().toISOString(),
      sourceType,
      sourceFilename: params.useSample ? 'sampel-tomat.jpg' : 'camera-frame.jpg',
      stage1: result.stage1,
      stage2: result.stage2,
      metrics: result.metrics,
      classification: result.classification,
      histograms: result.histograms,
      artifacts: result.artifacts,
      roi: result.roi,
      detections: result.detections,
      notes: 'Diproses langsung di browser (Mode Vercel/Lokal) dan disimpan di IndexedDB.',
    };
    await saveBrowserAnalysis(record);
  }

  return {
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
}

async function extractVideoFramesInBrowser(
  file: File,
  maxFrames = 6,
): Promise<Array<{ frameIndex: number; timestampSec: number; blob: Blob }>> {
  const url = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      video.onerror = () => reject(new Error('Gagal membaca metadata video di browser.'));
    });

    const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 2;
    const count = Math.max(1, maxFrames);
    const frames: Array<{ frameIndex: number; timestampSec: number; blob: Blob }> = [];

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth || 640;
    canvas.height = video.videoHeight || 360;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Gagal membuat canvas ekstraktor video.');

    for (let i = 0; i < count; i++) {
      const ts = Number((((i + 0.5) / count) * duration).toFixed(3));
      await new Promise<void>((resolve) => {
        const onSeeked = () => {
          video.removeEventListener('seeked', onSeeked);
          resolve();
        };
        video.addEventListener('seeked', onSeeked);
        video.currentTime = Math.min(duration, Math.max(0, ts));
      });
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png'),
      );
      if (blob) {
        frames.push({ frameIndex: i, timestampSec: ts, blob });
      }
    }

    if (frames.length === 0) {
      throw new Error('Tidak ada frame video yang berhasil diekstrak di browser.');
    }
    return frames;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function analyzeMediaInBrowser(params: {
  file?: File;
  useSample?: boolean;
  preset: ResolutionPreset;
  lowThresh: number;
  highThresh: number;
  lossyQuality: number | null;
  roiEnabled?: boolean;
  roiRadiusRatio?: number;
}): Promise<AnalysisRecord> {
  if (params.file && params.file.type.startsWith('video/')) {
    const frames = await extractVideoFramesInBrowser(params.file, 6);
    const frameResults: Array<{
      frameIndex: number;
      timestampSec: number;
      output: BrowserPipelineResult;
    }> = [];

    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const output = await analyzeBlobInBrowser(f.blob, {
        preset: params.preset,
        lowThresh: params.lowThresh,
        highThresh: params.highThresh,
        lossyQuality: params.lossyQuality,
        includeArtifacts: i === 0,
        roiEnabled: params.roiEnabled,
        roiRadiusRatio: params.roiRadiusRatio,
      });
      frameResults.push({ frameIndex: f.frameIndex, timestampSec: f.timestampSec, output });
    }

    const primary = frameResults[0].output;
    const videoFrames: VideoFrameSummary[] = frameResults.map((r) => ({
      frameIndex: r.frameIndex,
      timestampSec: r.timestampSec,
      meanCb: r.output.metrics.meanCb,
      meanCr: r.output.metrics.meanCr,
      mseCb: r.output.metrics.mseCb,
      mseCr: r.output.metrics.mseCr,
      totalChromaMse: r.output.metrics.totalChromaMse,
      validRatio: r.output.stage2.validRatio,
      status: r.output.classification.status,
      latencyMs: r.output.metrics.latencyMs.totalMs,
    }));

    const avg = (nums: Array<number | null>) => {
      const valid = nums.filter((v): v is number => v !== null);
      return valid.length > 0
        ? Number((valid.reduce((a, b) => a + b, 0) / valid.length).toFixed(2))
        : null;
    };

    const avgCr = avg(frameResults.map((r) => r.output.metrics.meanCr));
    const avgCb = avg(frameResults.map((r) => r.output.metrics.meanCb));
    const avgMse = avg(frameResults.map((r) => r.output.metrics.totalChromaMse));
    const totalLatency = Number(
      frameResults.reduce((acc, r) => acc + r.output.metrics.latencyMs.totalMs, 0).toFixed(2),
    );

    const record: AnalysisRecord = {
      id: createRandomId('vid'),
      createdAt: new Date().toISOString(),
      sourceType: 'video',
      sourceFilename: params.file.name || 'video.mp4',
      stage1: primary.stage1,
      stage2: primary.stage2,
      metrics: {
        ...primary.metrics,
        meanCb: avgCb,
        meanCr: avgCr,
        totalChromaMse: avgMse,
        latencyMs: { ...primary.metrics.latencyMs, totalMs: totalLatency },
      },
      classification: classifyRipenessPrototype(avgCr),
      histograms: primary.histograms,
      artifacts: primary.artifacts!,
      roi: primary.roi,
      detections: primary.detections,
      videoFrames,
      notes: `Sampling ${frameResults.length} frame video langsung di browser (Mode Vercel/Lokal).`,
    };

    await saveBrowserAnalysis(record);
    return record;
  }

  const blob = params.useSample ? await loadSampleBlobFromPublic() : params.file;
  if (!blob) {
    throw new Error('Pilih file gambar/video atau gunakan sampel bawaan.');
  }

  const out = await analyzeBlobInBrowser(blob, {
    preset: params.preset,
    lowThresh: params.lowThresh,
    highThresh: params.highThresh,
    lossyQuality: params.lossyQuality,
    includeArtifacts: true,
    roiEnabled: params.roiEnabled,
    roiRadiusRatio: params.roiRadiusRatio,
  });

  const record: AnalysisRecord = {
    id: createRandomId(params.useSample ? 'smp' : 'img'),
    createdAt: new Date().toISOString(),
    sourceType: params.useSample ? 'sample' : 'image',
    sourceFilename: params.useSample ? 'sampel-tomat.jpg' : params.file?.name || 'upload.jpg',
    stage1: out.stage1,
    stage2: out.stage2,
    metrics: out.metrics,
    classification: out.classification,
    histograms: out.histograms,
    artifacts: out.artifacts!,
    roi: out.roi,
    detections: out.detections,
    notes: 'Diproses di browser (Mode Vercel/Lokal) dan disimpan di IndexedDB.',
  };

  await saveBrowserAnalysis(record);
  return record;
}

export async function runExperimentInBrowser(params: {
  file?: File;
  useSample?: boolean;
  resolutions: ResolutionPreset[];
  qualities: number[];
  lowThresh: number;
  highThresh: number;
}): Promise<ExperimentSession> {
  const blob =
    params.file && !params.useSample ? params.file : await loadSampleBlobFromPublic();
  const sourceFilename =
    params.file && !params.useSample ? params.file.name || 'upload.jpg' : 'sampel-tomat.jpg';

  const rows: ExperimentRunRow[] = [];
  for (const preset of params.resolutions) {
    for (const quality of params.qualities) {
      const res = await analyzeBlobInBrowser(blob, {
        preset,
        lowThresh: params.lowThresh,
        highThresh: params.highThresh,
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

  const session: ExperimentSession = {
    id: createRandomId('exp'),
    createdAt: new Date().toISOString(),
    sourceFilename,
    lowThresh: params.lowThresh,
    highThresh: params.highThresh,
    resolutions: params.resolutions,
    qualities: params.qualities,
    rows,
  };

  await saveBrowserExperiment(session);
  return session;
}
