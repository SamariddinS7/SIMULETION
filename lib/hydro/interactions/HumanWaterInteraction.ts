/**
 * Segmented Human Body Water Interaction Model
 */

import { computeWaterDensityKgM3, SI_CONSTANTS } from '../physics/PhysicsConfig';
import { WaterFieldState } from '../physics/WaterState';
import { sampleHydrodynamicPoint } from './BuoyancySystem';
import { computeQuadraticHydrodynamicDrag } from './HydrodynamicDrag';
import { resolveBodyTerrainAndSolidCollision } from './WaterCollision';

export interface HumanBodySegment {
  name: 'legs' | 'torso' | 'head';
  offsetY: number;
  heightM: number;
  volumeM3: number;
  dragAreaM2: number;
  cdHoriz: number;
}

export const DEFAULT_HUMAN_SEGMENTS: HumanBodySegment[] = [
  { name: 'legs', offsetY: -0.52, heightM: 0.72, volumeM3: 0.025, dragAreaM2: 0.24, cdHoriz: 1.05 },
  { name: 'torso', offsetY: 0.12, heightM: 0.56, volumeM3: 0.047, dragAreaM2: 0.34, cdHoriz: 1.15 },
  { name: 'head', offsetY: 0.58, heightM: 0.24, volumeM3: 0.005, dragAreaM2: 0.04, cdHoriz: 0.52 },
];

export interface HydroHumanState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  headingRad: number;
  massKg: number;
  lungInflationReserve: number;
  swimForceN: number;
  submergedFraction: number;
  buoyancyForceN: number;
  dragForceN: number;
}

export function createCanyonHumanState(): HydroHumanState {
  return {
    x: 4.0,
    y: 14.4,
    z: 190.0,
    vx: 0,
    vy: 0,
    vz: 1.2,
    headingRad: Math.PI,
    massKg: 74.5,
    lungInflationReserve: 0.85,
    swimForceN: 75.0,
    submergedFraction: 0.75,
    buoyancyForceN: 730,
    dragForceN: 0,
  };
}

export function evaluateSegmentedHumanHydrostatics(
  centerY: number,
  waterSurfaceY: number,
  waterDepthM: number,
  lungInflationReserve: number,
  waterTempC = 20,
  gravityMps2 = SI_CONSTANTS.GRAVITY_MPS2
): {
  buoyancyForceN: number;
  displacedVolumeM3: number;
  submergedFraction: number;
  effectiveDragAreaM2: number;
  weightedCd: number;
} {
  if (waterDepthM <= 0.02) {
    return {
      buoyancyForceN: 0,
      displacedVolumeM3: 0,
      submergedFraction: 0,
      effectiveDragAreaM2: 0,
      weightedCd: 0,
    };
  }

  const rho = computeWaterDensityKgM3(waterTempC);
  const lungFactor = 0.86 + 0.18 * Math.max(0, Math.min(1, lungInflationReserve));

  let totalVol = 0;
  let dispVol = 0;
  let effArea = 0;
  let weightedCdSum = 0;

  for (const seg of DEFAULT_HUMAN_SEGMENTS) {
    const segVol = seg.name === 'torso' ? seg.volumeM3 * lungFactor : seg.volumeM3;
    totalVol += segVol;
    const segBottom = centerY + seg.offsetY - seg.heightM * 0.5;
    const subFrac = Math.max(0, Math.min(1, (waterSurfaceY - segBottom) / seg.heightM));

    dispVol += segVol * subFrac;
    const areaPart = seg.dragAreaM2 * subFrac;
    effArea += areaPart;
    weightedCdSum += seg.cdHoriz * areaPart;
  }

  return {
    buoyancyForceN: rho * gravityMps2 * dispVol,
    displacedVolumeM3: dispVol,
    submergedFraction: totalVol > 0 ? dispVol / totalVol : 0,
    effectiveDragAreaM2: effArea,
    weightedCd: effArea > 1e-4 ? weightedCdSum / effArea : 1.0,
  };
}

export function stepHumanWaterInteraction(
  human: HydroHumanState,
  state: WaterFieldState,
  dt: number,
  timeS: number,
  windSpeedMps = 4.5,
  windDirectionDeg = 25,
  waterTempC = 12
): HydroHumanState {
  const safeDt = Math.max(0.001, Math.min(0.08, dt));
  const g = SI_CONSTANTS.GRAVITY_MPS2;
  const rho = computeWaterDensityKgM3(waterTempC);

  const sample = sampleHydrodynamicPoint(state, human.x, human.z, timeS, windSpeedMps, windDirectionDeg);
  const hydro = evaluateSegmentedHumanHydrostatics(
    human.y,
    sample.surfaceElevationM,
    sample.waterDepthM,
    human.lungInflationReserve,
    waterTempC,
    g
  );

  const weightN = human.massKg * g;
  const vertDragN = hydro.submergedFraction > 0 ? -human.vy * 420.0 * hydro.submergedFraction : 0;
  const ay = (hydro.buoyancyForceN - weightN + vertDragN) / human.massKg;
  const nextVy = human.vy + ay * safeDt;
  let nextY = human.y + nextVy * safeDt;

  const targetZ = 185 + Math.cos(timeS * 0.16) * 28;
  const targetX = Math.sin(timeS * 0.25) * 8;
  const desiredHeading = Math.atan2(targetX - human.x, targetZ - human.z);
  const swimThrustFactor = hydro.submergedFraction > 0.1 ? human.swimForceN * human.lungInflationReserve : 0;
  const swimFx = Math.sin(desiredHeading) * swimThrustFactor;
  const swimFz = Math.cos(desiredHeading) * swimThrustFactor;

  const drag = computeQuadraticHydrodynamicDrag(
    human.vx,
    human.vz,
    sample.vxMps,
    sample.vzMps,
    Math.max(0.05, hydro.effectiveDragAreaM2),
    Math.max(0.5, hydro.weightedCd),
    rho
  );

  const nextVx = human.vx + ((swimFx + drag.fx) / human.massKg) * safeDt;
  const nextVz = human.vz + ((swimFz + drag.fz) / human.massKg) * safeDt;

  let nextX = human.x + nextVx * safeDt;
  let nextZ = human.z + nextVz * safeDt;

  const col = resolveBodyTerrainAndSolidCollision(state, nextX, nextY, nextZ, nextVx, nextVy, nextVz, 0.45);
  nextX = col.x;
  nextY = col.y;
  nextZ = col.z;

  return {
    ...human,
    x: nextX,
    y: nextY,
    z: nextZ,
    vx: col.vx,
    vy: col.vy,
    vz: col.vz,
    headingRad: desiredHeading,
    submergedFraction: hydro.submergedFraction,
    buoyancyForceN: hydro.buoyancyForceN,
    dragForceN: drag.magnitudeN,
  };
}
