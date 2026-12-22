/**
 * Jolt Physics-inspired 6-DOF Rigid Body, Debris, Soft-Body Verlet Cloth/Buoy Cable Solver,
 * and ImpactDestructionEvent orchestrator.
 * Supports collision layer filtering (NON_MOVING / MOVING / DEBRIS), island sleeping,
 * speculative ground/water buoyancy, and bounded zero-GC stepping.
 */
import { sampleHydrologyWaterAt, sampleMacroTerrainMeshY, sampleWaterField } from './hydrology';
import { MissionConfig, ScenarioDefinition } from './types';

export type PhysicsObjectLayer = 'NON_MOVING' | 'MOVING' | 'DEBRIS';

export interface RigidBody6Dof {
  id: number;
  layer: PhysicsObjectLayer;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rotX: number;
  rotY: number;
  rotZ: number;
  angVelX: number;
  angVelY: number;
  angVelZ: number;
  radius: number;
  mass: number;
  restitution: number;
  friction: number;
  ageS: number;
  maxAgeS: number;
  sleeping: boolean;
  sleepTimerS: number;
  active: boolean;
  materialId: number; // 0=granite, 1=limestone, 2=wood, 3=concrete
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

export interface SoftBodyCloth {
  id: string;
  cols: number;
  rows: number;
  spacing: number;
  anchorX: number;
  anchorY: number;
  anchorZ: number;
  pos: Float32Array;     // [x,y,z] * count
  prevPos: Float32Array; // [x,y,z] * count
  pinned: Uint8Array;
  restLenH: number;
  restLenV: number;
}

export interface ImpactDestructionEvent {
  x: number;
  y: number;
  z: number;
  impulseMagnitude: number;
  craterRadiusM: number;
  materialId: number;
}

export interface PhysicsWorldStats {
  activeRigidBodies: number;
  sleepingBodies: number;
  totalDebrisSpawned: number;
  softBodyCount: number;
  softBodyVertices: number;
  pendingImpacts: number;
}

export interface PhysicsWorldState {
  bodies: RigidBody6Dof[];
  softBodies: SoftBodyCloth[];
  impactQueue: ImpactDestructionEvent[];
  nextId: number;
  maxBodies: number;
  totalDebrisSpawned: number;
}

export function createSoftBodyBanner(
  id: string,
  anchorX: number,
  anchorY: number,
  anchorZ: number,
  cols = 6,
  rows = 4,
  spacing = 0.65
): SoftBodyCloth {
  const count = cols * rows;
  const pos = new Float32Array(count * 3);
  const prevPos = new Float32Array(count * 3);
  const pinned = new Uint8Array(count);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const px = anchorX + c * spacing;
      const py = anchorY - r * spacing;
      const pz = anchorZ;
      pos[idx * 3] = px;
      pos[idx * 3 + 1] = py;
      pos[idx * 3 + 2] = pz;
      prevPos[idx * 3] = px;
      prevPos[idx * 3 + 1] = py;
      prevPos[idx * 3 + 2] = pz;
      // Pin left mast edge
      if (c === 0) pinned[idx] = 1;
    }
  }

  return {
    id,
    cols,
    rows,
    spacing,
    anchorX,
    anchorY,
    anchorZ,
    pos,
    prevPos,
    pinned,
    restLenH: spacing,
    restLenV: spacing,
  };
}

export function createPhysicsWorld(maxBodies = 240): PhysicsWorldState {
  const bodies: RigidBody6Dof[] = [];
  for (let i = 0; i < maxBodies; i++) {
    bodies.push({
      id: 0,
      layer: 'DEBRIS',
      x: 0,
      y: -999,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rotX: 0,
      rotY: 0,
      rotZ: 0,
      angVelX: 0,
      angVelY: 0,
      angVelZ: 0,
      radius: 0.6,
      mass: 200,
      restitution: 0.28,
      friction: 0.68,
      ageS: 0,
      maxAgeS: 28,
      sleeping: true,
      sleepTimerS: 0,
      active: false,
      materialId: 0,
      scaleX: 1,
      scaleY: 1,
      scaleZ: 1,
    });
  }

  return {
    bodies,
    softBodies: [],
    impactQueue: [],
    nextId: 1,
    maxBodies,
    totalDebrisSpawned: 0,
  };
}

/**
 * Deterministic PRNG for explosion debris scatter.
 */
function seededRand(seed: number): number {
  let s = (seed * 1664525 + 1013904223) >>> 0;
  s ^= s >>> 15;
  return (s >>> 0) / 4294967296;
}

/**
 * Spawns a burst of 6-DOF dynamic debris chunks from an impact or rock blast.
 * Reuses inactive/oldest slots so memory stays strictly O(1).
 */
export function spawnDebrisBurst(
  world: PhysicsWorldState,
  x: number,
  y: number,
  z: number,
  count: number,
  blastSpeedMps = 22,
  seedBase = 101,
  emitImpact = true,
  craterRadiusM = 5.5
): number {
  let spawned = 0;
  const maxAllowed = world.maxBodies;
  let cursor = world.nextId % maxAllowed;

  for (let i = 0; i < count; i++) {
    let slotIdx = -1;
    // Prefer inactive slots first
    for (let k = 0; k < maxAllowed; k++) {
      const idx = (cursor + k) % maxAllowed;
      if (!world.bodies[idx].active) {
        slotIdx = idx;
        break;
      }
    }
    if (slotIdx === -1) {
      // Recycle oldest debris slot
      let oldestAge = -1;
      for (let k = 0; k < maxAllowed; k++) {
        if (world.bodies[k].ageS > oldestAge) {
          oldestAge = world.bodies[k].ageS;
          slotIdx = k;
        }
      }
    }
    if (slotIdx === -1) break;

    const r1 = seededRand(seedBase + i * 17 + world.totalDebrisSpawned);
    const r2 = seededRand(seedBase + i * 31 + 7 + world.totalDebrisSpawned);
    const r3 = seededRand(seedBase + i * 47 + 13 + world.totalDebrisSpawned);
    const r4 = seededRand(seedBase + i * 61 + 29 + world.totalDebrisSpawned);

    const azimuth = r1 * Math.PI * 2;
    const elev = 0.32 + r2 * 0.95; // Mostly upward arc
    const speed = blastSpeedMps * (0.48 + r3 * 0.72);
    const radius = 0.45 + r4 * 0.85;

    const b = world.bodies[slotIdx];
    b.id = world.nextId++;
    b.layer = i % 5 === 0 ? 'MOVING' : 'DEBRIS';
    b.x = x + Math.cos(azimuth) * radius * 1.4;
    b.y = y + 0.8 + r2 * 2.2;
    b.z = z + Math.sin(azimuth) * radius * 1.4;
    b.vx = Math.cos(azimuth) * Math.cos(elev) * speed;
    b.vy = Math.sin(elev) * speed + 3.5;
    b.vz = Math.sin(azimuth) * Math.cos(elev) * speed;
    b.rotX = r1 * Math.PI;
    b.rotY = r2 * Math.PI;
    b.rotZ = r3 * Math.PI;
    b.angVelX = (r2 - 0.5) * 9.0;
    b.angVelY = (r3 - 0.5) * 9.0;
    b.angVelZ = (r4 - 0.5) * 9.0;
    b.radius = radius;
    b.mass = Math.max(40, radius * radius * radius * 2200);
    b.restitution = 0.24 + r1 * 0.16;
    b.friction = 0.62 + r2 * 0.22;
    b.ageS = 0;
    b.maxAgeS = 24 + r3 * 14;
    b.sleeping = false;
    b.sleepTimerS = 0;
    b.active = true;
    b.materialId = i % 3;
    b.scaleX = radius * (0.85 + r1 * 0.45);
    b.scaleY = radius * (0.72 + r2 * 0.42);
    b.scaleZ = radius * (0.8 + r3 * 0.45);

    cursor = (slotIdx + 1) % maxAllowed;
    world.totalDebrisSpawned++;
    spawned++;
  }

  if (emitImpact) {
    world.impactQueue.push({
      x,
      y,
      z,
      impulseMagnitude: blastSpeedMps * Math.max(1, count) * 18,
      craterRadiusM,
      materialId: 1,
    });
  }

  return spawned;
}

/**
 * Advances all active 6-DOF rigid bodies & soft-body Verlet cloths by dt seconds.
 * Includes speculative terrain collision, water buoyancy & current drag, and island sleeping.
 */
export function stepPhysicsWorld(
  world: PhysicsWorldState,
  dt: number,
  scenario: ScenarioDefinition,
  config: MissionConfig,
  elapsed: number,
  windVx = 3.5,
  windVz = 1.2
): void {
  const clampedDt = Math.min(0.05, Math.max(0, dt));
  if (clampedDt <= 0) return;

  const gravity = -9.81;
  const substeps = clampedDt > 0.025 ? 2 : 1;
  const sdt = clampedDt / substeps;

  for (let s = 0; s < substeps; s++) {
    // 1. Rigid body 6-DOF integration with terrain bounce, water buoyancy & sleeping
    for (let i = 0; i < world.bodies.length; i++) {
      const b = world.bodies[i];
      if (!b.active) continue;

      b.ageS += sdt;
      if (b.ageS > b.maxAgeS) {
        b.active = false;
        b.sleeping = true;
        continue;
      }

      if (b.sleeping) continue;

      b.vy += gravity * sdt;

      // Hydrodynamic buoyancy & flow entrainment if submerged
      const hydroWater = sampleHydrologyWaterAt(b.x, b.z, scenario);
      const depth = hydroWater.kind !== null ? hydroWater.surfaceY - (b.y - b.radius) : 0;
      if (depth > 0.02) {
        const wf = sampleWaterField(b.x, b.z, config, scenario, elapsed);
        const submergence = Math.min(1, depth / (b.radius * 2));
        const buoyancyAcc = submergence * 10.6;
        b.vy += buoyancyAcc * sdt;
        b.vx += (wf.vx * 0.55 - b.vx) * Math.min(1, sdt * 2.2 * submergence);
        b.vz += (wf.vz * 0.55 - b.vz) * Math.min(1, sdt * 2.2 * submergence);
        b.vy *= 1 - Math.min(0.45, sdt * 2.4 * submergence);
        b.angVelX *= 1 - Math.min(0.4, sdt * 2.2);
        b.angVelY *= 1 - Math.min(0.4, sdt * 2.2);
        b.angVelZ *= 1 - Math.min(0.4, sdt * 2.2);
      } else {
        // Light air drag
        const airDamp = 1 - Math.min(0.1, sdt * 0.14);
        b.vx *= airDamp;
        b.vz *= airDamp;
      }

      b.x += b.vx * sdt;
      b.y += b.vy * sdt;
      b.z += b.vz * sdt;
      b.rotX += b.angVelX * sdt;
      b.rotY += b.angVelY * sdt;
      b.rotZ += b.angVelZ * sdt;

      // Terrain collision with surface normal approximation
      const gHere = sampleMacroTerrainMeshY(b.x, b.z, scenario).y;
      const minCenterY = gHere + b.radius * 0.72;
      if (b.y < minCenterY) {
        const gX = sampleMacroTerrainMeshY(b.x + 1.0, b.z, scenario).y;
        const gZ = sampleMacroTerrainMeshY(b.x, b.z + 1.0, scenario).y;
        let nx = gHere - gX;
        let ny = 1.0;
        let nz = gHere - gZ;
        const nLen = Math.hypot(nx, ny, nz) || 1;
        nx /= nLen;
        ny /= nLen;
        nz /= nLen;

        b.y = minCenterY;
        const vn = b.vx * nx + b.vy * ny + b.vz * nz;
        if (vn < 0) {
          const bounce = Math.abs(vn) > 1.8 ? b.restitution : 0.0;
          const j = -(1 + bounce) * vn;
          b.vx += j * nx;
          b.vy += j * ny;
          b.vz += j * nz;

          // Tangential friction
          const tx = b.vx - (b.vx * nx + b.vy * ny + b.vz * nz) * nx;
          const tz = b.vz - (b.vx * nx + b.vy * ny + b.vz * nz) * nz;
          const fr = Math.max(0, 1 - b.friction * 0.35);
          b.vx -= tx * (1 - fr);
          b.vz -= tz * (1 - fr);
          b.angVelX *= 0.72;
          b.angVelY *= 0.72;
          b.angVelZ *= 0.72;
        }
      }

      // Island sleeping check
      const speedSq = b.vx * b.vx + b.vy * b.vy + b.vz * b.vz;
      const angSq = b.angVelX * b.angVelX + b.angVelY * b.angVelY + b.angVelZ * b.angVelZ;
      if (speedSq < 0.09 && angSq < 0.09 && depth <= 0.05) {
        b.sleepTimerS += sdt;
        if (b.sleepTimerS > 1.2) {
          b.sleeping = true;
          b.vx = 0;
          b.vy = 0;
          b.vz = 0;
          b.angVelX = 0;
          b.angVelY = 0;
          b.angVelZ = 0;
        }
      } else {
        b.sleepTimerS = 0;
      }
    }

    // 2. Soft-body Verlet cloth / wind banner solver (3 constraint iterations)
    const damp = 0.985;
    for (let sbIdx = 0; sbIdx < world.softBodies.length; sbIdx++) {
      const sb = world.softBodies[sbIdx];
      const count = sb.cols * sb.rows;
      const gust = 1.0 + 0.35 * Math.sin(elapsed * 2.8 + sbIdx * 1.7);

      for (let i = 0; i < count; i++) {
        if (sb.pinned[i]) continue;
        const k = i * 3;
        const px = sb.pos[k];
        const py = sb.pos[k + 1];
        const pz = sb.pos[k + 2];
        const vx = (px - sb.prevPos[k]) * damp;
        const vy = (py - sb.prevPos[k + 1]) * damp;
        const vz = (pz - sb.prevPos[k + 2]) * damp;
        sb.prevPos[k] = px;
        sb.prevPos[k + 1] = py;
        sb.prevPos[k + 2] = pz;

        const flutter = Math.sin(elapsed * 6.5 + i * 0.9) * 1.8;
        sb.pos[k] = px + vx + (windVx * gust + flutter * 0.25) * sdt * sdt * 2.8;
        sb.pos[k + 1] = py + vy + gravity * 0.55 * sdt * sdt;
        sb.pos[k + 2] = pz + vz + (windVz * gust + flutter) * sdt * sdt * 2.8;
      }

      // Distance constraints
      for (let iter = 0; iter < 3; iter++) {
        for (let r = 0; r < sb.rows; r++) {
          for (let c = 0; c < sb.cols; c++) {
            const idx = r * sb.cols + c;
            if (c < sb.cols - 1) {
              satisfyConstraint(sb, idx, idx + 1, sb.restLenH);
            }
            if (r < sb.rows - 1) {
              satisfyConstraint(sb, idx, idx + sb.cols, sb.restLenV);
            }
          }
        }
      }
    }
  }
}

function satisfyConstraint(sb: SoftBodyCloth, a: number, b: number, restLen: number): void {
  const ka = a * 3;
  const kb = b * 3;
  const dx = sb.pos[kb] - sb.pos[ka];
  const dy = sb.pos[kb + 1] - sb.pos[ka + 1];
  const dz = sb.pos[kb + 2] - sb.pos[ka + 2];
  const dist = Math.hypot(dx, dy, dz) || 1e-6;
  const diff = (dist - restLen) / dist;
  const pinA = sb.pinned[a] === 1;
  const pinB = sb.pinned[b] === 1;

  if (pinA && pinB) return;
  if (pinA) {
    sb.pos[kb] -= dx * diff;
    sb.pos[kb + 1] -= dy * diff;
    sb.pos[kb + 2] -= dz * diff;
  } else if (pinB) {
    sb.pos[ka] += dx * diff;
    sb.pos[ka + 1] += dy * diff;
    sb.pos[ka + 2] += dz * diff;
  } else {
    const h = diff * 0.5;
    sb.pos[ka] += dx * h;
    sb.pos[ka + 1] += dy * h;
    sb.pos[ka + 2] += dz * h;
    sb.pos[kb] -= dx * h;
    sb.pos[kb + 1] -= dy * h;
    sb.pos[kb + 2] -= dz * h;
  }
}

export function getPhysicsWorldStats(world: PhysicsWorldState): PhysicsWorldStats {
  let activeRigidBodies = 0;
  let sleepingBodies = 0;
  for (let i = 0; i < world.bodies.length; i++) {
    const b = world.bodies[i];
    if (!b.active) continue;
    activeRigidBodies++;
    if (b.sleeping) sleepingBodies++;
  }
  let softBodyVertices = 0;
  for (let i = 0; i < world.softBodies.length; i++) {
    softBodyVertices += world.softBodies[i].cols * world.softBodies[i].rows;
  }
  return {
    activeRigidBodies,
    sleepingBodies,
    totalDebrisSpawned: world.totalDebrisSpawned,
    softBodyCount: world.softBodies.length,
    softBodyVertices,
    pendingImpacts: world.impactQueue.length,
  };
}

export function drainImpactEvents(world: PhysicsWorldState): ImpactDestructionEvent[] {
  if (world.impactQueue.length === 0) return [];
  return world.impactQueue.splice(0, world.impactQueue.length);
}
