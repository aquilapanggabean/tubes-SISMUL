import {
  DEFAULT_CIRCULAR_ROI,
  applyLuminanceMaskOnBuffers,
  classifyRipenessPrototype,
  compute32BinHistograms,
  computeChrominanceMseFromBuffers,
  computeTargetDimensions,
  detectCircularTomatoRegions,
  rgbaToRgbBuffer,
  rgbBufferToYCbCr,
  rgbToRgbaBuffer,
} from '../shared/ycbcrMath';
import type {
  AnalysisMetrics,
  CircularRoiConfig,
  ResolutionPreset,
  ScanFrameResponse,
} from '../types/api';

function rgbToDataUrl(rgb: Uint8Array, width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  const rgba = rgbToRgbaBuffer(rgb, width * height);
  ctx.putImageData(new ImageData(new Uint8ClampedArray(rgba), width, height), 0, 0);
  return canvas.toDataURL('image/webp', 0.88);
}

async function encodeJpegAndDecode(canvas: HTMLCanvasElement, quality: number) {
  const q = Math.max(0.05, Math.min(1, quality / 100));
  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/jpeg', q),
  );
  if (!blob) return null;

  const bmp = await createImageBitmap(blob);
  const out = document.createElement('canvas');
  out.width = bmp.width;
  out.height = bmp.height;
  const ctx = out.getContext('2d');
  if (!ctx) {
    bmp.close();
    return null;
  }
  ctx.drawImage(bmp, 0, 0);
  bmp.close();
  return ctx.getImageData(0, 0, out.width, out.height);
}

export async function scanFrameInBrowser(params: {
  frameBlob?: Blob;
  useSample?: boolean;
  sampleVariant?: 'single' | 'multi';
  preset: ResolutionPreset;
  lowThresh: number;
  highThresh: number;
  lossyQuality: number | null;
  roiEnabled?: boolean;
  roiRadiusRatio?: number;
}): Promise<ScanFrameResponse> {
  const tStart = performance.now();

  let blob = params.frameBlob;
  if (!blob) {
    const url =
      params.sampleVariant === 'multi' ? '/sampel-banyak-tomat.jpg' : '/sampel-tomat.jpg';
    const res = await fetch(url);
    blob = await res.blob();
  }

  // Stage 1: Downscaling
  const t1 = performance.now();
  const bmp = await createImageBitmap(blob);
  const dims = computeTargetDimensions(bmp.width, bmp.height, params.preset);

  const canvas = document.createElement('canvas');
  canvas.width = dims.outputWidth;
  canvas.height = dims.outputHeight;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, dims.outputWidth, dims.outputHeight);
  const inputWidth = bmp.width;
  const inputHeight = bmp.height;
  bmp.close();

  const width = dims.outputWidth;
  const height = dims.outputHeight;
  const pixelCount = width * height;
  const stage1Rgb = rgbaToRgbBuffer(ctx.getImageData(0, 0, width, height).data, pixelCount);
  const stage1Ms = Number((performance.now() - t1).toFixed(2));

  // Stage 2: Konversi YCbCr + Masking + Deteksi Elips Tomat
  const t2 = performance.now();
  const roi: CircularRoiConfig = {
    enabled: params.roiEnabled ?? DEFAULT_CIRCULAR_ROI.enabled,
    centerX: 0.5,
    centerY: 0.5,
    radiusRatio: params.roiRadiusRatio ?? DEFAULT_CIRCULAR_ROI.radiusRatio,
  };

  const { y, cb, cr } = rgbBufferToYCbCr(stage1Rgb, pixelCount);
  const masked = applyLuminanceMaskOnBuffers(
    stage1Rgb,
    y,
    cb,
    cr,
    params.lowThresh,
    params.highThresh,
    { width, height, roi },
  );
  const detections = detectCircularTomatoRegions(
    width,
    height,
    cb,
    cr,
    masked.validMask,
    roi,
    y,
  );
  const stage2Ms = Number((performance.now() - t2).toFixed(2));

  // Simulasi kompresi JPEG lossy & hitung MSE
  const tLossy = performance.now();
  let mseCb: number | null = null;
  let mseCr: number | null = null;
  let totalChromaMse: number | null = null;
  let meanCbLossy: number | null = null;
  let meanCrLossy: number | null = null;
  let mseStatus: AnalysisMetrics['mseStatus'] = 'unavailable_no_reference';
  let lossyCb: Uint8Array | null = null;
  let lossyCr: Uint8Array | null = null;

  if (params.lossyQuality !== null) {
    const lossyImg = await encodeJpegAndDecode(canvas, params.lossyQuality);
    if (lossyImg) {
      const lossyRgb = rgbaToRgbBuffer(lossyImg.data, pixelCount);
      const planes = rgbBufferToYCbCr(lossyRgb, pixelCount);
      lossyCb = planes.cb;
      lossyCr = planes.cr;
      const mse = computeChrominanceMseFromBuffers(cb, cr, lossyCb, lossyCr, masked.validMask);
      mseCb = mse.mseCb;
      mseCr = mse.mseCr;
      totalChromaMse = mse.totalChromaMse;
      meanCbLossy = mse.meanCbLossy;
      meanCrLossy = mse.meanCrLossy;
      mseStatus = mse.status;
    }
  }
  const lossyMs = Number((performance.now() - tLossy).toFixed(2));

  const tFeat = performance.now();
  const histograms = compute32BinHistograms(y, cb, cr, masked.validMask, lossyCb, lossyCr);
  const classification = classifyRipenessPrototype(masked.meanCr);
  const featureMs = Number((performance.now() - tFeat).toFixed(2));
  const totalMs = Number((performance.now() - tStart).toFixed(2));

  return {
    scannedAt: new Date().toISOString(),
    stage1: {
      preset: params.preset,
      inputWidth,
      inputHeight,
      outputWidth: width,
      outputHeight: height,
      upscaled: false,
      scaleFactor: dims.scaleFactor,
      interpolation: 'Canvas Area Downscaling',
    },
    stage2: {
      colorSpace: 'YCbCr (ITU-R BT.601 Full-Range)',
      lowThresh: params.lowThresh,
      highThresh: params.highThresh,
      totalPixels: masked.totalPixels,
      validPixels: masked.validPixels,
      shadowPixels: masked.shadowPixels,
      glarePixels: masked.glarePixels,
      validRatio: masked.validRatio,
    },
    metrics: {
      meanY: masked.meanY,
      meanCb: masked.meanCb,
      meanCr: masked.meanCr,
      meanCbLossy,
      meanCrLossy,
      lossyQuality: params.lossyQuality,
      mseCb,
      mseCr,
      totalChromaMse,
      mseStatus,
      accuracyStatus: 'unavailable_no_ground_truth',
      latencyMs: { stage1Ms, stage2Ms, lossyMs, featureMs, totalMs },
    },
    classification,
    histograms,
    maskedPreviewDataUrl: rgbToDataUrl(masked.maskedRgb, width, height),
    roi,
    detections,
  };
}
