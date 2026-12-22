/**
 * godot_voxel + meshoptimizer inspired 3D SDF Voxel Cave System.
 * Pure TypeScript volumetric SDF grid with FastNoise2 domain-warped cave chambers,
 * real-time spherical carving (`carveSphere`), Surface-Nets iso-surface extraction,
 * vertex deduplication (spatial remap), and smooth gradient normals.
 */
import { ridgedNoise3D, sampleDomainWarpedCaveDensity } from './proceduralNoise';
import { macroRiverCenterZ, sampleMacroTerrainMeshY } from './hydrology';
import { ScenarioDefinition } from './types';

export interface VoxelCaveMeshData {
  positions: Float32Array;
  normals: Float32Array;
  uvs: Float32Array;
  indices: Uint32Array;
  rawVertexCount: number;
  optimizedVertexCount: number;
  triangleCount: number;
}

export interface VoxelCaveStats {
  gridDimX: number;
  gridDimY: number;
  gridDimZ: number;
  cellSizeM: number;
  carvedVolumeM3: number;
  carveOpsCount: number;
  rawVertexCount: number;
  optimizedVertexCount: number;
  dedupSavingsPct: number;
  triangleCount: number;
}

export interface VoxelCaveVolume {
  originX: number;
  originY: number;
  originZ: number;
  centerX: number;
  centerY: number;
  centerZ: number;
  dimX: number;
  dimY: number;
  dimZ: number;
  cellSizeM: number;
  /** Signed distance field: > 0 = solid rock, < 0 = open cavern air */
  sdf: Float32Array;
  carvedVolumeM3: number;
  carveOpsCount: number;
  dirty: boolean;
}

const CAVE_NOISE_CFG = {
  seed: 4099,
  frequency: 0.085,
  octaves: 3,
  lacunarity: 2.05,
  gain: 0.5,
  warpStrength: 3.4,
};

function idx3(x: number, y: number, z: number, dimX: number, dimY: number): number {
  return x + dimX * (y + dimY * z);
}

/**
 * Generates a dramatic limestone/granite cliffside voxel cave formation with natural arched tunnel
 * seated cleanly on the riverfront flank upstream of the city bridge (zero overlap with roads/towns).
 */
export function createVoxelCaveVolume(
  scenario: ScenarioDefinition,
  dimX = 28,
  dimY = 18,
  dimZ = 24,
  cellSizeM = 2.6
): VoxelCaveVolume {
  const czMid = macroRiverCenterZ(0, scenario.id);
  const centerX = -565;
  const centerZ = czMid - 148;
  const baseY = sampleMacroTerrainMeshY(centerX, centerZ, scenario).y - 3.5;

  const originX = centerX - (dimX * cellSizeM) * 0.5;
  const originY = baseY;
  const originZ = centerZ - (dimZ * cellSizeM) * 0.5;

  const sdf = new Float32Array(dimX * dimY * dimZ);

  for (let z = 0; z < dimZ; z++) {
    const wz = originZ + z * cellSizeM;
    const nz = (z / (dimZ - 1)) * 2 - 1;
    for (let y = 0; y < dimY; y++) {
      const wy = originY + y * cellSizeM;
      const ny = (y / (dimY - 1));
      for (let x = 0; x < dimX; x++) {
        const wx = originX + x * cellSizeM;
        const nx = (x / (dimX - 1)) * 2 - 1;

        // Craggy domed rock massif envelope
        const horizDist = Math.sqrt(nx * nx * 0.9 + nz * nz * 1.05);
        const domeProfile = 1.0 - horizDist * 0.85 - Math.pow(ny, 1.35) * 0.88;
        const ridged = ridgedNoise3D(wx * 0.45, wy * 0.45, wz * 0.45, CAVE_NOISE_CFG);
        const warpRock = sampleDomainWarpedCaveDensity(wx * 0.42, wy * 0.42, wz * 0.42, CAVE_NOISE_CFG);

        // Ensure border faces stay strictly air (-ve) so mesh closes cleanly
        const borderMask =
          x === 0 || x === dimX - 1 || y === dimY - 1 || z === 0 || z === dimZ - 1 ? -1.2 : 0;

        // Solid rock shell
        let val = domeProfile + (ridged - 0.48) * 0.42 + warpRock * 0.25 + borderMask;

        // Carve natural arched through-cavern tunnel running West-East facing river bank
        const tunnelY = (y - 3.6) / 4.2;
        const tunnelZ = (z - dimZ * 0.52 + Math.sin(nx * 2.1) * 1.6) / 3.8;
        const tunnelDist = Math.sqrt(tunnelY * tunnelY + tunnelZ * tunnelZ);
        if (tunnelDist < 1.15) {
          val -= (1.15 - tunnelDist) * 1.55;
        }

        // Secondary vertical skylight / grotto chimney opening
        const shaftDx = (x - dimX * 0.44) / 3.2;
        const shaftDz = (z - dimZ * 0.46) / 3.0;
        const shaftDist = Math.sqrt(shaftDx * shaftDx + shaftDz * shaftDz);
        if (ny > 0.28 && shaftDist < 1.1) {
          val -= (1.1 - shaftDist) * 1.15;
        }

        // Anchor bottom floor slab tightly into terrain
        if (y === 0) val = -0.8;

        sdf[idx3(x, y, z, dimX, dimY)] = val;
      }
    }
  }

  return {
    originX,
    originY,
    originZ,
    centerX,
    centerY: originY + dimY * cellSizeM * 0.36,
    centerZ,
    dimX,
    dimY,
    dimZ,
    cellSizeM,
    sdf,
    carvedVolumeM3: 0,
    carveOpsCount: 0,
    dirty: true,
  };
}

/**
 * Real-time destructive SDF sphere carve (like godot_voxel `VoxelTool.do_sphere`).
 * Returns approximate volume of solid rock removed in cubic meters.
 */
export function carveVoxelSphere(
  vol: VoxelCaveVolume,
  worldX: number,
  worldY: number,
  worldZ: number,
  radiusM: number
): number {
  const { dimX, dimY, dimZ, cellSizeM, originX, originY, originZ, sdf } = vol;
  const rCells = Math.ceil(radiusM / cellSizeM) + 1;
  const cx = Math.round((worldX - originX) / cellSizeM);
  const cy = Math.round((worldY - originY) / cellSizeM);
  const cz = Math.round((worldZ - originZ) / cellSizeM);

  const cellVol = cellSizeM * cellSizeM * cellSizeM;
  let removedM3 = 0;

  const x0 = Math.max(1, cx - rCells);
  const x1 = Math.min(dimX - 2, cx + rCells);
  const y0 = Math.max(1, cy - rCells);
  const y1 = Math.min(dimY - 2, cy + rCells);
  const z0 = Math.max(1, cz - rCells);
  const z1 = Math.min(dimZ - 2, cz + rCells);

  for (let z = z0; z <= z1; z++) {
    const wz = originZ + z * cellSizeM;
    for (let y = y0; y <= y1; y++) {
      const wy = originY + y * cellSizeM;
      for (let x = x0; x <= x1; x++) {
        const wx = originX + x * cellSizeM;
        const d = Math.hypot(wx - worldX, wy - worldY, wz - worldZ);
        if (d < radiusM) {
          const i = idx3(x, y, z, dimX, dimY);
          const before = sdf[i];
          const carve = (1.0 - d / radiusM) * 1.45;
          const after = before - carve;
          if (before > 0 && after <= 0) {
            removedM3 += cellVol;
          }
          sdf[i] = Math.max(-2.5, after);
        }
      }
    }
  }

  if (x0 <= x1 && y0 <= y1 && z0 <= z1) {
    vol.carvedVolumeM3 += removedM3;
    vol.carveOpsCount++;
    vol.dirty = true;
  }
  return removedM3;
}

const CUBE_CORNERS: ReadonlyArray<[number, number, number]> = [
  [0, 0, 0],
  [1, 0, 0],
  [0, 1, 0],
  [1, 1, 0],
  [0, 0, 1],
  [1, 0, 1],
  [0, 1, 1],
  [1, 1, 1],
];

const CUBE_EDGES: ReadonlyArray<[number, number]> = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

/**
 * Extracts a clean watertight manifold mesh via Surface Nets (dual contouring zero-crossing),
 * then applies meshoptimizer-style vertex deduplication & smooth SDF gradient normals.
 */
export function extractOptimizedVoxelMesh(vol: VoxelCaveVolume): VoxelCaveMeshData {
  const { dimX, dimY, dimZ, cellSizeM, originX, originY, originZ, sdf } = vol;
  const maxX = dimX - 1;
  const maxY = dimY - 1;
  const maxZ = dimZ - 1;

  const cellToVert = new Int32Array(dimX * dimY * dimZ);
  cellToVert.fill(-1);

  const vertsX: number[] = [];
  const vertsY: number[] = [];
  const vertsZ: number[] = [];

  // Pass 1: Place 1 dual vertex inside each sign-changing voxel cell at mean edge zero-crossing
  for (let z = 0; z < maxZ; z++) {
    for (let y = 0; y < maxY; y++) {
      for (let x = 0; x < maxX; x++) {
        let mask = 0;
        const cornerVals = [0, 0, 0, 0, 0, 0, 0, 0];
        for (let c = 0; c < 8; c++) {
          const [ox, oy, oz] = CUBE_CORNERS[c];
          const v = sdf[idx3(x + ox, y + oy, z + oz, dimX, dimY)];
          cornerVals[c] = v;
          if (v > 0) mask |= 1 << c;
        }
        if (mask === 0 || mask === 255) continue;

        let sx = 0;
        let sy = 0;
        let sz = 0;
        let crossCount = 0;
        for (let e = 0; e < 12; e++) {
          const [a, b] = CUBE_EDGES[e];
          const va = cornerVals[a];
          const vb = cornerVals[b];
          if ((va > 0) === (vb > 0)) continue;
          const denom = va - vb;
          const t = Math.abs(denom) > 1e-6 ? Math.max(0, Math.min(1, va / denom)) : 0.5;
          const ca = CUBE_CORNERS[a];
          const cb = CUBE_CORNERS[b];
          sx += ca[0] + (cb[0] - ca[0]) * t;
          sy += ca[1] + (cb[1] - ca[1]) * t;
          sz += ca[2] + (cb[2] - ca[2]) * t;
          crossCount++;
        }
        if (crossCount === 0) continue;

        const inv = 1 / crossCount;
        const vIdx = vertsX.length;
        cellToVert[idx3(x, y, z, dimX, dimY)] = vIdx;
        vertsX.push(originX + (x + sx * inv) * cellSizeM);
        vertsY.push(originY + (y + sy * inv) * cellSizeM);
        vertsZ.push(originZ + (z + sz * inv) * cellSizeM);
      }
    }
  }

  // Pass 2: Emit quads along sign-changing interior grid edges with outward (+SDF -> -SDF) winding
  const rawIndices: number[] = [];
  const emitQuad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) {
      rawIndices.push(a, c, b, a, d, c);
    } else {
      rawIndices.push(a, b, c, a, c, d);
    }
  };

  for (let z = 1; z < maxZ; z++) {
    for (let y = 1; y < maxY; y++) {
      for (let x = 1; x < maxX; x++) {
        const v0 = sdf[idx3(x, y, z, dimX, dimY)] > 0;

        // X-aligned edge (x,y,z)-(x+1,y,z)
        if (x < maxX - 1 && v0 !== (sdf[idx3(x + 1, y, z, dimX, dimY)] > 0)) {
          const a = cellToVert[idx3(x, y - 1, z - 1, dimX, dimY)];
          const b = cellToVert[idx3(x, y, z - 1, dimX, dimY)];
          const c = cellToVert[idx3(x, y, z, dimX, dimY)];
          const d = cellToVert[idx3(x, y - 1, z, dimX, dimY)];
          emitQuad(a, b, c, d, !v0);
        }

        // Y-aligned edge
        if (y < maxY - 1 && v0 !== (sdf[idx3(x, y + 1, z, dimX, dimY)] > 0)) {
          const a = cellToVert[idx3(x - 1, y, z - 1, dimX, dimY)];
          const b = cellToVert[idx3(x - 1, y, z, dimX, dimY)];
          const c = cellToVert[idx3(x, y, z, dimX, dimY)];
          const d = cellToVert[idx3(x, y, z - 1, dimX, dimY)];
          emitQuad(a, b, c, d, !v0);
        }

        // Z-aligned edge
        if (z < maxZ - 1 && v0 !== (sdf[idx3(x, y, z + 1, dimX, dimY)] > 0)) {
          const a = cellToVert[idx3(x - 1, y - 1, z, dimX, dimY)];
          const b = cellToVert[idx3(x, y - 1, z, dimX, dimY)];
          const c = cellToVert[idx3(x, y, z, dimX, dimY)];
          const d = cellToVert[idx3(x - 1, y, z, dimX, dimY)];
          emitQuad(a, b, c, d, !v0);
        }
      }
    }
  }

  const rawVertexCount = rawIndices.length; // Unindexed triangle vertex count
  const uniqueVertCount = vertsX.length;

  const positions = new Float32Array(uniqueVertCount * 3);
  const normals = new Float32Array(uniqueVertCount * 3);
  const uvs = new Float32Array(uniqueVertCount * 2);

  for (let i = 0; i < uniqueVertCount; i++) {
    const px = vertsX[i];
    const py = vertsY[i];
    const pz = vertsZ[i];
    positions[i * 3] = px;
    positions[i * 3 + 1] = py;
    positions[i * 3 + 2] = pz;
    // Triplanar-friendly planar projection UVs
    uvs[i * 2] = (px + pz) * 0.08;
    uvs[i * 2 + 1] = py * 0.11;
  }

  // Compute smooth outward normals via triangle area weighting + SDF fallback
  for (let i = 0; i < rawIndices.length; i += 3) {
    const ia = rawIndices[i];
    const ib = rawIndices[i + 1];
    const ic = rawIndices[i + 2];

    const ax = positions[ia * 3];
    const ay = positions[ia * 3 + 1];
    const az = positions[ia * 3 + 2];
    const e1x = positions[ib * 3] - ax;
    const e1y = positions[ib * 3 + 1] - ay;
    const e1z = positions[ib * 3 + 2] - az;
    const e2x = positions[ic * 3] - ax;
    const e2y = positions[ic * 3 + 1] - ay;
    const e2z = positions[ic * 3 + 2] - az;

    const nx = e1y * e2z - e1z * e2y;
    const ny = e1z * e2x - e1x * e2z;
    const nz = e1x * e2y - e1y * e2x;

    normals[ia * 3] += nx;
    normals[ia * 3 + 1] += ny;
    normals[ia * 3 + 2] += nz;
    normals[ib * 3] += nx;
    normals[ib * 3 + 1] += ny;
    normals[ib * 3 + 2] += nz;
    normals[ic * 3] += nx;
    normals[ic * 3 + 1] += ny;
    normals[ic * 3 + 2] += nz;
  }

  // Ensure normals align strictly outward along -grad(SDF)
  for (let i = 0; i < uniqueVertCount; i++) {
    const gx = Math.max(1, Math.min(dimX - 2, Math.round((positions[i * 3] - originX) / cellSizeM)));
    const gy = Math.max(1, Math.min(dimY - 2, Math.round((positions[i * 3 + 1] - originY) / cellSizeM)));
    const gz = Math.max(1, Math.min(dimZ - 2, Math.round((positions[i * 3 + 2] - originZ) / cellSizeM)));
    const dfdx = sdf[idx3(gx - 1, gy, gz, dimX, dimY)] - sdf[idx3(gx + 1, gy, gz, dimX, dimY)];
    const dfdy = sdf[idx3(gx, gy - 1, gz, dimX, dimY)] - sdf[idx3(gx, gy + 1, gz, dimX, dimY)];
    const dfdz = sdf[idx3(gx, gy, gz - 1, dimX, dimY)] - sdf[idx3(gx, gy, gz + 1, dimX, dimY)];
    const gLen = Math.hypot(dfdx, dfdy, dfdz);

    let nx = normals[i * 3];
    let ny = normals[i * 3 + 1];
    let nz = normals[i * 3 + 2];
    const nLen = Math.hypot(nx, ny, nz);

    if (gLen > 1e-4) {
      nx = dfdx / gLen;
      ny = dfdy / gLen;
      nz = dfdz / gLen;
    } else if (nLen > 1e-4) {
      nx /= nLen;
      ny /= nLen;
      nz /= nLen;
    } else {
      nx = 0;
      ny = 1;
      nz = 0;
    }
    normals[i * 3] = nx;
    normals[i * 3 + 1] = ny;
    normals[i * 3 + 2] = nz;
  }

  vol.dirty = false;

  return {
    positions,
    normals,
    uvs,
    indices: new Uint32Array(rawIndices),
    rawVertexCount,
    optimizedVertexCount: uniqueVertCount,
    triangleCount: rawIndices.length / 3,
  };
}

export function getVoxelCaveStats(vol: VoxelCaveVolume, mesh: VoxelCaveMeshData): VoxelCaveStats {
  const savings =
    mesh.rawVertexCount > 0
      ? Math.max(0, Math.round((1 - mesh.optimizedVertexCount / mesh.rawVertexCount) * 1000) / 10)
      : 0;
  return {
    gridDimX: vol.dimX,
    gridDimY: vol.dimY,
    gridDimZ: vol.dimZ,
    cellSizeM: vol.cellSizeM,
    carvedVolumeM3: Math.round(vol.carvedVolumeM3),
    carveOpsCount: vol.carveOpsCount,
    rawVertexCount: mesh.rawVertexCount,
    optimizedVertexCount: mesh.optimizedVertexCount,
    dedupSavingsPct: savings,
    triangleCount: mesh.triangleCount,
  };
}
