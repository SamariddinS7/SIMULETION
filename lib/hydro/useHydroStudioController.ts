'use client';

import { useCallback, useRef, useState } from 'react';
import {
  ActiveComputeEngine,
  DEFAULT_VISUALIZATION_FLAGS,
  EnvironmentState,
  HydroPhysicsConfig,
  HydroVisualizationFlags,
} from '@/lib/hydro/physics/PhysicsConfig';
import {
  exportFieldEsriAsciiGrid,
  exportTelemetryHistoryCsv,
  TelemetryTimeSeriesPoint,
} from '@/lib/hydro/physics/WaterMeasurements';
import {
  HydroSimulationSnapshot,
  HydroWaterSimulation,
} from '@/lib/hydro/physics/WaterSimulation';
import { GateKind } from '@/lib/hydro/physics/GateController';
import { createCanyonBoatState, HydroBoatState } from '@/lib/hydro/interactions/BoatWaterInteraction';
import { createCanyonHumanState, HydroHumanState } from '@/lib/hydro/interactions/HumanWaterInteraction';
import type { TerrainInteractionMode } from '@/components/DamSimulationViewport';
import type { CameraPresetId } from '@/components/DamControlDock';

function triggerDownload(filename: string, mimeType: string, content: string): void {
  if (typeof document === 'undefined') return;
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function useHydroStudioController(initialOptions?: {
  initialPoolElevationM?: number;
  tributaryInflowM3s?: number;
}) {
  const [hydroSim] = useState<HydroWaterSimulation>(
    () =>
      new HydroWaterSimulation({
        initialPoolElevationM: initialOptions?.initialPoolElevationM ?? 66.0,
        tributaryInflowM3s: initialOptions?.tributaryInflowM3s ?? 140.0,
      })
  );

  const [snapshot, setSnapshot] = useState<HydroSimulationSnapshot>(() => hydroSim.getSnapshot());
  const [history, setHistory] = useState<TelemetryTimeSeriesPoint[]>(() => [...hydroSim.getHistory()]);
  const [fps, setFps] = useState<number>(60);
  const [boatState, setBoatState] = useState<HydroBoatState>(() => createCanyonBoatState());
  const [humanState, setHumanState] = useState<HydroHumanState>(() => createCanyonHumanState());

  const [running, setRunning] = useState<boolean>(true);
  const [speed, setSpeed] = useState<number>(1);
  const [stepTriggerToken, setStepTriggerToken] = useState<number>(0);
  const [activeCamera, setActiveCamera] = useState<CameraPresetId>('overview');
  const [vizFlags, setVizFlags] = useState<HydroVisualizationFlags>(DEFAULT_VISUALIZATION_FLAGS);
  const [interactionMode, setInteractionMode] = useState<TerrainInteractionMode>('orbit');
  const [engineWarning, setEngineWarning] = useState<string | null>(null);
  const [resolvedEngine, setResolvedEngine] = useState<ActiveComputeEngine>('cpu-sync');
  const [, setConfigRevision] = useState<number>(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const syncFromSim = useCallback(() => {
    setSnapshot(hydroSim.getSnapshot());
    setHistory([...hydroSim.getHistory()]);
    setConfigRevision((r) => r + 1);
  }, [hydroSim]);

  const handleStepSnapshot = useCallback(
    (
      snap: HydroSimulationSnapshot,
      measuredFps: number,
      boat: HydroBoatState,
      human: HydroHumanState
    ) => {
      setSnapshot(snap);
      setHistory([...hydroSim.getHistory()]);
      setFps(measuredFps);
      setBoatState(boat);
      setHumanState(human);
    },
    [hydroSim]
  );

  const handleSingleStep = useCallback(() => {
    setRunning(false);
    setStepTriggerToken((t) => t + 1);
  }, []);

  const handleReset = useCallback(
    (poolElevationM?: number) => {
      hydroSim.reset(poolElevationM);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleSetTributaryInflow = useCallback(
    (qM3s: number) => {
      hydroSim.setTributaryInflow(qM3s);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleSetGateTarget = useCallback(
    (gateId: string, openPct: number, immediate = false) => {
      hydroSim.setGateOpeningTarget(gateId, openPct, immediate);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleSetGateSpeed = useCallback(
    (gateId: string, speedPctPerSec: number) => {
      hydroSim.setGateSpeed(gateId, speedPctPerSec);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleSetAllGates = useCallback(
    (openPct: number, kindFilter?: GateKind) => {
      hydroSim.setAllGatesOpeningTarget(openPct, kindFilter);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleUpdateEnvironment = useCallback(
    (patch: Partial<EnvironmentState>) => {
      hydroSim.updateEnvironment(patch);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleUpdatePhysicsConfig = useCallback(
    (patch: Partial<HydroPhysicsConfig>) => {
      hydroSim.updatePhysicsConfig(patch);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleUpdateVizFlags = useCallback((patch: Partial<HydroVisualizationFlags>) => {
    setVizFlags((prev) => ({ ...prev, ...patch }));
  }, []);

  const handlePlaceGauge = useCallback(
    (x: number, z: number) => {
      const idx = hydroSim.gauges.length + 1;
      hydroSim.addVirtualGauge(`Probe #${idx}`, x, z);
      setInteractionMode('orbit');
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleRemoveGauge = useCallback(
    (id: string) => {
      hydroSim.removeVirtualGauge(id);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handlePlaceTransect = useCallback(
    (x1: number, z1: number, x2: number, z2: number) => {
      const idx = hydroSim.crossSections.length + 1;
      hydroSim.addCrossSection(`XS #${idx}`, x1, z1, x2, z2);
      setInteractionMode('orbit');
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const handleEngineResolved = useCallback(
    (engine: ActiveComputeEngine, warning: string | null) => {
      setResolvedEngine(engine);
      setEngineWarning(warning);
      syncFromSim();
    },
    [syncFromSim]
  );

  const handleApplyScenario = useCallback(
    (scenarioId: 'photo_match' | 'monsoon_flood' | 'evacuation' | 'dambreak_surge' | 'low_flow') => {
      hydroSim.applyScenario(scenarioId);
      syncFromSim();
    },
    [hydroSim, syncFromSim]
  );

  const exportCsvTelemetry = useCallback(() => {
    const csv = exportTelemetryHistoryCsv(hydroSim.getHistory());
    triggerDownload(`hydro_telemetry_${Math.round(hydroSim.elapsedTimeS)}s.csv`, 'text/csv', csv);
  }, [hydroSim]);

  const exportJsonSnapshot = useCallback(() => {
    const payload = {
      exportedAt: new Date().toISOString(),
      snapshot: hydroSim.getSnapshot(),
      boatState,
      humanState,
    };
    triggerDownload(
      `hydro_snapshot_${Math.round(hydroSim.elapsedTimeS)}s.json`,
      'application/json',
      JSON.stringify(payload, null, 2)
    );
  }, [hydroSim, boatState, humanState]);

  const exportJsonConfig = useCallback(() => {
    const payload = {
      config: hydroSim.config,
      environment: hydroSim.environment,
      tributaryInflowM3s: hydroSim.tributaryInflowM3s,
      initialPoolElevationM: hydroSim.initialPoolElevationM,
      gates: hydroSim.gates.map((g) => ({
        id: g.id,
        targetOpeningPct: g.targetOpeningPct,
        speedPctPerSec: g.speedPctPerSec,
      })),
    };
    triggerDownload('hydro_config.json', 'application/json', JSON.stringify(payload, null, 2));
  }, [hydroSim]);

  const exportEsriGrid = useCallback(
    (kind: 'depth' | 'speed' | 'max_depth' | 'surface_elevation') => {
      const asc = exportFieldEsriAsciiGrid(hydroSim.state, kind);
      triggerDownload(`hydro_${kind}_${hydroSim.config.qualityTier.toLowerCase()}.asc`, 'text/plain', asc);
    },
    [hydroSim]
  );

  const exportCanvasPng = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dataUrl = canvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `hydro_viewport_${Math.round(hydroSim.elapsedTimeS)}s.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }, [hydroSim]);

  return {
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
    stepTriggerToken,
    activeCamera,
    setActiveCamera,
    vizFlags,
    interactionMode,
    setInteractionMode,
    engineWarning,
    resolvedEngine,
    canvasRef,
    handleStepSnapshot,
    handleSingleStep,
    handleReset,
    handleSetTributaryInflow,
    handleSetGateTarget,
    handleSetGateSpeed,
    handleSetAllGates,
    handleUpdateEnvironment,
    handleUpdatePhysicsConfig,
    handleUpdateVizFlags,
    handlePlaceGauge,
    handleRemoveGauge,
    handlePlaceTransect,
    handleEngineResolved,
    handleApplyScenario,
    exportCsvTelemetry,
    exportJsonSnapshot,
    exportJsonConfig,
    exportEsriGrid,
    exportCanvasPng,
  };
}
