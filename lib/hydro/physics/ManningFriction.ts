/**
 * Spatially Varying Bed Roughness (Manning n) & Atmospheric Wind Shear
 */

import { SI_CONSTANTS } from './PhysicsConfig';

export type SurfaceRoughnessZone =
  | 'concrete_apron'
  | 'smooth_bedrock'
  | 'riverbed_gravel'
  | 'boulder_talus'
  | 'vegetated_bank'
  | 'dense_alpine_forest';

export const MANNING_ROUGHNESS_PRESETS: Record<SurfaceRoughnessZone, number> = {
  concrete_apron: 0.014,
  smooth_bedrock: 0.030,
  riverbed_gravel: 0.038,
  boulder_talus: 0.055,
  vegetated_bank: 0.068,
  dense_alpine_forest: 0.110,
};

export function classifyCanyonManningN(
  x: number,
  z: number,
  bedElevationM: number,
  slopeMagnitude: number
): number {
  const absX = Math.abs(x);

  if (z >= -12 && z <= 48 && absX <= 26) {
    return MANNING_ROUGHNESS_PRESETS.concrete_apron;
  }
  if (z > 20 && absX < 34) {
    if (z < 120) return MANNING_ROUGHNESS_PRESETS.boulder_talus;
    return MANNING_ROUGHNESS_PRESETS.riverbed_gravel;
  }
  if (z < -15 && bedElevationM < 32 && absX < 75) {
    return MANNING_ROUGHNESS_PRESETS.smooth_bedrock;
  }
  if (slopeMagnitude > 1.05) {
    return MANNING_ROUGHNESS_PRESETS.smooth_bedrock;
  }
  if (bedElevationM > 52 && slopeMagnitude < 0.75) {
    return MANNING_ROUGHNESS_PRESETS.dense_alpine_forest;
  }
  return MANNING_ROUGHNESS_PRESETS.vegetated_bank;
}

export function computeWindShearKinematic(
  windSpeedMps: number,
  windDirectionDeg: number,
  waterDensityKgM3: number,
  airDensityKgM3 = SI_CONSTANTS.AIR_DENSITY_20C_KG_M3
): { windForceX: number; windForceZ: number } {
  const w = Math.max(0, Math.min(45, windSpeedMps));
  if (w < 0.05) return { windForceX: 0, windForceZ: 0 };

  const rad = (windDirectionDeg * Math.PI) / 180.0;
  const cd = Math.min(0.0032, 0.0008 + 0.000065 * w);
  const stressPa = airDensityKgM3 * cd * w * w;
  const mag = stressPa / waterDensityKgM3;

  return {
    windForceX: Math.sin(rad) * mag,
    windForceZ: Math.cos(rad) * mag,
  };
}
