import type {
  HistogramSet,
  PrototypeClassification,
  ResolutionPreset,
  RipenessStatus,
} from '../types/api.ts';

const PRESET_HEIGHTS: Record<ResolutionPreset, number | null> = {
  original: null,
  '1080p': 1080,
  '720p': 720,
  '360p': 360,
};

function clampByte(val: number): number {
  if (val <= 0) return 0;
  if (val >= 255) return 255;
  return Math.round(val);
}

/**
 * Stage 1 spatial downscaling rule: never upscale images smaller than target height.
 */
export function computeTargetDimensions(
  inputWidth: number,
  inputHeight: number,
  preset: ResolutionPreset,
): { outputWidth: number; outputHeight: number; upscaled: boolean; scaleFactor: number } {
  if (inputWidth <= 0 || inputHeight <= 0) {
    throw new Error('Input dimensions must be positive integers.');
  }

  const targetHeight = PRESET_HEIGHTS[preset];
  if (targetHeight === null || inputHeight <= targetHeight) {
    return {
      outputWidth: inputWidth,
      outputHeight: inputHeight,
      upscaled: false,
      scaleFactor: 1,
    };
  }

  const scaleFactor = targetHeight / inputHeight;
  const outputWidth = Math.max(1, Math.round(inputWidth * scaleFactor));
  return {
    outputWidth,
    outputHeight: targetHeight,
    upscaled: false,
    scaleFactor: Number(scaleFactor.toFixed(4)),
  };
}

/**
 * Convert raw RGB (3 bytes/px) buffer to Y, Cb, Cr planes using
 * ITU-R BT.601 full-range (0-255) matching OpenCV cv2.COLOR_BGR2YCrCb.
 */
export function rgbBufferToYCbCr(
  rgb: Uint8Array,
  pixelCount: number,
): { y: Uint8Array; cb: Uint8Array; cr: Uint8Array } {
  if (rgb.length < pixelCount * 3) {
    throw new Error('RGB buffer length is smaller than pixelCount * 3.');
  }

  const y = new Uint8Array(pixelCount);
  const cb = new Uint8Array(pixelCount);
  const cr = new Uint8Array(pixelCount);

  for (let i = 0; i < pixelCount; i++) {
    const idx = i * 3;
    const r = rgb[idx];
    const g = rgb[idx + 1];
    const b = rgb[idx + 2];

    const yVal = clampByte(0.299 * r + 0.587 * g + 0.114 * b);
    const crVal = clampByte((r - yVal) * 0.713 + 128);
    const cbVal = clampByte((b - yVal) * 0.564 + 128);

    y[i] = yVal;
    cb[i] = cbVal;
    cr[i] = crVal;
  }

  return { y, cb, cr };
}

/**
 * Convert RGBA (4 bytes/px from Canvas ImageData) directly to RGB (3 bytes/px).
 */
export function rgbaToRgbBuffer(rgba: Uint8ClampedArray | Uint8Array, pixelCount: number): Uint8Array {
  const rgb = new Uint8Array(pixelCount * 3);
  for (let i = 0; i < pixelCount; i++) {
    const s = i * 4;
    const d = i * 3;
    rgb[d] = rgba[s];
    rgb[d + 1] = rgba[s + 1];
    rgb[d + 2] = rgba[s + 2];
  }
  return rgb;
}

/**
 * Convert RGB (3 bytes/px) to RGBA (4 bytes/px for Canvas ImageData).
 */
export function rgbToRgbaBuffer(rgb: Uint8Array, pixelCount: number): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(pixelCount * 4);
  for (let i = 0; i < pixelCount; i++) {
    const s = i * 3;
    const d = i * 4;
    rgba[d] = rgb[s];
    rgba[d + 1] = rgb[s + 1];
    rgba[d + 2] = rgb[s + 2];
    rgba[d + 3] = 255;
  }
  return rgba;
}

/**
 * Stage 2 Luminance Masking: filters shadows (Y < lowThresh) and glare (Y > highThresh).
 */
export function applyLuminanceMaskOnBuffers(
  rgb: Uint8Array,
  y: Uint8Array,
  cb: Uint8Array,
  cr: Uint8Array,
  lowThresh = 35,
  highThresh = 220,
): {
  validMask: Uint8Array;
  totalPixels: number;
  validPixels: number;
  shadowPixels: number;
  glarePixels: number;
  validRatio: number;
  meanY: number | null;
  meanCb: number | null;
  meanCr: number | null;
  maskedRgb: Uint8Array;
} {
  if (lowThresh < 0 || highThresh > 255 || lowThresh >= highThresh) {
    throw new Error('Luminance thresholds must satisfy 0 <= lowThresh < highThresh <= 255.');
  }

  const totalPixels = y.length;
  const validMask = new Uint8Array(totalPixels);
  const maskedRgb = new Uint8Array(totalPixels * 3);

  let validPixels = 0;
  let shadowPixels = 0;
  let glarePixels = 0;
  let sumY = 0;
  let sumCb = 0;
  let sumCr = 0;

  for (let i = 0; i < totalPixels; i++) {
    const yVal = y[i];
    const idx = i * 3;

    if (yVal < lowThresh) {
      shadowPixels++;
      maskedRgb[idx] = 20;
      maskedRgb[idx + 1] = 32;
      maskedRgb[idx + 2] = 56;
    } else if (yVal > highThresh) {
      glarePixels++;
      maskedRgb[idx] = 250;
      maskedRgb[idx + 1] = 224;
      maskedRgb[idx + 2] = 130;
    } else {
      validMask[i] = 1;
      validPixels++;
      sumY += yVal;
      sumCb += cb[i];
      sumCr += cr[i];
      maskedRgb[idx] = rgb[idx];
      maskedRgb[idx + 1] = rgb[idx + 1];
      maskedRgb[idx + 2] = rgb[idx + 2];
    }
  }

  const validRatio = totalPixels > 0 ? Number((validPixels / totalPixels).toFixed(4)) : 0;

  return {
    validMask,
    totalPixels,
    validPixels,
    shadowPixels,
    glarePixels,
    validRatio,
    meanY: validPixels > 0 ? Number((sumY / validPixels).toFixed(2)) : null,
    meanCb: validPixels > 0 ? Number((sumCb / validPixels).toFixed(2)) : null,
    meanCr: validPixels > 0 ? Number((sumCr / validPixels).toFixed(2)) : null,
    maskedRgb,
  };
}

/**
 * Compute Cb and Cr MSE strictly over aligned valid pixels.
 */
export function computeChrominanceMseFromBuffers(
  origCb: Uint8Array,
  origCr: Uint8Array,
  lossyCb: Uint8Array,
  lossyCr: Uint8Array,
  validMask: Uint8Array,
): {
  mseCb: number | null;
  mseCr: number | null;
  totalChromaMse: number | null;
  meanCbLossy: number | null;
  meanCrLossy: number | null;
  status: 'computed' | 'unavailable_no_valid_pixels' | 'unavailable_no_reference';
} {
  if (
    origCb.length !== lossyCb.length ||
    origCr.length !== lossyCr.length ||
    origCb.length !== validMask.length
  ) {
    return {
      mseCb: null,
      mseCr: null,
      totalChromaMse: null,
      meanCbLossy: null,
      meanCrLossy: null,
      status: 'unavailable_no_reference',
    };
  }

  let count = 0;
  let sqErrCb = 0;
  let sqErrCr = 0;
  let sumCbLossy = 0;
  let sumCrLossy = 0;

  for (let i = 0; i < validMask.length; i++) {
    if (validMask[i] === 1) {
      count++;
      const diffCb = origCb[i] - lossyCb[i];
      const diffCr = origCr[i] - lossyCr[i];
      sqErrCb += diffCb * diffCb;
      sqErrCr += diffCr * diffCr;
      sumCbLossy += lossyCb[i];
      sumCrLossy += lossyCr[i];
    }
  }

  if (count === 0) {
    return {
      mseCb: null,
      mseCr: null,
      totalChromaMse: null,
      meanCbLossy: null,
      meanCrLossy: null,
      status: 'unavailable_no_valid_pixels',
    };
  }

  const mseCb = Number((sqErrCb / count).toFixed(4));
  const mseCr = Number((sqErrCr / count).toFixed(4));
  const totalChromaMse = Number(((mseCb + mseCr) / 2).toFixed(4));

  return {
    mseCb,
    mseCr,
    totalChromaMse,
    meanCbLossy: Number((sumCbLossy / count).toFixed(2)),
    meanCrLossy: Number((sumCrLossy / count).toFixed(2)),
    status: 'computed',
  };
}

/**
 * Compute 32-bin histograms (each bin covers 8 intensity levels: 0-7, ..., 248-255).
 */
export function compute32BinHistograms(
  y: Uint8Array,
  cb: Uint8Array,
  cr: Uint8Array,
  validMask: Uint8Array,
  cbLossy?: Uint8Array | null,
  crLossy?: Uint8Array | null,
): HistogramSet {
  const bins = Array.from({ length: 32 }, (_, idx) => idx);
  const binLabels = bins.map((idx) => `${idx * 8}-${idx * 8 + 7}`);

  const yOriginal = new Array<number>(32).fill(0);
  const cbOriginal = new Array<number>(32).fill(0);
  const crOriginal = new Array<number>(32).fill(0);
  const hasLossy = Boolean(
    cbLossy && crLossy && cbLossy.length === cb.length && crLossy.length === cr.length,
  );
  const cbLossyHist = hasLossy ? new Array<number>(32).fill(0) : null;
  const crLossyHist = hasLossy ? new Array<number>(32).fill(0) : null;

  for (let i = 0; i < y.length; i++) {
    const yBin = Math.min(31, y[i] >> 3);
    yOriginal[yBin]++;

    if (validMask[i] === 1) {
      const cbBin = Math.min(31, cb[i] >> 3);
      const crBin = Math.min(31, cr[i] >> 3);
      cbOriginal[cbBin]++;
      crOriginal[crBin]++;

      if (hasLossy && cbLossyHist && crLossyHist && cbLossy && crLossy) {
        cbLossyHist[Math.min(31, cbLossy[i] >> 3)]++;
        crLossyHist[Math.min(31, crLossy[i] >> 3)]++;
      }
    }
  }

  return {
    bins,
    binLabels,
    yOriginal,
    cbOriginal,
    crOriginal,
    cbLossy: cbLossyHist,
    crLossy: crLossyHist,
  };
}

/**
 * Prototype rule-based classification using mean_cr thresholds.
 */
export function classifyRipenessPrototype(meanCr: number | null): PrototypeClassification {
  const disclaimer =
    'Estimasi prototipe belum terkalibrasi (demo). Tidak menggantikan uji lab pasca-panen; klasifikasi menggunakan ambang batas aturan mean_cr.';

  if (meanCr === null || Number.isNaN(meanCr)) {
    return {
      status: 'Unavailable',
      method: 'Rule-Based Threshold (mean_cr, Prototype)',
      ruleApplied: 'Tidak ada piksel valid di dalam rentang luminansi',
      shelfLife: {
        estimatedDays: null,
        rangeLabel: 'Unavailable',
        isUncalibratedPrototype: true,
        disclaimer,
      },
    };
  }

  let status: RipenessStatus;
  let ruleApplied: string;
  let estimatedDays: number;
  let rangeLabel: string;

  if (meanCr >= 150) {
    status = 'Matang';
    ruleApplied = 'mean_cr >= 150';
    estimatedDays = 2;
    rangeLabel = '2–3 hari (Prototipe)';
  } else if (meanCr >= 132) {
    status = 'Mengkal';
    ruleApplied = '132 <= mean_cr < 150';
    estimatedDays = 6;
    rangeLabel = '5–7 hari (Prototipe)';
  } else {
    status = 'Mentah';
    ruleApplied = 'mean_cr < 132';
    estimatedDays = 12;
    rangeLabel = '10–14 hari (Prototipe)';
  }

  return {
    status,
    method: 'Rule-Based Threshold (mean_cr, Prototype)',
    ruleApplied,
    shelfLife: {
      estimatedDays,
      rangeLabel,
      isUncalibratedPrototype: true,
      disclaimer,
    },
  };
}

/**
 * Render Y, Cb, or Cr channel plane into an RGB visualization buffer.
 */
export function renderChannelPreviewRgb(
  plane: Uint8Array,
  channel: 'y' | 'cb' | 'cr',
): Uint8Array {
  const out = new Uint8Array(plane.length * 3);

  for (let i = 0; i < plane.length; i++) {
    const val = plane[i];
    const idx = i * 3;

    if (channel === 'y') {
      out[idx] = val;
      out[idx + 1] = val;
      out[idx + 2] = val;
    } else if (channel === 'cb') {
      const delta = val - 128;
      out[idx] = clampByte(128 - delta * 1.1);
      out[idx + 1] = clampByte(128 - Math.abs(delta) * 0.25);
      out[idx + 2] = clampByte(128 + delta * 1.1);
    } else {
      const delta = val - 128;
      out[idx] = clampByte(128 + delta * 1.15);
      out[idx + 1] = clampByte(128 - delta * 0.85);
      out[idx + 2] = clampByte(128 - Math.abs(delta) * 0.4);
    }
  }

  return out;
}
