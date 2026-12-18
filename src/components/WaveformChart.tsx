import { useState } from 'react';
import { TelemetryMetrics, TelemetryPayload } from '../shared/telemetry';

interface WaveformChartProps {
  payload: TelemetryPayload | null;
  metrics: TelemetryMetrics | null;
}

export function WaveformChart({ payload, metrics }: WaveformChartProps) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);

  if (!payload || !metrics || payload.muestras.length === 0) {
    return (
      <div className="flex h-64 items-center justify-center border border-slate-200 bg-slate-50/70 rounded-lg text-sm text-slate-500">
        Enter valid telemetry JSON to inspect the sample waveform and nominal baseline.
      </div>
    );
  }

  const samples = payload.muestras;
  const width = 760;
  const height = 260;
  const padLeft = 64;
  const padRight = 24;
  const padTop = 24;
  const padBottom = 36;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const allValues = [...samples, payload.frecuencia_hz];
  const rawMin = Math.min(...allValues);
  const rawMax = Math.max(...allValues);
  const span = Math.max(rawMax - rawMin, 0.25);
  const yMin = rawMin - span * 0.2;
  const yMax = rawMax + span * 0.2;

  const xForIndex = (idx: number) => {
    if (samples.length === 1) return padLeft + plotW / 2;
    return padLeft + (idx / (samples.length - 1)) * plotW;
  };

  const yForValue = (val: number) => {
    const ratio = (val - yMin) / (yMax - yMin);
    return padTop + plotH - ratio * plotH;
  };

  const points = samples
    .map((val, idx) => `${xForIndex(idx).toFixed(2)},${yForValue(val).toFixed(2)}`)
    .join(' ');

  const nominalY = yForValue(payload.frecuencia_hz);
  const meanY = yForValue(metrics.mean);

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((t) => {
    const val = yMin + t * (yMax - yMin);
    return { val, y: yForValue(val) };
  });

  const activeIndex =
    hoveredIndex !== null && hoveredIndex < samples.length ? hoveredIndex : null;

  return (
    <div className="relative border border-slate-200 bg-white rounded-lg p-4">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-3 border-b border-slate-100">
        <div className="flex items-center gap-4 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-cyan-600" aria-hidden="true" />
            Samples ({samples.length})
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-4 border-t border-dashed border-amber-600"
              aria-hidden="true"
            />
            Nominal ({payload.frecuencia_hz.toFixed(2)} Hz)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 bg-slate-400" aria-hidden="true" />
            Mean ({metrics.mean.toFixed(3)} Hz)
          </span>
        </div>

        <div className="font-mono tabular-nums text-xs text-slate-600 min-h-[1rem]">
          {activeIndex !== null ? (
            <span>
              S[{activeIndex}] = {samples[activeIndex].toFixed(3)} Hz · Δ{' '}
              {(samples[activeIndex] - payload.frecuencia_hz >= 0 ? '+' : '') +
                (samples[activeIndex] - payload.frecuencia_hz).toFixed(3)}{' '}
              Hz
            </span>
          ) : (
            <span>Hover sample node for exact coordinates</span>
          )}
        </div>
      </div>

      <div className="mt-3 w-full overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="w-full h-auto min-w-[460px] cursor-crosshair select-none"
          role="img"
          aria-label="Telemetry frequency sample waveform chart"
          onMouseLeave={() => setHoveredIndex(null)}
        >
          {yTicks.map((tick, idx) => (
            <g key={idx}>
              <line
                x1={padLeft}
                y1={tick.y}
                x2={width - padRight}
                y2={tick.y}
                stroke="#E2E8F0"
                strokeWidth="1"
              />
              <text
                x={padLeft - 8}
                y={tick.y + 3.5}
                textAnchor="end"
                className="fill-slate-400 font-mono text-[10px]"
              >
                {tick.val.toFixed(2)}
              </text>
            </g>
          ))}

          <line
            x1={padLeft}
            y1={meanY}
            x2={width - padRight}
            y2={meanY}
            stroke="#94A3B8"
            strokeWidth="1"
          />

          <line
            x1={padLeft}
            y1={nominalY}
            x2={width - padRight}
            y2={nominalY}
            stroke="#D97706"
            strokeWidth="1.5"
            strokeDasharray="5 4"
          />

          {samples.length > 1 && (
            <polyline
              fill="none"
              stroke="#0891B2"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              points={points}
            />
          )}

          {activeIndex !== null && (
            <line
              x1={xForIndex(activeIndex)}
              y1={padTop}
              x2={xForIndex(activeIndex)}
              y2={height - padBottom}
              stroke="#CBD5E1"
              strokeWidth="1"
            />
          )}

          {samples.map((val, idx) => {
            const cx = xForIndex(idx);
            const cy = yForValue(val);
            const isActive = activeIndex === idx;
            return (
              <g key={idx}>
                <circle
                  cx={cx}
                  cy={cy}
                  r={isActive ? 5.5 : 3.5}
                  className={
                    isActive
                      ? 'fill-cyan-600 stroke-white stroke-2'
                      : 'fill-white stroke-cyan-600 stroke-2'
                  }
                />
                <text
                  x={cx}
                  y={height - 12}
                  textAnchor="middle"
                  className="fill-slate-400 font-mono text-[10px]"
                >
                  #{idx + 1}
                </text>
                <rect
                  x={
                    samples.length === 1
                      ? padLeft
                      : cx - plotW / Math.max(samples.length - 1, 1) / 2
                  }
                  y={padTop}
                  width={
                    samples.length === 1
                      ? plotW
                      : plotW / Math.max(samples.length - 1, 1)
                  }
                  height={plotH}
                  fill="transparent"
                  onMouseEnter={() => setHoveredIndex(idx)}
                />
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}
