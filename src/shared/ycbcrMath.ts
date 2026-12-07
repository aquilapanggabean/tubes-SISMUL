import type {
  CircularDetection,
  CircularRoiConfig,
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

export const DEFAULT_CIRCULAR_ROI: CircularRoiConfig = {
  enabled: true,
  centerX: 0.5,
  centerY: 0.5,
  radiusRatio: 0.82,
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
export function rgbaToRgbBuffer(
  rgba: Uint8ClampedArray | Uint8Array,
  pixelCount: number,
): Uint8Array {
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
 * Stage 2 Luminance Masking + optional Circular Background Boundary (ROI):
 * filters shadows (Y < lowThresh), glare (Y > highThresh), and pixels outside
 * the circular focus boundary when enabled.
 */
export function applyLuminanceMaskOnBuffers(
  rgb: Uint8Array,
  y: Uint8Array,
  cb: Uint8Array,
  cr: Uint8Array,
  lowThresh = 35,
  highThresh = 220,
  spatialContext?: {
    width: number;
    height: number;
    roi?: CircularRoiConfig;
  },
): {
  validMask: Uint8Array;
  totalPixels: number;
  validPixels: number;
  shadowPixels: number;
  glarePixels: number;
  outsideRoiPixels: number;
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

  const useRoi = Boolean(
    spatialContext &&
      spatialContext.width > 0 &&
      spatialContext.height > 0 &&
      spatialContext.roi?.enabled,
  );
  const width = spatialContext?.width ?? totalPixels;
  const height = spatialContext?.height ?? 1;
  const roiCx = (spatialContext?.roi?.centerX ?? 0.5) * width;
  const roiCy = (spatialContext?.roi?.centerY ?? 0.5) * height;
  const minDim = Math.min(width, height);
  const roiRadiusPx =
    Math.max(0.25, Math.min(1, spatialContext?.roi?.radiusRatio ?? 0.82)) * (minDim / 2);
  const roiRadiusSq = roiRadiusPx * roiRadiusPx;

  let validPixels = 0;
  let shadowPixels = 0;
  let glarePixels = 0;
  let outsideRoiPixels = 0;
  let sumY = 0;
  let sumCb = 0;
  let sumCr = 0;

  for (let i = 0; i < totalPixels; i++) {
    const yVal = y[i];
    const idx = i * 3;

    if (useRoi) {
      const px = i % width;
      const py = (i / width) | 0;
      const dx = px - roiCx;
      const dy = py - roiCy;
      if (dx * dx + dy * dy > roiRadiusSq) {
        outsideRoiPixels++;
        // Dim background outside the circular boundary so focus area stands out clearly
        maskedRgb[idx] = Math.round(rgb[idx] * 0.25);
        maskedRgb[idx + 1] = Math.round(rgb[idx + 1] * 0.25);
        maskedRgb[idx + 2] = Math.round(rgb[idx + 2] * 0.25);
        continue;
      }
    }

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

  const activeTotal = Math.max(1, totalPixels - outsideRoiPixels);
  const validRatio = totalPixels > 0 ? Number((validPixels / activeTotal).toFixed(4)) : 0;

  return {
    validMask,
    totalPixels,
    validPixels,
    shadowPixels,
    glarePixels,
    outsideRoiPixels,
    validRatio,
    meanY: validPixels > 0 ? Number((sumY / validPixels).toFixed(2)) : null,
    meanCb: validPixels > 0 ? Number((sumCb / validPixels).toFixed(2)) : null,
    meanCr: validPixels > 0 ? Number((sumCr / validPixels).toFixed(2)) : null,
    maskedRgb,
  };
}

/**
 * Detect circular tomato regions ("identifikasi bulat-bulat") inside the image,
 * separating ripe (Matang), turning (Mengkal), and unripe (Mentah) regions from neutral/wooden backgrounds.
 */
export function detectCircularTomatoRegions(
  width: number,
  height: number,
  cb: Uint8Array,
  cr: Uint8Array,
  validMask: Uint8Array,
  roi: CircularRoiConfig = DEFAULT_CIRCULAR_ROI,
): CircularDetection[] {
  if (width <= 0 || height <= 0 || cb.length !== width * height) {
    return [];
  }

  const gridCols = Math.min(48, Math.max(12, Math.round(width / 8)));
  const gridRows = Math.min(48, Math.max(12, Math.round(height / 8)));
  const cellClass = new Uint8Array(gridCols * gridRows); // 0 = background, 1 = Matang, 2 = Mengkal, 3 = Mentah
  const cellSumCr = new Float64Array(gridCols * gridRows);
  const cellSumCb = new Float64Array(gridCols * gridRows);
  const cellCount = new Uint32Array(gridCols * gridRows);

  for (let yPx = 0; yPx < height; yPx++) {
    const gr = Math.min(gridRows - 1, Math.floor((yPx * gridRows) / height));
    const rowOffset = yPx * width;
    for (let xPx = 0; xPx < width; xPx++) {
      const idx = rowOffset + xPx;
      if (validMask[idx] !== 1) continue;

      const crVal = cr[idx];
      const cbVal = cb[idx];
      const redExcess = crVal - 128;
      const yellowExcess = 128 - cbVal;

      // Foreground tomato chrominance rules vs neutral/wooden/bamboo table backgrounds:
      // Bamboo/wood is tan-yellow (yellowExcess > redExcess, Cr ~138-144).
      // 1) Ripe red tomato: strong red chrominance (Cr >= 152 and redExcess >= yellowExcess)
      // 2) Turning orange tomato: Cr >= 140, redExcess >= 14, and redExcess >= yellowExcess * 0.9
      // 3) Unripe green tomato: low Cr (<= 122) and low Cb (<= 124) with green saturation
      let kind = 0;
      if (crVal >= 152 && redExcess >= yellowExcess * 0.95) {
        kind = 1; // Matang
      } else if (crVal >= 140 && crVal < 152 && redExcess >= 14 && redExcess >= yellowExcess * 0.95) {
        kind = 2; // Mengkal
      } else if (crVal <= 122 && cbVal <= 124 && 128 - crVal + (128 - cbVal) >= 14) {
        kind = 3; // Mentah
      }

      if (kind !== 0) {
        const gc = Math.min(gridCols - 1, Math.floor((xPx * gridCols) / width));
        const cIdx = gr * gridCols + gc;
        cellSumCr[cIdx] += crVal;
        cellSumCb[cIdx] += cbVal;
        cellCount[cIdx]++;
      }
    }
  }

  const pixelsPerCell = Math.max(1, (width * height) / (gridCols * gridRows));
  const minCellFill = Math.max(1, Math.floor(pixelsPerCell * 0.25));

  for (let cIdx = 0; cIdx < cellClass.length; cIdx++) {
    if (cellCount[cIdx] < minCellFill) continue;
    const avgCr = cellSumCr[cIdx] / cellCount[cIdx];
    if (avgCr >= 150) {
      cellClass[cIdx] = 1;
    } else if (avgCr >= 132) {
      cellClass[cIdx] = 2;
    } else {
      cellClass[cIdx] = 3;
    }
  }

  // Group connected foreground cells (allowing Matang + Mengkal on the same tomato to merge, while keeping Mentah separate)
  const visited = new Uint8Array(gridCols * gridRows);
  const rawClusters: Array<{
    cxNorm: number;
    cyNorm: number;
    rNorm: number;
    meanCr: number;
    meanCb: number;
    pixelCount: number;
    status: RipenessStatus;
  }> = [];

  const sameGroup = (a: number, b: number) => {
    if (a === 0 || b === 0) return false;
    if (a === 3 || b === 3) return a === b;
    return true; // Merge adjacent Matang (1) & Mengkal (2) cells belonging to the same fruit
  };

  for (let r = 0; r < gridRows; r++) {
    for (let c = 0; c < gridCols; c++) {
      const startIdx = r * gridCols + c;
      const startKind = cellClass[startIdx];
      if (startKind === 0 || visited[startIdx]) continue;

      const queue: number[] = [startIdx];
      visited[startIdx] = 1;

      let totalPx = 0;
      let weightedX = 0;
      let weightedY = 0;
      let sumCr = 0;
      let sumCb = 0;
      let cellsInCluster = 0;

      while (queue.length > 0) {
        const curr = queue.pop()!;
        const crRow = Math.floor(curr / gridCols);
        const ccCol = curr % gridCols;
        const cnt = cellCount[curr];

        cellsInCluster++;
        totalPx += cnt;
        weightedX += (ccCol + 0.5) * cnt;
        weightedY += (crRow + 0.5) * cnt;
        sumCr += cellSumCr[curr];
        sumCb += cellSumCb[curr];

        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (dr === 0 && dc === 0) continue;
            const nr = crRow + dr;
            const nc = ccCol + dc;
            if (nr < 0 || nr >= gridRows || nc < 0 || nc >= gridCols) continue;
            const nIdx = nr * gridCols + nc;
            if (!visited[nIdx] && sameGroup(startKind, cellClass[nIdx])) {
              visited[nIdx] = 1;
              queue.push(nIdx);
            }
          }
        }
      }

      if (cellsInCluster >= 3 && totalPx > 0) {
        const cxNorm = weightedX / totalPx / gridCols;
        const cyNorm = weightedY / totalPx / gridRows;
        const areaFraction = cellsInCluster / (gridCols * gridRows);
        const rNorm = Math.max(0.08, Math.min(0.45, Math.sqrt(areaFraction / Math.PI) * 1.18));
        const meanCr = Number((sumCr / totalPx).toFixed(2));
        const meanCb = Number((sumCb / totalPx).toFixed(2));
        const status = classifyRipenessPrototype(meanCr).status;

        rawClusters.push({
          cxNorm: Number(cxNorm.toFixed(4)),
          cyNorm: Number(cyNorm.toFixed(4)),
          rNorm: Number(rNorm.toFixed(4)),
          meanCr,
          meanCb,
          pixelCount: totalPx,
          status,
        });
      }
    }
  }

  rawClusters.sort((a, b) => b.pixelCount - a.pixelCount);
  const largestCount = rawClusters[0]?.pixelCount ?? 0;
  const significantClusters = rawClusters.filter(
    (c, index) => index === 0 || c.pixelCount >= largestCount * 0.15,
  );
  const topClusters = significantClusters.slice(0, 5);

  // Fallback: if no distinct chrominance cluster was segmented but valid pixels exist,
  // place one circular marker centered on the ROI so user always gets a circular readout.
  if (topClusters.length === 0) {
    let validCnt = 0;
    let sumCr = 0;
    let sumCb = 0;
    for (let i = 0; i < validMask.length; i++) {
      if (validMask[i] === 1) {
        validCnt++;
        sumCr += cr[i];
        sumCb += cb[i];
      }
    }
    if (validCnt > 0) {
      const meanCr = Number((sumCr / validCnt).toFixed(2));
      const meanCb = Number((sumCb / validCnt).toFixed(2));
      const status = classifyRipenessPrototype(meanCr).status;
      topClusters.push({
        cxNorm: roi.centerX,
        cyNorm: roi.centerY,
        rNorm: Number((roi.radiusRatio * 0.42).toFixed(4)),
        meanCr,
        meanCb,
        pixelCount: validCnt,
        status,
      });
    }
  }

  return topClusters.map((c, idx) => {
    const humanDesc =
      c.status === 'Matang'
        ? 'Matang (Siap Konsumsi)'
        : c.status === 'Mengkal'
          ? 'Mengkal (Setengah Matang)'
          : c.status === 'Mentah'
            ? 'Mentah (Tahan Simpan)'
            : 'Tidak Terdeteksi';
    return {
      id: idx + 1,
      cx: c.cxNorm,
      cy: c.cyNorm,
      r: c.rNorm,
      meanCr: c.meanCr,
      meanCb: c.meanCb,
      pixelCount: c.pixelCount,
      status: c.status,
      summaryLabel: `Tomat #${idx + 1}: ${humanDesc}`,
    };
  });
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
