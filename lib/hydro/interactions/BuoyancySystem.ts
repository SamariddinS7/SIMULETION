/**
 * Archimedes Buoyancy & Water Column Field Sampling System
 */

import { SI_CONSTANTS } from '../physics/PhysicsConfig';
import { bilinearSampleField } from '../physics/WaterGrid';
import { WaterFieldState } from '../physics/WaterState';
import { evaluateSurfaceWaveDisplacement } from '../water/WaterWaves';

export interface HydrodynamicSamplePoint {
  bedElevationM: number;
  waterDepthM: number;
  surfaceElevationM: number;
  vxMps: number;
  vzMps: number;
  foam: number;
  froude: number;
}

export function sampleHydrodynamicPoint(
  state: WaterFieldState,
  x: number,
  z: number,
  timeS: number,
  windSpeedMps = 4.5,
  windDirectionDeg = 25
): HydrodynamicSamplePoint {
  const bed = bilinearSampleField(state.spec, state.zb, x, z);
  const h = Math.max(0, bilinearSampleField(state.spec, state.h, x, z));
  const wave = evaluateSurfaceWaveDisplacement(x, z, timeS, h, windSpeedMps, windDirectionDeg);
  const surface = h > 1e-4 ? bed + h + wave.dy : bed;

  return {
    bedElevationM: bed,
    waterDepthM: h,
    surfaceElevationM: surface,
    vxMps: h > 1e-4 ? bilinearSampleField(state.spec, state.u, x, z) : 0,
    vzMps: h > 1e-4 ? bilinearSampleField(state.spec, state.v, x, z) : 0,
    foam: bilinearSampleField(state.spec, state.foam, x, z),
    froude: bilinearSampleField(state.spec, state.froude, x, z),
  };
}

export function computeArchimedesBuoyancyN(
  submergedFraction: number,
  totalDisplacedVolumeM3: number,
  waterDensityKgM3: number = SI_CONSTANTS.WATER_DENSITY_20C_KG_M3,
  gravityMps2: number = SI_CONSTANTS.GRAVITY_MPS2
): { buoyancyForceN: number; submergedVolumeM3: number; submergedFraction: number } {
  const clampedFrac = Math.max(0, Math.min(1, submergedFraction));
  const submergedVolumeM3 = clampedFrac * Math.max(0, totalDisplacedVolumeM3);
  const buoyancyForceN = waterDensityKgM3 * gravityMps2 * submergedVolumeM3;
  return {
    buoyancyForceN,
    submergedVolumeM3,
    submergedFraction: clampedFrac,
  };
}
