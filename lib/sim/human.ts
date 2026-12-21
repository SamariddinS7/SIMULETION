import {
  getGlacialDamInfo,
  macroCoastlineX,
  macroRiverCenterZ,
  nextRandom,
  riverCenterZ,
  sampleWaterField,
} from './hydrology';
import {
  HumanAgentState,
  HumanBehaviourState,
  MissionConfig,
  ScenarioDefinition,
} from './types';

export function createHumanAgent(
  config: MissionConfig,
  scenario: ScenarioDefinition
): HumanAgentState {
  let startX = scenario.humanStart.x;
  let startZ = scenario.humanStart.z;

  if (config.customHumanStart) {
    startX = config.customHumanStart.x;
    startZ = config.customHumanStart.z;
  } else if (config.humanSpawnZone) {
    switch (config.humanSpawnZone) {
      case 'upstream_gorge':
        startX = -1200;
        startZ = macroRiverCenterZ(startX, scenario.id) + 4;
        break;
      case 'lower_valley':
        startX = 320;
        startZ = macroRiverCenterZ(startX, scenario.id) - 4;
        break;
      case 'delta_coast':
        startX = 820;
        startZ = macroRiverCenterZ(startX, scenario.id) + 6;
        break;
      case 'open_sea':
        startX = 1150;
        startZ = -10;
        break;
      case 'sar_center':
      default:
        startX = scenario.humanStart.x;
        startZ = scenario.humanStart.z;
        break;
    }
  }

  return {
    id: 'HUM-01',
    present: config.personPresent,
    x: startX,
    y: 0,
    z: startZ,
    vx: 0,
    vz: 0,
    headingRad: Math.PI * 0.75,
    behaviourState: 'swimming',
    fatigue: Math.max(0.05, 0.25 * (1 - config.initialSwimmerCapacity)),
    swimmingCapacity: config.initialSwimmerCapacity,
    buoyancyOffset: 0.05,
    timeInWaterS: 0,
    visibility: 0.92,
    submersionTimerS: 0,
    strokePhase: 0,
  };
}

export function stepHumanAgent(
  human: HumanAgentState,
  config: MissionConfig,
  scenario: ScenarioDefinition,
  usvPos: { x: number; z: number },
  dt: number,
  timeS: number,
  rngState: number,
  floodWaterRiseM = 0
): { human: HumanAgentState; rngState: number; transitionLabel: string | null } {
  if (!human.present) {
    return { human, rngState, transitionLabel: null };
  }

  let curRng = rngState;
  const water = sampleWaterField(human.x, human.z, config, scenario, timeS, floodWaterRiseM);
  const distToUsv = Math.hypot(human.x - usvPos.x, human.z - usvPos.z);

  const prevState = human.behaviourState;
  let nextState: HumanBehaviourState = prevState;

  // Time in water & fatigue progression (bounded 0..1, tunable simulation parameter)
  const timeInWaterS = human.timeInWaterS + dt;
  const exertionFactor =
    prevState === 'swimming'
      ? 0.015
      : prevState === 'distress'
        ? 0.028
        : prevState === 'fatigue'
          ? 0.012
          : 0.005;
  const fatigue = Math.min(
    1,
    human.fatigue +
      dt * exertionFactor * config.fatigueRate * (1 + water.turbulence * 0.6) * (1.25 - human.swimmingCapacity * 0.5)
  );

  // Stochastic threshold checks for non-deterministic trajectory variation
  const r = nextRandom(curRng);
  curRng = r.nextState;

  let submersionTimerS = human.submersionTimerS;

  if (prevState === 'rescued') {
    nextState = 'rescued';
  } else if (distToUsv < 3.4) {
    nextState = timeInWaterS > 2 && prevState === 'rescue_interaction' && distToUsv < 2.2 ? 'rescued' : 'rescue_interaction';
  } else {
    // State transitions driven by fatigue, water turbulence, and seeded variability
    if (prevState === 'swimming' && (fatigue > 0.34 || (water.turbulence > 0.3 && r.value < 0.08))) {
      nextState = 'distress';
    } else if (prevState === 'distress' && fatigue > 0.56) {
      nextState = 'fatigue';
    } else if (prevState === 'fatigue' && fatigue > 0.74) {
      nextState = r.value < 0.45 ? 'partial_submersion' : 'passive_floating';
    } else if (prevState === 'passive_floating') {
      if (fatigue > 0.84 && r.value < 0.06) {
        nextState = 'partial_submersion';
      }
    } else if (prevState === 'partial_submersion') {
      submersionTimerS += dt;
      if (submersionTimerS > 3.2 && fatigue > 0.88 && r.value < 0.09) {
        nextState = 'submerged';
        submersionTimerS = 0;
      } else if (submersionTimerS > 4.0 && r.value > 0.72) {
        nextState = 'passive_floating';
        submersionTimerS = 0;
      }
    } else if (prevState === 'submerged') {
      submersionTimerS += dt;
      if (submersionTimerS > 2.4) {
        // Resurface briefly due to residual buoyancy
        nextState = 'partial_submersion';
        submersionTimerS = 0;
      }
    }
  }

  // Self-propulsion relative to water depending on state
  let swimSpeedMps = 0;
  let targetHeading = human.headingRad;
  const centerZ =
    Math.abs(human.x) <= 95
      ? riverCenterZ(human.x, scenario.id)
      : macroRiverCenterZ(human.x, scenario.id);
  const bankDirZ = human.z >= centerZ ? 1 : -1;

  if (nextState === 'swimming') {
    swimSpeedMps = 0.75 * human.swimmingCapacity * (1 - fatigue * 0.4);
    const inOpenSea = human.x > macroCoastlineX(human.z, scenario.id) + 40;
    targetHeading = inOpenSea
      ? Math.atan2(bankDirZ * 0.25, -0.7)
      : Math.atan2(bankDirZ * 0.85, -0.35);
  } else if (nextState === 'distress') {
    swimSpeedMps = 0.25 * (1 - fatigue * 0.5);
    targetHeading = human.headingRad + (r.value - 0.5) * 1.4 * dt;
  } else if (nextState === 'fatigue') {
    swimSpeedMps = 0.08;
  }

  const desiredVx = water.vx + Math.cos(targetHeading) * swimSpeedMps;
  const desiredVz = water.vz + Math.sin(targetHeading) * swimSpeedMps;
  const relVx = desiredVx - human.vx;
  const relVz = desiredVz - human.vz;
  const relSpeed = Math.hypot(relVx, relVz);
  const dragAccel = (0.5 * 998.2 * 1.05 * 0.48 * relSpeed) / 74.5;
  const dragBlend = 1 - Math.exp(-Math.max(0.05, dragAccel) * Math.max(0, dt));
  let vx = human.vx + relVx * dragBlend;
  let vz = human.vz + relVz * dragBlend;

  if (nextState === 'rescue_interaction' || nextState === 'rescued') {
    // Stabilize near USV rescue perimeter
    vx = (usvPos.x - human.x) * 0.6;
    vz = (usvPos.z - human.z) * 0.6;
  }

  let nextX = human.x + vx * dt;
  let nextZ = human.z + vz * dt;

  // Keep inside full watershed macro domain & navigable water (never stranding on dry banks/islands)
  const dam = getGlacialDamInfo(scenario);
  const minX = Math.max(scenario.macroBounds.minX + 25, dam.x + 15);
  const maxX = scenario.macroBounds.maxX - 25;
  const minZ = scenario.macroBounds.minZ + 25;
  const maxZ = scenario.macroBounds.maxZ - 25;
  if (nextX > maxX) nextX = maxX;
  if (nextX < minX) nextX = minX;
  if (nextZ > maxZ) nextZ = maxZ;
  if (nextZ < minZ) nextZ = minZ;

  const nextWater = sampleWaterField(nextX, nextZ, config, scenario, timeS, floodWaterRiseM);
  if (nextWater.depthM < 0.25) {
    const slideX = sampleWaterField(nextX, human.z, config, scenario, timeS, floodWaterRiseM);
    const slideZ = sampleWaterField(human.x, nextZ, config, scenario, timeS, floodWaterRiseM);
    if (slideX.depthM >= 0.25) {
      nextZ = human.z;
      vz *= 0.2;
    } else if (slideZ.depthM >= 0.25) {
      nextX = human.x;
      vx *= 0.2;
    } else {
      const candidates: Array<{ x: number; z: number; depth: number }> = [];
      for (const [ox, oz] of [
        [6, 0],
        [-6, 0],
        [0, 6],
        [0, -6],
        [12, 0],
        [-12, 0],
        [0, 12],
        [0, -12],
        [10, 10],
        [-10, 10],
        [10, -10],
        [-10, -10],
      ]) {
        const cx = Math.max(minX, Math.min(maxX, human.x + ox));
        const cz = Math.max(minZ, Math.min(maxZ, human.z + oz));
        const w = sampleWaterField(cx, cz, config, scenario, timeS, floodWaterRiseM);
        if (w.depthM >= 0.25) candidates.push({ x: cx, z: cz, depth: w.depthM });
      }
      if (nextX <= macroCoastlineX(nextZ, scenario.id) + 30) {
        const rcZ = macroRiverCenterZ(nextX, scenario.id);
        const rw = sampleWaterField(nextX, rcZ, config, scenario, timeS, floodWaterRiseM);
        if (rw.depthM >= 0.25) candidates.push({ x: nextX, z: rcZ, depth: rw.depthM });
      }
      if (candidates.length > 0) {
        candidates.sort((a, b) => b.depth - a.depth);
        nextX = candidates[0].x;
        nextZ = candidates[0].z;
      } else {
        nextX = human.x;
        nextZ = human.z;
      }
      vz *= 0.2;
    }
  }

  const segDx = nextX - human.x;
  const segDz = nextZ - human.z;
  const segLenSq = segDx * segDx + segDz * segDz;
  for (const obs of scenario.obstacles) {
    const minDist = obs.radius + 0.65;
    if (segLenSq > 1e-6) {
      const t = Math.max(
        0,
        Math.min(1, ((obs.x - human.x) * segDx + (obs.z - human.z) * segDz) / segLenSq)
      );
      const cx = human.x + segDx * t;
      const cz = human.z + segDz * t;
      const sweptDist = Math.hypot(cx - obs.x, cz - obs.z);
      if (sweptDist < minDist && Math.hypot(nextX - obs.x, nextZ - obs.z) >= minDist) {
        const pushX = cx - obs.x;
        const pushZ = cz - obs.z;
        const pLen = Math.hypot(pushX, pushZ) || 1;
        nextX = obs.x + (pushX / pLen) * minDist;
        nextZ = obs.z + (pushZ / pLen) * minDist;
      }
    }
    const dx = nextX - obs.x;
    const dz = nextZ - obs.z;
    const d = Math.hypot(dx, dz);
    if (d < minDist && d > 0.001) {
      nextX = obs.x + (dx / d) * minDist;
      nextZ = obs.z + (dz / d) * minDist;
    }
  }

  // Vertical buoyancy & modelled sensor visibility (exponentially damped to avoid teleporting across state transitions)
  const finalWater =
    nextX === human.x && nextZ === human.z
      ? water
      : sampleWaterField(nextX, nextZ, config, scenario, timeS, floodWaterRiseM);
  const waveY = finalWater.surfaceHeightM;
  let targetBuoyancy = 0.05;
  let visibility = 0.94;
  if (nextState === 'distress') {
    targetBuoyancy = 0.04 + 0.09 * Math.sin(timeS * 5.2);
    visibility = 0.86;
  } else if (nextState === 'fatigue') {
    targetBuoyancy = -0.04;
    visibility = 0.74;
  } else if (nextState === 'passive_floating') {
    targetBuoyancy = -0.06;
    visibility = 0.68;
  } else if (nextState === 'partial_submersion') {
    targetBuoyancy = -0.18 + 0.12 * Math.sin(timeS * 2.3);
    visibility = Math.max(0.25, 0.42 + 0.2 * Math.sin(timeS * 2.3));
  } else if (nextState === 'submerged') {
    targetBuoyancy = -0.55;
    visibility = Math.max(0.05, 0.22 * (1 - config.waterTurbidity));
  } else if (nextState === 'rescue_interaction' || nextState === 'rescued') {
    targetBuoyancy = 0.15;
    visibility = 0.98;
  }

  const buoyancyAlpha = 1 - Math.exp(-Math.max(0, dt) * 4.5);
  const buoyancyOffset =
    human.buoyancyOffset + (targetBuoyancy - human.buoyancyOffset) * buoyancyAlpha;

  let headingDiff = targetHeading - human.headingRad;
  while (headingDiff > Math.PI) headingDiff -= Math.PI * 2;
  while (headingDiff < -Math.PI) headingDiff += Math.PI * 2;
  const headingAlpha = 1 - Math.exp(-Math.max(0, dt) * 5.0);
  const smoothHeading = human.headingRad + headingDiff * headingAlpha;

  visibility = Math.max(0.05, Math.min(1, visibility * (1 - config.waterTurbidity * 0.25)));

  const strokeRate =
    nextState === 'swimming'
      ? 5.5
      : nextState === 'distress'
        ? 9.0
        : nextState === 'fatigue'
          ? 2.2
          : 0.8;

  const transitionLabel =
    nextState !== prevState ? `${prevState} -> ${nextState}` : null;

  return {
    human: {
      ...human,
      x: nextX,
      y: waveY + buoyancyOffset,
      z: nextZ,
      vx,
      vz,
      headingRad: smoothHeading,
      behaviourState: nextState,
      fatigue,
      buoyancyOffset,
      timeInWaterS,
      visibility,
      submersionTimerS,
      strokePhase: human.strokePhase + dt * strokeRate,
    },
    rngState: curRng,
    transitionLabel,
  };
}
