'use client';

import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  ChevronDown,
  ChevronUp,
  History,
  Maximize2,
  Minimize2,
  Map as MapIcon,
  Minus,
  Plus,
  Mountain,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import TwinViewport, { CameraPreset } from '@/components/TwinViewport';
import BasinHeightmapMap from '@/components/BasinHeightmapMap';
import TelemetryDrawer from '@/components/TelemetryDrawer';
import ScenarioDrawer from '@/components/ScenarioDrawer';
import GeminiIntelDrawer from '@/components/GeminiIntelDrawer';
import ModelLibraryDrawer, { SplitSavePayload } from '@/components/ModelLibraryDrawer';
import ValidationDrawer from '@/components/ValidationDrawer';
import BotanicalDrawer from '@/components/BotanicalDrawer';
import DroneAssetPanel from '@/components/DroneAssetPanel';
import UsvAssetPanel from '@/components/UsvAssetPanel';
import {
  deleteLibraryModel,
  listLibraryModels,
  loadPlacedModels,
  reconcilePlacedModels,
  renameLibraryModel,
  saveLibraryModel,
  saveLibraryModelBuffer,
  savePlacedModels,
} from '@/lib/models/libraryStorage';
import {
  AiPlacementAction,
  LibraryModelMeta,
  PlacedModelInstance,
  WorldLocationId,
  resolveWorldPlacement,
} from '@/lib/models/placement';
import { DetectorToneIcon } from '@/components/SituationDetectorList';
import {
  evaluateDroneDetectors,
  evaluateUsvDetectors,
  overallDetectorTone,
} from '@/lib/sim/detectors';
import {
  createInitialSimulation,
  stepSimulation,
  triggerLandslide,
  updateLiveHydrologyConfig,
} from '@/lib/sim/engine';
import { createDefaultConfig } from '@/lib/sim/scenarios';
import { MissionConfig, ReplayFrame, SimulationState } from '@/lib/sim/types';
import DamHydraulicsDrawer from '@/components/DamHydraulicsDrawer';
import DamSimulationViewport from '@/components/DamSimulationViewport';
import DamControlDock from '@/components/DamControlDock';
import { useHydroStudioController } from '@/lib/hydro/useHydroStudioController';
import {
  DEFAULT_HYDRAULIC_INPUTS,
  HydraulicInputParams,
  HydraulicTelemetry,
  evaluateHydraulicTelemetry,
  stepReservoirSimulation,
} from '@/lib/dam/physics';

const CUSTOM_USV_DISMISSED_KEY = 'hydrotwin-custom-usv-dismissed-v1';

type ActiveDrawer =
  | 'none'
  | 'telemetry'
  | 'scenario'
  | 'gemini'
  | 'library'
  | 'validation'
  | 'botany'
  | 'dam';

const PHASE_LABELS: Record<string, string> = {
  standby: 'Standby',
  aerial_search: 'Aerial Search',
  target_acquired: 'Target Acquired',
  usv_dispatched: 'USV Dispatched',
  rescue_approach: 'Rescue Approach',
  rescue_complete: 'Rescue Complete',
  safe_fallback: 'Safe Fallback',
};

const USV_MODE_LABELS: Record<string, string> = {
  standby: 'Standby',
  transit: 'Transit',
  obstacle_avoid: 'Obstacle Avoid',
  rescue_hold: 'Rescue Hold',
  safe_fallback: 'Safe Fallback',
};

const HUMAN_STATE_LABELS: Record<string, string> = {
  swimming: 'Swimming',
  distress: 'Distress',
  fatigue: 'Fatigue',
  passive_floating: 'Passive Float',
  partial_submersion: 'Partial Subm.',
  submerged: 'Submerged',
  rescue_interaction: 'Rescue Contact',
  rescued: 'Rescued',
};

export default function DigitalTwinApp() {
  const mounted = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false
  );

  const [config, setConfig] = useState<MissionConfig>(() =>
    createDefaultConfig('river_flood', 20261208)
  );
  const [sim, setSim] = useState<SimulationState>(() =>
    createInitialSimulation(config)
  );
  const simStateRef = useRef<SimulationState>(sim);

  const [running, setRunning] = useState(false);
  const [speed, setSpeed] = useState<1 | 2 | 4>(1);
  const [activeDrawer, setActiveDrawer] = useState<ActiveDrawer>('none');
  const [dronePanelOpen, setDronePanelOpen] = useState(false);
  const [usvPanelOpen, setUsvPanelOpen] = useState(false);
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [mapExpanded, setMapExpanded] = useState(false);
  const [mapMinimized, setMapMinimized] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('overview');
  const [cameraPresetTrigger, setCameraPresetTrigger] = useState(0);
  const [customCameraPoint, setCustomCameraPoint] = useState<{ x: number; z: number } | null>(
    null
  );
  const [customDamUrl, setCustomDamUrl] = useState<string | null>(null);
  const [libraryModels, setLibraryModels] = useState<LibraryModelMeta[]>([]);
  const [placedModels, setPlacedModels] = useState<PlacedModelInstance[]>(() =>
    loadPlacedModels()
  );
  const [showWindVectors, setShowWindVectors] = useState(true);

  // Dam Hydrological Physics state (moderate initial elevation ~408m, 24m below crest)
  const [damVolumeM3, setDamVolumeM3] = useState<number>(28200000.0);
  const [damInputs, setDamInputs] = useState<HydraulicInputParams>(DEFAULT_HYDRAULIC_INPUTS);
  const [damTelemetry, setDamTelemetry] = useState<HydraulicTelemetry>(() =>
    evaluateHydraulicTelemetry(28200000.0, DEFAULT_HYDRAULIC_INPUTS)
  );
  const [damRunning, setDamRunning] = useState(true);
  const [damSpeed, setDamSpeed] = useState<1 | 2 | 5>(1);
  const [studioModeOpen, setStudioModeOpen] = useState(false);
  const [studioDockCollapsed, setStudioDockCollapsed] = useState(false);
  const studioController = useHydroStudioController({
    initialPoolElevationM: 66.0,
    tributaryInflowM3s: 140.0,
  });
  const damVolumeRef = useRef<number>(damVolumeM3);
  const damInputsRef = useRef<HydraulicInputParams>(damInputs);
  const damUserTouchedRef = useRef<boolean>(false);

  const droneCamCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const usvCamCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const droneCamThermalRef = useRef<boolean>(false);
  const usvCamThermalRef = useRef<boolean>(false);

  // Replay mode state
  const [replayMode, setReplayMode] = useState(false);
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayPlaying, setReplayPlaying] = useState(false);

  // Keep WebGL ref synchronized with latest simulation state
  useEffect(() => {
    simStateRef.current = sim;
  }, [sim]);

  // Load persisted 3D Model Library (IndexedDB) on mount & prune orphaned/corrupt placed items
  // Auto-bind a saved "hitem3d" model as the autonomous USV unless user previously dismissed it
  useEffect(() => {
    let active = true;
    listLibraryModels()
      .then((list) => {
        if (!active) return;
        setLibraryModels(list);
        setPlacedModels((prev) =>
          reconcilePlacedModels(prev, list, simStateRef.current.scenario)
        );
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // Support ?autostart=1 for instant demo/testing launch
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    if (params.get('autostart') === '1') {
      const timer = window.setTimeout(() => {
        setRunning(true);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  // Keyboard shortcut 'H' to toggle bottom control dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key.toLowerCase() === 'h') {
        setDockCollapsed((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Deterministic 10Hz SAR mission tick loop
  useEffect(() => {
    if (!running || replayMode) return;
    const timer = window.setInterval(() => {
      let current = simStateRef.current;
      for (let i = 0; i < speed; i++) {
        current = stepSimulation(current, 0.1);
        if (current.phase === 'rescue_complete') {
          setRunning(false);
          break;
        }
      }
      simStateRef.current = current;
      setSim(current);
    }, 100);
    return () => window.clearInterval(timer);
  }, [running, speed, replayMode]);

  // Continuous coupled Dam Hydrological Physics loop (dV/dt = Qin - Qout - Qloss)
  useEffect(() => {
    if (!damRunning) return;
    const timer = window.setInterval(() => {
      const dtDam = 0.1 * damSpeed;
      const ls = simStateRef.current.landslide;
      const surgeInflowBonus =
        ls.active && ls.phase === 'impact_surge' ? ls.surgeIntensity * 2600 : 0;
      const effectiveInputs: HydraulicInputParams = surgeInflowBonus > 0
        ? {
            ...damInputsRef.current,
            tributaryInflowM3s: damInputsRef.current.tributaryInflowM3s + surgeInflowBonus,
          }
        : damInputsRef.current;

      const { nextVolumeM3, telemetry: nextTelem } = stepReservoirSimulation(
        damVolumeRef.current,
        effectiveInputs,
        dtDam
      );
      damVolumeRef.current = nextVolumeM3;
      setDamVolumeM3(nextVolumeM3);
      setDamTelemetry(nextTelem);

      // Couple dam total discharge back into downstream SAR river current when operator modifies dam gates/inflow
      if (damUserTouchedRef.current) {
        const coupledRiverSpeed = Number(
          Math.max(0.75, Math.min(5.2, 0.85 + nextTelem.qOutflowTotalM3s / 620)).toFixed(2)
        );
        if (Math.abs(coupledRiverSpeed - simStateRef.current.config.currentSpeedMps) >= 0.12) {
          const updated = updateLiveHydrologyConfig(simStateRef.current, {
            currentSpeedMps: coupledRiverSpeed,
          });
          simStateRef.current = updated;
          setConfig(updated.config);
          setSim(updated);
        }
      }
    }, 100);
    return () => window.clearInterval(timer);
  }, [damRunning, damSpeed]);

  // Replay playback timer
  useEffect(() => {
    if (!replayMode || !replayPlaying) return;
    const frames = simStateRef.current.replayFrames;
    if (frames.length === 0) return;
    const timer = window.setInterval(() => {
      setReplayIndex((idx) => {
        if (idx + 1 >= frames.length) {
          setReplayPlaying(false);
          return idx;
        }
        return idx + 1;
      });
    }, Math.round(200 / speed));
    return () => window.clearInterval(timer);
  }, [replayMode, replayPlaying, speed]);

  const handleReset = useCallback(
    (nextConfig?: MissionConfig) => {
      const targetCfg = nextConfig ?? config;
      if (nextConfig) setConfig(nextConfig);
      const fresh = createInitialSimulation(targetCfg);
      simStateRef.current = fresh;
      setSim(fresh);
      setRunning(false);
      setReplayMode(false);
      setReplayPlaying(false);
      setReplayIndex(0);
    },
    [config]
  );

  const handleToggleMission = () => {
    if (replayMode) {
      setReplayMode(false);
      setReplayPlaying(false);
    }
    if (simStateRef.current.phase === 'rescue_complete') {
      const fresh = createInitialSimulation(config);
      fresh.running = true;
      simStateRef.current = fresh;
      setSim(fresh);
      setReplayMode(false);
      setReplayPlaying(false);
      setReplayIndex(0);
      setRunning(true);
      return;
    }
    const next = !running;
    simStateRef.current.running = next;
    setRunning(next);
  };

  const handleSelectCamera = (preset: CameraPreset) => {
    setCameraPreset(preset);
    setCameraPresetTrigger((c) => c + 1);
    if (preset === 'dam_landslide') {
      setActiveDrawer('dam');
    }
  };

  const handleUpdateDamInputs = useCallback((patch: Partial<HydraulicInputParams>) => {
    damUserTouchedRef.current = true;
    setDamInputs((prev) => {
      const updated = { ...prev, ...patch };
      damInputsRef.current = updated;
      const telem = evaluateHydraulicTelemetry(damVolumeRef.current, updated);
      setDamTelemetry(telem);
      return updated;
    });
  }, []);

  const handleResetDam = useCallback(() => {
    damUserTouchedRef.current = false;
    const initialVol = 28200000.0;
    damVolumeRef.current = initialVol;
    setDamVolumeM3(initialVol);
    setDamInputs(DEFAULT_HYDRAULIC_INPUTS);
    damInputsRef.current = DEFAULT_HYDRAULIC_INPUTS;
    const telem = evaluateHydraulicTelemetry(initialVol, DEFAULT_HYDRAULIC_INPUTS);
    setDamTelemetry(telem);
  }, []);

  const handleNavigateWorld = useCallback((x: number, z: number) => {
    setCustomCameraPoint({ x, z });
    setCameraPreset('custom_point');
    setCameraPresetTrigger((c) => c + 1);
  }, []);

  const handleSetCustomUsv = useCallback(
    (model: LibraryModelMeta | null) => {
      if (!model) {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem(CUSTOM_USV_DISMISSED_KEY, '1');
        }
        setPlacedModels((prev) => {
          const next = prev.filter((p) => !p.replaceUsv);
          savePlacedModels(next);
          return next;
        });
        return;
      }

      if (typeof window !== 'undefined') {
        window.localStorage.removeItem(CUSTOM_USV_DISMISSED_KEY);
      }
      const resolved = resolveWorldPlacement('usv', simStateRef.current.scenario);
      const instance: PlacedModelInstance = {
        instanceId: `inst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        modelId: model.id,
        modelName: model.name,
        locationId: 'usv',
        locationLabel: resolved.locationLabel,
        x: resolved.x,
        y: resolved.y,
        z: resolved.z,
        targetSizeM: resolved.defaultTargetSizeM,
        scaleMultiplier: 1,
        rotationDeg: 0,
        replaceDam: false,
        replaceUsv: true,
        placedAt: Date.now(),
      };
      setPlacedModels((prev) => {
        const next = [...prev.filter((p) => !p.replaceUsv), instance];
        savePlacedModels(next);
        return next;
      });
      setCameraPreset('usv_chase');
      setCameraPresetTrigger((c) => c + 1);
    },
    []
  );

  const handleUpdateCustomUsvTransform = useCallback(
    (patch: { scaleMultiplier?: number; rotationDeg?: number }) => {
      setPlacedModels((prev) => {
        const next = prev.map((p) =>
          p.replaceUsv
            ? {
                ...p,
                scaleMultiplier:
                  patch.scaleMultiplier !== undefined
                    ? patch.scaleMultiplier
                    : p.scaleMultiplier,
                rotationDeg:
                  patch.rotationDeg !== undefined ? patch.rotationDeg : p.rotationDeg,
              }
            : p
        );
        savePlacedModels(next);
        return next;
      });
    },
    []
  );

  const handleUploadLibraryModel = useCallback(
    async (file: File, customName: string, forceUseAsUsv = false) => {
      const meta = await saveLibraryModel(file, customName);
      setLibraryModels((prev) => [meta, ...prev]);
      if (forceUseAsUsv) {
        handleSetCustomUsv(meta);
      }
    },
    [handleSetCustomUsv]
  );

  const handleSaveSplitModels = useCallback(async (payload: SplitSavePayload) => {
    const saved: LibraryModelMeta[] = [];
    for (const part of payload.parts) {
      const meta = await saveLibraryModelBuffer(
        part.buffer,
        part.name,
        part.fileName,
        'model/gltf-binary'
      );
      saved.push(meta);
    }
    setLibraryModels((prev) => [...saved.reverse(), ...prev]);
  }, []);

  const handleRenameLibraryModel = useCallback(async (id: string, newName: string) => {
    const updated = await renameLibraryModel(id, newName);
    if (!updated) return;
    setLibraryModels((prev) => prev.map((m) => (m.id === id ? updated : m)));
    setPlacedModels((prev) => {
      const next = prev.map((p) =>
        p.modelId === id ? { ...p, modelName: updated.name } : p
      );
      savePlacedModels(next);
      return next;
    });
  }, []);

  const handleDeleteLibraryModel = useCallback(async (id: string) => {
    await deleteLibraryModel(id);
    setLibraryModels((prev) => prev.filter((m) => m.id !== id));
    setPlacedModels((prev) => {
      const next = prev.filter((p) => p.modelId !== id);
      savePlacedModels(next);
      return next;
    });
  }, []);

  const handlePlaceLibraryModel = useCallback(
    (
      model: LibraryModelMeta,
      locationId: Exclude<WorldLocationId, 'custom'>,
      scaleMultiplier = 1,
      rotationDeg = 0
    ) => {
      const resolved = resolveWorldPlacement(locationId, simStateRef.current.scenario);
      const instance: PlacedModelInstance = {
        instanceId: `inst-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        modelId: model.id,
        modelName: model.name,
        locationId: resolved.locationId,
        locationLabel: resolved.locationLabel,
        x: resolved.x,
        y: resolved.y,
        z: resolved.z,
        targetSizeM: resolved.defaultTargetSizeM,
        scaleMultiplier,
        rotationDeg,
        replaceDam: resolved.defaultReplaceDam,
        replaceUsv: resolved.defaultReplaceUsv,
        replaceDrone: resolved.defaultReplaceDrone,
        placedAt: Date.now(),
      };
      if (instance.replaceUsv && typeof window !== 'undefined') {
        window.localStorage.removeItem(CUSTOM_USV_DISMISSED_KEY);
      }
      setPlacedModels((prev) => {
        let filtered = prev;
        if (instance.replaceDam) filtered = filtered.filter((p) => !p.replaceDam);
        if (instance.replaceUsv) filtered = filtered.filter((p) => !p.replaceUsv);
        if (instance.replaceDrone) filtered = filtered.filter((p) => !p.replaceDrone);
        const next = [...filtered, instance];
        savePlacedModels(next);
        return next;
      });
      if (instance.replaceUsv) {
        setCameraPreset('usv_chase');
        setCameraPresetTrigger((c) => c + 1);
      } else if (instance.replaceDrone) {
        setCameraPreset('drone_chase');
        setCameraPresetTrigger((c) => c + 1);
      } else {
        handleNavigateWorld(resolved.x, resolved.z);
      }
    },
    [handleNavigateWorld]
  );

  const handleRemovePlacedModel = useCallback((instanceId: string) => {
    setPlacedModels((prev) => {
      const target = prev.find((p) => p.instanceId === instanceId);
      if (target?.replaceUsv && typeof window !== 'undefined') {
        window.localStorage.setItem(CUSTOM_USV_DISMISSED_KEY, '1');
      }
      const next = prev.filter((p) => p.instanceId !== instanceId);
      savePlacedModels(next);
      return next;
    });
  }, []);

  const handleFocusPlacedModel = useCallback(
    (item: PlacedModelInstance) => {
      if (item.replaceUsv) {
        setCameraPreset('usv_chase');
        setCameraPresetTrigger((c) => c + 1);
      } else if (item.replaceDrone) {
        setCameraPreset('drone_chase');
        setCameraPresetTrigger((c) => c + 1);
      } else {
        handleNavigateWorld(item.x, item.z);
      }
    },
    [handleNavigateWorld]
  );

  const handleApplyAiActions = useCallback(
    (actions: AiPlacementAction[]) => {
      let cameraFocus: { x: number; z: number } | null = null;
      let focusUsvChase = false;
      let focusDroneChase = false;
      setPlacedModels((prev) => {
        let next = [...prev];
        for (const act of actions) {
          if (act.type === 'place_model') {
            if (act.instance.replaceDam) {
              next = next.filter((p) => !p.replaceDam);
            }
            if (act.instance.replaceUsv) {
              next = next.filter((p) => !p.replaceUsv);
              if (typeof window !== 'undefined') {
                window.localStorage.removeItem(CUSTOM_USV_DISMISSED_KEY);
              }
              focusUsvChase = true;
            } else if (act.instance.replaceDrone) {
              next = next.filter((p) => !p.replaceDrone);
              focusDroneChase = true;
            } else {
              cameraFocus = { x: act.instance.x, z: act.instance.z };
            }
            next.push(act.instance);
          } else if (act.type === 'remove_model') {
            if (act.removeAll) {
              next = [];
            } else if (act.instanceId) {
              next = next.filter((p) => p.instanceId !== act.instanceId);
            } else if (act.modelId) {
              next = next.filter((p) => p.modelId !== act.modelId);
            } else if (act.modelName) {
              const target = act.modelName.toLowerCase().trim();
              next = next.filter(
                (p) => !p.modelName.toLowerCase().includes(target)
              );
            }
          } else if (act.type === 'focus_camera') {
            if (!focusUsvChase && !focusDroneChase) {
              cameraFocus = { x: act.x, z: act.z };
            }
          }
        }
        savePlacedModels(next);
        return next;
      });
      if (focusUsvChase) {
        setCameraPreset('usv_chase');
        setCameraPresetTrigger((c) => c + 1);
      } else if (focusDroneChase) {
        setCameraPreset('drone_chase');
        setCameraPresetTrigger((c) => c + 1);
      } else if (cameraFocus) {
        const pt = cameraFocus as { x: number; z: number };
        handleNavigateWorld(pt.x, pt.z);
      }
    },
    [handleNavigateWorld]
  );

  const handleEnterReplay = () => {
    const frames = simStateRef.current.replayFrames;
    if (frames.length === 0) return;
    setRunning(false);
    setReplayMode(true);
    setReplayIndex(0);
    setReplayPlaying(true);
  };

  const handleConfirmHumanReview = () => {
    const updated = {
      ...simStateRef.current,
      operatorReviewed: true,
    };
    simStateRef.current = updated;
    setSim(updated);
  };

  const handleAdjustFlowSpeed = (delta: number) => {
    const base = simStateRef.current.config.currentSpeedMps;
    const nextSpeed = Number(Math.max(0.5, Math.min(5.5, base + delta)).toFixed(2));
    const updated = updateLiveHydrologyConfig(simStateRef.current, {
      currentSpeedMps: nextSpeed,
    });
    simStateRef.current = updated;
    setConfig(updated.config);
    setSim(updated);
  };

  const handleAdjustObstacleCount = (delta: number) => {
    const curCount =
      simStateRef.current.config.obstacleCount ?? simStateRef.current.scenario.obstacles.length;
    const nextCount = Math.max(0, Math.min(12, curCount + delta));
    const updated = updateLiveHydrologyConfig(simStateRef.current, {
      obstacleCount: nextCount,
    });
    simStateRef.current = updated;
    setConfig(updated.config);
    setSim(updated);
  };

  const handleAdjustWindSpeed = (delta: number) => {
    const base = simStateRef.current.config.windSpeedMps;
    const nextWind = Number(Math.max(0, Math.min(15, base + delta)).toFixed(1));
    const updated = updateLiveHydrologyConfig(simStateRef.current, {
      windSpeedMps: nextWind,
    });
    simStateRef.current = updated;
    setConfig(updated.config);
    setSim(updated);
  };

  const handleTriggerLandslide = () => {
    if (replayMode) {
      setReplayMode(false);
      setReplayPlaying(false);
    }
    const updated = triggerLandslide(simStateRef.current);
    updated.running = true;
    simStateRef.current = updated;
    setSim(updated);
    setRunning(true);
  };

  const activeReplayFrame: ReplayFrame | null =
    replayMode && sim.replayFrames.length > 0
      ? sim.replayFrames[Math.min(replayIndex, sim.replayFrames.length - 1)]
      : null;

  const displayTime = activeReplayFrame ? activeReplayFrame.timeS : sim.timeS;
  const displayPhase = activeReplayFrame ? activeReplayFrame.phase : sim.phase;
  const displayHumanState = activeReplayFrame
    ? activeReplayFrame.humanState
    : sim.human.behaviourState;
  const displayUsvMode = activeReplayFrame ? activeReplayFrame.usvMode : sim.usv.mode;
  const displayGeoErr = activeReplayFrame
    ? activeReplayFrame.geolocationErrorM
    : sim.perception.geolocationErrorM;
  const displayUnc = activeReplayFrame
    ? activeReplayFrame.uncertaintyRadiusM
    : sim.perception.uncertaintyRadiusM;

  const droneOverallTone = overallDetectorTone(
    evaluateDroneDetectors(sim, activeReplayFrame)
  );
  const usvOverallTone = overallDetectorTone(
    evaluateUsvDetectors(sim, activeReplayFrame)
  );

  const toggleInspectorDrawer = (id: Exclude<ActiveDrawer, 'none'>) => {
    const next = activeDrawer === id ? 'none' : id;
    setActiveDrawer(next);
    if (next !== 'none') setUsvPanelOpen(false);
    if (next === 'dam') {
      setCameraPreset('dam_landslide');
      setCameraPresetTrigger((c) => c + 1);
    }
  };

  const toggleUsvPanel = () => {
    setUsvPanelOpen((prev) => {
      const next = !prev;
      if (next) setActiveDrawer('none');
      return next;
    });
  };

  // Compute desktop dock center & max-width based on open side sectors
  const dockDesktopPosClass = (() => {
    const rightOpen = usvPanelOpen || activeDrawer !== 'none';
    const rightW = usvPanelOpen ? 340 : activeDrawer !== 'none' ? 460 : 0;
    if (dronePanelOpen && rightOpen) {
      return rightW === 340
        ? 'md:left-1/2 md:max-w-[calc(100vw-720px)]'
        : 'md:left-[calc(340px+(100vw-800px)/2)] md:max-w-[calc(100vw-832px)]';
    }
    if (dronePanelOpen) {
      return 'md:left-[calc(340px+(100vw-340px)/2)] md:max-w-[calc(100vw-380px)]';
    }
    if (rightOpen) {
      return rightW === 340
        ? 'md:left-[calc((100vw-340px)/2)] md:max-w-[calc(100vw-380px)]'
        : 'md:left-[calc((100vw-460px)/2)] md:max-w-[calc(100vw-520px)]';
    }
    return '';
  })();

  if (!mounted) {
    return (
      <div className="relative w-screen h-screen overflow-hidden bg-[#07090E] flex items-center justify-center text-slate-400">
        <div className="flex items-center gap-2 text-xs font-mono">
          <div className="w-3 h-3 rounded-full border-2 border-cyan-400 border-t-transparent animate-spin" />
          <span>HydroTwin SAR yuklanmoqda...</span>
        </div>
      </div>
    );
  }

  return (
    <div
      data-phase={displayPhase}
      data-elapsed={displayTime.toFixed(1)}
      className="relative w-screen h-screen overflow-hidden bg-[#07090E] text-slate-100 select-none"
    >
      {/* Full-bleed 3D WebGL Digital Twin Viewport */}
      <TwinViewport
        simStateRef={simStateRef}
        replayFrame={activeReplayFrame}
        cameraPreset={cameraPreset}
        cameraPresetTrigger={cameraPresetTrigger}
        customCameraPoint={customCameraPoint}
        scenario={sim.scenario}
        droneCamCanvasRef={droneCamCanvasRef}
        usvCamCanvasRef={usvCamCanvasRef}
        droneCamThermalRef={droneCamThermalRef}
        usvCamThermalRef={usvCamThermalRef}
        damInputs={damInputs}
        damTelemetry={damTelemetry}
        customDamUrl={customDamUrl}
        placedModels={placedModels}
        onInvalidPlacedModel={handleRemovePlacedModel}
        showWindVectors={showWindVectors}
      />

      {/* Strict 3-Zone Top Bar */}
      <header className="fixed top-0 left-0 right-0 z-20 h-14 px-5 flex items-center justify-between gap-8 bg-[#0B0E17]/95 border-b border-slate-800">
        {/* Zone 1: Single-line Wordmark */}
        <span className="text-base font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          HydroTwin SAR
        </span>

        {/* Zone 2: Clean Text Navigation Links */}
        <nav
          aria-label="Workspace Panels"
          className="hidden md:flex items-center gap-6 text-xs font-medium"
        >
          {(
            [
              ['telemetry', 'Telemetry'],
              ['dam', "To'g'on (Gidravlika)"],
              ['library', 'Kutubxona (3D)'],
              ['scenario', 'Scenario'],
              ['gemini', 'AI Chat / Intel'],
              ['validation', 'Validation'],
              ['botany', 'Botanika (80 Tur)'],
            ] as const
          ).map(([id, label]) => {
            const active = activeDrawer === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => toggleInspectorDrawer(id)}
                className={`py-1.5 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'border-cyan-400 text-slate-100'
                    : 'border-transparent text-slate-400 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single Primary Action */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleToggleMission}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-cyan-500 text-slate-950 hover:bg-cyan-400 transition-colors whitespace-nowrap shrink-0"
          >
            {running ? (
              <>
                <Pause className="w-3.5 h-3.5" />
                <span>Pause Mission</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>
                  {sim.phase === 'rescue_complete'
                    ? 'Restart Mission'
                    : sim.timeS > 0
                      ? 'Resume Mission'
                      : 'Launch Mission'}
                </span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Mobile Drawer Quick Switcher (shown only on < md screens, clean single row) */}
      <div className="fixed top-16 left-3 right-3 z-10 flex md:hidden items-center justify-between gap-1.5">
        {(
          [
            ['telemetry', 'Telemetry'],
            ['dam', "To'g'on"],
            ['library', 'Kutubxona'],
            ['scenario', 'Scenario'],
            ['gemini', 'AI Chat'],
            ['validation', 'Tests'],
            ['botany', 'Flora'],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => toggleInspectorDrawer(id)}
            className={`flex-1 py-1.5 text-[11px] font-medium rounded-md border transition-colors whitespace-nowrap ${
              activeDrawer === id
                ? 'bg-slate-800 border-cyan-500 text-cyan-200'
                : 'bg-[#0B0E17]/95 border-slate-800 text-slate-200'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Left Side Drone Sector Toggle Button (visible when collapsed) */}
      {!dronePanelOpen && (
        <button
          type="button"
          onClick={() => setDronePanelOpen(true)}
          aria-label="Dron bort sektorini ochish"
          className="fixed top-1/2 -translate-y-1/2 left-3 z-20 inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-[#0B0E17]/95 border border-slate-700 hover:border-cyan-400 text-slate-100 transition-colors"
        >
          <DetectorToneIcon tone={droneOverallTone} />
          <span>Dron</span>
        </button>
      )}

      {/* Right Side USV Sector Toggle Button (visible when collapsed & no right inspector/expanded map open) */}
      {!usvPanelOpen && activeDrawer === 'none' && !mapExpanded && (
        <button
          type="button"
          onClick={toggleUsvPanel}
          aria-label="Kema bort sektorini ochish"
          className="fixed top-1/2 -translate-y-1/2 right-3 z-20 inline-flex items-center gap-2 px-3 py-2 text-xs font-medium rounded-lg bg-[#0B0E17]/95 border border-slate-700 hover:border-orange-400 text-slate-100 transition-colors"
        >
          <DetectorToneIcon tone={usvOverallTone} />
          <span>Kema</span>
        </button>
      )}

      {/* Compact Top-Left Telemetry Readout (Zero overlap with left drone panel or mobile switcher) */}
      <section
        aria-label="Mission Status Summary"
        className={`fixed top-26 md:top-18 left-3 right-3 md:right-auto z-10 md:w-[340px] px-3.5 py-2.5 rounded-lg bg-[#0B0E17]/92 border border-slate-800 space-y-1.5 transition-all duration-200 ${
          dronePanelOpen ? 'md:left-[356px]' : 'md:left-4'
        }`}
      >
        <div className="flex items-center justify-between text-[11px] text-slate-400">
          <span className="truncate font-medium text-slate-200">
            {sim.scenario.name}
          </span>
          <span className="font-mono tabular-nums text-cyan-300 shrink-0 ml-2">
            T+{displayTime.toFixed(1)}s
          </span>
        </div>
        <div className="text-[11px] text-slate-500">
          Simulated Research Baseline · {sim.scenario.maxPeakElevationM}m Peak → Ocean
        </div>
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 pt-1 border-t border-slate-800/80 text-[11px] font-mono tabular-nums">
          <div className="text-slate-400 whitespace-nowrap truncate">
            Phase:{' '}
            <span className="text-slate-100">
              {PHASE_LABELS[displayPhase] ?? displayPhase}
            </span>
          </div>
          <div className="text-slate-400 whitespace-nowrap truncate">
            USV:{' '}
            <span className="text-orange-300">
              {USV_MODE_LABELS[displayUsvMode] ?? displayUsvMode}
            </span>
          </div>
          <div className="text-slate-400 whitespace-nowrap truncate">
            Human:{' '}
            <span className="text-amber-300">
              {HUMAN_STATE_LABELS[displayHumanState] ?? displayHumanState}
            </span>
          </div>
          <div className="text-slate-400 whitespace-nowrap truncate">
            Geo Err:{' '}
            <span className="text-cyan-300">
              {displayGeoErr !== null
                ? `${displayGeoErr.toFixed(1)}m (±${displayUnc?.toFixed(1)}m)`
                : '—'}
            </span>
          </div>
        </div>
      </section>

      {/* Top-Right Collapsible/Expandable 10x Topographic Area Map (hidden when right drawer or USV panel open) */}
      {!usvPanelOpen && activeDrawer === 'none' && (
        <section
          aria-label="Hudud Topografik Xaritasi"
          className={`hidden md:block fixed top-18 right-4 z-15 rounded-lg bg-[#0B0E17]/92 border border-slate-800 transition-all duration-200 ${
            mapMinimized
              ? 'w-auto'
              : mapExpanded
                ? 'w-[min(500px,calc(100vw-400px))]'
                : 'w-[244px]'
          }`}
        >
          {mapMinimized ? (
            <button
              type="button"
              onClick={() => setMapMinimized(false)}
              className="flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-200 hover:text-cyan-300"
            >
              <MapIcon className="w-3.5 h-3.5 text-cyan-400" />
              <span>
                Xarita ({((sim.scenario.macroBounds.maxX - sim.scenario.macroBounds.minX) / 1000).toFixed(0)}×{((sim.scenario.macroBounds.maxZ - sim.scenario.macroBounds.minZ) / 1000).toFixed(1)} km)
              </span>
            </button>
          ) : (
            <div className="p-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <div className="flex items-center gap-1.5 text-slate-200 font-medium truncate">
                  <MapIcon className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                  <span className="truncate">Hudud Xaritasi · 10x</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => setMapExpanded((e) => !e)}
                    aria-label={mapExpanded ? 'Xaritani kichraytirish' : 'Xaritani kattalashtirish'}
                    className="p-1 rounded text-slate-400 hover:text-cyan-300 hover:bg-slate-800/80 transition-colors"
                  >
                    {mapExpanded ? (
                      <Minimize2 className="w-3.5 h-3.5" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMapMinimized(true)}
                    aria-label="Xaritani yig'ish"
                    className="px-1.5 py-0.5 rounded text-[10px] text-slate-400 hover:text-slate-100 hover:bg-slate-800/80 transition-colors"
                  >
                    —
                  </button>
                </div>
              </div>
              <BasinHeightmapMap
                scenario={sim.scenario}
                dronePos={
                  activeReplayFrame ? activeReplayFrame.dronePos : sim.drone.position
                }
                usvPos={{
                  x: activeReplayFrame ? activeReplayFrame.usvX : sim.usv.x,
                  z: activeReplayFrame ? activeReplayFrame.usvZ : sim.usv.z,
                }}
                humanPos={{
                  x: activeReplayFrame ? activeReplayFrame.humanX : sim.human.x,
                  z: activeReplayFrame ? activeReplayFrame.humanZ : sim.human.z,
                  present: sim.human.present,
                }}
                estimatedPos={
                  activeReplayFrame
                    ? activeReplayFrame.estimatedPos
                    : sim.perception.estimatedPos
                }
                uncertaintyRadiusM={
                  activeReplayFrame
                    ? activeReplayFrame.uncertaintyRadiusM
                    : sim.perception.uncertaintyRadiusM
                }
                usvPath={
                  activeReplayFrame ? activeReplayFrame.usvPath : sim.usv.plannedPath
                }
                footprintCorners={
                  activeReplayFrame
                    ? activeReplayFrame.footprintCorners
                    : sim.perception.footprintCorners
                }
                compact={!mapExpanded}
                initialMode="macro"
                onSelectWorldPoint={handleNavigateWorld}
              />
            </div>
          )}
        </section>
      )}

      {/* Collapsible Unified Bottom Control Dock */}
      <div
        className={`fixed bottom-4 left-1/2 -translate-x-1/2 z-20 max-w-[960px] w-[94vw] transition-all duration-200 ${dockDesktopPosClass} ${
          dockCollapsed ? 'translate-y-[calc(100%-22px)]' : 'translate-y-0'
        }`}
      >
        <div className="flex justify-center">
          <button
            type="button"
            onClick={() => setDockCollapsed((c) => !c)}
            className="inline-flex items-center gap-1.5 px-3 py-1 text-[11px] font-medium rounded-t-lg bg-[#0B0E17]/95 border border-b-0 border-slate-800 text-slate-300 hover:text-slate-100"
          >
            {dockCollapsed ? (
              <>
                <ChevronUp className="w-3.5 h-3.5" />
                <span>Show Controls</span>
              </>
            ) : (
              <>
                <ChevronDown className="w-3.5 h-3.5" />
                <span>Hide Controls</span>
              </>
            )}
          </button>
        </div>

        <div className="p-3 rounded-xl bg-[#0B0E17]/95 border border-slate-800 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* Camera Presets */}
            <div className="flex items-center gap-1 bg-[#07090E] p-1 rounded-lg border border-slate-800 overflow-x-auto max-w-full">
              {(
                [
                  ['overview', 'Overview'],
                  ['basin_macro', 'Hudud 10x'],
                  ['mountain_peak', "Tog' 4000m"],
                  ['lake_tributaries', "Ko'l & Irmoq"],
                  ['dam_landslide', "To'g'on"],
                  ['river_ponds', "Keng Daryo"],
                  ['ocean_delta', "Qo'shilish"],
                  ['drone_chase', 'Drone'],
                  ['usv_chase', 'USV'],
                  ['target_focus', 'Target'],
                  ['tactical_top', 'Top-Down'],
                ] as const
              ).map(([presetId, label]) => (
                <button
                  key={presetId}
                  type="button"
                  data-camera-preset={presetId}
                  onClick={() => handleSelectCamera(presetId)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    cameraPreset === presetId
                      ? 'bg-slate-800 text-cyan-300'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {/* Simulation Speed, Replay & Reset */}
            <div className="flex items-center gap-2 shrink-0">
              <div className="flex items-center gap-1 bg-[#07090E] p-1 rounded-lg border border-slate-800">
                {([1, 2, 4] as const).map((spd) => (
                  <button
                    key={spd}
                    type="button"
                    onClick={() => setSpeed(spd)}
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
                  onClick={() =>
                    replayMode ? setReplayMode(false) : handleEnterReplay()
                  }
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    replayMode
                      ? 'border-amber-500 bg-amber-950/30 text-amber-200'
                      : 'border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>{replayMode ? 'Exit Replay' : 'Replay'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => handleReset()}
                aria-label="Reset Simulation"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-700 bg-[#07090E] text-slate-300 hover:text-slate-100 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Reset</span>
              </button>
            </div>
          </div>

          {/* Live Environment Physics Controls: Flow Velocity, Obstacle Count (0-12), Mountain Landslide */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-800/80 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex items-center gap-1.5 bg-[#07090E] px-2 py-1 rounded-lg border border-slate-800">
                <Waves className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                <span className="text-slate-400">Oqim:</span>
                <button
                  type="button"
                  onClick={() => handleAdjustFlowSpeed(-0.5)}
                  aria-label="Oqim tezligini kamaytirish"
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
                  onClick={() => handleAdjustFlowSpeed(0.5)}
                  aria-label="Oqim tezligini oshirish"
                  className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <div className="inline-flex items-center gap-1.5 bg-[#07090E] px-2 py-1 rounded-lg border border-slate-800">
                <span className="text-slate-400">To&apos;siqlar:</span>
                <button
                  type="button"
                  onClick={() => handleAdjustObstacleCount(-1)}
                  aria-label="To'siqlar sonini kamaytirish"
                  className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                >
                  <Minus className="w-3 h-3" />
                </button>
                <span className="font-mono tabular-nums min-w-[20px] text-center text-slate-100">
                  {sim.scenario.obstacles.length}
                </span>
                <button
                  type="button"
                  onClick={() => handleAdjustObstacleCount(1)}
                  aria-label="To'siqlar sonini oshirish"
                  className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <div className="inline-flex items-center gap-1.5 bg-[#07090E] px-2 py-1 rounded-lg border border-slate-800">
                <Wind className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                <span className="text-slate-400">Shamol:</span>
                <button
                  type="button"
                  onClick={() => handleAdjustWindSpeed(-1.5)}
                  aria-label="Shamol tezligini kamaytirish"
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
                  onClick={() => handleAdjustWindSpeed(1.5)}
                  aria-label="Shamol tezligini oshirish"
                  className="p-0.5 rounded hover:bg-slate-800 text-slate-300 hover:text-slate-100"
                >
                  <Plus className="w-3 h-3" />
                </button>
              </div>

              <button
                type="button"
                aria-pressed={showWindVectors}
                onClick={() => setShowWindVectors((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors ${
                  showWindVectors
                    ? 'border-sky-500/50 bg-sky-950/40 text-sky-200'
                    : 'border-slate-800 bg-[#07090E] text-slate-400 hover:text-slate-200'
                }`}
              >
                <Wind className="w-3 h-3" />
                <span>Vektorlar</span>
              </button>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {sim.landslide.floodWaterRiseM > 0.02 && (
                <span className="font-mono text-[11px] text-amber-300 whitespace-nowrap">
                  Sath: +{sim.landslide.floodWaterRiseM.toFixed(2)}m
                </span>
              )}
              <span className="hidden sm:inline font-mono text-[11px] text-slate-400">
                Loyqalik: <strong className="text-slate-200">{Math.round(sim.effectiveTurbidity * 100)}%</strong>
              </span>
              <button
                type="button"
                data-action="trigger-landslide"
                onClick={handleTriggerLandslide}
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
                    ? "To'g'ondan suv toshmoqda!"
                    : sim.landslide.active
                      ? sim.landslide.phase === 'sliding'
                        ? "Ko'chki tushmoqda..."
                        : "Toshqin to'lqini!"
                      : "Tog' ko'chkisi"}
                </span>
              </button>
            </div>
          </div>

          {/* Replay Scrubber Row */}
          {replayMode && sim.replayFrames.length > 0 && (
            <div className="flex items-center gap-3 pt-2 border-t border-slate-800">
              <button
                type="button"
                onClick={() => setReplayPlaying((p) => !p)}
                className="px-2.5 py-1 text-xs font-medium rounded bg-amber-500 text-slate-950 hover:bg-amber-400 shrink-0"
              >
                {replayPlaying ? 'Pause' : 'Play'}
              </button>
              <input
                aria-label="Mission Replay Timeline"
                type="range"
                min={0}
                max={sim.replayFrames.length - 1}
                value={replayIndex}
                onChange={(e) => {
                  setReplayPlaying(false);
                  setReplayIndex(Number(e.target.value));
                }}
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

      {/* Left Drone Asset Sector */}
      <DroneAssetPanel
        open={dronePanelOpen}
        onClose={() => setDronePanelOpen(false)}
        sim={sim}
        replayFrame={activeReplayFrame}
        onFocus3D={() => handleSelectCamera('drone_chase')}
        onFocusTarget3D={() => handleSelectCamera('target_focus')}
        camCanvasRef={droneCamCanvasRef}
        camThermalRef={droneCamThermalRef}
      />

      {/* Right USV Vessel Asset Sector */}
      <UsvAssetPanel
        open={usvPanelOpen}
        onClose={() => setUsvPanelOpen(false)}
        sim={sim}
        replayFrame={activeReplayFrame}
        onFocus3D={() => handleSelectCamera('usv_chase')}
        onFocusTarget3D={() => handleSelectCamera('target_focus')}
        camCanvasRef={usvCamCanvasRef}
        camThermalRef={usvCamThermalRef}
        libraryModels={libraryModels}
        activeCustomUsv={placedModels.find((p) => p.replaceUsv) ?? null}
        onSelectCustomUsv={handleSetCustomUsv}
        onUpdateCustomUsvTransform={handleUpdateCustomUsvTransform}
        onUploadAndUseAsUsv={(file, name) => handleUploadLibraryModel(file, name, true)}
      />

      {/* Slide-Over Inspection & Intelligence Drawers */}
      <TelemetryDrawer
        open={activeDrawer === 'telemetry'}
        onClose={() => setActiveDrawer('none')}
        sim={sim}
        replayFrame={activeReplayFrame}
        onConfirmHumanReview={handleConfirmHumanReview}
        onNavigateWorld={handleNavigateWorld}
      />
      {activeDrawer === 'scenario' && (
        <ScenarioDrawer
          open
          onClose={() => setActiveDrawer('none')}
          activeConfig={config}
          onApplyConfig={(nextCfg) => {
            handleReset(nextCfg);
            setActiveDrawer('none');
          }}
        />
      )}
      <GeminiIntelDrawer
        open={activeDrawer === 'gemini'}
        onClose={() => setActiveDrawer('none')}
        sim={sim}
        libraryModels={libraryModels}
        placedModels={placedModels}
        onApplyAiActions={handleApplyAiActions}
        onOpenLibrary={() => setActiveDrawer('library')}
      />
      <ModelLibraryDrawer
        open={activeDrawer === 'library'}
        onClose={() => setActiveDrawer('none')}
        models={libraryModels}
        placedModels={placedModels}
        onUploadModel={handleUploadLibraryModel}
        onSaveSplitModels={handleSaveSplitModels}
        onRenameModel={handleRenameLibraryModel}
        onDeleteModel={handleDeleteLibraryModel}
        onPlaceModel={handlePlaceLibraryModel}
        onRemovePlacedModel={handleRemovePlacedModel}
        onFocusPlacedModel={handleFocusPlacedModel}
        onOpenAiChat={() => setActiveDrawer('gemini')}
      />
      <ValidationDrawer
        open={activeDrawer === 'validation'}
        onClose={() => setActiveDrawer('none')}
      />
      <BotanicalDrawer
        open={activeDrawer === 'botany'}
        onClose={() => setActiveDrawer('none')}
        windSpeedMps={sim.config.windSpeedMps ?? 3.2}
        scenario={sim.scenario}
      />
      <DamHydraulicsDrawer
        open={activeDrawer === 'dam'}
        onClose={() => setActiveDrawer('none')}
        telemetry={damTelemetry}
        inputs={damInputs}
        onUpdateInputs={handleUpdateDamInputs}
        onResetDam={handleResetDam}
        onTriggerLandslide={() => {
          handleSelectCamera('dam_landslide');
          handleTriggerLandslide();
        }}
        onFocusDamCamera={(preset) => handleSelectCamera(preset ?? 'dam_landslide')}
        activeCameraPreset={cameraPreset}
        damRunning={damRunning}
        onToggleDamRunning={() => setDamRunning((r) => !r)}
        damSpeed={damSpeed}
        onSetDamSpeed={setDamSpeed}
        onOpenStudioMode={() => setStudioModeOpen(true)}
        onLoadCustomDam={(url) => {
          if (customDamUrl && customDamUrl.startsWith('blob:')) {
            URL.revokeObjectURL(customDamUrl);
          }
          setCustomDamUrl(url);
        }}
        hasCustomDam={Boolean(customDamUrl) || placedModels.some((m) => m.replaceDam)}
        onRestoreDefaultDam={() => {
          if (customDamUrl && customDamUrl.startsWith('blob:')) {
            URL.revokeObjectURL(customDamUrl);
          }
          setCustomDamUrl(null);
          setPlacedModels((prev) => {
            const next = prev.filter((m) => !m.replaceDam);
            savePlacedModels(next);
            return next;
          });
        }}
        sim={sim}
      />

      {/* High-Detail Canyon Dam Studio Modal */}
      {studioModeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="To'g'on Kanyon 3D Studiyasi"
          className="fixed inset-0 z-50 bg-[#07090E] flex flex-col"
        >
          <div className="h-12 px-4 flex items-center justify-between bg-[#0B0E17] border-b border-slate-800 shrink-0">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-100">
              <Waves className="w-4 h-4 text-cyan-400" />
              <span>To&apos;g&apos;on Kanyon 3D Studiyasi (Batafsil Gidravlika &amp; GLSL Suv)</span>
            </div>
            <button
              type="button"
              onClick={() => setStudioModeOpen(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-medium border border-slate-700 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
              <span>HydroTwin SAR ga Qaytish</span>
            </button>
          </div>
          <div className="relative flex-1 overflow-hidden">
            <DamSimulationViewport
              telemetry={studioController.snapshot.legacyTelemetry}
              inputs={{
                tributaryInflowM3s: studioController.snapshot.tributaryInflowM3s,
                rainIntensityMmH: studioController.hydroSim.environment.rainfallMmH,
                catchmentAreaKm2: 320.0,
                sluiceGateOpenPct:
                  studioController.snapshot.gates.find((g) => g.kind === 'low_level_sluice')
                    ?.currentOpeningPct ?? 0,
                spillwayGateOpenPct:
                  studioController.snapshot.gates.find((g) => g.kind === 'spillway_radial')
                    ?.currentOpeningPct ?? 0,
                evaporationRateMmD: studioController.hydroSim.environment.evaporationMmDay,
              }}
              activeCamera={studioController.activeCamera}
              hydroSim={studioController.hydroSim}
              running={studioController.running}
              speed={studioController.speed}
              vizFlags={studioController.vizFlags}
              interactionMode={studioController.interactionMode}
              onStepSnapshot={studioController.handleStepSnapshot}
              onPlaceGauge={studioController.handlePlaceGauge}
              onPlaceTransect={studioController.handlePlaceTransect}
              onEngineResolved={studioController.handleEngineResolved}
              canvasRefOut={studioController.canvasRef}
              stepTriggerToken={studioController.stepTriggerToken}
            />
            <DamControlDock
              controller={studioController}
              collapsed={studioDockCollapsed}
              onToggleCollapse={() => setStudioDockCollapsed((c) => !c)}
            />
          </div>
        </div>
      )}
    </div>
  );
}
