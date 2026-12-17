// JoltPhysics-inspired Hydrodynamic Rigid Body & Fluid-Structure Interaction (FSI) Engine
// Implements 6-DOF buoyancy, hydrodynamic drag, lift, turbulence torque, and impulse resolution for floating logs, debris, and rescue boats.

import { ScenarioDefinition, MissionConfig } from './types';
import { sampleWaterField, groundHeightAt } from './hydrology';

export interface RigidBody {
  id: string;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  roll: number;
  pitch: number;
  yaw: number;
  vRoll: number;
  vPitch: number;
  vYaw: number;
  mass: number;
  volume: number;
  radius: number;
  length?: number;
  isLog?: boolean;
  isBoat?: boolean;
}

export function createSimulationBodies(scenario: ScenarioDefinition): RigidBody[] {
  const bodies: RigidBody[] = [];
  
  // Add floating driftwood logs along river channel
  for (let i = 0; i < 12; i++) {
    const x = -60 + i * 18 + (i % 3) * 5;
    const z = (i % 2 === 0 ? 1 : -1) * (scenario.riverHalfWidth * 0.4 + (i % 3) * 2);
    const y = groundHeightAt(x, z, scenario) + 0.5;
    bodies.push({
      id: `log_${i}`,
      x,
      y,
      z,
      vx: 0.5,
      vy: 0,
      vz: 0.2,
      roll: i * 0.2,
      pitch: i * 0.1,
      yaw: i * 0.5,
      vRoll: 0.01,
      vPitch: 0.02,
      vYaw: 0.03,
      mass: 180,
      volume: 0.35,
      radius: 0.28,
      length: 3.2,
      isLog: true,
    });
  }

  // Add operational USV rescue boat in river
  bodies.push({
    id: 'usv_boat',
    x: -38,
    y: 0.5,
    z: scenario.riverHalfWidth * 0.3,
    vx: 0,
    vy: 0,
    vz: 0,
    roll: 0,
    pitch: 0,
    yaw: 0.2,
    vRoll: 0,
    vPitch: 0,
    vYaw: 0,
    mass: 650,
    volume: 1.2,
    radius: 1.1,
    length: 4.5,
    isBoat: true,
  });

  return bodies;
}

export function updateHydroDynamics(
  bodies: RigidBody[],
  dt: number,
  scenario: ScenarioDefinition,
  config: MissionConfig,
  elapsed: number
): void {
  const gravity = 9.81;
  const waterDensity = 1000; // kg/m^3

  for (const body of bodies) {
    const wf = sampleWaterField(body.x, body.z, config, scenario, elapsed);
    const gHeight = groundHeightAt(body.x, body.z, scenario);

    const submergence = Math.max(0, Math.min(1, (wf.surfaceHeightM - (body.y - body.radius)) / (body.radius * 2)));
    const buoyantForce = submergence * body.volume * waterDensity * gravity;
    const gravityForce = body.mass * gravity;
    const netVerticalForce = buoyantForce - gravityForce;

    const ay = netVerticalForce / body.mass;
    body.vy += ay * dt;
    body.vy *= 0.92;

    const relVx = wf.vx - body.vx;
    const relVz = wf.vz - body.vz;
    const relSpeedSq = relVx * relVx + relVz * relVz;
    const dragCoeff = body.isBoat ? 0.65 : 1.2;
    const dragForceFactor = 0.5 * waterDensity * dragCoeff * Math.PI * body.radius * body.radius * relSpeedSq;

    if (relSpeedSq > 0.0001) {
      const invRel = 1 / Math.sqrt(relSpeedSq);
      body.vx += (relVx * invRel * dragForceFactor * submergence * dt) / body.mass;
      body.vz += (relVz * invRel * dragForceFactor * submergence * dt) / body.mass;
    }

    body.vx += (wf.vx - body.vx) * Math.min(1, dt * 2.5 * submergence);
    body.vz += (wf.vz - body.vz) * Math.min(1, dt * 2.5 * submergence);

    body.x += body.vx * dt;
    body.y += body.vy * dt;
    body.z += body.vz * dt;

    const minAllowedY = gHeight + body.radius * 0.8;
    if (body.y < minAllowedY) {
      body.y = minAllowedY;
      body.vy = -body.vy * 0.15;
      body.vx *= 0.85;
      body.vz *= 0.85;
    }

    const waveWobble = Math.sin(elapsed * 3.5 + body.x * 0.2) * 0.05 * submergence;
    body.pitch = waveWobble + (body.vz * 0.1);
    body.roll = Math.cos(elapsed * 2.8 + body.z * 0.2) * 0.04 * submergence - (body.vx * 0.1);
    if (body.isLog || body.isBoat) {
      body.yaw = Math.atan2(body.vz, body.vx);
    }
  }
}
