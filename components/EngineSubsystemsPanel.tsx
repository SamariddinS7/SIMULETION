'use client';

import React from 'react';
import { Flame, Mountain, Layers, X, Activity } from 'lucide-react';
import type { UiLanguage } from '@/lib/sim/types';

export interface EngineSubsystemsTelemetry {
  activeRigidBodies: number;
  sleepingBodies: number;
  totalDebrisSpawned: number;
  softBodyVertices: number;
  carvedVolumeM3: number;
  carveOpsCount: number;
  rawVertexCount: number;
  optimizedVertexCount: number;
  dedupSavingsPct: number;
  triangleCount: number;
  navTilesTracked: number;
  navDirtyPending: number;
  navRebuiltTotal: number;
  crowdAgents: number;
  crowdEvacuating: number;
  activeParticles: number;
  explosionsTriggered: number;
  fpsEstimate: number;
}

interface EngineSubsystemsPanelProps {
  open: boolean;
  uiLang: UiLanguage;
  telemetry: EngineSubsystemsTelemetry;
  onClose: () => void;
  onTriggerExplosion: () => void;
  onCarveCave: () => void;
  onFocusCave: () => void;
}

export default function EngineSubsystemsPanel({
  open,
  uiLang,
  telemetry,
  onClose,
  onTriggerExplosion,
  onCarveCave,
  onFocusCave,
}: EngineSubsystemsPanelProps) {
  if (!open) return null;
  const isUz = uiLang === 'uz';

  return (
    <section
      aria-label={isUz ? 'AAA Engine Subtizimlari' : 'AAA Engine Subsystems'}
      data-testid="engine-subsystems-panel"
      className="fixed bottom-28 right-5 z-30 w-80 max-w-[92vw] rounded-xl bg-[#0B0E17]/95 border border-slate-700 text-slate-100 shadow-2xl overflow-hidden"
    >
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-slate-800">
        <div className="flex items-center gap-2">
          <Activity className="w-4 h-4 text-cyan-400" />
          <h2 className="text-xs font-semibold tracking-wide text-slate-100">
            {isUz ? 'Simulyatsiya Yadro Tizimlari' : 'Simulation Core Subsystems'}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label={isUz ? 'Yopish' : 'Close'}
          className="p-1 rounded hover:bg-slate-800 text-slate-400 hover:text-slate-200 transition-colors"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="p-3 space-y-2.5 text-[11px]">
        {/* Primary Live Interactive Destruction Actions */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            data-testid="btn-trigger-explosion"
            onClick={onTriggerExplosion}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-orange-600/90 hover:bg-orange-500 text-white font-medium transition-colors"
          >
            <Flame className="w-3.5 h-3.5" />
            <span>{isUz ? 'Portlash testi' : 'Blast Test'}</span>
          </button>
          <button
            type="button"
            data-testid="btn-carve-cave"
            onClick={onCarveCave}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-cyan-700/90 hover:bg-cyan-600 text-white font-medium transition-colors"
          >
            <Mountain className="w-3.5 h-3.5" />
            <span>{isUz ? 'G‘or kesish' : 'Carve Cave'}</span>
          </button>
        </div>

        <button
          type="button"
          data-testid="btn-focus-cave"
          onClick={onFocusCave}
          className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-700 bg-[#07090E] hover:bg-slate-800 text-slate-200 font-medium transition-colors"
        >
          <Layers className="w-3.5 h-3.5 text-amber-400" />
          <span>{isUz ? 'Voxel G‘or & Fizikani ko‘rish' : 'Focus Voxel Cave & Physics'}</span>
        </button>

        {/* Compact Live Metrics Grid */}
        <div className="grid grid-cols-2 gap-1.5 font-mono text-[10px]">
          <div className="rounded-lg bg-[#07090E] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-400 font-sans">Jolt 6-DOF / Soft</div>
            <div className="text-slate-100 tabular-nums mt-0.5">
              {telemetry.activeRigidBodies} {isUz ? 'aktiv' : 'act'} · {telemetry.softBodyVertices}v
            </div>
          </div>

          <div className="rounded-lg bg-[#07090E] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-400 font-sans">Voxel SDF (Transvoxel)</div>
            <div className="text-cyan-300 tabular-nums mt-0.5">
              -{telemetry.carvedVolumeM3} m³ ({telemetry.carveOpsCount}x)
            </div>
          </div>

          <div className="rounded-lg bg-[#07090E] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-400 font-sans">meshoptimizer LOD</div>
            <div className="text-emerald-300 tabular-nums mt-0.5">
              {telemetry.triangleCount} tri · -{telemetry.dedupSavingsPct}%
            </div>
          </div>

          <div className="rounded-lg bg-[#07090E] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-400 font-sans">Recast TileCache</div>
            <div className="text-amber-300 tabular-nums mt-0.5">
              {telemetry.navRebuiltTotal} {isUz ? 'qayta' : 'rebuilt'} · {telemetry.crowdAgents} NPC
            </div>
          </div>

          <div className="rounded-lg bg-[#07090E] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-400 font-sans">Effekseer VFX</div>
            <div className="text-orange-300 tabular-nums mt-0.5">
              {telemetry.activeParticles} pt · {telemetry.explosionsTriggered}💥
            </div>
          </div>

          <div className="rounded-lg bg-[#07090E] border border-slate-800 px-2 py-1.5">
            <div className="text-slate-400 font-sans">Frame Rate (PBR)</div>
            <div className="text-slate-100 tabular-nums mt-0.5">
              {telemetry.fpsEstimate} FPS
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
