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
  radiusRatio: 0.9,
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
  * the circular/oval focus boundary when enabled.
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
  const ratio = Math.max(0.25, Math.min(1, spatialContext?.roi?.radiusRatio ?? 0.9));
  const rx = Math.max(1, (width / 2) * ratio);
  const ry = Math.max(1, (height / 2) * ratio);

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
      const ndx = (px - roiCx) / rx;
      const ndy = (py - roiCy) / ry;
      if (ndx * ndx + ndy * ndy > 1) {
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
  * Detect circular tomato regions ("identifikasi bulat-bulat") inside the image.
  * Supports both:
  * - Single / few isolated tomatoes (via grid connected-component circle fitting), and
  * - Dense multi-tomato baskets/clusters (via interior calyx + spherical dome peak detection)
  * while separating ripe (Matang), turning (Mengkal), and unripe (Mentah) tomatoes from background.
  */
export function detectCircularTomatoRegions(
  width: number,
  height: number,
  cb: Uint8Array,
  cr: Uint8Array,
  validMask: Uint8Array,
  roi: CircularRoiConfig = DEFAULT_CIRCULAR_ROI,
  y?: Uint8Array,
): CircularDetection[] {
  if (width <= 0 || height <= 0 || cb.length !== width * height) {
    return [];
  }

  const totalPxCount = width * height;
  // 0 = background, 1 = red/orange tomato (Matang/Mengkal), 2 = green/yellow-green unripe tomato (Mentah)
  const rawClass = new Uint8Array(totalPxCount);

  for (let i = 0; i < totalPxCount; i++) {
    if (validMask[i] !== 1) continue;
    const crVal = cr[i];
    const cbVal = cb[i];
    const yVal = y ? y[i] : 140;
    const redExcess = crVal - 128;
    const yellowExcess = 128 - cbVal;

    if (crVal >= 148 && redExcess >= 20 && redExcess >= yellowExcess * 0.62) {
      rawClass[i] = 1;
    } else if (crVal >= 140 && crVal < 148 && redExcess >= 14 && redExcess >= yellowExcess * 0.95) {
      rawClass[i] = 1;
    } else if (
      crVal <= 145 &&
      cbVal <= 106 &&
      yellowExcess >= 20 &&
      yellowExcess >= Math.max(0, redExcess) * 1.8 &&
      yVal >= 70
    ) {
      rawClass[i] = 2;
    } else if (crVal <= 124 && cbVal <= 124 && 128 - crVal + yellowExcess >= 14) {
      rawClass[i] = 2;
    }
  }

  // Build 2D integral images for fast multi-scale circular window evaluation
  const stride = width + 1;
  const intY = new Float64Array(stride * (height + 1));
  const intCr = new Float64Array(stride * (height + 1));
  const intFg1 = new Int32Array(stride * (height + 1));
  const intFg2 = new Int32Array(stride * (height + 1));

  for (let py = 0; py < height; py++) {
    let sy = 0;
    let scr = 0;
    let s1 = 0;
    let s2 = 0;
    const rowOff = py * width;
    const nextRowInt = (py + 1) * stride;
    const prevRowInt = py * stride;
    for (let px = 0; px < width; px++) {
      const i = rowOff + px;
      sy += y ? y[i] : 140;
      scr += cr[i];
      if (rawClass[i] === 1) s1++;
      else if (rawClass[i] === 2) s2++;
      const idx = nextRowInt + px + 1;
      const pIdx = prevRowInt + px + 1;
      intY[idx] = intY[pIdx] + sy;
      intCr[idx] = intCr[pIdx] + scr;
      intFg1[idx] = intFg1[pIdx] + s1;
      intFg2[idx] = intFg2[pIdx] + s2;
    }
  }

  const boxSum = (
    arr: Float64Array | Int32Array,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): number => {
    const cx0 = Math.max(0, Math.min(width, x0));
    const cy0 = Math.max(0, Math.min(height, y0));
    const cx1 = Math.max(0, Math.min(width, x1));
    const cy1 = Math.max(0, Math.min(height, y1));
    if (cx1 <= cx0 || cy1 <= cy0) return 0;
    return (
      arr[cy1 * stride + cx1] -
      arr[cy0 * stride + cx1] -
      arr[cy1 * stride + cx0] +
      arr[cy0 * stride + cx0]
    );
  };

  const minDim = Math.min(width, height);
  const rCore = Math.max(3, Math.round(minDim * 0.02));
  const rRing = Math.max(9, Math.round(minDim * 0.06));
  const rOuter = Math.max(13, Math.round(minDim * 0.088));

  const interiorCalyxScore = new Float32Array(totalPxCount);
  const multiTomatoScore = new Float32Array(totalPxCount);

  for (let py = rRing; py < height - rRing; py++) {
    const rowOff = py * width;
    for (let px = rRing; px < width - rRing; px++) {
      const aCore = (2 * rCore + 1) * (2 * rCore + 1);
      const aRing = (2 * rRing + 1) * (2 * rRing + 1);
      const fg1Core =
        boxSum(intFg1, px - rCore, py - rCore, px + rCore + 1, py + rCore + 1) / aCore;
      const fg1Ring =
        boxSum(intFg1, px - rRing, py - rRing, px + rRing + 1, py + rRing + 1) / aRing;
      const fg2Ring =
        boxSum(intFg2, px - rRing, py - rRing, px + rRing + 1, py + rRing + 1) / aRing;
      const crCore =
        boxSum(intCr, px - rCore, py - rCore, px + rCore + 1, py + rCore + 1) / aCore;
      const crRing =
        boxSum(intCr, px - rRing, py - rRing, px + rRing + 1, py + rRing + 1) / aRing;
      const yCore =
        boxSum(intY, px - rCore, py - rCore, px + rCore + 1, py + rCore + 1) / aCore;
      const yRing =
        boxSum(intY, px - rRing, py - rRing, px + rRing + 1, py + rRing + 1) / aRing;

      const x0 = Math.max(0, px - rOuter);
      const y0 = Math.max(0, py - rOuter);
      const x1 = Math.min(width, px + rOuter + 1);
      const y1 = Math.min(height, py + rOuter + 1);
      const aOut = (x1 - x0) * (y1 - y0);
      const yOut = boxSum(intY, x0, y0, x1, y1) / aOut;

      // Check that point is surrounded on at least 3 of 4 cardinal sides so outer edges against background are rejected
      const cardinalSides =
        (rawClass[rowOff + (px - rRing)] > 0 ? 1 : 0) +
        (rawClass[rowOff + (px + rRing)] > 0 ? 1 : 0) +
        (rawClass[(py - rRing) * width + px] > 0 ? 1 : 0) +
        (rawClass[(py + rRing) * width + px] > 0 ? 1 : 0);

      let cScore = 0;
      if (cardinalSides >= 3 && fg1Ring > 0.4 && crRing - crCore > 12 && fg1Core < 0.65) {
        cScore = (crRing - crCore) * 1.6 + fg1Ring * 25;
        interiorCalyxScore[rowOff + px] = cScore;
      }

      let combined = cScore;
      if (fg1Ring > 0.32 && crRing - crCore > 8 && fg1Core < 0.78) {
        const redHub = (crRing - crCore) * 1.6 + fg1Ring * 26;
        if (redHub > combined) combined = redHub;
      } else if (fg2Ring > 0.34 && yRing - yCore > 6) {
        const greenHub = (yRing - yCore) * 1.5 + fg2Ring * 25;
        if (greenHub > combined) combined = greenHub;
      }

      const fgTotal = fg1Ring + fg2Ring;
      if (fgTotal > 0.52) {
        const dome = fgTotal * 20 + Math.max(0, yRing - yOut) * 1.5;
        if (dome > combined) combined = dome;
      }
      multiTomatoScore[rowOff + px] = combined;
    }
  }

  // Count distinct interior calyxes to determine whether this is a multi-tomato basket/cluster
  const winC = Math.max(6, Math.round(minDim * 0.045));
  const calyxPeaks: Array<{ px: number; py: number; s: number }> = [];
  for (let py = winC; py < height - winC; py += 2) {
    for (let px = winC; px < width - winC; px += 2) {
      const s = interiorCalyxScore[py * width + px];
      if (s < 34) continue;
      let isMax = true;
      for (let dy = -winC; dy <= winC && isMax; dy++) {
        for (let dx = -winC; dx <= winC; dx++) {
          if (interiorCalyxScore[(py + dy) * width + (px + dx)] > s) {
            isMax = false;
            break;
          }
        }
      }
      if (isMax) calyxPeaks.push({ px, py, s });
    }
  }
  calyxPeaks.sort((a, b) => b.s - a.s);
  const distinctInteriorCalyxes: Array<{ px: number; py: number; s: number }> = [];
  for (const c of calyxPeaks) {
    if (
      !distinctInteriorCalyxes.some((d) => Math.hypot(c.px - d.px, c.py - d.py) < minDim * 0.11)
    ) {
      distinctInteriorCalyxes.push(c);
    }
  }

  const rawClusters: Array<{
    cxNorm: number;
    cyNorm: number;
    rNorm: number;
    meanCr: number;
    meanCb: number;
    pixelCount: number;
    status: RipenessStatus;
  }> = [];

  if (distinctInteriorCalyxes.length >= 3) {
    // Dense multi-tomato basket/cluster mode: locate every individual tomato via peak detection + NMS
    const win = Math.max(5, Math.round(minDim * 0.035));
    const minSep = Math.max(11, Math.round(minDim * 0.082));
    const candidates: Array<{ px: number; py: number; s: number }> = [];
    const marginY = Math.max(win, Math.round(height * 0.08));
    const marginX = Math.max(win, Math.round(width * 0.06));

    for (let py = marginY; py < height - marginY; py += 2) {
      for (let px = marginX; px < width - marginX; px += 2) {
        const s = multiTomatoScore[py * width + px];
        if (s < 17) continue;
        let isMax = true;
        for (let dy = -win; dy <= win && isMax; dy++) {
          for (let dx = -win; dx <= win; dx++) {
            if (multiTomatoScore[(py + dy) * width + (px + dx)] > s) {
              isMax = false;
              break;
            }
          }
        }
        if (isMax) candidates.push({ px, py, s });
      }
    }

    candidates.sort((a, b) => b.s - a.s);
    const picked: Array<{ px: number; py: number; s: number }> = [];
    for (const cand of candidates) {
      if (!picked.some((p) => Math.hypot(cand.px - p.px, cand.py - p.py) < minSep)) {
        picked.push(cand);
      }
      if (picked.length >= 26) break;
    }

    const rInnerExclude = Math.max(3, Math.round(minDim * 0.024));
    const rSample = Math.max(9, Math.round(minDim * 0.068));
    const rNormFixed = Number(
      Math.max(0.064, Math.min(0.09, (minSep * 0.84) / minDim)).toFixed(4),
    );

    for (const p of picked) {
      let sumCr = 0;
      let sumCb = 0;
      let cnt = 0;
      let cntRed = 0;
      let cntGreen = 0;

      for (let dy = -rSample; dy <= rSample; dy++) {
        for (let dx = -rSample; dx <= rSample; dx++) {
          const distSq = dx * dx + dy * dy;
          // Exclude central calyx leaf core so green stems on red/orange tomatoes do not skew fruit skin color
          if (distSq > rSample * rSample || distSq < rInnerExclude * rInnerExclude) continue;
          const x = p.px + dx;
          const yy = p.py + dy;
          if (x < 0 || x >= width || yy < 0 || yy >= height) continue;
          const idx = yy * width + x;
          if (rawClass[idx] > 0) {
            sumCr += cr[idx];
            sumCb += cb[idx];
            cnt++;
            if (rawClass[idx] === 1) cntRed++;
            else if (rawClass[idx] === 2) cntGreen++;
          }
        }
      }

      if (cnt < Math.max(6, Math.floor(rSample * rSample * 0.25))) continue;

      const meanCr = Number((sumCr / cnt).toFixed(2));
      const meanCb = Number((sumCb / cnt).toFixed(2));
      const redEx = meanCr - 128;
      const yelEx = 128 - meanCb;

      let status: RipenessStatus;
      if (cntGreen > cntRed * 1.25 || meanCr < 146 || yelEx > redEx * 1.75) {
        status = 'Mentah';
      } else if (meanCr >= 170 && redEx >= yelEx * 0.95) {
        status = 'Matang';
      } else {
        status = 'Mengkal';
      }

      rawClusters.push({
        cxNorm: Number((p.px / width).toFixed(4)),
        cyNorm: Number((p.py / height).toFixed(4)),
        rNorm: rNormFixed,
        meanCr,
        meanCb,
        pixelCount: cnt,
        status,
      });
    }

    // Sort multi-tomato detections top-to-bottom, left-to-right for natural reading order (#1, #2, ...)
    rawClusters.sort((a, b) => {
      const rowA = Math.round(a.cyNorm * 5);
      const rowB = Math.round(b.cyNorm * 5);
      if (rowA !== rowB) return rowA - rowB;
      return a.cxNorm - b.cxNorm;
    });
  } else {
    // Connected-component circle fitting for 1 to several isolated tomatoes
    const gridCols = Math.min(48, Math.max(12, Math.round(width / 8)));
    const gridRows = Math.min(48, Math.max(12, Math.round(height / 8)));
    const cellClass = new Uint8Array(gridCols * gridRows); // 0 = bg, 1 = Matang, 2 = Mengkal, 3 = Mentah
    const cellSumCr = new Float64Array(gridCols * gridRows);
    const cellSumCb = new Float64Array(gridCols * gridRows);
    const cellCount = new Uint32Array(gridCols * gridRows);
    const cellGreenCount = new Uint32Array(gridCols * gridRows);

    for (let yPx = 0; yPx < height; yPx++) {
      const gr = Math.min(gridRows - 1, Math.floor((yPx * gridRows) / height));
      const rowOffset = yPx * width;
      for (let xPx = 0; xPx < width; xPx++) {
        const idx = rowOffset + xPx;
        const kind = rawClass[idx];
        if (kind === 0) continue;

        const gc = Math.min(gridCols - 1, Math.floor((xPx * gridCols) / width));
        const cIdx = gr * gridCols + gc;
        cellSumCr[cIdx] += cr[idx];
        cellSumCb[cIdx] += cb[idx];
        cellCount[cIdx]++;
        if (kind === 2) cellGreenCount[cIdx]++;
      }
    }

    const pixelsPerCell = Math.max(1, (width * height) / (gridCols * gridRows));
    const minCellFill = Math.max(1, Math.floor(pixelsPerCell * 0.25));

    for (let cIdx = 0; cIdx < cellClass.length; cIdx++) {
      if (cellCount[cIdx] < minCellFill) continue;
      if (cellGreenCount[cIdx] > cellCount[cIdx] * 0.5) {
        cellClass[cIdx] = 3; // Mentah
        continue;
      }
      const avgCr = cellSumCr[cIdx] / cellCount[cIdx];
      if (avgCr >= 150) {
        cellClass[cIdx] = 1; // Matang
      } else if (avgCr >= 132) {
        cellClass[cIdx] = 2; // Mengkal
      } else {
        cellClass[cIdx] = 3; // Mentah
      }
    }

    const visited = new Uint8Array(gridCols * gridRows);
    const sameGroup = (a: number, b: number) => {
      if (a === 0 || b === 0) return false;
      if (a === 3 || b === 3) return a === b;
      return true;
    };

    const tempClusters: typeof rawClusters = [];

    for (let r = 0; r < gridRows; r++) {
      for (let c = 0; c < gridCols; c++) {
        const startIdx = r * gridCols + c;
        const startKind = cellClass[startIdx];
        if (startKind === 0 || visited[startIdx]) continue;

        const queue: number[] = [startIdx];
        visited[startIdx] = 1;

        let totalPx = 0;
        let greenPx = 0;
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
          greenPx += cellGreenCount[curr];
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
          const status: RipenessStatus =
            greenPx > totalPx * 0.5 ? 'Mentah' : classifyRipenessPrototype(meanCr).status;

          tempClusters.push({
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

    tempClusters.sort((a, b) => b.pixelCount - a.pixelCount);
    const largestCount = tempClusters[0]?.pixelCount ?? 0;
    const filtered = tempClusters.filter(
      (c, index) => index === 0 || c.pixelCount >= largestCount * 0.15,
    );
    rawClusters.push(...filtered.slice(0, 12));
  }

  // Fallback: if no distinct chrominance cluster was segmented but valid pixels exist,
  // place one circular marker centered on the ROI so user always gets a circular readout.
  if (rawClusters.length === 0) {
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
      rawClusters.push({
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

  return rawClusters.map((c, idx) => {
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
