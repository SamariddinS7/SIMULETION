'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import PerfMonitorOverlay, {
  PerfMonitorHandle,
  usePerfModeEnabled,
} from '@/components/PerfMonitorOverlay';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  attachWebGLContextHandlers,
  detectSoftwareWebGL,
  isRendererContextLost,
} from '@/lib/three/webglUtils';
import {
  disposeThreeObject,
  enableShadowsAndNormalizeModel,
  loadGltfAssetFromArrayBuffer,
  loadGltfFromArrayBuffer,
  loadGltfFromUrl,
  sanitizeAndProfileCustomDamModel,
} from '@/lib/three/gltfLoader';
import { createWindVectorSystem, WindVectorSystem } from '@/lib/three/windVectorSystem';
import { getLibraryModelBinary } from '@/lib/models/libraryStorage';
import { PlacedModelInstance } from '@/lib/models/placement';
import {
  buildDroneModel,
  buildHumanModel,
  buildObstacleModel,
  buildRescueStation,
  buildUsvModel,
  createRadialGlowTexture,
} from '@/lib/three/models';
import {
  buildRealisticNatureEcosystem,
  createRealisticSoilTextures,
} from '@/lib/three/natureSystem';
import { createPolyhavenNatureSystem } from '@/lib/three/polyhavenNature';
import {
  createUrbanAndCoastSystem,
  RoadSelectionHighlight,
} from '@/lib/three/urbanAndCoastSystem';
import {
  buildAtmosphericSkyDome,
  buildMacroRiverGeometry,
  buildMacroTerrainMesh,
  buildSpectralOceanSystem,
  buildWatershedLakeAndStreamsSystem,
} from '@/lib/three/terrainAndOcean';
import { RealisticWaterSystem } from '@/lib/three/waterSystem';
import { createLandslideSystem } from '@/lib/three/landslideSystem';
import { createWeatherRainSystem } from '@/lib/three/weatherEffects';
import { createRescueLightsSystem } from '@/lib/three/rescueLights';
import {
  GraphicsQualityPreset,
  ResolvedGraphicsQuality,
  resolveGraphicsQuality,
} from '@/lib/three/graphicsQuality';
import { createPbrMaterialSuite, PbrMaterialSuite } from '@/lib/three/pbrMaterials';
import { createCsmShadowController, CsmShadowController } from '@/lib/three/csmShadowSystem';
import {
  createPostProcessController,
  PostProcessController,
} from '@/lib/three/postProcessSystem';
import { HydroSoundscape } from '@/lib/audio/soundscape';
import { buildGlacialLakeDamSystem } from '@/lib/three/damSystem';
import { UI_STRINGS } from '@/lib/i18n/ui';
import {
  findHighestMacroPeak,
  getGlacialDamInfo,
  getMacroTerrainGrid,
  getMountainLakeInfo,
  getRiverConfluencePoint,
  groundHeightAt,
  macroRiverCenterZ,
  macroTerrainHeightAt,
  MOUNTAIN_LAKE_SURFACE_Y,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
  sampleWindField,
  upperRiverSurfaceY,
} from '@/lib/sim/hydrology';
import {
  applyFoundationsToTerrainMesh,
  buildFoundationPatchMesh,
  extractBottomFootprintMask,
  ModelFootprint,
} from '@/lib/models/terrainFoundation';
import { stepWorldLife, WorldLifeState } from '@/lib/sim/worldLife';
import {
  computeCoastalSurgeM,
  findNearestRoadAt,
  RoadHitInfo,
} from '@/lib/sim/worldInfrastructure';
import {
  AtmosphereState,
  computeAtmosphereState,
  normalizeHours,
  resolveUrbanCameraAnchors,
} from '@/lib/sim/atmosphere';
import {
  createPhysicsWorld,
  createSoftBodyBanner,
  drainImpactEvents,
  getPhysicsWorldStats,
  spawnDebrisBurst,
  stepPhysicsWorld,
} from '@/lib/sim/physicsWorld';
import { createNavCrowdSystem } from '@/lib/sim/navCrowd';
import { createVoxelCaveVisualSystem } from '@/lib/three/voxelCaveSystem';
import { createVfxSystem } from '@/lib/three/vfxSystem';
import type { EngineSubsystemsTelemetry } from '@/components/EngineSubsystemsPanel';
import {
  InteractionToolId,
  ReplayFrame,
  ScenarioDefinition,
  SimulationState,
  UiLanguage,
  WeatherPresetId,
} from '@/lib/sim/types';
import { HydraulicInputParams, HydraulicTelemetry } from '@/lib/dam/physics';
import type { HydroSimulationSnapshot } from '@/lib/hydro/physics/WaterSimulation';

export type CameraPreset =
  | 'overview'
  | 'basin_macro'
  | 'mountain_peak'
  | 'lake_tributaries'
  | 'dam_landslide'
  | 'dam_crest'
  | 'dam_sluice'
  | 'dam_upstream'
  | 'ocean_delta'
  | 'river_ponds'
  | 'coastal_resort'
  | 'foothill_city'
  | 'street_level'
  | 'bridge_view'
  | 'voxel_cave'
  | 'follow_vehicle'
  | 'drone_chase'
  | 'usv_chase'
  | 'target_focus'
  | 'tactical_top'
  | 'custom_point';

interface TwinViewportProps {
  simStateRef: React.MutableRefObject<SimulationState>;
  replayFrame: ReplayFrame | null;
  cameraPreset: CameraPreset;
  cameraPresetTrigger: number;
  customCameraPoint?: { x: number; z: number } | null;
  scenario: ScenarioDefinition;
  droneCamCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
  usvCamCanvasRef: React.MutableRefObject<HTMLCanvasElement | null>;
  droneCamThermalRef: React.MutableRefObject<boolean>;
  usvCamThermalRef: React.MutableRefObject<boolean>;
  damInputs?: HydraulicInputParams;
  damTelemetry?: HydraulicTelemetry;
  sweSnapshotRef?: React.MutableRefObject<HydroSimulationSnapshot | null>;
  customDamUrl?: string | null;
  placedModels?: PlacedModelInstance[];
  onInvalidPlacedModel?: (instanceId: string) => void;
  showWindVectors?: boolean;
  weatherPreset?: WeatherPresetId;
  timeOfDayHours?: number;
  dayNightAutoCycle?: boolean;
  onTimeOfDaySync?: (hours: number) => void;
  trackedVehicleIndex?: number;
  interactionTool?: InteractionToolId;
  onWaterInteract?: (x: number, z: number, tool: InteractionToolId) => void;
  selectedRoadHit?: RoadHitInfo | null;
  onSelectRoad?: (hit: RoadHitInfo | null) => void;
  onWorldLifeSync?: (life: WorldLifeState) => void;
  onSubsystemsTelemetry?: (telemetry: EngineSubsystemsTelemetry) => void;
  explosionTrigger?: number;
  caveCarveTrigger?: number;
  graphicsQuality?: GraphicsQualityPreset;
  onSoftwareGlDetected?: (isSoftwareGl: boolean) => void;
  uiLang?: UiLanguage;
  audioEnabled?: boolean;
}

// Module-scope scratch vectors to guarantee zero GC inside the render loop
const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();
const _onboardPos = new THREE.Vector3();
const _onboardLook = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _weatherSunDir = new THREE.Vector3();
const _droneLightPos = new THREE.Vector3();
const _droneLightTarget = new THREE.Vector3();
const _usvLightPos = new THREE.Vector3();
const _stationBeaconPos = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _waterHit = new THREE.Vector3();
const _activeObsIds = new Set<string>();
const _atmosphereState: AtmosphereState = computeAtmosphereState(14, 'clear');
const _selectedRoadHighlight: RoadSelectionHighlight = { x: 0, y: 0, z: 0, isClosed: false };

function shortestAngleDiff(target: number, current: number): number {
  let diff = target - current;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  return diff;
}

function waterSurfaceYAt(
  wx: number,
  wz: number,
  sc: ScenarioDefinition,
  floodRise: number
): number {
  const sample = sampleHydrologyWaterAt(wx, wz, sc);
  if (sample.kind === 'lake') return MOUNTAIN_LAKE_SURFACE_Y;
  if (sample.kind === 'tributary') return sample.surfaceY;
  if (sample.kind === 'pond') return sample.surfaceY;
  const floodAtten = Math.max(0, 1 - Math.max(0, (wx - 580) / 530));
  return upperRiverSurfaceY(wx) + floodRise * floodAtten;
}

function clearFoundationPatchesGroup(group: THREE.Group | null): void {
  if (!group) return;
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      m.geometry?.dispose();
      const mats = Array.isArray(m.material) ? m.material : [m.material];
      for (const mat of mats) {
        mat?.dispose();
      }
    }
  }
}

function renderOnboardOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  thermal: boolean,
  cam: THREE.PerspectiveCamera,
  humanPos: { x: number; y: number; z: number; present: boolean },
  trackLabel: string | null,
  accentHex: string
) {
  if (thermal) {
    // Fast Ironbow / FLIR false-color luminance transform
    const img = ctx.getImageData(0, 0, w, h);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
      const t = Math.min(1, Math.max(0, (lum - 0.12) * 1.45));
      if (t < 0.35) {
        const k = t / 0.35;
        d[i] = Math.round(14 + k * 70);
        d[i + 1] = Math.round(18 + k * 14);
        d[i + 2] = Math.round(48 + k * 92);
      } else if (t < 0.72) {
        const k = (t - 0.35) / 0.37;
        d[i] = Math.round(84 + k * 158);
        d[i + 1] = Math.round(32 + k * 90);
        d[i + 2] = Math.round(140 - k * 105);
      } else {
        const k = (t - 0.72) / 0.28;
        d[i] = Math.round(242 + k * 13);
        d[i + 1] = Math.round(122 + k * 128);
        d[i + 2] = Math.round(35 + k * 185);
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  // Project survivor ground-truth / thermal signature into camera space
  if (humanPos.present) {
    _projVec.set(humanPos.x, humanPos.y + 0.35, humanPos.z);
    _projVec.project(cam);
    if (_projVec.z > -1 && _projVec.z < 1) {
      const sx = ((_projVec.x + 1) * 0.5) * w;
      const sy = ((1 - _projVec.y) * 0.5) * h;
      if (sx >= 8 && sx <= w - 8 && sy >= 8 && sy <= h - 8) {
        if (thermal) {
          const grad = ctx.createRadialGradient(sx, sy, 1, sx, sy, 12);
          grad.addColorStop(0, 'rgba(255,255,235,0.95)');
          grad.addColorStop(0.45, 'rgba(251,146,60,0.65)');
          grad.addColorStop(1, 'rgba(251,146,60,0)');
          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.arc(sx, sy, 12, 0, Math.PI * 2);
          ctx.fill();
        }
        // Tactical corner target reticle
        const box = 14;
        const br = 5;
        ctx.strokeStyle = thermal ? '#fde047' : accentHex;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx - box, sy - box + br);
        ctx.lineTo(sx - box, sy - box);
        ctx.lineTo(sx - box + br, sy - box);
        ctx.moveTo(sx + box - br, sy - box);
        ctx.lineTo(sx + box, sy - box);
        ctx.lineTo(sx + box, sy - box + br);
        ctx.moveTo(sx - box, sy + box - br);
        ctx.lineTo(sx - box, sy + box);
        ctx.lineTo(sx - box + br, sy + box);
        ctx.moveTo(sx + box - br, sy + box);
        ctx.lineTo(sx + box, sy + box);
        ctx.lineTo(sx + box, sy + box - br);
        ctx.stroke();

        if (trackLabel) {
          ctx.font = '600 9px monospace';
          ctx.fillStyle = thermal ? '#fef08a' : accentHex;
          ctx.fillText(trackLabel, Math.min(w - 64, sx + box + 4), Math.max(12, sy - 4));
        }
      }
    }
  }

  // Center crosshair ticks
  const cx = w * 0.5;
  const cy = h * 0.5;
  ctx.strokeStyle = 'rgba(226,232,240,0.45)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(cx - 8, cy);
  ctx.lineTo(cx - 3, cy);
  ctx.moveTo(cx + 3, cy);
  ctx.lineTo(cx + 8, cy);
  ctx.moveTo(cx, cy - 8);
  ctx.lineTo(cx, cy - 3);
  ctx.moveTo(cx, cy + 3);
  ctx.lineTo(cx, cy + 8);
  ctx.stroke();
}

export default function TwinViewport({
  simStateRef,
  replayFrame,
  cameraPreset,
  cameraPresetTrigger,
  customCameraPoint,
  scenario,
  droneCamCanvasRef,
  usvCamCanvasRef,
  droneCamThermalRef,
  usvCamThermalRef,
  damInputs,
  damTelemetry,
  sweSnapshotRef,
  customDamUrl,
  placedModels = [],
  onInvalidPlacedModel,
  showWindVectors = true,
  weatherPreset = 'clear',
  timeOfDayHours = 14,
  dayNightAutoCycle = false,
  onTimeOfDaySync,
  trackedVehicleIndex = 0,
  interactionTool = 'view',
  onWaterInteract,
  selectedRoadHit = null,
  onSelectRoad,
  onWorldLifeSync,
  onSubsystemsTelemetry,
  explosionTrigger = 0,
  caveCarveTrigger = 0,
  graphicsQuality = 'high',
  onSoftwareGlDetected,
  uiLang = 'uz',
  audioEnabled = false,
}: TwinViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const perfEnabled = usePerfModeEnabled();
  const perfHandleRef = useRef<PerfMonitorHandle | null>(null);
  const replayFrameRef = useRef<ReplayFrame | null>(replayFrame);
  const presetRef = useRef<CameraPreset>(cameraPreset);
  const customPointRef = useRef<{ x: number; z: number } | null>(customCameraPoint ?? null);
  const transitionActiveRef = useRef<boolean>(true);
  const lastTriggerRef = useRef<number>(cameraPresetTrigger);
  const damInputsRef = useRef<HydraulicInputParams | undefined>(damInputs);
  const damTelemetryRef = useRef<HydraulicTelemetry | undefined>(damTelemetry);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const terrainMeshRef = useRef<THREE.Mesh | null>(null);
  const defaultDamGroupRef = useRef<THREE.Group | null>(null);
  const customDamGroupRef = useRef<THREE.Group | null>(null);
  const placedModelsGroupRef = useRef<THREE.Group | null>(null);
  const foundationPatchesGroupRef = useRef<THREE.Group | null>(null);
  const soilMapsRef = useRef<ReturnType<typeof createRealisticSoilTextures> | null>(null);
  const placedModelRegistryRef = useRef<Map<string, { sig: string; group: THREE.Group }>>(
    new Map()
  );
  const customDamUrlRef = useRef<string | null>(customDamUrl ?? null);
  const placedModelsRef = useRef<PlacedModelInstance[]>(placedModels);
  const onInvalidPlacedModelRef = useRef(onInvalidPlacedModel);
  const showWindVectorsRef = useRef<boolean>(showWindVectors);
  const weatherPresetRef = useRef<WeatherPresetId>(weatherPreset);
  const timeOfDayRef = useRef<number>(timeOfDayHours);
  const autoCycleRef = useRef<boolean>(dayNightAutoCycle);
  const onTimeOfDaySyncRef = useRef(onTimeOfDaySync);
  const trackedVehicleIndexRef = useRef<number>(trackedVehicleIndex);
  const interactionToolRef = useRef<InteractionToolId>(interactionTool);
  const onWaterInteractRef = useRef(onWaterInteract);
  const selectedRoadHitRef = useRef<RoadHitInfo | null>(selectedRoadHit);
  const onSelectRoadRef = useRef(onSelectRoad);
  const onWorldLifeSyncRef = useRef(onWorldLifeSync);
  const onSubsystemsTelemetryRef = useRef(onSubsystemsTelemetry);
  const explosionTriggerRef = useRef<number>(explosionTrigger);
  const lastExplosionTriggerRef = useRef<number>(explosionTrigger);
  const caveCarveTriggerRef = useRef<number>(caveCarveTrigger);
  const lastCaveCarveTriggerRef = useRef<number>(caveCarveTrigger);
  const audioEnabledRef = useRef<boolean>(audioEnabled);
  const soundscapeRef = useRef<HydroSoundscape | null>(null);
  const usvHullGroupRef = useRef<THREE.Group | null>(null);
  const customUsvSlotRef = useRef<THREE.Group | null>(null);
  const customUsvSigRef = useRef<string | null>(null);
  const customUsvMixerRef = useRef<THREE.AnimationMixer | null>(null);
  const syncCustomUsvModelRef = useRef<((item: PlacedModelInstance | undefined) => void) | null>(
    null
  );
  const customDroneSigRef = useRef<string | null>(null);
  const customDroneMixerRef = useRef<THREE.AnimationMixer | null>(null);
  const syncCustomDroneModelRef = useRef<((item: PlacedModelInstance | undefined) => void) | null>(
    null
  );
  const watershedWaterRef = useRef<ReturnType<typeof buildWatershedLakeAndStreamsSystem> | null>(
    null
  );
  const damSystemRef = useRef<ReturnType<typeof buildGlacialLakeDamSystem> | null>(null);
  const graphicsQualityRef = useRef<GraphicsQualityPreset>(graphicsQuality);
  const resolvedQualityRef = useRef<ResolvedGraphicsQuality>(
    resolveGraphicsQuality(graphicsQuality, false)
  );
  const onSoftwareGlDetectedRef = useRef(onSoftwareGlDetected);
  const pbrSuiteRef = useRef<PbrMaterialSuite | null>(null);
  const csmControllerRef = useRef<CsmShadowController | null>(null);
  const postProcessControllerRef = useRef<PostProcessController | null>(null);
  const applyQualityRef = useRef<((preset: GraphicsQualityPreset) => void) | null>(null);

  useEffect(() => {
    audioEnabledRef.current = audioEnabled;
    soundscapeRef.current?.setEnabled(audioEnabled);
  }, [audioEnabled]);

  useEffect(() => {
    showWindVectorsRef.current = showWindVectors;
  }, [showWindVectors]);

  useEffect(() => {
    weatherPresetRef.current = weatherPreset;
  }, [weatherPreset]);

  useEffect(() => {
    timeOfDayRef.current = normalizeHours(timeOfDayHours);
  }, [timeOfDayHours]);

  useEffect(() => {
    autoCycleRef.current = dayNightAutoCycle;
  }, [dayNightAutoCycle]);

  useEffect(() => {
    onTimeOfDaySyncRef.current = onTimeOfDaySync;
  }, [onTimeOfDaySync]);

  useEffect(() => {
    trackedVehicleIndexRef.current = trackedVehicleIndex;
  }, [trackedVehicleIndex]);

  useEffect(() => {
    interactionToolRef.current = interactionTool;
  }, [interactionTool]);

  useEffect(() => {
    onWaterInteractRef.current = onWaterInteract;
  }, [onWaterInteract]);

  useEffect(() => {
    selectedRoadHitRef.current = selectedRoadHit;
  }, [selectedRoadHit]);

  useEffect(() => {
    onSelectRoadRef.current = onSelectRoad;
  }, [onSelectRoad]);

  useEffect(() => {
    onWorldLifeSyncRef.current = onWorldLifeSync;
  }, [onWorldLifeSync]);

  useEffect(() => {
    onSubsystemsTelemetryRef.current = onSubsystemsTelemetry;
  }, [onSubsystemsTelemetry]);

  useEffect(() => {
    explosionTriggerRef.current = explosionTrigger;
  }, [explosionTrigger]);

  useEffect(() => {
    caveCarveTriggerRef.current = caveCarveTrigger;
  }, [caveCarveTrigger]);

  useEffect(() => {
    onInvalidPlacedModelRef.current = onInvalidPlacedModel;
  }, [onInvalidPlacedModel]);

  useEffect(() => {
    customDamUrlRef.current = customDamUrl ?? null;
  }, [customDamUrl]);

  useEffect(() => {
    placedModelsRef.current = placedModels;
  }, [placedModels]);

  useEffect(() => {
    onSoftwareGlDetectedRef.current = onSoftwareGlDetected;
  }, [onSoftwareGlDetected]);

  useEffect(() => {
    graphicsQualityRef.current = graphicsQuality;
    applyQualityRef.current?.(graphicsQuality);
  }, [graphicsQuality]);

  const syncDefaultDamVisibility = (
    scene: THREE.Scene,
    hasCustomDamUrl: boolean,
    items: PlacedModelInstance[]
  ) => {
    const defDam = defaultDamGroupRef.current;
    if (!defDam) return;
    const anyDamReplacement = hasCustomDamUrl || items.some((m) => m.replaceDam);
    if (anyDamReplacement) {
      if (defDam.parent === scene) scene.remove(defDam);
    } else {
      if (defDam.parent !== scene) scene.add(defDam);
      watershedWaterRef.current?.applyDamGeometryBounds(null, null);
      damSystemRef.current?.alignOutflowToDam(null);
    }
  };

  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;

    let cancelled = false;
    if (customDamGroupRef.current) {
      scene.remove(customDamGroupRef.current);
      disposeThreeObject(customDamGroupRef.current);
      customDamGroupRef.current = null;
    }

    syncDefaultDamVisibility(scene, Boolean(customDamUrl), placedModelsRef.current);
    if (!customDamUrl) return;

    loadGltfFromUrl(customDamUrl)
      .then((model) => {
        if (cancelled || sceneRef.current !== scene) {
          disposeThreeObject(model);
          return;
        }
        const damInfo = getGlacialDamInfo(simStateRef.current.scenario);
        enableShadowsAndNormalizeModel(model, {
          name: 'UserLoadedGlbDamModel',
          targetSizeM: damInfo.widthM,
          anchorPos: { x: damInfo.x, y: damInfo.baseBedY, z: damInfo.z },
        });
        const profile = sanitizeAndProfileCustomDamModel(model, damInfo, 0);
        watershedWaterRef.current?.applyDamGeometryBounds(
          profile.upstreamWallXAt,
          profile.downstreamToeX
        );
        damSystemRef.current?.alignOutflowToDam(profile.downstreamToeX);
        scene.add(model);
        csmControllerRef.current?.registerObjectTree(model);
        customDamGroupRef.current = model;
      })
      .catch((err) => {
        console.warn('Skipped invalid custom GLB dam model:', err);
      });

    return () => {
      cancelled = true;
    };
  }, [customDamUrl, simStateRef]);

  useEffect(() => {
    const scene = sceneRef.current;
    const containerGroup = placedModelsGroupRef.current;
    if (!scene || !containerGroup) return;

    let cancelled = false;
    syncDefaultDamVisibility(scene, Boolean(customDamUrlRef.current), placedModels);

    const staticModels = placedModels.filter((p) => !p.replaceUsv && !p.replaceDrone);
    const customUsvModel = placedModels.find((p) => p.replaceUsv);
    const customDroneModel = placedModels.find((p) => p.replaceDrone);

    // Sync custom replacement USV and Drone meshes into rig slots
    syncCustomUsvModelRef.current?.(customUsvModel);
    syncCustomDroneModelRef.current?.(customDroneModel);

    const registry = placedModelRegistryRef.current;
    const activeIds = new Set(staticModels.map((p) => p.instanceId));

    const syncTerrainFoundations = (
      placedList: PlacedModelInstance[],
      scenarioDef: ScenarioDefinition
    ) => {
      const mesh = terrainMeshRef.current;
      if (!mesh || !mesh.userData.baseHeights || !mesh.userData.grid) return;
      const baseHeights = mesh.userData.baseHeights as Float32Array;
      const grid = mesh.userData.grid as {
        xs: Float32Array;
        zs: Float32Array;
        segX: number;
        segZ: number;
      };

      const landModels = placedList.filter((p) => {
        if (p.replaceUsv || p.replaceDam || p.replaceDrone) return false;
        const water = sampleHydrologyWaterAt(p.x, p.z, scenarioDef);
        return water.kind === null;
      });

      const footprints: ModelFootprint[] = landModels.map((m) => {
        const entry = registry.get(m.instanceId);
        if (entry?.group) {
          return extractBottomFootprintMask(
            entry.group,
            { x: m.x, y: m.y, z: m.z },
            m.rotationDeg,
            m.instanceId
          );
        }
        const halfSize = m.targetSizeM * m.scaleMultiplier * 0.5;
        return {
          instanceId: m.instanceId,
          centerX: m.x,
          centerZ: m.z,
          halfWidthM: Math.max(1, halfSize),
          halfDepthM: Math.max(1, halfSize),
          rotationRad: (m.rotationDeg * Math.PI) / 180,
          baseElevationY: m.y,
          blendDistanceM: Math.max(3.0, Math.min(16.0, halfSize * 0.25)),
        };
      });

      const patchGroup = foundationPatchesGroupRef.current;
      clearFoundationPatchesGroup(patchGroup);
      if (patchGroup) {
        for (const fp of footprints) {
          if (fp.sdfGrid) {
            const patchMesh = buildFoundationPatchMesh(
              fp,
              scenarioDef,
              soilMapsRef.current ?? undefined
            );
            const patchMat = patchMesh.material;
            if (patchMat instanceof THREE.MeshStandardMaterial) {
              pbrSuiteRef.current?.bindMaterial('wet_soil', patchMat, {
                albedo: false,
                normal: true,
                roughness: true,
                normalScale: 0.68,
              });
              csmControllerRef.current?.registerMaterial(patchMat);
            }
            patchGroup.add(patchMesh);
          }
        }
      }

      applyFoundationsToTerrainMesh(mesh, baseHeights, footprints, grid);
    };

    let didRemove = false;
    for (const [id, entry] of registry.entries()) {
      if (!activeIds.has(id)) {
        containerGroup.remove(entry.group);
        disposeThreeObject(entry.group);
        registry.delete(id);
        didRemove = true;
      }
    }
    if (didRemove) {
      syncTerrainFoundations(placedModels, simStateRef.current.scenario);
    }

    (async () => {
      let didAddOrUpdate = false;
      for (const item of staticModels) {
        if (cancelled) return;
        const sig = `${item.modelId}:${item.x}:${item.y}:${item.z}:${item.targetSizeM}:${item.scaleMultiplier}:${item.rotationDeg}:${item.replaceDam}`;
        const existing = registry.get(item.instanceId);
        if (existing && existing.sig === sig) {
          continue;
        }
        if (existing) {
          containerGroup.remove(existing.group);
          disposeThreeObject(existing.group);
          registry.delete(item.instanceId);
        }

        try {
          const buffer = await getLibraryModelBinary(item.modelId);
          if (!buffer || cancelled || sceneRef.current !== scene) continue;
          const group = await loadGltfFromArrayBuffer(buffer);
          if (cancelled || sceneRef.current !== scene) {
            disposeThreeObject(group);
            continue;
          }

          const waterSample = sampleHydrologyWaterAt(item.x, item.z, simStateRef.current.scenario);
          const inWater = waterSample.kind !== null;
          const waterSurfaceY = inWater ? waterSample.surfaceY : null;

          enableShadowsAndNormalizeModel(group, {
            name: `LibraryModel_${item.modelName}_${item.instanceId}`,
            targetSizeM: item.targetSizeM,
            anchorPos: { x: item.x, y: item.y, z: item.z },
            scaleMultiplier: item.scaleMultiplier,
            rotationDeg: item.rotationDeg,
            waterSurfaceY,
          });
          if (item.replaceDam) {
            const damInfo = getGlacialDamInfo(simStateRef.current.scenario);
            const profile = sanitizeAndProfileCustomDamModel(group, damInfo, item.rotationDeg);
            if (!customDamUrlRef.current) {
              watershedWaterRef.current?.applyDamGeometryBounds(
                profile.upstreamWallXAt,
                profile.downstreamToeX
              );
              damSystemRef.current?.alignOutflowToDam(profile.downstreamToeX);
            }
          }
          containerGroup.add(group);
          csmControllerRef.current?.registerObjectTree(group);
          registry.set(item.instanceId, { sig, group });
          didAddOrUpdate = true;
        } catch (err) {
          console.warn(`Skipped invalid library model "${item.modelName}":`, err);
          onInvalidPlacedModelRef.current?.(item.instanceId);
        }
      }

      if (didAddOrUpdate && !cancelled) {
        syncTerrainFoundations(placedModels, simStateRef.current.scenario);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [placedModels, scenario.id, simStateRef]);

  useEffect(() => {
    damInputsRef.current = damInputs;
  }, [damInputs]);

  useEffect(() => {
    damTelemetryRef.current = damTelemetry;
  }, [damTelemetry]);

  useEffect(() => {
    replayFrameRef.current = replayFrame;
  }, [replayFrame]);

  useEffect(() => {
    presetRef.current = cameraPreset;
    customPointRef.current = customCameraPoint ?? null;
    if (lastTriggerRef.current !== cameraPresetTrigger) {
      lastTriggerRef.current = cameraPresetTrigger;
      transitionActiveRef.current = true;
    }
  }, [cameraPreset, cameraPresetTrigger, customCameraPoint]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const mountScenario = simStateRef.current.scenario;

    // Cached session-wide software WebGL detection (avoids repeated probe contexts across StrictMode)
    const isSoftwareGl = detectSoftwareWebGL();
    onSoftwareGlDetectedRef.current?.(isSoftwareGl);
    let activeResolvedQuality = resolveGraphicsQuality(graphicsQualityRef.current, isSoftwareGl);
    resolvedQualityRef.current = activeResolvedQuality;

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: isSoftwareGl,
      });
    } catch (err) {
      console.warn('WebGLRenderer initialization failed:', err);
      queueMicrotask(() => setContextLost(true));
      return;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(
      isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, activeResolvedQuality.pixelRatioCap)
    );
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = activeResolvedQuality.shadowsEnabled;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const horizonHex = 0x4c7391;
    const fogDensity = 0.000062;
    const sunDir = new THREE.Vector3(34, 38, -26).normalize();
    _weatherSunDir.copy(sunDir);
    renderer.setClearColor(horizonHex, 1);
    scene.background = new THREE.Color(horizonHex);
    scene.fog = new THREE.FogExp2(horizonHex, fogDensity);

    const skyDome = buildAtmosphericSkyDome(sunDir, horizonHex);
    scene.add(skyDome.mesh);

    const rainSystem = createWeatherRainSystem(isSoftwareGl);
    scene.add(rainSystem.group);
    let appliedWeatherId: WeatherPresetId | null = null;
    let lastAppliedHourQuant = -999;
    let currentSimHour = normalizeHours(timeOfDayRef.current);
    let lastSyncedHourTs = 0;
    let lastSyncedHourVal = -999;

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(50, width / height, 1.2, 36000);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.maxPolarAngle = Math.PI * 0.96;
    controls.minDistance = 4;
    controls.maxDistance = 20000;
    controls.enablePan = true;
    controls.panSpeed = 1.2;
    controls.rotateSpeed = 1.0;
    controls.enableZoom = false; // Custom zoom towards mouse cursor (registered after scene meshes)

    if (mountScenario.id === 'coastal_island_surge') {
      camera.position.set(530, 52, 165);
      controls.target.set(920, 6, 10);
    } else {
      // Initial Overview frames widened SAR river valley looking West through V-notch to snow peaks & sky
      camera.position.set(64, 24, 68);
      controls.target.set(-45, 13, -2);
    }

    const droneCamera = new THREE.PerspectiveCamera(54, 16 / 9, 0.4, 16000);
    const usvCamera = new THREE.PerspectiveCamera(64, 16 / 9, 0.3, 16000);

    // Cancel camera preset glide if user manually grabs OrbitControls
    const onControlStart = () => {
      transitionActiveRef.current = false;
    };
    controls.addEventListener('start', onControlStart);

    // 3-point balanced lighting rig (warm sun key + cool alpine hemisphere fill)
    const hemiLight = new THREE.HemisphereLight(0xbbe1fa, 0x2d3a2f, 0.98);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.05);
    sunLight.position.set(340, 380, -260);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(1024, 1024);
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 900;
    sunLight.shadow.camera.left = -80;
    sunLight.shadow.camera.right = 80;
    sunLight.shadow.camera.top = 80;
    sunLight.shadow.camera.bottom = -80;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.02;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x60a5fa, 0.68);
    rimLight.position.set(-280, 140, 240);
    scene.add(rimLight);

    // 10x Mountain-to-Ocean terrain, rescue station & ez-tree ecosystem
    const highestPeak = findHighestMacroPeak(mountScenario);
    const lakeInfo = getMountainLakeInfo(mountScenario);
    const confluencePt = getRiverConfluencePoint(mountScenario);
    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const pbrSuite = createPbrMaterialSuite({
      resolution: isSoftwareGl ? 256 : 512,
      anisotropy: Math.min(maxAnisotropy, activeResolvedQuality.maxAnisotropyCap),
    });
    pbrSuiteRef.current = pbrSuite;
    const soilMaps = createRealisticSoilTextures(
      mountScenario.terrainColorHex,
      maxAnisotropy
    );
    soilMapsRef.current = soilMaps;
    const terrainMesh = buildMacroTerrainMesh(mountScenario, soilMaps, pbrSuite);
    const macroGrid = getMacroTerrainGrid(mountScenario);
    terrainMesh.userData.baseHeights = Float32Array.from(macroGrid.heights);
    terrainMesh.userData.grid = macroGrid;
    terrainMeshRef.current = terrainMesh;
    scene.add(terrainMesh);

    const rescueStation = buildRescueStation(mountScenario, pbrSuite);
    scene.add(rescueStation);

    const natureSystem = buildRealisticNatureEcosystem(mountScenario, maxAnisotropy);
    scene.add(natureSystem.group);

    const polyhavenNature = createPolyhavenNatureSystem(
      mountScenario,
      maxAnisotropy,
      isSoftwareGl
    );
    scene.add(polyhavenNature.group);

    // Coastal Modern Tourist Resort, Twin-Bank Foothill Town, Roads, Valley Bridge, & 70 Reactive NPCs
    const urbanAndCoastSystem = createUrbanAndCoastSystem(
      mountScenario,
      maxAnisotropy,
      isSoftwareGl,
      pbrSuite
    );
    scene.add(urbanAndCoastSystem.group);
    const urbanCamAnchors = resolveUrbanCameraAnchors(urbanAndCoastSystem.plan, mountScenario);

    // 3D Landslide boulders, uprooted trunks, dust cloud & flood bore wave
    const landslideSystem = createLandslideSystem(mountScenario, maxAnisotropy);
    scene.add(landslideSystem.group);

    // Upgraded AAA Subsystems: Jolt 6-DOF Physics + SoftBody, Transvoxel SDF Cave, Effekseer VFX, Recast TileCache
    const physicsWorld = createPhysicsWorld(isSoftwareGl ? 120 : 240);
    // Anchor two Verlet soft-body rescue wind banners flanking the cavern massif & hilltop terrace
    const cvCenterX = -565;
    const cvCenterZ = macroRiverCenterZ(0, mountScenario.id) - 148;
    const cvBaseY = sampleMacroTerrainMeshY(cvCenterX, cvCenterZ, mountScenario).y - 3.5;
    physicsWorld.softBodies.push(
      createSoftBodyBanner('banner-cave-portal', cvCenterX + 34, cvBaseY + 11.5, cvCenterZ + 12, 6, 4, 0.7),
      createSoftBodyBanner('banner-ridge', cvCenterX - 32, cvBaseY + 13.5, cvCenterZ - 14, 6, 4, 0.7)
    );

    const navCrowdSystem = createNavCrowdSystem(64);
    const vfxSystem = createVfxSystem(isSoftwareGl);
    scene.add(vfxSystem.group);

    const voxelCaveSystem = createVoxelCaveVisualSystem(
      mountScenario,
      physicsWorld,
      maxAnisotropy,
      isSoftwareGl
    );
    scene.add(voxelCaveSystem.group);
    let lastSubsysSyncTs = -1;
    let lastExplodeIdx = 0;

    // Arch-gravity concrete dam & spillway blocking Muzlik Ko'li outlet
    const damInfo = getGlacialDamInfo(mountScenario);
    const damSystem = buildGlacialLakeDamSystem(mountScenario, horizonHex, fogDensity, isSoftwareGl);
    sceneRef.current = scene;
    defaultDamGroupRef.current = damSystem.group;
    damSystemRef.current = damSystem;
    scene.add(damSystem.outflowGroup);
    const shouldHideDefaultDam =
      Boolean(customDamUrlRef.current) || placedModelsRef.current.some((m) => m.replaceDam);
    if (!shouldHideDefaultDam) {
      scene.add(damSystem.group);
    }

    // Alpine Glacial Lake (Ko'l), 3 Snowmelt Tributaries (Irmoqlar), & Upper Gorge River
    const watershedWater = buildWatershedLakeAndStreamsSystem(
      mountScenario,
      sunDir,
      horizonHex,
      fogDensity
    );
    watershedWaterRef.current = watershedWater;
    scene.add(watershedWater.mesh);

    const placedModelsGroup = new THREE.Group();
    placedModelsGroup.name = 'UserPlacedLibraryModelsGroup';
    placedModelsGroupRef.current = placedModelsGroup;
    scene.add(placedModelsGroup);

    const foundationPatchesGroup = new THREE.Group();
    foundationPatchesGroup.name = 'ModelFoundationPatchesGroup';
    foundationPatchesGroupRef.current = foundationPatchesGroup;
    scene.add(foundationPatchesGroup);

    if (customDamUrlRef.current) {
      loadGltfFromUrl(customDamUrlRef.current)
        .then((model) => {
          if (sceneRef.current !== scene) {
            disposeThreeObject(model);
            return;
          }
          enableShadowsAndNormalizeModel(model, {
            name: 'UserLoadedGlbDamModel',
            targetSizeM: damInfo.widthM,
            anchorPos: { x: damInfo.x, y: damInfo.baseBedY, z: damInfo.z },
          });
          const profile = sanitizeAndProfileCustomDamModel(model, damInfo, 0);
          watershedWater.applyDamGeometryBounds(profile.upstreamWallXAt, profile.downstreamToeX);
          damSystem.alignOutflowToDam(profile.downstreamToeX);
          scene.add(model);
          csmControllerRef.current?.registerObjectTree(model);
          customDamGroupRef.current = model;
        })
        .catch((err) => {
          console.warn('Skipped invalid custom GLB dam model:', err);
        });
    }

    const staticInitialModels = placedModelsRef.current.filter(
      (p) => !p.replaceUsv && !p.replaceDrone
    );
    const initialRegistry = placedModelRegistryRef.current;
    if (staticInitialModels.length > 0) {
      (async () => {
        for (const item of staticInitialModels) {
          if (sceneRef.current !== scene) return;
          try {
            const buffer = await getLibraryModelBinary(item.modelId);
            if (!buffer || sceneRef.current !== scene) continue;
            const group = await loadGltfFromArrayBuffer(buffer);
            if (sceneRef.current !== scene) {
              disposeThreeObject(group);
              continue;
            }
            const waterSample = sampleHydrologyWaterAt(item.x, item.z, mountScenario);
            const inWater = waterSample.kind !== null;
            const waterSurfaceY = inWater ? waterSample.surfaceY : null;

            enableShadowsAndNormalizeModel(group, {
              name: `LibraryModel_${item.modelName}_${item.instanceId}`,
              targetSizeM: item.targetSizeM,
              anchorPos: { x: item.x, y: item.y, z: item.z },
              scaleMultiplier: item.scaleMultiplier,
              rotationDeg: item.rotationDeg,
              waterSurfaceY,
            });
            if (item.replaceDam) {
              const profile = sanitizeAndProfileCustomDamModel(group, damInfo, item.rotationDeg);
              if (!customDamUrlRef.current) {
                watershedWater.applyDamGeometryBounds(profile.upstreamWallXAt, profile.downstreamToeX);
                damSystem.alignOutflowToDam(profile.downstreamToeX);
              }
            }
            placedModelsGroup.add(group);
            csmControllerRef.current?.registerObjectTree(group);
            const sig = `${item.modelId}:${item.x}:${item.y}:${item.z}:${item.targetSizeM}:${item.scaleMultiplier}:${item.rotationDeg}:${item.replaceDam}`;
            initialRegistry.set(item.instanceId, { sig, group });
          } catch (err) {
            console.warn(`Skipped invalid library model "${item.modelName}" on hydrate:`, err);
            onInvalidPlacedModelRef.current?.(item.instanceId);
          }
        }

        if (terrainMeshRef.current && staticInitialModels.length > 0) {
          const landModels = staticInitialModels.filter((p) => {
            if (p.replaceDam) return false;
            return sampleHydrologyWaterAt(p.x, p.z, mountScenario).kind === null;
          });
          const footprints: ModelFootprint[] = landModels.map((m) => {
            const entry = initialRegistry.get(m.instanceId);
            if (entry?.group) {
              return extractBottomFootprintMask(
                entry.group,
                { x: m.x, y: m.y, z: m.z },
                m.rotationDeg,
                m.instanceId
              );
            }
            const halfSize = m.targetSizeM * m.scaleMultiplier * 0.5;
            return {
              instanceId: m.instanceId,
              centerX: m.x,
              centerZ: m.z,
              halfWidthM: Math.max(1, halfSize),
              halfDepthM: Math.max(1, halfSize),
              rotationRad: (m.rotationDeg * Math.PI) / 180,
              baseElevationY: m.y,
              blendDistanceM: Math.max(3.0, Math.min(16.0, halfSize * 0.25)),
            };
          });
          clearFoundationPatchesGroup(foundationPatchesGroupRef.current);
          if (foundationPatchesGroupRef.current) {
            for (const fp of footprints) {
              if (fp.sdfGrid) {
                const patchMesh = buildFoundationPatchMesh(
                  fp,
                  mountScenario,
                  soilMapsRef.current ?? undefined
                );
                const patchMat = patchMesh.material;
                if (patchMat instanceof THREE.MeshStandardMaterial) {
                  pbrSuite.bindMaterial('wet_soil', patchMat, {
                    albedo: false,
                    normal: true,
                    roughness: true,
                    normalScale: 0.68,
                  });
                  csmControllerRef.current?.registerMaterial(patchMat);
                }
                foundationPatchesGroupRef.current.add(patchMesh);
              }
            }
          }
          applyFoundationsToTerrainMesh(
            terrainMeshRef.current,
            terrainMeshRef.current.userData.baseHeights as Float32Array,
            footprints,
            macroGrid
          );
        }
      })();
    }

    // GPU heightfield + refracted caustics river water (extending up gorge & fading seamlessly into ocean estuary)
    const waterSystem = new RealisticWaterSystem(
      renderer,
      mountScenario,
      horizonHex,
      fogDensity,
      width,
      height
    );
    const waterGeo = buildMacroRiverGeometry();
    const waterMesh = new THREE.Mesh(waterGeo, waterSystem.waterMaterial);
    waterMesh.position.y = 0;
    waterMesh.renderOrder = 3;
    waterMesh.frustumCulled = false;
    scene.add(waterMesh);

    // Spectral directional-wave Open Ocean & delta surf (Spiri0/Threejs-WebGPU-IFFT-Ocean inspired)
    const oceanSystem = buildSpectralOceanSystem(
      mountScenario,
      sunDir,
      horizonHex,
      fogDensity
    );
    scene.add(oceanSystem.mesh);

    // 3D Hydrographic Confluence Markers (flanking estuary buoys + dashed surface line marking River-Ocean merge)
    const confluenceMarkerGroup = new THREE.Group();
    const buoyHullGeo = new THREE.CylinderGeometry(2.8, 3.4, 3.2, 16);
    const buoyHullMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      roughness: 0.35,
      metalness: 0.25,
    });
    const buoyMastGeo = new THREE.CylinderGeometry(0.45, 0.55, 6.2, 10);
    const buoyMastMat = new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.4,
      metalness: 0.6,
    });
    const buoyBeaconGeo = new THREE.SphereGeometry(1.15, 14, 10);
    const buoyBeaconMat = new THREE.MeshBasicMaterial({ color: 0x22d3ee });

    const buoyOffsets = [-confluencePt.estuaryHalfWidthM * 0.42, confluencePt.estuaryHalfWidthM * 0.42];
    const buoys: THREE.Group[] = [];
    for (const zOff of buoyOffsets) {
      const bGrp = new THREE.Group();
      const hull = new THREE.Mesh(buoyHullGeo, buoyHullMat);
      hull.position.y = 1.0;
      const mast = new THREE.Mesh(buoyMastGeo, buoyMastMat);
      mast.position.y = 5.0;
      const beacon = new THREE.Mesh(buoyBeaconGeo, buoyBeaconMat);
      beacon.position.y = 8.4;
      bGrp.add(hull, mast, beacon);
      bGrp.position.set(confluencePt.coastX, 0, confluencePt.z + zOff);
      buoys.push(bGrp);
      confluenceMarkerGroup.add(bGrp);
    }
    const rescueLights = createRescueLightsSystem(scene, isSoftwareGl, buoys.length);
    const soundscape = new HydroSoundscape();
    soundscape.setEnabled(audioEnabledRef.current);
    soundscapeRef.current = soundscape;
    let lastObservedPhase: string = simStateRef.current.phase;
    const stationGroundY = Math.max(
      0.2,
      groundHeightAt(rescueStation.position.x, rescueStation.position.z, mountScenario)
    );
    _stationBeaconPos.set(
      rescueStation.position.x - 4.2,
      stationGroundY + 6.05,
      rescueStation.position.z + 2.2
    );
    const buoyWorldPositions = buoys.map((b) => b.position);

    const arcPts: THREE.Vector3[] = [];
    const arcSpan = confluencePt.estuaryHalfWidthM * 0.88;
    for (let i = 0; i <= 32; i++) {
      const u = (i / 32) * 2 - 1;
      const arcZ = confluencePt.z + u * arcSpan;
      const arcX = confluencePt.coastX + (1 - u * u) * 55;
      arcPts.push(new THREE.Vector3(arcX, 0.35, arcZ));
    }
    const arcGeo = new THREE.BufferGeometry().setFromPoints(arcPts);
    const arcMat = new THREE.LineDashedMaterial({
      color: 0x38bdf8,
      dashSize: 16,
      gapSize: 10,
      transparent: true,
      opacity: 0.72,
    });
    const arcLine = new THREE.Line(arcGeo, arcMat);
    arcLine.computeLineDistances();
    confluenceMarkerGroup.add(arcLine);
    scene.add(confluenceMarkerGroup);

    // Seed gentle ambient river ripples on startup
    waterSystem.addDrop(mountScenario.usvStart.x, mountScenario.usvStart.z, 0.036, 0.028);
    waterSystem.addDrop(mountScenario.humanStart.x, mountScenario.humanStart.z, 0.028, 0.024);

    const roadPickTargets: THREE.Object3D[] = [
      ...urbanAndCoastSystem.pickableRoadMeshes,
      terrainMesh,
    ];
    let pointerDownX = 0;
    let pointerDownY = 0;
    let pointerDownActive = false;

    const onPointerRipple = (e: PointerEvent) => {
      if (e.type === 'pointerdown' && e.button === 0) {
        pointerDownX = e.clientX;
        pointerDownY = e.clientY;
        pointerDownActive = true;
      }
      if (e.type === 'pointermove' && e.buttons !== 1) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      _raycaster.setFromCamera(_pointerNdc, camera);
      if (_raycaster.ray.intersectPlane(_waterPlane, _waterHit)) {
        const activeTool = interactionToolRef.current;
        waterSystem.addDrop(
          _waterHit.x,
          _waterHit.z,
          e.type === 'pointerdown' ? 0.036 : 0.022,
          e.type === 'pointerdown' ? 0.044 : 0.016
        );
        if (activeTool !== 'view' && e.type === 'pointerdown') {
          onWaterInteractRef.current?.(_waterHit.x, _waterHit.z, activeTool);
        }
      }
    };

    const onPointerRoadPick = (e: PointerEvent) => {
      if (!pointerDownActive || e.button !== 0) {
        pointerDownActive = false;
        return;
      }
      pointerDownActive = false;
      if (interactionToolRef.current !== 'view') return;
      if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) >= 6) return;

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects(roadPickTargets, false);
      if (hits.length === 0) {
        onSelectRoadRef.current?.(null);
        return;
      }
      const pt = hits[0].point;
      const roadHit = findNearestRoadAt(pt.x, pt.z, mountScenario, 24);
      onSelectRoadRef.current?.(roadHit);
    };

    renderer.domElement.addEventListener('pointerdown', onPointerRipple);
    renderer.domElement.addEventListener('pointermove', onPointerRipple);
    renderer.domElement.addEventListener('pointerup', onPointerRoadPick);

    const onCanvasDblClick = (e: MouseEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      _raycaster.setFromCamera(_pointerNdc, camera);
      const hits = _raycaster.intersectObjects([terrainMesh, ...roadPickTargets], true);
      if (hits.length > 0) {
        const pt = hits[0].point;
        controls.target.copy(pt);
        transitionActiveRef.current = false;
      }
    };
    renderer.domElement.addEventListener('dblclick', onCanvasDblClick);

    const zoomPickDirectTargets: THREE.Object3D[] = [
      terrainMesh,
      waterMesh,
      oceanSystem.mesh,
      watershedWater.mesh,
      ...urbanAndCoastSystem.pickableRoadMeshes,
    ];
    const zoomPickRecursiveTargets: THREE.Object3D[] = [
      damSystem.group,
      voxelCaveSystem.group,
      rescueStation,
      placedModelsGroup,
    ];
    const _zoomUpAxis = new THREE.Vector3(0, 1, 0);
    const _zoomFallbackPlane = new THREE.Plane();
    const _zoomHit = new THREE.Vector3();
    const _zoomCamToHit = new THREE.Vector3();
    const _zoomTargetToHit = new THREE.Vector3();
    const _zoomPlanePt = new THREE.Vector3();

    const isVisibleInHierarchy = (obj: THREE.Object3D): boolean => {
      let cur: THREE.Object3D | null = obj;
      while (cur) {
        if (!cur.visible) return false;
        cur = cur.parent;
      }
      return true;
    };

    const onWheel = (e: WheelEvent) => {
      if (Math.abs(e.deltaY) < 0.01) return;
      e.preventDefault();

      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;

      const curDist = camera.position.distanceTo(controls.target);
      if (curDist <= 1e-4) return;

      // Normalize wheel delta across mouse wheels (px/lines/pages) and trackpads
      let normDelta = e.deltaY;
      if (e.deltaMode === 1) normDelta *= 16;
      else if (e.deltaMode === 2) normDelta *= 400;
      normDelta = Math.max(-240, Math.min(240, normDelta));

      const rawFactor = Math.exp(normDelta * 0.0016);
      const minFactor = controls.minDistance / curDist;
      const maxFactor = controls.maxDistance / curDist;
      const zoomFactor = Math.max(minFactor, Math.min(maxFactor, rawFactor));
      if (Math.abs(zoomFactor - 1) < 1e-4) return;

      _pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      _raycaster.setFromCamera(_pointerNdc, camera);

      let bestDist = Infinity;
      let hasHit = false;

      const directHits = _raycaster.intersectObjects(zoomPickDirectTargets, false);
      for (let i = 0; i < directHits.length; i++) {
        const hit = directHits[i];
        if (hit.distance >= 1.5 && hit.distance < bestDist && isVisibleInHierarchy(hit.object)) {
          bestDist = hit.distance;
          _zoomHit.copy(hit.point);
          hasHit = true;
          break; // intersectObjects returns hits sorted closest-first
        }
      }

      const recHits = _raycaster.intersectObjects(zoomPickRecursiveTargets, true);
      for (let i = 0; i < recHits.length; i++) {
        const hit = recHits[i];
        if (hit.distance >= 1.5 && hit.distance < bestDist && isVisibleInHierarchy(hit.object)) {
          bestDist = hit.distance;
          _zoomHit.copy(hit.point);
          hasHit = true;
          break;
        }
      }

      if (!hasHit) {
        _zoomFallbackPlane.setFromNormalAndCoplanarPoint(_zoomUpAxis, controls.target);
        const maxFallbackDist = Math.max(curDist * 3.5, 4000);
        if (
          _raycaster.ray.intersectPlane(_zoomFallbackPlane, _zoomPlanePt) &&
          _zoomPlanePt.distanceTo(camera.position) <= maxFallbackDist
        ) {
          _zoomHit.copy(_zoomPlanePt);
        } else {
          _zoomHit.copy(controls.target);
        }
      }

      _zoomCamToHit.subVectors(camera.position, _zoomHit).multiplyScalar(zoomFactor);
      _zoomTargetToHit.subVectors(controls.target, _zoomHit).multiplyScalar(zoomFactor);

      camera.position.copy(_zoomHit).add(_zoomCamToHit);
      controls.target.copy(_zoomHit).add(_zoomTargetToHit);
      transitionActiveRef.current = false;
      controls.update();
    };
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    const keysPressed = new Set<string>();
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      keysPressed.add(e.key.toLowerCase());
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysPressed.delete(e.key.toLowerCase());
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    // Dynamic obstacle registry (supports live obstacle count 0..12, drifting tree trunks, & landslide deposits)
    const obstacleGroup = new THREE.Group();
    const obstacleRegistry = new Map<string, THREE.Group>();
    const disposeObjectGroup = (grp: THREE.Group) => {
      grp.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) {
            m.material.forEach((mat) => mat.dispose());
          } else {
            m.material?.dispose();
          }
        }
      });
    };
    mountScenario.obstacles.forEach((obs) => {
      const m = buildObstacleModel(obs, pbrSuite);
      obstacleRegistry.set(obs.id, m);
      obstacleGroup.add(m);
    });
    scene.add(obstacleGroup);

    // Animated 3D wind vector arrows over water & USV rescue path
    const windVectorSystem: WindVectorSystem = createWindVectorSystem(mountScenario);
    scene.add(windVectorSystem.group);

    // Composite actors
    const droneRig = buildDroneModel();
    droneRig.group.scale.setScalar(1.35);
    scene.add(droneRig.group);

    let customDroneLoadEpoch = 0;
    const clearCustomDroneSlot = () => {
      if (customDroneMixerRef.current) {
        customDroneMixerRef.current.stopAllAction();
        customDroneMixerRef.current = null;
      }
      while (droneRig.customDroneSlot.children.length > 0) {
        const child = droneRig.customDroneSlot.children[0];
        droneRig.customDroneSlot.remove(child);
        disposeThreeObject(child);
      }
      droneRig.customDroneSlot.visible = false;
      droneRig.bodyGroup.visible = true;
      customDroneSigRef.current = null;
    };

    const syncCustomDroneModel = (item: PlacedModelInstance | undefined) => {
      if (!item) {
        if (customDroneSigRef.current !== null || droneRig.customDroneSlot.children.length > 0) {
          clearCustomDroneSlot();
        }
        return;
      }

      const sig = `${item.modelId}:${item.targetSizeM}:${item.scaleMultiplier}:${item.rotationDeg}`;
      if (customDroneSigRef.current === sig && droneRig.customDroneSlot.children.length > 0) {
        return;
      }

      const epoch = ++customDroneLoadEpoch;
      customDroneSigRef.current = sig;

      getLibraryModelBinary(item.modelId)
        .then((buffer) => {
          if (!buffer || epoch !== customDroneLoadEpoch || sceneRef.current !== scene) return null;
          return loadGltfAssetFromArrayBuffer(buffer);
        })
        .then((asset) => {
          if (!asset) return;
          if (epoch !== customDroneLoadEpoch || sceneRef.current !== scene) {
            disposeThreeObject(asset.scene);
            return;
          }

          if (customDroneMixerRef.current) {
            customDroneMixerRef.current.stopAllAction();
            customDroneMixerRef.current = null;
          }
          while (droneRig.customDroneSlot.children.length > 0) {
            const child = droneRig.customDroneSlot.children[0];
            droneRig.customDroneSlot.remove(child);
            disposeThreeObject(child);
          }

          enableShadowsAndNormalizeModel(asset.scene, {
            name: `CustomDrone_${item.modelName}`,
            targetSizeM: item.targetSizeM || 2.8,
            anchorPos: { x: 0, y: -0.3, z: 0 },
            scaleMultiplier: item.scaleMultiplier || 1,
            rotationDeg: item.rotationDeg || 0,
            waterSurfaceY: null,
          });
          droneRig.customDroneSlot.add(asset.scene);
          csmControllerRef.current?.registerObjectTree(asset.scene);
          droneRig.customDroneSlot.visible = true;
          droneRig.bodyGroup.visible = false;

          if (asset.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(asset.scene);
            for (const clip of asset.animations) {
              mixer.clipAction(clip).play();
            }
            customDroneMixerRef.current = mixer;
          }
        })
        .catch((err) => {
          console.warn(`Skipped invalid custom Drone model "${item.modelName}":`, err);
          if (epoch === customDroneLoadEpoch) {
            clearCustomDroneSlot();
            onInvalidPlacedModelRef.current?.(item.instanceId);
          }
        });
    };

    syncCustomDroneModelRef.current = syncCustomDroneModel;
    syncCustomDroneModel(placedModelsRef.current.find((p) => p.replaceDrone));

    const usvRig = buildUsvModel();
    usvRig.group.scale.setScalar(1.2);
    scene.add(usvRig.group);
    usvHullGroupRef.current = usvRig.hullGroup;
    customUsvSlotRef.current = usvRig.customUsvSlot;

    let customUsvLoadEpoch = 0;
    const clearCustomUsvSlot = () => {
      if (customUsvMixerRef.current) {
        customUsvMixerRef.current.stopAllAction();
        customUsvMixerRef.current = null;
      }
      while (usvRig.customUsvSlot.children.length > 0) {
        const child = usvRig.customUsvSlot.children[0];
        usvRig.customUsvSlot.remove(child);
        disposeThreeObject(child);
      }
      usvRig.customUsvSlot.visible = false;
      usvRig.hullGroup.visible = true;
      customUsvSigRef.current = null;
    };

    const syncCustomUsvModel = (item: PlacedModelInstance | undefined) => {
      if (!item) {
        if (customUsvSigRef.current !== null || usvRig.customUsvSlot.children.length > 0) {
          clearCustomUsvSlot();
        }
        return;
      }

      const sig = `${item.modelId}:${item.targetSizeM}:${item.scaleMultiplier}:${item.rotationDeg}`;
      if (customUsvSigRef.current === sig && usvRig.customUsvSlot.children.length > 0) {
        return;
      }

      const epoch = ++customUsvLoadEpoch;
      customUsvSigRef.current = sig;

      getLibraryModelBinary(item.modelId)
        .then((buffer) => {
          if (!buffer || epoch !== customUsvLoadEpoch || sceneRef.current !== scene) return null;
          return loadGltfAssetFromArrayBuffer(buffer);
        })
        .then((asset) => {
          if (!asset) return;
          if (epoch !== customUsvLoadEpoch || sceneRef.current !== scene) {
            disposeThreeObject(asset.scene);
            return;
          }

          if (customUsvMixerRef.current) {
            customUsvMixerRef.current.stopAllAction();
            customUsvMixerRef.current = null;
          }
          while (usvRig.customUsvSlot.children.length > 0) {
            const child = usvRig.customUsvSlot.children[0];
            usvRig.customUsvSlot.remove(child);
            disposeThreeObject(child);
          }

          // usvRig.group.scale is 1.2 and sits at waterY - 0.34, so local Y=0.2833 equals world waterSurfaceY (25% submerged)
          enableShadowsAndNormalizeModel(asset.scene, {
            name: `CustomUSV_${item.modelName}`,
            targetSizeM: item.targetSizeM || 3.9,
            anchorPos: { x: 0, y: 0.2833, z: 0 },
            scaleMultiplier: item.scaleMultiplier || 1,
            rotationDeg: item.rotationDeg || 0,
            waterSurfaceY: 0.2833,
          });
          usvRig.customUsvSlot.add(asset.scene);
          csmControllerRef.current?.registerObjectTree(asset.scene);
          usvRig.customUsvSlot.visible = true;
          usvRig.hullGroup.visible = false;

          if (asset.animations.length > 0) {
            const mixer = new THREE.AnimationMixer(asset.scene);
            for (const clip of asset.animations) {
              mixer.clipAction(clip).play();
            }
            customUsvMixerRef.current = mixer;
          }
        })
        .catch((err) => {
          console.warn(`Skipped invalid custom USV model "${item.modelName}":`, err);
          if (epoch === customUsvLoadEpoch) {
            clearCustomUsvSlot();
            onInvalidPlacedModelRef.current?.(item.instanceId);
          }
        });
    };

    syncCustomUsvModelRef.current = syncCustomUsvModel;
    syncCustomUsvModel(placedModelsRef.current.find((p) => p.replaceUsv));

    const humanRig = buildHumanModel();
    humanRig.group.scale.setScalar(1.2);
    scene.add(humanRig.group);

    // Multi-survivor rescue queue registry (zero-GC add/update/dispose)
    const queuedHumanGroup = new THREE.Group();
    scene.add(queuedHumanGroup);
    const queuedHumanRegistry = new Map<string, ReturnType<typeof buildHumanModel>>();
    const _activeQueuedIds = new Set<string>();
    let lastObservedEventId: string | null = simStateRef.current.events[0]?.id ?? null;

    // Drone shadow/ground projection disc
    const shadowTex = createRadialGlowTexture('rgba(0,0,0,0.45)');
    const droneShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(2.2, 2.2),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
      })
    );
    droneShadow.rotation.x = -Math.PI / 2;
    droneShadow.position.y = 0.05;
    scene.add(droneShadow);

    // Drone camera FOV footprint polygon
    const footprintGeo = new THREE.BufferGeometry();
    const footprintPositions = new Float32Array(5 * 3);
    footprintGeo.setAttribute(
      'position',
      new THREE.BufferAttribute(footprintPositions, 3)
    );
    const footprintLine = new THREE.Line(
      footprintGeo,
      new THREE.LineBasicMaterial({ color: 0x06b6d4 })
    );
    scene.add(footprintLine);

    // Drone scan rays from gimbal to footprint corners
    const coneGeo = new THREE.BufferGeometry();
    const conePositions = new Float32Array(8 * 3);
    coneGeo.setAttribute('position', new THREE.BufferAttribute(conePositions, 3));
    const coneLines = new THREE.LineSegments(
      coneGeo,
      new THREE.LineBasicMaterial({
        color: 0x22d3ee,
        transparent: true,
        opacity: 0.32,
      })
    );
    scene.add(coneLines);

    // Geolocation estimate & 95% uncertainty ring
    const geoMarkerGroup = new THREE.Group();
    const uncertaintyRing = new THREE.Mesh(
      new THREE.RingGeometry(0.88, 1.0, 36),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      })
    );
    uncertaintyRing.rotation.x = -Math.PI / 2;
    uncertaintyRing.position.y = 0.14;
    geoMarkerGroup.add(uncertaintyRing);

    const uncertaintyFill = new THREE.Mesh(
      new THREE.CircleGeometry(0.88, 36),
      new THREE.MeshBasicMaterial({
        color: 0xf59e0b,
        transparent: true,
        opacity: 0.12,
        depthWrite: false,
      })
    );
    uncertaintyFill.rotation.x = -Math.PI / 2;
    uncertaintyFill.position.y = 0.12;
    geoMarkerGroup.add(uncertaintyFill);
    scene.add(geoMarkerGroup);

    // USV planned route polyline
    const maxRoutePts = 20;
    const routeGeo = new THREE.BufferGeometry();
    const routeArr = new Float32Array(maxRoutePts * 3);
    routeGeo.setAttribute('position', new THREE.BufferAttribute(routeArr, 3));
    routeGeo.setDrawRange(0, 0);
    const routeLine = new THREE.Line(
      routeGeo,
      new THREE.LineBasicMaterial({ color: 0x10b981 })
    );
    scene.add(routeLine);

    // Cascaded Shadow Maps (CSM) + GTAO Post-Processing Composer + Material Maker Override Manifest
    const csmController = createCsmShadowController({
      scene,
      camera,
      fallbackSunLight: sunLight,
      initialQuality: activeResolvedQuality,
    });
    csmControllerRef.current = csmController;
    csmController.registerObjectTree(terrainMesh);
    csmController.registerObjectTree(rescueStation);
    csmController.registerObjectTree(natureSystem.group);
    csmController.registerObjectTree(polyhavenNature.group);
    csmController.registerObjectTree(urbanAndCoastSystem.group);
    csmController.registerObjectTree(landslideSystem.group);
    csmController.registerObjectTree(voxelCaveSystem.group);
    csmController.registerObjectTree(damSystem.group);
    csmController.registerObjectTree(damSystem.outflowGroup);
    csmController.registerObjectTree(obstacleGroup);
    csmController.registerObjectTree(droneRig.group);
    csmController.registerObjectTree(usvRig.group);
    csmController.registerObjectTree(humanRig.group);
    csmController.registerObjectTree(queuedHumanGroup);
    csmController.registerObjectTree(confluenceMarkerGroup);
    csmController.registerObjectTree(placedModelsGroup);
    csmController.registerObjectTree(foundationPatchesGroup);

    const postProcessController = createPostProcessController({
      renderer,
      scene,
      camera,
      initialWidth: width,
      initialHeight: height,
      initialQuality: activeResolvedQuality,
    });
    postProcessControllerRef.current = postProcessController;

    let frameId = 0;
    let disposed = false;
    let isContextLost = isRendererContextLost(renderer);
    let hasPreCompiled = false;
    let lastSunColorHex = 0xfff1d6;

    pbrSuite
      .applyManifestOverrides('/textures/manifest.json')
      .then(() => {
        if (!disposed) {
          csmController.registerObjectTree(terrainMesh);
        }
      })
      .catch(() => {});

    const detachContextHandlers = attachWebGLContextHandlers(
      renderer,
      () => {
        isContextLost = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        frameId = 0;
        if (!disposed) {
          setContextLost(true);
        }
      },
      () => {
        isContextLost = false;
        hasPreCompiled = false;
        if (!disposed) {
          setContextLost(false);
          if (frameId === 0) {
            frameId = isSoftwareGl ? window.setTimeout(tick, 80) : requestAnimationFrame(tick);
          }
        }
      }
    );

    const onResize = () => {
      if (!container || disposed || isContextLost || isRendererContextLost(renderer)) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const aspect = w / h;
      camera.aspect = aspect;
      camera.fov = aspect < 0.8 ? 64 : 50;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      waterSystem.resize(w, h);
      csmController.updateFrustums();
      postProcessController.resize(w, h, renderer.getPixelRatio());
    };
    onResize();
    window.addEventListener('resize', onResize);

    const startMs = performance.now();
    let lastMs = startMs;
    let lastWakeDropElapsed = -1;
    let prevUsvX = mountScenario.usvStart.x;
    let prevUsvZ = mountScenario.usvStart.z;
    let prevHumanX = mountScenario.humanStart.x;
    let prevHumanZ = mountScenario.humanStart.z;
    let prevLandslidePhase = simStateRef.current.landslide.phase;
    let prevFloodWashActive = false;

    // 60fps smoothed render poses bridging 10Hz physics ticks without micro-stutter
    const smoothDronePos = {
      x: simStateRef.current.drone.position.x,
      y: simStateRef.current.drone.position.y,
      z: simStateRef.current.drone.position.z,
    };
    let smoothDroneHeading = simStateRef.current.drone.headingRad;
    let smoothDronePitch = simStateRef.current.drone.pitchRad;
    let smoothDroneRoll = simStateRef.current.drone.rollRad;
    let smoothGimbalYaw = simStateRef.current.drone.gimbalYawRad;
    let smoothGimbalPitch = simStateRef.current.drone.gimbalPitchRad;

    let smoothUsvX = simStateRef.current.usv.x;
    let smoothUsvY =
      waterSurfaceYAt(
        simStateRef.current.usv.x,
        simStateRef.current.usv.z,
        mountScenario,
        simStateRef.current.landslide.floodWaterRiseM ?? 0
      ) - 0.34;
    let smoothUsvZ = simStateRef.current.usv.z;
    let smoothUsvHeading = simStateRef.current.usv.headingRad;
    let smoothUsvRoll = 0;
    let smoothUsvPitch = 0;

    let smoothHumanX = simStateRef.current.human.x;
    let smoothHumanY = simStateRef.current.human.y;
    let smoothHumanZ = simStateRef.current.human.z;
    let smoothHumanHeading = simStateRef.current.human.headingRad;

    let swTickCounter = 0;
    let ambientWorldLife = simStateRef.current.worldLife;
    let lastSimLifeRef = simStateRef.current.worldLife;
    let lastSyncedLifeTs = -1;

    function afterDraw(cb: () => void) {
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 340);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed || isContextLost || isRendererContextLost(renderer)) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 14);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 340);
        }
      };
      frameId = window.setTimeout(poll, 14);
    }

    function syncSceneFromSimulation(dt: number, elapsed: number) {
      const sim = simStateRef.current;
      const rf = replayFrameRef.current;

      const dronePos = rf ? rf.dronePos : sim.drone.position;
      const droneHeading = rf ? rf.droneHeading : sim.drone.headingRad;
      const usvX = rf ? rf.usvX : sim.usv.x;
      const usvZ = rf ? rf.usvZ : sim.usv.z;
      const usvHeading = rf ? rf.usvHeading : sim.usv.headingRad;
      const usvPath = rf ? rf.usvPath : sim.usv.plannedPath;
      const humanX = rf ? rf.humanX : sim.human.x;
      const humanY = rf ? rf.humanY : sim.human.y;
      const humanZ = rf ? rf.humanZ : sim.human.z;
      const humanState = rf ? rf.humanState : sim.human.behaviourState;
      const estPos = rf ? rf.estimatedPos : sim.perception.estimatedPos;
      const uncRad = rf ? rf.uncertaintyRadiusM : sim.perception.uncertaintyRadiusM;
      const footprint = rf ? rf.footprintCorners : sim.perception.footprintCorners;
      const floodRise = sim.landslide.floodWaterRiseM ?? 0;

      // Evan Wallace volume-conserving displacement from moving USV hull & swimmer
      waterSystem.moveDisplacingBody(prevUsvX, prevUsvZ, usvX, usvZ, 0.028, 0.042);
      prevUsvX = usvX;
      prevUsvZ = usvZ;

      if (sim.human.present && humanState !== 'rescued') {
        waterSystem.moveDisplacingBody(
          prevHumanX,
          prevHumanZ,
          humanX,
          humanZ,
          0.016,
          0.026
        );
      }
      prevHumanX = humanX;
      prevHumanZ = humanZ;

      // Sync dynamic obstacles (add on count increase or landslide deposit, remove on decrease, bob drifting logs)
      _activeObsIds.clear();
      for (const obs of sim.scenario.obstacles) {
        _activeObsIds.add(obs.id);
        let mesh = obstacleRegistry.get(obs.id);
        if (!mesh) {
          mesh = buildObstacleModel(obs, pbrSuite);
          obstacleRegistry.set(obs.id, mesh);
          obstacleGroup.add(mesh);
          csmController.registerObjectTree(mesh);
        }
        const bob =
          obs.kind === 'debris'
            ? Math.sin(elapsed * (1.8 + sim.effectiveCurrentSpeedMps * 0.45) + obs.x * 0.22) *
              (0.04 + Math.min(0.08, sim.effectiveCurrentSpeedMps * 0.015))
            : 0;
        const baseObsY = obs.kind !== 'building' ? floodRise : 0;
        mesh.position.set(obs.x, baseObsY + bob, obs.z);
        if (obs.kind === 'debris') {
          mesh.rotation.x = Math.sin(elapsed * 1.4 + obs.x) * 0.04;
          mesh.rotation.z = Math.cos(elapsed * 1.1 + obs.z) * 0.03;
        }
      }
      for (const [id, grp] of obstacleRegistry.entries()) {
        if (!_activeObsIds.has(id)) {
          obstacleGroup.remove(grp);
          disposeObjectGroup(grp);
          obstacleRegistry.delete(id);
        }
      }

      // Landslide splash & flood surge bore water physics
      if (prevLandslidePhase !== 'impact_surge' && sim.landslide.phase === 'impact_surge') {
        const ix = sim.landslide.impactPoint.x;
        const iz = sim.landslide.impactPoint.z;
        waterSystem.addDrop(ix, iz, 0.085, 0.11);
        waterSystem.addDrop(ix + 5, iz + 2.5, 0.065, 0.075);
        waterSystem.addDrop(ix - 4, iz - 2.0, 0.06, 0.068);
      }
      prevLandslidePhase = sim.landslide.phase;

      // Emit throttled thruster/distress/obstacle/rapid/bore wake turbulence inside local water sim bounds
      if (elapsed - lastWakeDropElapsed >= 0.14) {
        lastWakeDropElapsed = elapsed;
        const flowRatio = Math.max(0.4, sim.effectiveCurrentSpeedMps / 1.45);
        if ((sim.usv.speedMps > 0.25 || !!rf) && Math.abs(usvX) <= 78 && Math.abs(usvZ) <= 74) {
          const speedRatio = Math.min(1.6, Math.max(0.35, sim.usv.speedMps / 4.0));
          const sternX = usvX - Math.cos(usvHeading) * 1.6;
          const sternZ = usvZ - Math.sin(usvHeading) * 1.6;
          waterSystem.addDrop(sternX, sternZ, 0.026, 0.016 * speedRatio);
        }
        if (
          sim.human.present &&
          humanState !== 'rescued' &&
          Math.abs(humanX) <= 78 &&
          Math.abs(humanZ) <= 74
        ) {
          const splashStrength =
            humanState === 'distress'
              ? 0.024
              : humanState === 'swimming'
                ? 0.015
                : 0.008;
          waterSystem.addDrop(humanX, humanZ, 0.022, splashStrength);
        }
        for (let i = 0; i < sim.scenario.obstacles.length; i++) {
          const obs = sim.scenario.obstacles[i];
          if (obs.kind !== 'building' && Math.abs(obs.x) <= 78 && Math.abs(obs.z) <= 74) {
            waterSystem.addDrop(
              obs.x + obs.radius * 0.6,
              obs.z,
              0.022,
              0.006 * Math.min(2.4, flowRatio)
            );
          }
        }
        if (sim.effectiveCurrentSpeedMps > 2.3) {
          const rapidX = -48 + ((elapsed * 29) % 96);
          const rapidZ = Math.sin(elapsed * 3.7) * (mountScenario.riverHalfWidth * 0.55);
          waterSystem.addDrop(rapidX, rapidZ, 0.024, 0.011 * Math.min(1.8, (sim.effectiveCurrentSpeedMps - 2.0) * 0.65));
        }
        if (
          sim.landslide.phase === 'impact_surge' &&
          sim.landslide.surgeWaveX !== null &&
          Math.abs(sim.landslide.surgeWaveX) <= 78
        ) {
          const sx = sim.landslide.surgeWaveX;
          const sz = Math.sin(elapsed * 2.1) * 3.5;
          waterSystem.addDrop(sx, sz, 0.055, 0.042 * sim.landslide.surgeIntensity);
        }
      }

      // Couple live 2D SWE solver tailrace/gorge gauges & dam discharge to main river flood wave
      const sweSnap = sweSnapshotRef?.current ?? null;
      let sweTailDepthRise = 0;
      let sweVelocityBoost = 0;
      let sweWaveAmp = 0.25;
      if (sweSnap && sweSnap.stepCount > 0) {
        const tailGauge = sweSnap.gaugeReadings.find((g) => g.id === 'gauge_tailrace');
        const gorgeGauge = sweSnap.gaugeReadings.find((g) => g.id === 'gauge_gorge_mid');
        const peakGaugeDepth = Math.max(tailGauge?.waterDepthM ?? 0, gorgeGauge?.waterDepthM ?? 0);
        sweTailDepthRise = Math.max(0, Math.min(3.4, (peakGaugeDepth - 2.6) * 0.42));
        sweVelocityBoost = Math.max(
          0,
          Math.min(2.6, Math.max(tailGauge?.speedMps ?? 0, gorgeGauge?.speedMps ?? 0) * 0.22)
        );
        sweWaveAmp = Math.max(
          0.22,
          Math.min(1.65, 0.22 + sweSnap.outflowTotalM3s / 1800)
        );
      }
      const damOutflow = damTelemetryRef.current?.qOutflowTotalM3s ?? 0;
      const damFloodRise =
        damOutflow > 480 ? Math.min(2.8, ((damOutflow - 480) / 1400) * 1.45) : 0;
      const effectiveFloodRise = Math.max(floodRise, damFloodRise, sweTailDepthRise);
      const effectiveSurgeFrontX =
        sim.landslide.surgeWaveX !== null
          ? sim.landslide.surgeWaveX
          : effectiveFloodRise > 0.22
            ? -205 + ((elapsed * (18 + effectiveFloodRise * 12)) % 920)
            : null;
      const coupledCurrentSpeed = Math.max(
        sim.effectiveCurrentSpeedMps,
        sim.effectiveCurrentSpeedMps + sweVelocityBoost * 0.35
      );
      const camDistSq = camera.position.lengthSq();
      const enableCaustics =
        resolvedQualityRef.current.causticsEnabled && !isSoftwareGl && camDistSq < 380 * 380;

      waterSystem.setFloodWave(effectiveFloodRise, effectiveSurgeFrontX);

      if (
        !isContextLost &&
        !isRendererContextLost(renderer) &&
        (!isSoftwareGl || camera.position.x > -700)
      ) {
        waterSystem.step(
          renderer,
          elapsed,
          coupledCurrentSpeed,
          sim.effectiveTurbidity,
          sim.config.sunGlare,
          effectiveFloodRise,
          dt,
          enableCaustics
        );
      }

      if (effectiveFloodRise > 0.35) {
        prevFloodWashActive = true;
        natureSystem.updateFloodWash(
          effectiveSurgeFrontX,
          effectiveFloodRise,
          coupledCurrentSpeed,
          elapsed,
          dt
        );
      } else if (prevFloodWashActive && effectiveFloodRise <= 0.05) {
        prevFloodWashActive = false;
        natureSystem.resetFloodWash();
      }

      const currentDepth = damTelemetryRef.current ? damTelemetryRef.current.waterDepthM : 62.0;
      const currentElevation = damInfo.baseBedY + currentDepth;
      const rawReservoirDelta = currentElevation - lakeInfo.surfaceY;
      const hydraulicOvertop =
        damTelemetryRef.current && currentDepth > 85.0
          ? Math.min(1.0, (currentDepth - 85.0) / 1.5)
          : 0;
      const combinedOvertop = Math.max(sim.landslide.damOvertopIntensity ?? 0, hydraulicOvertop);
      // Hold reservoir water at a moderate elevation behind the upstream dam face unless flooding/overtopping
      const reservoirRiseM = Math.max(
        -6.0,
        Math.min(combinedOvertop > 0.05 ? 24.5 : 16.0, rawReservoirDelta)
      );

      if (autoCycleRef.current) {
        currentSimHour = normalizeHours(currentSimHour + dt * 0.45);
        timeOfDayRef.current = currentSimHour;
        if (
          onTimeOfDaySyncRef.current &&
          elapsed - lastSyncedHourTs >= 0.25 &&
          Math.abs(currentSimHour - lastSyncedHourVal) >= 0.02
        ) {
          lastSyncedHourTs = elapsed;
          lastSyncedHourVal = currentSimHour;
          onTimeOfDaySyncRef.current(currentSimHour);
        }
      } else {
        currentSimHour = normalizeHours(timeOfDayRef.current);
      }

      const activeWeatherId = weatherPresetRef.current;
      const atmos = computeAtmosphereState(currentSimHour, activeWeatherId, _atmosphereState);
      if (
        appliedWeatherId !== activeWeatherId ||
        Math.abs(currentSimHour - lastAppliedHourQuant) > 0.008
      ) {
        appliedWeatherId = activeWeatherId;
        lastAppliedHourQuant = currentSimHour;
        _weatherSunDir.set(atmos.sunDir[0], atmos.sunDir[1], atmos.sunDir[2]).normalize();
        skyDome.setAtmosphere({
          sunDir: _weatherSunDir,
          horizonHex: atmos.horizonHex,
          zenithHex: atmos.zenithHex,
          midSkyHex: atmos.midSkyHex,
          cloudCover: atmos.cloudCover,
          cloudDarkness: atmos.cloudDarkness,
        });
        sunLight.position.copy(_weatherSunDir).multiplyScalar(560);
        sunLight.color.setHex(atmos.sunColorHex);
        lastSunColorHex = atmos.sunColorHex;
        hemiLight.color.setHex(atmos.hemiSkyHex);
        hemiLight.groundColor.setHex(atmos.hemiGroundHex);
        rimLight.intensity = atmos.rimIntensity;
        renderer.setClearColor(atmos.horizonHex, 1);
        (scene.background as THREE.Color).setHex(atmos.horizonHex);
        const fog = scene.fog as THREE.FogExp2 | null;
        if (fog) {
          fog.color.setHex(atmos.horizonHex);
          fog.density = atmos.fogDensity;
        }
        renderer.toneMappingExposure = atmos.exposure;
      }

      const lightningFlash = rainSystem.update(
        camera.position,
        dt,
        elapsed,
        atmos.rainIntensity,
        sim.config.windSpeedMps,
        atmos.nightLightFactor
      );
      sunLight.intensity = atmos.sunIntensity + lightningFlash * 2.4;
      hemiLight.intensity = atmos.hemiIntensity + lightningFlash * 1.1;
      csmController.updateSun(_weatherSunDir, lastSunColorHex, sunLight.intensity);

      skyDome.update(elapsed);
      watershedWater.update(
        elapsed,
        coupledCurrentSpeed,
        effectiveFloodRise,
        reservoirRiseM,
        effectiveSurgeFrontX,
        sweWaveAmp
      );
      damSystem.update(
        elapsed,
        coupledCurrentSpeed,
        combinedOvertop,
        damInputsRef.current?.sluiceGateOpenPct,
        damInputsRef.current?.spillwayGateOpenPct,
        damTelemetryRef.current?.sluiceJetVelocityMps
      );
      const coastalSurgeM = computeCoastalSurgeM(
        floodRise,
        sim.landslide.active,
        sim.hydrologicalMode,
        activeWeatherId
      );
      oceanSystem.update(elapsed, sim.config.windSpeedMps, sim.config.sunGlare, coastalSurgeM);
      landslideSystem.update(sim.landslide, elapsed, sim.scenario);

      if (sim.worldLife !== lastSimLifeRef) {
        ambientWorldLife = sim.worldLife;
        lastSimLifeRef = sim.worldLife;
      } else if (!sim.running && !rf) {
        ambientWorldLife = stepWorldLife(
          ambientWorldLife,
          sim.scenario,
          sim.config,
          elapsed,
          dt,
          floodRise,
          sim.landslide.active,
          sim.hydrologicalMode,
          sim.scenario.obstacles.map((o) => ({ x: o.x, z: o.z, radiusM: o.radius })),
          sim.roadblocks,
          sim.manualEvacuation,
          activeWeatherId
        );
      }

      if (onWorldLifeSyncRef.current && elapsed - lastSyncedLifeTs >= 0.25) {
        lastSyncedLifeTs = elapsed;
        onWorldLifeSyncRef.current(ambientWorldLife);
      }

      let activeRoadHighlight: RoadSelectionHighlight | null = null;
      const selRoad = selectedRoadHitRef.current;
      if (selRoad) {
        _selectedRoadHighlight.x = selRoad.x;
        _selectedRoadHighlight.y = selRoad.y;
        _selectedRoadHighlight.z = selRoad.z;
        _selectedRoadHighlight.isClosed = sim.roadblocks.some(
          (rb) =>
            rb.roadId === selRoad.roadId &&
            (selRoad.isBridge || Math.hypot(rb.x - selRoad.x, rb.z - selRoad.z) <= 34)
        );
        activeRoadHighlight = _selectedRoadHighlight;
      }

      urbanAndCoastSystem.update(
        ambientWorldLife,
        elapsed,
        atmos.nightLightFactor,
        atmos.wetness,
        lightningFlash,
        sim.roadblocks,
        activeRoadHighlight
      );

      // Process real-time destruction & voxel carve triggers
      if (explosionTriggerRef.current !== lastExplosionTriggerRef.current) {
        lastExplosionTriggerRef.current = explosionTriggerRef.current;
        const cv = voxelCaveSystem.volume;
        const ang = lastExplodeIdx * 1.15;
        const ex = cv.centerX + Math.cos(ang) * 14;
        const ey = cv.originY + 10.5 + (lastExplodeIdx % 2) * 3.5;
        const ez = cv.centerZ + Math.sin(ang) * 12;
        lastExplodeIdx++;
        vfxSystem.spawnExplosion(ex, ey, ez, 1.15);
        spawnDebrisBurst(physicsWorld, ex, ey, ez, isSoftwareGl ? 20 : 38, 24, 300 + lastExplodeIdx * 19, true, 8.2);
      }

      if (caveCarveTriggerRef.current !== lastCaveCarveTriggerRef.current) {
        lastCaveCarveTriggerRef.current = caveCarveTriggerRef.current;
        const cv = voxelCaveSystem.volume;
        const ang = cv.carveOpsCount * 1.4;
        const cx = cv.centerX + Math.cos(ang) * 9;
        const cy = cv.originY + 9.2 + (cv.carveOpsCount % 3) * 2.2;
        const cz = cv.centerZ + Math.sin(ang) * 8;
        voxelCaveSystem.carveAt(cx, cy, cz, 8.5);
        navCrowdSystem.invalidateRegion(cx, cz, 18, 0.3);
        vfxSystem.spawnExplosion(cx, cy, cz, 0.72);
        spawnDebrisBurst(physicsWorld, cx, cy, cz, isSoftwareGl ? 10 : 18, 16, 800 + cv.carveOpsCount * 31, false, 8.5);
      }

      // Drain Jolt ImpactDestructionEvents -> carve SDF cave + invalidate NavMesh tile cache
      const impacts = drainImpactEvents(physicsWorld);
      for (let i = 0; i < impacts.length; i++) {
        const imp = impacts[i];
        voxelCaveSystem.carveAt(imp.x, imp.y, imp.z, imp.craterRadiusM);
        navCrowdSystem.invalidateRegion(imp.x, imp.z, imp.craterRadiusM * 2.2, 0.25);
      }

      navCrowdSystem.stepTileCache(2);
      const wSample = sampleWindField(voxelCaveSystem.volume.centerX, voxelCaveSystem.volume.centerZ, sim.config, sim.scenario, elapsed);
      const windX = wSample.vx * 0.75 + 1.5;
      const windZ = wSample.vz * 0.75 + 0.8;
      stepPhysicsWorld(physicsWorld, dt, sim.scenario, sim.config, elapsed, windX, windZ);
      voxelCaveSystem.syncPhysicsVisuals(physicsWorld);
      voxelCaveSystem.update(elapsed, atmos.nightLightFactor);
      vfxSystem.update(dt);

      if (onSubsystemsTelemetryRef.current && elapsed - lastSubsysSyncTs >= 0.35) {
        lastSubsysSyncTs = elapsed;
        const pStats = getPhysicsWorldStats(physicsWorld);
        const vStats = voxelCaveSystem.getStats();
        const nStats = navCrowdSystem.computeMetrics(ambientWorldLife.pedestrians);
        const fxStats = vfxSystem.getStats();
        onSubsystemsTelemetryRef.current({
          activeRigidBodies: pStats.activeRigidBodies,
          sleepingBodies: pStats.sleepingBodies,
          totalDebrisSpawned: pStats.totalDebrisSpawned,
          softBodyVertices: pStats.softBodyVertices,
          carvedVolumeM3: vStats.carvedVolumeM3,
          carveOpsCount: vStats.carveOpsCount,
          rawVertexCount: vStats.rawVertexCount,
          optimizedVertexCount: vStats.optimizedVertexCount,
          dedupSavingsPct: vStats.dedupSavingsPct,
          triangleCount: vStats.triangleCount,
          navTilesTracked: nStats.totalTilesTracked,
          navDirtyPending: nStats.dirtyTilesPending,
          navRebuiltTotal: nStats.rebuiltTilesTotal,
          crowdAgents: nStats.activeAgents,
          crowdEvacuating: nStats.evacuatingAgents,
          activeParticles: fxStats.activeParticles,
          explosionsTriggered: fxStats.explosionsTriggered,
          fpsEstimate: Math.min(120, Math.max(1, Math.round(1000 / Math.max(8, emaFrameMs)))),
        });
      }

      // Gentle buoyant heave on river-ocean confluence hydrographic buoys
      for (let bi = 0; bi < buoys.length; bi++) {
        buoys[bi].position.y = Math.sin(elapsed * 1.9 + bi * 1.7) * 0.32;
        buoys[bi].rotation.z = Math.sin(elapsed * 1.4 + bi) * 0.05;
      }

      // Exponential pose damping bridges 10Hz physics ticks into smooth 60/120fps actor motion
      const posAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-16 * dt);
      const attAlpha = isSoftwareGl ? 1 : 1 - Math.exp(-12 * dt);

      if (Math.hypot(dronePos.x - smoothDronePos.x, dronePos.z - smoothDronePos.z) > 15) {
        smoothDronePos.x = dronePos.x;
        smoothDronePos.y = dronePos.y;
        smoothDronePos.z = dronePos.z;
        smoothDroneHeading = droneHeading;
      } else {
        smoothDronePos.x += (dronePos.x - smoothDronePos.x) * posAlpha;
        smoothDronePos.y += (dronePos.y - smoothDronePos.y) * posAlpha;
        smoothDronePos.z += (dronePos.z - smoothDronePos.z) * posAlpha;
        smoothDroneHeading += shortestAngleDiff(droneHeading, smoothDroneHeading) * attAlpha;
      }
      smoothDroneRoll += (sim.drone.rollRad - smoothDroneRoll) * attAlpha;
      smoothDronePitch += (sim.drone.pitchRad - smoothDronePitch) * attAlpha;
      smoothGimbalYaw += shortestAngleDiff(sim.drone.gimbalYawRad, smoothGimbalYaw) * attAlpha;
      smoothGimbalPitch += (sim.drone.gimbalPitchRad - smoothGimbalPitch) * attAlpha;

      // Update Drone pose & spinning rotors
      droneRig.group.position.set(smoothDronePos.x, smoothDronePos.y, smoothDronePos.z);
      droneRig.group.rotation.set(smoothDroneRoll, -smoothDroneHeading, smoothDronePitch);
      droneRig.gimbalHead.rotation.y = -smoothGimbalYaw;
      droneRig.gimbalHead.rotation.z = smoothGimbalPitch;
      droneRig.rotors.forEach((r, idx) => {
        r.rotation.y += dt * (idx % 2 === 0 ? 34 : -34);
      });
      if (customDroneMixerRef.current) {
        customDroneMixerRef.current.update(dt);
      }

      const droneGroundY = Math.max(
        waterSurfaceYAt(smoothDronePos.x, smoothDronePos.z, sim.scenario, floodRise),
        macroTerrainHeightAt(smoothDronePos.x, smoothDronePos.z, sim.scenario)
      );
      droneShadow.position.set(smoothDronePos.x, droneGroundY + 0.08, smoothDronePos.z);

      // Update Drone camera footprint & scan cone
      if (footprint.length === 4) {
        const fAttr = footprintGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < 4; i++) {
          const cornerY =
            Math.max(
              waterSurfaceYAt(footprint[i].x, footprint[i].z, sim.scenario, floodRise),
              macroTerrainHeightAt(footprint[i].x, footprint[i].z, sim.scenario)
            ) + 0.12;
          fAttr.setXYZ(i, footprint[i].x, cornerY, footprint[i].z);
        }
        fAttr.setXYZ(4, footprint[0].x, fAttr.getY(0), footprint[0].z);
        fAttr.needsUpdate = true;

        const cAttr = coneGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < 4; i++) {
          cAttr.setXYZ(i * 2, smoothDronePos.x, smoothDronePos.y - 0.25, smoothDronePos.z);
          cAttr.setXYZ(i * 2 + 1, footprint[i].x, fAttr.getY(i), footprint[i].z);
        }
        cAttr.needsUpdate = true;
        footprintLine.visible = true;
        coneLines.visible = true;
      } else {
        footprintLine.visible = false;
        coneLines.visible = false;
      }

      // Update USV pose, wake trail, wind buffeting & custom GLTF animation mixer
      const usvWind = sampleWindField(
        usvX,
        usvZ,
        sim.config,
        sim.scenario,
        elapsed,
        sim.landslide.surgeIntensity
      );
      const surgeDist =
        sim.landslide.surgeWaveX !== null ? Math.abs(usvX - sim.landslide.surgeWaveX) : 999;
      const surgeMotion =
        surgeDist < 16 ? (1 - surgeDist / 16) * sim.landslide.surgeIntensity * 0.16 : 0;
      const flowChoppiness =
        1 +
        Math.max(0, sim.effectiveCurrentSpeedMps - 1.5) * 0.32 +
        usvWind.turbulence * 0.45;
      const crossWindLoad =
        (-usvWind.vx * Math.sin(usvHeading) + usvWind.vz * Math.cos(usvHeading)) * 0.012;
      const targetWavePitch =
        Math.sin(elapsed * 2.4 + usvX * 0.2) * 0.035 * flowChoppiness + surgeMotion;
      const targetWaveRoll =
        Math.cos(elapsed * 2.0 + usvZ * 0.2) * 0.03 * flowChoppiness +
        crossWindLoad +
        surgeMotion * 0.65;
      const usvWaterY = waterSurfaceYAt(usvX, usvZ, sim.scenario, floodRise);
      const targetUsvY =
        usvWaterY - 0.34 + Math.sin(elapsed * 2.1) * 0.04 * flowChoppiness + surgeMotion * 1.4;

      if (Math.hypot(usvX - smoothUsvX, usvZ - smoothUsvZ) > 12) {
        smoothUsvX = usvX;
        smoothUsvZ = usvZ;
        smoothUsvY = targetUsvY;
        smoothUsvHeading = usvHeading;
      } else {
        smoothUsvX += (usvX - smoothUsvX) * posAlpha;
        smoothUsvZ += (usvZ - smoothUsvZ) * posAlpha;
        smoothUsvY += (targetUsvY - smoothUsvY) * attAlpha;
        smoothUsvHeading += shortestAngleDiff(usvHeading, smoothUsvHeading) * attAlpha;
      }
      smoothUsvRoll += (targetWaveRoll - smoothUsvRoll) * attAlpha;
      smoothUsvPitch += (targetWavePitch - smoothUsvPitch) * attAlpha;

      usvRig.group.position.set(smoothUsvX, smoothUsvY, smoothUsvZ);
      usvRig.group.rotation.set(smoothUsvRoll, -smoothUsvHeading + Math.PI / 2, smoothUsvPitch);
      usvRig.radarBar.rotation.y += dt * 4.2;
      if (customUsvMixerRef.current) {
        customUsvMixerRef.current.update(dt);
      }
      const wakeScale = Math.max(0.25, Math.min(1.4, sim.usv.speedMps / 3.5));
      usvRig.wakeMesh.scale.set(wakeScale, 1, 0.7 + wakeScale * 0.35);
      usvRig.wakeMesh.visible = sim.usv.speedMps > 0.25 || !!rf;

      // Update animated wind vector arrows over water & USV rescue route
      windVectorSystem.update(
        elapsed,
        dt,
        sim.config,
        sim.scenario,
        { x: smoothUsvX, z: smoothUsvZ, headingRad: smoothUsvHeading },
        usvPath,
        floodRise,
        sim.landslide.surgeIntensity,
        showWindVectorsRef.current
      );

      // Update rescue lights (drone searchlight, USV bow headlight/strobe, buoy & station beacons)
      _droneLightPos.set(smoothDronePos.x, smoothDronePos.y, smoothDronePos.z);
      _usvLightPos.set(smoothUsvX, usvWaterY, smoothUsvZ);
      const hasTargetLock =
        sim.human.present &&
        (sim.phase === 'target_acquired' ||
          sim.phase === 'usv_dispatched' ||
          sim.phase === 'rescue_approach' ||
          sim.phase === 'rescue_complete');
      if (hasTargetLock) {
        _droneLightTarget.set(humanX, humanY, humanZ);
      }
      rescueLights.update({
        elapsed,
        beaconBoost: atmos.beaconBoost,
        droneWorldPos: _droneLightPos,
        droneTargetPos: hasTargetLock ? _droneLightTarget : null,
        usvWorldPos: _usvLightPos,
        usvHeadingRad: smoothUsvHeading,
        buoyPositions: buoyWorldPositions,
        stationBeaconPos: _stationBeaconPos,
        isMissionActive: sim.running || !!rf,
      });

      // Update procedural Web Audio soundscape & SAR milestone chimes
      soundscape.update({
        rainIntensity: atmos.rainIntensity,
        windSpeedMps: sim.config.windSpeedMps,
        currentSpeedMps: coupledCurrentSpeed,
        floodWaterRiseM: effectiveFloodRise,
        droneActive: sim.running || !!rf,
        lightningFlash,
      });
      if (sim.phase !== lastObservedPhase) {
        if (sim.phase === 'target_acquired') soundscape.playCue('target_acquired');
        else if (sim.phase === 'rescue_complete') soundscape.playCue('rescue_complete');
        lastObservedPhase = sim.phase;
      }
      const newestEvt = sim.events[0];
      if (newestEvt && newestEvt.id !== lastObservedEventId) {
        lastObservedEventId = newestEvt.id;
        if (newestEvt.title.startsWith('Dropped ')) {
          soundscape.playCue('hazard_drop');
        } else if (newestEvt.title.startsWith('Next survivor queued') || newestEvt.title.startsWith('Priority switched')) {
          soundscape.playCue('queue_next');
        } else if (newestEvt.severity === 'alert' || newestEvt.severity === 'warning') {
          if (!newestEvt.title.startsWith('Target Acquired')) {
            soundscape.playCue('warning_alert');
          }
        }
      }

      // Sync queued multi-survivor rigs in water
      _activeQueuedIds.clear();
      const qList = sim.rescueQueue ?? [];
      for (const qh of qList) {
        _activeQueuedIds.add(qh.id);
        let rig = queuedHumanRegistry.get(qh.id);
        if (!rig) {
          rig = buildHumanModel();
          rig.group.scale.setScalar(1.1);
          queuedHumanRegistry.set(qh.id, rig);
          queuedHumanGroup.add(rig.group);
          csmController.registerObjectTree(rig.group);
        }
        rig.group.position.set(qh.x, qh.y + Math.sin(elapsed * 2.2 + qh.strokePhase) * 0.05, qh.z);
        rig.group.rotation.y = -qh.headingRad;
        rig.torso.rotation.z = -0.3 + Math.sin(qh.strokePhase) * 0.14;
        rig.leftArm.rotation.z = -2.0 + Math.sin(qh.strokePhase * 1.4) * 0.6;
        rig.rightArm.rotation.z = 2.0 - Math.cos(qh.strokePhase * 1.4) * 0.6;
        rig.splashRing.scale.setScalar(1.15 + 0.2 * Math.sin(elapsed * 3.0 + qh.strokePhase));
      }
      for (const [id, rig] of queuedHumanRegistry.entries()) {
        if (!_activeQueuedIds.has(id)) {
          queuedHumanGroup.remove(rig.group);
          disposeObjectGroup(rig.group);
          queuedHumanRegistry.delete(id);
        }
      }

      // Update Human-in-Water pose & articulated distress/swimming strokes
      humanRig.group.visible = sim.human.present;
      if (sim.human.present) {
        const targetHumanY = humanY;
        if (Math.hypot(humanX - smoothHumanX, humanZ - smoothHumanZ) > 12) {
          smoothHumanX = humanX;
          smoothHumanY = targetHumanY;
          smoothHumanZ = humanZ;
          smoothHumanHeading = sim.human.headingRad;
        } else {
          smoothHumanX += (humanX - smoothHumanX) * posAlpha;
          smoothHumanY += (targetHumanY - smoothHumanY) * attAlpha;
          smoothHumanZ += (humanZ - smoothHumanZ) * posAlpha;
          smoothHumanHeading +=
            shortestAngleDiff(sim.human.headingRad, smoothHumanHeading) * attAlpha;
        }
        humanRig.group.position.set(smoothHumanX, smoothHumanY, smoothHumanZ);
        humanRig.group.rotation.y = -smoothHumanHeading;

        const phase = sim.human.strokePhase;
        if (humanState === 'swimming') {
          humanRig.torso.rotation.z = -1.1;
          humanRig.leftArm.rotation.x = Math.sin(phase) * 1.1;
          humanRig.rightArm.rotation.x = -Math.sin(phase) * 1.1;
          humanRig.splashRing.scale.setScalar(1.0 + 0.15 * Math.sin(phase * 2));
        } else if (humanState === 'distress') {
          humanRig.torso.rotation.z = -0.25 + Math.sin(phase) * 0.15;
          humanRig.leftArm.rotation.z = -2.1 + Math.sin(phase * 1.4) * 0.65;
          humanRig.rightArm.rotation.z = 2.1 - Math.cos(phase * 1.4) * 0.65;
          humanRig.splashRing.scale.setScalar(1.3 + 0.28 * Math.sin(phase * 1.8));
        } else if (humanState === 'fatigue' || humanState === 'passive_floating') {
          humanRig.torso.rotation.z = -0.75;
          humanRig.leftArm.rotation.z = -0.5;
          humanRig.rightArm.rotation.z = 0.5;
          humanRig.splashRing.scale.setScalar(0.85);
        } else if (humanState === 'partial_submersion' || humanState === 'submerged') {
          humanRig.torso.rotation.z = -0.35;
          humanRig.leftArm.rotation.z = -0.3;
          humanRig.rightArm.rotation.z = 0.3;
          humanRig.splashRing.scale.setScalar(0.65);
        } else {
          // rescue_interaction / rescued
          humanRig.torso.rotation.z = 0;
          humanRig.leftArm.rotation.z = -0.4;
          humanRig.rightArm.rotation.z = 0.4;
          humanRig.splashRing.scale.setScalar(0.95);
        }
      }

      // Update Geolocation uncertainty circle
      if (estPos && uncRad) {
        geoMarkerGroup.visible = true;
        geoMarkerGroup.position.set(
          estPos.x,
          waterSurfaceYAt(estPos.x, estPos.z, sim.scenario, floodRise),
          estPos.z
        );
        uncertaintyRing.scale.setScalar(uncRad);
        uncertaintyFill.scale.setScalar(uncRad);
      } else {
        geoMarkerGroup.visible = false;
      }

      // Update USV planned path polyline
      if (usvPath.length >= 2) {
        const count = Math.min(maxRoutePts, usvPath.length);
        const rAttr = routeGeo.attributes.position as THREE.BufferAttribute;
        for (let i = 0; i < count; i++) {
          const pathSurfY = waterSurfaceYAt(usvPath[i].x, usvPath[i].z, sim.scenario, floodRise);
          rAttr.setXYZ(i, usvPath[i].x, pathSurfY + 0.25, usvPath[i].z);
        }
        rAttr.needsUpdate = true;
        routeGeo.setDrawRange(0, count);
        routeLine.visible = true;
      } else {
        routeLine.visible = false;
      }

      // Smooth damped camera preset transitions
      const preset = presetRef.current;
      if (
        transitionActiveRef.current ||
        preset === 'drone_chase' ||
        preset === 'usv_chase' ||
        preset === 'follow_vehicle' ||
        preset === 'target_focus'
      ) {
        if (preset === 'overview') {
          if (mountScenario.id === 'coastal_island_surge') {
            _camGoal.set(530, 52, 165);
            _targetGoal.set(920, 6, 10);
          } else {
            _camGoal.set(64, 24, 68);
            _targetGoal.set(-45, 13, -2);
          }
        } else if (preset === 'basin_macro') {
          _camGoal.set(3650, 2250, 140);
          _targetGoal.set(-3750, 1150, 0);
        } else if (preset === 'mountain_peak') {
          _camGoal.set(1150, 2280, 720);
          _targetGoal.set(-4650, 1750, -120);
        } else if (preset === 'lake_tributaries') {
          _camGoal.set(-1050, 1180, 320);
          _targetGoal.set(lakeInfo.centerX - 650, lakeInfo.surfaceY + 140, lakeInfo.centerZ);
        } else if (preset === 'dam_landslide') {
          _camGoal.set(damInfo.x + 225, damInfo.crestY + 34, damInfo.z + 105);
          _targetGoal.set(damInfo.x + 12, damInfo.crestY - 26, damInfo.z);
        } else if (preset === 'dam_crest') {
          _camGoal.set(damInfo.x - 16, damInfo.crestY + 24, damInfo.z - 125);
          _targetGoal.set(damInfo.x + 12, damInfo.crestY + 6, damInfo.z + 55);
        } else if (preset === 'dam_sluice') {
          _camGoal.set(damInfo.x + 145, damInfo.baseBedY + 26, damInfo.z + 65);
          _targetGoal.set(damInfo.x + 32, damInfo.baseBedY + 22, damInfo.z);
        } else if (preset === 'dam_upstream') {
          _camGoal.set(damInfo.x - 150, damInfo.crestY + 48, damInfo.z + 40);
          _targetGoal.set(damInfo.x - 420, damInfo.crestY - 12, damInfo.z);
        } else if (preset === 'ocean_delta') {
          _camGoal.set(confluencePt.coastX - 540, 280, confluencePt.z + 680);
          _targetGoal.set(confluencePt.coastX + 260, -8, confluencePt.z);
        } else if (preset === 'river_ponds') {
          // Scenic camera angle overlooking the widened SAR river corridor & green banks
          _camGoal.set(-58, 56, 128);
          _targetGoal.set(-10, 0.5, 0);
        } else if (preset === 'coastal_resort') {
          const ca = urbanAndCoastSystem.plan.coastAnchors.northBeach;
          _camGoal.set(ca.x - 165, 68, ca.z + 185);
          _targetGoal.set(ca.x + 15, 3, ca.z - 25);
        } else if (preset === 'foothill_city') {
          const fc = urbanAndCoastSystem.plan.coastAnchors.foothillNorthCenter;
          const bc = urbanAndCoastSystem.plan.coastAnchors.bridgeCenter;
          _camGoal.set(fc.x - 240, 145, fc.z + 240);
          _targetGoal.set((fc.x + bc.x) * 0.5 + 30, 22, (fc.z + bc.z) * 0.48);
        } else if (preset === 'street_level') {
          const a = urbanCamAnchors.streetLevel;
          _camGoal.set(a.posX, a.posY, a.posZ);
          _targetGoal.set(a.targetX, a.targetY, a.targetZ);
        } else if (preset === 'bridge_view') {
          const a = urbanCamAnchors.bridgeView;
          _camGoal.set(a.posX, a.posY, a.posZ);
          _targetGoal.set(a.targetX, a.targetY, a.targetZ);
        } else if (preset === 'voxel_cave') {
          const cv = voxelCaveSystem.volume;
          _camGoal.set(cv.centerX + 82, cv.originY + 34, cv.centerZ + 78);
          _targetGoal.set(cv.centerX, cv.originY + 12, cv.centerZ);
        } else if (preset === 'follow_vehicle') {
          const vehs = ambientWorldLife.vehicles;
          if (vehs.length > 0) {
            const idx =
              ((trackedVehicleIndexRef.current % vehs.length) + vehs.length) % vehs.length;
            const v = vehs[idx];
            const fx = Math.cos(v.headingRad);
            const fz = Math.sin(v.headingRad);
            const camX = v.x - fx * 17;
            const camZ = v.z - fz * 17;
            const groundBelow = macroTerrainHeightAt(camX, camZ, mountScenario);
            const camY = Math.max(v.y + 6.8, groundBelow + 4.8);
            _camGoal.set(camX, camY, camZ);
            _targetGoal.set(v.x + fx * 10, v.y + 1.4, v.z + fz * 10);
          } else {
            const a = urbanCamAnchors.streetLevel;
            _camGoal.set(a.posX, a.posY, a.posZ);
            _targetGoal.set(a.targetX, a.targetY, a.targetZ);
          }
        } else if (preset === 'custom_point' && customPointRef.current) {
          const cx = customPointRef.current.x;
          const cz = customPointRef.current.z;
          const gy = Math.max(0, macroTerrainHeightAt(cx, cz, mountScenario));
          const distOff = Math.max(140, Math.min(1250, gy * 0.42 + 130));
          _targetGoal.set(cx, gy + 15, cz);
          _camGoal.set(cx + distOff * 0.85, gy + distOff * 0.55 + 45, cz + distOff * 0.85);
        } else if (preset === 'drone_chase') {
          _camGoal.set(smoothDronePos.x - 14, smoothDronePos.y + 9, smoothDronePos.z + 14);
          _targetGoal.set(smoothDronePos.x + 6, Math.max(0, smoothDronePos.y - 12), smoothDronePos.z);
        } else if (preset === 'usv_chase') {
          _camGoal.set(smoothUsvX - 11, smoothUsvY + 7.8, smoothUsvZ + 11);
          _targetGoal.set(smoothUsvX + 4, smoothUsvY + 0.9, smoothUsvZ);
        } else if (preset === 'target_focus') {
          const tx = estPos ? estPos.x : smoothHumanX;
          const tz = estPos ? estPos.z : smoothHumanZ;
          const ty = waterSurfaceYAt(tx, tz, sim.scenario, floodRise);
          _camGoal.set(tx - 9, ty + 10, tz + 12);
          _targetGoal.set(tx, ty + 0.4, tz);
        } else if (preset === 'tactical_top') {
          const midX = sim.human.present ? (smoothUsvX + smoothHumanX) * 0.5 : smoothUsvX;
          const midZ = sim.human.present ? (smoothUsvZ + smoothHumanZ) * 0.5 : smoothUsvZ;
          const actorSpan = sim.human.present
            ? Math.hypot(smoothHumanX - smoothUsvX, smoothHumanZ - smoothUsvZ)
            : 40;
          const topAlt = Math.max(88, Math.min(900, actorSpan * 1.15 + 50));
          _camGoal.set(midX, topAlt, midZ + 8);
          _targetGoal.set(midX, 0, midZ);
        }

        if (camera.position.distanceTo(_camGoal) > 400 || (isSoftwareGl && camera.position.distanceTo(_camGoal) > 120)) {
          camera.position.copy(_camGoal);
          controls.target.copy(_targetGoal);
        } else {
          const k = isSoftwareGl ? 14 : 4.2;
          const alpha = 1 - Math.exp(-k * Math.min(0.1, dt));
          camera.position.lerp(_camGoal, alpha);
          controls.target.lerp(_targetGoal, alpha);
        }

        if (
          preset === 'overview' ||
          preset === 'basin_macro' ||
          preset === 'mountain_peak' ||
          preset === 'lake_tributaries' ||
          preset === 'dam_landslide' ||
          preset === 'dam_crest' ||
          preset === 'dam_sluice' ||
          preset === 'dam_upstream' ||
          preset === 'ocean_delta' ||
          preset === 'river_ponds' ||
          preset === 'coastal_resort' ||
          preset === 'foothill_city' ||
          preset === 'street_level' ||
          preset === 'bridge_view' ||
          preset === 'voxel_cave' ||
          preset === 'custom_point' ||
          preset === 'tactical_top'
        ) {
          if (camera.position.distanceTo(_camGoal) < 0.8) {
            transitionActiveRef.current = false;
          }
        }
      }

      if (keysPressed.size > 0) {
        const panSpd = 4.2;
        const forward = new THREE.Vector3();
        camera.getWorldDirection(forward);
        forward.y = 0;
        forward.normalize();
        const right = new THREE.Vector3();
        right.crossVectors(forward, camera.up).normalize();

        if (keysPressed.has('w') || keysPressed.has('arrowup')) {
          controls.target.addScaledVector(forward, panSpd);
          camera.position.addScaledVector(forward, panSpd);
        }
        if (keysPressed.has('s') || keysPressed.has('arrowdown')) {
          controls.target.addScaledVector(forward, -panSpd);
          camera.position.addScaledVector(forward, -panSpd);
        }
        if (keysPressed.has('a') || keysPressed.has('arrowleft')) {
          controls.target.addScaledVector(right, -panSpd);
          camera.position.addScaledVector(right, -panSpd);
        }
        if (keysPressed.has('d') || keysPressed.has('arrowright')) {
          controls.target.addScaledVector(right, panSpd);
          camera.position.addScaledVector(right, panSpd);
        }
        transitionActiveRef.current = false;
      }

      controls.update();
      const windAngleRad =
        mountScenario.id === 'mountain_flash'
          ? 0.62
          : mountScenario.id === 'urban_flood'
            ? -0.85
            : mountScenario.id === 'coastal_island_surge'
              ? 0.42
              : 0.72;
      natureSystem.update(elapsed, sim.config.windSpeedMps, camera, windAngleRad);
      polyhavenNature.update(camera, elapsed, sim.config.windSpeedMps, windAngleRad);
    }

    function renderOnboardFeeds() {
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      const droneCanvas = droneCamCanvasRef.current;
      const usvCanvas = usvCamCanvasRef.current;
      if (!droneCanvas && !usvCanvas) return;

      const sim = simStateRef.current;
      const rf = replayFrameRef.current;
      const dpr = renderer.getPixelRatio();
      const vpW = container ? container.clientWidth || window.innerWidth : window.innerWidth;
      const vpH = container ? container.clientHeight || window.innerHeight : window.innerHeight;
      const feedW = 288;
      const feedH = 162;
      if (vpW < feedW || vpH < feedH) return;

      const humanPos = {
        x: rf ? rf.humanX : sim.human.x,
        y: rf ? rf.humanY : sim.human.y,
        z: rf ? rf.humanZ : sim.human.z,
        present: sim.human.present,
      };
      const trackLabel = sim.perception.trackId
        ? `${sim.perception.trackId} ${Math.round((rf ? rf.confidence : sim.perception.confidence) * 100)}%`
        : null;

      windVectorSystem.setOnboardCameraMode(true);
      const prevShadowAuto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.setScissorTest(true);
      renderer.setViewport(0, vpH - feedH, feedW, feedH);
      renderer.setScissor(0, vpH - feedH, feedW, feedH);

      try {
        if (droneCanvas && !isRendererContextLost(renderer)) {
          const dPos = rf ? rf.dronePos : sim.drone.position;
          const dHead = rf ? rf.droneHeading : sim.drone.headingRad;
          const gYaw = rf ? rf.droneGimbalYawRad : sim.drone.gimbalYawRad;
          const gPitch = rf ? rf.droneGimbalPitchRad : sim.drone.gimbalPitchRad;
          const yaw = dHead + gYaw;

          _onboardPos.set(
            dPos.x + Math.cos(dHead) * 0.45,
            dPos.y - 0.35,
            dPos.z + Math.sin(dHead) * 0.45
          );
          const horiz = Math.cos(gPitch);
          _onboardLook.set(
            _onboardPos.x + Math.cos(yaw) * horiz * 14,
            _onboardPos.y + Math.sin(gPitch) * 14,
            _onboardPos.z + Math.sin(yaw) * horiz * 14
          );
          droneCamera.position.copy(_onboardPos);
          droneCamera.lookAt(_onboardLook);
          droneCamera.updateMatrixWorld();

          droneRig.group.visible = false;
          renderer.render(scene, droneCamera);
          droneRig.group.visible = true;

          const ctx = droneCanvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(
              renderer.domElement,
              0,
              0,
              Math.round(feedW * dpr),
              Math.round(feedH * dpr),
              0,
              0,
              feedW,
              feedH
            );
            renderOnboardOverlay(
              ctx,
              feedW,
              feedH,
              droneCamThermalRef.current,
              droneCamera,
              humanPos,
              trackLabel,
              '#22d3ee'
            );
          }
        }

        if (usvCanvas && !isRendererContextLost(renderer)) {
          const ux = rf ? rf.usvX : sim.usv.x;
          const uz = rf ? rf.usvZ : sim.usv.z;
          const uHead = rf ? rf.usvHeading : sim.usv.headingRad;
          const feedFloodRise = sim.landslide.floodWaterRiseM ?? 0;
          const usvFeedWaterY = waterSurfaceYAt(ux, uz, sim.scenario, feedFloodRise);

          _onboardPos.set(
            ux + Math.cos(uHead) * 1.35,
            usvFeedWaterY + 1.95,
            uz + Math.sin(uHead) * 1.35
          );
          _onboardLook.set(
            _onboardPos.x + Math.cos(uHead) * 18,
            usvFeedWaterY + 0.65,
            _onboardPos.z + Math.sin(uHead) * 18
          );
          usvCamera.position.copy(_onboardPos);
          usvCamera.lookAt(_onboardLook);
          usvCamera.updateMatrixWorld();

          usvRig.group.visible = false;
          renderer.render(scene, usvCamera);
          usvRig.group.visible = true;

          const ctx = usvCanvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            ctx.drawImage(
              renderer.domElement,
              0,
              0,
              Math.round(feedW * dpr),
              Math.round(feedH * dpr),
              0,
              0,
              feedW,
              feedH
            );
            renderOnboardOverlay(
              ctx,
              feedW,
              feedH,
              usvCamThermalRef.current,
              usvCamera,
              humanPos,
              trackLabel,
              '#fb923c'
            );
          }
        }
      } finally {
        renderer.shadowMap.autoUpdate = prevShadowAuto;
        renderer.setScissorTest(false);
        renderer.setViewport(0, 0, vpW, vpH);
        windVectorSystem.setOnboardCameraMode(false);
      }
    }

    let emaFrameMs = 16.7;
    let maxNativeDpr = isSoftwareGl
      ? 1
      : Math.min(window.devicePixelRatio, activeResolvedQuality.pixelRatioCap);
    let currentAdaptiveDpr = maxNativeDpr;
    let lastQualityTuneMs = 0;

    applyQualityRef.current = (nextPreset: GraphicsQualityPreset) => {
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      activeResolvedQuality = resolveGraphicsQuality(nextPreset, isSoftwareGl);
      resolvedQualityRef.current = activeResolvedQuality;

      renderer.shadowMap.enabled = activeResolvedQuality.shadowsEnabled;
      maxNativeDpr = isSoftwareGl
        ? 1
        : Math.min(window.devicePixelRatio, activeResolvedQuality.pixelRatioCap);
      currentAdaptiveDpr = maxNativeDpr;
      renderer.setPixelRatio(currentAdaptiveDpr);

      const curW = container.clientWidth || window.innerWidth;
      const curH = container.clientHeight || window.innerHeight;
      pbrSuite.setAnisotropy(Math.min(maxAnisotropy, activeResolvedQuality.maxAnisotropyCap));
      csmController.configure(activeResolvedQuality);
      csmController.updateSun(_weatherSunDir, lastSunColorHex, sunLight.intensity);
      postProcessController.configure(activeResolvedQuality);
      postProcessController.resize(curW, curH, renderer.getPixelRatio());
      waterSystem.resize(curW, curH);
    };

    function tick() {
      frameId = 0;
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;

      if (!hasPreCompiled && !isSoftwareGl) {
        hasPreCompiled = true;
        renderer.compile(scene, camera);
        if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      }

      const nowMs = performance.now();
      const rawDtMs = nowMs - lastMs;
      const dt = Math.min(0.1, Math.max(0.001, rawDtMs / 1000));
      const elapsed = (nowMs - startMs) / 1000;
      lastMs = nowMs;
      swTickCounter += 1;

      if (!isSoftwareGl && rawDtMs > 1 && rawDtMs < 200) {
        emaFrameMs = emaFrameMs * 0.92 + rawDtMs * 0.08;
        if (nowMs - lastQualityTuneMs > 1500) {
          let nextDpr = currentAdaptiveDpr;
          if (emaFrameMs > 30 && currentAdaptiveDpr > 1.0) {
            nextDpr = Math.max(1.0, Number((currentAdaptiveDpr - 0.25).toFixed(2)));
          } else if (emaFrameMs < 18 && currentAdaptiveDpr < maxNativeDpr) {
            nextDpr = Math.min(maxNativeDpr, Number((currentAdaptiveDpr + 0.25).toFixed(2)));
          }
          if (nextDpr !== currentAdaptiveDpr) {
            currentAdaptiveDpr = nextDpr;
            renderer.setPixelRatio(currentAdaptiveDpr);
            const rw = container?.clientWidth || window.innerWidth;
            const rh = container?.clientHeight || window.innerHeight;
            postProcessController.resize(rw, rh, currentAdaptiveDpr);
            lastQualityTuneMs = nowMs;
          }
        }
        // Throttle shadow map rebuilds gently when frame times stay heavy
        renderer.shadowMap.autoUpdate =
          activeResolvedQuality.shadowsEnabled && (emaFrameMs < 28 || swTickCounter % 2 === 0);
      }

      syncSceneFromSimulation(dt, elapsed);
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;

      waterSystem.setRefractionEnabled(false);
      if (!isSoftwareGl || swTickCounter % 5 === 2) {
        renderOnboardFeeds();
        if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      }
      const nearSarValley =
        resolvedQualityRef.current.refractionEnabled &&
        !isSoftwareGl &&
        camera.position.lengthSq() < 340 * 340;
      if (nearSarValley) {
        natureSystem.setRefractionPass(true);
        polyhavenNature.setRefractionPass(true);
        waterSystem.renderRefraction(renderer, scene, camera, waterMesh);
        natureSystem.setRefractionPass(false);
        polyhavenNature.setRefractionPass(false);
        if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      }
      csmController.update();
      postProcessController.render(Boolean(perfHandleRef.current?.isActive()));
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;

      if (perfHandleRef.current?.isActive()) {
        perfHandleRef.current.recordFrame(
          nowMs,
          rawDtMs,
          renderer,
          simStateRef.current.scenario.id
        );
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    // Defer first render out of mount effect so React StrictMode double-mount cleanup cancels cleanly
    if (isSoftwareGl) {
      frameId = window.setTimeout(tick, 80);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      detachContextHandlers();
      renderer.domElement.removeEventListener('pointerdown', onPointerRipple);
      renderer.domElement.removeEventListener('pointermove', onPointerRipple);
      renderer.domElement.removeEventListener('pointerup', onPointerRoadPick);
      renderer.domElement.removeEventListener('dblclick', onCanvasDblClick);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      controls.removeEventListener('start', onControlStart);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('wheel', onWheel);
      controls.dispose();
      skyDome.dispose();
      rainSystem.dispose();
      rescueLights.dispose();
      soundscape.dispose();
      if (soundscapeRef.current === soundscape) soundscapeRef.current = null;
      terrainMesh.geometry.dispose();
      (terrainMesh.material as THREE.Material).dispose();
      soilMaps.dispose();
      natureSystem.dispose();
      polyhavenNature.dispose();
      urbanAndCoastSystem.dispose();
      landslideSystem.dispose();
      voxelCaveSystem.dispose();
      vfxSystem.dispose();
      damSystem.dispose();
      for (const grp of obstacleRegistry.values()) {
        disposeObjectGroup(grp);
      }
      obstacleRegistry.clear();
      for (const rig of queuedHumanRegistry.values()) {
        disposeObjectGroup(rig.group);
      }
      queuedHumanRegistry.clear();
      watershedWater.dispose();
      buoyHullGeo.dispose();
      buoyHullMat.dispose();
      buoyMastGeo.dispose();
      buoyMastMat.dispose();
      buoyBeaconGeo.dispose();
      buoyBeaconMat.dispose();
      arcGeo.dispose();
      arcMat.dispose();
      waterSystem.dispose();
      waterGeo.dispose();
      oceanSystem.dispose();
      windVectorSystem.dispose();
      applyQualityRef.current = null;
      postProcessController.dispose();
      postProcessControllerRef.current = null;
      csmController.dispose();
      csmControllerRef.current = null;
      pbrSuite.dispose();
      pbrSuiteRef.current = null;
      clearCustomUsvSlot();
      clearCustomDroneSlot();
      syncCustomUsvModelRef.current = null;
      syncCustomDroneModelRef.current = null;
      usvHullGroupRef.current = null;
      customUsvSlotRef.current = null;
      shadowTex.dispose();
      for (const entry of initialRegistry.values()) {
        disposeThreeObject(entry.group);
      }
      initialRegistry.clear();
      if (customDamGroupRef.current) {
        disposeThreeObject(customDamGroupRef.current);
        customDamGroupRef.current = null;
      }
      clearFoundationPatchesGroup(foundationPatchesGroupRef.current);
      foundationPatchesGroupRef.current = null;
      soilMapsRef.current = null;
      watershedWaterRef.current = null;
      damSystemRef.current = null;
      defaultDamGroupRef.current = null;
      placedModelsGroupRef.current = null;
      terrainMeshRef.current = null;
      sceneRef.current = null;
      envTarget.dispose();
      renderer.dispose();
      renderer.domElement.width = 1;
      renderer.domElement.height = 1;
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [
    scenario.id,
    simStateRef,
    sweSnapshotRef,
    droneCamCanvasRef,
    usvCamCanvasRef,
    droneCamThermalRef,
    usvCamThermalRef,
  ]);

  const activeCustomUsv = placedModels.find((p) => p.replaceUsv);
  const t = UI_STRINGS[uiLang];

  return (
    <div className="fixed inset-0 w-screen h-screen overflow-hidden bg-[#07090E]">
      <div
        ref={mountRef}
        data-testid="digital-twin-viewport"
        data-placed-models={placedModels.length}
        data-wind-vectors={showWindVectors ? 'on' : 'off'}
        data-weather={weatherPreset}
        data-tool={interactionTool}
        data-quality={graphicsQuality}
        data-usv-model={activeCustomUsv ? activeCustomUsv.modelName : 'default'}
        className={`w-full h-full ${interactionTool !== 'view' ? 'cursor-crosshair' : ''}`}
      />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#07090E]/90 text-slate-200 z-50">
          <div className="border border-cyan-500/40 bg-[#0B1322] px-6 py-4 rounded-lg text-center">
            <p className="text-sm font-medium text-cyan-300">{t.contextPaused}</p>
            <p className="text-xs text-slate-400 mt-1">{t.contextRestoring}</p>
          </div>
        </div>
      )}
      <PerfMonitorOverlay
        enabled={perfEnabled}
        initialScenario={scenario.id}
        handleRef={perfHandleRef}
        testId="perf-overlay"
      />
    </div>
  );
}
