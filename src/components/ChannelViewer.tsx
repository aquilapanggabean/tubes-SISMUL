import { useState } from 'react';
import type {
  ArtifactUrls,
  CircularDetection,
  CircularRoiConfig,
  Stage2Metadata,
} from '../types/api';
import { CircularDetectionOverlay } from './CircularDetectionOverlay';
import { RipenessStatusTag } from './UiStates';

type ArtifactTabKey = 'masked' | 'downscaled' | 'lossy' | 'yChannel' | 'cbChannel' | 'crChannel';

export function ChannelViewer({
  artifacts,
  stage2,
  roi,
  detections = [],
}: {
  artifacts: ArtifactUrls;
  stage2: Stage2Metadata;
  roi?: CircularRoiConfig;
  detections?: CircularDetection[];
}) {
  const [showCircleMarkers, setShowCircleMarkers] = useState(true);

  const tabs: Array<{ key: ArtifactTabKey; label: string; url: string | null; caption: string }> = [
    {
      key: 'masked',
      label: 'Hasil & Identifikasi Bulat',
      url: artifacts.masked,
      caption: `Lingkaran fokus menyaring latar belakang di luar batas; area tomat ditandai dengan lingkaran bulat berdasarkan tingkat kematangan (Y ${stage2.lowThresh}–${stage2.highThresh}).`,
    },
    {
      key: 'downscaled',
      label: 'Foto Asli (Stage 1)',
      url: artifacts.downscaled,
      caption: 'Citra hasil Stage 1 Spatial Downscaling beserta overlay lingkaran deteksi kematangan.',
    },
    {
      key: 'lossy',
      label: 'Simulasi Kompresi',
      url: artifacts.lossy,
      caption: 'Citra hasil kompresi JPEG lossy sebagai pembanding degradasi warna.',
    },
    {
      key: 'yChannel',
      label: 'Cahaya (Y)',
      url: artifacts.yChannel,
      caption: 'Kanal Luminansi (Y) 0–255 sebagai dasar penyaringan bayangan gelap & kilap cahaya.',
    },
    {
      key: 'cbChannel',
      label: 'Warna Cb',
      url: artifacts.cbChannel,
      caption: 'Kanal Chrominance Blue-difference (titik netral 128).',
    },
    {
      key: 'crChannel',
      label: 'Warna Merah (Cr)',
      url: artifacts.crChannel,
      caption: 'Kanal Chrominance Red-difference (indikator utama tingkat kemerahan tomat).',
    },
  ];

  const availableTabs = tabs.filter((t) => Boolean(t.url));
  const [activeKey, setActiveKey] = useState<ArtifactTabKey>(
    availableTabs[0]?.key ?? 'downscaled',
  );

  const activeTab = availableTabs.find((t) => t.key === activeKey) ?? availableTabs[0];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div
          className="flex items-center gap-1 overflow-x-auto rounded-lg bg-[#F1F3EF] p-1"
          role="tablist"
          aria-label="Inspeksi visual kanal dan mask"
        >
          {availableTabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={activeTab?.key === tab.key}
              onClick={() => setActiveKey(tab.key)}
              className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTab?.key === tab.key
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-medium text-[#374151]">
          <input
            type="checkbox"
            checked={showCircleMarkers}
            onChange={(e) => setShowCircleMarkers(e.target.checked)}
            className="h-3.5 w-3.5 rounded-full border-[#D1D5DB] text-[#14532D]"
          />
          <span>Tampilkan Lingkaran Identifikasi</span>
        </label>
      </div>

      {activeTab?.url && (
        <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#141916]">
          <div className="flex max-h-[380px] min-h-[260px] items-center justify-center p-3">
            <div className="relative inline-block overflow-hidden rounded">
              <img
                src={activeTab.url}
                alt={activeTab.label}
                className="block max-h-[340px] w-auto object-contain"
                referrerPolicy="no-referrer"
              />
              {showCircleMarkers && (
                <CircularDetectionOverlay
                  roi={roi}
                  detections={detections}
                  showRoiGuide={Boolean(roi?.enabled)}
                  showDetections={detections.length > 0}
                />
              )}
            </div>
          </div>
          <div className="border-t border-[#262E29] bg-[#1A211D] px-3.5 py-2 text-xs text-[#D1D5DB]">
            {activeTab.caption}
          </div>
        </div>
      )}

      {/* Circular Detection Legend List ("Mana yang Matang, Mana yang Mentah") */}
      {detections.length > 0 && (
        <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
          <p className="text-xs font-semibold text-[#111827]">
            Daftar Area Tomat Teridentifikasi ({detections.length} Lingkaran):
          </p>
          <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
            {detections.map((det) => (
              <div
                key={det.id}
                className="flex items-center justify-between gap-2 rounded-full border border-[#E2E6DF] bg-white px-3 py-1.5 text-xs"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#14532D] font-mono-num text-[11px] font-bold text-white">
                    {det.id}
                  </span>
                  <span className="truncate font-medium text-[#111827]">
                    Area Bulat #{det.id}
                  </span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-mono-num text-[11px] text-[#4B5563]">
                    Cr {det.meanCr.toFixed(1)}
                  </span>
                  <RipenessStatusTag status={det.status} compact />
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
