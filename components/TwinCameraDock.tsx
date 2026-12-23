'use client';

import React from 'react';
import {
  Activity,
  ChevronDown,
  ChevronUp,
  CloudRain,
  Crosshair,
  Download,
  History,
  Minus,
  Moon,
  Mountain,
  Pause,
  Play,
  Plus,
  RotateCcw,
  SkipForward,
  SlidersHorizontal,
  Sun,
  Users,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type { CameraPreset } from '@/components/TwinViewport';
import type { GraphicsQualityPreset } from '@/lib/three/graphicsQuality';
import { DetectorToneIcon } from '@/components/SituationDetectorList';
import { formatClockHHMM } from '@/lib/sim/atmosphere';
import { UI_STRINGS } from '@/lib/i18n/ui';
import type {
  DetectorTone,
  InteractionToolId,
  ReplayFrame,
  SimulationState,
  UiLanguage,
  WeatherPresetId,
} from '@/lib/sim/types';

interface TwinCameraDockProps {
  sim: SimulationState;
  dockDesktopPosClass: string;
  dockCollapsed: boolean;
  onToggleDockCollapsed: () => void;
  cameraPreset: CameraPreset;
  onSelectCamera: (preset: CameraPreset) => void;
  onNextVehicle: () => void;
  dronePanelOpen: boolean;
  onToggleDronePanel: () => void;
  droneOverallTone: DetectorTone;
  usvPanelOpen: boolean;
  onToggleUsvPanel: () => void;
  usvOverallTone: DetectorTone;
  queuePanelOpen: boolean;
  onToggleQueuePanel: () => void;
  speed: 1 | 2 | 4;
  onSetSpeed: (spd: 1 | 2 | 4) => void;
  replayMode: boolean;
  replayPlaying: boolean;
  replayIndex: number;
  activeReplayFrame: ReplayFrame | null;
  onEnterReplay: () => void;
  onExitReplay: () => void;
  onToggleReplayPlaying: () => void;
  onSetReplayIndex: (idx: number) => void;
  subsystemsOpen: boolean;
  onToggleSubsystems: () => void;
  envRowOpen: boolean;
  onToggleEnvRow: () => void;
  onReset: () => void;
  interactionTool: InteractionToolId;
  onSetInteractionTool: (tool: InteractionToolId) => void;
  onAdjustFlowSpeed: (delta: number) => void;
  onAdjustObstacleCount: (delta: number) => void;
  onAdjustWindSpeed: (delta: number) => void;
  showWindVectors: boolean;
  onToggleWindVectors: () => void;
  onTriggerLandslide: () => void;
  weatherPreset: WeatherPresetId;
  onSetWeather: (preset: WeatherPresetId) => void;
  timeOfDayHours: number;
  dayNightAutoCycle: boolean;
  onSetTimeOfDayHours: (hours: number) => void;
  onToggleDayNightAuto: () => void;
  onExportCsv: () => void;
  onExportJson: () => void;
  onSyncLiveWeather: () => void;
  liveWeatherActive: boolean;
  graphicsQuality: GraphicsQualityPreset;
  onSetGraphicsQuality: (quality: GraphicsQualityPreset) => void;
  softwareGlActive: boolean;
  uiLang: UiLanguage;
}

export default function TwinCameraDock({
  sim,
  dockDesktopPosClass,
  dockCollapsed,
  onToggleDockCollapsed,
  cameraPreset,
  onSelectCamera,
  onNextVehicle,
  dronePanelOpen,
  onToggleDronePanel,
  droneOverallTone,
  usvPanelOpen,
  onToggleUsvPanel,
  usvOverallTone,
  queuePanelOpen,
  onToggleQueuePanel,
  speed,
  onSetSpeed,
  replayMode,
  replayPlaying,
  replayIndex,
  activeReplayFrame,
  onEnterReplay,
  onExitReplay,
  onToggleReplayPlaying,
  onSetReplayIndex,
  subsystemsOpen,
  onToggleSubsystems,
  envRowOpen,
  onToggleEnvRow,
  onReset,
  interactionTool,
  onSetInteractionTool,
  onAdjustFlowSpeed,
  onAdjustObstacleCount,
  onAdjustWindSpeed,
  showWindVectors,
  onToggleWindVectors,
  onTriggerLandslide,
  weatherPreset,
  onSetWeather,
  timeOfDayHours,
  dayNightAutoCycle,
  onSetTimeOfDayHours,
  onToggleDayNightAuto,
  onExportCsv,
  onExportJson,
  onSyncLiveWeather,
  liveWeatherActive,
  graphicsQuality,
  onSetGraphicsQuality,
  softwareGlActive,
  uiLang,
}: TwinCameraDockProps) {
  const t = UI_STRINGS[uiLang];

  const cameraPresets = [
    ['overview', t.camOverview],
    ['dam_landslide', t.camDam],
    ['river_ponds', t.camRiver],
    ['coastal_resort', t.camCoast],
    ['drone_chase', t.camDrone],
    ['usv_chase', t.camUsv],
    ['target_focus', t.camTarget],
    ['street_level', t.camStreet],
    ['bridge_view', t.camBridge],
    ['follow_vehicle', t.camVehicle],
    ['basin_macro', t.camBasin],
    ['mountain_peak', t.camPeak],
    ['lake_tributaries', t.camLake],
    ['foothill_city', t.camCity],
    ['voxel_cave', uiLang === 'uz' ? 'Voxel G‘or' : 'Voxel Cave'],
    ['ocean_delta', t.camDelta],
    ['tactical_top', t.camTop],
  ] as const;

  return (
    <div
      className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[1220px] w-[96vw] transition-all duration-200 ${dockDesktopPosClass} ${
        dockCollapsed ? 'translate-y-[calc(100%-22px)]' : 'translate-y-0'
      }`}
    >
      <div className="flex justify-center">
        <button
          type="button"
          onClick={onToggleDockCollapsed}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium rounded-t-lg bg-[#0B0E17]/95 border border-b-0 border-slate-800 text-slate-300 hover:text-slate-100"
        >
          {dockCollapsed ? (
            <>
              <ChevronUp className="w-3.5 h-3.5" />
              <span>{t.showControls}</span>
            </>
          ) : (
            <>
              <ChevronDown className="w-3.5 h-3.5" />
              <span>{t.hideControls}</span>
            </>
          )}
        </button>
      </div>

      <div className="p-2.5 rounded-xl bg-[#0B0E17]/95 border border-slate-800 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Expanded All 17 Camera Presets (no overflow menu) */}
          <div className="flex flex-wrap items-center gap-1 bg-[#07090E] p-1 rounded-lg border border-slate-800 max-w-full">
            {cameraPresets.map(([presetId, label]) => (
              <button
                key={presetId}
                type="button"
                data-camera-preset={presetId}
                onClick={() => onSelectCamera(presetId)}
                className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  cameraPreset === presetId
                    ? 'bg-slate-800 text-cyan-300'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
            {cameraPreset === 'follow_vehicle' && (
              <button
                type="button"
                data-action="next-vehicle"
                onClick={onNextVehicle}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-md border border-cyan-500/50 bg-cyan-950/35 text-cyan-200 hover:bg-cyan-900/45 transition-colors whitespace-nowrap shrink-0"
              >
                <SkipForward className="w-3 h-3" />
                <span>{t.nextVehicle}</span>
              </button>
            )}
          </div>

          {/* Sector Panels, Speed, Replay, Reset, Environment & Subsystems */}
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <button
              type="button"
              aria-pressed={dronePanelOpen}
              onClick={onToggleDronePanel}
              aria-label={t.dronePanel}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                dronePanelOpen
                  ? 'border-cyan-500/60 bg-cyan-950/35 text-cyan-200'
                  : 'border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100'
              }`}
            >
              <DetectorToneIcon tone={droneOverallTone} />
              <span>{t.dronePanel}</span>
            </button>

            <button
              type="button"
              aria-pressed={usvPanelOpen}
              onClick={onToggleUsvPanel}
              aria-label={t.usvPanel}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                usvPanelOpen
                  ? 'border-orange-500/60 bg-orange-950/35 text-orange-200'
                  : 'border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100'
              }`}
            >
              <DetectorToneIcon tone={usvOverallTone} />
              <span>{t.usvPanel}</span>
            </button>

            <button
              type="button"
              data-testid="rescue-queue-toggle"
              aria-pressed={queuePanelOpen}
              onClick={onToggleQueuePanel}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                queuePanelOpen
                  ? 'border-amber-500/60 bg-amber-950/35 text-amber-200'
                  : 'border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100'
              }`}
            >
              <Users className="w-3.5 h-3.5 text-amber-400" />
              <span>{uiLang === 'uz' ? 'Navbat' : 'Queue'}</span>
              {sim.rescueQueue.length > 0 && (
                <span className="font-mono text-[10px] text-amber-300 tabular-nums">
                  {sim.rescueQueue.length}
                </span>
              )}
            </button>

            <div className="flex items-center gap-0.5 bg-[#07090E] p-0.5 rounded-lg border border-slate-800">
              {([1, 2, 4] as const).map((spd) => (
                <button
                  key={spd}
                  type="button"
                  onClick={() => onSetSpeed(spd)}
                  className={`px-2 py-1 text-xs font-mono rounded transition-colors whitespace-nowrap shrink-0 ${
                    speed === spd
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {spd}x
                </button>
              ))}
            </div>

            {sim.replayFrames.length > 2 && (
              <button
                type="button"
                onClick={replayMode ? onExitReplay : onEnterReplay}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                  replayMode
                    ? 'border-amber-500 bg-amber-950/30 text-amber-200'
                    : 'border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100'
                }`}
              >
                <History className="w-3.5 h-3.5" />
                <span>{replayMode ? t.exitReplay : t.replay}</span>
              </button>
            )}

            <button
              type="button"
              data-testid="engine-subsystems-toggle"
              aria-pressed={subsystemsOpen}
              onClick={onToggleSubsystems}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                subsystemsOpen
                  ? 'border-orange-500/60 bg-orange-950/35 text-orange-200'
                  : 'border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100'
              }`}
            >
              <Activity className="w-3.5 h-3.5 text-orange-400" />
              <span>{uiLang === 'uz' ? 'Yadro' : 'Engine'}</span>
            </button>

            <button
              type="button"
              aria-expanded={envRowOpen}
              onClick={onToggleEnvRow}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                envRowOpen
                  ? 'border-cyan-500/60 bg-cyan-950/30 text-cyan-200'
                  : 'border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
              <span>{t.envControls}</span>
            </button>

            <button
              type="button"
              onClick={onReset}
              aria-label="Reset Simulation"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium rounded-lg border border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Active Water Drop Tool Hint */}
        {interactionTool !== 'view' && (
          <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-cyan-950/40 border border-cyan-500/40 text-xs text-cyan-200">
            <div className="flex items-center gap-1.5 truncate">
              <Crosshair className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                {interactionTool === 'hazard' ? t.toolHintHazard : t.toolHintSurvivor}
              </span>
            </div>
            <button
              type="button"
              onClick={() => onSetInteractionTool('view')}
              className="p-0.5 rounded hover:bg-cyan-900/50 text-cyan-200"
              aria-label={t.toolView}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Collapsible Live Environment, Weather, Drop Tools & Export Controls */}
        {envRowOpen && (
          <div className="space-y-2 pt-2 border-t border-slate-800/80 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex items-center gap-1.5 bg-[#07090E] px-2 py-1 rounded-lg border border-slate-800">
                  <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="text-slate-400">{t.flow}:</span>
                  <button
                    type="button"
                    onClick={() => onAdjustFlowSpeed(-0.5)}
                    aria-label={t.flow}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span
                    className={`font-mono tabular-nums min-w-[54px] text-center ${
                      sim.landslide.surgeIntensity > 0.05 || sim.effectiveCurrentSpeedMps > 2.4
                        ? 'text-amber-300 font-semibold'
                        : 'text-cyan-300'
                    }`}
                  >
                    {sim.effectiveCurrentSpeedMps.toFixed(2)} m/s
                  </span>
                  <button
                    type="button"
                    onClick={() => onAdjustFlowSpeed(0.5)}
                    aria-label={t.flow}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <div className="inline-flex items-center gap-1.5 bg-[#07090E] px-2 py-1 rounded-lg border border-slate-800">
                  <span className="text-slate-400">{t.obstacles}:</span>
                  <button
                    type="button"
                    onClick={() => onAdjustObstacleCount(-1)}
                    aria-label={t.obstacles}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="font-mono tabular-nums min-w-[20px] text-center text-slate-100">
                    {sim.scenario.obstacles.length}
                  </span>
                  <button
                    type="button"
                    onClick={() => onAdjustObstacleCount(1)}
                    aria-label={t.obstacles}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <div className="inline-flex items-center gap-1.5 bg-[#07090E] px-2 py-1 rounded-lg border border-slate-800">
                  <Wind className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                  <span className="text-slate-400">{t.wind}:</span>
                  <button
                    type="button"
                    onClick={() => onAdjustWindSpeed(-1.5)}
                    aria-label={t.wind}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span
                    data-testid="wind-speed-value"
                    className={`font-mono tabular-nums min-w-[50px] text-center ${
                      sim.config.windSpeedMps >= 6
                        ? 'text-amber-300 font-semibold'
                        : 'text-sky-300'
                    }`}
                  >
                    {sim.config.windSpeedMps.toFixed(1)} m/s
                  </span>
                  <button
                    type="button"
                    onClick={() => onAdjustWindSpeed(1.5)}
                    aria-label={t.wind}
                    className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                </div>

                <button
                  type="button"
                  aria-pressed={showWindVectors}
                  onClick={onToggleWindVectors}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                    showWindVectors
                      ? 'border-sky-500/50 bg-sky-950/40 text-sky-200'
                      : 'border-slate-800 bg-[#07090E] text-slate-400 hover:text-slate-200'
                  }`}
                >
                  <Wind className="w-3 h-3" />
                  <span>{t.vectors}</span>
                </button>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {sim.landslide.floodWaterRiseM > 0.02 && (
                  <span className="font-mono text-[11px] text-amber-300 whitespace-nowrap">
                    {t.waterLevel}: +{sim.landslide.floodWaterRiseM.toFixed(2)}m
                  </span>
                )}
                <span className="hidden sm:inline font-mono text-[11px] text-slate-400">
                  {t.turbidity}:{' '}
                  <strong className="text-slate-200">
                    {Math.round(sim.effectiveTurbidity * 100)}%
                  </strong>
                </span>
                <button
                  type="button"
                  data-action="trigger-landslide"
                  onClick={onTriggerLandslide}
                  disabled={sim.landslide.active}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    sim.landslide.active
                      ? 'border-amber-500 bg-amber-950/40 text-amber-200'
                      : 'border-amber-600/60 bg-amber-950/20 text-amber-300 hover:bg-amber-900/35 hover:border-amber-400'
                  }`}
                >
                  <Mountain className="w-3.5 h-3.5" />
                  <span>
                    {sim.landslide.damOvertopIntensity > 0.25
                      ? t.landslideOvertop
                      : sim.landslide.active
                        ? sim.landslide.phase === 'sliding'
                          ? t.landslideSliding
                          : t.landslideWave
                        : t.landslideIdle}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/60">
              <div className="flex items-center gap-1 bg-[#07090E] p-1 rounded-lg border border-slate-800">
                <CloudRain className="w-3.5 h-3.5 text-slate-400 mx-1 shrink-0" />
                <span className="hidden sm:inline text-slate-400 mr-1">{t.weatherLabel}:</span>
                {(['clear', 'storm', 'fog', 'dusk'] as const).map((presetId) => (
                  <button
                    key={presetId}
                    type="button"
                    data-weather-preset={presetId}
                    onClick={() => onSetWeather(presetId)}
                    className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                      weatherPreset === presetId
                        ? 'bg-slate-800 text-cyan-300'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {t.weather[presetId]}
                  </button>
                ))}
                {onSyncLiveWeather && (
                  <button
                    type="button"
                    onClick={onSyncLiveWeather}
                    className={`px-2 py-0.5 text-[11px] font-semibold rounded border transition-colors whitespace-nowrap ${
                      liveWeatherActive
                        ? 'bg-emerald-950 text-emerald-300 border-emerald-500'
                        : 'bg-slate-800 text-slate-300 border-slate-700 hover:border-cyan-400'
                    }`}
                    title="Fetch live weather from Open-Meteo API"
                  >
                    {liveWeatherActive ? 'API Live ⚡' : 'Sync Weather API'}
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-1.5 bg-[#07090E] px-2 py-1 rounded-lg border border-slate-800">
                {timeOfDayHours >= 6 && timeOfDayHours < 19 ? (
                  <Sun className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                ) : (
                  <Moon className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                )}
                <span className="hidden lg:inline text-[11px] text-slate-400">{t.timeLabel}:</span>
                <span
                  data-time-clock="true"
                  className="font-mono tabular-nums text-[11px] text-slate-100 w-10 text-center shrink-0"
                >
                  {formatClockHHMM(timeOfDayHours)}
                </span>
                <input
                  type="range"
                  aria-label={t.timeLabel}
                  min={0}
                  max={23.95}
                  step={0.05}
                  value={timeOfDayHours}
                  onChange={(e) => onSetTimeOfDayHours(parseFloat(e.target.value))}
                  className="w-20 sm:w-24 accent-cyan-400 cursor-pointer"
                />
                <button
                  type="button"
                  data-action="toggle-day-night-auto"
                  aria-pressed={dayNightAutoCycle}
                  onClick={onToggleDayNightAuto}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap shrink-0 ${
                    dayNightAutoCycle
                      ? 'bg-cyan-950/60 text-cyan-200 border border-cyan-500/50'
                      : 'text-slate-400 hover:text-slate-200 border border-transparent'
                  }`}
                >
                  {dayNightAutoCycle ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                  <span>{dayNightAutoCycle ? t.timePause : t.timeAuto}</span>
                </button>
                <div className="hidden sm:flex items-center gap-0.5 pl-1 border-l border-slate-800">
                  {(
                    [
                      ['dawn', 6.25, t.phaseDawn],
                      ['noon', 13.0, t.phaseNoon],
                      ['dusk', 18.75, t.phaseDusk],
                      ['night', 23.0, t.phaseNight],
                    ] as const
                  ).map(([id, hourVal, label]) => (
                    <button
                      key={id}
                      type="button"
                      data-time-phase={id}
                      onClick={() => onSetTimeOfDayHours(hourVal)}
                      className={`px-1.5 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                        Math.abs(timeOfDayHours - hourVal) < 0.65
                          ? 'bg-slate-800 text-cyan-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1 bg-[#07090E] p-1 rounded-lg border border-slate-800">
                  <Crosshair className="w-3.5 h-3.5 text-slate-400 mx-1 shrink-0" />
                  {(
                    [
                      ['view', t.toolView],
                      ['hazard', t.toolHazard],
                      ['survivor', t.toolSurvivor],
                    ] as const
                  ).map(([toolId, label]) => (
                    <button
                      key={toolId}
                      type="button"
                      data-interaction-tool={toolId}
                      onClick={() => onSetInteractionTool(toolId)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                        interactionTool === toolId
                          ? 'bg-slate-800 text-cyan-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1 bg-[#07090E] p-1 rounded-lg border border-slate-800">
                  <span className="text-[11px] text-slate-400 px-1">{t.graphicsQuality}:</span>
                  {(
                    [
                      ['low', t.qualityLow],
                      ['medium', t.qualityMedium],
                      ['high', t.qualityHigh],
                    ] as const
                  ).map(([qId, label]) => (
                    <button
                      key={qId}
                      type="button"
                      data-quality-preset={qId}
                      onClick={() => onSetGraphicsQuality(qId)}
                      className={`px-2 py-0.5 text-[11px] font-medium rounded transition-colors whitespace-nowrap ${
                        graphicsQuality === qId
                          ? 'bg-slate-800 text-cyan-300'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                  {softwareGlActive && (
                    <span
                      data-testid="software-gl-badge"
                      className="text-[10px] font-mono text-amber-300/90 px-1 whitespace-nowrap"
                    >
                      {t.qualitySoftwareNote}
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    data-testid="export-csv"
                    onClick={onExportCsv}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-700 bg-[#07090E] text-slate-300 hover:text-cyan-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>{t.exportCsv}</span>
                  </button>
                  <button
                    type="button"
                    data-testid="export-json"
                    onClick={onExportJson}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium rounded-lg border border-slate-700 bg-[#07090E] text-slate-300 hover:text-cyan-200 hover:border-cyan-500/50 transition-colors whitespace-nowrap"
                  >
                    <Download className="w-3 h-3" />
                    <span>{t.exportJson}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Replay Scrubber Row */}
        {replayMode && sim.replayFrames.length > 0 && (
          <div className="flex items-center gap-3 pt-2 border-t border-slate-800">
            <button
              type="button"
              onClick={onToggleReplayPlaying}
              className="px-2.5 py-1 text-xs font-medium rounded bg-amber-500 text-slate-950 hover:bg-amber-400 shrink-0"
            >
              {replayPlaying
                ? uiLang === 'uz'
                  ? "To'xtatish"
                  : 'Pause'
                : uiLang === 'uz'
                  ? 'Ijro'
                  : 'Play'}
            </button>
            <input
              aria-label="Mission Replay Timeline"
              type="range"
              min={0}
              max={sim.replayFrames.length - 1}
              value={replayIndex}
              onChange={(e) => onSetReplayIndex(Number(e.target.value))}
              className="flex-1 accent-amber-500 cursor-pointer"
            />
            <span className="text-xs font-mono tabular-nums text-amber-300 shrink-0">
              {activeReplayFrame?.timeS.toFixed(1)}s /{' '}
              {sim.replayFrames[sim.replayFrames.length - 1].timeS.toFixed(1)}s
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
