'use client';

import React, { useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Camera,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Compass,
  Cpu,
  Download,
  Droplets,
  Eye,
  FileJson,
  FileSpreadsheet,
  Gauge,
  Image as ImageIcon,
  MapPin,
  Move,
  Pause,
  Play,
  RotateCcw,
  ShieldCheck,
  Ship,
  Sliders,
  StepForward,
  Thermometer,
  Trash2,
  User,
  Waves,
  Wind,
} from 'lucide-react';
import {
  ComputeEnginePreference,
  HydroVisualizationFlags,
  QUALITY_PRESETS,
  QualityTier,
} from '@/lib/hydro/physics/PhysicsConfig';
import HydroTelemetryCharts from './HydroTelemetryCharts';
import type { useHydroStudioController } from '@/lib/hydro/useHydroStudioController';
import type { UiLanguage } from '@/lib/sim/types';

export type CameraPresetId =
  | 'overview'
  | 'crest'
  | 'sluice'
  | 'upstream'
  | 'cross_section'
  | 'underwater';

interface DamControlDockProps {
  controller: ReturnType<typeof useHydroStudioController>;
  collapsed: boolean;
  onToggleCollapse: () => void;
  uiLang?: UiLanguage;
}

type DockTab = 'gates' | 'environment' | 'visuals' | 'telemetry' | 'camera';

export default function DamControlDock({
  controller,
  collapsed,
  onToggleCollapse,
  uiLang = 'uz',
}: DamControlDockProps) {
  const isUz = uiLang === 'uz';
  const [activeTab, setActiveTab] = useState<DockTab>('gates');
  const [poolResetInput, setPoolResetInput] = useState<number>(
    controller.hydroSim.initialPoolElevationM
  );

  const gateStateLabel = (state: string) => {
    if (state === 'OPEN') return isUz ? 'OCHIQ' : 'OPEN';
    if (state === 'CLOSED') return isUz ? 'YOPIQ' : 'CLOSED';
    if (state === 'OPENING') return isUz ? 'OCHILMOQDA' : 'OPENING';
    if (state === 'CLOSING') return isUz ? 'YOPILMOQDA' : 'CLOSING';
    return state;
  };

  const {
    hydroSim,
    snapshot,
    history,
    fps,
    boatState,
    humanState,
    running,
    setRunning,
    speed,
    setSpeed,
    activeCamera,
    setActiveCamera,
    vizFlags,
    interactionMode,
    setInteractionMode,
    engineWarning,
    resolvedEngine,
    handleSingleStep,
    handleReset,
    handleSetTributaryInflow,
    handleSetGateTarget,
    handleSetGateSpeed,
    handleSetAllGates,
    handleUpdateEnvironment,
    handleUpdatePhysicsConfig,
    handleUpdateVizFlags,
    handleRemoveGauge,
    handleApplyScenario,
    exportCsvTelemetry,
    exportJsonSnapshot,
    exportJsonConfig,
    exportEsriGrid,
    exportCanvasPng,
  } = controller;

  const capacityPct = Math.min(115, Math.max(0, snapshot.reservoir.capacityPct));
  const capacityBarColor =
    capacityPct > 100
      ? 'bg-rose-500'
      : capacityPct > 90
      ? 'bg-amber-500'
      : capacityPct > 80
      ? 'bg-cyan-500'
      : 'bg-emerald-500';

  const avgAllGatesPct =
    snapshot.gates.reduce((acc, g) => acc + g.targetOpeningPct, 0) /
    Math.max(1, snapshot.gates.length);

  const env = hydroSim.environment;
  const cfg = hydroSim.config;

  return (
    <div className="fixed bottom-3 left-1/2 -translate-x-1/2 w-[96vw] max-w-[1140px] z-30 select-none pointer-events-none">
      <div className="flex justify-center mb-1 pointer-events-auto">
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[#0e1626]/95 border border-b-0 border-slate-700 text-xs font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors shadow-lg"
          aria-label={
            collapsed
              ? isUz
                ? "Gidro boshqaruv panelini ko'rsatish"
                : 'Show control dock'
              : isUz
                ? "Boshqaruv panelini yig'ish"
                : 'Hide control dock'
          }
        >
          {collapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          <span>
            {collapsed
              ? isUz
                ? "Gidro boshqaruvni ko'rsatish (H)"
                : 'Show Hydro Control Dock (H)'
              : isUz
                ? "Panelni yig'ish (H)"
                : 'Hide Dock (H)'}
          </span>
        </button>
      </div>

      {!collapsed && (
        <div className="bg-[#0b111e]/[0.97] border border-slate-700/90 rounded-xl shadow-2xl p-3 text-slate-200 pointer-events-auto max-h-[52vh] overflow-y-auto">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2.5 gap-2 flex-wrap">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setRunning(!running)}
                className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold transition-colors ${
                  running
                    ? 'bg-amber-600 hover:bg-amber-500 text-white'
                    : 'bg-cyan-600 hover:bg-cyan-500 text-white'
                }`}
              >
                {running ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>
                  {running
                    ? isUz
                      ? "To'xtatish"
                      : 'Pause'
                    : isUz
                      ? 'Ishga tushirish'
                      : 'Run'}
                </span>
              </button>

              <button
                type="button"
                onClick={handleSingleStep}
                className="flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-medium"
                title={
                  isUz
                    ? '1 CFL qadamiga oldinga (dt = 0.05s)'
                    : 'Advance 1 CFL-bounded step (dt = 0.05s)'
                }
              >
                <StepForward className="w-3.5 h-3.5 text-cyan-400" />
                <span>{isUz ? 'Qadam' : 'Step'}</span>
              </button>

              <button
                type="button"
                onClick={() => handleReset(poolResetInput)}
                className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-white border border-slate-700"
                title={isUz ? 'Gidrodinamik sohani tiklash' : 'Reset Hydrodynamic Domain'}
                aria-label={isUz ? 'Simulyatsiyani tiklash' : 'Reset simulation'}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              <div className="flex items-center rounded-lg bg-slate-900 border border-slate-800 p-0.5 text-[11px] font-mono">
                {[0.5, 1, 2, 5].map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSpeed(s)}
                    className={`px-1.5 py-0.5 rounded ${
                      speed === s
                        ? 'bg-cyan-700 text-white font-bold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {s}x
                  </button>
                ))}
              </div>

              <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-slate-900 border border-slate-800 text-slate-400">
                t={snapshot.elapsedTimeS.toFixed(1)}s • {fps.toFixed(0)} FPS • {resolvedEngine.toUpperCase()}
              </span>
            </div>

            <div className="flex items-center gap-1 bg-slate-900 border border-slate-800 p-0.5 rounded-lg text-[11px] font-medium flex-wrap">
              {[
                {
                  id: 'gates' as DockTab,
                  label: isUz ? 'Darvozalar va oqim' : 'Gates & Inflow',
                  icon: Sliders,
                },
                {
                  id: 'environment' as DockTab,
                  label: isUz ? 'Muhit va yechuvchi' : 'Env & Solver',
                  icon: Cpu,
                },
                {
                  id: 'visuals' as DockTab,
                  label: isUz ? "Ko'rinish va datchik" : 'Visuals & Probes',
                  icon: Eye,
                },
                {
                  id: 'telemetry' as DockTab,
                  label: isUz ? 'Grafik va eksport' : 'Charts & Export',
                  icon: Activity,
                },
                {
                  id: 'camera' as DockTab,
                  label: isUz ? 'Kamera va ssenariy' : 'Cameras & Presets',
                  icon: Camera,
                },
              ].map((tab) => {
                const Icon = tab.icon;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-md transition-colors ${
                      activeTab === tab.id
                        ? 'bg-slate-800 text-cyan-300 font-semibold'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <div className="text-right">
                <div className="text-[10px] uppercase font-mono text-slate-400">
                  {isUz ? 'Hovuz' : 'Pool'} {snapshot.reservoir.meanPoolElevationM.toFixed(2)}m
                </div>
                <div className="text-[10px] font-mono text-emerald-400">
                  {isUz ? 'Massa xat.' : 'Mass Err'} {snapshot.massBalance.relativeErrorPct.toFixed(4)}%
                </div>
              </div>
              <div className="w-16 h-2.5 bg-slate-800 rounded-full overflow-hidden border border-slate-700">
                <div
                  className={`h-full ${capacityBarColor} transition-all duration-300`}
                  style={{ width: `${Math.min(100, capacityPct)}%` }}
                />
              </div>
            </div>
          </div>

          {engineWarning && (
            <div className="mb-2.5 px-2.5 py-1.5 rounded-lg bg-amber-950/70 border border-amber-700/70 text-[11px] text-amber-200 flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span>{engineWarning}</span>
            </div>
          )}

          {activeTab === 'gates' && (
            <div className="space-y-2.5 text-xs">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
                <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold flex items-center gap-1 text-slate-200">
                      <Waves className="w-3.5 h-3.5 text-cyan-400" />
                      {isUz ? 'Yuqori irmoq kirishi' : 'Upstream Tributary Inflow'}
                    </span>
                    <span className="font-mono text-cyan-300 font-bold">
                      {hydroSim.tributaryInflowM3s.toFixed(0)} m³/s
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0"
                    max="800"
                    step="10"
                    value={hydroSim.tributaryInflowM3s}
                    onChange={(e) => handleSetTributaryInflow(parseFloat(e.target.value))}
                    className="w-full accent-cyan-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                    <span>0 m³/s</span>
                    <span>
                      {isUz ? "Yomg'ir" : 'Rain'}: +{snapshot.precipitationQ_m3s.toFixed(1)}
                    </span>
                    <span>800 m³/s</span>
                  </div>
                </div>

                <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold flex items-center gap-1 text-slate-200">
                      <Droplets className="w-3.5 h-3.5 text-blue-400" />
                      {isUz ? 'Suv ombori sathini tiklash' : 'Reset Reservoir Level'}
                    </span>
                    <span className="font-mono text-blue-300 font-bold">
                      {poolResetInput.toFixed(1)} m MSL
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="40"
                      max="78"
                      step="0.5"
                      value={poolResetInput}
                      onChange={(e) => setPoolResetInput(parseFloat(e.target.value))}
                      className="flex-1 accent-blue-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => handleReset(poolResetInput)}
                      className="px-2 py-0.5 rounded bg-blue-700 hover:bg-blue-600 text-white text-[11px] font-semibold"
                    >
                      {isUz ? "Qo'llash" : 'Apply'}
                    </button>
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                    <span>{isUz ? 'Tashlagich labi: 64m' : 'Spillway Lip: 64m'}</span>
                    <span>{isUz ? 'Qirra: 80m' : 'Crest: 80m'}</span>
                  </div>
                </div>

                <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800">
                  <div className="flex items-center justify-between mb-1">
                    <span className="font-semibold flex items-center gap-1 text-slate-200">
                      <Gauge className="w-3.5 h-3.5 text-amber-400" />
                      {isUz ? 'Barcha darvozalar' : 'Master All Gates'}
                    </span>
                    <span className="font-mono text-amber-300 font-bold">
                      {avgAllGatesPct.toFixed(0)}%
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      value={avgAllGatesPct}
                      onChange={(e) => handleSetAllGates(parseFloat(e.target.value))}
                      className="flex-1 accent-amber-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                    />
                    <button
                      type="button"
                      onClick={() => handleSetAllGates(0)}
                      className="px-1.5 py-0.5 rounded bg-slate-800 hover:bg-slate-700 text-[10px] border border-slate-700"
                    >
                      {isUz ? 'Yopish' : 'Close'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSetAllGates(100)}
                      className="px-1.5 py-0.5 rounded bg-amber-700 hover:bg-amber-600 text-[10px] text-white"
                    >
                      {isUz ? 'Ochish' : 'Open'}
                    </button>
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                    <span>
                      {isUz ? 'Jami chiqish' : 'Total Out'}: {snapshot.outflowTotalM3s.toFixed(1)} m³/s
                    </span>
                    <span>
                      {isUz ? 'Toshish' : 'Overtop'}: {snapshot.overtopQ_m3s.toFixed(1)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                {snapshot.gates.map((gate) => (
                  <div
                    key={gate.id}
                    className="bg-slate-900/80 p-2 rounded-lg border border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-semibold text-slate-200 truncate">{gate.label}</span>
                      <span
                        className={`text-[9px] font-mono px-1.5 py-0.5 rounded uppercase ${
                          gate.operationalState === 'OPEN'
                            ? 'bg-emerald-950 text-emerald-300 border border-emerald-800'
                            : gate.operationalState === 'CLOSED'
                            ? 'bg-slate-800 text-slate-400'
                            : 'bg-amber-950 text-amber-300 border border-amber-800'
                        }`}
                      >
                        {gateStateLabel(gate.operationalState)}
                      </span>
                    </div>

                    <div>
                      <div className="flex justify-between text-[10px] font-mono text-slate-400 mb-0.5">
                        <span>
                          {isUz ? 'Maqsad' : 'Target'}: {gate.targetOpeningPct.toFixed(0)}%
                        </span>
                        <span className="text-cyan-300">
                          {isUz ? 'Holat' : 'Pos'}: {gate.currentOpeningPct.toFixed(1)}%
                        </span>
                      </div>
                      <input
                        type="range"
                        min="0"
                        max="100"
                        step="5"
                        value={gate.targetOpeningPct}
                        onChange={(e) =>
                          handleSetGateTarget(gate.id, parseFloat(e.target.value))
                        }
                        className="w-full accent-emerald-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
                      />
                    </div>

                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-slate-400">
                      <span>
                        {isUz ? "Ko'tarish" : 'Hoist'} {gate.speedPctPerSec.toFixed(0)}%/s
                      </span>
                      <input
                        type="range"
                        min="2"
                        max="40"
                        step="2"
                        value={gate.speedPctPerSec}
                        onChange={(e) =>
                          handleSetGateSpeed(gate.id, parseFloat(e.target.value))
                        }
                        className="w-20 accent-slate-400 h-1 bg-slate-800 rounded cursor-pointer"
                      />
                    </div>

                    <div className="flex justify-between text-[10px] font-mono pt-1 border-t border-slate-800/80 text-slate-300">
                      <span>Q: {gate.dischargeM3s.toFixed(1)} m³/s</span>
                      <span>v: {gate.exitVelocityMps.toFixed(1)} m/s</span>
                      <span>H: {gate.hydraulicHeadM.toFixed(1)}m</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {activeTab === 'environment' && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-xs">
              <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800 space-y-2">
                <div className="font-semibold text-cyan-300 flex items-center gap-1.5">
                  <Wind className="w-3.5 h-3.5" />
                  <span>
                    {isUz
                      ? "Shamol, yomg'ir va suv harorati"
                      : 'Wind, Rain & Thermal Fluids'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 text-[11px]">
                  <label className="space-y-0.5">
                    <span className="text-slate-400 flex justify-between">
                      <span>{isUz ? 'Shamol tezligi' : 'Wind Speed'}</span>
                      <span className="font-mono text-slate-200">{env.windSpeedMps.toFixed(1)} m/s</span>
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="30"
                      step="0.5"
                      value={env.windSpeedMps}
                      onChange={(e) =>
                        handleUpdateEnvironment({ windSpeedMps: parseFloat(e.target.value) })
                      }
                      className="w-full accent-cyan-400 h-1 bg-slate-800 rounded"
                    />
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-slate-400 flex justify-between">
                      <span>{isUz ? "Shamol yo'nalishi" : 'Wind Dir'}</span>
                      <span className="font-mono text-slate-200">{env.windDirectionDeg.toFixed(0)}°</span>
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="355"
                      step="5"
                      value={env.windDirectionDeg}
                      onChange={(e) =>
                        handleUpdateEnvironment({ windDirectionDeg: parseFloat(e.target.value) })
                      }
                      className="w-full accent-cyan-400 h-1 bg-slate-800 rounded"
                    />
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-slate-400 flex justify-between">
                      <span className="flex items-center gap-1">
                        <CloudRain className="w-3 h-3" /> {isUz ? "Yomg'ir" : 'Rain'}
                      </span>
                      <span className="font-mono text-slate-200">{env.rainfallMmH.toFixed(0)} mm/h</span>
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="120"
                      step="2"
                      value={env.rainfallMmH}
                      onChange={(e) =>
                        handleUpdateEnvironment({ rainfallMmH: parseFloat(e.target.value) })
                      }
                      className="w-full accent-blue-400 h-1 bg-slate-800 rounded"
                    />
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-slate-400 flex justify-between">
                      <span className="flex items-center gap-1">
                        <Thermometer className="w-3 h-3" /> {isUz ? 'Suv °C' : 'Water °C'}
                      </span>
                      <span className="font-mono text-slate-200">{env.waterTemperatureC.toFixed(1)}°C</span>
                    </span>
                    <input
                      type="range"
                      min="1"
                      max="35"
                      step="0.5"
                      value={env.waterTemperatureC}
                      onChange={(e) =>
                        handleUpdateEnvironment({ waterTemperatureC: parseFloat(e.target.value) })
                      }
                      className="w-full accent-emerald-400 h-1 bg-slate-800 rounded"
                    />
                  </label>
                </div>

                <div className="text-[10px] font-mono text-slate-400 pt-1 border-t border-slate-800 flex justify-between">
                  <span>rho={snapshot.waterDensityKgM3.toFixed(2)} kg/m³</span>
                  <span>nu={(snapshot.kinematicViscosityM2s * 1e6).toFixed(3)}e-6 m²/s</span>
                </div>
              </div>

              <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800 space-y-2">
                <div className="font-semibold text-emerald-300 flex items-center gap-1.5">
                  <Droplets className="w-3.5 h-3.5" />
                  <span>
                    {isUz
                      ? "Tub g'adir-budurligi, bug'lanish va loyqa"
                      : 'Bed Roughness, Evap & Sediment'}
                  </span>
                </div>

                <div className="space-y-1.5 text-[11px]">
                  <label className="block">
                    <span className="text-slate-400 flex justify-between">
                      <span>{isUz ? 'Manning n koeffitsiyenti' : 'Manning n Multiplier'}</span>
                      <span className="font-mono text-slate-200">{env.manningMultiplier.toFixed(2)}×</span>
                    </span>
                    <input
                      type="range"
                      min="0.5"
                      max="2.0"
                      step="0.05"
                      value={env.manningMultiplier}
                      onChange={(e) =>
                        handleUpdateEnvironment({ manningMultiplier: parseFloat(e.target.value) })
                      }
                      className="w-full accent-emerald-400 h-1 bg-slate-800 rounded"
                    />
                  </label>

                  <label className="block">
                    <span className="text-slate-400 flex justify-between">
                      <span>
                        {isUz
                          ? "Loyqalik / muallaq cho'kindi"
                          : 'Turbidity / Suspended Sediment'}
                      </span>
                      <span className="font-mono text-slate-200">{(env.turbidity * 100).toFixed(0)}%</span>
                    </span>
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.02"
                      value={env.turbidity}
                      onChange={(e) =>
                        handleUpdateEnvironment({ turbidity: parseFloat(e.target.value) })
                      }
                      className="w-full accent-amber-400 h-1 bg-slate-800 rounded"
                    />
                  </label>

                  <div className="flex items-center justify-between pt-1">
                    <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={env.evaporationEnabled}
                        onChange={(e) =>
                          handleUpdateEnvironment({ evaporationEnabled: e.target.checked })
                        }
                        className="accent-cyan-500"
                      />
                      <span>
                        {isUz ? "Bug'lanish" : 'Evaporation'} ({env.evaporationMmDay.toFixed(1)} mm/d)
                      </span>
                    </label>
                    <input
                      type="range"
                      min="0"
                      max="20"
                      step="0.5"
                      disabled={!env.evaporationEnabled}
                      value={env.evaporationMmDay}
                      onChange={(e) =>
                        handleUpdateEnvironment({ evaporationMmDay: parseFloat(e.target.value) })
                      }
                      className="w-24 accent-cyan-400 h-1 bg-slate-800 rounded"
                    />
                  </div>
                </div>
              </div>

              <div className="bg-slate-900/90 p-2.5 rounded-lg border border-slate-800 space-y-2">
                <div className="font-semibold text-amber-300 flex items-center gap-1.5">
                  <Cpu className="w-3.5 h-3.5" />
                  <span>
                    {isUz
                      ? 'SWE yechuvchi va hisoblash dvigateli'
                      : 'SWE Solver & Compute Backend'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                  <label className="space-y-0.5">
                    <span className="text-slate-400 block">
                      {isUz ? "To'r sifati" : 'Grid Quality'}
                    </span>
                    <select
                      value={cfg.qualityTier}
                      onChange={(e) =>
                        handleUpdatePhysicsConfig({ qualityTier: e.target.value as QualityTier })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                    >
                      {(['LOW', 'MEDIUM', 'HIGH', 'ULTRA'] as QualityTier[]).map((q) => (
                        <option key={q} value={q}>
                          {QUALITY_PRESETS[q].label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-slate-400 block">
                      {isUz ? 'Hisoblash dvigateli' : 'Compute Backend'}
                    </span>
                    <select
                      value={cfg.enginePreference}
                      onChange={(e) =>
                        handleUpdatePhysicsConfig({
                          enginePreference: e.target.value as ComputeEnginePreference,
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                    >
                      <option value="auto">
                        {isUz ? 'Avto (eng yaxshisi)' : 'Auto (Best Available)'}
                      </option>
                      <option value="webgpu">WebGPU TSL Compute</option>
                      <option value="webgl2">WebGL2 Ping-Pong GPU</option>
                      <option value="cpu-worker">CPU Web Worker (f64)</option>
                      <option value="cpu-sync">
                        {isUz ? 'CPU Etalon (f64)' : 'CPU Reference (f64)'}
                      </option>
                    </select>
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-slate-400 block">
                      {isUz ? 'Riemann oqimi' : 'Riemann Flux'}
                    </span>
                    <select
                      value={cfg.numericalScheme}
                      onChange={(e) =>
                        handleUpdatePhysicsConfig({
                          numericalScheme: e.target.value as 'HLLC' | 'HLL',
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                    >
                      <option value="HLLC">HLLC ({isUz ? 'Aniq' : 'Shear Contact'})</option>
                      <option value="HLL">HLL ({isUz ? 'Barqaror' : 'Robust'})</option>
                    </select>
                  </label>

                  <label className="space-y-0.5">
                    <span className="text-slate-400 block">
                      {isUz ? 'Fazoviy tartib' : 'Spatial Order'}
                    </span>
                    <select
                      value={cfg.spatialOrder}
                      onChange={(e) =>
                        handleUpdatePhysicsConfig({
                          spatialOrder: Number(e.target.value) as 1 | 2,
                        })
                      }
                      className="w-full bg-slate-950 border border-slate-700 rounded px-1.5 py-1 text-slate-200"
                    >
                      <option value={2}>2-chi MUSCL+Minmod</option>
                      <option value={1}>1-chi Godunov</option>
                    </select>
                  </label>
                </div>

                <label className="block text-[11px]">
                  <span className="text-slate-400 flex justify-between">
                    <span>{isUz ? 'CFL xavfsizlik soni' : 'CFL Safety Number'}</span>
                    <span className="font-mono text-slate-200">
                      {cfg.cflNumber.toFixed(2)} (dt={snapshot.lastDtS.toFixed(3)}s, {snapshot.solverStepWallMs.toFixed(1)}ms)
                    </span>
                  </span>
                  <input
                    type="range"
                    min="0.2"
                    max="0.7"
                    step="0.05"
                    value={cfg.cflNumber}
                    onChange={(e) =>
                      handleUpdatePhysicsConfig({ cflNumber: parseFloat(e.target.value) })
                    }
                    className="w-full accent-amber-400 h-1 bg-slate-800 rounded"
                  />
                </label>
              </div>
            </div>
          )}

          {activeTab === 'visuals' && (
            <div className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-900/90 p-2 rounded-lg border border-slate-800">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      ['showWaterSurface', isUz ? 'Suv yuzasi' : 'Water Surface'],
                      ['showFlowParticles', isUz ? 'Zarracha va sachrash' : 'Particles & Spray'],
                      ['showFoam', isUz ? "Ko'pik" : 'Spillway Foam'],
                      ['showBubbles', isUz ? 'Havo pufaklari' : 'Air Bubbles'],
                      ['showVelocityVectors', isUz ? 'Tezlik vektorlari' : 'Velocity Vectors'],
                      ['enableReflection', isUz ? 'Akslanma' : 'Reflection'],
                      ['enableRefraction', isUz ? 'Sinish rangi' : 'Refraction Tint'],
                      ['underwaterCameraMode', isUz ? 'Suv osti FX' : 'Underwater FX'],
                      ['showDepthHeatmap', isUz ? 'Chuqurlik xaritasi' : 'Depth Heatmap'],
                      ['showVelocityHeatmap', isUz ? 'Tezlik xaritasi' : 'Velocity Heatmap'],
                    ] as Array<[keyof HydroVisualizationFlags, string]>
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => handleUpdateVizFlags({ [key]: !vizFlags[key] })}
                      className={`px-2 py-0.5 rounded text-[11px] font-medium border transition-colors ${
                        vizFlags[key]
                          ? 'bg-cyan-900/70 text-cyan-200 border-cyan-600'
                          : 'bg-slate-950 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 border-l border-slate-800 pl-2">
                  <button
                    type="button"
                    onClick={() => setInteractionMode('orbit')}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
                      interactionMode === 'orbit'
                        ? 'bg-slate-700 text-white border-slate-500'
                        : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                  >
                    <Move className="w-3 h-3" /> {isUz ? 'Aylantirish' : 'Orbit'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInteractionMode('place_gauge')}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
                      interactionMode === 'place_gauge'
                        ? 'bg-amber-700 text-white border-amber-500'
                        : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                  >
                    <MapPin className="w-3 h-3" /> {isUz ? "+ Datchik" : '+ Gauge (Click Map)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setInteractionMode('place_transect')}
                    className={`flex items-center gap-1 px-2 py-1 rounded text-[11px] border ${
                      interactionMode === 'place_transect'
                        ? 'bg-emerald-700 text-white border-emerald-500'
                        : 'bg-slate-950 text-slate-400 border-slate-800'
                    }`}
                  >
                    <Compass className="w-3 h-3" /> {isUz ? '+ Kesim (2 bosish)' : '+ Transect (2 Clicks)'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-2.5">
                <div className="bg-slate-900/80 p-2 rounded-lg border border-slate-800">
                  <div className="text-[11px] font-semibold text-amber-300 mb-1">
                    {isUz ? 'Virtual suv datchiklari' : 'Virtual Water Gauges'} ({snapshot.gaugeReadings.length})
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 font-mono text-[10px]">
                    {snapshot.gaugeReadings.map((g) => (
                      <div
                        key={g.id}
                        className="flex items-center justify-between bg-slate-950/70 px-2 py-1 rounded border border-slate-800/70"
                      >
                        <span className="text-slate-200 truncate w-32">{g.label}</span>
                        <span className="text-cyan-300">h={g.waterDepthM.toFixed(2)}m</span>
                        <span className="text-slate-300">eta={g.surfaceElevationM.toFixed(1)}m</span>
                        <span className="text-emerald-300">v={g.speedMps.toFixed(2)}m/s</span>
                        <span className="text-amber-300">Fr={g.froudeNumber.toFixed(2)}</span>
                        {g.id.startsWith('gauge_1') ? (
                          <button
                            type="button"
                            onClick={() => handleRemoveGauge(g.id)}
                            className="text-rose-400 hover:text-rose-300"
                            title={isUz ? "Datchikni o'chirish" : 'Remove Gauge'}
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        ) : (
                          <span className="w-3" />
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                <div className="bg-slate-900/80 p-2 rounded-lg border border-slate-800">
                  <div className="text-[11px] font-semibold text-emerald-300 mb-1">
                    {isUz
                      ? 'Ko‘ndalang kesim sarfi (Q = integral h v.n ds)'
                      : 'Cross-Section Discharge Transects (Q = integral h v.n ds)'}
                  </div>
                  <div className="max-h-28 overflow-y-auto space-y-1 font-mono text-[10px]">
                    {snapshot.crossSectionReadings.map((xs) => (
                      <div
                        key={xs.id}
                        className="flex items-center justify-between bg-slate-950/70 px-2 py-1 rounded border border-slate-800/70"
                      >
                        <span className="text-slate-200 truncate w-36">{xs.label}</span>
                        <span className="text-cyan-300 font-bold">
                          Q={xs.dischargeM3s.toFixed(1)} m³/s
                        </span>
                        <span className="text-slate-400">W={xs.wettedWidthM.toFixed(0)}m</span>
                        <span className="text-emerald-300">A={xs.wettedAreaM2.toFixed(0)}m²</span>
                        <span className="text-amber-300">v={xs.meanVelocityMps.toFixed(2)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'telemetry' && (
            <div className="space-y-2.5 text-xs">
              <HydroTelemetryCharts history={history} uiLang={uiLang} />

              <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
                <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800 font-mono text-[10px] space-y-0.5">
                  <div className="text-cyan-300 font-sans font-semibold text-[11px] flex items-center gap-1 mb-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    {isUz
                      ? "Global massa balansi va to'g'on barqarorligi"
                      : 'Global Mass Balance & Dam Stability'}
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {isUz ? 'Joriy hajm:' : 'Current Domain Vol:'}
                    </span>
                    <span>{(snapshot.massBalance.currentVolumeM3 / 1e6).toFixed(4)} Mm³</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {isUz ? 'Kutilgan hajm:' : 'Expected Vol:'}
                    </span>
                    <span>{(snapshot.massBalance.expectedVolumeM3 / 1e6).toFixed(4)} Mm³</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {isUz ? 'Nisbiy xatolik:' : 'Relative Error:'}
                    </span>
                    <span className="text-emerald-400 font-bold">
                      {snapshot.massBalance.relativeErrorPct.toFixed(5)} %
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {isUz ? "To'g'on FOS / Bosim:" : 'Dam FOS / Thrust:'}
                    </span>
                    <span>
                      {snapshot.reservoir.factorOfSafety.toFixed(2)} /{' '}
                      {snapshot.reservoir.totalHorizontalThrustMN.toFixed(1)} MN
                    </span>
                  </div>
                </div>

                <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800 font-mono text-[10px] space-y-0.5">
                  <div className="text-amber-300 font-sans font-semibold text-[11px] flex items-center gap-1 mb-1">
                    <Ship className="w-3.5 h-3.5" />
                    {isUz ? 'FSI bog‘lanishi: USV va odam' : 'FSI Coupling: USV Boat & Human Swimmer'}
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {isUz ? 'USV joylashuv / cho‘kish:' : 'USV Pos / Draft:'}
                    </span>
                    <span>
                      ({boatState.x.toFixed(1)}, {boatState.z.toFixed(1)}) /{' '}
                      {(boatState.submergedFraction * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {isUz ? 'USV oqimi:' : 'USV Current:'}
                    </span>
                    <span>{boatState.localCurrentMps.toFixed(2)} m/s</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400 flex items-center gap-1">
                      <User className="w-3 h-3" /> {isUz ? 'Suzuvchanlik:' : 'Human Buoyancy:'}
                    </span>
                    <span>
                      {humanState.buoyancyForceN.toFixed(0)} N (
                      {(humanState.submergedFraction * 100).toFixed(0)}%)
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-400">
                      {isUz ? 'Qarshilik kuchi:' : 'Human Drag Force:'}
                    </span>
                    <span>{humanState.dragForceN.toFixed(1)} N</span>
                  </div>
                </div>

                <div className="bg-slate-900/90 p-2 rounded-lg border border-slate-800 space-y-1.5">
                  <div className="text-emerald-300 font-semibold text-[11px] flex items-center gap-1">
                    <Download className="w-3.5 h-3.5" />
                    {isUz ? 'Ilmiy eksportlar' : 'Scientific Exports'}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={exportCsvTelemetry}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] border border-slate-700"
                    >
                      <FileSpreadsheet className="w-3 h-3 text-emerald-400" /> CSV
                    </button>
                    <button
                      type="button"
                      onClick={exportJsonSnapshot}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] border border-slate-700"
                    >
                      <FileJson className="w-3 h-3 text-cyan-400" /> {isUz ? 'Kadr JSON' : 'Snapshot JSON'}
                    </button>
                    <button
                      type="button"
                      onClick={exportJsonConfig}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] border border-slate-700"
                    >
                      <FileJson className="w-3 h-3 text-blue-400" /> {isUz ? 'Sozlama' : 'Config'}
                    </button>
                    <button
                      type="button"
                      onClick={exportCanvasPng}
                      className="flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] border border-slate-700"
                    >
                      <ImageIcon className="w-3 h-3 text-amber-400" /> PNG
                    </button>
                    <button
                      type="button"
                      onClick={() => exportEsriGrid('depth')}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] border border-slate-700 font-mono"
                    >
                      {isUz ? 'ASC Chuqurlik' : 'ASC Depth'}
                    </button>
                    <button
                      type="button"
                      onClick={() => exportEsriGrid('speed')}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] border border-slate-700 font-mono"
                    >
                      {isUz ? 'ASC Tezlik' : 'ASC Speed'}
                    </button>
                    <button
                      type="button"
                      onClick={() => exportEsriGrid('max_depth')}
                      className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[10px] border border-slate-700 font-mono"
                    >
                      {isUz ? 'ASC MaksToshqin' : 'ASC MaxFlood'}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'camera' && (
            <div className="flex flex-col gap-2.5 text-xs">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-slate-400 mr-1">
                  {isUz ? 'Kamera rakurslari:' : 'Camera Presets:'}
                </span>
                {[
                  {
                    id: 'overview' as CameraPresetId,
                    label: isUz ? 'Umumiy ko‘rinish' : 'Reference Overview',
                  },
                  {
                    id: 'crest' as CameraPresetId,
                    label: isUz ? "To'g'on usti yo'li" : 'Dam Crest Road',
                  },
                  {
                    id: 'sluice' as CameraPresetId,
                    label: isUz ? 'Shlyuz yaqindan' : 'Sluice Jet Close-up',
                  },
                  {
                    id: 'upstream' as CameraPresetId,
                    label: isUz ? 'Yuqori oqim' : 'Upstream Headwaters',
                  },
                  {
                    id: 'cross_section' as CameraPresetId,
                    label: isUz ? 'Gidravlik kesim' : 'Hydraulic Cross-Section',
                  },
                  {
                    id: 'underwater' as CameraPresetId,
                    label: isUz ? 'Suv osti pastki qism' : 'Underwater Tailrace',
                  },
                ].map((cam) => (
                  <button
                    key={cam.id}
                    type="button"
                    onClick={() => {
                      setActiveCamera(cam.id);
                      if (cam.id === 'underwater') {
                        handleUpdateVizFlags({ underwaterCameraMode: true });
                      }
                    }}
                    className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                      activeCamera === cam.id
                        ? 'bg-cyan-600 text-white font-bold'
                        : 'bg-slate-800 text-slate-300 hover:bg-slate-700 hover:text-white border border-slate-700'
                    }`}
                  >
                    {cam.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 flex-wrap pt-1.5 border-t border-slate-800">
                <span className="font-semibold text-slate-400 mr-1">
                  {isUz ? 'Fizik ssenariylar:' : 'Physical Scenarios:'}
                </span>
                <button
                  type="button"
                  onClick={() => handleApplyScenario('photo_match')}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-slate-200 border border-slate-700"
                >
                  {isUz ? 'Foto moslik (66m + 75% shlyuz)' : 'Photo Match (66m + 75% Sluice)'}
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyScenario('monsoon_flood')}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-amber-300 border border-slate-700"
                >
                  {isUz ? 'Kuchli toshqin to‘lqini' : 'Monsoon Flood Surge'}
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyScenario('evacuation')}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-cyan-300 border border-slate-700"
                >
                  {isUz ? "To'liq suv chiqarish" : 'Full Discharge Evacuation'}
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyScenario('dambreak_surge')}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-rose-300 border border-slate-700"
                >
                  {isUz ? 'Yuqori satxdan tezkor ochish (75m)' : 'High-Pool Instant Release (75m)'}
                </button>
                <button
                  type="button"
                  onClick={() => handleApplyScenario('low_flow')}
                  className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] text-emerald-300 border border-slate-700"
                >
                  {isUz ? 'Barqaror past oqim (58m)' : 'Steady Low Flow (58m)'}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
