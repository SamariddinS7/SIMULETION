import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import {
  getMountainLakeInfo,
  getRiverConfluencePoint,
  isInsideDamClearance,
  macroCoastlineX,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  mountainLakeNormalizedDist,
  sampleHydrologyWaterAt,
  sampleMacroTerrainMeshY,
} from '@/lib/sim/hydrology';
import { ScenarioDefinition } from '@/lib/sim/types';
import { isInsideUrbanOrCoastalInfrastructure } from '@/lib/sim/worldInfrastructure';

THREE.Cache.enabled = true;

export type PolyhavenCategory = 'grass' | 'shrub' | 'tree' | 'trunk' | 'rock' | 'cliff';

export type PolyhavenAssetId =
  // Grasses, Moss, Ferns & Wildflowers (9)
  | 'grass_bermuda_01'
  | 'grass_medium_01'
  | 'grass_medium_02'
  | 'moss_01'
  | 'fern_02'
  | 'flower_gazania'
  | 'flower_ursinia'
  | 'dandelion_01'
  | 'shrub_sorrel_01'
  // Trees, Shrubs, Dead Trunks & Stumps (10)
  | 'pine_sapling_small'
  | 'othonna_cerarioides'
  | 'quiver_tree_02'
  | 'shrub_02'
  | 'shrub_03'
  | 'shrub_04'
  | 'wild_rooibos_bush'
  | 'dead_tree_trunk'
  | 'tree_stump_01'
  | 'tree_stump_02'
  // Rocks, Boulders, Stones & Cliff Faces (11)
  | 'boulder_01'
  | 'rock_moss_set_01'
  | 'rock_moss_set_02'
  | 'rock_07'
  | 'rock_09'
  | 'rock_face_01'
  | 'rock_face_02'
  | 'namaqualand_boulders_01'
  | 'namaqualand_stones_01'
  | 'moon_rock_01'
  | 'moon_rock_03';

interface PolyhavenAssetSpec {
  id: PolyhavenAssetId;
  category: PolyhavenCategory;
  targetMetricSize: number;
  poolCap: number;
  maxDrawDist: number;
  priority: 1 | 2 | 3;
  maxVariants?: number;
  isHorizontalLog?: boolean;
  isFoliageCutout?: boolean;
  sinkRatio: number;
}

const POLYHAVEN_ASSETS: PolyhavenAssetSpec[] = [
  // Priority 1: Core SAR valley grasses, shrubs, conifers, boulders & logs
  { id: 'grass_bermuda_01', category: 'grass', targetMetricSize: 0.44, poolCap: 150, maxDrawDist: 650, priority: 1, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.05 },
  { id: 'grass_medium_01', category: 'grass', targetMetricSize: 0.84, poolCap: 130, maxDrawDist: 700, priority: 1, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.05 },
  { id: 'grass_medium_02', category: 'grass', targetMetricSize: 0.72, poolCap: 120, maxDrawDist: 700, priority: 1, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.05 },
  { id: 'fern_02', category: 'grass', targetMetricSize: 0.88, poolCap: 95, maxDrawDist: 750, priority: 1, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.04 },
  { id: 'moss_01', category: 'grass', targetMetricSize: 0.56, poolCap: 100, maxDrawDist: 650, priority: 1, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.08 },
  { id: 'shrub_02', category: 'shrub', targetMetricSize: 1.85, poolCap: 65, maxDrawDist: 2400, priority: 1, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.06 },
  { id: 'shrub_04', category: 'shrub', targetMetricSize: 1.25, poolCap: 55, maxDrawDist: 2200, priority: 1, maxVariants: 1, isFoliageCutout: true, sinkRatio: 0.06 },
  { id: 'pine_sapling_small', category: 'tree', targetMetricSize: 4.8, poolCap: 24, maxDrawDist: 3800, priority: 1, maxVariants: 1, isFoliageCutout: true, sinkRatio: 0.07 },
  { id: 'boulder_01', category: 'rock', targetMetricSize: 1.75, poolCap: 34, maxDrawDist: 5600, priority: 1, maxVariants: 1, sinkRatio: 0.2 },
  { id: 'rock_moss_set_01', category: 'rock', targetMetricSize: 0.95, poolCap: 75, maxDrawDist: 2800, priority: 1, maxVariants: 4, sinkRatio: 0.18 },
  { id: 'rock_07', category: 'rock', targetMetricSize: 0.85, poolCap: 55, maxDrawDist: 1600, priority: 1, maxVariants: 1, sinkRatio: 0.16 },
  { id: 'dead_tree_trunk', category: 'trunk', targetMetricSize: 4.2, poolCap: 20, maxDrawDist: 2200, priority: 1, maxVariants: 1, isHorizontalLog: true, sinkRatio: 0.1 },
  { id: 'tree_stump_01', category: 'trunk', targetMetricSize: 1.05, poolCap: 28, maxDrawDist: 2200, priority: 1, maxVariants: 1, sinkRatio: 0.14 },

  // Priority 2: Wildflowers, mountain trees, shrubs & river rocks
  { id: 'flower_gazania', category: 'grass', targetMetricSize: 0.45, poolCap: 85, maxDrawDist: 650, priority: 2, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.04 },
  { id: 'flower_ursinia', category: 'grass', targetMetricSize: 0.52, poolCap: 75, maxDrawDist: 650, priority: 2, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.04 },
  { id: 'dandelion_01', category: 'grass', targetMetricSize: 0.46, poolCap: 60, maxDrawDist: 650, priority: 2, maxVariants: 3, isFoliageCutout: true, sinkRatio: 0.04 },
  { id: 'shrub_sorrel_01', category: 'grass', targetMetricSize: 0.55, poolCap: 75, maxDrawDist: 650, priority: 2, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.04 },
  { id: 'othonna_cerarioides', category: 'tree', targetMetricSize: 2.8, poolCap: 42, maxDrawDist: 5600, priority: 2, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.08 },
  { id: 'quiver_tree_02', category: 'tree', targetMetricSize: 4.6, poolCap: 22, maxDrawDist: 5600, priority: 2, maxVariants: 1, isFoliageCutout: true, sinkRatio: 0.08 },
  { id: 'shrub_03', category: 'shrub', targetMetricSize: 0.92, poolCap: 70, maxDrawDist: 1600, priority: 2, maxVariants: 4, isFoliageCutout: true, sinkRatio: 0.05 },
  { id: 'wild_rooibos_bush', category: 'shrub', targetMetricSize: 1.35, poolCap: 48, maxDrawDist: 2400, priority: 2, maxVariants: 3, isFoliageCutout: true, sinkRatio: 0.06 },
  { id: 'rock_moss_set_02', category: 'rock', targetMetricSize: 1.05, poolCap: 75, maxDrawDist: 2800, priority: 2, maxVariants: 4, sinkRatio: 0.18 },
  { id: 'rock_09', category: 'rock', targetMetricSize: 1.15, poolCap: 55, maxDrawDist: 2000, priority: 2, maxVariants: 1, sinkRatio: 0.16 },

  // Priority 3: Macro mountain cliffs, coastal boulders, high-altitude scree & stumps
  { id: 'tree_stump_02', category: 'trunk', targetMetricSize: 1.15, poolCap: 24, maxDrawDist: 2200, priority: 3, maxVariants: 1, sinkRatio: 0.14 },
  { id: 'rock_face_01', category: 'cliff', targetMetricSize: 12.5, poolCap: 44, maxDrawDist: 9200, priority: 3, maxVariants: 1, sinkRatio: 0.25 },
  { id: 'rock_face_02', category: 'cliff', targetMetricSize: 11.5, poolCap: 44, maxDrawDist: 9200, priority: 3, maxVariants: 1, sinkRatio: 0.25 },
  { id: 'namaqualand_boulders_01', category: 'rock', targetMetricSize: 2.8, poolCap: 42, maxDrawDist: 6800, priority: 3, maxVariants: 2, sinkRatio: 0.22 },
  { id: 'namaqualand_stones_01', category: 'rock', targetMetricSize: 1.2, poolCap: 60, maxDrawDist: 2800, priority: 3, maxVariants: 4, sinkRatio: 0.18 },
  { id: 'moon_rock_01', category: 'rock', targetMetricSize: 1.75, poolCap: 48, maxDrawDist: 6200, priority: 3, maxVariants: 1, sinkRatio: 0.2 },
  { id: 'moon_rock_03', category: 'rock', targetMetricSize: 1.6, poolCap: 48, maxDrawDist: 6200, priority: 3, maxVariants: 1, sinkRatio: 0.2 },
];

interface VariantPart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

interface NormalizedVariantGroup {
  parts: VariantPart[];
}

interface LoadedAssetRuntime {
  spec: PolyhavenAssetSpec;
  effectiveCap: number;
  variants: NormalizedVariantGroup[];
  pools: THREE.InstancedMesh[][];
  poolCounts: number[];
}

const INSTANCE_STRIDE = 8;

interface MapCellBucket {
  cx: number;
  cz: number;
  cy: number;
  radius: number;
  byAsset: Map<PolyhavenAssetId, Float32Array>;
}

export interface PolyhavenWindUniforms {
  uTime: { value: number };
  uWindSpeed: { value: number };
  uWindDir: { value: THREE.Vector2 };
}

export interface PolyhavenNatureSystem {
  group: THREE.Group;
  setRefractionPass: (inRefraction: boolean) => void;
  update: (
    camera: THREE.Camera,
    elapsed?: number,
    windSpeedMps?: number,
    windAngleRad?: number
  ) => void;
  getLoadedCount: () => number;
  getTotalPlacementCount: () => number;
  dispose: () => void;
}

function createSeededRng(seed: number): () => number {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t ^= t + Math.imul(t ^ (t >>> 7), 61 | t);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randRange(rng: () => number, min: number, max: number): number {
  return min + rng() * (max - min);
}

function pickFrom<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function isClearOfSarStructures(x: number, z: number, scenario: ScenarioDefinition): boolean {
  const stationZ = macroRiverCenterZ(-35, scenario.id) + macroRiverHalfWidth(-35, scenario) + 3.2;
  if (x > -46 && x < -26 && z > stationZ - 5.0 && z < stationZ + 7.5) {
    return false;
  }
  if (Math.hypot(x - scenario.usvStart.x, z - scenario.usvStart.z) < 4.5) return false;
  if (Math.hypot(x - scenario.humanStart.x, z - scenario.humanStart.z) < 4.0) return false;
  if (Math.hypot(x - scenario.droneStart.x, z - scenario.droneStart.z) < 4.8) return false;
  const towerCz = macroRiverCenterZ(-1500, scenario.id);
  const towerOffset = macroRiverHalfWidth(-1500, scenario) + 20;
  if (
    Math.hypot(x - -1500, z - (towerCz + towerOffset)) < 14 ||
    Math.hypot(x - -1500, z - (towerCz - towerOffset)) < 14
  ) {
    return false;
  }
  for (const obs of scenario.obstacles) {
    if (Math.hypot(x - obs.x, z - obs.z) < obs.radius + 2.4) return false;
  }
  return true;
}

function prepareMaterial(
  mat: THREE.Material,
  spec: PolyhavenAssetSpec,
  anisotropy: number,
  texturesToDispose: Set<THREE.Texture>,
  materialsToDispose: Set<THREE.Material>,
  wind: PolyhavenWindUniforms
): THREE.Material {
  const cloned = mat.clone();
  materialsToDispose.add(cloned);

  if (cloned instanceof THREE.MeshStandardMaterial) {
    cloned.envMapIntensity = 0.82;
    if (cloned.map) {
      cloned.map.colorSpace = THREE.SRGBColorSpace;
      cloned.map.anisotropy = Math.min(8, anisotropy);
      texturesToDispose.add(cloned.map);
    }
    if (cloned.normalMap) {
      cloned.normalMap.anisotropy = Math.min(8, anisotropy);
      texturesToDispose.add(cloned.normalMap);
    }
    if (cloned.roughnessMap) {
      cloned.roughnessMap.anisotropy = Math.min(4, anisotropy);
      texturesToDispose.add(cloned.roughnessMap);
    }
    if (cloned.aoMap) {
      texturesToDispose.add(cloned.aoMap);
    }
    if (cloned.alphaMap) {
      texturesToDispose.add(cloned.alphaMap);
    }

    if (spec.isFoliageCutout && (cloned.transparent || cloned.alphaTest > 0 || cloned.alphaMap)) {
      cloned.side = THREE.DoubleSide;
      cloned.transparent = false;
      cloned.depthWrite = true;
      cloned.alphaTest = Math.max(cloned.alphaTest || 0, spec.category === 'grass' ? 0.32 : 0.36);
      cloned.roughness = Math.max(cloned.roughness, 0.72);
    } else if (spec.category === 'cliff') {
      cloned.side = THREE.DoubleSide;
      cloned.roughness = Math.max(0.68, cloned.roughness);
    } else {
      cloned.roughness = Math.max(0.58, cloned.roughness);
    }

    if (spec.category === 'grass' || spec.category === 'shrub' || spec.category === 'tree') {
      const swayScale = spec.category === 'grass' ? 0.11 : spec.category === 'shrub' ? 0.08 : 0.065;
      cloned.onBeforeCompile = (shader) => {
        shader.uniforms.uWindTime = wind.uTime;
        shader.uniforms.uWindSpeed = wind.uWindSpeed;
        shader.uniforms.uWindDir = wind.uWindDir;
        shader.vertexShader = shader.vertexShader
          .replace(
            '#include <common>',
            `#include <common>
            uniform float uWindTime;
            uniform float uWindSpeed;
            uniform vec2 uWindDir;`
          )
          .replace(
            '#include <begin_vertex>',
            `#include <begin_vertex>
            mat4 phWorldMat = modelMatrix;
            #ifdef USE_INSTANCING
              phWorldMat = phWorldMat * instanceMatrix;
            #endif
            vec4 phWPos = phWorldMat * vec4(transformed, 1.0);
            float phH = max(0.0, transformed.y - 0.05);
            float phAlong = dot(phWPos.xz, uWindDir);
            float phAcross = dot(phWPos.xz, vec2(-uWindDir.y, uWindDir.x));
            float phRate = 1.55 + uWindSpeed * 0.30;
            float phWave = sin(phAlong * 0.048 - uWindTime * phRate + phAcross * 0.015);
            float phSurge = sin(phAlong * 0.11 - uWindTime * (phRate * 1.48) + 0.9) * 0.34;
            float phSway = (0.36 + phWave * 0.64 + phSurge) * ${swayScale.toFixed(4)} * (0.48 + uWindSpeed * 0.24) * phH;
            vec3 phDelta = vec3(uWindDir.x, 0.0, uWindDir.y) * phSway;
            vec3 phC0 = phWorldMat[0].xyz;
            vec3 phC1 = phWorldMat[1].xyz;
            vec3 phC2 = phWorldMat[2].xyz;
            transformed.x += dot(phDelta, phC0) / max(0.0001, dot(phC0, phC0));
            transformed.y += dot(phDelta, phC1) / max(0.0001, dot(phC1, phC1));
            transformed.z += dot(phDelta, phC2) / max(0.0001, dot(phC2, phC2));`
          );
      };
      cloned.customProgramCacheKey = () => `ph-dir-wind-${spec.category}`;
    }

    cloned.needsUpdate = true;
  }
  return cloned;
}

function extractNormalizedVariantGroups(
  root: THREE.Object3D,
  spec: PolyhavenAssetSpec,
  anisotropy: number,
  geometriesToDispose: Set<THREE.BufferGeometry>,
  materialsToDispose: Set<THREE.Material>,
  texturesToDispose: Set<THREE.Texture>,
  wind: PolyhavenWindUniforms
): NormalizedVariantGroup[] {
  const groups: NormalizedVariantGroup[] = [];
  const matCache = new Map<THREE.Material, THREE.Material>();

  const rawChildren = root.children.length > 0 ? root.children : [root];
  const nonLodChildren = rawChildren.filter((c) => !/_lod[1-9]\b/i.test(c.name || ''));
  const allCandidates = nonLodChildren.length > 0 ? nonLodChildren : rawChildren;
  const maxVars = spec.maxVariants ?? 4;
  const candidates = allCandidates.slice(0, maxVars);

  const _box = new THREE.Box3();
  const _meshBox = new THREE.Box3();
  const _size = new THREE.Vector3();
  const _center = new THREE.Vector3();
  const _zeroPos = new THREE.Vector3(0, 0, 0);
  const _quat = new THREE.Quaternion();
  const _scale = new THREE.Vector3();
  const _relMat = new THREE.Matrix4();

  for (const child of candidates) {
    const savedPos = child.position.clone();
    child.position.set(0, 0, 0);
    child.updateMatrixWorld(true);

    const rawParts: { geo: THREE.BufferGeometry; mat: THREE.Material }[] = [];
    _box.makeEmpty();

    child.traverse((obj) => {
      if (!(obj as THREE.Mesh).isMesh) return;
      const mesh = obj as THREE.Mesh;
      if (!mesh.geometry) return;

      const srcMat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      if (!srcMat) return;

      let sharedMat = matCache.get(srcMat);
      if (!sharedMat) {
        sharedMat = prepareMaterial(
          srcMat,
          spec,
          anisotropy,
          texturesToDispose,
          materialsToDispose,
          wind
        );
        matCache.set(srcMat, sharedMat);
      }

      mesh.matrixWorld.decompose(_center, _quat, _scale);
      _relMat.compose(_zeroPos, _quat, _scale);

      const geo = mesh.geometry.clone();
      geo.applyMatrix4(_relMat);
      geo.computeBoundingBox();
      if (!geo.boundingBox) {
        geo.dispose();
        return;
      }
      _meshBox.copy(geo.boundingBox);
      _box.union(_meshBox);
      rawParts.push({ geo, mat: sharedMat });
    });

    child.position.copy(savedPos);

    if (rawParts.length === 0 || _box.isEmpty()) continue;

    _box.getSize(_size);
    _box.getCenter(_center);

    const maxHoriz = Math.max(_size.x, _size.z, 0.001);
    const isRockOrCliff = spec.category === 'rock' || spec.category === 'cliff';
    const refExtent = spec.isHorizontalLog
      ? maxHoriz
      : isRockOrCliff
        ? Math.max(_size.y, maxHoriz * 0.72, 0.001)
        : Math.max(_size.y, 0.001);
    const normFactor = spec.targetMetricSize / refExtent;
    const rawYAspect = _size.y / maxHoriz;
    const yBoost =
      isRockOrCliff && rawYAspect < 0.64 ? Math.min(3.2, 0.64 / Math.max(rawYAspect, 0.05)) : 1.0;

    const parts: VariantPart[] = [];
    for (const part of rawParts) {
      part.geo.translate(-_center.x, -_box.min.y, -_center.z);
      part.geo.scale(normFactor, normFactor * yBoost, normFactor);
      part.geo.computeBoundingBox();
      part.geo.computeBoundingSphere();
      geometriesToDispose.add(part.geo);
      parts.push({ geometry: part.geo, material: part.mat });
    }

    groups.push({ parts });
  }

  return groups;
}

const CELL_SIZE = 520;
const ASSET_SPEC_MAP = new Map<PolyhavenAssetId, PolyhavenAssetSpec>(
  POLYHAVEN_ASSETS.map((s) => [s.id, s])
);

function buildMapWidePlacementCells(scenario: ScenarioDefinition): {
  cells: MapCellBucket[];
  totalCount: number;
} {
  const rng = createSeededRng(424242);
  const lake = getMountainLakeInfo(scenario);
  const confluence = getRiverConfluencePoint(scenario);

  const cellMap = new Map<
    string,
    {
      cx: number;
      cz: number;
      minY: number;
      maxY: number;
      lists: Map<PolyhavenAssetId, number[]>;
    }
  >();

  let totalCount = 0;

  const pushInstance = (
    id: PolyhavenAssetId,
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    scale: number
  ) => {
    const gx = Math.floor(x / CELL_SIZE);
    const gz = Math.floor(z / CELL_SIZE);
    const key = `${gx}_${gz}`;
    let cell = cellMap.get(key);
    if (!cell) {
      cell = {
        cx: (gx + 0.5) * CELL_SIZE,
        cz: (gz + 0.5) * CELL_SIZE,
        minY: y,
        maxY: y,
        lists: new Map(),
      };
      cellMap.set(key, cell);
    } else {
      if (y < cell.minY) cell.minY = y;
      if (y > cell.maxY) cell.maxY = y;
    }

    let arr = cell.lists.get(id);
    if (!arr) {
      arr = [];
      cell.lists.set(id, arr);
    }
    arr.push(x, y, z, rx, ry, rz, scale, rng());
    totalCount++;
  };

  const tryPlaceAt = (
    id: PolyhavenAssetId,
    x: number,
    z: number,
    scaleMin: number,
    scaleMax: number,
    tiltRad: number,
    minBankClearance: number,
    maxSlopeAllowed: number,
    yawOverride?: number
  ): boolean => {
    if (!isClearOfSarStructures(x, z, scenario)) return false;
    if (isInsideDamClearance(x, z, scenario)) return false;
    if (isInsideUrbanOrCoastalInfrastructure(x, z, scenario)) return false;

    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    if (x >= -2120 && x <= 1450 && Math.abs(z - cz) < hw + minBankClearance) return false;

    if (mountainLakeNormalizedDist(x, z, scenario.id) < 1.06) return false;

    const spec = ASSET_SPEC_MAP.get(id)!;
    const coastClear = spec.category === 'rock' || spec.category === 'cliff' ? 6 : 16;
    const coastX = macroCoastlineX(z, scenario.id);
    if (x > coastX - coastClear) return false;

    const hyd = sampleHydrologyWaterAt(x, z, scenario);
    if (hyd.kind !== null) return false;

    const { y, slope } = sampleMacroTerrainMeshY(x, z, scenario);
    if (!Number.isFinite(y) || y < 0.45 || slope > maxSlopeAllowed) return false;

    const scale = randRange(rng, scaleMin, scaleMax);
    const effectiveSink =
      spec.category === 'rock' ? Math.min(0.10, spec.sinkRatio) : spec.sinkRatio;
    const groundedY = y - scale * spec.targetMetricSize * effectiveSink * 0.22;

    pushInstance(
      id,
      x,
      groundedY,
      z,
      randRange(rng, -tiltRad, tiltRad),
      yawOverride !== undefined ? yawOverride : randRange(rng, 0, Math.PI * 2),
      randRange(rng, -tiltRad, tiltRad),
      scale
    );
    return true;
  };

  // 1. HERO SAR VALLEY SECTOR (x in [-110, 110])
  const sarGrasses: PolyhavenAssetId[] = [
    'grass_bermuda_01',
    'grass_medium_01',
    'grass_medium_02',
    'moss_01',
    'fern_02',
    'flower_gazania',
    'flower_ursinia',
    'dandelion_01',
    'shrub_sorrel_01',
  ];
  for (let i = 0; i < 620; i++) {
    const id = pickFrom(rng, sarGrasses);
    const side = i % 2 === 0 ? 1 : -1;
    const x = randRange(rng, -104, 104);
    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const z = cz + side * (hw + randRange(rng, 1.4, 48));
    tryPlaceAt(id, x, z, 0.85, 1.65, 0.1, 1.2, 1.15);
  }

  const sarShrubs: PolyhavenAssetId[] = [
    'shrub_02',
    'shrub_03',
    'shrub_04',
    'wild_rooibos_bush',
  ];
  for (let i = 0; i < 120; i++) {
    const id = pickFrom(rng, sarShrubs);
    const side = i % 2 === 0 ? 1 : -1;
    const x = randRange(rng, -104, 104);
    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const z = cz + side * (hw + randRange(rng, 2.4, 52));
    tryPlaceAt(id, x, z, 0.85, 1.5, 0.08, 2.1, 1.05);
  }

  const sarTrees: PolyhavenAssetId[] = [
    'pine_sapling_small',
    'othonna_cerarioides',
    'quiver_tree_02',
  ];
  for (let i = 0; i < 36; i++) {
    const id = pickFrom(rng, sarTrees);
    const side = i % 2 === 0 ? 1 : -1;
    const x = randRange(rng, -104, 104);
    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const z = cz + side * (hw + randRange(rng, 8.0, 58));
    tryPlaceAt(id, x, z, 0.85, 1.45, 0.06, 6.8, 0.95);
  }

  const sarTrunks: PolyhavenAssetId[] = [
    'dead_tree_trunk',
    'tree_stump_01',
    'tree_stump_02',
  ];
  for (let i = 0; i < 32; i++) {
    const id = pickFrom(rng, sarTrunks);
    const side = i % 2 === 0 ? 1 : -1;
    const x = randRange(rng, -96, 96);
    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const z = cz + side * (hw + randRange(rng, 2.2, 30));
    tryPlaceAt(id, x, z, 0.85, 1.35, 0.07, 1.9, 0.95);
  }

  const sarRocks: PolyhavenAssetId[] = [
    'boulder_01',
    'rock_moss_set_01',
    'rock_moss_set_02',
    'rock_07',
    'rock_09',
    'namaqualand_stones_01',
  ];
  for (let i = 0; i < 155; i++) {
    const id = pickFrom(rng, sarRocks);
    const side = i % 2 === 0 ? 1 : -1;
    const x = randRange(rng, -104, 104);
    const cz = macroRiverCenterZ(x, scenario.id);
    const hw = macroRiverHalfWidth(x, scenario);
    const z = cz + side * (hw + randRange(rng, 0.6, 46));
    tryPlaceAt(id, x, z, 0.75, 1.75, 0.16, 0.6, 1.3);
  }

  // 2. MUZLIK KO'LI GLACIAL LAKE SHORE & UPPER GORGE
  const lakeFlora: PolyhavenAssetId[] = [
    'moss_01',
    'grass_medium_01',
    'fern_02',
    'shrub_sorrel_01',
    'flower_ursinia',
    'shrub_02',
    'othonna_cerarioides',
  ];
  for (let i = 0; i < 200; i++) {
    const id = pickFrom(rng, lakeFlora);
    const ang = randRange(rng, 0, Math.PI * 2);
    const radMul = randRange(rng, 1.08, 1.65);
    const x = lake.centerX + Math.cos(ang) * lake.radiusX * radMul;
    const z = lake.centerZ + Math.sin(ang) * lake.radiusZ * radMul;
    tryPlaceAt(id, x, z, 1.6, 3.4, 0.1, 4.0, 1.15);
  }

  const lakeTreesAndRocks: PolyhavenAssetId[] = [
    'pine_sapling_small',
    'boulder_01',
    'rock_moss_set_01',
    'rock_moss_set_02',
    'rock_face_01',
    'rock_face_02',
    'tree_stump_02',
  ];
  for (let i = 0; i < 130; i++) {
    const id = pickFrom(rng, lakeTreesAndRocks);
    const ang = randRange(rng, 0, Math.PI * 2);
    const radMul = randRange(rng, 1.07, 1.8);
    const x = lake.centerX + Math.cos(ang) * lake.radiusX * radMul;
    const z = lake.centerZ + Math.sin(ang) * lake.radiusZ * radMul;
    tryPlaceAt(id, x, z, 1.5, 3.6, 0.14, 3.0, 1.35);
  }

  // 3. COASTAL ESTUARY, BEACH HEADLANDS & DELTA
  const coastCliffsAndRocks: PolyhavenAssetId[] = [
    'rock_face_01',
    'rock_face_02',
    'namaqualand_boulders_01',
    'boulder_01',
    'rock_07',
  ];
  for (let i = 0; i < 140; i++) {
    const id = pickFrom(rng, coastCliffsAndRocks);
    const z = randRange(rng, -2600, 2600);
    const coastX = macroCoastlineX(z, scenario.id);
    const x = coastX - randRange(rng, 8, 180);
    const isCliff = id === 'rock_face_01' || id === 'rock_face_02';
    tryPlaceAt(id, x, z, isCliff ? 1.1 : 1.4, isCliff ? 2.4 : 3.5, 0.14, 6.0, 1.45);
  }

  const coastPlantsAndTrees: PolyhavenAssetId[] = [
    'grass_bermuda_01',
    'grass_medium_02',
    'flower_gazania',
    'quiver_tree_02',
    'wild_rooibos_bush',
    'shrub_04',
  ];
  for (let i = 0; i < 280; i++) {
    const id = pickFrom(rng, coastPlantsAndTrees);
    const z = confluence.z + randRange(rng, -2400, 2400);
    const coastX = macroCoastlineX(z, scenario.id);
    const x = randRange(rng, 115, coastX - 10);
    tryPlaceAt(id, x, z, 1.5, 3.4, 0.09, 5.0, 1.1);
  }

  // 4. ENTIRE 12km x 9km MACRO WATERSHED SCATTER
  const alpineCrags: PolyhavenAssetId[] = [
    'rock_face_01',
    'rock_face_02',
    'namaqualand_boulders_01',
    'moon_rock_01',
    'moon_rock_03',
    'boulder_01',
  ];
  const alpineShrubsAndConifers: PolyhavenAssetId[] = [
    'pine_sapling_small',
    'othonna_cerarioides',
    'shrub_02',
    'moss_01',
    'grass_medium_01',
  ];
  const valleyMixed: PolyhavenAssetId[] = [
    'pine_sapling_small',
    'othonna_cerarioides',
    'quiver_tree_02',
    'shrub_02',
    'shrub_03',
    'shrub_04',
    'wild_rooibos_bush',
    'grass_bermuda_01',
    'grass_medium_01',
    'grass_medium_02',
    'fern_02',
    'flower_gazania',
    'flower_ursinia',
    'dandelion_01',
    'rock_moss_set_01',
    'rock_moss_set_02',
    'namaqualand_stones_01',
    'dead_tree_trunk',
    'tree_stump_01',
    'tree_stump_02',
  ];

  for (let i = 0; i < 3600; i++) {
    const x = randRange(rng, -5800, 820);
    const z = randRange(rng, -2900, 2900);
    if (Math.abs(x) < 110 && Math.abs(z) < 75) continue;

    const y = sampleMacroTerrainMeshY(x, z, scenario).y;
    if (!Number.isFinite(y) || y < 0.45) continue;

    if (y > 1150) {
      const id = pickFrom(rng, alpineCrags);
      const isCliff = ASSET_SPEC_MAP.get(id)!.category === 'cliff';
      tryPlaceAt(id, x, z, isCliff ? 1.1 : 2.2, isCliff ? 2.4 : 5.2, 0.18, 10, 1.75);
    } else if (y > 320) {
      const useRock = rng() < 0.34;
      const id = useRock ? pickFrom(rng, alpineCrags) : pickFrom(rng, alpineShrubsAndConifers);
      const isCliff = ASSET_SPEC_MAP.get(id)!.category === 'cliff';
      tryPlaceAt(
        id,
        x,
        z,
        isCliff ? 1.0 : 1.8,
        isCliff ? 1.9 : 4.0,
        0.12,
        8,
        isCliff ? 1.65 : 1.2
      );
    } else {
      const id = pickFrom(rng, valleyMixed);
      const isTree = ASSET_SPEC_MAP.get(id)!.category === 'tree';
      tryPlaceAt(id, x, z, isTree ? 1.5 : 1.4, isTree ? 3.4 : 3.2, 0.1, 5, 1.15);
    }
  }

  const cells: MapCellBucket[] = [];
  for (const c of cellMap.values()) {
    const byAsset = new Map<PolyhavenAssetId, Float32Array>();
    for (const [id, arr] of c.lists.entries()) {
      byAsset.set(id, new Float32Array(arr));
    }
    const midY = (c.minY + c.maxY) * 0.5;
    const halfH = Math.max(120, (c.maxY - c.minY) * 0.5 + 80);
    cells.push({
      cx: c.cx,
      cz: c.cz,
      cy: midY,
      radius: Math.hypot(CELL_SIZE * 0.72, halfH),
      byAsset,
    });
  }

  return { cells, totalCount };
}

const _projScreenMat = new THREE.Matrix4();
const _frustum = new THREE.Frustum();
const _cellSphere = new THREE.Sphere();
const _dummy = new THREE.Object3D();
const _curCamDir = new THREE.Vector3();

export function createPolyhavenNatureSystem(
  scenario: ScenarioDefinition,
  anisotropy: number,
  isSoftwareGl: boolean
): PolyhavenNatureSystem {
  const group = new THREE.Group();
  group.name = 'PolyhavenNatureWorld';

  const geometriesToDispose = new Set<THREE.BufferGeometry>();
  const materialsToDispose = new Set<THREE.Material>();
  const texturesToDispose = new Set<THREE.Texture>();
  const wind: PolyhavenWindUniforms = {
    uTime: { value: 0 },
    uWindSpeed: { value: 3.2 },
    uWindDir: { value: new THREE.Vector2(Math.cos(0.72), Math.sin(0.72)).normalize() },
  };

  const { cells, totalCount } = buildMapWidePlacementCells(scenario);
  const loadedAssets = new Map<PolyhavenAssetId, LoadedAssetRuntime>();

  const lastCamPos = new THREE.Vector3(999999, 999999, 999999);
  const lastCamDir = new THREE.Vector3(0, 0, 1);
  let lastKnownCam: THREE.Camera | null = null;
  let forceRestream = false;

  const abortController = new AbortController();
  const pendingTimers = new Set<number>();
  let disposed = false;

  const schedule = (fn: () => void, ms: number) => {
    const id = window.setTimeout(() => {
      pendingTimers.delete(id);
      if (!disposed) fn();
    }, ms);
    pendingTimers.add(id);
    return id;
  };

  async function decodeImageBlobToTexture(blob: Blob): Promise<THREE.Texture> {
    if (typeof createImageBitmap === 'function') {
      try {
        const bitmap = await createImageBitmap(blob, {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        });
        const tex = new THREE.Texture(bitmap);
        tex.needsUpdate = true;
        return tex;
      } catch {
        // Fall through to HTMLImageElement for JPEGs rejected by createImageBitmap options/EXIF
      }
    }

    const objectUrl = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.decoding = 'async';
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('HTMLImageElement failed to decode texture blob'));
        el.src = objectUrl;
      });
      const tex = new THREE.Texture(img);
      tex.needsUpdate = true;
      return tex;
    } finally {
      URL.revokeObjectURL(objectUrl);
    }
  }

  class ResilientTextureLoader extends THREE.Loader<THREE.Texture> {
    override load(
      url: string,
      onLoad: (data: THREE.Texture) => void,
      _onProgress?: (event: ProgressEvent) => void,
      onError?: (err: unknown) => void
    ): void {
      const resolvedUrl = url;
      this.manager.itemStart(resolvedUrl);

      (async () => {
        let lastErr: unknown;
        const maxAttempts = 3;
        for (let attempt = 0; attempt < maxAttempts; attempt++) {
          if (disposed || abortController.signal.aborted) {
            this.manager.itemEnd(resolvedUrl);
            return;
          }
          try {
            const res = await fetch(resolvedUrl, {
              signal: abortController.signal,
              credentials: 'same-origin',
              cache: 'default',
            });
            if (!res.ok) {
              throw new Error(`HTTP ${res.status} for ${resolvedUrl}`);
            }
            const ct = res.headers.get('content-type') || '';
            if (ct && !ct.startsWith('image/') && ct !== 'application/octet-stream') {
              throw new Error(`Unexpected content-type "${ct}" for ${resolvedUrl}`);
            }
            const blob = await res.blob();
            if (blob.size === 0) {
              throw new Error(`Empty image blob for ${resolvedUrl}`);
            }
            if (disposed || abortController.signal.aborted) {
              this.manager.itemEnd(resolvedUrl);
              return;
            }
            const tex = await decodeImageBlobToTexture(blob);
            if (disposed || abortController.signal.aborted) {
              tex.dispose();
              this.manager.itemEnd(resolvedUrl);
              return;
            }
            onLoad(tex);
            this.manager.itemEnd(resolvedUrl);
            return;
          } catch (err) {
            if ((err as { name?: string })?.name === 'AbortError' || disposed) {
              this.manager.itemEnd(resolvedUrl);
              return;
            }
            lastErr = err;
            if (attempt < maxAttempts - 1) {
              await new Promise<void>((resolve) => {
                const t = window.setTimeout(() => {
                  pendingTimers.delete(t);
                  resolve();
                }, 320 * (attempt + 1) * (attempt + 1));
                pendingTimers.add(t);
              });
            }
          }
        }
        this.manager.itemError(resolvedUrl);
        this.manager.itemEnd(resolvedUrl);
        onError?.(lastErr);
      })();
    }
  }

  const loadingManager = new THREE.LoadingManager();
  loadingManager.addHandler(/\.(jpe?g|png|webp)$/i, new ResilientTextureLoader(loadingManager));
  const loader = new GLTFLoader(loadingManager);

  function streamVisibleCells(cam: THREE.Camera) {
    cam.updateMatrixWorld();
    _projScreenMat.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    _frustum.setFromProjectionMatrix(_projScreenMat);

    const camX = cam.position.x;
    const camY = cam.position.y;
    const camZ = cam.position.z;

    for (const runtime of loadedAssets.values()) {
      runtime.poolCounts.fill(0);
    }

    const visibleCells: { cell: MapCellBucket; dist: number }[] = [];
    for (let i = 0; i < cells.length; i++) {
      const cell = cells[i];
      _cellSphere.center.set(cell.cx, cell.cy, cell.cz);
      _cellSphere.radius = cell.radius;
      if (!_frustum.intersectsSphere(_cellSphere)) continue;
      const d = Math.hypot(cell.cx - camX, cell.cy - camY, cell.cz - camZ);
      visibleCells.push({ cell, dist: d });
    }
    visibleCells.sort((a, b) => a.dist - b.dist);

    for (let c = 0; c < visibleCells.length; c++) {
      const { cell, dist } = visibleCells[c];
      for (const [id, data] of cell.byAsset.entries()) {
        const runtime = loadedAssets.get(id);
        if (!runtime) continue;
        if (dist > runtime.spec.maxDrawDist + cell.radius) continue;

        const varCount = runtime.variants.length;
        if (varCount === 0) continue;
        const cap = runtime.effectiveCap;
        const count = data.length / INSTANCE_STRIDE;

        for (let i = 0; i < count; i++) {
          const off = i * INSTANCE_STRIDE;
          const vIdx = Math.min(varCount - 1, Math.floor(data[off + 7] * varCount));
          const cur = runtime.poolCounts[vIdx];
          if (cur >= cap) continue;

          _dummy.position.set(data[off], data[off + 1], data[off + 2]);
          _dummy.rotation.set(data[off + 3], data[off + 4], data[off + 5]);
          _dummy.scale.setScalar(data[off + 6]);
          _dummy.updateMatrix();

          const partPools = runtime.pools[vIdx];
          for (let p = 0; p < partPools.length; p++) {
            partPools[p].setMatrixAt(cur, _dummy.matrix);
          }
          runtime.poolCounts[vIdx] = cur + 1;
        }
      }
    }

    for (const runtime of loadedAssets.values()) {
      for (let v = 0; v < runtime.pools.length; v++) {
        const cnt = runtime.poolCounts[v];
        const partPools = runtime.pools[v];
        for (let p = 0; p < partPools.length; p++) {
          const inst = partPools[p];
          inst.count = cnt;
          if (cnt > 0) {
            inst.instanceMatrix.needsUpdate = true;
          }
        }
      }
    }
  }

  const queue = [...POLYHAVEN_ASSETS].sort((a, b) => a.priority - b.priority);
  let cursor = 0;
  const MAX_CONCURRENT = isSoftwareGl ? 1 : 2;

  function loadAssetWithRetry(spec: PolyhavenAssetSpec, attempt = 0) {
    if (disposed || abortController.signal.aborted) return;
    const url = `/models/polyhaven/${spec.id}/${spec.id}.gltf`;

    loader.load(
      url,
      (gltf) => {
        if (disposed) {
          gltf.scene.traverse((obj) => {
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              m.geometry?.dispose();
              const mats = Array.isArray(m.material) ? m.material : [m.material];
              mats.forEach((mat) => mat?.dispose());
            }
          });
          loadNext();
          return;
        }

        const variants = extractNormalizedVariantGroups(
          gltf.scene,
          spec,
          anisotropy,
          geometriesToDispose,
          materialsToDispose,
          texturesToDispose,
          wind
        );

        if (variants.length > 0) {
          const effectiveCap = isSoftwareGl
            ? spec.id === 'pine_sapling_small'
              ? 3
              : Math.max(3, Math.round(spec.poolCap * 0.22))
            : spec.poolCap;
          const pools: THREE.InstancedMesh[][] = [];
          const poolCounts: number[] = [];

          variants.forEach((variant, vIdx) => {
            const partMeshes: THREE.InstancedMesh[] = [];
            variant.parts.forEach((part, pIdx) => {
              const inst = new THREE.InstancedMesh(part.geometry, part.material, effectiveCap);
              inst.name = `polyhaven_${spec.id}_v${vIdx}_p${pIdx}`;
              inst.count = 0;
              inst.frustumCulled = false;
              inst.castShadow = !isSoftwareGl && spec.category !== 'grass';
              inst.receiveShadow = true;
              group.add(inst);
              partMeshes.push(inst);
            });
            pools.push(partMeshes);
            poolCounts.push(0);
          });

          loadedAssets.set(spec.id, {
            spec,
            effectiveCap,
            variants,
            pools,
            poolCounts,
          });
          forceRestream = true;
          if (lastKnownCam) {
            streamVisibleCells(lastKnownCam);
            forceRestream = false;
          }
        }

        loadNext();
      },
      undefined,
      (err) => {
        if (disposed || abortController.signal.aborted) return;
        if (attempt < 1) {
          schedule(() => loadAssetWithRetry(spec, attempt + 1), 600);
          return;
        }
        console.warn(`[PolyhavenNature] Failed to load ${spec.id}:`, err);
        loadNext();
      }
    );
  }

  function loadNext() {
    if (disposed || abortController.signal.aborted || cursor >= queue.length) return;
    const spec = queue[cursor++];
    loadAssetWithRetry(spec, 0);
  }

  // Brief startup defer lets React StrictMode's instant unmount cancel throwaway requests
  schedule(() => {
    for (let i = 0; i < MAX_CONCURRENT; i++) {
      loadNext();
    }
  }, isSoftwareGl ? 180 : 60);

  return {
    group,
    setRefractionPass: (inRefraction: boolean) => {
      group.visible = !inRefraction;
    },
    update: (
      camera: THREE.Camera,
      elapsed = 0,
      windSpeedMps = 3.2,
      windAngleRad = 0.72
    ) => {
      wind.uTime.value = elapsed;
      wind.uWindSpeed.value = windSpeedMps;
      wind.uWindDir.value.set(Math.cos(windAngleRad), Math.sin(windAngleRad)).normalize();
      lastKnownCam = camera;
      camera.getWorldDirection(_curCamDir);
      const movedSq = camera.position.distanceToSquared(lastCamPos);
      const turnedDot = _curCamDir.dot(lastCamDir);
      if (forceRestream || movedSq > 144 || turnedDot < 0.994) {
        lastCamPos.copy(camera.position);
        lastCamDir.copy(_curCamDir);
        forceRestream = false;
        streamVisibleCells(camera);
      }
    },
    getLoadedCount: () => loadedAssets.size,
    getTotalPlacementCount: () => totalCount,
    dispose: () => {
      disposed = true;
      abortController.abort();
      pendingTimers.forEach((id) => window.clearTimeout(id));
      pendingTimers.clear();
      for (const runtime of loadedAssets.values()) {
        for (const partPools of runtime.pools) {
          for (const inst of partPools) {
            group.remove(inst);
            inst.dispose();
          }
        }
      }
      loadedAssets.clear();
      geometriesToDispose.forEach((g) => g.dispose());
      geometriesToDispose.clear();
      materialsToDispose.forEach((m) => m.dispose());
      materialsToDispose.clear();
      texturesToDispose.forEach((t) => t.dispose());
      texturesToDispose.clear();
    },
  };
}
