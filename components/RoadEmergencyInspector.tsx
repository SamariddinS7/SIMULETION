'use client';

import React from 'react';
import {
  AlertTriangle,
  Ban,
  Camera,
  CheckCircle2,
  Navigation,
  ShieldAlert,
  Trash2,
  Users,
  Waves,
  X,
} from 'lucide-react';
import { UI_STRINGS } from '@/lib/i18n/ui';
import { RoadHitInfo } from '@/lib/sim/worldInfrastructure';
import {
  computeRoadFloodDepthM,
  RoadblockSpec,
  WorldLifeState,
} from '@/lib/sim/worldLife';
import {
  HydrologicalScenarioId,
  ScenarioDefinition,
  UiLanguage,
  WeatherPresetId,
} from '@/lib/sim/types';

interface RoadEmergencyInspectorProps {
  selectedRoad: RoadHitInfo | null;
  roadblocks: RoadblockSpec[];
  manualEvacuation: boolean;
  worldLife: WorldLifeState;
  scenario: ScenarioDefinition;
  floodWaterRiseM: number;
  landslideActive: boolean;
  hydrologicalMode: HydrologicalScenarioId;
  weatherPreset: WeatherPresetId;
  uiLang: UiLanguage;
  onToggleRoadblock: (hit: RoadHitInfo) => void;
  onClearRoadblocks: () => void;
  onToggleEvacuation: () => void;
  onFocusCamera: (x: number, z: number) => void;
  onDismiss: () => void;
}

export default function RoadEmergencyInspector({
  selectedRoad,
  roadblocks,
  manualEvacuation,
  worldLife,
  scenario,
  floodWaterRiseM,
  landslideActive,
  hydrologicalMode,
  weatherPreset,
  uiLang,
  onToggleRoadblock,
  onClearRoadblocks,
  onToggleEvacuation,
  onFocusCamera,
  onDismiss,
}: RoadEmergencyInspectorProps) {
  const t = UI_STRINGS[uiLang].roadInspector;

  // Compact active-closures bar when no road is currently selected but closures or evacuation are live
  if (!selectedRoad) {
    if (roadblocks.length === 0 && !manualEvacuation) return null;
    return (
      <div
        data-testid="road-emergency-summary-bar"
        className="fixed left-3 bottom-28 sm:bottom-32 z-20 flex items-center gap-2.5 px-3 py-2 rounded-xl bg-[#0B0E17]/95 border border-amber-500/40 shadow-2xl text-xs text-slate-100 pointer-events-auto"
      >
        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
        <div className="flex items-center gap-3 font-mono text-[11px]">
          <span>
            {t.activeBlocksSummary}: <strong className="text-amber-300">{roadblocks.length}</strong>
          </span>
          <span className="text-slate-500">·</span>
          <span>
            {t.reroutedLabel}: <strong className="text-cyan-300">{worldLife.reroutedVehicleCount}</strong>
          </span>
        </div>
        {roadblocks.length > 0 && (
          <button
            type="button"
            onClick={onClearRoadblocks}
            className="ml-1 inline-flex items-center gap-1 px-2 py-1 rounded-md bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 transition-colors"
          >
            <Trash2 className="w-3 h-3 text-rose-400" />
            <span>{t.clearAllBlocksBtn}</span>
          </button>
        )}
        {manualEvacuation && (
          <button
            type="button"
            onClick={onToggleEvacuation}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-500/20 hover:bg-rose-500/30 border border-rose-500/40 text-[11px] font-medium text-rose-200 transition-colors"
          >
            <Users className="w-3 h-3" />
            <span>{t.stopEvacBtn}</span>
          </button>
        )}
      </div>
    );
  }

  const isClosed = roadblocks.some(
    (rb) =>
      rb.roadId === selectedRoad.roadId &&
      (selectedRoad.isBridge || Math.hypot(rb.x - selectedRoad.x, rb.z - selectedRoad.z) <= 34)
  );
  const floodDepthM = computeRoadFloodDepthM(
    selectedRoad,
    floodWaterRiseM,
    landslideActive,
    hydrologicalMode,
    weatherPreset,
    scenario
  );
  const isFlooded = floodDepthM >= 0.15;
  const stoppedVehicles = worldLife.vehicles.filter(
    (v) => v.behavior === 'blocked_hazard'
  ).length;

  const kindLabel =
    t.kinds[selectedRoad.kind] ?? t.titleFallback;
  const districtLabel =
    t.districts[selectedRoad.district as keyof typeof t.districts] ??
    selectedRoad.district;

  const statusTone = isClosed
    ? 'border-amber-500/50 bg-amber-500/15 text-amber-300'
    : isFlooded
      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-300'
      : 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';

  const statusText = isClosed
    ? t.statusClosed
    : isFlooded
      ? t.statusFlooded
      : t.statusOpen;

  return (
    <section
      data-testid="road-emergency-inspector"
      aria-label={kindLabel}
      className="fixed left-3 bottom-28 sm:bottom-32 z-20 w-[332px] max-w-[calc(100vw-24px)] rounded-xl bg-[#0B0E17]/95 border border-slate-700/80 shadow-2xl p-3.5 text-slate-100 pointer-events-auto backdrop-blur-md"
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5 min-w-0">
          <div
            className={`mt-0.5 p-1.5 rounded-lg border shrink-0 ${
              isClosed
                ? 'bg-amber-500/15 border-amber-500/40 text-amber-300'
                : isFlooded
                  ? 'bg-cyan-500/15 border-cyan-500/40 text-cyan-300'
                  : 'bg-slate-800/80 border-slate-700 text-cyan-300'
            }`}
          >
            {isClosed ? (
              <Ban className="w-4 h-4" />
            ) : isFlooded ? (
              <Waves className="w-4 h-4" />
            ) : (
              <Navigation className="w-4 h-4" />
            )}
          </div>
          <div className="min-w-0">
            <h3 className="text-xs font-semibold text-slate-100 truncate">
              {kindLabel}
            </h3>
            <p className="text-[11px] text-slate-400 truncate">
              {districtLabel}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label={t.dismissAria}
          className="p-1 rounded-md text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Live Status Row */}
      <div className="mt-2.5 flex items-center justify-between gap-2">
        <span
          className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-mono font-semibold tracking-wide ${statusTone}`}
        >
          {isClosed ? (
            <AlertTriangle className="w-3 h-3" />
          ) : isFlooded ? (
            <Waves className="w-3 h-3" />
          ) : (
            <CheckCircle2 className="w-3 h-3" />
          )}
          {statusText}
        </span>
        <span className="text-[10px] font-mono text-slate-400">
          {t.floodedRoadsLabel}: <strong className="text-slate-200">{worldLife.floodedRoadCount}</strong>
        </span>
      </div>

      {/* Compact 2x2 Telemetry Grid */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5 text-[11px]">
        <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">{t.floodDepthLabel}</div>
          <div className="font-mono font-semibold text-slate-100 mt-0.5">
            {floodDepthM.toFixed(2)} m
            {worldLife.coastalSurgeM > 0.05 && (
              <span className="text-[10px] text-cyan-400 ml-1">
                (+{worldLife.coastalSurgeM.toFixed(1)}m)
              </span>
            )}
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">{t.reroutedLabel}</div>
          <div className="font-mono font-semibold text-cyan-300 mt-0.5">
            {worldLife.reroutedVehicleCount}{' '}
            <span className="text-[10px] text-slate-400 font-normal">
              / {stoppedVehicles} {t.stoppedLabel}
            </span>
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">{t.evacuatingLabel}</div>
          <div className="font-mono font-semibold text-amber-300 mt-0.5">
            {worldLife.evacuatingCount}
          </div>
        </div>
        <div className="rounded-lg bg-slate-900/80 border border-slate-800 px-2.5 py-1.5">
          <div className="text-[10px] text-slate-400">{t.shelteredLabel}</div>
          <div className="font-mono font-semibold text-emerald-300 mt-0.5">
            {worldLife.shelteredCount}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="mt-3 space-y-1.5">
        <button
          type="button"
          data-testid="toggle-roadblock-btn"
          onClick={() => onToggleRoadblock(selectedRoad)}
          className={`w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors ${
            isClosed
              ? 'bg-emerald-500/20 hover:bg-emerald-500/30 border-emerald-500/50 text-emerald-200'
              : 'bg-amber-500/20 hover:bg-amber-500/30 border-amber-500/50 text-amber-200'
          }`}
        >
          {isClosed ? (
            <>
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{t.reopenRoadBtn}</span>
            </>
          ) : (
            <>
              <Ban className="w-3.5 h-3.5" />
              <span>{t.closeRoadBtn}</span>
            </>
          )}
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onFocusCamera(selectedRoad.x, selectedRoad.z)}
            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800/90 hover:bg-slate-700 border border-slate-700 text-[11px] font-medium text-slate-200 transition-colors"
          >
            <Camera className="w-3.5 h-3.5 text-cyan-400" />
            <span className="truncate">{t.focusCameraBtn}</span>
          </button>
          <button
            type="button"
            data-testid="toggle-evacuation-btn"
            onClick={onToggleEvacuation}
            className={`inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-colors ${
              manualEvacuation
                ? 'bg-rose-500/20 hover:bg-rose-500/30 border-rose-500/50 text-rose-200'
                : 'bg-slate-800/90 hover:bg-slate-700 border-slate-700 text-slate-200'
            }`}
          >
            <Users className="w-3.5 h-3.5 text-amber-400" />
            <span className="truncate">
              {manualEvacuation ? t.stopEvacBtn : t.triggerEvacBtn}
            </span>
          </button>
        </div>

        {roadblocks.length > 0 && (
          <button
            type="button"
            onClick={onClearRoadblocks}
            className="w-full inline-flex items-center justify-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-800 text-[11px] font-medium text-slate-300 transition-colors"
          >
            <Trash2 className="w-3 h-3 text-rose-400" />
            <span>
              {t.clearAllBlocksBtn} ({roadblocks.length})
            </span>
          </button>
        )}
      </div>
    </section>
  );
}
