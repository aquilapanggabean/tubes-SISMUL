import { useState } from 'react';
import type { HistogramSet } from '../types/api';

type ChannelKey = 'cr' | 'cb' | 'y';

export function HistogramChart({ histograms }: { histograms: HistogramSet }) {
  const [channel, setChannel] = useState<ChannelKey>('cr');
  const [showLossy, setShowLossy] = useState(true);
  const [hoveredBin, setHoveredBin] = useState<number | null>(null);

  const origSeries =
    channel === 'cr'
      ? histograms.crOriginal
      : channel === 'cb'
        ? histograms.cbOriginal
        : histograms.yOriginal;

  const lossySeries =
    channel === 'cr'
      ? histograms.crLossy
      : channel === 'cb'
        ? histograms.cbLossy
        : null;

  const maxVal = Math.max(
    1,
    ...origSeries,
    ...(showLossy && lossySeries ? lossySeries : [0]),
  );

  const barColor =
    channel === 'cr' ? '#C83226' : channel === 'cb' ? '#2563EB' : '#374151';

  const activeBin = hoveredBin !== null ? hoveredBin : null;

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 rounded-lg bg-[#F1F3EF] p-1" role="tablist" aria-label="Pilih kanal histogram">
          {([
            { key: 'cr', label: 'Cr (Merah-Hijau)' },
            { key: 'cb', label: 'Cb (Biru-Kuning)' },
            { key: 'y', label: 'Y (Luminansi)' },
          ] as const).map((tab) => (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={channel === tab.key}
              onClick={() => setChannel(tab.key)}
              className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                channel === tab.key
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#4B5563] hover:text-[#111827]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {lossySeries && (
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[#374151]">
            <input
              type="checkbox"
              checked={showLossy}
              onChange={(e) => setShowLossy(e.target.checked)}
              className="h-3.5 w-3.5 rounded border-[#D1D5DB] text-[#14532D] focus:ring-[#14532D]"
            />
            <span>Tampilkan distribusi pasca-kompresi lossy</span>
          </label>
        )}
      </div>

      {/* SVG 32-Bin Bar Chart */}
      <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-3">
        <div className="mb-2 flex items-center justify-between text-xs text-[#4B5563]">
          <span>Distribusi 32-bin (0–255){channel !== 'y' ? ' · Piksel valid masking' : ''}</span>
          <span className="font-mono-num text-[#111827]">
            {activeBin !== null
              ? `Bin [${histograms.binLabels[activeBin]}]: Asli ${origSeries[activeBin].toLocaleString('id-ID')}${
                  showLossy && lossySeries
                    ? ` · Lossy ${lossySeries[activeBin].toLocaleString('id-ID')}`
                    : ''
                }`
              : 'Arahkan kursor ke batang untuk detail bin'}
          </span>
        </div>

        <svg
          viewBox="0 0 640 190"
          className="h-48 w-full overflow-visible"
          role="img"
          aria-label={`Histogram 32-bin kanal ${channel.toUpperCase()}`}
        >
          {/* Horizontal grid lines */}
          {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
            const yPos = 155 - frac * 135;
            return (
              <g key={frac}>
                <line x1={32} y1={yPos} x2={632} y2={yPos} stroke="#E5E7EB" strokeWidth={1} />
                <text
                  x={26}
                  y={yPos + 3}
                  textAnchor="end"
                  className="fill-[#6B7280] text-[9px] font-mono"
                >
                  {Math.round(maxVal * frac)}
                </text>
              </g>
            );
          })}

          {/* Neutral 128 reference line for Cb/Cr */}
          {channel !== 'y' && (
            <g>
              <line
                x1={32 + (16 / 32) * 600}
                y1={16}
                x2={32 + (16 / 32) * 600}
                y2={155}
                stroke="#9CA3AF"
                strokeDasharray="3 3"
                strokeWidth={1}
              />
              <text
                x={32 + (16 / 32) * 600}
                y={12}
                textAnchor="middle"
                className="fill-[#6B7280] text-[9px] font-mono"
              >
                Netral 128
              </text>
            </g>
          )}

          {/* Bars */}
          {origSeries.map((val, idx) => {
            const slotW = 600 / 32;
            const x = 32 + idx * slotW + 2;
            const barW = slotW - 4;
            const h = (val / maxVal) * 135;
            const lossyVal = showLossy && lossySeries ? lossySeries[idx] : 0;
            const hLossy = (lossyVal / maxVal) * 135;

            return (
              <g
                key={idx}
                onMouseEnter={() => setHoveredBin(idx)}
                onMouseLeave={() => setHoveredBin(null)}
                className="cursor-pointer"
              >
                <rect x={x - 1} y={16} width={barW + 2} height={140} fill="transparent" />
                <rect
                  x={x}
                  y={155 - h}
                  width={showLossy && lossySeries ? barW * 0.56 : barW}
                  height={Math.max(1, h)}
                  rx={1.5}
                  fill={barColor}
                  opacity={hoveredBin === idx ? 1 : 0.85}
                />
                {showLossy && lossySeries && (
                  <rect
                    x={x + barW * 0.56}
                    y={155 - hLossy}
                    width={barW * 0.44}
                    height={Math.max(1, hLossy)}
                    rx={1.5}
                    fill="#111827"
                    opacity={hoveredBin === idx ? 0.9 : 0.55}
                  />
                )}
              </g>
            );
          })}

          {/* X-axis labels */}
          {[0, 8, 16, 24, 31].map((binIdx) => (
            <text
              key={binIdx}
              x={32 + (binIdx + 0.5) * (600 / 32)}
              y={173}
              textAnchor="middle"
              className="fill-[#6B7280] text-[9px] font-mono"
            >
              {binIdx * 8}
            </text>
          ))}
        </svg>

        <div className="mt-1 flex flex-wrap items-center gap-4 text-[11px] text-[#4B5563]">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-2.5 w-2.5 rounded-xs" style={{ backgroundColor: barColor }} />
            <span>Sebelum kompresi lossy</span>
          </span>
          {showLossy && lossySeries && (
            <span className="inline-flex items-center gap-1.5">
              <span className="inline-block h-2.5 w-2.5 rounded-xs bg-[#111827]/70" />
              <span>Pasca-kompresi JPEG lossy</span>
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
