import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLuminanceMaskOnBuffers,
  classifyRipenessPrototype,
  compute32BinHistograms,
  computeChrominanceMseFromBuffers,
  computeTargetDimensions,
  detectCircularTomatoRegions,
  rgbBufferToYCbCr,
} from './ycbcrMath.ts';

test('Stage 1 computeTargetDimensions never upscales smaller inputs', () => {
  const same = computeTargetDimensions(448, 448, '720p');
  assert.equal(same.outputWidth, 448);
  assert.equal(same.outputHeight, 448);
  assert.equal(same.upscaled, false);
  assert.equal(same.scaleFactor, 1);

  const down = computeTargetDimensions(1920, 1080, '360p');
  assert.equal(down.outputWidth, 640);
  assert.equal(down.outputHeight, 360);
  assert.equal(down.upscaled, false);

  const orig = computeTargetDimensions(1280, 720, 'original');
  assert.equal(orig.outputWidth, 1280);
  assert.equal(orig.outputHeight, 720);
});

test('Stage 2 rgbBufferToYCbCr produces ITU-R BT.601 neutral gray and red tomato Cr', () => {
  // Pixel 0: pure mid gray (128, 128, 128) -> Y=128, Cb=128, Cr=128
  // Pixel 1: ripe red (220, 40, 40) -> high Cr > 150
  const rgb = new Uint8Array([128, 128, 128, 220, 40, 40]);
  const { y, cb, cr } = rgbBufferToYCbCr(rgb, 2);

  assert.equal(y[0], 128);
  assert.equal(cb[0], 128);
  assert.equal(cr[0], 128);

  assert.ok(cr[1] > 180, `Expected high Cr for red pixel, got ${cr[1]}`);
  assert.ok(cb[1] < 128, `Expected lower Cb for red pixel, got ${cb[1]}`);
});

test('Stage 2 luminance masking filters shadows and glare and returns Unavailable when empty', () => {
  // Pixel 0: shadow (10,10,10 -> Y=10)
  // Pixel 1: valid red (200,50,50 -> Y~95)
  // Pixel 2: glare (250,250,250 -> Y=250)
  const rgb = new Uint8Array([10, 10, 10, 200, 50, 50, 250, 250, 250]);
  const { y, cb, cr } = rgbBufferToYCbCr(rgb, 3);
  const masked = applyLuminanceMaskOnBuffers(rgb, y, cb, cr, 35, 220);

  assert.equal(masked.totalPixels, 3);
  assert.equal(masked.shadowPixels, 1);
  assert.equal(masked.glarePixels, 1);
  assert.equal(masked.validPixels, 1);
  assert.equal(masked.meanCr, cr[1]);

  // All pixels masked out -> nulls, never NaN
  const allGlare = new Uint8Array([250, 250, 250, 5, 5, 5]);
  const gPlanes = rgbBufferToYCbCr(allGlare, 2);
  const emptyMasked = applyLuminanceMaskOnBuffers(
    allGlare,
    gPlanes.y,
    gPlanes.cb,
    gPlanes.cr,
    35,
    220,
  );
  assert.equal(emptyMasked.validPixels, 0);
  assert.equal(emptyMasked.meanCb, null);
  assert.equal(emptyMasked.meanCr, null);
});

test('computeChrominanceMseFromBuffers validates dimensions and mask', () => {
  const origCb = new Uint8Array([100, 110, 120]);
  const origCr = new Uint8Array([150, 160, 170]);
  const lossyCb = new Uint8Array([102, 110, 130]);
  const lossyCr = new Uint8Array([146, 160, 170]);
  const mask = new Uint8Array([1, 1, 0]); // pixel 2 masked out

  const mse = computeChrominanceMseFromBuffers(origCb, origCr, lossyCb, lossyCr, mask);
  assert.equal(mse.status, 'computed');
  // Valid pixels 0 & 1: Cb diffs (2, 0) -> (4+0)/2 = 2; Cr diffs (-4, 0) -> (16+0)/2 = 8
  assert.equal(mse.mseCb, 2);
  assert.equal(mse.mseCr, 8);
  assert.equal(mse.totalChromaMse, 5);

  // Mismatched dimensions -> unavailable_no_reference
  const mismatch = computeChrominanceMseFromBuffers(
    origCb,
    origCr,
    new Uint8Array([100, 110]),
    new Uint8Array([150, 160]),
    mask,
  );
  assert.equal(mismatch.status, 'unavailable_no_reference');
  assert.equal(mismatch.mseCb, null);
});

test('compute32BinHistograms conserves pixel counts', () => {
  const y = new Uint8Array([0, 8, 255, 128]);
  const cb = new Uint8Array([100, 101, 200, 128]);
  const cr = new Uint8Array([155, 160, 170, 120]);
  const mask = new Uint8Array([1, 1, 0, 1]);

  const hist = compute32BinHistograms(y, cb, cr, mask);
  assert.equal(hist.bins.length, 32);
  assert.equal(
    hist.yOriginal.reduce((a, b) => a + b, 0),
    4,
  );
  assert.equal(
    hist.crOriginal.reduce((a, b) => a + b, 0),
    3,
  );
});

test('classifyRipenessPrototype applies exact mean_cr thresholds', () => {
  assert.equal(classifyRipenessPrototype(150).status, 'Matang');
  assert.equal(classifyRipenessPrototype(149.9).status, 'Mengkal');
  assert.equal(classifyRipenessPrototype(132).status, 'Mengkal');
  assert.equal(classifyRipenessPrototype(131.9).status, 'Mentah');
  assert.equal(classifyRipenessPrototype(null).status, 'Unavailable');
  assert.equal(classifyRipenessPrototype(155).shelfLife.isUncalibratedPrototype, true);
});

test('detectCircularTomatoRegions identifies circular Matang and Mentah clusters', () => {
  const width = 96;
  const height = 96;
  const rgb = new Uint8Array(width * height * 3);

  // Fill background with neutral warm gray (140, 136, 130)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 3;
      // Left circle: Ripe Red Tomato around (28, 48), radius 16
      const dx1 = x - 28;
      const dy1 = y - 48;
      // Right circle: Unripe Green Tomato around (68, 48), radius 16
      const dx2 = x - 68;
      const dy2 = y - 48;

      if (dx1 * dx1 + dy1 * dy1 <= 16 * 16) {
        rgb[idx] = 225;
        rgb[idx + 1] = 45;
        rgb[idx + 2] = 40;
      } else if (dx2 * dx2 + dy2 * dy2 <= 16 * 16) {
        rgb[idx] = 60;
        rgb[idx + 1] = 175;
        rgb[idx + 2] = 55;
      } else {
        rgb[idx] = 140;
        rgb[idx + 1] = 136;
        rgb[idx + 2] = 130;
      }
    }
  }

  const planes = rgbBufferToYCbCr(rgb, width * height);
  const masked = applyLuminanceMaskOnBuffers(rgb, planes.y, planes.cb, planes.cr, 35, 220, {
    width,
    height,
    roi: { enabled: true, centerX: 0.5, centerY: 0.5, radiusRatio: 0.95 },
  });

  const detections = detectCircularTomatoRegions(
    width,
    height,
    planes.cb,
    planes.cr,
    masked.validMask,
  );

  assert.equal(detections.length, 2);
  const statuses = detections.map((d) => d.status).sort();
  assert.deepEqual(statuses, ['Matang', 'Mentah']);
  for (const d of detections) {
    assert.ok(d.r > 0.08 && d.r < 0.45);
    assert.ok(d.cx > 0.1 && d.cx < 0.9);
  }
});

test('analyzeImageBuffer detects multiple circular tomatoes on sampel-banyak-tomat.jpg', async () => {
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { analyzeImageBuffer } = await import('./pipeline.ts');

  const multiPath = path.resolve('public/sampel-banyak-tomat.jpg');
  const multiBuf = fs.readFileSync(multiPath);
  const multiOut = await analyzeImageBuffer(multiBuf, {
    preset: '360p',
    roiEnabled: true,
    roiRadiusRatio: 0.92,
    includeArtifacts: false,
  });

  assert.ok(
    multiOut.detections.length >= 12,
    `Expected >= 12 circular tomatoes in basket, got ${multiOut.detections.length}`,
  );
  const hasMatang = multiOut.detections.some((d) => d.status === 'Matang');
  const hasMentah = multiOut.detections.some((d) => d.status === 'Mentah');
  assert.equal(hasMatang, true, 'Basket should detect ripe (Matang) tomatoes');
  assert.equal(hasMentah, true, 'Basket should detect unripe (Mentah) tomatoes');

  const singlePath = path.resolve('public/sampel-tomat.jpg');
  const singleBuf = fs.readFileSync(singlePath);
  const singleOut = await analyzeImageBuffer(singleBuf, {
    preset: '360p',
    roiEnabled: true,
    roiRadiusRatio: 0.82,
    includeArtifacts: false,
  });
  assert.equal(singleOut.detections.length, 1);
  assert.equal(singleOut.detections[0].status, 'Matang');
});

