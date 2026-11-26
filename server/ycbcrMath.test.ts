import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyLuminanceMaskOnBuffers,
  classifyRipenessPrototype,
  compute32BinHistograms,
  computeChrominanceMseFromBuffers,
  computeTargetDimensions,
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
