import {
  WindFieldSample,
  damReservoirUpstreamStopX,
  getGlacialDamInfo,
  macroCoastlineX,
  macroRiverCenterZ,
  macroRiverHalfWidth,
  macroTerrainHeightAt,
  riverCenterZ,
  sampleWaterField,
  sampleWindField,
} from './hydrology';
import {
  DroneState,
  MissionConfig,
  Obstacle,
  PerceptionState,
  ScenarioDefinition,
  TargetReportMessage,
  UsvState,
  Vec2,
} from './types';

function normalizeAngle(rad: number): number {
  let a = rad;
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

// Continuous Collision Detection (swept segment vs circular obstacle hull)
function resolveSweptObstacleCollisions(
  startX: number,
  startZ: number,
  endX: number,
  endZ: number,
  obstacles: Obstacle[],
  hullRadiusM: number
): { x: number; z: number; minClearance: number; collided: boolean } {
  let rx = endX;
  let rz = endZ;
  let minClearance = 99;
  let collided = false;

  const segDx = endX - startX;
  const segDz = endZ - startZ;
  const segLenSq = segDx * segDx + segDz * segDz;

  for (const obs of obstacles) {
    const t =
      segLenSq > 1e-6
        ? Math.max(
            0,
            Math.min(1, ((obs.x - startX) * segDx + (obs.z - startZ) * segDz) / segLenSq)
          )
        : 1;
    const closestX = startX + segDx * t;
    const closestZ = startZ + segDz * t;
    const sweptClearance = Math.hypot(closestX - obs.x, closestZ - obs.z) - obs.radius;
    if (sweptClearance < minClearance) minClearance = sweptClearance;
    if (sweptClearance < hullRadiusM) {
      collided = true;
    }

    // Resolve any hull penetration cleanly along contact normal
    const dx = rx - obs.x;
    const dz = rz - obs.z;
    const d = Math.hypot(dx, dz);
    const minAllowed = obs.radius + hullRadiusM;
    if (d < minAllowed) {
      const nx = d > 1e-4 ? dx / d : segLenSq > 1e-6 ? -segDz / Math.sqrt(segLenSq) : 0;
      const nz = d > 1e-4 ? dz / d : segLenSq > 1e-6 ? segDx / Math.sqrt(segLenSq) : 1;
      rx = obs.x + nx * minAllowed;
      rz = obs.z + nz * minAllowed;
    }
  }

  return { x: rx, z: rz, minClearance, collided };
}

export function createDroneState(
  config: MissionConfig,
  scenario: ScenarioDefinition
): DroneState {
  return {
    id: 'UAV-SEARCH-01',
    position: {
      x: scenario.droneStart.x,
      y: config.droneSearchAltitudeM,
      z: scenario.droneStart.z,
    },
    velocity: { x: 0, y: 0, z: 0 },
    headingRad: 0,
    pitchRad: 0,
    rollRad: 0,
    gimbalPitchRad: -1.18,
    gimbalYawRad: 0,
    fovDeg: 54,
    batteryPct: 100,
    powerDrawW: 95,
    waypointIndex: 0,
    mode: 'standby',
    commsOk: true,
    rotorPhase: 0,
    trail: [{ x: scenario.droneStart.x, z: scenario.droneStart.z }],
  };
}

export function stepDrone(
  drone: DroneState,
  perception: PerceptionState,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  dt: number,
  timeS: number,
  commsOk: boolean,
  floodWaterRiseM = 0
): DroneState {
  const waypoints = scenario.searchWaypoints;
  let mode = drone.mode;
  let waypointIndex = drone.waypointIndex;

  if (drone.batteryPct <= 3) {
    mode = 'rth_hold';
  } else if (
    perception.trackId &&
    perception.estimatedPos &&
    perception.lastSeenS !== null &&
    timeS - perception.lastSeenS < 6.0
  ) {
    mode = 'track_orbit';
  } else {
    mode = 'search_pattern';
  }

  let targetX = scenario.droneStart.x;
  let targetZ = scenario.droneStart.z;
  const waterHere = sampleWaterField(
    drone.position.x,
    drone.position.z,
    config,
    scenario,
    timeS,
    floodWaterRiseM
  );
  const groundOrWaterY = Math.max(
    waterHere.surfaceHeightM,
    macroTerrainHeightAt(drone.position.x, drone.position.z, scenario)
  );
  const targetY = groundOrWaterY + config.droneSearchAltitudeM;

  if (mode === 'search_pattern') {
    const wp = waypoints[waypointIndex % waypoints.length];
    targetX = wp.x;
    targetZ = wp.z;
    const dist = Math.hypot(targetX - drone.position.x, targetZ - drone.position.z);
    if (dist < 2.8) {
      waypointIndex = (waypointIndex + 1) % waypoints.length;
    }
  } else if (mode === 'track_orbit' && perception.estimatedPos) {
    // Loiter circle of radius 9.5m around estimated target to maintain optical lock
    const orbitAngle = timeS * 0.45;
    targetX = perception.estimatedPos.x + Math.cos(orbitAngle) * 9.5;
    targetZ = perception.estimatedPos.z + Math.sin(orbitAngle) * 9.5;
  }

  const dx = targetX - drone.position.x;
  const dz = targetZ - drone.position.z;
  const desiredHeading = Math.atan2(dz, dx);
  const distToTarget = Math.hypot(dx, dz);

  const cruiseSpeed =
    mode === 'track_orbit'
      ? Math.min(28, Math.max(6.0, distToTarget * 1.15))
      : Math.min(22, Math.max(8.2, distToTarget * 0.6));
  const speed = Math.min(cruiseSpeed, distToTarget * 1.4);

  // Wind disturbance slightly nudges ground velocity
  const windVx = config.windSpeedMps * 0.14 * Math.cos(0.4);
  const windVz = config.windSpeedMps * 0.14 * Math.sin(0.4);

  const vx = (distToTarget > 0.2 ? Math.cos(desiredHeading) * speed : 0) + windVx * 0.25;
  const vz = (distToTarget > 0.2 ? Math.sin(desiredHeading) * speed : 0) + windVz * 0.25;
  const vy = (targetY - drone.position.y) * 1.8;

  const headingDiff = normalizeAngle(desiredHeading - drone.headingRad);
  const nextHeading = normalizeAngle(drone.headingRad + headingDiff * Math.min(1, dt * 3.5));

  // Gimbal aims downward at search sector or tracks target
  let gimbalPitchRad = -1.22;
  let gimbalYawRad = 0;
  if (mode === 'track_orbit' && perception.estimatedPos) {
    const tdx = perception.estimatedPos.x - drone.position.x;
    const tdz = perception.estimatedPos.z - drone.position.z;
    const horiz = Math.max(0.5, Math.hypot(tdx, tdz));
    gimbalPitchRad = -Math.atan2(Math.max(2, drone.position.y - groundOrWaterY), horiz);
    gimbalYawRad = normalizeAngle(Math.atan2(tdz, tdx) - nextHeading);
  }

  const nextPos = {
    x: drone.position.x + vx * dt,
    y: drone.position.y + vy * dt,
    z: drone.position.z + vz * dt,
  };

  const batteryDrain = dt * (0.045 + config.windSpeedMps * 0.004);
  const nextBattery =
    mode === 'track_orbit'
      ? Math.max(2, Number((drone.batteryPct - batteryDrain).toFixed(2)))
      : Math.max(0, Number((drone.batteryPct - batteryDrain).toFixed(2)));
  const powerDrawW = Math.round(180 + speed * 24 + config.windSpeedMps * 12);
  const trail =
    drone.trail.length === 0 ||
    Math.hypot(
      nextPos.x - drone.trail[drone.trail.length - 1].x,
      nextPos.z - drone.trail[drone.trail.length - 1].z
    ) > 1.8
      ? [...drone.trail.slice(-140), { x: nextPos.x, z: nextPos.z }]
      : drone.trail;

  const targetPitch = Math.max(-0.18, Math.min(0.18, -speed * 0.015));
  const targetRoll = Math.max(-0.22, Math.min(0.22, headingDiff * 0.35));
  const attAlpha = 1 - Math.exp(-Math.max(0, dt) * 6.5);

  return {
    ...drone,
    position: nextPos,
    velocity: { x: vx, y: vy, z: vz },
    headingRad: nextHeading,
    pitchRad: drone.pitchRad + (targetPitch - drone.pitchRad) * attAlpha,
    rollRad: drone.rollRad + (targetRoll - drone.rollRad) * attAlpha,
    gimbalPitchRad,
    gimbalYawRad,
    batteryPct: nextBattery,
    powerDrawW,
    waypointIndex,
    mode,
    commsOk,
    rotorPhase: drone.rotorPhase + dt * 32,
    trail,
  };
}

export function createUsvState(scenario: ScenarioDefinition): UsvState {
  return {
    id: 'USV-RESCUE-01',
    x: scenario.usvStart.x,
    z: scenario.usvStart.z,
    headingRad: scenario.usvStart.headingRad,
    speedMps: 0,
    angularVelRad: 0,
    throttle: 0,
    rudderRad: 0,
    batteryPct: 100,
    powerDrawW: 45,
    mode: 'standby',
    plannedPath: [],
    trail: [{ x: scenario.usvStart.x, z: scenario.usvStart.z }],
    collisionCount: 0,
    crossTrackErrorM: 0,
    minObstacleClearanceM: 99,
    targetReportRejectedReason: null,
  };
}

export function createReservoirUsvState(scenario: ScenarioDefinition): UsvState {
  const dam = getGlacialDamInfo(scenario);
  const startX = dam.x - 145;
  const startZ = dam.z;
  return {
    id: 'USV-RESERVOIR-02',
    x: startX,
    z: startZ,
    headingRad: 0.2,
    speedMps: 0,
    angularVelRad: 0,
    throttle: 0.18,
    rudderRad: 0,
    batteryPct: 100,
    powerDrawW: 85,
    mode: 'transit',
    plannedPath: [
      { x: dam.x - 95, z: dam.z - 36 },
      { x: dam.x - 185, z: dam.z - 36 },
      { x: dam.x - 215, z: dam.z + 36 },
      { x: dam.x - 105, z: dam.z + 36 },
    ],
    trail: [{ x: startX, z: startZ }],
    collisionCount: 0,
    crossTrackErrorM: 0,
    minObstacleClearanceM: 42,
    targetReportRejectedReason: null,
  };
}

export function isWaterNavigable(
  x: number,
  z: number,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  timeS: number,
  floodWaterRiseM = 0
): boolean {
  const dam = getGlacialDamInfo(scenario);
  const minX = Math.max(scenario.macroBounds.minX + 18, dam.x + 18);
  if (
    x < minX ||
    x > scenario.macroBounds.maxX - 18 ||
    z < scenario.macroBounds.minZ + 18 ||
    z > scenario.macroBounds.maxZ - 18
  ) {
    return false;
  }
  return sampleWaterField(x, z, config, scenario, timeS, floodWaterRiseM).depthM >= 0.35;
}

function isWaterSegmentClear(
  a: Vec2,
  b: Vec2,
  obstacles: Obstacle[],
  safetyMarginM: number,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  timeS: number,
  floodWaterRiseM: number,
  steps = 14
): boolean {
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t;
    const z = a.z + (b.z - a.z) * t;
    if (!isWaterNavigable(x, z, config, scenario, timeS, floodWaterRiseM)) {
      return false;
    }
    for (const obs of obstacles) {
      if (Math.hypot(x - obs.x, z - obs.z) < obs.radius + safetyMarginM * 0.7) {
        return false;
      }
    }
  }
  return true;
}

function localChannelCenterZ(x: number, scenario: ScenarioDefinition): number {
  return Math.abs(x) <= 95 ? riverCenterZ(x, scenario.id) : macroRiverCenterZ(x, scenario.id);
}

function localChannelHalfWidth(x: number, scenario: ScenarioDefinition): number {
  return Math.abs(x) <= 95
    ? Math.max(scenario.riverHalfWidth, macroRiverHalfWidth(x, scenario))
    : macroRiverHalfWidth(x, scenario);
}

// Compute obstacle-aware, water-navigable & wind-crab compensated polyline path
export function planUsvRoute(
  start: Vec2,
  goal: Vec2,
  obstacles: Obstacle[],
  safetyMarginM: number,
  scenario: ScenarioDefinition,
  windSample?: WindFieldSample,
  config?: MissionConfig,
  timeS = 0,
  floodWaterRiseM = 0
): Vec2[] {
  const path: Vec2[] = [start];
  let curr = { ...start };
  const maxIterations = 12;

  for (let iter = 0; iter < maxIterations; iter++) {
    const dx = goal.x - curr.x;
    const dz = goal.z - curr.z;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1.5) break;

    const dirX = dx / segLen;
    const dirZ = dz / segLen;

    let blockingObs: Obstacle | null = null;
    let closestProj = segLen;

    for (const obs of obstacles) {
      const clearance = obs.radius + safetyMarginM;
      const toObsX = obs.x - curr.x;
      const toObsZ = obs.z - curr.z;
      const proj = toObsX * dirX + toObsZ * dirZ;
      if (proj <= 0 || proj >= segLen) continue;

      const perpDist = Math.abs(toObsX * -dirZ + toObsZ * dirX);
      if (perpDist < clearance && proj < closestProj) {
        closestProj = proj;
        blockingObs = obs;
      }
    }

    if (!blockingObs) {
      if (windSample && windSample.speedMps > 2.4 && segLen > 7.5 && path.length === 1) {
        const crossWind = windSample.vx * -dirZ + windSample.vz * dirX;
        const crabShift = Math.max(-2.6, Math.min(2.6, -crossWind * 0.24));
        if (Math.abs(crabShift) > 0.3) {
          const midX = curr.x + dx * 0.45 - dirZ * crabShift;
          const midZ = curr.z + dz * 0.45 + dirX * crabShift;
          const cz = localChannelCenterZ(midX, scenario);
          const hw = localChannelHalfWidth(midX, scenario);
          const bankSafe =
            Math.abs(midZ - cz) < hw - 2.2 &&
            (!config || isWaterNavigable(midX, midZ, config, scenario, timeS, floodWaterRiseM));
          const obsSafe = obstacles.every(
            (o) => Math.hypot(midX - o.x, midZ - o.z) > o.radius + safetyMarginM
          );
          if (bankSafe && obsSafe) {
            path.push({
              x: Number(midX.toFixed(2)),
              z: Number(midZ.toFixed(2)),
            });
          }
        }
      }
      break;
    }

    const clearance = blockingObs.radius + safetyMarginM + 1.2;
    const cross =
      (blockingObs.x - curr.x) * -dirZ + (blockingObs.z - curr.z) * dirX;
    // Steer around the side with greater river channel room and clearance to other obstacles
    const centerZ = localChannelCenterZ(blockingObs.x, scenario);
    const hw = localChannelHalfWidth(blockingObs.x, scenario);
    const sideA = {
      x: blockingObs.x - dirZ * clearance,
      z: blockingObs.z + dirX * clearance,
    };
    const sideB = {
      x: blockingObs.x + dirZ * clearance,
      z: blockingObs.z - dirX * clearance,
    };

    const marginA = hw - Math.abs(sideA.z - centerZ);
    const marginB = hw - Math.abs(sideB.z - centerZ);

    let chosen = cross >= 0 ? sideB : sideA;
    if (marginA > 2.5 && marginB <= 2.5) chosen = sideA;
    else if (marginB > 2.5 && marginA <= 2.5) chosen = sideB;
    else {
      // Both sides have channel room: check clearance against other obstacles
      const otherObsA = obstacles.filter((o) => o.id !== blockingObs!.id);
      const minClearA = otherObsA.length > 0
        ? Math.min(...otherObsA.map((o) => Math.hypot(sideA.x - o.x, sideA.z - o.z) - o.radius))
        : 99;
      const minClearB = otherObsA.length > 0
        ? Math.min(...otherObsA.map((o) => Math.hypot(sideB.x - o.x, sideB.z - o.z) - o.radius))
        : 99;
      if (minClearA < safetyMarginM + 0.5 && minClearB >= safetyMarginM + 0.5) chosen = sideB;
      else if (minClearB < safetyMarginM + 0.5 && minClearA >= safetyMarginM + 0.5) chosen = sideA;
      else chosen = marginA >= marginB ? sideA : sideB;
    }

    path.push({
      x: Number(chosen.x.toFixed(2)),
      z: Number(chosen.z.toFixed(2)),
    });
    curr = chosen;
  }

  path.push({ x: Number(goal.x.toFixed(2)), z: Number(goal.z.toFixed(2)) });

  // Water-only detour refinement for headlands, river bends, and offshore islands (when config provided)
  if (config) {
    let detoursInserted = 0;
    for (let segIdx = 0; segIdx < path.length - 1 && detoursInserted < 3; segIdx++) {
      const a = path[segIdx];
      const b = path[segIdx + 1];
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 20) continue;

      const samples = Math.min(24, Math.max(6, Math.ceil(segLen / 28)));
      let firstBlocked: Vec2 | null = null;
      let lastBlocked: Vec2 | null = null;

      for (let s = 1; s < samples; s++) {
        const t = s / samples;
        const sx = a.x + dx * t;
        const sz = a.z + dz * t;
        if (!isWaterNavigable(sx, sz, config, scenario, timeS, floodWaterRiseM)) {
          if (!firstBlocked) firstBlocked = { x: sx, z: sz };
          lastBlocked = { x: sx, z: sz };
        }
      }

      if (firstBlocked && lastBlocked) {
        const mx = (firstBlocked.x + lastBlocked.x) * 0.5;
        const mz = (firstBlocked.z + lastBlocked.z) * 0.5;
        const dirX = dx / segLen;
        const dirZ = dz / segLen;

        const candidates: Vec2[] = [];
        if (mx <= macroCoastlineX(mz, scenario.id) + 50) {
          candidates.push({ x: mx, z: macroRiverCenterZ(mx, scenario.id) });
        }
        for (const off of [90, -90, 180, -180, 320, -320, 480, -480, 680, -680]) {
          candidates.push({ x: mx - dirZ * off, z: mz + dirX * off });
        }

        let bestCand: Vec2 | null = null;
        let bestLen = Infinity;
        for (const c of candidates) {
          if (!isWaterNavigable(c.x, c.z, config, scenario, timeS, floodWaterRiseM)) continue;
          const totalLen = Math.hypot(c.x - a.x, c.z - a.z) + Math.hypot(b.x - c.x, b.z - c.z);
          if (totalLen >= bestLen) continue;
          if (
            isWaterSegmentClear(a, c, obstacles, safetyMarginM, config, scenario, timeS, floodWaterRiseM) &&
            isWaterSegmentClear(c, b, obstacles, safetyMarginM, config, scenario, timeS, floodWaterRiseM)
          ) {
            bestLen = totalLen;
            bestCand = c;
          }
        }
        if (!bestCand) {
          // Fallback: pick any navigable candidate closest to segment midpoint
          for (const c of candidates) {
            if (!isWaterNavigable(c.x, c.z, config, scenario, timeS, floodWaterRiseM)) continue;
            const totalLen = Math.hypot(c.x - a.x, c.z - a.z) + Math.hypot(b.x - c.x, b.z - c.z);
            if (totalLen < bestLen) {
              bestLen = totalLen;
              bestCand = c;
            }
          }
        }
        if (bestCand) {
          path.splice(segIdx + 1, 0, {
            x: Number(bestCand.x.toFixed(2)),
            z: Number(bestCand.z.toFixed(2)),
          });
          detoursInserted += 1;
        }
      }
    }
  }

  return path;
}

export function isTargetReportValid(
  report: TargetReportMessage | null,
  timeS: number
): { valid: boolean; reason: string | null } {
  if (!report) {
    return { valid: false, reason: 'No active target report' };
  }
  if (report.stale || timeS > report.valid_until_s) {
    return { valid: false, reason: `Stale target report (expired at ${report.valid_until_s}s)` };
  }
  if (!report.local_xy || report.uncertainty_radius_m === null) {
    return { valid: false, reason: 'Missing target coordinate geometry' };
  }
  return { valid: true, reason: null };
}

function clampToNavigableWater(
  fromX: number,
  fromZ: number,
  toX: number,
  toZ: number,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  timeS: number,
  floodWaterRiseM: number
): Vec2 {
  const dam = getGlacialDamInfo(scenario);
  const minX = Math.max(scenario.macroBounds.minX + 18, dam.x + 18);
  const maxX = scenario.macroBounds.maxX - 18;
  const minZ = scenario.macroBounds.minZ + 18;
  const maxZ = scenario.macroBounds.maxZ - 18;

  const cx = Math.max(minX, Math.min(maxX, toX));
  const cz = Math.max(minZ, Math.min(maxZ, toZ));

  if (isWaterNavigable(cx, cz, config, scenario, timeS, floodWaterRiseM)) {
    return { x: cx, z: cz };
  }
  if (isWaterNavigable(cx, fromZ, config, scenario, timeS, floodWaterRiseM)) {
    return { x: cx, z: fromZ };
  }
  if (isWaterNavigable(fromX, cz, config, scenario, timeS, floodWaterRiseM)) {
    return { x: fromX, z: cz };
  }

  let best: Vec2 | null = null;
  let bestDepth = 0.34;
  for (const radius of [3, 8, 14, 24]) {
    for (let i = 0; i < 8; i++) {
      const ang = (i / 8) * Math.PI * 2;
      const sx = Math.max(minX, Math.min(maxX, fromX + Math.cos(ang) * radius));
      const sz = Math.max(minZ, Math.min(maxZ, fromZ + Math.sin(ang) * radius));
      const w = sampleWaterField(sx, sz, config, scenario, timeS, floodWaterRiseM);
      if (w.depthM > bestDepth) {
        bestDepth = w.depthM;
        best = { x: sx, z: sz };
      }
    }
    if (best) break;
  }
  if (fromX <= macroCoastlineX(fromZ, scenario.id) + 40) {
    const centerZ = macroRiverCenterZ(fromX, scenario.id);
    const w = sampleWaterField(fromX, centerZ, config, scenario, timeS, floodWaterRiseM);
    if (w.depthM > bestDepth) {
      best = {
        x: fromX,
        z: fromZ + Math.sign(centerZ - fromZ) * Math.min(4, Math.abs(centerZ - fromZ)),
      };
    }
  }
  return best ?? { x: fromX, z: fromZ };
}

export function stepUsv(
  usv: UsvState,
  report: TargetReportMessage | null,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  dt: number,
  timeS: number,
  commsOk: boolean,
  landslideSurgeIntensity = 0,
  floodWaterRiseM = 0
): { usv: UsvState; rejectedStale: boolean; enteredFallback: boolean } {
  const water = sampleWaterField(usv.x, usv.z, config, scenario, timeS, floodWaterRiseM);
  const wind = sampleWindField(
    usv.x,
    usv.z,
    config,
    scenario,
    timeS,
    landslideSurgeIntensity
  );
  const validation = isTargetReportValid(report, timeS);

  // Measure initial static clearance before planning
  let minClearance = 99;
  for (const obs of scenario.obstacles) {
    const dist = Math.hypot(usv.x - obs.x, usv.z - obs.z) - obs.radius;
    if (dist < minClearance) minClearance = dist;
  }

  const inertiaAlpha = 1 - Math.exp(-Math.max(0, dt) * 4.8);
  const prevVx = Math.cos(usv.headingRad) * usv.speedMps;
  const prevVz = Math.sin(usv.headingRad) * usv.speedMps;

  if (!commsOk || (!validation.valid && usv.mode !== 'standby')) {
    const rejectedStale = Boolean(report && !validation.valid && timeS > report.valid_until_s);
    const enteredFallback = usv.mode !== 'safe_fallback';
    // Safe fallback: hold position against river current & wind gusts at low throttle with inertial smoothing
    const counterHeading = Math.atan2(-water.vz, -water.vx);
    const headingErr = normalizeAngle(counterHeading - usv.headingRad);
    const nextHeading = normalizeAngle(usv.headingRad + headingErr * Math.min(1, dt * 1.8));
    const holdThrust = Math.min(config.usvMaxSpeedMps * 0.45, water.speedMps);
    const targetVx = Math.cos(nextHeading) * holdThrust + water.vx * 0.85 + wind.vx * 0.08;
    const targetVz = Math.sin(nextHeading) * holdThrust + water.vz * 0.85 + wind.vz * 0.08;
    const vx = prevVx + (targetVx - prevVx) * inertiaAlpha;
    const vz = prevVz + (targetVz - prevVz) * inertiaAlpha;

    const clampedFallback = clampToNavigableWater(
      usv.x,
      usv.z,
      usv.x + vx * dt,
      usv.z + vz * dt,
      config,
      scenario,
      timeS,
      floodWaterRiseM
    );

    const ccd = resolveSweptObstacleCollisions(
      usv.x,
      usv.z,
      clampedFallback.x,
      clampedFallback.z,
      scenario.obstacles,
      0.7
    );

    const fallbackThrottle = 0.25;
    const fallbackDrain = dt * (0.015 + fallbackThrottle * 0.045);
    return {
      usv: {
        ...usv,
        x: ccd.x,
        z: ccd.z,
        headingRad: nextHeading,
        speedMps: Number(Math.hypot(vx, vz).toFixed(2)),
        throttle: fallbackThrottle,
        batteryPct: Math.max(0, Number((usv.batteryPct - fallbackDrain).toFixed(2))),
        powerDrawW: Math.round(60 + fallbackThrottle * 520),
        mode: 'safe_fallback',
        targetReportRejectedReason: !commsOk
          ? 'Communications link lost — holding station'
          : validation.reason,
        minObstacleClearanceM: Number(ccd.minClearance.toFixed(2)),
        collisionCount: usv.collisionCount + (ccd.collided ? 1 : 0),
      },
      rejectedStale,
      enteredFallback,
    };
  }

  if (!report || !report.local_xy) {
    return {
      usv: {
        ...usv,
        powerDrawW: 45,
        mode: 'standby',
        minObstacleClearanceM: Number(minClearance.toFixed(2)),
      },
      rejectedStale: false,
      enteredFallback: false,
    };
  }

  const goal = report.local_xy;
  const plannedPath = planUsvRoute(
    { x: usv.x, z: usv.z },
    goal,
    scenario.obstacles,
    config.safetyMarginM,
    scenario,
    wind,
    config,
    timeS,
    floodWaterRiseM
  );

  const distToGoal = Math.hypot(goal.x - usv.x, goal.z - usv.z);
  const nextWp = plannedPath.length > 1 ? plannedPath[1] : goal;

  let mode: UsvState['mode'] = 'transit';
  if (distToGoal < 3.0) {
    mode = 'rescue_hold';
  } else if (minClearance < config.safetyMarginM + 2.2 || plannedPath.length > 2) {
    mode = 'obstacle_avoid';
  }

  // Long-range ocean pursuit sprint for wide coastal/island rescues
  const effectiveMaxSpeed =
    distToGoal > 35
      ? Math.max(config.usvMaxSpeedMps, Math.min(13.0, config.usvMaxSpeedMps * 2.2))
      : config.usvMaxSpeedMps;

  // Desired velocity vector toward next waypoint, compensated for river/sea current & wind
  const wpDx = nextWp.x - usv.x;
  const wpDz = nextWp.z - usv.z;
  const wpDist = Math.max(0.01, Math.hypot(wpDx, wpDz));
  let desiredSpeed =
    mode === 'rescue_hold'
      ? Math.min(1.4, distToGoal * 0.45)
      : Math.min(effectiveMaxSpeed, Math.max(1.8, distToGoal * 0.65));

  // Advanced Multi-Beam Lookahead Sonar / LiDAR + Tangential Curl Obstacle Avoidance
  let avoidVx = 0;
  let avoidVz = 0;
  let speedScale = 1.0;

  const fwdX = Math.cos(usv.headingRad);
  const fwdZ = Math.sin(usv.headingRad);
  const rightX = -fwdZ;
  const rightZ = fwdX;

  const coastX = macroCoastlineX(usv.z, scenario.id);
  const inRiver = usv.x < coastX;
  const riverCz = inRiver ? macroRiverCenterZ(usv.x, scenario.id) : 0;

  const lookaheadDist = Math.max(
    22,
    Math.min(48, Math.max(usv.speedMps, effectiveMaxSpeed * 0.65) * 3.8)
  );

  for (const obs of scenario.obstacles) {
    const relX = obs.x - usv.x;
    const relZ = obs.z - usv.z;
    const dist = Math.hypot(relX, relZ);
    const guard = obs.radius + config.safetyMarginM + 2.2;

    // 1. Speed-scaled forward predictive corridor lookahead
    const longDist = relX * fwdX + relZ * fwdZ;
    const latDist = relX * rightX + relZ * rightZ;

    if (longDist > 0 && longDist < lookaheadDist && Math.abs(latDist) < guard + 1.5) {
      const headwayRatio = Math.max(0.35, longDist / lookaheadDist);
      speedScale = Math.min(speedScale, headwayRatio);

      // Compare navigable water clearance on left vs right side to commit cleanly without oscillating
      let curlDir: number;
      if (inRiver && Math.abs(obs.z - riverCz) > 1.2) {
        curlDir = obs.z >= riverCz ? -1 : 1;
      } else {
        const sideProbeDist = Math.max(guard + 2.0, 5.5);
        const rightDepth = sampleWaterField(
          obs.x + rightX * sideProbeDist,
          obs.z + rightZ * sideProbeDist,
          config,
          scenario,
          timeS,
          floodWaterRiseM
        ).depthM;
        const leftDepth = sampleWaterField(
          obs.x - rightX * sideProbeDist,
          obs.z - rightZ * sideProbeDist,
          config,
          scenario,
          timeS,
          floodWaterRiseM
        ).depthM;
        if (Math.abs(rightDepth - leftDepth) > 0.35) {
          curlDir = rightDepth > leftDepth ? 1 : -1;
        } else {
          curlDir = latDist <= 0 ? 1 : -1;
        }
      }

      const curlMag = ((lookaheadDist - longDist) / lookaheadDist) * 4.4;
      avoidVx += rightX * curlDir * curlMag;
      avoidVz += rightZ * curlDir * curlMag;
    }

    // 2. Radial proximity repulsion field for close-quarters clearance
    if (dist < guard && dist > 0.05) {
      const push = ((guard - dist) / guard) * 5.6;
      avoidVx += (-relX / dist) * push;
      avoidVz += (-relZ / dist) * push;
    }
  }

  // 3. 3-Ray Fan Sonar (-28°, 0°, +28°) probing riverbanks, headlands & offshore islands
  const sonarNear = Math.max(6, Math.min(14, usv.speedMps * 1.4));
  const sonarFar = Math.max(12, Math.min(28, usv.speedMps * 2.7));
  const fanAngles = [-0.49, 0, 0.49]; // radians (~ -28°, 0°, +28°)
  const rayBlocked = [false, false, false];
  const rayDepthScore = [0, 0, 0];

  for (let r = 0; r < fanAngles.length; r++) {
    const rayAng = usv.headingRad + fanAngles[r];
    const rx = Math.cos(rayAng);
    const rz = Math.sin(rayAng);
    const wNear = sampleWaterField(
      usv.x + rx * sonarNear,
      usv.z + rz * sonarNear,
      config,
      scenario,
      timeS,
      floodWaterRiseM
    );
    const wFar = sampleWaterField(
      usv.x + rx * sonarFar,
      usv.z + rz * sonarFar,
      config,
      scenario,
      timeS,
      floodWaterRiseM
    );
    rayDepthScore[r] = Math.min(6, wNear.depthM) * 0.65 + Math.min(6, wFar.depthM) * 0.35;
    if (wNear.depthM < 0.48 || wFar.depthM < 0.45) {
      rayBlocked[r] = true;
    }
  }

  if (rayBlocked[0] || rayBlocked[1] || rayBlocked[2]) {
    let steerSign = 0;
    if (rayBlocked[1]) {
      if (rayDepthScore[2] > rayDepthScore[0] + 0.1) steerSign = 1;
      else if (rayDepthScore[0] > rayDepthScore[2] + 0.1) steerSign = -1;
      else if (inRiver) steerSign = (riverCz - usv.z) * rightZ >= 0 ? 1 : -1;
      else steerSign = 1;
      speedScale = Math.min(speedScale, 0.66);
    } else if (rayBlocked[0] && !rayBlocked[2]) {
      steerSign = 1;
      speedScale = Math.min(speedScale, 0.84);
    } else if (rayBlocked[2] && !rayBlocked[0]) {
      steerSign = -1;
      speedScale = Math.min(speedScale, 0.84);
    }

    if (steerSign !== 0) {
      const deflectMag = rayBlocked[1] ? 4.8 : 3.2;
      avoidVx += rightX * steerSign * deflectMag;
      avoidVz += rightZ * steerSign * deflectMag;
    }
  }

  desiredSpeed *= speedScale;
  const desiredGroundVx = (wpDx / wpDist) * desiredSpeed;
  const desiredGroundVz = (wpDz / wpDist) * desiredSpeed;

  // Wind gust & turbulence aerodynamic drift on USV superstructure
  const windDriftVx = wind.vx * 0.12 + Math.sin(timeS * 4.1 + usv.x * 0.3) * wind.turbulence * 0.22;
  const windDriftVz = wind.vz * 0.12 + Math.cos(timeS * 3.7 + usv.z * 0.3) * wind.turbulence * 0.22;

  // Current + partial wind feed-forward compensation vector
  const thrustReqVx = desiredGroundVx + avoidVx - water.vx * 0.72 - windDriftVx * 0.55;
  const thrustReqVz = desiredGroundVz + avoidVz - water.vz * 0.72 - windDriftVz * 0.55;
  const thrustMag = Math.min(effectiveMaxSpeed, Math.hypot(thrustReqVx, thrustReqVz));
  const thrustAngle = Math.atan2(thrustReqVz, thrustReqVx);

  const headingErr = normalizeAngle(thrustAngle - usv.headingRad);
  const maxTurnRate = 2.2;
  const angularVelRad = Math.max(-maxTurnRate, Math.min(maxTurnRate, headingErr * 3.0));
  const nextHeading = normalizeAngle(usv.headingRad + angularVelRad * dt);

  const propVx = Math.cos(nextHeading) * thrustMag;
  const propVz = Math.sin(nextHeading) * thrustMag;
  const targetVx = propVx + water.vx * 0.72 + windDriftVx;
  const targetVz = propVz + water.vz * 0.72 + windDriftVz;

  // Exponential surge/sway momentum blending for smooth acceleration & hydrodynamic drag
  const vx = prevVx + (targetVx - prevVx) * inertiaAlpha;
  const vz = prevVz + (targetVz - prevVz) * inertiaAlpha;

  // Navigable water containment (keeps USV off riverbanks, coastline headlands, and dry islands)
  const clampedPre = clampToNavigableWater(
    usv.x,
    usv.z,
    usv.x + vx * dt,
    usv.z + vz * dt,
    config,
    scenario,
    timeS,
    floodWaterRiseM
  );

  const ccd = resolveSweptObstacleCollisions(
    usv.x,
    usv.z,
    clampedPre.x,
    clampedPre.z,
    scenario.obstacles,
    0.7
  );
  const clampedPost = clampToNavigableWater(
    usv.x,
    usv.z,
    ccd.x,
    ccd.z,
    config,
    scenario,
    timeS,
    floodWaterRiseM
  );
  const nextX = clampedPost.x;
  const nextZ = clampedPost.z;
  minClearance = ccd.minClearance;
  const collided = ccd.collided;

  // Cross-track error relative to direct start->goal line
  const lineDx = goal.x - scenario.usvStart.x;
  const lineDz = goal.z - scenario.usvStart.z;
  const lineLen = Math.max(0.1, Math.hypot(lineDx, lineDz));
  const crossTrackErrorM =
    Math.abs((nextX - scenario.usvStart.x) * -lineDz + (nextZ - scenario.usvStart.z) * lineDx) /
    lineLen;

  const trail =
    usv.trail.length === 0 ||
    Math.hypot(nextX - usv.trail[usv.trail.length - 1].x, nextZ - usv.trail[usv.trail.length - 1].z) >
      1.2
      ? [...usv.trail.slice(-180), { x: nextX, z: nextZ }]
      : usv.trail;

  const throttle = Number(Math.min(1, thrustMag / Math.max(0.1, effectiveMaxSpeed)).toFixed(2));
  const batteryDrain = dt * (0.015 + throttle * 0.045);
  const nextBattery = Math.max(5, Number((usv.batteryPct - batteryDrain).toFixed(2)));
  const powerDrawW = Math.round(60 + throttle * 520);

  return {
    usv: {
      ...usv,
      x: nextX,
      z: nextZ,
      headingRad: nextHeading,
      speedMps: Number(Math.hypot(vx, vz).toFixed(2)),
      angularVelRad: Number(angularVelRad.toFixed(2)),
      throttle,
      rudderRad: Number(Math.max(-0.6, Math.min(0.6, headingErr * 0.5)).toFixed(2)),
      batteryPct: nextBattery,
      powerDrawW,
      mode,
      plannedPath,
      trail,
      collisionCount: usv.collisionCount + (collided ? 1 : 0),
      crossTrackErrorM: Number(crossTrackErrorM.toFixed(2)),
      minObstacleClearanceM: Number(minClearance.toFixed(2)),
      targetReportRejectedReason: null,
    },
    rejectedStale: false,
    enteredFallback: false,
  };
}

/**
 * Autonomous USV patrolling inside the dam reservoir behind the curved concrete arch wall.
 * Safely navigates reservoir waves, wind gusts, and landslide/tsunami surges while staying clear of the wall.
 */
export function stepReservoirUsv(
  usv: UsvState,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  dt: number,
  timeS: number,
  reservoirWaveAmplitudeM = 0.25
): UsvState {
  const safeDt = Number.isFinite(dt) && dt > 0 ? Math.min(0.25, dt) : 0;
  if (safeDt === 0) return usv;

  const dam = getGlacialDamInfo(scenario);
  const centerX = dam.x - 148;
  const centerZ = dam.z;

  // Smooth figure-8 patrol loop right in front of the dam wall inside the reservoir basin
  const omega = 0.085;
  const phase = timeS * omega + 0.4;
  const targetX = centerX + Math.sin(phase) * 58;
  const targetZ = centerZ + Math.sin(phase * 2) * 38;

  const dx = targetX - usv.x;
  const dz = targetZ - usv.z;
  const dist = Math.max(0.05, Math.hypot(dx, dz));
  const desiredSpeed = Math.min(config.usvMaxSpeedMps, Math.max(1.8, dist * 0.42));

  // Wind and tsunami/landslide wave orbital drift
  const wind = sampleWindField(usv.x, usv.z, config, scenario, timeS, reservoirWaveAmplitudeM * 0.12);
  const wavePushX = Math.sin(timeS * 1.4 + usv.x * 0.05) * reservoirWaveAmplitudeM * 0.35;
  const wavePushZ = Math.cos(timeS * 1.1 + usv.z * 0.05) * reservoirWaveAmplitudeM * 0.22;

  const reqVx = (dx / dist) * desiredSpeed + wind.vx * 0.08 + wavePushX * 0.45;
  const reqVz = (dz / dist) * desiredSpeed + wind.vz * 0.08 + wavePushZ * 0.45;
  const thrustMag = Math.min(config.usvMaxSpeedMps, Math.hypot(reqVx, reqVz));
  const desiredHeading = Math.atan2(reqVz, reqVx);

  const headingErr = normalizeAngle(desiredHeading - usv.headingRad);
  const angularVelRad = Math.max(-2.0, Math.min(2.0, headingErr * 2.8));
  const nextHeading = normalizeAngle(usv.headingRad + angularVelRad * safeDt);

  const prevVx = Math.cos(usv.headingRad) * usv.speedMps;
  const prevVz = Math.sin(usv.headingRad) * usv.speedMps;
  const alpha = 1 - Math.exp(-safeDt * 3.2);
  const vx = prevVx + (Math.cos(nextHeading) * thrustMag + wavePushX * 0.25 - prevVx) * alpha;
  const vz = prevVz + (Math.sin(nextHeading) * thrustMag + wavePushZ * 0.25 - prevVz) * alpha;

  let nextX = usv.x + vx * safeDt;
  let nextZ = usv.z + vz * safeDt;

  // Enforce safe canyon & upstream dam wall clearance (keep away from arch face & intake towers)
  nextZ = Math.max(centerZ - 48, Math.min(centerZ + 48, nextZ));
  const stopX = damReservoirUpstreamStopX(nextZ - dam.z, dam) - 22.0;
  nextX = Math.max(dam.x - 320, Math.min(stopX, nextX));

  const clearanceToDam = Math.max(4, stopX + 22.0 - nextX);
  const throttle = Number((thrustMag / Math.max(1, config.usvMaxSpeedMps)).toFixed(2));
  const powerDrawW = Math.round(65 + throttle * 460 + reservoirWaveAmplitudeM * 28);
  const batteryDrain = safeDt * (0.03 + throttle * 0.11);

  const trail =
    usv.trail.length === 0 ||
    Math.hypot(nextX - usv.trail[usv.trail.length - 1].x, nextZ - usv.trail[usv.trail.length - 1].z) > 1.8
      ? [...usv.trail.slice(-140), { x: nextX, z: nextZ }]
      : usv.trail;

  return {
    ...usv,
    x: nextX,
    z: nextZ,
    headingRad: nextHeading,
    speedMps: Number(Math.hypot(vx, vz).toFixed(2)),
    angularVelRad: Number(angularVelRad.toFixed(2)),
    throttle,
    rudderRad: Number(Math.max(-0.6, Math.min(0.6, headingErr * 0.5)).toFixed(2)),
    batteryPct: Math.max(0, Number((usv.batteryPct - batteryDrain).toFixed(2))),
    powerDrawW,
    mode: reservoirWaveAmplitudeM > 2.2 ? 'obstacle_avoid' : 'transit',
    trail,
    minObstacleClearanceM: Number(clearanceToDam.toFixed(1)),
  };
}
