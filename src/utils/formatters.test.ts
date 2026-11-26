import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDashboardKpis,
  formatMs,
  formatNumber,
  getCameraStatusLabel,
  getRipenessStyle,
} from './formatters';
import type { AnalysisSummaryItem } from '../types/api';

test('computeDashboardKpis handles empty list without fake values', () => {
  const kpis = computeDashboardKpis([]);
  assert.equal(kpis.totalAnalyses, 0);
  assert.equal(kpis.analysesToday, 0);
  assert.equal(kpis.avgLatencyMs, null);
  assert.equal(kpis.latestStatus, null);
});

test('computeDashboardKpis aggregates real items accurately', () => {
  const ref = new Date('2026-11-25T15:00:00.000Z');
  const items: AnalysisSummaryItem[] = [
    {
      id: 'a1',
      createdAt: '2026-11-25T14:00:00.000Z',
      sourceType: 'camera',
      sourceFilename: 'cam.jpg',
      resolutionLabel: '360x360',
      preset: '360p',
      lossyQuality: 20,
      meanCr: 158.2,
      meanCb: 102.4,
      totalChromaMse: 4.1,
      status: 'Matang',
      latencyTotalMs: 24.0,
      thumbnailUrl: '/api/artifacts/a1/downscaled.webp',
    },
    {
      id: 'a2',
      createdAt: '2026-11-24T10:00:00.000Z',
      sourceType: 'image',
      sourceFilename: 'old.jpg',
      resolutionLabel: '640x360',
      preset: '360p',
      lossyQuality: 20,
      meanCr: 136.0,
      meanCb: 110.0,
      totalChromaMse: 5.5,
      status: 'Mengkal',
      latencyTotalMs: 36.0,
      thumbnailUrl: '/api/artifacts/a2/downscaled.webp',
    },
  ];

  const kpis = computeDashboardKpis(items, ref);
  assert.equal(kpis.totalAnalyses, 2);
  assert.equal(kpis.analysesToday, 1);
  assert.equal(kpis.avgLatencyMs, 30.0);
  assert.equal(kpis.latestStatus, 'Matang');
  assert.equal(kpis.latestId, 'a1');
});

test('formatters return Unavailable for null metrics', () => {
  assert.equal(formatNumber(null), 'Unavailable');
  assert.equal(formatMs(undefined), 'Unavailable');
  assert.equal(getRipenessStyle('Matang').textClass, 'text-[#B91C1C]');
  assert.equal(getCameraStatusLabel('idle').label, 'Kamera Nonaktif');
});
