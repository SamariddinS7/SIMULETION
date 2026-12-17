'use client';

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Download,
  Eye,
  EyeOff,
  Mountain,
  SlidersHorizontal,
} from 'lucide-react';
import AnalysisStrip from '@/components/AnalysisStrip';
import ControlSidebar from '@/components/ControlSidebar';
import TerrainViewport from '@/components/TerrainViewport';
import {
  exportConfigJSON,
  exportHeightmap16BitPng,
  exportTerrainCSV,
  exportTerrainGLB,
  exportTerrainOBJ,
} from '@/lib/terrain/exporters';
import { generateTerrainData } from '@/lib/terrain/generator';
import { WorkerResponse } from '@/lib/terrain/terrain.worker';
import {
  AnalysisMode,
  CameraPreset,
  CursorProbe,
  DEFAULT_TERRAIN_PARAMS,
  TerrainData,
  TerrainParams,
} from '@/lib/terrain/types';

const CAMERA_PRESETS: Array<{ id: CameraPreset; label: string }> = [
  { id: 'perspective', label: 'Perspective' },
  { id: 'top', label: 'Top' },
  { id: 'front', label: 'Front' },
  { id: 'side', label: 'Side' },
];

export default function MountainSimApp() {
  const [params, setParams] = useState<TerrainParams>(DEFAULT_TERRAIN_PARAMS);
  const [terrainData, setTerrainData] = useState<TerrainData>(() =>
    generateTerrainData({ ...DEFAULT_TERRAIN_PARAMS, quality: 'medium' })
  );
  const [isGenerating, setIsGenerating] = useState(false);
  const [analysisMode, setAnalysisMode] = useState<AnalysisMode>('realistic');
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('perspective');
  const [cameraTrigger, setCameraTrigger] = useState(0);
  const [sliceAxis, setSliceAxis] = useState<'x' | 'z'>('x');
  const [slicePosNorm, setSlicePosNorm] = useState(0.42);
  const [probe, setProbe] = useState<CursorProbe | null>(null);

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [analysisCollapsed, setAnalysisCollapsed] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const workerRef = useRef<Worker | null>(null);
  const requestIdRef = useRef(0);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);

  // Initialize Web Worker for non-blocking terrain synthesis
  const runTerrainGeneration = useCallback((nextParams: TerrainParams) => {
    const reqId = ++requestIdRef.current;
    setIsGenerating(true);

    if (workerRef.current) {
      workerRef.current.postMessage({ requestId: reqId, params: nextParams });
      return;
    }

    // Async fallback if Worker cannot be instantiated
    window.setTimeout(() => {
      if (reqId !== requestIdRef.current) return;
      const data = generateTerrainData(nextParams);
      setTerrainData(data);
      setIsGenerating(false);
    }, 0);
  }, []);

  useEffect(() => {
    let worker: Worker | null = null;
    try {
      worker = new Worker(
        new URL('../lib/terrain/terrain.worker.ts', import.meta.url)
      );
      worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
        if (event.data.requestId !== requestIdRef.current) return;
        setTerrainData(event.data.data);
        setIsGenerating(false);
      };
      worker.onerror = () => {
        worker?.terminate();
        workerRef.current = null;
        setIsGenerating(false);
      };
      workerRef.current = worker;
      // Upgrade initial medium mesh to High quality asynchronously off-thread
      const reqId = ++requestIdRef.current;
      worker.postMessage({ requestId: reqId, params: DEFAULT_TERRAIN_PARAMS });
    } catch {
      workerRef.current = null;
    }

    return () => {
      worker?.terminate();
      workerRef.current = null;
    };
  }, []);

  // Keyboard shortcut 'H' for Zen / full viewport inspection
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === 'h') {
        setZenMode((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Close export dropdown on outside click
  useEffect(() => {
    if (!exportMenuOpen) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        exportMenuRef.current &&
        !exportMenuRef.current.contains(e.target as Node)
      ) {
        setExportMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [exportMenuOpen]);

  const handleUpdateInstant = useCallback((patch: Partial<TerrainParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleRegenerate = useCallback(
    (override?: TerrainParams) => {
      const target = override ?? params;
      runTerrainGeneration(target);
    },
    [params, runTerrainGeneration]
  );

  const handleReset = useCallback(() => {
    setParams(DEFAULT_TERRAIN_PARAMS);
    setAnalysisMode('realistic');
    setCameraPreset('perspective');
    setCameraTrigger((c) => c + 1);
    runTerrainGeneration(DEFAULT_TERRAIN_PARAMS);
  }, [runTerrainGeneration]);

  const handleSelectCamera = (preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraTrigger((c) => c + 1);
  };

  const handleExport = async (
    kind: 'png16' | 'obj' | 'glb' | 'csv' | 'json'
  ) => {
    setExportBusy(kind);
    try {
      if (kind === 'png16') exportHeightmap16BitPng(terrainData, params.seed);
      else if (kind === 'obj') exportTerrainOBJ(terrainData, params.seed);
      else if (kind === 'glb') await exportTerrainGLB(terrainData, params);
      else if (kind === 'csv') exportTerrainCSV(terrainData, params.seed);
      else exportConfigJSON(params, terrainData);
    } finally {
      setExportBusy(null);
      setExportMenuOpen(false);
    }
  };

  return (
    <div
      data-state={isGenerating ? 'generating' : 'ready'}
      data-mode={analysisMode}
      className="w-screen h-screen flex flex-col bg-[#060B14] text-slate-100 overflow-hidden"
    >
      {/* Top Bar: 3-Zone Scientific Header */}
      <header className="h-12 px-4 border-b border-slate-800/90 bg-[#070E1A] flex items-center justify-between gap-4 shrink-0 z-20">
        {/* Zone 1: Single-line Brand Title + Config Toggle */}
        <div className="flex items-center gap-3 shrink-0">
          {!zenMode && (
            <button
              type="button"
              onClick={() => setSidebarOpen((v) => !v)}
              aria-label={sidebarOpen ? 'Hide configuration panel' : 'Show configuration panel'}
              aria-expanded={sidebarOpen}
              className="p-1.5 rounded bg-[#0B1424] border border-slate-800 text-slate-300 hover:text-cyan-300 hover:border-cyan-500/40 transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          )}
          <div className="flex items-center gap-2 whitespace-nowrap shrink-0">
            <Mountain className="w-4 h-4 text-cyan-400" />
            <span className="text-sm font-semibold tracking-tight text-slate-100">
              AlpineTwin 3D
            </span>
          </div>
          <span className="hidden md:inline text-xs font-mono tabular-nums text-slate-400 whitespace-nowrap">
            10 km × 6 km · Max {Math.round(terrainData.stats.maxElevationM).toLocaleString()} m
          </span>
        </div>

        {/* Zone 2: Camera View Presets */}
        <nav
          aria-label="Camera Presets"
          className="hidden sm:flex items-center gap-1 p-1 bg-[#0B1424] border border-slate-800 rounded-md shrink-0"
        >
          {CAMERA_PRESETS.map((p) => {
            const active = cameraPreset === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectCamera(p.id)}
                className={`px-2.5 py-1 text-xs font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {p.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Primary Export & Zen View Actions */}
        <div className="flex items-center gap-2 shrink-0">
          <div ref={exportMenuRef} className="relative">
            <button
              type="button"
              onClick={() => setExportMenuOpen((v) => !v)}
              aria-expanded={exportMenuOpen}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Export</span>
            </button>

            {exportMenuOpen && (
              <div
                role="menu"
                aria-label="Export terrain data"
                className="absolute right-0 mt-1.5 w-52 bg-[#0A1322] border border-slate-700/90 rounded-md shadow-xl py-1 z-30"
              >
                {[
                  { id: 'png16' as const, label: 'Heightmap (16-bit PNG)' },
                  { id: 'obj' as const, label: '3D Mesh (.OBJ)' },
                  { id: 'glb' as const, label: '3D Scene (.GLB / GLTF)' },
                  { id: 'csv' as const, label: 'Elevation Grid (.CSV)' },
                  { id: 'json' as const, label: 'Config & Stats (.JSON)' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    role="menuitem"
                    type="button"
                    disabled={exportBusy !== null}
                    onClick={() => handleExport(opt.id)}
                    className="w-full text-left px-3 py-2 text-xs text-slate-200 hover:bg-cyan-500/15 hover:text-cyan-300 transition-colors flex items-center justify-between"
                  >
                    <span>{opt.label}</span>
                    {exportBusy === opt.id && (
                      <span className="text-[11px] font-mono text-cyan-400">...</span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <button
            type="button"
            onClick={() => setZenMode((v) => !v)}
            aria-label={zenMode ? 'Show simulation panels' : 'Hide panels for full viewport'}
            className="flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-[#0B1424] border border-slate-800 text-xs text-slate-300 hover:text-cyan-300 transition-colors whitespace-nowrap shrink-0"
          >
            {zenMode ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
            <span className="hidden md:inline">{zenMode ? 'Show UI' : 'Zen View'}</span>
          </button>
        </div>
      </header>

      {/* Main Workspace: Left Config Sidebar + Large 3D Viewport */}
      <div className="flex-1 min-h-0 flex relative">
        {!zenMode && sidebarOpen && (
          <div className="h-full z-20 shrink-0 absolute md:relative left-0 top-0 bottom-0">
            <ControlSidebar
              params={params}
              stats={terrainData.stats}
              isGenerating={isGenerating}
              onUpdateInstant={handleUpdateInstant}
              onRegenerate={handleRegenerate}
              onReset={handleReset}
            />
          </div>
        )}

        {/* Primary 3D Viewport Stage */}
        <div className="flex-1 min-w-0 h-full relative">
          <TerrainViewport
            terrainData={terrainData}
            params={params}
            analysisMode={analysisMode}
            cameraPreset={cameraPreset}
            cameraTrigger={cameraTrigger}
            sliceAxis={sliceAxis}
            slicePosNorm={slicePosNorm}
            onProbeChange={setProbe}
          />

          {/* Top-Left Compact Status & Scale Readout */}
          <div className="pointer-events-none absolute top-3 left-3 bg-[#070E1A]/90 border border-slate-800/90 rounded px-3 py-1.5 text-xs font-mono tabular-nums text-slate-300 flex items-center gap-3">
            <span>
              Status:{' '}
              <strong className="font-semibold text-cyan-300">
                {isGenerating ? 'Synthesizing Mesh' : 'Simulation Ready'}
              </strong>
            </span>
            <span className="text-slate-600">|</span>
            <span>
              Build: {mounted ? `${terrainData.stats.generationMs.toFixed(0)} ms` : '—'}
            </span>
          </div>

          {/* Mobile Camera Preset Strip */}
          <div className="sm:hidden absolute top-14 left-3 flex items-center gap-1 p-1 bg-[#070E1A]/90 border border-slate-800 rounded">
            {CAMERA_PRESETS.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => handleSelectCamera(p.id)}
                className={`px-2 py-1 text-[11px] rounded ${
                  cameraPreset === p.id
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-slate-400'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {/* Live Cursor Elevation & Terrain Probe Readout */}
          <div
            data-testid="cursor-elevation-indicator"
            className="pointer-events-none absolute bottom-3 left-3 bg-[#070E1A]/92 border border-slate-800/90 rounded px-3 py-2 text-xs font-mono tabular-nums"
          >
            {probe ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-200">
                <span>
                  Elev:{' '}
                  <strong className="text-cyan-300 font-semibold">
                    {Math.round(probe.elevationM).toLocaleString()} m
                  </strong>
                </span>
                <span className="text-slate-600">·</span>
                <span>Slope: {probe.slopeDeg.toFixed(1)}°</span>
                <span className="text-slate-600">·</span>
                <span>
                  X: {Math.round(probe.xM)} m / Z: {Math.round(probe.zM)} m
                </span>
                <span className="text-slate-600">·</span>
                <span className="font-sans text-sky-300">{probe.biome}</span>
              </div>
            ) : (
              <span className="font-sans text-slate-400">
                Move cursor over terrain to inspect elevation, slope, and biome · Drag to orbit · Scroll to zoom
              </span>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Analysis & Cross-Section Strip */}
      {!zenMode && (
        <AnalysisStrip
          terrainData={terrainData}
          params={params}
          analysisMode={analysisMode}
          onModeChange={setAnalysisMode}
          sliceAxis={sliceAxis}
          onSliceAxisChange={setSliceAxis}
          slicePosNorm={slicePosNorm}
          onSlicePosChange={setSlicePosNorm}
          collapsed={analysisCollapsed}
          onToggleCollapsed={() => setAnalysisCollapsed((v) => !v)}
        />
      )}
    </div>
  );
}
