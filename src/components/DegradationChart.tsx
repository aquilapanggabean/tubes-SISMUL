import type { ExperimentRunRow, ResolutionPreset } from '../types/api';

const PRESET_COLORS: Record<ResolutionPreset, string> = {
  original: '#111827',
  '1080p': '#2563EB',
  '720p': '#D97706',
  '360p': '#C83226',
};

export function DegradationChart({ rows }: { rows: ExperimentRunRow[] }) {
  if (rows.length === 0) return null;

  const qualities = Array.from(new Set(rows.map((r) => r.lossyQuality))).sort((a, b) => a - b);
  const presets = Array.from(new Set(rows.map((r) => r.preset)));

  const maxMse = Math.max(
    1,
    ...rows.map((r) => r.totalChromaMse ?? 0),
  );

  const width = 640;
  const height = 220;
  const padLeft = 48;
  const padRight = 24;
  const padTop = 18;
  const padBottom = 34;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xForQuality = (q: number) => {
    if (qualities.length === 1) return padLeft + plotW / 2;
    const minQ = qualities[0];
    const maxQ = qualities[qualities.length - 1];
    if (maxQ === minQ) return padLeft + plotW / 2;
    return padLeft + ((q - minQ) / (maxQ - minQ)) * plotW;
  };

  const yForMse = (mse: number) => {
    return padTop + plotH - (mse / maxMse) * plotH;
  };

  return (
    <div className="rounded-lg border border-[#E5E7EB] bg-[#FAFBF9] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="font-display text-sm font-semibold text-[#111827]">
            Kurva Degradasi Total Chroma MSE vs Kualitas Kompresi JPEG
          </h3>
          <p className="text-xs text-[#4B5563]">
            Kualitas rendah meningkatkan galat kromatisitas Cb/Cr terhadap referensi pra-kompresi.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#374151]">
          {presets.map((preset) => (
            <span key={preset} className="inline-flex items-center gap-1.5 font-mono-num">
              <span
                className="inline-block h-2.5 w-2.5 rounded-xs"
                style={{ backgroundColor: PRESET_COLORS[preset] || '#14532D' }}
              />
              <span>{preset}</span>
            </span>
          ))}
        </div>
      </div>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-56 w-full overflow-visible"
        role="img"
        aria-label="Grafik Total Chroma MSE terhadap kualitas kompresi JPEG"
      >
        {[0, 0.25, 0.5, 0.75, 1].map((frac) => {
          const y = padTop + plotH - frac * plotH;
          return (
            <g key={frac}>
              <line x1={padLeft} y1={y} x2={width - padRight} y2={y} stroke="#E5E7EB" />
              <text
                x={padLeft - 8}
                y={y + 3}
                textAnchor="end"
                className="fill-[#6B7280] text-[10px] font-mono"
              >
                {(maxMse * frac).toFixed(1)}
              </text>
            </g>
          );
        })}

        {qualities.map((q) => (
          <text
            key={q}
            x={xForQuality(q)}
            y={height - 10}
            textAnchor="middle"
            className="fill-[#4B5563] text-[10px] font-mono"
          >
            Q{q}
          </text>
        ))}

        {presets.map((preset) => {
          const pts = rows
            .filter((r) => r.preset === preset && r.totalChromaMse !== null)
            .sort((a, b) => a.lossyQuality - b.lossyQuality);

          if (pts.length === 0) return null;
          const color = PRESET_COLORS[preset] || '#14532D';
          const pathD = pts
            .map(
              (pt, idx) =>
                `${idx === 0 ? 'M' : 'L'} ${xForQuality(pt.lossyQuality).toFixed(1)} ${yForMse(
                  pt.totalChromaMse ?? 0,
                ).toFixed(1)}`,
            )
            .join(' ');

          return (
            <g key={preset}>
              <path
                d={pathD}
                fill="none"
                stroke={color}
                strokeWidth={2}
                strokeDasharray={preset === 'original' ? '5 3' : undefined}
              />
              {pts.map((pt) => (
                <circle
                  key={`${preset}-${pt.lossyQuality}`}
                  cx={xForQuality(pt.lossyQuality)}
                  cy={yForMse(pt.totalChromaMse ?? 0)}
                  r={3.5}
                  fill={color}
                  stroke="#FFFFFF"
                  strokeWidth={1.5}
                >
                  <title>{`${preset} Q${pt.lossyQuality}: MSE ${pt.totalChromaMse?.toFixed(2)}`}</title>
                </circle>
              ))}
            </g>
          );
        })}
      </svg>
    </div>
  );
}
