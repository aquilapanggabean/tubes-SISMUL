import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { analyzeImageBuffer, runExperimentMatrix } from './pipeline.ts';

test('analyzeImageBuffer runs Two-Stage Pipeline on built-in sampel-tomat.jpg', async () => {
  const sampleBuf = fs.readFileSync(path.resolve('public/sampel-tomat.jpg'));
  const out = await analyzeImageBuffer(sampleBuf, {
    preset: '360p',
    lowThresh: 35,
    highThresh: 220,
    lossyQuality: 20,
    includeArtifacts: true,
  });

  assert.equal(out.stage1.upscaled, false);
  assert.equal(out.stage1.outputHeight, 360);
  assert.ok(out.stage2.validPixels > 0);
  assert.ok(out.metrics.meanCr !== null && out.metrics.meanCr > 130);
  assert.ok(out.metrics.mseCb !== null && out.metrics.mseCb >= 0);
  assert.ok(out.metrics.mseCr !== null && out.metrics.mseCr >= 0);
  assert.ok(out.metrics.latencyMs.totalMs > 0);
  assert.equal(out.histograms.bins.length, 32);
  assert.ok(out.artifacts?.downscaledWebp && out.artifacts.downscaledWebp.length > 0);
  assert.ok(out.artifacts?.maskedWebp && out.artifacts.maskedWebp.length > 0);
  assert.ok(out.artifacts?.yChannelPng && out.artifacts.yChannelPng.length > 0);
});

test('runExperimentMatrix produces higher MSE at lower JPEG quality', async () => {
  const sampleBuf = fs.readFileSync(path.resolve('public/sampel-tomat.jpg'));
  const rows = await runExperimentMatrix(sampleBuf, {
    resolutions: ['360p'],
    qualities: [10, 85],
    lowThresh: 35,
    highThresh: 220,
  });

  assert.equal(rows.length, 2);
  const q10 = rows.find((r) => r.lossyQuality === 10)!;
  const q85 = rows.find((r) => r.lossyQuality === 85)!;
  assert.ok(q10.totalChromaMse !== null && q85.totalChromaMse !== null);
  assert.ok(
    q10.totalChromaMse! > q85.totalChromaMse!,
    `Expected Q10 MSE (${q10.totalChromaMse}) > Q85 MSE (${q85.totalChromaMse})`,
  );
});
