'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import PerfMonitorOverlay, {
  PerfMonitorHandle,
  usePerfModeEnabled,
} from '@/components/PerfMonitorOverlay';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  attachWebGLContextHandlers,
  detectSoftwareWebGL,
  isRendererContextLost,
} from '@/lib/three/webglUtils';
import { buildConcreteDam, DamSystem } from '@/lib/dam/damBuilder';
import { buildCanyonTerrain, CanyonTerrainSystem } from '@/lib/dam/terrainBuilder';
import { buildVegetationSystem, VegetationSystem } from '@/lib/dam/vegetationBuilder';
import { HydraulicInputParams, HydraulicTelemetry } from '@/lib/dam/physics';
import {
  ActiveComputeEngine,
  CANYON_DAM_GEOMETRY,
  DEFAULT_VISUALIZATION_FLAGS,
  HydroVisualizationFlags,
} from '@/lib/hydro/physics/PhysicsConfig';
import { HydroWaterSimulation, HydroSimulationSnapshot } from '@/lib/hydro/physics/WaterSimulation';
import { SolverWaterSurface } from '@/lib/hydro/water/WaterSurface';
import { applyUnderwaterCameraEffects } from '@/lib/hydro/water/UnderwaterEffects';
import {
  createCanyonBoatState,
  HydroBoatState,
  stepBoatWaterInteraction,
} from '@/lib/hydro/interactions/BoatWaterInteraction';
import {
  createCanyonHumanState,
  HydroHumanState,
  stepHumanWaterInteraction,
} from '@/lib/hydro/interactions/HumanWaterInteraction';
import { CanyonFsiActorsMesh } from '@/lib/hydro/interactions/CanyonFsiActorsMesh';
import { probeComputeCapabilities, selectComputeEngine } from '@/lib/hydro/gpu/GPUCapabilityDetector';
import { WebGLWaterSolver } from '@/lib/hydro/gpu/WebGLWaterSolver';
import { WebGPUWaterSolver } from '@/lib/hydro/gpu/WebGPUWaterSolver';
import type { WorkerInboundMessage, WorkerOutboundMessage } from '@/lib/hydro/workers/WorkerProtocol';
import { CameraPresetId } from './DamControlDock';

export type TerrainInteractionMode = 'orbit' | 'place_gauge' | 'place_transect';

interface DamSimulationViewportProps {
  telemetry: HydraulicTelemetry;
  inputs: HydraulicInputParams;
  activeCamera: CameraPresetId;
  onCameraSettled?: () => void;
  hydroSim?: HydroWaterSimulation;
  running?: boolean;
  speed?: number;
  vizFlags?: HydroVisualizationFlags;
  interactionMode?: TerrainInteractionMode;
  onStepSnapshot?: (
    snap: HydroSimulationSnapshot,
    fps: number,
    boat: HydroBoatState,
    human: HydroHumanState
  ) => void;
  onPlaceGauge?: (x: number, z: number) => void;
  onPlaceTransect?: (x1: number, z1: number, x2: number, z2: number) => void;
  onEngineResolved?: (engine: ActiveComputeEngine, warning: string | null) => void;
  canvasRefOut?: React.MutableRefObject<HTMLCanvasElement | null>;
  stepTriggerToken?: number;
}

const CAMERA_POSITIONS: Record<
  CameraPresetId,
  { pos: [number, number, number]; target: [number, number, number] }
> = {
  overview: {
    pos: [14, 158, 205],
    target: [0, 42, 8],
  },
  crest: {
    pos: [-55, 86, 4],
    target: [40, 80, -2],
  },
  sluice: {
    pos: [18, 28, 78],
    target: [0, 22, 28],
  },
  upstream: {
    pos: [0, 110, -100],
    target: [0, 40, -340],
  },
  cross_section: {
    pos: [175, 68, 0],
    target: [0, 48, 0],
  },
  underwater: {
    pos: [6, 13.5, 95],
    target: [0, 16, 45],
  },
};

export default function DamSimulationViewport({
  telemetry,
  inputs,
  activeCamera,
  hydroSim,
  running = true,
  speed = 1,
  vizFlags = DEFAULT_VISUALIZATION_FLAGS,
  interactionMode = 'orbit',
  onStepSnapshot,
  onPlaceGauge,
  onPlaceTransect,
  onEngineResolved,
  canvasRefOut,
  stepTriggerToken = 0,
}: DamSimulationViewportProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);
  const perfEnabled = usePerfModeEnabled();
  const perfHandleRef = useRef<PerfMonitorHandle | null>(null);

  const [fallbackSim] = useState<HydroWaterSimulation | null>(() =>
    hydroSim
      ? null
      : new HydroWaterSimulation({
          initialPoolElevationM: telemetry.waterElevationM || 66.0,
          tributaryInflowM3s: inputs.tributaryInflowM3s || 140.0,
        })
  );

  const activeSimRef = useRef<HydroWaterSimulation>(hydroSim ?? fallbackSim!);
  useEffect(() => {
    if (hydroSim) activeSimRef.current = hydroSim;
  }, [hydroSim]);

  const runningRef = useRef<boolean>(running);
  const speedRef = useRef<number>(speed);
  const activeCameraRef = useRef<CameraPresetId>(activeCamera);
  const vizFlagsRef = useRef<HydroVisualizationFlags>(vizFlags);
  const interactionModeRef = useRef<TerrainInteractionMode>(interactionMode);
  const stepTriggerTokenRef = useRef<number>(stepTriggerToken);
  const pendingSingleStepRef = useRef<number>(stepTriggerToken);
  const canvasRefOutRef = useRef(canvasRefOut);
  const callbacksRef = useRef({
    onStepSnapshot,
    onPlaceGauge,
    onPlaceTransect,
    onEngineResolved,
  });

  useEffect(() => {
    runningRef.current = running;
  }, [running]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    activeCameraRef.current = activeCamera;
  }, [activeCamera]);
  useEffect(() => {
    vizFlagsRef.current = vizFlags;
  }, [vizFlags]);
  useEffect(() => {
    interactionModeRef.current = interactionMode;
  }, [interactionMode]);
  useEffect(() => {
    stepTriggerTokenRef.current = stepTriggerToken;
  }, [stepTriggerToken]);
  useEffect(() => {
    canvasRefOutRef.current = canvasRefOut;
  }, [canvasRefOut]);
  useEffect(() => {
    callbacksRef.current = {
      onStepSnapshot,
      onPlaceGauge,
      onPlaceTransect,
      onEngineResolved,
    };
  }, [onStepSnapshot, onPlaceGauge, onPlaceTransect, onEngineResolved]);

  useEffect(() => {
    if (hydroSim) return;
    const sim = activeSimRef.current;
    sim.setTributaryInflow(inputs.tributaryInflowM3s);
    sim.updateEnvironment({ rainfallMmH: inputs.rainIntensityMmH });
    sim.setAllGatesOpeningTarget(inputs.spillwayGateOpenPct, 'spillway_radial');
    sim.setGateOpeningTarget('sluice_center', inputs.sluiceGateOpenPct);
  }, [hydroSim, inputs]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const scene = new THREE.Scene();
    const horizonHex = 0x82a9cf;
    const baseFogDensity = 0.0016;
    scene.background = new THREE.Color(horizonHex);
    scene.fog = new THREE.FogExp2(horizonHex, baseFogDensity);

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: isSoftwareGl,
        alpha: false,
      });
    } catch (err) {
      console.warn('WebGLRenderer initialization failed:', err);
      queueMicrotask(() => setContextLost(true));
      return;
    }
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.appendChild(renderer.domElement);
    if (canvasRefOutRef.current) canvasRefOutRef.current.current = renderer.domElement;

    const pmremGen = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGen.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGen.dispose();

    const initPreset = CAMERA_POSITIONS[activeCameraRef.current] ?? CAMERA_POSITIONS.overview;
    const camera = new THREE.PerspectiveCamera(44, width / height, 0.5, 2200);
    camera.position.set(...initPreset.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.05;
    controls.target.set(...initPreset.target);
    controls.maxPolarAngle = Math.PI * 0.54;
    controls.minDistance = 8;
    controls.maxDistance = 1200;
    controls.enableZoom = false; // Custom zoom towards mouse cursor (registered after scene meshes)

    const desiredCamPos = new THREE.Vector3(...initPreset.pos);
    const desiredCamTarget = new THREE.Vector3(...initPreset.target);
    let cameraTransitioning = false;

    const sunLight = new THREE.DirectionalLight(0xfff5e6, 2.2);
    sunLight.position.set(160, 220, 110);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.bias = -0.0004;
    sunLight.shadow.normalBias = 0.03;
    const shadowD = 220;
    sunLight.shadow.camera.left = -shadowD;
    sunLight.shadow.camera.right = shadowD;
    sunLight.shadow.camera.top = shadowD;
    sunLight.shadow.camera.bottom = -shadowD;
    sunLight.shadow.camera.near = 20;
    sunLight.shadow.camera.far = 600;
    scene.add(sunLight);

    const hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x3d493a, 0.95);
    scene.add(hemiLight);

    const terrainSys: CanyonTerrainSystem = buildCanyonTerrain();
    scene.add(terrainSys.mesh);

    const damSys: DamSystem = buildConcreteDam(CANYON_DAM_GEOMETRY);
    scene.add(damSys.group);

    const vegSys: VegetationSystem = buildVegetationSystem();
    scene.add(vegSys.group);

    const sim0 = activeSimRef.current;
    const waterSurface = new SolverWaterSurface(
      sim0.state,
      sim0.config.qualityTier,
      horizonHex,
      baseFogDensity
    );
    scene.add(waterSurface.group);

    const fsiActors = new CanyonFsiActorsMesh();
    scene.add(fsiActors.group);

    let boatState = createCanyonBoatState();
    let humanState = createCanyonHumanState();

    let webglSolver: WebGLWaterSolver | null = null;
    let webgpuSolver: WebGPUWaterSolver | null = null;
    let workerSolver: Worker | null = null;
    let workerReady = false;
    let workerInFlight = false;
    let webgpuInFlight = false;
    let backendEpoch = 0;
    let gpuAccumElapsedS = 0;
    let gpuAccumSubsteps = 0;
    let gpuLastDt = 0;
    let gpuAccumWallMs = 0;
    let lastGpuReadbackS = 0;
    let lastStateResetRevision = sim0.stateResetRevision;
    let lastCommandRevision = sim0.commandRevision;
    let disposed = false;

    const disposeComputeBackends = () => {
      webglSolver?.dispose();
      webglSolver = null;
      webgpuSolver?.dispose();
      webgpuSolver = null;
      if (workerSolver) {
        workerSolver.terminate();
        workerSolver = null;
      }
      workerReady = false;
      workerInFlight = false;
      webgpuInFlight = false;
      gpuAccumElapsedS = 0;
      gpuAccumSubsteps = 0;
      gpuLastDt = 0;
      gpuAccumWallMs = 0;
      waterSurface.setGpuTextures(null, null);
    };

    const spawnWorkerEngine = (curSim: HydroWaterSimulation): boolean => {
      try {
        const w = new Worker(
          new URL('../lib/hydro/workers/WaterSolverWorker.ts', import.meta.url)
        );
        workerSolver = w;
        workerReady = false;
        workerInFlight = false;

        w.onmessage = (ev: MessageEvent<WorkerOutboundMessage>) => {
          if (disposed || workerSolver !== w) return;
          const msg = ev.data;
          if (msg.type === 'READY') {
            workerReady = true;
            workerInFlight = false;
            curSim.applyWorkerStepFields({
              snapshot: msg.snapshot,
              h: msg.h,
              u: msg.u,
              v: msg.v,
              foam: msg.foam,
            });
          } else if (msg.type === 'STEPPED') {
            workerInFlight = false;
            curSim.applyWorkerStepFields({
              snapshot: msg.snapshot,
              h: msg.h,
              u: msg.u,
              v: msg.v,
              foam: msg.foam,
              latestHistoryPoint: msg.latestHistoryPoint,
            });
          }
        };

        w.onerror = () => {
          if (disposed || workerSolver !== w) return;
          w.terminate();
          workerSolver = null;
          workerReady = false;
          workerInFlight = false;
          curSim.setActiveEngine('cpu-sync');
          callbacksRef.current.onEngineResolved?.(
            'cpu-sync',
            'Web Worker execution failed; fell back cleanly to synchronous CPU solver.'
          );
        };

        const initMsg: WorkerInboundMessage = {
          type: 'INIT',
          config: curSim.config,
          environment: curSim.environment,
          initialPoolElevationM: curSim.initialPoolElevationM,
          tributaryInflowM3s: curSim.tributaryInflowM3s,
        };
        w.postMessage(initMsg);
        const syncMsg: WorkerInboundMessage = {
          type: 'SYNC_ALL_PARAMS',
          config: curSim.config,
          environment: curSim.environment,
          tributaryInflowM3s: curSim.tributaryInflowM3s,
          gates: curSim.gates.map((g) => ({
            id: g.id,
            targetOpeningPct: g.targetOpeningPct,
            speedPctPerSec: g.speedPctPerSec,
          })),
        };
        w.postMessage(syncMsg);
        return true;
      } catch {
        workerSolver = null;
        return false;
      }
    };

    const initComputeBackend = async () => {
      const myEpoch = ++backendEpoch;
      disposeComputeBackends();

      const caps = await probeComputeCapabilities();
      if (disposed || myEpoch !== backendEpoch) return;
      const curSim = activeSimRef.current;
      const selection = selectComputeEngine(
        curSim.config.enginePreference,
        curSim.config.qualityTier,
        caps
      );
      lastStateResetRevision = curSim.stateResetRevision;
      lastCommandRevision = curSim.commandRevision;

      let resolved = selection.activeEngine;
      let warning = selection.performanceWarning || selection.fallbackReason;

      if (resolved === 'webgl2') {
        if (!isRendererContextLost(renderer)) {
          webglSolver = new WebGLWaterSolver(renderer, curSim.state.spec.nx, curSim.state.spec.nz);
          webglSolver.uploadFromCPUState(curSim.state);
          waterSurface.setGpuTextures(
            webglSolver.getHeightFieldTexture(),
            webglSolver.getBedTexture(),
            curSim.state
          );
        } else {
          resolved = 'cpu-sync';
        }
      } else if (resolved === 'webgpu') {
        const wgpu = new WebGPUWaterSolver(curSim.state.spec.nx, curSim.state.spec.nz);
        const ok = await wgpu.init();
        if (ok && !disposed && myEpoch === backendEpoch) {
          webgpuSolver = wgpu;
          wgpu.uploadFromCPUState(curSim.state);
        } else {
          wgpu.dispose();
          if (disposed || myEpoch !== backendEpoch) return;
          if (
            caps.hasWebGL2 &&
            (caps.hasFloatColorBuffer || caps.hasHalfFloatColorBuffer) &&
            !caps.isSoftwareRenderer
          ) {
            resolved = 'webgl2';
            webglSolver = new WebGLWaterSolver(renderer, curSim.state.spec.nx, curSim.state.spec.nz);
            webglSolver.uploadFromCPUState(curSim.state);
            waterSurface.setGpuTextures(
              webglSolver.getHeightFieldTexture(),
              webglSolver.getBedTexture(),
              curSim.state
            );
            warning = 'WebGPU initialization failed; fell back to WebGL2 ping-pong compute.';
          } else if (caps.hasWebWorkers && spawnWorkerEngine(curSim)) {
            resolved = 'cpu-worker';
            warning = 'WebGPU initialization failed; fell back to Double-Precision CPU Worker.';
          } else {
            resolved = 'cpu-sync';
            warning = 'WebGPU initialization failed; fell back cleanly to CPU solver.';
          }
        }
      } else if (resolved === 'cpu-worker') {
        if (!spawnWorkerEngine(curSim)) {
          resolved = 'cpu-sync';
          warning = 'Web Worker creation unavailable; running synchronous CPU solver.';
        }
      }

      if (!disposed && myEpoch === backendEpoch) {
        curSim.setActiveEngine(resolved);
        callbacksRef.current.onEngineResolved?.(resolved, warning);
      }
    };
    initComputeBackend().catch(() => {});

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let transectAnchor: { x: number; z: number } | null = null;

    const onPointerDown = (ev: PointerEvent) => {
      const mode = interactionModeRef.current;
      if (mode === 'orbit' || ev.button !== 0) return;

      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);
      const hits = raycaster.intersectObject(terrainSys.mesh, false);
      if (hits.length === 0) return;
      const pt = hits[0].point;

      if (mode === 'place_gauge') {
        callbacksRef.current.onPlaceGauge?.(pt.x, pt.z);
      } else if (mode === 'place_transect') {
        if (!transectAnchor) {
          transectAnchor = { x: pt.x, z: pt.z };
        } else {
          callbacksRef.current.onPlaceTransect?.(transectAnchor.x, transectAnchor.z, pt.x, pt.z);
          transectAnchor = null;
        }
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);

    const zoomPickTargets: THREE.Object3D[] = [terrainSys.mesh, damSys.group, waterSurface.group];
    const zoomUpAxis = new THREE.Vector3(0, 1, 0);
    const zoomFallbackPlane = new THREE.Plane();
    const zoomHit = new THREE.Vector3();
    const zoomCamToHit = new THREE.Vector3();
    const zoomTargetToHit = new THREE.Vector3();
    const zoomPlanePt = new THREE.Vector3();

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

      pointerNdc.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1
      );
      raycaster.setFromCamera(pointerNdc, camera);

      const intersects = raycaster.intersectObjects(zoomPickTargets, true);
      let hasHit = false;
      for (let i = 0; i < intersects.length; i++) {
        const hit = intersects[i];
        if (hit.distance >= 0.5 && isVisibleInHierarchy(hit.object)) {
          zoomHit.copy(hit.point);
          hasHit = true;
          break;
        }
      }

      if (!hasHit) {
        zoomFallbackPlane.setFromNormalAndCoplanarPoint(zoomUpAxis, controls.target);
        const maxFallbackDist = Math.max(curDist * 3.5, 1600);
        if (
          raycaster.ray.intersectPlane(zoomFallbackPlane, zoomPlanePt) &&
          zoomPlanePt.distanceTo(camera.position) <= maxFallbackDist
        ) {
          zoomHit.copy(zoomPlanePt);
        } else {
          zoomHit.copy(controls.target);
        }
      }

      zoomCamToHit.subVectors(camera.position, zoomHit).multiplyScalar(zoomFactor);
      zoomTargetToHit.subVectors(controls.target, zoomHit).multiplyScalar(zoomFactor);

      camera.position.copy(zoomHit).add(zoomCamToHit);
      controls.target.copy(zoomHit).add(zoomTargetToHit);
      cameraTransitioning = false;
      controls.update();
    };
    renderer.domElement.addEventListener('wheel', onWheel, { passive: false });

    let lastCamPreset = activeCameraRef.current;
    let lastEnginePref = sim0.config.enginePreference;
    let lastQualityTier = sim0.config.qualityTier;
    let lastGaugeSignature = '';

    let frameId = 0;
    let isContextLost = isRendererContextLost(renderer);

    const onResize = () => {
      if (!container || disposed || isContextLost || isRendererContextLost(renderer)) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', onResize);

    const detachContextHandlers = attachWebGLContextHandlers(
      renderer,
      () => {
        isContextLost = true;
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        frameId = 0;
        if (!disposed) setContextLost(true);
      },
      () => {
        isContextLost = false;
        if (!disposed) {
          setContextLost(false);
          if (frameId === 0) {
            frameId = isSoftwareGl ? window.setTimeout(tick, 80) : requestAnimationFrame(tick);
          }
        }
      }
    );

    const clock = new THREE.Clock();
    let fpsAccum = 0;
    let fpsFrames = 0;
    let currentFps = 60;
    let lastTelemetryPushTime = 0;

    function afterDraw(cb: () => void) {
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed || isContextLost || isRendererContextLost(renderer)) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function tick() {
      frameId = 0;
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      const rawDelta = clock.getDelta();
      const dt = Math.min(0.08, Math.max(0.001, rawDelta));
      const elapsed = clock.getElapsedTime();

      fpsAccum += rawDelta;
      fpsFrames += 1;
      if (fpsAccum >= 0.5) {
        currentFps = fpsFrames / fpsAccum;
        fpsAccum = 0;
        fpsFrames = 0;
      }

      const sim = activeSimRef.current;

      if (sim.config.qualityTier !== lastQualityTier) {
        lastQualityTier = sim.config.qualityTier;
        waterSurface.rebuildForGrid(sim.state, lastQualityTier);
        initComputeBackend().catch(() => {});
      } else if (sim.config.enginePreference !== lastEnginePref) {
        lastEnginePref = sim.config.enginePreference;
        initComputeBackend().catch(() => {});
      }

      const resetChanged = sim.stateResetRevision !== lastStateResetRevision;
      const commandChanged = sim.commandRevision !== lastCommandRevision;
      if (resetChanged) {
        lastStateResetRevision = sim.stateResetRevision;
        lastCommandRevision = sim.commandRevision;
        gpuAccumElapsedS = 0;
        gpuAccumSubsteps = 0;
        gpuLastDt = 0;
        gpuAccumWallMs = 0;

        if (sim.activeEngine === 'webgl2' && webglSolver) {
          webglSolver.uploadFromCPUState(sim.state);
          waterSurface.setGpuTextures(
            webglSolver.getHeightFieldTexture(),
            webglSolver.getBedTexture(),
            sim.state
          );
        } else if (sim.activeEngine === 'webgpu' && webgpuSolver) {
          webgpuSolver.uploadFromCPUState(sim.state);
        } else if (sim.activeEngine === 'cpu-worker' && workerSolver && workerReady) {
          workerSolver.postMessage({
            type: 'RESET',
            initialPoolElevationM: sim.initialPoolElevationM,
          } satisfies WorkerInboundMessage);
          workerSolver.postMessage({
            type: 'SYNC_ALL_PARAMS',
            config: sim.config,
            environment: sim.environment,
            tributaryInflowM3s: sim.tributaryInflowM3s,
            gates: sim.gates.map((g) => ({
              id: g.id,
              targetOpeningPct: g.targetOpeningPct,
              speedPctPerSec: g.speedPctPerSec,
            })),
          } satisfies WorkerInboundMessage);
        }
      } else if (commandChanged) {
        lastCommandRevision = sim.commandRevision;
        if (sim.activeEngine === 'cpu-worker' && workerSolver && workerReady) {
          workerSolver.postMessage({
            type: 'SYNC_ALL_PARAMS',
            config: sim.config,
            environment: sim.environment,
            tributaryInflowM3s: sim.tributaryInflowM3s,
            gates: sim.gates.map((g) => ({
              id: g.id,
              targetOpeningPct: g.targetOpeningPct,
              speedPctPerSec: g.speedPctPerSec,
            })),
          } satisfies WorkerInboundMessage);
        }
      }

      if (activeCameraRef.current !== lastCamPreset) {
        lastCamPreset = activeCameraRef.current;
        const targetConfig = CAMERA_POSITIONS[lastCamPreset];
        if (targetConfig) {
          desiredCamPos.set(...targetConfig.pos);
          desiredCamTarget.set(...targetConfig.target);
          cameraTransitioning = true;
        }
      }

      if (cameraTransitioning) {
        camera.position.lerp(desiredCamPos, 0.08);
        controls.target.lerp(desiredCamTarget, 0.08);
        if (
          camera.position.distanceTo(desiredCamPos) < 1.0 &&
          controls.target.distanceTo(desiredCamTarget) < 0.5
        ) {
          camera.position.copy(desiredCamPos);
          controls.target.copy(desiredCamTarget);
          cameraTransitioning = false;
        }
      }
      controls.update();

      const latestStepToken = stepTriggerTokenRef.current;
      const singleStepRequested = pendingSingleStepRef.current !== latestStepToken;
      let latestSnap: HydroSimulationSnapshot | null = null;

      if (runningRef.current || singleStepRequested) {
        const simDt = singleStepRequested ? 0.05 : dt * speedRef.current;
        pendingSingleStepRef.current = latestStepToken;

        if (sim.activeEngine === 'webgl2' && webglSolver) {
          const plan = sim.computeGpuStepSubsteps(simDt);
          const t0 = performance.now();
          let frameSubDtSum = 0;
          for (let s = 0; s < plan.dtList.length; s++) {
            const subDt = plan.dtList[s];
            webglSolver.stepGPU({
              dt: subDt,
              dx: plan.dx,
              dz: plan.dz,
              gravityMps2: plan.gravityMps2,
              epsDry: plan.epsDry,
              manningMult: plan.manningMult,
              windForceX: plan.windForceX,
              windForceZ: plan.windForceZ,
              rainEvapDh: 0,
            });
            frameSubDtSum += subDt;
            gpuLastDt = subDt;
          }
          gpuAccumWallMs += performance.now() - t0;
          gpuAccumElapsedS += frameSubDtSum;
          gpuAccumSubsteps += plan.dtList.length;

          const shouldSyncGpu =
            elapsed - lastGpuReadbackS >= 0.125 || singleStepRequested || commandChanged;
          if (shouldSyncGpu && gpuAccumElapsedS > 1e-6) {
            lastGpuReadbackS = elapsed;
            const tSync0 = performance.now();
            webglSolver.readBackToCPUState(sim.state);
            latestSnap = sim.applyGpuOperatorSplitSync(
              gpuAccumElapsedS,
              gpuAccumWallMs + (performance.now() - tSync0),
              gpuAccumSubsteps,
              gpuLastDt
            );
            webglSolver.uploadFromCPUState(sim.state);
            gpuAccumElapsedS = 0;
            gpuAccumSubsteps = 0;
            gpuAccumWallMs = 0;
          }
        } else if (sim.activeEngine === 'webgpu' && webgpuSolver && webgpuSolver.isReady()) {
          if (!webgpuInFlight) {
            webgpuInFlight = true;
            const wgpu = webgpuSolver;
            const plan = sim.computeGpuStepSubsteps(simDt);
            const t0 = performance.now();
            const doReadback = elapsed - lastGpuReadbackS >= 0.125 || singleStepRequested;
            (async () => {
              let frameSubDtSum = 0;
              let lastSubDt = 0;
              for (let s = 0; s < plan.dtList.length; s++) {
                const subDt = plan.dtList[s];
                const ok = await wgpu.stepGPU({
                  dt: subDt,
                  dx: plan.dx,
                  dz: plan.dz,
                  gravityMps2: plan.gravityMps2,
                  epsDry: plan.epsDry,
                  manningMult: plan.manningMult,
                  windForceX: plan.windForceX,
                  windForceZ: plan.windForceZ,
                });
                if (!ok || disposed || webgpuSolver !== wgpu) return;
                frameSubDtSum += subDt;
                lastSubDt = subDt;
              }
              gpuAccumWallMs += performance.now() - t0;
              gpuAccumElapsedS += frameSubDtSum;
              gpuAccumSubsteps += plan.dtList.length;
              gpuLastDt = lastSubDt;

              if (doReadback && gpuAccumElapsedS > 1e-6) {
                lastGpuReadbackS = elapsed;
                const tSync0 = performance.now();
                const okRead = await wgpu.readBackToCPUStateAsync(sim.state);
                if (okRead && !disposed && webgpuSolver === wgpu) {
                  sim.applyGpuOperatorSplitSync(
                    gpuAccumElapsedS,
                    gpuAccumWallMs + (performance.now() - tSync0),
                    gpuAccumSubsteps,
                    gpuLastDt
                  );
                  wgpu.uploadFromCPUState(sim.state);
                  gpuAccumElapsedS = 0;
                  gpuAccumSubsteps = 0;
                  gpuAccumWallMs = 0;
                }
              }
            })()
              .catch(() => {})
              .finally(() => {
                webgpuInFlight = false;
              });
          }
        } else if (sim.activeEngine === 'cpu-worker' && workerSolver && workerReady) {
          if (!workerInFlight) {
            workerInFlight = true;
            workerSolver.postMessage({
              type: 'STEP',
              frameDtSeconds: simDt,
              includeFields: true,
            } satisfies WorkerInboundMessage);
          }
        } else {
          latestSnap = sim.step(simDt);
        }

        boatState = stepBoatWaterInteraction(
          boatState,
          sim.state,
          simDt,
          sim.elapsedTimeS,
          null,
          sim.environment.windSpeedMps,
          sim.environment.windDirectionDeg,
          sim.environment.waterTemperatureC,
          true
        );
        humanState = stepHumanWaterInteraction(
          humanState,
          sim.state,
          simDt,
          sim.elapsedTimeS,
          sim.environment.windSpeedMps,
          sim.environment.windDirectionDeg,
          sim.environment.waterTemperatureC
        );
      }

      const sluiceGate = sim.gates.find((g) => g.kind === 'low_level_sluice');
      damSys.setSluiceGateOpening(sluiceGate?.currentOpeningPct ?? 0);
      const spGates = sim.gates.filter((g) => g.kind === 'spillway_radial');
      spGates.forEach((g, idx) => damSys.setSpillwayGateBayOpening(idx, g.currentOpeningPct));

      const sig = `${sim.gauges.map((g) => g.id).join(',')}|${sim.crossSections
        .map((x) => x.id)
        .join(',')}`;
      if (sig !== lastGaugeSignature) {
        lastGaugeSignature = sig;
        waterSurface.syncGaugesAndTransects(sim.gauges, sim.crossSections, sim.state);
      }

      const snap = latestSnap ?? sim.getSnapshot();
      const tailGauge = snap.gaugeReadings.find((g) => g.id === 'gauge_tailrace');
      waterSurface.update({
        elapsedS: elapsed,
        dtS: dt * (runningRef.current ? speedRef.current : 0),
        state: sim.state,
        gates: sim.gates,
        tailwaterEtaM: tailGauge?.surfaceElevationM ?? 14.0,
        windSpeedMps: sim.environment.windSpeedMps,
        windDirectionDeg: sim.environment.windDirectionDeg,
        turbidity: sim.environment.turbidity,
        viz: vizFlagsRef.current,
      });

      fsiActors.update(boatState, humanState);

      applyUnderwaterCameraEffects({
        scene,
        camera,
        state: sim.state,
        underwaterModeEnabled: vizFlagsRef.current.underwaterCameraMode,
        turbidity: sim.environment.turbidity,
        baseHorizonHex: horizonHex,
        baseFogDensity,
      });

      if (elapsed - lastTelemetryPushTime > 0.12) {
        lastTelemetryPushTime = elapsed;
        callbacksRef.current.onStepSnapshot?.(snap, currentFps, boatState, humanState);
      }

      if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      renderer.render(scene, camera);
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;

      if (perfHandleRef.current?.isActive()) {
        perfHandleRef.current.recordFrame(
          performance.now(),
          rawDelta * 1000,
          renderer,
          'dam_lab'
        );
      }

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    // Defer initial tick so React StrictMode double-mount cleanup cancels cleanly
    if (isSoftwareGl) {
      frameId = window.setTimeout(tick, 80);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      detachContextHandlers();
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('wheel', onWheel);
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);

      controls.dispose();
      terrainSys.dispose();
      damSys.dispose();
      vegSys.dispose();
      waterSurface.dispose();
      fsiActors.dispose();
      disposeComputeBackends();
      envTarget.dispose();
      renderer.dispose();
      renderer.domElement.width = 1;
      renderer.domElement.height = 1;

      if (renderer.domElement.parentNode) {
        renderer.domElement.parentNode.removeChild(renderer.domElement);
      }
    };
  }, []);

  return (
    <div
      className={`w-full h-full relative overflow-hidden ${
        interactionMode === 'orbit'
          ? 'cursor-grab active:cursor-grabbing'
          : 'cursor-crosshair'
      }`}
      data-testid="dam-simulation-viewport"
    >
      <div ref={mountRef} className="w-full h-full" />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#060B14]/90 text-slate-200 z-50">
          <div className="border border-cyan-500/40 bg-[#0B1322] px-6 py-4 rounded-lg text-center">
            <p className="text-sm font-medium text-cyan-300">WebGL context paused</p>
            <p className="text-xs text-slate-400 mt-1">
              Waiting for graphics context restoration.
            </p>
          </div>
        </div>
      )}
      <PerfMonitorOverlay
        enabled={perfEnabled}
        initialScenario="dam_lab"
        handleRef={perfHandleRef}
        testId="dam-perf-overlay"
      />
    </div>
  );
}
