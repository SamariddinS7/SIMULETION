/**
 * Autonomous Surface Vessel (USV) 6-DOF-Lite Water-Hull Interaction & Wake Feedback
 */

import { computeWaterDensityKgM3, SI_CONSTANTS } from '../physics/PhysicsConfig';
import { worldToCellIndex } from '../physics/WaterGrid';
import { WaterFieldState } from '../physics/WaterState';
import { computeArchimedesBuoyancyN, sampleHydrodynamicPoint } from './BuoyancySystem';
import { resolveBodyTerrainAndSolidCollision } from './WaterCollision';

export interface HydroBoatState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  headingRad: number;
  angularVelRad: number;
  pitchRad: number;
  rollRad: number;
  massKg: number;
  hullVolumeM3: number;
  lengthM: number;
  beamM: number;
  heightM: number;
  throttle: number;
  submergedFraction: number;
  waterlineDraftM: number;
  localCurrentMps: number;
}

export function createCanyonBoatState(): HydroBoatState {
  return {
    x: 0.0,
    y: 14.5,
    z: 115.0,
    vx: 0,
    vy: 0,
    vz: 1.5,
    headingRad: 0.0,
    angularVelRad: 0,
    pitchRad: 0,
    rollRad: 0,
    massKg: 420.0,
    hullVolumeM3: 1.45,
    lengthM: 4.2,
    beamM: 1.65,
    heightM: 0.9,
    throttle: 0.35,
    submergedFraction: 0.3,
    waterlineDraftM: 0.27,
    localCurrentMps: 0,
  };
}

export function stepBoatWaterInteraction(
  boat: HydroBoatState,
  state: WaterFieldState,
  dt: number,
  timeS: number,
  targetWaypoint: { x: number; z: number } | null,
  windSpeedMps = 4.5,
  windDirectionDeg = 25,
  waterTempC = 12,
  injectWake = true
): HydroBoatState {
  const safeDt = Math.max(0.001, Math.min(0.08, dt));
  const g = SI_CONSTANTS.GRAVITY_MPS2;
  const rho = computeWaterDensityKgM3(waterTempC);

  const sinH = Math.sin(boat.headingRad);
  const cosH = Math.cos(boat.headingRad);
  const halfL = boat.lengthM * 0.42;
  const halfB = boat.beamM * 0.42;

  const bow = sampleHydrodynamicPoint(
    state,
    boat.x + sinH * halfL,
    boat.z + cosH * halfL,
    timeS,
    windSpeedMps,
    windDirectionDeg
  );
  const stern = sampleHydrodynamicPoint(
    state,
    boat.x - sinH * halfL,
    boat.z - cosH * halfL,
    timeS,
    windSpeedMps,
    windDirectionDeg
  );
  const port = sampleHydrodynamicPoint(
    state,
    boat.x - cosH * halfB,
    boat.z + sinH * halfB,
    timeS,
    windSpeedMps,
    windDirectionDeg
  );
  const stbd = sampleHydrodynamicPoint(
    state,
    boat.x + cosH * halfB,
    boat.z - sinH * halfB,
    timeS,
    windSpeedMps,
    windDirectionDeg
  );

  const avgSurfaceY =
    0.25 * (bow.surfaceElevationM + stern.surfaceElevationM + port.surfaceElevationM + stbd.surfaceElevationM);
  const avgDepth =
    0.25 * (bow.waterDepthM + stern.waterDepthM + port.waterDepthM + stbd.waterDepthM);
  const waterVx = 0.25 * (bow.vxMps + stern.vxMps + port.vxMps + stbd.vxMps);
  const waterVz = 0.25 * (bow.vzMps + stern.vzMps + port.vzMps + stbd.vzMps);

  const keelY = boat.y - boat.heightM * 0.5;
  const rawSubFrac =
    avgDepth > 0.05 ? Math.max(0, Math.min(1, (avgSurfaceY - keelY) / boat.heightM)) : 0;

  const buoy = computeArchimedesBuoyancyN(rawSubFrac, boat.hullVolumeM3, rho, g);
  const weightN = boat.massKg * g;
  const verticalDampingN = rawSubFrac > 0 ? -boat.vy * 1850.0 * rawSubFrac : 0;
  const ay = (buoy.buoyancyForceN - weightN + verticalDampingN) / boat.massKg;
  let nextVy = boat.vy + ay * safeDt;
  let nextY = boat.y + nextVy * safeDt;

  const targetPitch = Math.atan2(bow.surfaceElevationM - stern.surfaceElevationM, boat.lengthM * 0.84);
  const targetRoll = Math.atan2(stbd.surfaceElevationM - port.surfaceElevationM, boat.beamM * 0.84);
  const rotAlpha = 1 - Math.exp(-safeDt * 6.0);
  const nextPitch = boat.pitchRad + (targetPitch - boat.pitchRad) * rotAlpha;
  const nextRoll = boat.rollRad + (targetRoll - boat.rollRad) * rotAlpha;

  let desiredHeading = boat.headingRad;
  if (targetWaypoint) {
    desiredHeading = Math.atan2(targetWaypoint.x - boat.x, targetWaypoint.z - boat.z);
  } else {
    const patrolZ = 140 + Math.sin(timeS * 0.14) * 55;
    const patrolX = Math.sin(timeS * 0.22) * 14;
    desiredHeading = Math.atan2(patrolX - boat.x, patrolZ - boat.z);
  }

  let headErr = desiredHeading - boat.headingRad;
  while (headErr > Math.PI) headErr -= Math.PI * 2;
  while (headErr < -Math.PI) headErr += Math.PI * 2;

  const nextAngularVel = Math.max(-1.4, Math.min(1.4, headErr * 1.35)) * Math.min(1, rawSubFrac * 3);
  const nextHeading = boat.headingRad + nextAngularVel * safeDt;

  const thrustN = rawSubFrac > 0.08 ? boat.throttle * 1450.0 : 0;
  const thrustX = Math.sin(nextHeading) * thrustN;
  const thrustZ = Math.cos(nextHeading) * thrustN;

  const relVx = waterVx - boat.vx;
  const relVz = waterVz - boat.vz;
  const hx = Math.sin(nextHeading);
  const hz = Math.cos(nextHeading);
  const relSurge = relVx * hx + relVz * hz;
  const relSway = -relVx * hz + relVz * hx;

  const dragSurgeN = 0.5 * rho * 0.18 * (boat.beamM * boat.heightM * rawSubFrac) * Math.abs(relSurge) * relSurge;
  const dragSwayN = 0.5 * rho * 1.1 * (boat.lengthM * boat.heightM * rawSubFrac) * Math.abs(relSway) * relSway;

  const dragFx = dragSurgeN * hx - dragSwayN * hz;
  const dragFz = dragSurgeN * hz + dragSwayN * hx;

  const nextVx = boat.vx + ((thrustX + dragFx) / boat.massKg) * safeDt;
  const nextVz = boat.vz + ((thrustZ + dragFz) / boat.massKg) * safeDt;

  let nextX = boat.x + nextVx * safeDt;
  let nextZ = boat.z + nextVz * safeDt;

  const col = resolveBodyTerrainAndSolidCollision(
    state,
    nextX,
    nextY,
    nextZ,
    nextVx,
    nextVy,
    nextVz,
    boat.heightM * 0.5
  );
  nextX = col.x;
  nextY = col.y;
  nextZ = col.z;
  nextVy = col.vy;

  if (injectWake && rawSubFrac > 0.08) {
    const idx = worldToCellIndex(state.spec, nextX, nextZ);
    if (!state.solidMask[idx] && state.h[idx] > 0.15) {
      const speedRel = Math.hypot(relVx, relVz);
      state.foam[idx] = Math.min(1.0, state.foam[idx] + Math.min(0.18, speedRel * 0.02));
    }
  }

  return {
    ...boat,
    x: nextX,
    y: nextY,
    z: nextZ,
    vx: col.vx,
    vy: nextVy,
    vz: col.vz,
    headingRad: nextHeading,
    angularVelRad: nextAngularVel,
    pitchRad: nextPitch,
    rollRad: nextRoll,
    submergedFraction: buoy.submergedFraction,
    waterlineDraftM: buoy.submergedFraction * boat.heightM,
    localCurrentMps: Math.hypot(waterVx, waterVz),
  };
}
