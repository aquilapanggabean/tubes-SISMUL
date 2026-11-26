import { useState } from 'react';
import type { ArtifactUrls, Stage2Metadata } from '../types/api';

type ArtifactTabKey = 'masked' | 'downscaled' | 'lossy' | 'yChannel' | 'cbChannel' | 'crChannel';

export function ChannelViewer({
  artifacts,
  stage2,
}: {
  artifacts: ArtifactUrls;
  stage2: Stage2Metadata;
}) {
  const tabs: Array<{ key: ArtifactTabKey; label: string; url: string | null; caption: string }> = [
    {
      key: 'masked',
      label: 'Luminance Mask',
      url: artifacts.masked,
      caption: `Piksel valid (Y ${stage2.lowThresh}–${stage2.highThresh}) dipertahankan; area gelap ditandai biru tua dan silau ditandai kuning.`,
    },
    {
      key: 'downscaled',
      label: 'Stage 1 Input',
      url: artifacts.downscaled,
      caption: 'Citra hasil Stage 1 Spatial Downscaling sebelum transformasi ke YCbCr.',
    },
    {
      key: 'lossy',
      label: 'Simulasi Lossy',
      url: artifacts.lossy,
      caption: 'Citra hasil kompresi JPEG lossy sebagai pembanding degradasi kromatisitas.',
    },
    {
      key: 'yChannel',
      label: 'Kanal Y',
      url: artifacts.yChannel,
      caption: 'Kanal Luminansi (Y) 0–255 sebagai dasar penyaringan shadow & glare.',
    },
    {
      key: 'cbChannel',
      label: 'Kanal Cb',
      url: artifacts.cbChannel,
      caption: 'Kanal Chrominance Blue-difference (titik netral 128).',
    },
    {
      key: 'crChannel',
      label: 'Kanal Cr',
      url: artifacts.crChannel,
      caption: 'Kanal Chrominance Red-difference (indikator utama pigmen merah tomat).',
    },
  ];

  const availableTabs = tabs.filter((t) => Boolean(t.url));
  const [activeKey, setActiveKey] = useState<ArtifactTabKey>(
    availableTabs[0]?.key ?? 'downscaled',
  );

  const activeTab = availableTabs.find((t) => t.key === activeKey) ?? availableTabs[0];

  return (
    <div className="space-y-3">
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
            className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab?.key === tab.key
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab?.url && (
        <div className="overflow-hidden rounded-lg border border-[#E5E7EB] bg-[#141916]">
          <div className="flex max-h-[360px] min-h-[240px] items-center justify-center p-2">
            <img
              src={activeTab.url}
              alt={activeTab.label}
              className="max-h-[340px] w-auto rounded object-contain"
              referrerPolicy="no-referrer"
            />
          </div>
          <div className="border-t border-[#262E29] bg-[#1A211D] px-3.5 py-2 text-xs text-[#D1D5DB]">
            {activeTab.caption}
          </div>
        </div>
      )}
    </div>
  );
}
