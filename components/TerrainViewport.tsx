'use client';

import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import {
  attachWebGLContextHandlers,
  detectSoftwareWebGL,
  isRendererContextLost,
} from '@/lib/three/webglUtils';
import { classifyTerrainBiome, sampleTerrainBilinear } from '@/lib/terrain/generator';
import {
  AnalysisMode,
  CameraPreset,
  CursorProbe,
  TerrainData,
  TerrainParams,
} from '@/lib/terrain/types';
import {
  buildAtmosphericSkyDome,
  buildOceanSystem,
  buildRiverNetworkSystem,
  OceanHandle,
  RiverNetworkHandle,
} from '@/lib/three/skyAndOcean';
import {
  ANALYSIS_MODE_INDEX,
  buildTerrainGeometry,
  createTerrainDetailTextures,
  createTerrainMaterial,
  SCENE_SCALE,
  TerrainUniforms,
} from '@/lib/three/terrainMesh';
import { buildVegetationSystem, VegetationHandle } from '@/lib/three/vegetationSystem';

interface TerrainViewportProps {
  terrainData: TerrainData;
  params: TerrainParams;
  analysisMode: AnalysisMode;
  cameraPreset: CameraPreset;
  cameraTrigger: number;
  sliceAxis: 'x' | 'z';
  slicePosNorm: number;
  onProbeChange: (probe: CursorProbe | null) => void;
}

const HORIZON_HEX = 0x5282b5;
const FOG_DENSITY = 0.00021;
const SUN_DIR = new THREE.Vector3(0.56, 0.62, 0.55).normalize();

function getCameraGoal(preset: CameraPreset): {
  pos: THREE.Vector3;
  target: THREE.Vector3;
} {
  switch (preset) {
    case 'top':
      return {
        pos: new THREE.Vector3(0, 1240, 20),
        target: new THREE.Vector3(0, 40, 0),
      };
    case 'front':
      return {
        pos: new THREE.Vector3(0, 220, 960),
        target: new THREE.Vector3(0, 150, -30),
      };
    case 'side':
      return {
        pos: new THREE.Vector3(1060, 290, 40),
        target: new THREE.Vector3(0, 145, -20),
      };
    case 'perspective':
    default:
      // Matches the reference elevated 3/4 ocean-looking-inland vantage point
      return {
        pos: new THREE.Vector3(-35, 495, 865),
        target: new THREE.Vector3(0, 105, -45),
      };
  }
}

/**
 * Builds a decimated LOD1 BufferGeometry (2x stride) from TerrainData for distant viewing.
 */
function buildDecimatedTerrainGeometry(data: TerrainData): THREE.BufferGeometry {
  const step = 2;
  const subCols = Math.ceil((data.cols - 1) / step) + 1;
  const subRows = Math.ceil((data.rows - 1) / step) + 1;
  const vertCount = subCols * subRows;

  const positions = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const elevs = new Float32Array(vertCount);
  const slopes = new Float32Array(vertCount);
  const flows = new Float32Array(vertCount);
  const glaciers = new Float32Array(vertCount);

  for (let sr = 0; sr < subRows; sr++) {
    const r = Math.min(data.rows - 1, sr * step);
    const v = r / (data.rows - 1);
    const zM = -data.depthM * 0.5 + v * data.depthM;
    for (let sc = 0; sc < subCols; sc++) {
      const c = Math.min(data.cols - 1, sc * step);
      const u = c / (data.cols - 1);
      const xM = -data.widthM * 0.5 + u * data.widthM;

      const srcIdx = r * data.cols + c;
      const dstIdx = sr * subCols + sc;

      positions[dstIdx * 3] = xM * SCENE_SCALE;
      positions[dstIdx * 3 + 1] = data.elevations[srcIdx] * SCENE_SCALE;
      positions[dstIdx * 3 + 2] = zM * SCENE_SCALE;

      uvs[dstIdx * 2] = u;
      uvs[dstIdx * 2 + 1] = v;
      elevs[dstIdx] = data.elevations[srcIdx];
      slopes[dstIdx] = data.slopesDeg[srcIdx];
      flows[dstIdx] = data.flowAccum[srcIdx];
      glaciers[dstIdx] = data.glacierMask[srcIdx];
    }
  }

  const segX = subCols - 1;
  const segZ = subRows - 1;
  const indices =
    vertCount > 65535
      ? new Uint32Array(segX * segZ * 6)
      : new Uint16Array(segX * segZ * 6);

  let ptr = 0;
  for (let r = 0; r < segZ; r++) {
    for (let c = 0; c < segX; c++) {
      const a = r * subCols + c;
      const b = a + 1;
      const d = a + subCols;
      const e = d + 1;
      indices[ptr++] = a;
      indices[ptr++] = d;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = d;
      indices[ptr++] = e;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('aElevation', new THREE.BufferAttribute(elevs, 1));
  geo.setAttribute('aSlopeDeg', new THREE.BufferAttribute(slopes, 1));
  geo.setAttribute('aFlowAccum', new THREE.BufferAttribute(flows, 1));
  geo.setAttribute('aGlacier', new THREE.BufferAttribute(glaciers, 1));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

export default function TerrainViewport({
  terrainData,
  params,
  analysisMode,
  cameraPreset,
  cameraTrigger,
  sliceAxis,
  slicePosNorm,
  onProbeChange,
}: TerrainViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  // Latest props stored in refs so WebGL mount stays stable across state updates
  const dataRef = useRef(terrainData);
  const paramsRef = useRef(params);
  const modeRef = useRef(analysisMode);
  const sliceAxisRef = useRef(sliceAxis);
  const slicePosRef = useRef(slicePosNorm);
  const probeCbRef = useRef(onProbeChange);

  useEffect(() => {
    dataRef.current = terrainData;
    paramsRef.current = params;
    modeRef.current = analysisMode;
    sliceAxisRef.current = sliceAxis;
    slicePosRef.current = slicePosNorm;
    probeCbRef.current = onProbeChange;
  }, [terrainData, params, analysisMode, sliceAxis, slicePosNorm, onProbeChange]);

  // Live scene handles for reactive updates without recreating renderer
  const sceneHandlesRef = useRef<{
    terrainLod: THREE.LOD;
    terrainMat: THREE.MeshStandardMaterial;
    terrainUniforms: TerrainUniforms;
    lod0Mesh: THREE.Mesh;
    lod1Mesh: THREE.Mesh;
    ocean: OceanHandle;
    river: RiverNetworkHandle;
    vegetation: VegetationHandle;
    transitionGoal: { pos: THREE.Vector3; target: THREE.Vector3 } | null;
    updateSliceUniforms: () => void;
  } | null>(null);

  // Mount WebGLRenderer + Scene once
  useEffect(() => {
    const mountEl = containerRef.current;
    if (!mountEl) return;

    const isSoftwareGl = detectSoftwareWebGL();

    const width = Math.max(320, mountEl.clientWidth);
    const height = Math.max(240, mountEl.clientHeight);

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
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setClearColor(HORIZON_HEX, 1);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.02;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    mountEl.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(HORIZON_HEX);
    scene.fog = new THREE.FogExp2(HORIZON_HEX, FOG_DENSITY);

    // Mandatory Studio Environment Map via RoomEnvironment
    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTex = pmrem.fromScene(roomEnv, 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.42;
    roomEnv.dispose();
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(44, width / height, 2, 12000);
    const initialGoal = getCameraGoal('perspective');
    camera.position.copy(initialGoal.pos);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.copy(initialGoal.target);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.065;
    controls.maxPolarAngle = Math.PI * 0.482;
    controls.minDistance = 120;
    controls.maxDistance = 2300;
    controls.screenSpacePanning = false;
    controls.update();

    // 3-Point Atmospheric Alpine Lighting Rig
    const hemiLight = new THREE.HemisphereLight(0xbfe0ff, 0x2f3b2c, 0.85);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d8, 2.35);
    sunLight.position.copy(SUN_DIR).multiplyScalar(1400);
    sunLight.castShadow = !isSoftwareGl;
    sunLight.shadow.mapSize.set(2048, 2048);
    sunLight.shadow.camera.near = 200;
    sunLight.shadow.camera.far = 3200;
    sunLight.shadow.camera.left = -650;
    sunLight.shadow.camera.right = 650;
    sunLight.shadow.camera.top = 650;
    sunLight.shadow.camera.bottom = -650;
    sunLight.shadow.bias = -0.0005;
    sunLight.shadow.normalBias = 0.04;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x9ac6ff, 0.55);
    rimLight.position.set(-600, 500, -900);
    scene.add(rimLight);

    // Sky Dome
    const sky = buildAtmosphericSkyDome(SUN_DIR, HORIZON_HEX);
    scene.add(sky.mesh);

    // Terrain LOD (LOD0 full resolution + LOD1 2x decimated mesh)
    const maxAniso = isSoftwareGl ? 1 : Math.min(8, renderer.capabilities.getMaxAnisotropy());
    const detailTextures = createTerrainDetailTextures(maxAniso);
    const sliceCoordInitial =
      (slicePosRef.current - 0.5) *
      (sliceAxisRef.current === 'x' ? dataRef.current.depthM : dataRef.current.widthM);

    const { material: terrainMat, uniforms: terrainUniforms } = createTerrainMaterial(
      detailTextures,
      paramsRef.current,
      dataRef.current.stats.maxElevationM,
      modeRef.current,
      sliceAxisRef.current,
      sliceCoordInitial
    );

    const geo0 = buildTerrainGeometry(dataRef.current, SCENE_SCALE);
    const geo1 = buildDecimatedTerrainGeometry(dataRef.current);
    const lod0Mesh = new THREE.Mesh(geo0, terrainMat);
    lod0Mesh.castShadow = !isSoftwareGl;
    lod0Mesh.receiveShadow = true;

    const lod1Mesh = new THREE.Mesh(geo1, terrainMat);
    lod1Mesh.castShadow = false;
    lod1Mesh.receiveShadow = true;

    const terrainLod = new THREE.LOD();
    terrainLod.addLevel(lod0Mesh, 0);
    terrainLod.addLevel(lod1Mesh, 1750);
    scene.add(terrainLod);

    // Ocean, River Network, and Instanced Vegetation
    const ocean = buildOceanSystem(
      dataRef.current,
      SUN_DIR,
      HORIZON_HEX,
      FOG_DENSITY,
      paramsRef.current.seaLevelM
    );
    scene.add(ocean.mesh);

    const river = buildRiverNetworkSystem(dataRef.current, SUN_DIR, HORIZON_HEX, FOG_DENSITY);
    river.group.visible = paramsRef.current.showRiver;
    scene.add(river.group);

    const vegetation = buildVegetationSystem(dataRef.current, paramsRef.current);
    scene.add(vegetation.mesh);

    // Subtle Cyan Cursor Probe Ring hovering cleanly on the terrain surface
    const probeRingGeo = new THREE.RingGeometry(4.5, 7.2, 24);
    probeRingGeo.rotateX(-Math.PI / 2);
    const probeRingMat = new THREE.MeshBasicMaterial({
      color: 0x22d3ee,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    });
    const probeRing = new THREE.Mesh(probeRingGeo, probeRingMat);
    probeRing.visible = false;
    probeRing.renderOrder = 5;
    scene.add(probeRing);

    const updateSliceUniforms = () => {
      const span =
        sliceAxisRef.current === 'x'
          ? dataRef.current.depthM
          : dataRef.current.widthM;
      terrainUniforms.uSliceAxis.value = sliceAxisRef.current === 'x' ? 0.0 : 1.0;
      terrainUniforms.uSliceCoordM.value = (slicePosRef.current - 0.5) * span;
      terrainUniforms.uSliceEnabled.value =
        modeRef.current === 'cross_section' ? 1.0 : 0.0;
    };

    sceneHandlesRef.current = {
      terrainLod,
      terrainMat,
      terrainUniforms,
      lod0Mesh,
      lod1Mesh,
      ocean,
      river,
      vegetation,
      transitionGoal: null,
      updateSliceUniforms,
    };

    const onControlStart = () => {
      if (sceneHandlesRef.current) {
        sceneHandlesRef.current.transitionGoal = null;
      }
    };
    controls.addEventListener('start', onControlStart);

    // Throttled terrain hover raycasting
    const raycaster = new THREE.Raycaster();
    const ndc = new THREE.Vector2();
    let lastProbeTs = 0;

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastProbeTs < 40) return;
      lastProbeTs = now;

      const rect = renderer.domElement.getBoundingClientRect();
      ndc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      ndc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(ndc, camera);
      const hits = raycaster.intersectObject(lod0Mesh, false);
      if (hits.length > 0) {
        const pt = hits[0].point;
        const xM = pt.x / SCENE_SCALE;
        const zM = pt.z / SCENE_SCALE;
        const sample = sampleTerrainBilinear(dataRef.current, xM, zM);
        probeRing.position.set(pt.x, pt.y + 0.8, pt.z);
        probeRing.visible = true;
        probeCbRef.current({
          xM,
          zM,
          elevationM: sample.elevationM,
          slopeDeg: sample.slopeDeg,
          flowAccum: sample.flowAccum,
          biome: classifyTerrainBiome(
            sample.elevationM,
            sample.slopeDeg,
            sample.flowAccum,
            paramsRef.current
          ),
        });
      } else {
        probeRing.visible = false;
        probeCbRef.current(null);
      }
    };

    const onPointerLeave = () => {
      probeRing.visible = false;
      probeCbRef.current(null);
    };

    renderer.domElement.addEventListener('pointermove', onPointerMove);
    renderer.domElement.addEventListener('pointerleave', onPointerLeave);

    // Animation loop with software-WebGL afterDraw pacing
    let frameId = 0;
    let disposed = false;
    let isContextLost = isRendererContextLost(renderer);
    let hasPreCompiled = false;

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
        hasPreCompiled = false;
        if (!disposed) {
          setContextLost(false);
          if (frameId === 0) {
            frameId = isSoftwareGl ? window.setTimeout(tick, 80) : requestAnimationFrame(tick);
          }
        }
      }
    );

    // ResizeObserver for crisp responsive viewport
    const resizeObserver = new ResizeObserver((entries) => {
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      const entry = entries[0];
      if (!entry) return;
      const w = Math.max(320, Math.floor(entry.contentRect.width));
      const h = Math.max(240, Math.floor(entry.contentRect.height));
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    });
    resizeObserver.observe(mountEl);

    let prevTime = performance.now();
    const startTime = prevTime;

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
      if (!hasPreCompiled && !isSoftwareGl) {
        hasPreCompiled = true;
        renderer.compile(scene, camera);
        if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      }
      const now = performance.now();
      const dt = Math.min(0.1, (now - prevTime) / 1000);
      const elapsed = (now - startTime) / 1000;
      prevTime = now;

      // Smooth exponential camera preset transitions
      const handles = sceneHandlesRef.current;
      if (handles?.transitionGoal) {
        const goal = handles.transitionGoal;
        const alpha = 1 - Math.exp(-6.5 * dt);
        camera.position.lerp(goal.pos, alpha);
        controls.target.lerp(goal.target, alpha);
        if (
          camera.position.distanceTo(goal.pos) < 1.2 &&
          controls.target.distanceTo(goal.target) < 1.2
        ) {
          camera.position.copy(goal.pos);
          controls.target.copy(goal.target);
          handles.transitionGoal = null;
        }
      }

      controls.update();
      terrainLod.update(camera);
      sky.update(elapsed);
      ocean.update(elapsed, paramsRef.current.seaLevelM);
      river.update(elapsed);

      if (disposed || isContextLost || isRendererContextLost(renderer)) return;
      renderer.render(scene, camera);
      if (disposed || isContextLost || isRendererContextLost(renderer)) return;

      if (isSoftwareGl) {
        afterDraw(tick);
      } else {
        frameId = requestAnimationFrame(tick);
      }
    }

    if (isSoftwareGl) {
      frameId = window.setTimeout(tick, 80);
    } else {
      frameId = requestAnimationFrame(tick);
    }

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      resizeObserver.disconnect();
      detachContextHandlers();
      controls.removeEventListener('start', onControlStart);
      controls.dispose();
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      renderer.domElement.removeEventListener('pointerleave', onPointerLeave);

      geo0.dispose();
      geo1.dispose();
      terrainMat.dispose();
      detailTextures.dispose();
      sky.dispose();
      ocean.dispose();
      river.dispose();
      vegetation.dispose();
      probeRingGeo.dispose();
      probeRingMat.dispose();
      envTex.dispose();
      renderer.dispose();
      renderer.domElement.width = 1;
      renderer.domElement.height = 1;
      if (renderer.domElement.parentNode === mountEl) {
        mountEl.removeChild(renderer.domElement);
      }
      sceneHandlesRef.current = null;
    };
  }, []);

  // Sync TerrainData changes (new heightmap / erosion / seed / resolution) into existing scene
  useEffect(() => {
    const h = sceneHandlesRef.current;
    if (!h) return;

    const nextGeo0 = buildTerrainGeometry(terrainData, SCENE_SCALE);
    const nextGeo1 = buildDecimatedTerrainGeometry(terrainData);
    h.lod0Mesh.geometry.dispose();
    h.lod1Mesh.geometry.dispose();
    h.lod0Mesh.geometry = nextGeo0;
    h.lod1Mesh.geometry = nextGeo1;

    h.terrainUniforms.uMaxElev.value = Math.max(500, terrainData.stats.maxElevationM);
    h.ocean.updateDepthTexture(terrainData);
    h.river.rebuild(terrainData);
    h.vegetation.rebuild(terrainData, params);
    h.updateSliceUniforms();
  }, [terrainData, params]);

  // Sync fast shader uniforms & layer visibility without rebuilding heightmap
  useEffect(() => {
    const h = sceneHandlesRef.current;
    if (!h) return;

    h.terrainUniforms.uSeaLevel.value = params.seaLevelM;
    h.terrainUniforms.uSnowCoverage.value = params.snowCoverage;
    h.terrainUniforms.uShowGlaciers.value = params.showGlaciers ? 1.0 : 0.0;
    h.terrainUniforms.uAnalysisMode.value = ANALYSIS_MODE_INDEX[analysisMode];

    const isWire = analysisMode === 'wireframe';
    if (h.terrainMat.wireframe !== isWire) {
      h.terrainMat.wireframe = isWire;
    }

    const realisticOrSection =
      analysisMode === 'realistic' || analysisMode === 'cross_section';
    h.ocean.mesh.visible = realisticOrSection || analysisMode === 'drainage';
    h.river.group.visible = params.showRiver && realisticOrSection;
    h.vegetation.setVisible(params.showVegetation && realisticOrSection);
    h.updateSliceUniforms();
  }, [
    params.seaLevelM,
    params.snowCoverage,
    params.showGlaciers,
    params.showRiver,
    params.showVegetation,
    analysisMode,
    sliceAxis,
    slicePosNorm,
  ]);

  // Trigger smooth camera preset transitions
  useEffect(() => {
    const h = sceneHandlesRef.current;
    if (!h || cameraTrigger === 0) return;
    h.transitionGoal = getCameraGoal(cameraPreset);
  }, [cameraPreset, cameraTrigger]);

  return (
    <div className="relative w-full h-full bg-[#060B14] select-none">
      <div
        ref={containerRef}
        data-testid="terrain-webgl-viewport"
        className="w-full h-full cursor-crosshair"
      />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-[#060B14] text-slate-200">
          <div className="border border-cyan-500/40 bg-[#0B1322] px-6 py-4 rounded-lg text-center">
            <p className="text-sm font-medium text-cyan-300">
              WebGL context paused
            </p>
            <p className="text-xs text-slate-400 mt-1">
              Waiting for graphics context restoration.
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
