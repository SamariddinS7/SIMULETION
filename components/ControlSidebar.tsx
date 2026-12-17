'use client';

import React from 'react';
import { RefreshCw, RotateCcw, Shuffle } from 'lucide-react';
import {
  QUALITY_SPECS,
  QualityPreset,
  TerrainParams,
  TerrainStats,
} from '@/lib/terrain/types';

interface ControlSidebarProps {
  params: TerrainParams;
  stats: TerrainStats;
  isGenerating: boolean;
  onUpdateInstant: (patch: Partial<TerrainParams>) => void;
  onRegenerate: (nextParams?: TerrainParams) => void;
  onReset: () => void;
}

const QUALITY_OPTIONS: Array<{ id: QualityPreset; label: string }> = [
  { id: 'low', label: 'Low' },
  { id: 'medium', label: 'Medium' },
  { id: 'high', label: 'High' },
  { id: 'ultra', label: 'Ultra' },
];

export default function ControlSidebar({
  params,
  stats,
  isGenerating,
  onUpdateInstant,
  onRegenerate,
  onReset,
}: ControlSidebarProps) {
  const handleQualityChange = (quality: QualityPreset) => {
    const next = { ...params, quality };
    onUpdateInstant({ quality });
    onRegenerate(next);
  };

  const handleRandomSeed = () => {
    const nextSeed = Math.floor(1000 + Math.random() * 8999);
    const next = { ...params, seed: nextSeed };
    onUpdateInstant({ seed: nextSeed });
    onRegenerate(next);
  };

  return (
    <aside
      aria-label="Terrain Configuration Panel"
      className="w-[312px] max-w-[90vw] h-full bg-[#070E1A]/95 border-r border-slate-800/90 flex flex-col overflow-y-auto text-slate-200"
    >
      {/* Mesh Resolution / Quality */}
      <div className="px-3 py-2 border-b border-slate-800/80">
        <div className="flex items-center justify-between mb-1">
          <span className="text-xs font-medium text-slate-300">
            Terrain Resolution
          </span>
          <span className="text-[11px] font-mono tabular-nums text-cyan-400">
            {QUALITY_SPECS[params.quality].segX}×{QUALITY_SPECS[params.quality].segZ}
          </span>
        </div>
        <div
          role="group"
          aria-label="Quality Settings"
          className="grid grid-cols-4 gap-1 p-0.5 bg-[#0B1424] border border-slate-800 rounded-md"
        >
          {QUALITY_OPTIONS.map((opt) => {
            const active = params.quality === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleQualityChange(opt.id)}
                className={`py-1 px-2 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Geomorphology & Climate Sliders */}
      <div className="px-3 py-2 border-b border-slate-800/80 space-y-1.5">
        <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
          Terrain &amp; Climate Parameters
        </h2>

        {/* Mountain Height Scale */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="slider-height" className="text-slate-300">
              Mountain Height
            </label>
            <span className="font-mono tabular-nums text-cyan-300">
              {Math.round(params.maxElevationM * params.mountainHeightScale).toLocaleString()} m (
              {params.mountainHeightScale.toFixed(2)}×)
            </span>
          </div>
          <input
            id="slider-height"
            type="range"
            min={0.5}
            max={1.4}
            step={0.05}
            value={params.mountainHeightScale}
            onChange={(e) =>
              onUpdateInstant({ mountainHeightScale: Number(e.target.value) })
            }
            onMouseUp={() => onRegenerate()}
            onTouchEnd={() => onRegenerate()}
            className="w-full sim-slider"
          />
        </div>

        {/* Snow Coverage (Live Shader) */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="slider-snow" className="text-slate-300">
              Snow Coverage
            </label>
            <span className="font-mono tabular-nums text-cyan-300">
              {Math.round(params.snowCoverage * 100)}%
            </span>
          </div>
          <input
            id="slider-snow"
            type="range"
            min={0}
            max={1}
            step={0.02}
            value={params.snowCoverage}
            onChange={(e) =>
              onUpdateInstant({ snowCoverage: Number(e.target.value) })
            }
            className="w-full sim-slider"
          />
        </div>

        {/* Sea Level (Live Ocean & Shader) */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="slider-sea" className="text-slate-300">
              Sea Level
            </label>
            <span className="font-mono tabular-nums text-cyan-300">
              {params.seaLevelM >= 0 ? `+${params.seaLevelM}` : params.seaLevelM} m
            </span>
          </div>
          <input
            id="slider-sea"
            type="range"
            min={-60}
            max={280}
            step={5}
            value={params.seaLevelM}
            onChange={(e) =>
              onUpdateInstant({ seaLevelM: Number(e.target.value) })
            }
            className="w-full sim-slider"
          />
        </div>

        {/* Erosion Intensity */}
        <div>
          <div className="flex items-center justify-between text-xs mb-1">
            <label htmlFor="slider-erosion" className="text-slate-300">
              Erosion Intensity
            </label>
            <span className="font-mono tabular-nums text-cyan-300">
              {Math.round(params.erosionIntensity * 100)}%
            </span>
          </div>
          <input
            id="slider-erosion"
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={params.erosionIntensity}
            onChange={(e) =>
              onUpdateInstant({ erosionIntensity: Number(e.target.value) })
            }
            onMouseUp={() => onRegenerate()}
            onTouchEnd={() => onRegenerate()}
            className="w-full sim-slider"
          />
        </div>

        {/* Seed + Regenerate / Reset */}
        <div className="pt-0.5 space-y-2">
          <div className="flex items-center gap-2">
            <label htmlFor="input-seed" className="text-xs text-slate-400 shrink-0">
              Seed
            </label>
            <input
              id="input-seed"
              type="number"
              value={params.seed}
              onChange={(e) =>
                onUpdateInstant({ seed: Math.max(1, Number(e.target.value) || 1) })
              }
              className="w-full bg-[#0B1424] border border-slate-700/80 rounded px-2.5 py-1 text-xs font-mono tabular-nums text-slate-100 focus:outline-none focus:border-cyan-500"
            />
            <button
              type="button"
              onClick={handleRandomSeed}
              aria-label="Randomize terrain seed"
              className="p-1.5 rounded bg-[#0B1424] border border-slate-700/80 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/50 transition-colors shrink-0"
            >
              <Shuffle className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onRegenerate()}
              disabled={isGenerating}
              className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded bg-cyan-500 hover:bg-cyan-400 disabled:opacity-60 text-slate-950 font-semibold text-xs transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isGenerating ? 'animate-spin' : ''}`} />
              <span>{isGenerating ? 'Computing' : 'Regenerate'}</span>
            </button>
            <button
              type="button"
              onClick={onReset}
              className="flex items-center justify-center gap-1.5 py-1.5 px-3 rounded bg-[#0E192D] hover:bg-[#15243E] border border-slate-700 text-slate-200 font-medium text-xs transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Reset</span>
            </button>
          </div>
        </div>
      </div>

      {/* Physical Layer Toggles */}
      <div className="px-3 py-2 border-b border-slate-800/80 space-y-1">
        <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
          Environmental Layers
        </h2>
        {[
          {
            key: 'showRiver' as const,
            label: 'Rivers & Tributaries',
            checked: params.showRiver,
          },
          {
            key: 'showGlaciers' as const,
            label: 'Glaciers & Ice Fields',
            checked: params.showGlaciers,
          },
          {
            key: 'showVegetation' as const,
            label: 'Foothill Vegetation',
            checked: params.showVegetation,
          },
        ].map((item) => (
          <label
            key={item.key}
            className="flex items-center justify-between py-0.5 px-1.5 rounded hover:bg-[#0C1729] cursor-pointer text-xs"
          >
            <span className="text-slate-300">{item.label}</span>
            <input
              type="checkbox"
              checked={item.checked}
              onChange={(e) => onUpdateInstant({ [item.key]: e.target.checked })}
              className="w-3.5 h-3.5 accent-cyan-400 rounded cursor-pointer"
            />
          </label>
        ))}
      </div>

      {/* Real-Time Simulation Statistics */}
      <div className="px-3 py-1.5 space-y-1">
        <h2 className="text-xs font-semibold text-slate-300 tracking-wide">
          Terrain Statistics
        </h2>
        <dl className="grid grid-cols-2 gap-1 text-xs">
          <div className="bg-[#0B1424] border border-slate-800/90 rounded px-2 py-1">
            <dt className="text-[10px] text-slate-400">Max Peak</dt>
            <dd className="font-mono tabular-nums font-semibold text-cyan-300">
              {Math.round(stats.maxElevationM).toLocaleString()} m
            </dd>
          </div>
          <div className="bg-[#0B1424] border border-slate-800/90 rounded px-2 py-1">
            <dt className="text-[10px] text-slate-400">Mean Elev</dt>
            <dd className="font-mono tabular-nums font-semibold text-slate-100">
              {Math.round(stats.meanElevationM).toLocaleString()} m
            </dd>
          </div>
          <div className="bg-[#0B1424] border border-slate-800/90 rounded px-2 py-1">
            <dt className="text-[10px] text-slate-400">West / East Peaks</dt>
            <dd className="font-mono tabular-nums text-slate-200">
              {Math.round(stats.peakLeftM)} / {Math.round(stats.peakRightM)} m
            </dd>
          </div>
          <div className="bg-[#0B1424] border border-slate-800/90 rounded px-2 py-1">
            <dt className="text-[10px] text-slate-400">Snow &amp; Glacier</dt>
            <dd className="font-mono tabular-nums text-sky-300">
              {stats.snowGlacierAreaKm2.toFixed(1)} km²
            </dd>
          </div>
          <div className="bg-[#0B1424] border border-slate-800/90 rounded px-2 py-1">
            <dt className="text-[10px] text-slate-400">Ocean &amp; Coast</dt>
            <dd className="font-mono tabular-nums text-cyan-200">
              {stats.waterAreaKm2.toFixed(1)} km²
            </dd>
          </div>
          <div className="bg-[#0B1424] border border-slate-800/90 rounded px-2 py-1">
            <dt className="text-[10px] text-slate-400">Mesh Triangles</dt>
            <dd className="font-mono tabular-nums text-slate-200">
              {(stats.triangleCount / 1000).toFixed(1)}k
            </dd>
          </div>
        </dl>
      </div>
    </aside>
  );
}
