'use client';

import React from 'react';
import { TelemetryTimeSeriesPoint } from '@/lib/hydro/physics/WaterMeasurements';
import type { UiLanguage } from '@/lib/sim/types';

interface MiniChartProps {
  title: string;
  unit: string;
  minLabel: string;
  maxLabel: string;
  data: TelemetryTimeSeriesPoint[];
  series: Array<{
    label: string;
    color: string;
    accessor: (p: TelemetryTimeSeriesPoint) => number;
  }>;
}

function MiniTimeChart({ title, unit, minLabel, maxLabel, data, series }: MiniChartProps) {
  const width = 260;
  const height = 74;
  const padX = 6;
  const padY = 8;

  let minV = Infinity;
  let maxV = -Infinity;
  for (const p of data) {
    for (const s of series) {
      const val = s.accessor(p);
      if (Number.isFinite(val)) {
        if (val < minV) minV = val;
        if (val > maxV) maxV = val;
      }
    }
  }
  if (!Number.isFinite(minV) || !Number.isFinite(maxV)) {
    minV = 0;
    maxV = 1;
  }
  if (Math.abs(maxV - minV) < 1e-4) {
    maxV = minV + 1;
  }

  const buildPath = (accessor: (p: TelemetryTimeSeriesPoint) => number): string => {
    if (data.length === 0) return '';
    if (data.length === 1) {
      const y = height - padY - ((accessor(data[0]) - minV) / (maxV - minV)) * (height - padY * 2);
      return `${padX},${y.toFixed(1)} ${width - padX},${y.toFixed(1)}`;
    }
    return data
      .map((p, idx) => {
        const x = padX + (idx / (data.length - 1)) * (width - padX * 2);
        const norm = (accessor(p) - minV) / (maxV - minV);
        const y = height - padY - norm * (height - padY * 2);
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  };

  const latest = data[data.length - 1];

  return (
    <div className="bg-slate-900/90 border border-slate-800 rounded-lg p-2">
      <div className="flex items-center justify-between text-[10px] font-mono mb-1">
        <span className="text-slate-300 font-semibold uppercase">{title}</span>
        <span className="text-slate-400">
          {latest
            ? `${series.map((s) => s.accessor(latest).toFixed(1)).join(' / ')} ${unit}`
            : `0.0 ${unit}`}
        </span>
      </div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="w-full h-16 bg-slate-950/80 rounded border border-slate-800/80"
      >
        <line
          x1={padX}
          y1={height / 2}
          x2={width - padX}
          y2={height / 2}
          stroke="#1e293b"
          strokeDasharray="3 3"
          strokeWidth="1"
        />
        {series.map((s) => (
          <polyline
            key={s.label}
            fill="none"
            stroke={s.color}
            strokeWidth="1.75"
            points={buildPath(s.accessor)}
          />
        ))}
      </svg>
      <div className="flex items-center justify-between text-[9px] font-mono text-slate-500 mt-1">
        <span>
          {minLabel} {minV.toFixed(1)}
        </span>
        <div className="flex items-center gap-2">
          {series.map((s) => (
            <span key={s.label} className="flex items-center gap-1">
              <span
                className="inline-block w-2 h-0.5"
                style={{ backgroundColor: s.color }}
              />
              {s.label}
            </span>
          ))}
        </div>
        <span>
          {maxLabel} {maxV.toFixed(1)}
        </span>
      </div>
    </div>
  );
}

export default function HydroTelemetryCharts({
  history,
  uiLang = 'uz',
}: {
  history: TelemetryTimeSeriesPoint[];
  uiLang?: UiLanguage;
}) {
  const isUz = uiLang === 'uz';
  const minLabel = isUz ? 'min' : 'min';
  const maxLabel = isUz ? 'maks' : 'max';

  return (
    <div
      data-testid="hydro-telemetry-charts"
      className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-2.5"
    >
      <MiniTimeChart
        title={isUz ? 'Suv sathi' : 'Water Elevation'}
        unit="m"
        minLabel={minLabel}
        maxLabel={maxLabel}
        data={history}
        series={[
          { label: isUz ? 'Hovuz' : 'Pool', color: '#22d3ee', accessor: (p) => p.poolElevationM },
          {
            label: isUz ? 'Pastki' : 'Tail',
            color: '#38bdf8',
            accessor: (p) => p.tailwaterElevationM,
          },
        ]}
      />
      <MiniTimeChart
        title={isUz ? 'Suv sarfi Q' : 'Discharge Q'}
        unit="m³/s"
        minLabel={minLabel}
        maxLabel={maxLabel}
        data={history}
        series={[
          { label: isUz ? 'Kirish' : 'In', color: '#34d399', accessor: (p) => p.qInflowM3s },
          { label: isUz ? 'Chiqish' : 'Out', color: '#fbbf24', accessor: (p) => p.qOutflowTotalM3s },
        ]}
      />
      <MiniTimeChart
        title={isUz ? 'Oqim va darvozalar' : 'Flow Speed & Gates'}
        unit=""
        minLabel={minLabel}
        maxLabel={maxLabel}
        data={history}
        series={[
          {
            label: 'Vmax m/s',
            color: '#f87171',
            accessor: (p) => p.maxVelocityMps,
          },
          {
            label: isUz ? 'Darvoza %' : 'Gate %',
            color: '#a78bfa',
            accessor: (p) => p.gateAvgOpenPct,
          },
        ]}
      />
      <MiniTimeChart
        title={isUz ? 'Suv ombori hajmi' : 'Reservoir Volume'}
        unit="Mm³"
        minLabel={minLabel}
        maxLabel={maxLabel}
        data={history}
        series={[
          {
            label: isUz ? 'Hajm' : 'Vol',
            color: '#60a5fa',
            accessor: (p) => p.reservoirVolumeM3 / 1e6,
          },
        ]}
      />
    </div>
  );
}
