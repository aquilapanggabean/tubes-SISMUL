import konfigurasi from './konfigurasi.json';

export type StatusTomat = 'Matang' | 'Mengkal' | 'Mentah';
export type ResolusiPreset = '360p' | '720p' | 'original';

export interface ElipsTomat {
  id: number;
  cx: number;
  cy: number;
  r: number;
  cr: number;
  cb: number;
  status: StatusTomat;
}

export interface HasilDeteksi {
  width: number;
  height: number;
  meanY: number;
  meanCb: number;
  meanCr: number;
  mseChroma: number;
  validPct: number;
  waktuMs: number;
  previewUrl: string;
  tomat: ElipsTomat[];
}

function clamp(v: number) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

// Stage 1 & Stage 2: Downscaling, Konversi RGB ke YCbCr (BT.601), Masking, & Deteksi Elips Tomat
export async function prosesGambarYCbCr(
  blob: Blob,
  preset: ResolusiPreset,
  jpegQuality: number,
  pakaiBatasElips: boolean,
  radiusElipsPct: number,
): Promise<HasilDeteksi> {
  const t0 = performance.now();
  const bmp = await createImageBitmap(blob);

  // Stage 1: Spatial Downscaling
  const targetH = preset === '360p' ? 360 : preset === '720p' ? 720 : bmp.height;
  const scale = bmp.height > targetH ? targetH / bmp.height : 1;
  const width = Math.max(1, Math.round(bmp.width * scale));
  const height = Math.max(1, Math.round(bmp.height * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.drawImage(bmp, 0, 0, width, height);
  bmp.close();

  const imgData = ctx.getImageData(0, 0, width, height);
  const rgba = imgData.data;
  const totalPx = width * height;

  // Stage 2: RGB -> YCbCr + Luminance Masking + Elips Background
  const yArr = new Uint8Array(totalPx);
  const cbArr = new Uint8Array(totalPx);
  const crArr = new Uint8Array(totalPx);
  const validMask = new Uint8Array(totalPx);
  const rawClass = new Uint8Array(totalPx); // 1 = merah/oranye, 2 = hijau mentah

  const rxBg = (width / 2) * (radiusElipsPct / 100);
  const ryBg = (height / 2) * (radiusElipsPct / 100);
  const { minY, maxY } = konfigurasi.luminansi;

  let validCount = 0;
  let insideBgCount = 0;
  let sumY = 0;
  let sumCb = 0;
  let sumCr = 0;

  for (let i = 0; i < totalPx; i++) {
    const idx = i * 4;
    const r = rgba[idx];
    const g = rgba[idx + 1];
    const b = rgba[idx + 2];

    const y = clamp(0.299 * r + 0.587 * g + 0.114 * b);
    const cr = clamp((r - y) * 0.713 + 128);
    const cb = clamp((b - y) * 0.564 + 128);

    yArr[i] = y;
    cbArr[i] = cb;
    crArr[i] = cr;

    if (pakaiBatasElips) {
      const px = i % width;
      const py = (i / width) | 0;
      const dx = (px - width / 2) / rxBg;
      const dy = (py - height / 2) / ryBg;
      if (dx * dx + dy * dy > 1) {
        rgba[idx] = r * 0.3;
        rgba[idx + 1] = g * 0.3;
        rgba[idx + 2] = b * 0.3;
        continue;
      }
    }
    insideBgCount++;

    if (y >= minY && y <= maxY) {
      validMask[i] = 1;
      validCount++;
      sumY += y;
      sumCb += cb;
      sumCr += cr;

      const redEx = cr - 128;
      const yelEx = 128 - cb;
      if (cr >= 140 && redEx >= 14 && redEx >= yelEx * 0.62) {
        rawClass[i] = 1;
      } else if (cr <= 145 && cb <= 106 && yelEx >= 20 && yelEx >= Math.max(0, redEx) * 1.8 && y >= 70) {
        rawClass[i] = 2;
      }
    }
  }

  ctx.putImageData(imgData, 0, 0);
  const previewUrl = canvas.toDataURL('image/webp', 0.88);

  // Hitung MSE krominansi dari simulasi kompresi JPEG lossy
  let mseChroma = 0;
  const jpegBlob = await new Promise<Blob | null>((res) =>
    canvas.toBlob(res, 'image/jpeg', Math.max(0.05, Math.min(1, jpegQuality / 100))),
  );
  if (jpegBlob && validCount > 0) {
    const lBmp = await createImageBitmap(jpegBlob);
    const lCanvas = document.createElement('canvas');
    lCanvas.width = width;
    lCanvas.height = height;
    const lCtx = lCanvas.getContext('2d')!;
    lCtx.drawImage(lBmp, 0, 0);
    lBmp.close();
    const lData = lCtx.getImageData(0, 0, width, height).data;
    let errSq = 0;
    for (let i = 0; i < totalPx; i++) {
      if (!validMask[i]) continue;
      const idx = i * 4;
      const r = lData[idx];
      const g = lData[idx + 1];
      const b = lData[idx + 2];
      const y = 0.299 * r + 0.587 * g + 0.114 * b;
      const dCr = crArr[i] - clamp((r - y) * 0.713 + 128);
      const dCb = cbArr[i] - clamp((b - y) * 0.564 + 128);
      errSq += (dCr * dCr + dCb * dCb) / 2;
    }
    mseChroma = Number((errSq / validCount).toFixed(2));
  }

  // Deteksi posisi elips tiap tomat (mendukung 1 tomat maupun keranjang banyak tomat)
  const tomat = cariElipsTomat(width, height, yArr, cbArr, crArr, rawClass);

  return {
    width,
    height,
    meanY: validCount ? Math.round(sumY / validCount) : 0,
    meanCb: validCount ? Math.round(sumCb / validCount) : 0,
    meanCr: validCount ? Math.round(sumCr / validCount) : 0,
    mseChroma,
    validPct: insideBgCount ? Number(((validCount / insideBgCount) * 100).toFixed(1)) : 0,
    waktuMs: Number((performance.now() - t0).toFixed(1)),
    previewUrl,
    tomat,
  };
}

function cariElipsTomat(
  width: number,
  height: number,
  yArr: Uint8Array,
  cbArr: Uint8Array,
  crArr: Uint8Array,
  rawClass: Uint8Array,
): ElipsTomat[] {
  const stride = width + 1;
  const intY = new Float64Array(stride * (height + 1));
  const intCr = new Float64Array(stride * (height + 1));
  const intFg1 = new Int32Array(stride * (height + 1));
  const intFg2 = new Int32Array(stride * (height + 1));

  for (let py = 0; py < height; py++) {
    let sy = 0, scr = 0, s1 = 0, s2 = 0;
    for (let px = 0; px < width; px++) {
      const i = py * width + px;
      sy += yArr[i];
      scr += crArr[i];
      if (rawClass[i] === 1) s1++;
      else if (rawClass[i] === 2) s2++;
      const idx = (py + 1) * stride + px + 1;
      const pIdx = py * stride + px + 1;
      intY[idx] = intY[pIdx] + sy;
      intCr[idx] = intCr[pIdx] + scr;
      intFg1[idx] = intFg1[pIdx] + s1;
      intFg2[idx] = intFg2[pIdx] + s2;
    }
  }

  const box = (arr: Float64Array | Int32Array, x0: number, y0: number, x1: number, y1: number) => {
    const a = Math.max(0, Math.min(width, x0));
    const b = Math.max(0, Math.min(height, y0));
    const c = Math.max(0, Math.min(width, x1));
    const d = Math.max(0, Math.min(height, y1));
    if (c <= a || d <= b) return 0;
    return arr[d * stride + c] - arr[b * stride + c] - arr[d * stride + a] + arr[b * stride + a];
  };

  const minDim = Math.min(width, height);
  const rCore = Math.max(3, Math.round(minDim * 0.02));
  const rRing = Math.max(9, Math.round(minDim * 0.06));
  const rOut = Math.max(13, Math.round(minDim * 0.088));
  const score = new Float32Array(width * height);
  let calyxCount = 0;

  for (let py = rRing; py < height - rRing; py++) {
    for (let px = rRing; px < width - rRing; px++) {
      const aCore = (2 * rCore + 1) ** 2;
      const aRing = (2 * rRing + 1) ** 2;
      const fg1Core = box(intFg1, px - rCore, py - rCore, px + rCore + 1, py + rCore + 1) / aCore;
      const fg1Ring = box(intFg1, px - rRing, py - rRing, px + rRing + 1, py + rRing + 1) / aRing;
      const fg2Ring = box(intFg2, px - rRing, py - rRing, px + rRing + 1, py + rRing + 1) / aRing;
      const crCore = box(intCr, px - rCore, py - rCore, px + rCore + 1, py + rCore + 1) / aCore;
      const crRing = box(intCr, px - rRing, py - rRing, px + rRing + 1, py + rRing + 1) / aRing;
      const yCore = box(intY, px - rCore, py - rCore, px + rCore + 1, py + rCore + 1) / aCore;
      const yRing = box(intY, px - rRing, py - rRing, px + rRing + 1, py + rRing + 1) / aRing;
      const yOut = box(intY, px - rOut, py - rOut, px + rOut + 1, py + rOut + 1) / ((2 * rOut + 1) ** 2);

      let s = 0;
      if (fg1Ring > 0.32 && crRing - crCore > 8 && fg1Core < 0.78) {
        s = (crRing - crCore) * 1.6 + fg1Ring * 26;
        if (crRing - crCore > 14) calyxCount++;
      } else if (fg2Ring > 0.34 && yRing - yCore > 6) {
        s = (yRing - yCore) * 1.5 + fg2Ring * 25;
      }
      if (fg1Ring + fg2Ring > 0.52) {
        s = Math.max(s, (fg1Ring + fg2Ring) * 20 + Math.max(0, yRing - yOut) * 1.5);
      }
      score[py * width + px] = s;
    }
  }

  // Jika gambar hanya 1 tomat tunggal
  if (calyxCount < 45) {
    let sumX = 0, sumY = 0, sumCr = 0, sumCb = 0, cnt = 0;
    for (let i = 0; i < width * height; i++) {
      if (rawClass[i] > 0) {
        sumX += i % width;
        sumY += (i / width) | 0;
        sumCr += crArr[i];
        sumCb += cbArr[i];
        cnt++;
      }
    }
    if (cnt === 0) return [];
    const cr = Math.round(sumCr / cnt);
    const cb = Math.round(sumCb / cnt);
    const status: StatusTomat =
      cr >= konfigurasi.ambangCr.matang
        ? 'Matang'
        : cr >= konfigurasi.ambangCr.mengkal
          ? 'Mengkal'
          : 'Mentah';
    return [
      {
        id: 1,
        cx: sumX / cnt / width,
        cy: sumY / cnt / height,
        r: Math.min(0.38, Math.sqrt(cnt / (width * height) / Math.PI) * 1.15),
        cr,
        cb,
        status,
      },
    ];
  }

  // Jika keranjang berisi banyak tomat
  const win = Math.max(5, Math.round(minDim * 0.035));
  const minSep = Math.max(11, Math.round(minDim * 0.082));
  const peaks: Array<{ px: number; py: number; s: number }> = [];
  const mY = Math.round(height * 0.08);
  const mX = Math.round(width * 0.06);

  for (let py = mY; py < height - mY; py += 2) {
    for (let px = mX; px < width - mX; px += 2) {
      const s = score[py * width + px];
      if (s < 17) continue;
      let max = true;
      for (let dy = -win; dy <= win && max; dy++) {
        for (let dx = -win; dx <= win; dx++) {
          if (score[(py + dy) * width + (px + dx)] > s) max = false;
        }
      }
      if (max) peaks.push({ px, py, s });
    }
  }

  peaks.sort((a, b) => b.s - a.s);
  const picked: typeof peaks = [];
  for (const p of peaks) {
    if (!picked.some((q) => Math.hypot(p.px - q.px, p.py - q.py) < minSep)) picked.push(p);
    if (picked.length >= 24) break;
  }

  const rIn = Math.max(3, Math.round(minDim * 0.024));
  const rSm = Math.max(9, Math.round(minDim * 0.068));
  const hasil: Omit<ElipsTomat, 'id'>[] = [];

  for (const p of picked) {
    let sCr = 0, sCb = 0, cnt = 0, cRed = 0, cGrn = 0;
    for (let dy = -rSm; dy <= rSm; dy++) {
      for (let dx = -rSm; dx <= rSm; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > rSm * rSm || d2 < rIn * rIn) continue;
        const x = p.px + dx, y = p.py + dy;
        if (x < 0 || x >= width || y < 0 || y >= height) continue;
        const idx = y * width + x;
        if (rawClass[idx] > 0) {
          sCr += crArr[idx];
          sCb += cbArr[idx];
          cnt++;
          if (rawClass[idx] === 1) cRed++;
          else cGrn++;
        }
      }
    }
    if (cnt < 6) continue;
    const cr = Math.round(sCr / cnt);
    const cb = Math.round(sCb / cnt);
    const status: StatusTomat =
      cGrn > cRed * 1.25 || cr < 146 ? 'Mentah' : cr >= 170 ? 'Matang' : 'Mengkal';

    hasil.push({
      cx: p.px / width,
      cy: p.py / height,
      r: (minSep * 0.84) / minDim,
      cr,
      cb,
      status,
    });
  }

  hasil.sort((a, b) => {
    const rA = Math.round(a.cy * 5);
    const rB = Math.round(b.cy * 5);
    return rA !== rB ? rA - rB : a.cx - b.cx;
  });

  return hasil.map((item, i) => ({ ...item, id: i + 1 }));
}

// Menggambar overlay elips di atas canvas video/foto
export function gambarOverlayElips(
  canvas: HTMLCanvasElement,
  width: number,
  height: number,
  tomat: ElipsTomat[],
  pakaiBatasElips: boolean,
  radiusElipsPct: number,
) {
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.clearRect(0, 0, width, height);

  if (pakaiBatasElips) {
    const rx = (width / 2) * (radiusElipsPct / 100);
    const ry = (height / 2) * (radiusElipsPct / 100);
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(width / 2, height / 2, rx, ry, 0, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 2;
    ctx.setLineDash([8, 6]);
    ctx.stroke();
    ctx.restore();
  }

  const minDim = Math.min(width, height);
  const padat = tomat.length > 5;

  for (const t of tomat) {
    const warna = konfigurasi.warnaStatus[t.status];
    const cx = t.cx * width;
    const cy = t.cy * height;
    const r = Math.max(minDim * 0.045, t.r * minDim);
    const rx = r * 1.12;
    const ry = r * 0.94;

    ctx.save();
    ctx.beginPath();
    ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    ctx.fillStyle = warna.fill;
    ctx.fill();
    ctx.lineWidth = 2.2;
    ctx.strokeStyle = warna.stroke;
    ctx.stroke();

    const fontSize = padat ? 11 : 13;
    ctx.font = `bold ${fontSize}px sans-serif`;
    const label = padat ? `#${t.id} ${t.status}` : `#${t.id} ${t.status} (Cr ${t.cr})`;
    const boxW = ctx.measureText(label).width + 12;
    const boxH = fontSize + 7;
    const bx = Math.max(4, Math.min(width - boxW - 4, cx - boxW / 2));
    const by = Math.max(4, Math.min(height - boxH - 4, cy - ry - boxH - 3));

    ctx.beginPath();
    ctx.roundRect(bx, by, boxW, boxH, boxH / 2);
    ctx.fillStyle = warna.badge;
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + boxW / 2, by + boxH / 2 + 0.5);
    ctx.restore();
  }
}
