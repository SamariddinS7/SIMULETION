import * as THREE from 'three';
import { sampleMacroTerrainMeshY } from '@/lib/sim/hydrology';
import { ScenarioDefinition } from '@/lib/sim/types';

export interface ModelFootprint {
  instanceId: string;
  centerX: number;
  centerZ: number;
  halfWidthM: number;
  halfDepthM: number;
  rotationRad: number;
  baseElevationY: number;
  blendDistanceM: number;
  gridRes?: number;
  gridHalfWidthM?: number;
  gridHalfDepthM?: number;
  sdfGrid?: Float32Array;
}

const DEFAULT_MASK_RES = 48;

export function computeModelFootprint(
  bbox: { minX: number; minZ: number; maxX: number; maxZ: number },
  uniformScale: number,
  anchorPos: { x: number; y: number; z: number },
  rotationDeg = 0,
  instanceId = 'default'
): ModelFootprint {
  const halfWidthM = Math.max(0.5, (bbox.maxX - bbox.minX) * 0.5 * uniformScale);
  const halfDepthM = Math.max(0.5, (bbox.maxZ - bbox.minZ) * 0.5 * uniformScale);
  const rotationRad = (rotationDeg * Math.PI) / 180;
  const blendDistanceM = Math.max(3.0, Math.min(18.0, Math.max(halfWidthM, halfDepthM) * 0.28));

  return {
    instanceId,
    centerX: anchorPos.x,
    centerZ: anchorPos.z,
    halfWidthM,
    halfDepthM,
    rotationRad,
    baseElevationY: anchorPos.y,
    blendDistanceM,
  };
}

// 1D Euclidean distance transform helper (Felzenszwalb & Huttenlocher parabolic lower envelope)
function edt1d(f: Float64Array, n: number, stepSq: number, out: Float64Array): void {
  const v = new Int32Array(n);
  const z = new Float64Array(n + 1);
  let k = 0;
  v[0] = 0;
  z[0] = -Infinity;
  z[1] = Infinity;

  for (let q = 1; q < n; q++) {
    let s = 0;
    while (true) {
      const vk = v[k];
      const denom = 2 * stepSq * (q - vk);
      s = (f[q] + q * q * stepSq - (f[vk] + vk * vk * stepSq)) / denom;
      if (s > z[k]) break;
      k--;
      if (k < 0) {
        k = 0;
        break;
      }
    }
    k++;
    v[k] = q;
    z[k] = s;
    z[k + 1] = Infinity;
  }

  k = 0;
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const d = (q - v[k]);
    out[q] = d * d * stepSq + f[v[k]];
  }
}

/**
 * Flood-fills exterior empty cells to preserve concave outer silhouettes while filling
 * interior hollow courtyard/room voids, then computes an exact metric 2D Euclidean SDF.
 */
export function buildFootprintSdfFromOccupancy(
  occInput: Uint8Array,
  res: number,
  gridHalfWidthM: number,
  gridHalfDepthM: number
): Float32Array {
  const total = res * res;
  const occ = Uint8Array.from(occInput);
  const visited = new Uint8Array(total);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;

  const tryPush = (idx: number) => {
    if (occ[idx] === 0 && visited[idx] === 0) {
      visited[idx] = 1;
      queue[tail++] = idx;
    }
  };

  for (let ix = 0; ix < res; ix++) {
    tryPush(ix);
    tryPush((res - 1) * res + ix);
  }
  for (let iz = 1; iz < res - 1; iz++) {
    tryPush(iz * res);
    tryPush(iz * res + (res - 1));
  }

  while (head < tail) {
    const idx = queue[head++];
    const ix = idx % res;
    const iz = (idx - ix) / res;
    if (ix > 0) tryPush(idx - 1);
    if (ix < res - 1) tryPush(idx + 1);
    if (iz > 0) tryPush(idx - res);
    if (iz < res - 1) tryPush(idx + res);
  }

  let hasAnyOcc = false;
  for (let i = 0; i < total; i++) {
    if (visited[i] === 0) {
      occ[i] = 1;
      hasAnyOcc = true;
    }
  }

  const sdf = new Float32Array(total);
  if (!hasAnyOcc) {
    sdf.fill(Math.max(gridHalfWidthM, gridHalfDepthM));
    return sdf;
  }

  const cellX = (2 * gridHalfWidthM) / Math.max(1, res - 1);
  const cellZ = (2 * gridHalfDepthM) / Math.max(1, res - 1);
  const stepXSq = cellX * cellX;
  const stepZSq = cellZ * cellZ;
  const INF = 1e12;

  const colBuf = new Float64Array(res);
  const colOut = new Float64Array(res);
  const tmpGrid = new Float64Array(total);

  for (let ix = 0; ix < res; ix++) {
    for (let iz = 0; iz < res; iz++) {
      colBuf[iz] = occ[iz * res + ix] ? 0 : INF;
    }
    edt1d(colBuf, res, stepZSq, colOut);
    for (let iz = 0; iz < res; iz++) {
      tmpGrid[iz * res + ix] = colOut[iz];
    }
  }

  const rowBuf = new Float64Array(res);
  const rowOut = new Float64Array(res);
  for (let iz = 0; iz < res; iz++) {
    const rowOff = iz * res;
    for (let ix = 0; ix < res; ix++) {
      rowBuf[ix] = tmpGrid[rowOff + ix];
    }
    edt1d(rowBuf, res, stepXSq, rowOut);
    for (let ix = 0; ix < res; ix++) {
      sdf[rowOff + ix] = Math.sqrt(Math.max(0, rowOut[ix]));
    }
  }

  return sdf;
}

export function sampleFootprintDistance(
  lx: number,
  lz: number,
  fp: ModelFootprint
): number {
  if (!fp.sdfGrid || !fp.gridRes || !fp.gridHalfWidthM || !fp.gridHalfDepthM) {
    const qx = Math.max(0, Math.abs(lx) - fp.halfWidthM);
    const qz = Math.max(0, Math.abs(lz) - fp.halfDepthM);
    return Math.hypot(qx, qz);
  }

  const res = fp.gridRes;
  const gw = fp.gridHalfWidthM;
  const gd = fp.gridHalfDepthM;

  const overX = Math.max(0, Math.abs(lx) - gw);
  const overZ = Math.max(0, Math.abs(lz) - gd);

  const clampedX = Math.max(-gw, Math.min(gw, lx));
  const clampedZ = Math.max(-gd, Math.min(gd, lz));

  const fx = ((clampedX + gw) / (2 * gw)) * (res - 1);
  const fz = ((clampedZ + gd) / (2 * gd)) * (res - 1);
  const ix0 = Math.min(res - 2, Math.max(0, Math.floor(fx)));
  const iz0 = Math.min(res - 2, Math.max(0, Math.floor(fz)));
  const tx = fx - ix0;
  const tz = fz - iz0;

  const g = fp.sdfGrid;
  const d00 = g[iz0 * res + ix0];
  const d10 = g[iz0 * res + ix0 + 1];
  const d01 = g[(iz0 + 1) * res + ix0];
  const d11 = g[(iz0 + 1) * res + ix0 + 1];

  const d0 = d00 * (1 - tx) + d10 * tx;
  const d1 = d01 * (1 - tx) + d11 * tx;
  const sdfVal = d0 * (1 - tz) + d1 * tz;

  // Treat very tiny interpolation (< 0.08 * cell) inside the silhouette as 0
  const cellPad = Math.min(gw, gd) / Math.max(1, res);
  const baseVal = sdfVal <= cellPad * 0.45 ? 0 : sdfVal;
  return overX > 0 || overZ > 0 ? baseVal + Math.hypot(overX, overZ) : baseVal;
}

function pointToSegmentDistSq(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): number {
  const abx = bx - ax;
  const abz = bz - az;
  const lenSq = abx * abx + abz * abz;
  if (lenSq < 1e-8) {
    const dx = px - ax;
    const dz = pz - az;
    return dx * dx + dz * dz;
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * abx + (pz - az) * abz) / lenSq));
  const cx = ax + abx * t;
  const cz = az + abz * t;
  const dx = px - cx;
  const dz = pz - cz;
  return dx * dx + dz * dz;
}

function rasterizeTriangleToGrid(
  occ: Uint8Array,
  res: number,
  gw: number,
  gd: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  cx: number,
  cz: number
): void {
  const minX = Math.min(ax, bx, cx);
  const maxX = Math.max(ax, bx, cx);
  const minZ = Math.min(az, bz, cz);
  const maxZ = Math.max(az, bz, cz);

  const cellX = (2 * gw) / Math.max(1, res - 1);
  const cellZ = (2 * gd) / Math.max(1, res - 1);
  const epsRad = Math.max(cellX, cellZ) * 0.65;
  const epsRadSq = epsRad * epsRad;

  const ix0 = Math.max(1, Math.floor(((minX - epsRad + gw) / (2 * gw)) * (res - 1)));
  const ix1 = Math.min(res - 2, Math.ceil(((maxX + epsRad + gw) / (2 * gw)) * (res - 1)));
  const iz0 = Math.max(1, Math.floor(((minZ - epsRad + gd) / (2 * gd)) * (res - 1)));
  const iz1 = Math.min(res - 2, Math.ceil(((maxZ + epsRad + gd) / (2 * gd)) * (res - 1)));

  const area = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);

  for (let iz = iz0; iz <= iz1; iz++) {
    const pz = -gd + (iz / (res - 1)) * (2 * gd);
    const rowOff = iz * res;
    for (let ix = ix0; ix <= ix1; ix++) {
      if (occ[rowOff + ix]) continue;
      const px = -gw + (ix / (res - 1)) * (2 * gw);

      let inside = false;
      if (Math.abs(area) > 1e-8) {
        const w0 = ((bx - px) * (cz - pz) - (cx - px) * (bz - pz)) / area;
        const w1 = ((cx - px) * (az - pz) - (ax - px) * (cz - pz)) / area;
        const w2 = 1 - w0 - w1;
        inside = w0 >= -0.02 && w1 >= -0.02 && w2 >= -0.02;
      }

      if (
        inside ||
        pointToSegmentDistSq(px, pz, ax, az, bx, bz) <= epsRadSq ||
        pointToSegmentDistSq(px, pz, bx, bz, cx, cz) <= epsRadSq ||
        pointToSegmentDistSq(px, pz, cx, cz, ax, az) <= epsRadSq
      ) {
        occ[rowOff + ix] = 1;
      }
    }
  }
}

const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();

/**
 * Extracts the true 2D silhouette of the bottom of a placed Three.js model
 * in local coordinates aligned with rotationDeg so terrain conforms strictly
 * to the exact 2D bottom shape.
 */
export function extractBottomFootprintMask(
  root: THREE.Object3D,
  anchorPos: { x: number; y: number; z: number },
  rotationDeg = 0,
  instanceId = 'default'
): ModelFootprint {
  root.updateMatrixWorld(true);
  const rotationRad = (rotationDeg * Math.PI) / 180;
  const cosInv = Math.cos(-rotationRad);
  const sinInv = Math.sin(-rotationRad);

  const toLocalXZ = (wx: number, wz: number): [number, number] => {
    const dx = wx - anchorPos.x;
    const dz = wz - anchorPos.z;
    return [dx * cosInv - dz * sinInv, dx * sinInv + dz * cosInv];
  };

  let minLx = Infinity;
  let maxLx = -Infinity;
  let minLz = Infinity;
  let maxLz = -Infinity;
  let minWy = Infinity;
  let maxWy = -Infinity;

  const meshes: THREE.Mesh[] = [];
  root.traverse((obj) => {
    if (!(obj as THREE.Mesh).isMesh || !obj.visible) return;
    const mesh = obj as THREE.Mesh;
    const pos = mesh.geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
    if (!pos || pos.count === 0) return;
    meshes.push(mesh);
    const step = pos.count > 12000 ? Math.ceil(pos.count / 12000) : 1;
    for (let i = 0; i < pos.count; i += step) {
      _vA.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrixWorld);
      if (_vA.y < minWy) minWy = _vA.y;
      if (_vA.y > maxWy) maxWy = _vA.y;
      const [lx, lz] = toLocalXZ(_vA.x, _vA.z);
      if (lx < minLx) minLx = lx;
      if (lx > maxLx) maxLx = lx;
      if (lz < minLz) minLz = lz;
      if (lz > maxLz) maxLz = lz;
    }
  });

  if (meshes.length === 0 || !Number.isFinite(minLx)) {
    return computeModelFootprint(
      { minX: -1, minZ: -1, maxX: 1, maxZ: 1 },
      1,
      anchorPos,
      rotationDeg,
      instanceId
    );
  }

  const halfWidthM = Math.max(0.5, Math.max(Math.abs(minLx), Math.abs(maxLx)));
  const halfDepthM = Math.max(0.5, Math.max(Math.abs(minLz), Math.abs(maxLz)));
  const worldHeight = Math.max(0.1, maxWy - minWy);
  const bottomSliceMaxY = minWy + Math.max(0.3, worldHeight * 0.16);
  const blendDistanceM = Math.max(3.0, Math.min(18.0, Math.max(halfWidthM, halfDepthM) * 0.28));

  const res = DEFAULT_MASK_RES;
  const gridHalfWidthM = halfWidthM * 1.12;
  const gridHalfDepthM = halfDepthM * 1.12;
  const occ = new Uint8Array(res * res);

  const rasterizeMeshes = (filterBottomSlice: boolean): boolean => {
    let hitAny = false;
    for (const mesh of meshes) {
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const index = mesh.geometry.getIndex();
      const triCount = index ? Math.floor(index.count / 3) : Math.floor(pos.count / 3);
      const triStep = triCount > 18000 ? Math.ceil(triCount / 18000) : 1;

      for (let t = 0; t < triCount; t += triStep) {
        const i0 = index ? index.getX(t * 3) : t * 3;
        const i1 = index ? index.getX(t * 3 + 1) : t * 3 + 1;
        const i2 = index ? index.getX(t * 3 + 2) : t * 3 + 2;

        _vA.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
        _vB.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
        _vC.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);

        if (
          filterBottomSlice &&
          _vA.y > bottomSliceMaxY &&
          _vB.y > bottomSliceMaxY &&
          _vC.y > bottomSliceMaxY
        ) {
          continue;
        }

        const [ax, az] = toLocalXZ(_vA.x, _vA.z);
        const [bx, bz] = toLocalXZ(_vB.x, _vB.z);
        const [cx, cz] = toLocalXZ(_vC.x, _vC.z);
        rasterizeTriangleToGrid(occ, res, gridHalfWidthM, gridHalfDepthM, ax, az, bx, bz, cx, cz);
        hitAny = true;
      }
    }
    return hitAny;
  };

  if (!rasterizeMeshes(true)) {
    rasterizeMeshes(false);
  }

  const sdfGrid = buildFootprintSdfFromOccupancy(occ, res, gridHalfWidthM, gridHalfDepthM);

  return {
    instanceId,
    centerX: anchorPos.x,
    centerZ: anchorPos.z,
    halfWidthM,
    halfDepthM,
    rotationRad,
    baseElevationY: anchorPos.y,
    blendDistanceM,
    gridRes: res,
    gridHalfWidthM,
    gridHalfDepthM,
    sdfGrid,
  };
}

export function sampleElevationWithFoundations(
  x: number,
  z: number,
  naturalElevation: number,
  footprints: ModelFootprint[]
): number {
  if (!footprints || footprints.length === 0) return naturalElevation;

  let currentElevation = naturalElevation;

  for (const fp of footprints) {
    const dx = x - fp.centerX;
    const dz = z - fp.centerZ;
    const cosR = Math.cos(-fp.rotationRad);
    const sinR = Math.sin(-fp.rotationRad);
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;

    const distOutside = sampleFootprintDistance(lx, lz, fp);

    if (distOutside === 0) {
      // Inside exact 2D bottom footprint: ground is flat and horizontal with model bottom
      currentElevation = fp.baseElevationY;
    } else if (distOutside < fp.blendDistanceM) {
      const t = distOutside / fp.blendDistanceM;
      const smooth = t * t * (3 - 2 * t);
      currentElevation = fp.baseElevationY * (1 - smooth) + currentElevation * smooth;
    }
  }

  return currentElevation;
}

/**
 * Builds a high-resolution local terrain patch mesh conforming exactly to the
 * 2D bottom shape of the placed model (horizontal inside the exact base contour,
 * smoothly blending to the surrounding macro terrain mesh in the skirt).
 */
export function buildFoundationPatchMesh(
  fp: ModelFootprint,
  scenario: ScenarioDefinition,
  soilMaps?: {
    normalMap?: THREE.Texture | null;
    roughnessMap?: THREE.Texture | null;
  }
): THREE.Mesh {
  const seg = 52;
  const spanX = (fp.halfWidthM + fp.blendDistanceM) * 2;
  const spanZ = (fp.halfDepthM + fp.blendDistanceM) * 2;
  const geo = new THREE.PlaneGeometry(spanX, spanZ, seg, seg);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const cosR = Math.cos(fp.rotationRad);
  const sinR = Math.sin(fp.rotationRad);

  const colors = new Float32Array(pos.count * 3);
  const cGravel = new THREE.Color(0x3c3730);
  const cLushMeadow = new THREE.Color(0x224418);
  const cFoothillOlive = new THREE.Color(0x2d481e);
  const cAlpineRock = new THREE.Color(0x464542);
  const cSnow = new THREE.Color(0xd2dce8);
  const cBeachSand = new THREE.Color(0x8e7952);
  const tmp = new THREE.Color();

  for (let i = 0; i < pos.count; i++) {
    const lx = pos.getX(i);
    const lz = pos.getZ(i);
    const wx = fp.centerX + lx * cosR - lz * sinR;
    const wz = fp.centerZ + lx * sinR + lz * cosR;

    const distOutside = sampleFootprintDistance(lx, lz, fp);
    const natY = sampleMacroTerrainMeshY(wx, wz, scenario).y;
    const flatY = fp.baseElevationY + 0.015;

    let wy: number;
    if (distOutside <= 0.08) {
      wy = flatY;
    } else if (distOutside < fp.blendDistanceM) {
      const t = distOutside / fp.blendDistanceM;
      const smooth = t * t * (3 - 2 * t);
      wy = flatY * (1 - smooth) + (natY - 0.12) * smooth;
    } else {
      wy = natY - 0.25;
    }

    pos.setXYZ(i, wx, wy, wz);
    uv.setXY(i, wx * 0.045, wz * 0.045);

    if (wy > 1750) {
      tmp.copy(cAlpineRock).lerp(cSnow, Math.min(1, (wy - 1750) / 550));
    } else if (wy > 760) {
      tmp.copy(cFoothillOlive).lerp(cAlpineRock, Math.min(1, (wy - 760) / 920));
    } else if (wx > 450 && wy < 6.5) {
      tmp.copy(cBeachSand);
    } else if (distOutside <= 0.25) {
      tmp.copy(cGravel).lerp(cLushMeadow, 0.28);
    } else {
      tmp.copy(cLushMeadow).lerp(cFoothillOlive, Math.min(0.8, Math.max(0, (wy - 1.6) / 758)));
    }
    colors[i * 3] = tmp.r;
    colors[i * 3 + 1] = tmp.g;
    colors[i * 3 + 2] = tmp.b;
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    normalMap: soilMaps?.normalMap ?? null,
    normalScale: new THREE.Vector2(0.45, 0.45),
    roughnessMap: soilMaps?.roughnessMap ?? null,
    vertexColors: true,
    roughness: 0.90,
    metalness: 0.02,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = `FoundationPatch_${fp.instanceId}`;
  mesh.receiveShadow = true;
  return mesh;
}

export interface TerrainPositionAttribute {
  getX(i: number): number;
  getY(i: number): number;
  getZ(i: number): number;
  setY(i: number, y: number): void;
  count: number;
  needsUpdate: boolean;
}

export interface TerrainMeshLike {
  geometry: {
    attributes: Record<string, unknown>;
    computeVertexNormals(): void;
  };
}

export function applyFoundationsToTerrainMesh(
  mesh: TerrainMeshLike,
  baseHeights: Float32Array,
  footprints: ModelFootprint[],
  grid: { xs: Float32Array; zs: Float32Array; segX: number; segZ: number }
): void {
  const pos = mesh.geometry.attributes.position as TerrainPositionAttribute | undefined;
  if (!pos) return;
  const cols = grid.segX + 1;

  // Restore base un-deformed heights
  for (let i = 0; i < pos.count; i++) {
    pos.setY(i, baseHeights[i]);
  }

  if (footprints.length === 0) {
    pos.needsUpdate = true;
    mesh.geometry.computeVertexNormals();
    return;
  }

  // Deform terrain for each land footprint using its exact 2D bottom SDF
  for (const fp of footprints) {
    const reach = Math.hypot(fp.halfWidthM, fp.halfDepthM) + fp.blendDistanceM + 2;
    const minX = fp.centerX - reach;
    const maxX = fp.centerX + reach;
    const minZ = fp.centerZ - reach;
    const maxZ = fp.centerZ + reach;

    let iz0 = 0;
    while (iz0 < grid.segZ && grid.zs[iz0 + 1] < minZ) iz0++;
    let iz1 = iz0;
    while (iz1 < grid.segZ && grid.zs[iz1] <= maxZ) iz1++;

    let ix0 = 0;
    while (ix0 < grid.segX && grid.xs[ix0 + 1] < minX) ix0++;
    let ix1 = ix0;
    while (ix1 < grid.segX && grid.xs[ix1] <= maxX) ix1++;

    const cosR = Math.cos(-fp.rotationRad);
    const sinR = Math.sin(-fp.rotationRad);

    for (let iz = iz0; iz <= iz1; iz++) {
      const z = grid.zs[iz];
      const rowOffset = iz * cols;
      for (let ix = ix0; ix <= ix1; ix++) {
        const idx = rowOffset + ix;
        const x = grid.xs[ix];
        const dx = x - fp.centerX;
        const dz = z - fp.centerZ;
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;

        const distOutside = sampleFootprintDistance(lx, lz, fp);

        if (distOutside === 0) {
          pos.setY(idx, fp.baseElevationY);
        } else if (distOutside < fp.blendDistanceM) {
          const currentY = pos.getY(idx);
          const t = distOutside / fp.blendDistanceM;
          const smooth = t * t * (3 - 2 * t);
          pos.setY(idx, fp.baseElevationY * (1 - smooth) + currentY * smooth);
        }
      }
    }
  }

  pos.needsUpdate = true;
  mesh.geometry.computeVertexNormals();
}
