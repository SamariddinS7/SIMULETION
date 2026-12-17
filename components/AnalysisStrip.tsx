'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { extractCrossSection } from '@/lib/terrain/generator';
import { AnalysisMode, TerrainData, TerrainParams } from '@/lib/terrain/types';

interface AnalysisStripProps {
  terrainData: TerrainData;
  params: TerrainParams;
  analysisMode: AnalysisMode;
  onModeChange: (mode: AnalysisMode) => void;
  sliceAxis: 'x' | 'z';
  onSliceAxisChange: (axis: 'x' | 'z') => void;
  slicePosNorm: number;
  onSlicePosChange: (pos: number) => void;
  collapsed: boolean;
  onToggleCollapsed: () => void;
}

const MODES: Array<{ id: AnalysisMode; label: string }> = [
  { id: 'realistic', label: 'Realistic 3D' },
  { id: 'heightmap', label: 'Heightmap' },
  { id: 'heatmap', label: 'Elevation Heatmap' },
  { id: 'slope', label: 'Slope Analysis' },
  { id: 'wireframe', label: 'Wireframe' },
  { id: 'drainage', label: 'Water Drainage' },
  { id: 'snow_glacier', label: 'Snow & Glacier' },
  { id: 'cross_section', label: 'Cross-Section' },
];

type ThumbKind = 'heightmap' | 'heatmap' | 'slope' | 'drainage';

function paintMiniAnalysisMap(
  canvas: HTMLCanvasElement,
  data: TerrainData,
  kind: ThumbKind
) {
  const w = 132;
  const h = 76;
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.createImageData(w, h);
  const maxE = Math.max(500, data.stats.maxElevationM);

  const stepC = Math.max(1, Math.floor(data.cols / w));
  const stepR = Math.max(1, Math.floor(data.rows / h));

  for (let py = 0; py < h; py++) {
    const r0 = Math.min(data.rows - 1, Math.floor((py / (h - 1)) * (data.rows - 1)));
    const rMax = Math.min(data.rows - 1, r0 + stepR);
    for (let px = 0; px < w; px++) {
      const c0 = Math.min(data.cols - 1, Math.floor((px / (w - 1)) * (data.cols - 1)));
      const cMax = Math.min(data.cols - 1, c0 + stepC);
      const idx = r0 * data.cols + c0;
      const e = data.elevations[idx];

      let sl = data.slopesDeg[idx];
      let fl = data.flowAccum[idx];
      if (kind === 'drainage' || kind === 'slope') {
        for (let rr = r0; rr <= rMax; rr++) {
          for (let cc = c0; cc <= cMax; cc++) {
            const sIdx = rr * data.cols + cc;
            if (kind === 'drainage' && data.flowAccum[sIdx] > fl) fl = data.flowAccum[sIdx];
            if (kind === 'slope' && data.slopesDeg[sIdx] > sl) sl = data.slopesDeg[sIdx];
          }
        }
      }

      let R = 0;
      let G = 0;
      let B = 0;

      if (kind === 'heightmap') {
        const g = Math.max(0, Math.min(255, Math.round(Math.pow(Math.max(0, e) / maxE, 0.78) * 255)));
        R = g; G = g; B = g;
      } else if (kind === 'heatmap') {
        const t = Math.max(0, Math.min(1, (e + 40) / (maxE + 40)));
        if (t < 0.25) {
          const k = t / 0.25;
          R = Math.round(10 + k * 14); G = Math.round(45 + k * 120); B = Math.round(110 + k * 85);
        } else if (t < 0.5) {
          const k = (t - 0.25) / 0.25;
          R = Math.round(24 + k * 190); G = Math.round(165 + k * 45); B = Math.round(195 - k * 140);
        } else if (t < 0.8) {
          const k = (t - 0.5) / 0.3;
          R = Math.round(214 + k * 34); G = Math.round(210 - k * 115); B = Math.round(55 - k * 25);
        } else {
          const k = (t - 0.8) / 0.2;
          R = Math.round(248); G = Math.round(95 + k * 150); B = Math.round(30 + k * 215);
        }
      } else if (kind === 'slope') {
        const t = Math.pow(Math.max(0, Math.min(1, sl / 84)), 1.65);
        if (t < 0.28) {
          const k = t / 0.28;
          R = Math.round(14 + k * 4);
          G = Math.round(24 + k * 130);
          B = Math.round(88 + k * 112);
        } else if (t < 0.54) {
          const k = (t - 0.28) / 0.26;
          R = Math.round(18 + k * 44);
          G = Math.round(154 + k * 46);
          B = Math.round(200 - k * 105);
        } else if (t < 0.80) {
          const k = (t - 0.54) / 0.26;
          R = Math.round(62 + k * 183);
          G = Math.round(200 - k * 35);
          B = Math.round(95 - k * 65);
        } else {
          const k = (t - 0.80) / 0.20;
          R = Math.round(245 - k * 10);
          G = Math.round(165 - k * 125);
          B = Math.round(30 + k * 56);
        }
      } else {
        const norm = Math.max(0, Math.min(1, (fl - 0.12) / 0.62));
        const glow = Math.pow(norm, 0.7);
        R = Math.round(7 + glow * 72);
        G = Math.round(15 + glow * 218);
        B = Math.round(32 + glow * 223);
      }

      const p = (py * w + px) * 4;
      img.data[p] = R;
      img.data[p + 1] = G;
      img.data[p + 2] = B;
      img.data[p + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

export default function AnalysisStrip({
  terrainData,
  params,
  analysisMode,
  onModeChange,
  sliceAxis,
  onSliceAxisChange,
  slicePosNorm,
  onSlicePosChange,
  collapsed,
  onToggleCollapsed,
}: AnalysisStripProps) {
  const heightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const heatCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const slopeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const flowCanvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    if (collapsed) return;
    if (heightCanvasRef.current) paintMiniAnalysisMap(heightCanvasRef.current, terrainData, 'heightmap');
    if (heatCanvasRef.current) paintMiniAnalysisMap(heatCanvasRef.current, terrainData, 'heatmap');
    if (slopeCanvasRef.current) paintMiniAnalysisMap(slopeCanvasRef.current, terrainData, 'slope');
    if (flowCanvasRef.current) paintMiniAnalysisMap(flowCanvasRef.current, terrainData, 'drainage');
  }, [terrainData, collapsed]);

  const profileSamples = useMemo(
    () => extractCrossSection(terrainData, sliceAxis, slicePosNorm, 180),
    [terrainData, sliceAxis, slicePosNorm]
  );

  const sliceOffsetM = Math.round(
    (slicePosNorm - 0.5) * (sliceAxis === 'x' ? terrainData.depthM : terrainData.widthM)
  );

  // Build SVG path for the 2D geological cross-section profile
  const { polyPoints, areaPath, seaLineY, maxProfileElev } = useMemo(() => {
    const w = 520;
    const h = 104;
    const maxE = Math.max(1000, terrainData.stats.maxElevationM * 1.05);
    const minE = -60;
    const toX = (i: number) => (i / Math.max(1, profileSamples.length - 1)) * w;
    const toY = (e: number) => h - ((e - minE) / (maxE - minE)) * (h - 10) - 4;

    const pts = profileSamples.map((s, i) => `${toX(i).toFixed(1)},${toY(s.elevationM).toFixed(1)}`);
    const line = pts.join(' ');
    const area = `M 0,${h} L ${pts.join(' L ')} L ${w},${h} Z`;
    const seaY = toY(params.seaLevelM);
    const maxP = profileSamples.reduce((m, s) => Math.max(m, s.elevationM), -Infinity);
    return { polyPoints: line, areaPath: area, seaLineY: seaY, maxProfileElev: maxP };
  }, [profileSamples, terrainData.stats.maxElevationM, params.seaLevelM]);

  return (
    <section
      aria-label="Terrain Analysis Modes and Cross-Section"
      className="bg-[#070E1A]/95 border-t border-slate-800/90 text-slate-200 shrink-0"
    >
      {/* Mode Ribbon */}
      <div className="flex items-center justify-between gap-3 px-4 py-2 border-b border-slate-800/70 overflow-x-auto">
        <div role="tablist" aria-label="Visualization Modes" className="flex items-center gap-1.5">
          {MODES.map((m) => {
            const active = analysisMode === m.id;
            return (
              <button
                key={m.id}
                role="tab"
                type="button"
                aria-selected={active}
                onClick={() => onModeChange(m.id)}
                className={`px-2.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-300 border border-cyan-500/45'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-[#0D182C] border border-transparent'
                }`}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-expanded={!collapsed}
          className="flex items-center gap-1 px-2.5 py-1 rounded text-xs text-slate-300 hover:text-cyan-300 bg-[#0B1424] border border-slate-800 whitespace-nowrap shrink-0"
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>{collapsed ? 'Show Analysis' : 'Hide Analysis'}</span>
        </button>
      </div>

      {/* Expandable Bottom Analysis Strip: 4 Live Mini-Maps + Cross-Section Profile */}
      {!collapsed && (
        <div className="px-4 py-2.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
          {/* 4 Clickable Live Mini-Map Previews */}
          <div className="lg:col-span-6 grid grid-cols-4 gap-2">
            {[
              { id: 'heightmap' as const, label: 'Heightmap', ref: heightCanvasRef },
              { id: 'heatmap' as const, label: 'Elevation', ref: heatCanvasRef },
              { id: 'slope' as const, label: 'Slope Map', ref: slopeCanvasRef },
              { id: 'drainage' as const, label: 'Drainage', ref: flowCanvasRef },
            ].map((item) => {
              const active = analysisMode === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onModeChange(item.id)}
                  className={`group text-left rounded overflow-hidden border transition-colors bg-[#09111F] ${
                    active
                      ? 'border-cyan-400'
                      : 'border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <canvas
                    ref={item.ref}
                    className="w-full h-[54px] block object-cover"
                  />
                  <div className="px-2 py-1 text-[11px] font-medium text-slate-300 group-hover:text-cyan-300 truncate">
                    {item.label}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive Cross-Section Profile View */}
          <div className="lg:col-span-6 bg-[#09111F] border border-slate-800 rounded p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
              <div className="flex items-center gap-2 text-xs">
                <span className="font-semibold text-slate-200">
                  Cross-Section Profile
                </span>
                <span className="font-mono tabular-nums text-[11px] text-cyan-300">
                  {sliceAxis === 'x' ? `Z = ${sliceOffsetM} m` : `X = ${sliceOffsetM} m`} · Peak{' '}
                  {Math.round(maxProfileElev).toLocaleString()} m
                </span>
              </div>
              <div className="flex items-center gap-2">
                <div className="flex items-center p-0.5 bg-[#060B14] border border-slate-800 rounded text-[11px]">
                  <button
                    type="button"
                    onClick={() => {
                      onSliceAxisChange('x');
                      if (analysisMode !== 'cross_section') onModeChange('cross_section');
                    }}
                    className={`px-2 py-0.5 rounded whitespace-nowrap ${
                      sliceAxis === 'x' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    East–West
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSliceAxisChange('z');
                      if (analysisMode !== 'cross_section') onModeChange('cross_section');
                    }}
                    className={`px-2 py-0.5 rounded whitespace-nowrap ${
                      sliceAxis === 'z' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400'
                    }`}
                  >
                    North–South
                  </button>
                </div>
                <input
                  aria-label="Cross-section slice position"
                  type="range"
                  min={0.05}
                  max={0.95}
                  step={0.01}
                  value={slicePosNorm}
                  onChange={(e) => {
                    onSlicePosChange(Number(e.target.value));
                    if (analysisMode !== 'cross_section') onModeChange('cross_section');
                  }}
                  className="w-24 sim-slider"
                />
              </div>
            </div>

            <svg
              viewBox="0 0 520 104"
              className="w-full h-[64px] block bg-[#050911] rounded border border-slate-800/70"
              preserveAspectRatio="none"
            >
              <defs>
                <linearGradient id="crossGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.06" />
                </linearGradient>
              </defs>
              {/* Sea level reference line */}
              <line
                x1="0"
                y1={seaLineY}
                x2="520"
                y2={seaLineY}
                stroke="#0284c7"
                strokeWidth="1"
                strokeDasharray="4 3"
              />
              <path d={areaPath} fill="url(#crossGrad)" />
              <polyline
                fill="none"
                stroke="#38bdf8"
                strokeWidth="2"
                points={polyPoints}
              />
            </svg>
          </div>
        </div>
      )}
    </section>
  );
}
