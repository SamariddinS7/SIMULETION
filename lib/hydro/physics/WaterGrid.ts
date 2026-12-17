/**
 * 2D Cartesian Finite-Volume Hydrodynamic Grid Geometry & Sampling Helpers
 */

export interface WaterGridSpec {
  nx: number;
  nz: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  widthM: number;
  lengthM: number;
  dx: number;
  dz: number;
  cellAreaM2: number;
}

export function createCanyonGridSpec(nx = 96, nz = 144): WaterGridSpec {
  return createGridSpec(nx, nz, -230.0, 230.0, -360.0, 360.0);
}

export function createGridSpec(
  nx: number,
  nz: number,
  minX: number,
  maxX: number,
  minZ: number,
  maxZ: number
): WaterGridSpec {
  const widthM = maxX - minX;
  const lengthM = maxZ - minZ;
  const dx = widthM / nx;
  const dz = lengthM / nz;
  return {
    nx,
    nz,
    minX,
    maxX,
    minZ,
    maxZ,
    widthM,
    lengthM,
    dx,
    dz,
    cellAreaM2: dx * dz,
  };
}

export function cellCenterX(spec: WaterGridSpec, i: number): number {
  return spec.minX + (i + 0.5) * spec.dx;
}

export function cellCenterZ(spec: WaterGridSpec, j: number): number {
  return spec.minZ + (j + 0.5) * spec.dz;
}

export function worldToGridCoords(
  spec: WaterGridSpec,
  x: number,
  z: number
): { fx: number; fz: number; i: number; j: number; inBounds: boolean } {
  const fx = (x - spec.minX) / spec.dx - 0.5;
  const fz = (z - spec.minZ) / spec.dz - 0.5;
  const i = Math.round(fx);
  const j = Math.round(fz);
  const inBounds = i >= 0 && i < spec.nx && j >= 0 && j < spec.nz;
  return {
    fx,
    fz,
    i: Math.max(0, Math.min(spec.nx - 1, i)),
    j: Math.max(0, Math.min(spec.nz - 1, j)),
    inBounds,
  };
}

export function worldToCellIndex(spec: WaterGridSpec, x: number, z: number): number {
  const { i, j } = worldToGridCoords(spec, x, z);
  return j * spec.nx + i;
}

export function bilinearSampleField(
  spec: WaterGridSpec,
  field: Float64Array | Float32Array,
  x: number,
  z: number
): number {
  const fx = Math.max(0, Math.min(spec.nx - 1, (x - spec.minX) / spec.dx - 0.5));
  const fz = Math.max(0, Math.min(spec.nz - 1, (z - spec.minZ) / spec.dz - 0.5));
  const i0 = Math.floor(fx);
  const j0 = Math.floor(fz);
  const i1 = Math.min(spec.nx - 1, i0 + 1);
  const j1 = Math.min(spec.nz - 1, j0 + 1);
  const tx = fx - i0;
  const tz = fz - j0;

  const nx = spec.nx;
  const v00 = field[j0 * nx + i0];
  const v10 = field[j0 * nx + i1];
  const v01 = field[j1 * nx + i0];
  const v11 = field[j1 * nx + i1];

  const v0 = v00 + (v10 - v00) * tx;
  const v1 = v01 + (v11 - v01) * tx;
  return v0 + (v1 - v0) * tz;
}
