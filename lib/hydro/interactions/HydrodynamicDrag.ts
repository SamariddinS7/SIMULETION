/**
 * Quadratic Hydrodynamic Drag & Added-Mass Stabilization
 */

import { SI_CONSTANTS } from '../physics/PhysicsConfig';

export function computeQuadraticHydrodynamicDrag(
  bodyVx: number,
  bodyVz: number,
  waterVx: number,
  waterVz: number,
  effectiveAreaM2: number,
  dragCoeffCd: number,
  waterDensityKgM3: number = SI_CONSTANTS.WATER_DENSITY_20C_KG_M3
): { fx: number; fz: number; magnitudeN: number } {
  const relVx = waterVx - bodyVx;
  const relVz = waterVz - bodyVz;
  const relSpeed = Math.hypot(relVx, relVz);
  if (relSpeed < 1e-6 || effectiveAreaM2 <= 0 || dragCoeffCd <= 0) {
    return { fx: 0, fz: 0, magnitudeN: 0 };
  }

  const coeff = 0.5 * waterDensityKgM3 * dragCoeffCd * effectiveAreaM2 * relSpeed;
  const fx = coeff * relVx;
  const fz = coeff * relVz;
  return { fx, fz, magnitudeN: Math.hypot(fx, fz) };
}
