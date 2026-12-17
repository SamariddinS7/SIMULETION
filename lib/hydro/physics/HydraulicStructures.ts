/**
 * Hydraulic Structures, Canyon Bathymetry Sampling & Solid Wall Masking
 */

import { getCanyonElevation } from '@/lib/dam/terrainBuilder';
import { classifyCanyonManningN } from './ManningFriction';
import { cellCenterX, cellCenterZ } from './WaterGrid';
import { WaterFieldState } from './WaterState';

export interface DamWallDomainSpec {
  damCenterZ: number;
  damThicknessHalfZ: number;
  crestLengthM: number;
  crestElevationM: number;
  spillwayCrestM: number;
  sluiceElevationM: number;
}

export const DEFAULT_CANYON_STRUCTURES: DamWallDomainSpec = {
  damCenterZ: 0.0,
  damThicknessHalfZ: 10.0,
  crestLengthM: 170.0,
  crestElevationM: 80.0,
  spillwayCrestM: 64.0,
  sluiceElevationM: 18.0,
};

export interface ChannelBoulder {
  x: number;
  z: number;
  radius: number;
  height: number;
}

export function defaultCanyonChannelBoulders(): ChannelBoulder[] {
  return [
    { x: -16, z: 75, radius: 4.5, height: 6.5 },
    { x: 18, z: 96, radius: 5.0, height: 7.0 },
    { x: -14, z: 148, radius: 5.5, height: 6.0 },
    { x: 19, z: 172, radius: 4.8, height: 5.5 },
    { x: -12, z: 235, radius: 5.2, height: 5.0 },
    { x: 15, z: 270, radius: 4.6, height: 4.8 },
  ];
}

export function initializeCanyonBathymetryAndStructures(
  state: WaterFieldState,
  damSpec: DamWallDomainSpec = DEFAULT_CANYON_STRUCTURES,
  boulders: ChannelBoulder[] = defaultCanyonChannelBoulders()
): void {
  const { spec, zb, manningN, solidMask } = state;
  const nx = spec.nx;
  const nz = spec.nz;
  const damHalfSpanX = damSpec.crestLengthM * 0.5;
  const damBandHalfZ = Math.max(damSpec.damThicknessHalfZ, spec.dz * 0.75);

  for (let j = 0; j < nz; j++) {
    const z = cellCenterZ(spec, j);
    for (let i = 0; i < nx; i++) {
      const x = cellCenterX(spec, i);
      const idx = j * nx + i;

      let bedY = getCanyonElevation(x, z);
      const gx = (getCanyonElevation(x + 2.0, z) - getCanyonElevation(x - 2.0, z)) / 4.0;
      const gz = (getCanyonElevation(x, z + 2.0) - getCanyonElevation(x, z - 2.0)) / 4.0;
      const slope = Math.hypot(gx, gz);

      let isSolid = 0;

      if (Math.abs(z - damSpec.damCenterZ) <= damBandHalfZ && Math.abs(x) <= damHalfSpanX) {
        isSolid = 1;
        bedY = Math.max(bedY, damSpec.crestElevationM);
      }

      // Chute concrete apron floor downstream of sluice
      if (z > damBandHalfZ && z <= 48 && Math.abs(x) <= 6.2) {
        bedY = Math.min(bedY, 13.5 - ((z - 8) / 40) * 1.8);
      }

      // Training wall masking only on finer grids so low-res chute never pinches shut
      if (spec.dx <= 4.5 && z >= 8 && z <= 44 && Math.abs(x) >= 6.5 && Math.abs(x) <= 9.8) {
        isSolid = 1;
        bedY = Math.max(bedY, 26.0);
      }

      for (const b of boulders) {
        const d = Math.hypot(x - b.x, z - b.z);
        if (d < b.radius) {
          const factor = 1.0 - (d / b.radius) * (d / b.radius);
          bedY += b.height * factor;
          if (d < b.radius * 0.55 && b.height >= 6.5) {
            isSolid = 1;
          }
        }
      }

      zb[idx] = bedY;
      solidMask[idx] = isSolid;
      manningN[idx] = classifyCanyonManningN(x, z, bedY, slope);
    }
  }
}

export function fillReservoirAndTailwater(
  state: WaterFieldState,
  poolElevationM: number,
  tailwaterDepthM = 2.2,
  downstreamInitialSpeedZ = 0.0
): void {
  const { spec, zb, h, hu, hv, solidMask } = state;
  const nx = spec.nx;
  const nz = spec.nz;

  for (let j = 0; j < nz; j++) {
    const z = cellCenterZ(spec, j);
    for (let i = 0; i < nx; i++) {
      const idx = j * nx + i;
      if (solidMask[idx]) {
        h[idx] = 0;
        hu[idx] = 0;
        hv[idx] = 0;
        continue;
      }

      const bed = zb[idx];
      if (z < 0) {
        const depth = Math.max(0, poolElevationM - bed);
        h[idx] = depth;
        hu[idx] = 0;
        hv[idx] = 0;
      } else {
        const tailTargetEta = 12.0 - (Math.max(0, z) / 350.0) * 4.0 + tailwaterDepthM;
        const depth = Math.max(0, tailTargetEta - bed);
        h[idx] = depth;
        hu[idx] = 0;
        hv[idx] = depth * downstreamInitialSpeedZ;
      }
    }
  }
}
