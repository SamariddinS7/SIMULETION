'use client';

import React, { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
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
  buildAtmosphericSkyDome,
  buildMacroRiverGeometry,
  buildMacroTerrainMesh,
  buildSpectralOceanSystem,
  buildWatershedLakeAndStreamsSystem,
} from '@/lib/three/terrainAndOcean';
import { RealisticWaterSystem } from '@/lib/three/waterSystem';
import { createLandslideSystem } from '@/lib/three/landslideSystem';
import { buildGlacialLakeDamSystem } from '@/lib/three/damSystem';
import {
  findHighestMacroPeak,
  getGlacialDamInfo,
  getMacroTerrainGrid,
  getMountainLakeInfo,
  getRiverConfluencePoint,
  macroTerrainHeightAt,
  MOUNTAIN_LAKE_SURFACE_Y,
  sampleHydrologyWaterAt,
  sampleWindField,
  upperRiverSurfaceY,
} from '@/lib/sim/hydrology';
import {
  applyFoundationsToTerrainMesh,
  buildFoundationPatchMesh,
  extractBottomFootprintMask,
  ModelFootprint,
} from '@/lib/models/terrainFoundation';
import {
  ReplayFrame,
  ScenarioDefinition,
  SimulationState,
} from '@/lib/sim/types';
import { HydraulicInputParams, HydraulicTelemetry } from '@/lib/dam/physics';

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
  customDamUrl?: string | null;
  placedModels?: PlacedModelInstance[];
  onInvalidPlacedModel?: (instanceId: string) => void;
  showWindVectors?: boolean;
}

// Module-scope scratch vectors to guarantee zero GC inside the render loop
const _camGoal = new THREE.Vector3();
const _targetGoal = new THREE.Vector3();
const _onboardPos = new THREE.Vector3();
const _onboardLook = new THREE.Vector3();
const _projVec = new THREE.Vector3();
const _raycaster = new THREE.Raycaster();
const _pointerNdc = new THREE.Vector2();
const _waterPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _waterHit = new THREE.Vector3();
const _activeObsIds = new Set<string>();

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
  customDamUrl,
  placedModels = [],
  onInvalidPlacedModel,
  showWindVectors = true,
}: TwinViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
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

  useEffect(() => {
    showWindVectorsRef.current = showWindVectors;
  }, [showWindVectors]);

  useEffect(() => {
    onInvalidPlacedModelRef.current = onInvalidPlacedModel;
  }, [onInvalidPlacedModel]);

  useEffect(() => {
    customDamUrlRef.current = customDamUrl ?? null;
  }, [customDamUrl]);

  useEffect(() => {
    placedModelsRef.current = placedModels;
  }, [placedModels]);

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
            patchGroup.add(
              buildFoundationPatchMesh(fp, scenarioDef, soilMapsRef.current ?? undefined)
            );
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

    // Software WebGL detection per threejs skill
    const isSoftwareGl = (() => {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: isSoftwareGl,
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.shadowMap.enabled = !isSoftwareGl;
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
    renderer.setClearColor(horizonHex, 1);
    scene.background = new THREE.Color(horizonHex);
    scene.fog = new THREE.FogExp2(horizonHex, fogDensity);

    const skyDome = buildAtmosphericSkyDome(sunDir, horizonHex);
    scene.add(skyDome.mesh);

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
    controls.maxPolarAngle = Math.PI * 0.488;
    controls.minDistance = 8;
    controls.maxDistance = 16000;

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
    const soilMaps = createRealisticSoilTextures(
      mountScenario.terrainColorHex,
      maxAnisotropy
    );
    soilMapsRef.current = soilMaps;
    const terrainMesh = buildMacroTerrainMesh(mountScenario, soilMaps);
    const macroGrid = getMacroTerrainGrid(mountScenario);
    terrainMesh.userData.baseHeights = Float32Array.from(macroGrid.heights);
    terrainMesh.userData.grid = macroGrid;
    terrainMeshRef.current = terrainMesh;
    scene.add(terrainMesh);

    const rescueStation = buildRescueStation(mountScenario);
    scene.add(rescueStation);

    const natureSystem = buildRealisticNatureEcosystem(mountScenario, maxAnisotropy);
    scene.add(natureSystem.group);

    const polyhavenNature = createPolyhavenNatureSystem(
      mountScenario,
      maxAnisotropy,
      isSoftwareGl
    );
    scene.add(polyhavenNature.group);

    // 3D Landslide boulders, uprooted trunks, dust cloud & flood bore wave
    const landslideSystem = createLandslideSystem(mountScenario, maxAnisotropy);
    scene.add(landslideSystem.group);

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
                foundationPatchesGroupRef.current.add(
                  buildFoundationPatchMesh(fp, mountScenario, soilMapsRef.current ?? undefined)
                );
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

    const onPointerRipple = (e: PointerEvent) => {
      if (e.type === 'pointermove' && e.buttons !== 1) return;
      const rect = renderer.domElement.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      _pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      _raycaster.setFromCamera(_pointerNdc, camera);
      if (_raycaster.ray.intersectPlane(_waterPlane, _waterHit)) {
        waterSystem.addDrop(
          _waterHit.x,
          _waterHit.z,
          e.type === 'pointerdown' ? 0.032 : 0.022,
          e.type === 'pointerdown' ? 0.038 : 0.016
        );
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerRipple);
    renderer.domElement.addEventListener('pointermove', onPointerRipple);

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
      const m = buildObstacleModel(obs);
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

    // Pre-compile shaders on GPU devices
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      const aspect = w / h;
      camera.aspect = aspect;
      camera.fov = aspect < 0.8 ? 64 : 50;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      waterSystem.resize(w, h);
    };
    onResize();
    window.addEventListener('resize', onResize);

    let frameId = 0;
    let disposed = false;
    const startMs = performance.now();
    let lastMs = startMs;
    let lastWakeDropElapsed = -1;
    let prevUsvX = mountScenario.usvStart.x;
    let prevUsvZ = mountScenario.usvStart.z;
    let prevHumanX = mountScenario.humanStart.x;
    let prevHumanZ = mountScenario.humanStart.z;
    let prevLandslidePhase = simStateRef.current.landslide.phase;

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

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) return;
        const status = sync ? gl.getSyncParameter(sync, gl.SYNC_STATUS) : gl.SIGNALED;
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 14);
        } else {
          if (sync) gl.deleteSync(sync);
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
          mesh = buildObstacleModel(obs);
          obstacleRegistry.set(obs.id, mesh);
          obstacleGroup.add(mesh);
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

      if (!isSoftwareGl || camera.position.x > -700) {
        waterSystem.step(
          renderer,
          elapsed,
          sim.effectiveCurrentSpeedMps,
          sim.effectiveTurbidity,
          sim.config.sunGlare,
          floodRise,
          dt
        );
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

      skyDome.update(elapsed);
      watershedWater.update(elapsed, sim.effectiveCurrentSpeedMps, floodRise, reservoirRiseM);
      damSystem.update(
        elapsed,
        sim.effectiveCurrentSpeedMps,
        combinedOvertop,
        damInputsRef.current?.sluiceGateOpenPct,
        damInputsRef.current?.spillwayGateOpenPct,
        damTelemetryRef.current?.sluiceJetVelocityMps
      );
      oceanSystem.update(elapsed, sim.config.windSpeedMps, sim.config.sunGlare);
      landslideSystem.update(sim.landslide, elapsed, sim.scenario);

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
          preset === 'custom_point' ||
          preset === 'tactical_top'
        ) {
          if (camera.position.distanceTo(_camGoal) < 0.8) {
            transitionActiveRef.current = false;
          }
        }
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
      renderer.setScissorTest(true);
      renderer.setViewport(0, vpH - feedH, feedW, feedH);
      renderer.setScissor(0, vpH - feedH, feedW, feedH);

      if (droneCanvas) {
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

      if (usvCanvas) {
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

      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, vpW, vpH);
      windVectorSystem.setOnboardCameraMode(false);
    }

    function tick() {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (nowMs - lastMs) / 1000));
      const elapsed = (nowMs - startMs) / 1000;
      lastMs = nowMs;
      swTickCounter += 1;
      syncSceneFromSimulation(dt, elapsed);
      waterSystem.setRefractionEnabled(false);
      if (!isSoftwareGl || swTickCounter % 5 === 2) {
        renderOnboardFeeds();
      }
      const nearSarValley = !isSoftwareGl && camera.position.length() < 340;
      if (nearSarValley) {
        natureSystem.setRefractionPass(true);
        polyhavenNature.setRefractionPass(true);
        waterSystem.renderRefraction(renderer, scene, camera, waterMesh);
        natureSystem.setRefractionPass(false);
        polyhavenNature.setRefractionPass(false);
      }
      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (isSoftwareGl) {
      frameId = window.setTimeout(tick, 80);
    } else {
      tick();
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      renderer.domElement.removeEventListener('pointerdown', onPointerRipple);
      renderer.domElement.removeEventListener('pointermove', onPointerRipple);
      controls.removeEventListener('start', onControlStart);
      window.removeEventListener('resize', onResize);
      controls.dispose();
      skyDome.dispose();
      terrainMesh.geometry.dispose();
      (terrainMesh.material as THREE.Material).dispose();
      soilMaps.dispose();
      natureSystem.dispose();
      polyhavenNature.dispose();
      landslideSystem.dispose();
      damSystem.dispose();
      for (const grp of obstacleRegistry.values()) {
        disposeObjectGroup(grp);
      }
      obstacleRegistry.clear();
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
    };
  }, [
    scenario.id,
    simStateRef,
    droneCamCanvasRef,
    usvCamCanvasRef,
    droneCamThermalRef,
    usvCamThermalRef,
  ]);

  const activeCustomUsv = placedModels.find((p) => p.replaceUsv);

  return (
    <div
      ref={mountRef}
      data-testid="digital-twin-viewport"
      data-placed-models={placedModels.length}
      data-wind-vectors={showWindVectors ? 'on' : 'off'}
      data-usv-model={activeCustomUsv ? activeCustomUsv.modelName : 'default'}
      className="fixed inset-0 w-screen h-screen overflow-hidden bg-[#07090E]"
    />
  );
}
