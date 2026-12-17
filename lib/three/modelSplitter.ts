'use client';

import * as THREE from 'three';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import { loadGltfFromArrayBuffer, disposeThreeObject } from './gltfLoader';

export type SplitAxisMode = 'auto' | 'x' | 'y' | 'z';

export type SplitRole = 'drone' | 'tower';

export interface SplitPartSummary {
  index: 0 | 1;
  suggestedRole: SplitRole;
  suggestedLabelUz: string;
  triangleCount: number;
  width: number;
  height: number;
  depth: number;
  minY: number;
  maxY: number;
  centerX: number;
  centerY: number;
  centerZ: number;
}

export interface SplitPartOutput {
  summary: SplitPartSummary;
  glbBuffer: ArrayBuffer;
}

export interface SplitModelResult {
  strategyUsed: 'connected_components' | 'axis_valley' | 'axis_cut';
  axisUsed: 'x' | 'y' | 'z' | 'components';
  componentCount: number;
  totalTriangles: number;
  parts: [SplitPartOutput, SplitPartOutput];
}

export interface SplitModelOptions {
  axisMode?: SplitAxisMode;
  /** Ratio in [0.15, 0.85] used when axisMode is 'x' | 'y' | 'z' and manualRatio is provided */
  splitRatio?: number | null;
  /** Optional custom base name used only for metadata naming inside the GLB scene */
  baseName?: string;
}

interface ExtractedTriangle {
  meshIdx: number;
  matIdx: number;
  p0: number;
  p1: number;
  p2: number;
  cx: number;
  cy: number;
  cz: number;
}

interface ComponentStats {
  id: number;
  triIndices: number[];
  minX: number;
  minY: number;
  minZ: number;
  maxX: number;
  maxY: number;
  maxZ: number;
  cx: number;
  cy: number;
  cz: number;
}

class UnionFind {
  parent: Int32Array;
  rank: Uint8Array;

  constructor(n: number) {
    this.parent = new Int32Array(n);
    this.rank = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      this.parent[i] = i;
    }
  }

  find(x: number): number {
    let root = x;
    while (this.parent[root] !== root) {
      root = this.parent[root];
    }
    let curr = x;
    while (curr !== root) {
      const next = this.parent[curr];
      this.parent[curr] = root;
      curr = next;
    }
    return root;
  }

  union(a: number, b: number): void {
    const ra = this.find(a);
    const rb = this.find(b);
    if (ra === rb) return;
    if (this.rank[ra] < this.rank[rb]) {
      this.parent[ra] = rb;
    } else if (this.rank[ra] > this.rank[rb]) {
      this.parent[rb] = ra;
    } else {
      this.parent[rb] = ra;
      this.rank[ra]++;
    }
  }
}

function aabbDistanceSq(a: ComponentStats, b: ComponentStats): number {
  const dx = a.maxX < b.minX ? b.minX - a.maxX : b.maxX < a.minX ? a.minX - b.maxX : 0;
  const dy = a.maxY < b.minY ? b.minY - a.maxY : b.maxY < a.minY ? a.minY - b.maxY : 0;
  const dz = a.maxZ < b.minZ ? b.minZ - a.maxZ : b.maxZ < a.minZ ? a.minZ - b.maxZ : 0;
  return dx * dx + dy * dy + dz * dz;
}

function pointToAabbDistanceSq(
  px: number,
  py: number,
  pz: number,
  box: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number }
): number {
  const dx = px < box.minX ? box.minX - px : px > box.maxX ? px - box.maxX : 0;
  const dy = py < box.minY ? box.minY - py : py > box.maxY ? py - box.maxY : 0;
  const dz = pz < box.minZ ? box.minZ - pz : pz > box.maxZ ? pz - box.maxZ : 0;
  return dx * dx + dy * dy + dz * dz;
}

function cloneSafeMaterial(mat: THREE.Material | undefined): THREE.Material {
  if (!mat) {
    return new THREE.MeshStandardMaterial({
      color: 0xcbd5e1,
      roughness: 0.65,
      metalness: 0.2,
    });
  }
  const cloned = mat.clone();
  cloned.needsUpdate = true;
  return cloned;
}

function computeTowerLikenessScore(
  stats: {
    width: number;
    height: number;
    depth: number;
    minY: number;
    maxY: number;
    centerY: number;
  },
  overallMinY: number,
  overallHeight: number
): number {
  const horizSpan = Math.max(1e-4, Math.max(stats.width, stats.depth));
  const slenderness = stats.height / horizSpan; // Tower >> 1.0, Drone typically < 0.75
  const heightShare = stats.height / Math.max(1e-4, overallHeight);
  const baseElevationNorm = (stats.minY - overallMinY) / Math.max(1e-4, overallHeight);
  const centerElevationNorm = (stats.centerY - overallMinY) / Math.max(1e-4, overallHeight);

  // Communications tower: tall/slender, large vertical span, grounded near minY.
  // Drone: compact/wider vertically flat profile, or elevated above ground.
  return slenderness * 2.2 + heightShare * 1.4 - baseElevationNorm * 1.8 - centerElevationNorm * 0.4;
}

function findValleyCut(
  tris: ExtractedTriangle[],
  axis: 'x' | 'y' | 'z',
  minVal: number,
  maxVal: number
): { cutVal: number; score: number } {
  const span = Math.max(1e-5, maxVal - minVal);
  const bins = 64;
  const counts = new Int32Array(bins);

  for (let i = 0; i < tris.length; i++) {
    const v = axis === 'x' ? tris[i].cx : axis === 'y' ? tris[i].cy : tris[i].cz;
    const t = Math.max(0, Math.min(0.9999, (v - minVal) / span));
    counts[Math.floor(t * bins)]++;
  }

  const prefix = new Int32Array(bins + 1);
  for (let b = 0; b < bins; b++) {
    prefix[b + 1] = prefix[b] + counts[b];
  }

  const minSideTris = Math.max(4, Math.floor(tris.length * 0.04));
  let bestBin = Math.floor(bins / 2);
  let bestScore = Infinity;

  const startBin = Math.max(4, Math.floor(bins * 0.14));
  const endBin = Math.min(bins - 4, Math.floor(bins * 0.86));

  for (let b = startBin; b <= endBin; b++) {
    const leftCount = prefix[b];
    const rightCount = tris.length - leftCount;
    if (leftCount < minSideTris || rightCount < minSideTris) continue;

    // Local cross-section density around bin b (3-bin window)
    const density =
      (counts[Math.max(0, b - 1)] + counts[b] + counts[Math.min(bins - 1, b + 1)]) /
      Math.max(1, tris.length);
    const balance = Math.abs(leftCount - rightCount) / Math.max(1, tris.length);
    // Prefer zero-density gaps strongly, with mild balance tie-breaker
    const score = density * 6.0 + balance * 0.18;
    if (score < bestScore) {
      bestScore = score;
      bestBin = b;
    }
  }

  return {
    cutVal: minVal + ((bestBin + 0.5) / bins) * span,
    score: bestScore,
  };
}

export async function splitGltfModelIntoTwoParts(
  buffer: ArrayBuffer,
  options: SplitModelOptions = {}
): Promise<SplitModelResult> {
  const axisMode: SplitAxisMode = options.axisMode ?? 'auto';
  const splitRatio =
    typeof options.splitRatio === 'number' && Number.isFinite(options.splitRatio)
      ? Math.max(0.15, Math.min(0.85, options.splitRatio))
      : null;

  const root = await loadGltfFromArrayBuffer(buffer);
  root.position.set(0, 0, 0);
  root.rotation.set(0, 0, 0);
  root.scale.set(1, 1, 1);
  root.updateMatrixWorld(true);

  const materials: THREE.Material[] = [];
  const matKeyToIdx = new Map<string, number>();

  const registerMaterial = (mat: THREE.Material | undefined): number => {
    const uuid = mat?.uuid ?? '__default__';
    const existing = matKeyToIdx.get(uuid);
    if (existing !== undefined) return existing;
    const idx = materials.length;
    materials.push(cloneSafeMaterial(mat));
    matKeyToIdx.set(uuid, idx);
    return idx;
  };

  interface MeshBakedBuffers {
    pos: Float32Array;
    norm: Float32Array | null;
    uv: Float32Array | null;
    color: Float32Array | null;
    colorItemSize: number;
    vertexCount: number;
  }

  const meshBuffers: MeshBakedBuffers[] = [];
  const tris: ExtractedTriangle[] = [];
  const vPos = new THREE.Vector3();
  const vNorm = new THREE.Vector3();
  const normalMat = new THREE.Matrix3();

  let minX = Infinity;
  let minY = Infinity;
  let minZ = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let maxZ = -Infinity;

  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh) return;
    const mesh = obj as THREE.Mesh;
    const geo = mesh.geometry;
    if (!geo) return;

    const posAttr = geo.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!posAttr || posAttr.count < 3) return;

    const normAttr = geo.getAttribute('normal') as THREE.BufferAttribute | undefined;
    const uvAttr = geo.getAttribute('uv') as THREE.BufferAttribute | undefined;
    const colorAttr = geo.getAttribute('color') as THREE.BufferAttribute | undefined;

    const meshIdx = meshBuffers.length;
    const vertexCount = posAttr.count;
    const worldPos = new Float32Array(vertexCount * 3);
    const worldNorm = normAttr ? new Float32Array(vertexCount * 3) : null;
    const uvCopy = uvAttr ? new Float32Array(vertexCount * 2) : null;
    const colorItemSize = colorAttr ? Math.min(4, Math.max(3, colorAttr.itemSize)) : 0;
    const colorCopy = colorAttr ? new Float32Array(vertexCount * colorItemSize) : null;

    normalMat.getNormalMatrix(mesh.matrixWorld);

    for (let i = 0; i < vertexCount; i++) {
      vPos.fromBufferAttribute(posAttr, i).applyMatrix4(mesh.matrixWorld);
      worldPos[i * 3] = vPos.x;
      worldPos[i * 3 + 1] = vPos.y;
      worldPos[i * 3 + 2] = vPos.z;

      if (vPos.x < minX) minX = vPos.x;
      if (vPos.y < minY) minY = vPos.y;
      if (vPos.z < minZ) minZ = vPos.z;
      if (vPos.x > maxX) maxX = vPos.x;
      if (vPos.y > maxY) maxY = vPos.y;
      if (vPos.z > maxZ) maxZ = vPos.z;

      if (worldNorm && normAttr) {
        vNorm.fromBufferAttribute(normAttr, i).applyMatrix3(normalMat).normalize();
        worldNorm[i * 3] = vNorm.x;
        worldNorm[i * 3 + 1] = vNorm.y;
        worldNorm[i * 3 + 2] = vNorm.z;
      }

      if (uvCopy && uvAttr) {
        uvCopy[i * 2] = uvAttr.getX(i);
        uvCopy[i * 2 + 1] = uvAttr.getY(i);
      }

      if (colorCopy && colorAttr) {
        colorCopy[i * colorItemSize] = colorAttr.getX(i);
        colorCopy[i * colorItemSize + 1] = colorAttr.getY(i);
        colorCopy[i * colorItemSize + 2] = colorAttr.getZ(i);
        if (colorItemSize === 4) {
          colorCopy[i * colorItemSize + 3] = colorAttr.getW(i);
        }
      }
    }

    meshBuffers.push({
      pos: worldPos,
      norm: worldNorm,
      uv: uvCopy,
      color: colorCopy,
      colorItemSize,
      vertexCount,
    });

    const rawMats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const indexAttr = geo.getIndex();
    const groups =
      geo.groups && geo.groups.length > 0
        ? geo.groups
        : [
            {
              start: 0,
              count: indexAttr ? indexAttr.count : vertexCount,
              materialIndex: 0,
            },
          ];

    for (const grp of groups) {
      const mat = rawMats[grp.materialIndex ?? 0] ?? rawMats[0];
      const matIdx = registerMaterial(mat);
      const start = Math.max(0, grp.start);
      const end = Math.min(indexAttr ? indexAttr.count : vertexCount, start + grp.count);

      for (let t = start; t + 2 < end; t += 3) {
        const i0 = indexAttr ? indexAttr.getX(t) : t;
        const i1 = indexAttr ? indexAttr.getX(t + 1) : t + 1;
        const i2 = indexAttr ? indexAttr.getX(t + 2) : t + 2;
        if (i0 >= vertexCount || i1 >= vertexCount || i2 >= vertexCount) continue;

        const cx = (worldPos[i0 * 3] + worldPos[i1 * 3] + worldPos[i2 * 3]) / 3;
        const cy = (worldPos[i0 * 3 + 1] + worldPos[i1 * 3 + 1] + worldPos[i2 * 3 + 1]) / 3;
        const cz = (worldPos[i0 * 3 + 2] + worldPos[i1 * 3 + 2] + worldPos[i2 * 3 + 2]) / 3;

        tris.push({ meshIdx, matIdx, p0: i0, p1: i1, p2: i2, cx, cy, cz });
      }
    }
  });

  if (tris.length < 2) {
    disposeThreeObject(root);
    throw new Error("Modelda ajratish uchun yetarli 3D uchburchak (mesh) topilmadi.");
  }

  const overallSpan = Math.max(1e-4, maxX - minX, maxY - minY, maxZ - minZ);
  const overallHeight = Math.max(1e-4, maxY - minY);

  let clusterA: number[] = [];
  let clusterB: number[] = [];
  let strategyUsed: SplitModelResult['strategyUsed'] = 'connected_components';
  let axisUsed: SplitModelResult['axisUsed'] = 'components';
  let componentCount = 1;

  if (axisMode === 'auto') {
    // 1. Spatial vertex welding + Union-Find over triangles
    const eps = Math.max(1e-5, overallSpan * 1.8e-4);
    const invEps = 1 / eps;
    const uf = new UnionFind(tris.length);
    const vertexFirstTri = new Map<string, number>();

    const weldKey = (meshIdx: number, vIdx: number): string => {
      const p = meshBuffers[meshIdx].pos;
      const qx = Math.round((p[vIdx * 3] - minX) * invEps);
      const qy = Math.round((p[vIdx * 3 + 1] - minY) * invEps);
      const qz = Math.round((p[vIdx * 3 + 2] - minZ) * invEps);
      return `${qx},${qy},${qz}`;
    };

    for (let ti = 0; ti < tris.length; ti++) {
      const tr = tris[ti];
      const keys = [
        weldKey(tr.meshIdx, tr.p0),
        weldKey(tr.meshIdx, tr.p1),
        weldKey(tr.meshIdx, tr.p2),
      ];
      for (let k = 0; k < 3; k++) {
        const first = vertexFirstTri.get(keys[k]);
        if (first === undefined) {
          vertexFirstTri.set(keys[k], ti);
        } else {
          uf.union(first, ti);
        }
      }
    }

    const compMap = new Map<number, ComponentStats>();
    for (let ti = 0; ti < tris.length; ti++) {
      const r = uf.find(ti);
      let comp = compMap.get(r);
      const tr = tris[ti];
      const mb = meshBuffers[tr.meshIdx].pos;
      if (!comp) {
        comp = {
          id: r,
          triIndices: [],
          minX: Infinity,
          minY: Infinity,
          minZ: Infinity,
          maxX: -Infinity,
          maxY: -Infinity,
          maxZ: -Infinity,
          cx: 0,
          cy: 0,
          cz: 0,
        };
        compMap.set(r, comp);
      }
      comp.triIndices.push(ti);
      comp.cx += tr.cx;
      comp.cy += tr.cy;
      comp.cz += tr.cz;
      const verts = [tr.p0, tr.p1, tr.p2];
      for (let v = 0; v < 3; v++) {
        const vx = mb[verts[v] * 3];
        const vy = mb[verts[v] * 3 + 1];
        const vz = mb[verts[v] * 3 + 2];
        if (vx < comp.minX) comp.minX = vx;
        if (vy < comp.minY) comp.minY = vy;
        if (vz < comp.minZ) comp.minZ = vz;
        if (vx > comp.maxX) comp.maxX = vx;
        if (vy > comp.maxY) comp.maxY = vy;
        if (vz > comp.maxZ) comp.maxZ = vz;
      }
    }

    const components = Array.from(compMap.values());
    for (const c of components) {
      const n = Math.max(1, c.triIndices.length);
      c.cx /= n;
      c.cy /= n;
      c.cz /= n;
    }
    components.sort((a, b) => b.triIndices.length - a.triIndices.length);
    componentCount = components.length;

    // Require a meaningful second component (>= 0.8% of triangles or >= 12 triangles)
    const significantThreshold = Math.max(8, Math.floor(tris.length * 0.008));
    const significant = components.filter((c) => c.triIndices.length >= significantThreshold);

    if (significant.length >= 2) {
      const anchorA = significant[0];
      let anchorB = significant[1];
      let bestPairScore = -1;

      for (let i = 1; i < significant.length; i++) {
        const cand = significant[i];
        const distAabb = Math.sqrt(aabbDistanceSq(anchorA, cand));
        const distCent = Math.hypot(cand.cx - anchorA.cx, cand.cy - anchorA.cy, cand.cz - anchorA.cz);
        const sep = distAabb * 0.7 + distCent * 0.3;
        const sizeWeight = Math.pow(
          Math.min(cand.triIndices.length, tris.length * 0.35),
          0.42
        );
        const score = sep * sizeWeight;
        if (score > bestPairScore) {
          bestPairScore = score;
          anchorB = cand;
        }
      }

      const boxA = {
        minX: anchorA.minX,
        minY: anchorA.minY,
        minZ: anchorA.minZ,
        maxX: anchorA.maxX,
        maxY: anchorA.maxY,
        maxZ: anchorA.maxZ,
      };
      const boxB = {
        minX: anchorB.minX,
        minY: anchorB.minY,
        minZ: anchorB.minZ,
        maxX: anchorB.maxX,
        maxY: anchorB.maxY,
        maxZ: anchorB.maxZ,
      };

      const expandBox = (
        box: typeof boxA,
        comp: ComponentStats
      ) => {
        box.minX = Math.min(box.minX, comp.minX);
        box.minY = Math.min(box.minY, comp.minY);
        box.minZ = Math.min(box.minZ, comp.minZ);
        box.maxX = Math.max(box.maxX, comp.maxX);
        box.maxY = Math.max(box.maxY, comp.maxY);
        box.maxZ = Math.max(box.maxZ, comp.maxZ);
      };

      for (const ti of anchorA.triIndices) clusterA.push(ti);
      for (const ti of anchorB.triIndices) clusterB.push(ti);

      // Assign remaining components by nearest AABB distance to Cluster A vs Cluster B
      for (const comp of components) {
        if (comp.id === anchorA.id || comp.id === anchorB.id) continue;
        const dA = pointToAabbDistanceSq(comp.cx, comp.cy, comp.cz, boxA);
        const dB = pointToAabbDistanceSq(comp.cx, comp.cy, comp.cz, boxB);
        if (dA <= dB) {
          for (const ti of comp.triIndices) clusterA.push(ti);
          expandBox(boxA, comp);
        } else {
          for (const ti of comp.triIndices) clusterB.push(ti);
          expandBox(boxB, comp);
        }
      }
    }
  }

  // Fallback or explicit axis cut
  if (clusterA.length === 0 || clusterB.length === 0 || axisMode !== 'auto') {
    clusterA = [];
    clusterB = [];

    if (axisMode !== 'auto') {
      const axis = axisMode;
      axisUsed = axis;
      const axisMin = axis === 'x' ? minX : axis === 'y' ? minY : minZ;
      const axisMax = axis === 'x' ? maxX : axis === 'y' ? maxY : maxZ;
      let cutVal: number;
      if (splitRatio !== null) {
        strategyUsed = 'axis_cut';
        cutVal = axisMin + (axisMax - axisMin) * splitRatio;
      } else {
        strategyUsed = 'axis_valley';
        cutVal = findValleyCut(tris, axis, axisMin, axisMax).cutVal;
      }

      for (let ti = 0; ti < tris.length; ti++) {
        const val = axis === 'x' ? tris[ti].cx : axis === 'y' ? tris[ti].cy : tris[ti].cz;
        if (val <= cutVal) {
          clusterA.push(ti);
        } else {
          clusterB.push(ti);
        }
      }
    } else {
      strategyUsed = 'axis_valley';
      const candX = findValleyCut(tris, 'x', minX, maxX);
      const candY = findValleyCut(tris, 'y', minY, maxY);
      const candZ = findValleyCut(tris, 'z', minZ, maxZ);

      let bestAxis: 'x' | 'y' | 'z' = 'x';
      let best = candX;
      if (candY.score < best.score) {
        best = candY;
        bestAxis = 'y';
      }
      if (candZ.score < best.score) {
        best = candZ;
        bestAxis = 'z';
      }

      axisUsed = bestAxis;
      for (let ti = 0; ti < tris.length; ti++) {
        const val =
          bestAxis === 'x' ? tris[ti].cx : bestAxis === 'y' ? tris[ti].cy : tris[ti].cz;
        if (val <= best.cutVal) {
          clusterA.push(ti);
        } else {
          clusterB.push(ti);
        }
      }
    }

    // Extreme edge guard: if manual ratio fell entirely on one side, split by median along chosen axis
    if (clusterA.length === 0 || clusterB.length === 0) {
      const medianAxis: 'x' | 'y' | 'z' = axisUsed;
      const sorted = Array.from({ length: tris.length }, (_, idx) => idx).sort((a, b) => {
        const va = medianAxis === 'x' ? tris[a].cx : medianAxis === 'y' ? tris[a].cy : tris[a].cz;
        const vb = medianAxis === 'x' ? tris[b].cx : medianAxis === 'y' ? tris[b].cy : tris[b].cz;
        return va - vb;
      });
      const mid = Math.max(1, Math.floor(sorted.length / 2));
      clusterA = sorted.slice(0, mid);
      clusterB = sorted.slice(mid);
    }
  }

  const buildNormalizedPartGroup = (triIndices: number[]) => {
    let pMinX = Infinity;
    let pMinY = Infinity;
    let pMinZ = Infinity;
    let pMaxX = -Infinity;
    let pMaxY = -Infinity;
    let pMaxZ = -Infinity;

    for (let i = 0; i < triIndices.length; i++) {
      const tr = tris[triIndices[i]];
      const pos = meshBuffers[tr.meshIdx].pos;
      const vs = [tr.p0, tr.p1, tr.p2];
      for (let v = 0; v < 3; v++) {
        const vx = pos[vs[v] * 3];
        const vy = pos[vs[v] * 3 + 1];
        const vz = pos[vs[v] * 3 + 2];
        if (vx < pMinX) pMinX = vx;
        if (vy < pMinY) pMinY = vy;
        if (vz < pMinZ) pMinZ = vz;
        if (vx > pMaxX) pMaxX = vx;
        if (vy > pMaxY) pMaxY = vy;
        if (vz > pMaxZ) pMaxZ = vz;
      }
    }

    const cx = (pMinX + pMaxX) * 0.5;
    const cy = (pMinY + pMaxY) * 0.5;
    const cz = (pMinZ + pMaxZ) * 0.5;

    // Group triangles by material index so each sub-mesh preserves its exact PBR material/textures
    const byMat = new Map<number, number[]>();
    for (let i = 0; i < triIndices.length; i++) {
      const ti = triIndices[i];
      const mIdx = tris[ti].matIdx;
      let list = byMat.get(mIdx);
      if (!list) {
        list = [];
        byMat.set(mIdx, list);
      }
      list.push(ti);
    }

    const partGroup = new THREE.Group();

    for (const [matIdx, matTris] of byMat.entries()) {
      const vertCount = matTris.length * 3;
      const positions = new Float32Array(vertCount * 3);
      let hasAllNormals = true;
      let hasAnyUv = false;
      let hasAnyColor = false;
      let colorSize = 3;

      for (let i = 0; i < matTris.length; i++) {
        const mb = meshBuffers[tris[matTris[i]].meshIdx];
        if (!mb.norm) hasAllNormals = false;
        if (mb.uv) hasAnyUv = true;
        if (mb.color) {
          hasAnyColor = true;
          colorSize = Math.max(colorSize, mb.colorItemSize);
        }
      }

      const normals = hasAllNormals ? new Float32Array(vertCount * 3) : null;
      const uvs = hasAnyUv ? new Float32Array(vertCount * 2) : null;
      const colors = hasAnyColor ? new Float32Array(vertCount * colorSize) : null;

      for (let i = 0; i < matTris.length; i++) {
        const tr = tris[matTris[i]];
        const mb = meshBuffers[tr.meshIdx];
        const vs = [tr.p0, tr.p1, tr.p2];

        for (let k = 0; k < 3; k++) {
          const srcV = vs[k];
          const dstV = i * 3 + k;

          // Center horizontally around (0, 0) and rest base flush at y = 0
          positions[dstV * 3] = mb.pos[srcV * 3] - cx;
          positions[dstV * 3 + 1] = mb.pos[srcV * 3 + 1] - pMinY;
          positions[dstV * 3 + 2] = mb.pos[srcV * 3 + 2] - cz;

          if (normals && mb.norm) {
            normals[dstV * 3] = mb.norm[srcV * 3];
            normals[dstV * 3 + 1] = mb.norm[srcV * 3 + 1];
            normals[dstV * 3 + 2] = mb.norm[srcV * 3 + 2];
          }

          if (uvs) {
            if (mb.uv) {
              uvs[dstV * 2] = mb.uv[srcV * 2];
              uvs[dstV * 2 + 1] = mb.uv[srcV * 2 + 1];
            }
          }

          if (colors) {
            if (mb.color) {
              colors[dstV * colorSize] = mb.color[srcV * mb.colorItemSize];
              colors[dstV * colorSize + 1] = mb.color[srcV * mb.colorItemSize + 1];
              colors[dstV * colorSize + 2] = mb.color[srcV * mb.colorItemSize + 2];
              if (colorSize === 4) {
                colors[dstV * colorSize + 3] =
                  mb.colorItemSize === 4 ? mb.color[srcV * mb.colorItemSize + 3] : 1;
              }
            } else {
              colors[dstV * colorSize] = 1;
              colors[dstV * colorSize + 1] = 1;
              colors[dstV * colorSize + 2] = 1;
              if (colorSize === 4) colors[dstV * colorSize + 3] = 1;
            }
          }
        }
      }

      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
      if (normals) {
        geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
      } else {
        geo.computeVertexNormals();
      }
      if (uvs) {
        geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      }
      if (colors) {
        geo.setAttribute('color', new THREE.BufferAttribute(colors, colorSize));
      }

      const partMesh = new THREE.Mesh(geo, cloneSafeMaterial(materials[matIdx]));
      partMesh.castShadow = true;
      partMesh.receiveShadow = true;
      partGroup.add(partMesh);
    }

    return {
      group: partGroup,
      stats: {
        triangleCount: triIndices.length,
        width: Math.max(1e-4, pMaxX - pMinX),
        height: Math.max(1e-4, pMaxY - pMinY),
        depth: Math.max(1e-4, pMaxZ - pMinZ),
        minY: pMinY,
        maxY: pMaxY,
        centerX: cx,
        centerY: cy,
        centerZ: cz,
      },
    };
  };

  const part0 = buildNormalizedPartGroup(clusterA);
  const part1 = buildNormalizedPartGroup(clusterB);

  const score0 = computeTowerLikenessScore(part0.stats, minY, overallHeight);
  const score1 = computeTowerLikenessScore(part1.stats, minY, overallHeight);

  const role0: SplitRole = score0 >= score1 ? 'tower' : 'drone';
  const role1: SplitRole = role0 === 'tower' ? 'drone' : 'tower';

  const baseName = options.baseName?.trim() || 'Model';
  part0.group.name = `${baseName}_${role0 === 'drone' ? 'Dron' : 'Aloqa_minorasi'}`;
  part1.group.name = `${baseName}_${role1 === 'drone' ? 'Dron' : 'Aloqa_minorasi'}`;

  const exporter = new GLTFExporter();
  const exportGlb = async (group: THREE.Group): Promise<ArrayBuffer> => {
    const result = await exporter.parseAsync(group, { binary: true });
    if (result instanceof ArrayBuffer) {
      return result;
    }
    throw new Error('GLB eksport natijasi ArrayBuffer emas.');
  };

  try {
    const [buf0, buf1] = await Promise.all([exportGlb(part0.group), exportGlb(part1.group)]);

    const out0: SplitPartOutput = {
      summary: {
        index: 0,
        suggestedRole: role0,
        suggestedLabelUz: role0 === 'drone' ? 'Dron' : 'Aloqa minorasi',
        ...part0.stats,
      },
      glbBuffer: buf0,
    };

    const out1: SplitPartOutput = {
      summary: {
        index: 1,
        suggestedRole: role1,
        suggestedLabelUz: role1 === 'drone' ? 'Dron' : 'Aloqa minorasi',
        ...part1.stats,
      },
      glbBuffer: buf1,
    };

    // Always return [Drone, Aloqa minorasi] order so UI is predictable
    const ordered: [SplitPartOutput, SplitPartOutput] =
      out0.summary.suggestedRole === 'drone' ? [out0, out1] : [out1, out0];

    return {
      strategyUsed,
      axisUsed,
      componentCount,
      totalTriangles: tris.length,
      parts: ordered,
    };
  } finally {
    disposeThreeObject(part0.group);
    disposeThreeObject(part1.group);
    for (const m of materials) {
      m.dispose();
    }
    disposeThreeObject(root);
  }
}
