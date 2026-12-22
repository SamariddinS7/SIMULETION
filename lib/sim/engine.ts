import { HYDROLOGICAL_SCENARIO_PRESETS } from '../dam/physics';
import { createHumanAgent, stepHumanAgent } from './human';
import {
  getGlacialDamInfo,
  macroRiverHalfWidth,
  macroTerrainHeightAt,
  riverCenterZ,
  sampleWaterField,
} from './hydrology';
import { createInitialPerception, stepPerceptionAndGeolocation } from './perception';
import {
  createDroneState,
  createReservoirUsvState,
  createUsvState,
  stepDrone,
  stepReservoirUsv,
  stepUsv,
} from './robotics';
import { buildConfigurableObstacles, SCENARIOS } from './scenarios';
import { RoadHitInfo } from './worldInfrastructure';
import { createInitialWorldLife, RoadblockSpec, stepWorldLife } from './worldLife';
import {
  HumanAgentState,
  HydrologicalScenarioId,
  LandslideState,
  MissionConfig,
  MissionEvent,
  MissionMetrics,
  MissionPhase,
  Obstacle,
  ReplayFrame,
  ScenarioDefinition,
  SimulationState,
  WEATHER_PRESETS,
  WeatherPresetId,
} from './types';

function makeEvent(
  timeS: number,
  actor: MissionEvent['actor'],
  severity: MissionEvent['severity'],
  title: string,
  detail: string
): MissionEvent {
  return {
    id: `${actor}-${Math.round(timeS * 100)}-${title.slice(0, 8)}`,
    timeS: Number(timeS.toFixed(1)),
    actor,
    severity,
    title,
    detail,
  };
}

function createDormantLandslide(scenario: ScenarioDefinition): LandslideState {
  const dam = getGlacialDamInfo(scenario);
  const ox = dam.x - 165;
  const oz = dam.z - 460;
  const oy = Math.max(dam.crestY + 195, macroTerrainHeightAt(ox, oz, scenario));
  return {
    active: false,
    phase: 'dormant',
    progress: 0,
    elapsedS: 0,
    origin: { x: ox, y: oy, z: oz },
    // Crashes directly into the reservoir water behind the dam wall
    impactPoint: { x: dam.x - 95, z: dam.z - 8 },
    surgeWaveX: null,
    surgeIntensity: 0,
    damOvertopIntensity: 0,
    floodWaterRiseM: 0,
    debrisDeposited: false,
  };
}

function computeNaturalTurbidity(
  baseTurbidity: number,
  effectiveCurrent: number,
  surgeIntensity: number
): number {
  const shearBoost = Math.max(0, effectiveCurrent - 1.5) * 0.13;
  const landslidePlume = surgeIntensity * 0.48;
  return Math.max(0.08, Math.min(0.96, baseTurbidity + shearBoost + landslidePlume));
}

export function createInitialSimulation(config: MissionConfig): SimulationState {
  const baseScenario = SCENARIOS[config.scenarioId];
  const scenario: ScenarioDefinition = {
    ...baseScenario,
    obstacles: buildConfigurableObstacles(baseScenario, config.obstacleCount, config.seed),
  };
  const drone = createDroneState(config, scenario);
  const usv = createUsvState(scenario);
  const reservoirUsv = createReservoirUsvState(scenario);
  const human = createHumanAgent(config, scenario);
  const perception = createInitialPerception();
  const worldLife = createInitialWorldLife(scenario);
  const effectiveCurrentSpeedMps = config.currentSpeedMps;
  const effectiveTurbidity = computeNaturalTurbidity(
    config.waterTurbidity,
    effectiveCurrentSpeedMps,
    0
  );

  return {
    config,
    scenario,
    timeS: 0,
    rngState: config.seed | 0,
    running: false,
    phase: 'standby',
    drone,
    usv,
    reservoirUsv,
    human,
    perception,
    latestReport: null,
    events: [
      makeEvent(
        0,
        'SYSTEM',
        'info',
        'Scenario Initialized',
        `${scenario.name} (${scenario.fidelityLevel}) loaded with seed ${config.seed}.`
      ),
    ],
    replayFrames: [],
    geoErrorSamples: [],
    geoCoveredSamples: 0,
    detectionTruePositives: 0,
    detectionFalsePositives: 0,
    detectionAttempts: 0,
    visitedGridCells: {},
    staleMessagesRejected: 0,
    commsFallbackCount: 0,
    commsOutageRemainingS: 0,
    commsTriggeredOnce: false,
    operatorReviewed: false,
    landslide: createDormantLandslide(scenario),
    hydrologicalMode: 'normal',
    reservoirWaveAmplitudeM: HYDROLOGICAL_SCENARIO_PRESETS.normal.waveAmplitudeM,
    effectiveCurrentSpeedMps,
    effectiveTurbidity,
    worldLife,
    roadblocks: [],
    manualEvacuation: false,
    rescueQueue: [],
    rescuedSurvivors: [],
  };
}

export function setHydrologicalMode(
  state: SimulationState,
  mode: HydrologicalScenarioId
): SimulationState {
  const preset = HYDROLOGICAL_SCENARIO_PRESETS[mode];
  const nextBase: SimulationState = {
    ...state,
    hydrologicalMode: mode,
    reservoirWaveAmplitudeM: preset.waveAmplitudeM,
    events: [
      makeEvent(
        state.timeS,
        'SYSTEM',
        mode === 'tsunami' || mode === 'landslide' ? 'alert' : 'info',
        `Gidrologik rejim: ${preset.labelUz}`,
        preset.descriptionUz
      ),
      ...state.events,
    ].slice(0, 60),
  };
  if (mode === 'landslide' && !state.landslide.active) {
    return triggerLandslide(nextBase);
  }
  return nextBase;
}

export function triggerLandslide(state: SimulationState): SimulationState {
  const ls = createDormantLandslide(state.scenario);
  return {
    ...state,
    hydrologicalMode: 'landslide',
    reservoirWaveAmplitudeM: Math.max(state.reservoirWaveAmplitudeM, 6.8),
    landslide: {
      ...ls,
      active: true,
      phase: 'sliding',
      progress: 0.02,
      elapsedS: 0,
    },
    events: [
      makeEvent(
        state.timeS,
        'SYSTEM',
        'alert',
        "Tog' ko'chkisi boshlandi",
        "Yuqori tog' yonbag'ridan qoya va daraxtlar to'g'on suv omboriga qulamokda."
      ),
      ...state.events,
    ].slice(0, 60),
  };
}

export function updateLiveHydrologyConfig(
  state: SimulationState,
  patch: Partial<Pick<MissionConfig, 'currentSpeedMps' | 'obstacleCount' | 'windSpeedMps'>>
): SimulationState {
  const nextConfig: MissionConfig = { ...state.config, ...patch };
  let nextScenario = state.scenario;
  if (patch.obstacleCount !== undefined) {
    const baseScenario = SCENARIOS[state.config.scenarioId];
    const keptDynamic = state.scenario.obstacles.filter(
      (o) => o.id.startsWith('obs-landslide-') || o.id.startsWith('obs-user-')
    );
    const rebuilt = buildConfigurableObstacles(
      baseScenario,
      patch.obstacleCount,
      state.config.seed
    );
    nextScenario = {
      ...state.scenario,
      obstacles: [...rebuilt, ...keptDynamic],
    };
  }
  const effCurrent = nextConfig.currentSpeedMps + state.landslide.surgeIntensity * 1.9;
  const effTurbidity = computeNaturalTurbidity(
    nextConfig.waterTurbidity,
    effCurrent,
    state.landslide.surgeIntensity
  );
  return {
    ...state,
    config: nextConfig,
    scenario: nextScenario,
    effectiveCurrentSpeedMps: effCurrent,
    effectiveTurbidity: effTurbidity,
  };
}

export function applyWeatherPreset(
  state: SimulationState,
  presetId: WeatherPresetId
): SimulationState {
  const preset = WEATHER_PRESETS[presetId];
  const nextConfig: MissionConfig = {
    ...state.config,
    windSpeedMps: preset.windSpeedMps,
    waterTurbidity: preset.waterTurbidity,
    sunGlare: preset.sunGlare,
  };
  const effTurbidity = computeNaturalTurbidity(
    nextConfig.waterTurbidity,
    state.effectiveCurrentSpeedMps,
    state.landslide.surgeIntensity
  );
  return {
    ...state,
    config: nextConfig,
    effectiveTurbidity: effTurbidity,
    events: [
      makeEvent(
        state.timeS,
        'SYSTEM',
        presetId === 'storm' ? 'warning' : 'info',
        `Weather preset: ${presetId.toUpperCase()}`,
        `Wind ${preset.windSpeedMps.toFixed(1)} m/s, turbidity ${Math.round(preset.waterTurbidity * 100)}%.`
      ),
      ...state.events,
    ].slice(0, 60),
  };
}

export function addObstacleAt(
  state: SimulationState,
  x: number,
  z: number,
  kind: 'debris' | 'rock' = 'debris'
): { state: SimulationState; added: boolean } {
  const water = sampleWaterField(
    x,
    z,
    state.config,
    state.scenario,
    state.timeS,
    state.landslide.floodWaterRiseM
  );
  if (water.depthM < 0.25) return { state, added: false };

  const maxObstacles = 24;
  if (state.scenario.obstacles.length >= maxObstacles) return { state, added: false };

  const tooCloseToUsv = Math.hypot(state.usv.x - x, state.usv.z - z) < 3.5;
  const tooCloseToHuman =
    state.human.present && Math.hypot(state.human.x - x, state.human.z - z) < 3.0;
  if (tooCloseToUsv || tooCloseToHuman) return { state, added: false };

  const radius = kind === 'rock' ? 2.1 : 1.7;
  const newObs = {
    id: `obs-user-${Math.round(state.timeS * 100)}-${state.scenario.obstacles.length + 1}`,
    label: kind === 'rock' ? 'Dropped Rock' : 'Dropped Debris',
    kind,
    x: Number(x.toFixed(2)),
    z: Number(z.toFixed(2)),
    radius,
    height: kind === 'rock' ? 1.5 : 0.85,
  };

  return {
    added: true,
    state: {
      ...state,
      scenario: {
        ...state.scenario,
        obstacles: [...state.scenario.obstacles, newObs],
      },
      events: [
        makeEvent(
          state.timeS,
          'SYSTEM',
          'warning',
          kind === 'rock' ? 'Dropped river rock hazard' : 'Dropped floating debris hazard',
          `Added at (${newObs.x.toFixed(1)}m, ${newObs.z.toFixed(1)}m). USV re-routing.`
        ),
        ...state.events,
      ].slice(0, 60),
    },
  };
}

export function placeSurvivorAt(
  state: SimulationState,
  x: number,
  z: number
): { state: SimulationState; placed: boolean } {
  const water = sampleWaterField(
    x,
    z,
    state.config,
    state.scenario,
    state.timeS,
    state.landslide.floodWaterRiseM
  );
  if (water.depthM < 0.25) return { state, placed: false };

  const nextHuman = {
    ...state.human,
    present: true,
    x: Number(x.toFixed(2)),
    y: water.surfaceHeightM,
    z: Number(z.toFixed(2)),
    vx: 0,
    vz: 0,
    behaviourState: 'distress' as const,
    fatigue: Math.min(state.human.fatigue, 0.35),
    inRescueRangeS: 0,
  };
  const nextPhase =
    state.phase === 'rescue_complete' || state.phase === 'rescue_approach'
      ? 'aerial_search'
      : state.phase;

  return {
    placed: true,
    state: {
      ...state,
      phase: nextPhase,
      human: nextHuman,
      usv: {
        ...state.usv,
        mode: state.usv.mode === 'rescue_hold' ? 'transit' : state.usv.mode,
      },
      events: [
        makeEvent(
          state.timeS,
          'SYSTEM',
          'alert',
          'Survivor relocated',
          `Moved to (${nextHuman.x.toFixed(1)}m, ${nextHuman.z.toFixed(1)}m). Re-acquiring target.`
        ),
        ...state.events,
      ].slice(0, 60),
    },
  };
}

/** Computes triage urgency score (higher = rescue sooner). */
export function computeSurvivorTriageScore(h: HumanAgentState): number {
  let stateBonus = 0;
  if (h.behaviourState === 'submerged') stateBonus = 4.0;
  else if (h.behaviourState === 'partial_submersion') stateBonus = 3.0;
  else if (h.behaviourState === 'distress') stateBonus = 2.0;
  else if (h.behaviourState === 'passive_floating') stateBonus = 1.4;
  else if (h.behaviourState === 'fatigue') stateBonus = 0.8;
  return Number((stateBonus + h.fatigue * 2.2 + h.submersionTimerS * 0.25).toFixed(2));
}

export function getSurvivorTriageTier(h: HumanAgentState): 'critical' | 'high' | 'moderate' {
  const score = computeSurvivorTriageScore(h);
  if (score >= 3.0) return 'critical';
  if (score >= 1.8) return 'high';
  return 'moderate';
}

export function addSurvivorToQueueAt(
  state: SimulationState,
  x: number,
  z: number,
  labelOverride?: string
): { state: SimulationState; added: boolean; assignedPrimary: boolean } {
  const water = sampleWaterField(
    x,
    z,
    state.config,
    state.scenario,
    state.timeS,
    state.landslide.floodWaterRiseM
  );
  if (water.depthM < 0.25) return { state, added: false, assignedPrimary: false };

  // If primary target is absent or already rescued, place immediately as primary
  if (!state.human.present || state.human.behaviourState === 'rescued') {
    const res = placeSurvivorAt(state, x, z);
    return { state: res.state, added: res.placed, assignedPrimary: res.placed };
  }

  const maxQueue = 8;
  if (state.rescueQueue.length >= maxQueue) {
    return { state, added: false, assignedPrimary: false };
  }

  const seq =
    state.rescuedSurvivors.length + state.rescueQueue.length + 2;
  const newSurvivor: HumanAgentState = {
    id: `human-q-${Math.round(state.timeS * 100)}-${seq}`,
    label: labelOverride ?? `SAR-${String(seq).padStart(2, '0')}`,
    present: true,
    x: Number(x.toFixed(2)),
    y: water.surfaceHeightM,
    z: Number(z.toFixed(2)),
    vx: 0,
    vz: 0,
    headingRad: 0,
    behaviourState: seq % 3 === 0 ? 'partial_submersion' : 'distress',
    fatigue: Number(Math.min(0.85, 0.28 + (seq % 4) * 0.14).toFixed(2)),
    swimmingCapacity: Math.max(0.25, 0.8 - (seq % 3) * 0.15),
    buoyancyOffset: 0,
    timeInWaterS: 0,
    visibility: 0.92,
    submersionTimerS: 0,
    strokePhase: seq * 1.1,
  };

  const nextQueue = [...state.rescueQueue, newSurvivor].sort(
    (a, b) => computeSurvivorTriageScore(b) - computeSurvivorTriageScore(a)
  );

  return {
    added: true,
    assignedPrimary: false,
    state: {
      ...state,
      rescueQueue: nextQueue,
      events: [
        makeEvent(
          state.timeS,
          'SYSTEM',
          'alert',
          `Survivor queued (${newSurvivor.label})`,
          `Added at (${newSurvivor.x.toFixed(1)}m, ${newSurvivor.z.toFixed(1)}m). Queue size: ${nextQueue.length}.`
        ),
        ...state.events,
      ].slice(0, 60),
    },
  };
}

export function spawnDemoRescueWave(state: SimulationState): SimulationState {
  const spots: Array<{ x: number; z: number; label: string }> = [
    { x: state.usv.x + 28, z: riverCenterZ(state.usv.x + 28, state.scenario.id) - 2.5, label: 'SAR-02' },
    { x: state.usv.x + 54, z: riverCenterZ(state.usv.x + 54, state.scenario.id) + 3.0, label: 'SAR-03' },
    { x: state.usv.x + 78, z: riverCenterZ(state.usv.x + 78, state.scenario.id) - 1.5, label: 'SAR-04' },
  ];
  let curr = state;
  for (const s of spots) {
    const res = addSurvivorToQueueAt(curr, s.x, s.z, s.label);
    curr = res.state;
  }
  return curr;
}

export function promoteQueuedSurvivor(
  state: SimulationState,
  survivorId: string
): SimulationState {
  const idx = state.rescueQueue.findIndex((h) => h.id === survivorId);
  if (idx === -1) return state;
  const target = state.rescueQueue[idx];
  const remaining = state.rescueQueue.filter((h) => h.id !== survivorId);
  const previousActive =
    state.human.present && state.human.behaviourState !== 'rescued'
      ? [{ ...state.human, label: state.human.label ?? 'SAR-01' }]
      : [];
  const nextQueue = [...remaining, ...previousActive].sort(
    (a, b) => computeSurvivorTriageScore(b) - computeSurvivorTriageScore(a)
  );
  return {
    ...state,
    phase: 'aerial_search',
    human: target,
    rescueQueue: nextQueue,
    perception: createInitialPerception(),
    latestReport: null,
    usv: {
      ...state.usv,
      mode: state.usv.mode === 'rescue_hold' ? 'transit' : state.usv.mode,
    },
    events: [
      makeEvent(
        state.timeS,
        'COORDINATOR',
        'alert',
        `Priority switched → ${target.label ?? target.id}`,
        `Re-targeting drone & USV to (${target.x.toFixed(1)}m, ${target.z.toFixed(1)}m).`
      ),
      ...state.events,
    ].slice(0, 60),
  };
}

export function removeQueuedSurvivor(
  state: SimulationState,
  survivorId: string
): SimulationState {
  const nextQueue = state.rescueQueue.filter((h) => h.id !== survivorId);
  if (nextQueue.length === state.rescueQueue.length) return state;
  return {
    ...state,
    rescueQueue: nextQueue,
  };
}

export function removeObstacleById(
  state: SimulationState,
  obstacleId: string
): SimulationState {
  const target = state.scenario.obstacles.find((o) => o.id === obstacleId);
  if (!target) return state;
  return {
    ...state,
    scenario: {
      ...state.scenario,
      obstacles: state.scenario.obstacles.filter((o) => o.id !== obstacleId),
    },
    events: [
      makeEvent(
        state.timeS,
        'SYSTEM',
        'info',
        'Hazard removed',
        `${target.label} cleared from (${target.x.toFixed(1)}m, ${target.z.toFixed(1)}m).`
      ),
      ...state.events,
    ].slice(0, 60),
  };
}

export function undoLastUserObstacle(state: SimulationState): {
  state: SimulationState;
  removed: boolean;
} {
  for (let i = state.scenario.obstacles.length - 1; i >= 0; i--) {
    const obs = state.scenario.obstacles[i];
    if (obs.id.startsWith('obs-user-')) {
      return { removed: true, state: removeObstacleById(state, obs.id) };
    }
  }
  return { removed: false, state };
}

export function clearUserObstacles(state: SimulationState): {
  state: SimulationState;
  removedCount: number;
} {
  const kept = state.scenario.obstacles.filter((o) => !o.id.startsWith('obs-user-'));
  const removedCount = state.scenario.obstacles.length - kept.length;
  if (removedCount === 0) return { state, removedCount: 0 };
  return {
    removedCount,
    state: {
      ...state,
      scenario: {
        ...state.scenario,
        obstacles: kept,
      },
      events: [
        makeEvent(
          state.timeS,
          'SYSTEM',
          'info',
          `Cleared ${removedCount} dropped hazard${removedCount > 1 ? 's' : ''}`,
          'Scenario base obstacles remain active.'
        ),
        ...state.events,
      ].slice(0, 60),
    },
  };
}

export function stepSimulation(
  state: SimulationState,
  dt = 0.1
): SimulationState {
  const safeDt = Number.isFinite(dt) && dt > 0 ? dt : 0;
  if (safeDt === 0) return state;
  const MAX_SUBSTEP_DT = 0.1;
  if (safeDt > MAX_SUBSTEP_DT + 1e-6) {
    const steps = Math.min(100, Math.ceil(safeDt / MAX_SUBSTEP_DT));
    const subDt = safeDt / steps;
    let curr = state;
    for (let i = 0; i < steps; i++) {
      curr = stepSimulationSingle(curr, subDt);
    }
    return curr;
  }
  return stepSimulationSingle(state, safeDt);
}

function stepSimulationSingle(
  state: SimulationState,
  dt: number
): SimulationState {
  const nextTimeS = Number((state.timeS + dt).toFixed(2));
  const events = [...state.events];

  // 0. Step mountain landslide into reservoir -> splash wave -> dam overtop -> uniform flood wave
  let landslide = { ...state.landslide };
  let reservoirWaveAmplitudeM = state.reservoirWaveAmplitudeM;
  const presetWaveAmp = HYDROLOGICAL_SCENARIO_PRESETS[state.hydrologicalMode].waveAmplitudeM;
  let nextObstacles: Obstacle[] = state.scenario.obstacles;

  if (landslide.active) {
    landslide.elapsedS += dt;
    if (landslide.phase === 'sliding') {
      const dxSlope = landslide.impactPoint.x - landslide.origin.x;
      const dzSlope = landslide.impactPoint.z - landslide.origin.z;
      const horizSpan = Math.max(1, Math.hypot(dxSlope, dzSlope));
      const damInfo = getGlacialDamInfo(state.scenario);
      const dropY = Math.max(20, landslide.origin.y - (damInfo.crestY - 48));
      const slopeAngle = Math.atan2(dropY, horizSpan);
      const effectiveSin = Math.max(0.22, Math.sin(slopeAngle) - 0.24 * Math.cos(slopeAngle));
      const speedNorm = 0.22 + 0.56 * Math.sqrt(Math.max(0.02, landslide.progress)) * (effectiveSin / 0.3);
      landslide.progress = Math.min(1, landslide.progress + dt * speedNorm);
      if (landslide.progress >= 1) {
        landslide.phase = 'impact_surge';
        landslide.surgeWaveX = landslide.impactPoint.x;
        landslide.surgeIntensity = 1.0;
        landslide.damOvertopIntensity = 1.0;
        landslide.floodWaterRiseM = Math.max(landslide.floodWaterRiseM, 0.45);
        reservoirWaveAmplitudeM = 7.4;
        if (!landslide.debrisDeposited) {
          landslide.debrisDeposited = true;
          const idxBase = nextObstacles.length + 1;
          const damX = damInfo.x;
          const impZ = landslide.impactPoint.z;
          const depositCandidates: Obstacle[] = [
            {
              id: `obs-landslide-rock-${Math.round(nextTimeS * 10)}`,
              label: `Ko'chki xarsangtoshi #${idxBase}`,
              kind: 'rock',
              x: -36,
              z: riverCenterZ(-36, state.scenario.id) + (impZ > damInfo.z ? 3.5 : -3.5),
              radius: 2.35,
              height: 2.1,
            },
            {
              id: `obs-landslide-wood-${Math.round(nextTimeS * 10)}`,
              label: `Ag'darilgan tog' daraxti #${idxBase + 1}`,
              kind: 'debris',
              x: Math.max(-24, Math.min(12, damX * 0 + -16)),
              z: riverCenterZ(-16, state.scenario.id) + 2.8,
              radius: 2.4,
              height: 1.4,
            },
          ];
          const safeAdded = depositCandidates.filter(
            (o) =>
              Math.hypot(o.x - state.usv.x, o.z - state.usv.z) > 4.2 &&
              Math.hypot(o.x - state.human.x, o.z - state.human.z) > 3.5
          );
          if (safeAdded.length > 0) {
            nextObstacles = [...nextObstacles, ...safeAdded];
          }
          events.unshift(
            makeEvent(
              nextTimeS,
              'SYSTEM',
              'alert',
              "Ko'chki suvga quladi — to'g'ondan toshqin oshdi!",
              "Suv omborida keskin to'lqin ko'tarilib to'g'ondan oshib o'tdi; daryo sathi to'lqinli ko'tarilib yo'ldagi to'siqlarni yuvib ketmoqda."
            )
          );
        }
      }
    } else if (landslide.phase === 'impact_surge') {
      const prevWaveX = landslide.surgeWaveX ?? landslide.impactPoint.x;
      // Bore travels fast through canyon (-2080..-195), then steady flood bore propagates across SAR corridor & lower river to +740m
      const inSteepGorge = prevWaveX < -195;
      const boreSpeed = inSteepGorge
        ? 480.0 + state.config.currentSpeedMps * 8.0
        : state.config.currentSpeedMps + 12.5;
      const nextWaveX = prevWaveX + boreSpeed * dt;
      landslide.surgeWaveX = nextWaveX;
      landslide.surgeIntensity = Math.max(0, landslide.surgeIntensity * Math.exp(-dt * 0.045));
      landslide.damOvertopIntensity = Math.max(0, landslide.damOvertopIntensity * Math.exp(-dt * 0.11));
      reservoirWaveAmplitudeM = Math.max(
        presetWaveAmp,
        reservoirWaveAmplitudeM + (presetWaveAmp - reservoirWaveAmplitudeM) * (1 - Math.exp(-dt * 0.14))
      );

      // Uniformly rising flood wave behind bore front (lifts river +2.8..3.4m across reach)
      const valleyArrival = Math.max(0, Math.min(1, (nextWaveX + 420) / 360));
      const hydrographTarget = 0.65 + 2.65 * valleyArrival * (0.4 + 0.6 * landslide.surgeIntensity);
      const hydroRate = hydrographTarget > landslide.floodWaterRiseM ? 2.6 : 0.14;
      landslide.floodWaterRiseM = Math.max(
        0,
        landslide.floodWaterRiseM + (hydrographTarget - landslide.floodWaterRiseM) * (1 - Math.exp(-dt * hydroRate))
      );

      if (landslide.surgeIntensity <= 0.03 || nextWaveX > 1450) {
        landslide.phase = 'settled';
        landslide.active = false;
        landslide.surgeWaveX = null;
        landslide.surgeIntensity = 0;
      }
    }
  } else {
    reservoirWaveAmplitudeM =
      reservoirWaveAmplitudeM + (presetWaveAmp - reservoirWaveAmplitudeM) * (1 - Math.exp(-dt * 0.35));
    if (landslide.damOvertopIntensity > 0.001 || landslide.floodWaterRiseM > 0.001) {
      landslide.damOvertopIntensity = Math.max(0, landslide.damOvertopIntensity * Math.exp(-dt * 0.22));
      landslide.floodWaterRiseM = Math.max(0, landslide.floodWaterRiseM * Math.exp(-dt * 0.07));
      if (landslide.damOvertopIntensity < 0.002) landslide.damOvertopIntensity = 0;
      if (landslide.floodWaterRiseM < 0.002) landslide.floodWaterRiseM = 0;
    }
  }

  const effectiveCurrentSpeedMps =
    state.config.currentSpeedMps + landslide.surgeIntensity * 2.4;
  const effectiveTurbidity = computeNaturalTurbidity(
    state.config.waterTurbidity,
    effectiveCurrentSpeedMps,
    landslide.surgeIntensity
  );

  // Entrain & sweep downstream:
  // - Under normal/fast river current without landslide surge: floating 'debris' drifts while rocks remain fixed
  // - During active flood surge wave (floodWaterRiseM > 0.35): wave lifts and washes away ALL flood-reachable objects (debris + reachable rocks)
  const activeFloodWave =
    landslide.floodWaterRiseM > 0.35 &&
    (landslide.phase === 'impact_surge' || landslide.surgeIntensity > 0.05);

  if (effectiveCurrentSpeedMps > 1.85 || activeFloodWave) {
    const baseDebrisSpeed = Math.max(0, effectiveCurrentSpeedMps - 1.85) * 0.36;
    const surgeWashSpeed = activeFloodWave
      ? effectiveCurrentSpeedMps * 0.52 + landslide.surgeIntensity * 4.4 + landslide.floodWaterRiseM * 0.65
      : 0;
    const waveFrontX = landslide.surgeWaveX ?? 9999;

    nextObstacles = nextObstacles.map((obs) => {
      const waveReached = obs.x <= waveFrontX + 4.0;
      const isFloatingDebris = obs.kind === 'debris';
      const isReachableRock =
        activeFloodWave &&
        waveReached &&
        obs.kind === 'rock' &&
        obs.height <= landslide.floodWaterRiseM + 2.4;

      if (!isFloatingDebris && !isReachableRock) return obs;

      const sweepSpeed = isFloatingDebris
        ? Math.max(baseDebrisSpeed, waveReached ? surgeWashSpeed : 0)
        : surgeWashSpeed * 0.82;
      if (sweepSpeed <= 0.001) return obs;

      let nx = obs.x + sweepSpeed * dt;
      if (nx > 1850) nx = 1850;
      const cz = riverCenterZ(nx, state.scenario.id);
      const localHalfW =
        Math.abs(nx) <= 95
          ? state.scenario.riverHalfWidth
          : macroRiverHalfWidth(nx, state.scenario);
      const offsetZ = Math.max(
        -localHalfW * 0.72,
        Math.min(localHalfW * 0.72, obs.z - riverCenterZ(obs.x, state.scenario.id))
      );
      const nz = cz + offsetZ;
      if (Math.hypot(nx - state.usv.x, nz - state.usv.z) < obs.radius + 3.0) {
        return obs;
      }
      return { ...obs, x: Number(nx.toFixed(3)), z: Number(nz.toFixed(3)) };
    });
  }

  const activeScenario: ScenarioDefinition =
    nextObstacles === state.scenario.obstacles
      ? state.scenario
      : { ...state.scenario, obstacles: nextObstacles };

  const effectiveConfig: MissionConfig = {
    ...state.config,
    currentSpeedMps: effectiveCurrentSpeedMps,
    waterTurbidity: effectiveTurbidity,
  };

  // Optional simulated comms outage window (between t=16s and t=21s if enabled)
  let commsOutageRemainingS = state.commsOutageRemainingS;
  let commsTriggeredOnce = state.commsTriggeredOnce;
  if (
    effectiveConfig.commsDropEnabled &&
    !commsTriggeredOnce &&
    nextTimeS >= 16 &&
    state.perception.trackId
  ) {
    commsTriggeredOnce = true;
    commsOutageRemainingS = 5.0;
    events.unshift(
      makeEvent(
        nextTimeS,
        'COORDINATOR',
        'warning',
        'Communications Link Interrupted',
        'Telemetry blackout simulated (5.0s); USV entering station-keeping fallback.'
      )
    );
  }
  if (commsOutageRemainingS > 0) {
    commsOutageRemainingS = Math.max(0, commsOutageRemainingS - dt);
    if (commsOutageRemainingS === 0) {
      events.unshift(
        makeEvent(
          nextTimeS,
          'COORDINATOR',
          'info',
          'Communications Link Restored',
          'Drone-to-USV target handoff channel nominal.'
        )
      );
    }
  }
  const commsOk = commsOutageRemainingS <= 0;

  // 1. Step human agent
  const humanStep = stepHumanAgent(
    state.human,
    effectiveConfig,
    activeScenario,
    { x: state.usv.x, z: state.usv.z },
    dt,
    nextTimeS,
    state.rngState,
    landslide.floodWaterRiseM
  );
  if (humanStep.transitionLabel) {
    events.unshift(
      makeEvent(
        nextTimeS,
        'HUMAN',
        humanStep.human.behaviourState === 'rescued'
          ? 'success'
          : humanStep.human.behaviourState === 'distress' ||
              humanStep.human.behaviourState === 'partial_submersion'
            ? 'alert'
            : 'warning',
        `Human State: ${humanStep.human.behaviourState.replace('_', ' ')}`,
        `Transition ${humanStep.transitionLabel} (fatigue ${Math.round(humanStep.human.fatigue * 100)}%).`
      )
    );
  }

  // 2. Step drone
  const nextDrone = stepDrone(
    state.drone,
    state.perception,
    effectiveConfig,
    activeScenario,
    dt,
    nextTimeS,
    commsOk,
    landslide.floodWaterRiseM
  );

  // Mark search grid cell visited by drone footprint
  const cellX = Math.round(nextDrone.position.x / 8);
  const cellZ = Math.round(nextDrone.position.z / 8);
  const cellKey = `${cellX},${cellZ}`;
  const visitedGridCells = state.visitedGridCells[cellKey]
    ? state.visitedGridCells
    : { ...state.visitedGridCells, [cellKey]: true };

  // 3. Step AI perception & geolocation
  const percStep = stepPerceptionAndGeolocation(
    state.perception,
    nextDrone,
    humanStep.human,
    effectiveConfig,
    activeScenario,
    nextTimeS,
    humanStep.rngState
  );

  const prevTrackId = state.perception.trackId;
  if (!prevTrackId && percStep.perception.trackId) {
    events.unshift(
      makeEvent(
        nextTimeS,
        'AI_VISION',
        'alert',
        `Target Acquired (${percStep.perception.trackId})`,
        `Label: ${percStep.perception.behaviourLabel} · Confidence ${(percStep.perception.confidence * 100).toFixed(0)}% · Uncertainty ±${percStep.perception.uncertaintyRadiusM}m`
      )
    );
  }

  const latestReport = percStep.report ?? state.latestReport;

  // 4. Step USV (river rescue USV + reservoir testing USV)
  const usvStep = stepUsv(
    state.usv,
    latestReport,
    effectiveConfig,
    activeScenario,
    dt,
    nextTimeS,
    commsOk,
    landslide.surgeIntensity,
    landslide.floodWaterRiseM
  );
  const nextReservoirUsv = stepReservoirUsv(
    state.reservoirUsv,
    effectiveConfig,
    activeScenario,
    dt,
    nextTimeS,
    reservoirWaveAmplitudeM
  );

  const nextWorldLife = stepWorldLife(
    state.worldLife,
    activeScenario,
    effectiveConfig,
    nextTimeS,
    dt,
    landslide.floodWaterRiseM,
    landslide.active,
    state.hydrologicalMode,
    activeScenario.obstacles.map((o) => ({ x: o.x, z: o.z, radiusM: o.radius })),
    state.roadblocks,
    state.manualEvacuation
  );
  if (!state.worldLife.evacuationActive && nextWorldLife.evacuationActive) {
    events.unshift(
      makeEvent(
        nextTimeS,
        'SYSTEM',
        'warning',
        'Sohil va Shahar Evakuatsiyasi Faollashdi',
        'Toshqin xavfi sababli sohil turistlari tepalikka ko‘chmoqda va kurort transporti tezlashdi.'
      )
    );
  }

  if (usvStep.rejectedStale) {
    events.unshift(
      makeEvent(
        nextTimeS,
        'USV',
        'warning',
        'Stale Target Message Rejected',
        usvStep.usv.targetReportRejectedReason ?? 'Target report expired'
      )
    );
  }
  if (state.usv.mode !== 'obstacle_avoid' && usvStep.usv.mode === 'obstacle_avoid') {
    events.unshift(
      makeEvent(
        nextTimeS,
        'USV',
        'info',
        'Obstacle Avoidance Route Active',
        `Maintaining ${state.config.safetyMarginM}m safety margin around channel obstruction.`
      )
    );
  }

  // 5. Phase progression
  let phase: MissionPhase = 'aerial_search';
  if (!commsOk || usvStep.usv.mode === 'safe_fallback') {
    phase = 'safe_fallback';
  } else if (humanStep.human.behaviourState === 'rescued') {
    phase = 'rescue_complete';
  } else if (humanStep.human.behaviourState === 'rescue_interaction' || usvStep.usv.mode === 'rescue_hold') {
    phase = 'rescue_approach';
  } else if (latestReport && usvStep.usv.mode !== 'standby') {
    phase = 'usv_dispatched';
  } else if (percStep.perception.trackId) {
    phase = 'target_acquired';
  }

  // 4b. Step queued survivors so they drift & accrue fatigue while awaiting triage
  let nextRescueQueue = state.rescueQueue;
  let nextRescuedSurvivors = state.rescuedSurvivors;
  let nextActiveHuman = humanStep.human;
  let nextPerception = percStep.perception;
  let nextLatestReport = latestReport;
  let nextUsv = usvStep.usv;
  let keepRunning = state.running;

  if (nextRescueQueue.length > 0) {
    nextRescueQueue = nextRescueQueue
      .map((qHuman) => {
        const qs = stepHumanAgent(
          qHuman,
          effectiveConfig,
          activeScenario,
          { x: -99999, z: -99999 },
          dt,
          nextTimeS,
          state.rngState,
          landslide.floodWaterRiseM
        );
        return { ...qs.human, label: qHuman.label };
      })
      .sort((a, b) => computeSurvivorTriageScore(b) - computeSurvivorTriageScore(a));
  }

  if (phase === 'rescue_complete' && state.phase !== 'rescue_complete') {
    events.unshift(
      makeEvent(
        nextTimeS,
        'USV',
        'success',
        'Simulated Rescue Interaction Complete',
        `USV reached ${humanStep.human.label ?? 'target'} in ${nextTimeS.toFixed(1)}s with ${usvStep.usv.collisionCount} collisions.`
      )
    );
    if (nextRescueQueue.length > 0) {
      const [promoted, ...rest] = nextRescueQueue;
      nextRescuedSurvivors = [...nextRescuedSurvivors, { ...humanStep.human, label: humanStep.human.label ?? 'SAR-01' }];
      nextRescueQueue = rest;
      nextActiveHuman = promoted;
      nextPerception = createInitialPerception();
      nextLatestReport = null;
      nextUsv = {
        ...nextUsv,
        mode: 'transit',
      };
      phase = 'aerial_search';
      keepRunning = true;
      events.unshift(
        makeEvent(
          nextTimeS,
          'COORDINATOR',
          'alert',
          `Next survivor queued → ${promoted.label ?? promoted.id}`,
          `${rest.length} more awaiting rescue. Re-dispatching drone & USV.`
        )
      );
    } else {
      keepRunning = false;
    }
  } else if (phase === 'rescue_complete') {
    keepRunning = false;
  }

  // Record geo error & detection metrics
  const geoErrorSamples =
    percStep.perception.geolocationErrorM !== null && percStep.truePositive
      ? [...state.geoErrorSamples, percStep.perception.geolocationErrorM]
      : state.geoErrorSamples;
  const geoCoveredSamples =
    percStep.perception.withinUncertaintyCircle && percStep.truePositive
      ? state.geoCoveredSamples + 1
      : state.geoCoveredSamples;

  // Record replay frame every 0.2s
  let replayFrames = state.replayFrames;
  if (
    replayFrames.length === 0 ||
    nextTimeS - replayFrames[replayFrames.length - 1].timeS >= 0.2
  ) {
    const frame: ReplayFrame = {
      timeS: nextTimeS,
      phase,
      dronePos: { ...nextDrone.position },
      droneHeading: nextDrone.headingRad,
      droneBattery: nextDrone.batteryPct,
      dronePowerDrawW: nextDrone.powerDrawW,
      droneGimbalPitchRad: nextDrone.gimbalPitchRad,
      droneGimbalYawRad: nextDrone.gimbalYawRad,
      droneMode: nextDrone.mode,
      droneCommsOk: nextDrone.commsOk,
      usvX: usvStep.usv.x,
      usvZ: usvStep.usv.z,
      usvHeading: usvStep.usv.headingRad,
      usvSpeed: usvStep.usv.speedMps,
      usvBattery: usvStep.usv.batteryPct,
      usvPowerDrawW: usvStep.usv.powerDrawW,
      usvThrottle: usvStep.usv.throttle,
      usvRudderRad: usvStep.usv.rudderRad,
      usvClearanceM: usvStep.usv.minObstacleClearanceM,
      usvMode: usvStep.usv.mode,
      usvPath: usvStep.usv.plannedPath,
      humanX: humanStep.human.x,
      humanY: humanStep.human.y,
      humanZ: humanStep.human.z,
      humanState: humanStep.human.behaviourState,
      humanFatigue: humanStep.human.fatigue,
      estimatedPos: percStep.perception.estimatedPos,
      uncertaintyRadiusM: percStep.perception.uncertaintyRadiusM,
      geolocationErrorM: percStep.perception.geolocationErrorM,
      confidence: percStep.perception.confidence,
      behaviourLabel: percStep.perception.behaviourLabel,
      footprintCorners: percStep.perception.footprintCorners,
    };
    replayFrames = [...replayFrames.slice(-1199), frame];
  }

  return {
    ...state,
    scenario: activeScenario,
    timeS: nextTimeS,
    rngState: percStep.rngState,
    running: keepRunning,
    phase,
    drone: nextDrone,
    usv: nextUsv,
    reservoirUsv: nextReservoirUsv,
    human: nextActiveHuman,
    perception: nextPerception,
    latestReport: nextLatestReport,
    events: events.slice(0, 60),
    replayFrames,
    geoErrorSamples,
    geoCoveredSamples,
    detectionTruePositives:
      state.detectionTruePositives + (percStep.truePositive ? 1 : 0),
    detectionFalsePositives:
      state.detectionFalsePositives + (percStep.falsePositive ? 1 : 0),
    detectionAttempts: state.detectionAttempts + (percStep.attempted ? 1 : 0),
    visitedGridCells,
    staleMessagesRejected:
      state.staleMessagesRejected + (usvStep.rejectedStale ? 1 : 0),
    commsFallbackCount:
      state.commsFallbackCount + (usvStep.enteredFallback ? 1 : 0),
    commsOutageRemainingS,
    commsTriggeredOnce,
    landslide,
    reservoirWaveAmplitudeM,
    effectiveCurrentSpeedMps,
    effectiveTurbidity,
    worldLife: nextWorldLife,
    rescueQueue: nextRescueQueue,
    rescuedSurvivors: nextRescuedSurvivors,
  };
}

export function computeMissionMetrics(state: SimulationState): MissionMetrics {
  const totalDetections =
    state.detectionTruePositives + state.detectionFalsePositives;
  const detectionPrecisionPct =
    totalDetections > 0
      ? Number(((state.detectionTruePositives / totalDetections) * 100).toFixed(1))
      : 100;

  const meanGeolocationErrorM =
    state.geoErrorSamples.length > 0
      ? Number(
          (
            state.geoErrorSamples.reduce((a, b) => a + b, 0) /
            state.geoErrorSamples.length
          ).toFixed(2)
        )
      : 0;

  const uncertaintyCoveragePct =
    state.geoErrorSamples.length > 0
      ? Number(
          ((state.geoCoveredSamples / state.geoErrorSamples.length) * 100).toFixed(1)
        )
      : 100;

  // Approximate river corridor grid = 14 x 5 = 70 cells
  const visitedCount = Object.keys(state.visitedGridCells).length;
  const droneSearchCoveragePct = Number(
    Math.min(100, (visitedCount / 42) * 100).toFixed(1)
  );

  return {
    elapsedS: state.timeS,
    detectionPrecisionPct,
    trackContinuityPct: state.perception.trackContinuityPct,
    identitySwitches: state.perception.identitySwitches,
    meanGeolocationErrorM,
    uncertaintyCoveragePct,
    usvCrossTrackErrorM: state.usv.crossTrackErrorM,
    usvCollisionCount: state.usv.collisionCount,
    droneSearchCoveragePct,
    droneBatteryRemainingPct: state.drone.batteryPct,
    staleMessagesRejected: state.staleMessagesRejected,
    commsFallbackCount: state.commsFallbackCount,
  };
}

export function toggleRoadblockAt(
  state: SimulationState,
  hit: RoadHitInfo
): { state: SimulationState; closed: boolean } {
  const existingIdx = state.roadblocks.findIndex(
    (rb) =>
      rb.roadId === hit.roadId &&
      (hit.isBridge || Math.hypot(rb.x - hit.x, rb.z - hit.z) <= 34)
  );

  if (existingIdx >= 0) {
    const nextBlocks = state.roadblocks.filter((_, i) => i !== existingIdx);
    const nextLife = stepWorldLife(
      state.worldLife,
      state.scenario,
      state.config,
      state.timeS,
      0.05,
      state.landslide.floodWaterRiseM,
      state.landslide.active,
      state.hydrologicalMode,
      state.scenario.obstacles.map((o) => ({ x: o.x, z: o.z, radiusM: o.radius })),
      nextBlocks,
      state.manualEvacuation
    );
    return {
      closed: false,
      state: {
        ...state,
        roadblocks: nextBlocks,
        worldLife: nextLife,
        events: [
          makeEvent(
            state.timeS,
            'SYSTEM',
            'info',
            hit.isBridge ? 'Ko‘prik harakati ochildi' : 'Yo‘l to‘sig‘i olindi',
            `${hit.roadId} qayta ochildi va transport oqimi tiklandi.`
          ),
          ...state.events,
        ].slice(0, 60),
      },
    };
  }

  const nextBlock: RoadblockSpec = {
    id: `rb-${hit.roadId}-${Math.round(hit.x)}-${Math.round(hit.z)}`,
    roadId: hit.roadId,
    kind: hit.kind,
    isBridge: hit.isBridge,
    x: hit.x,
    y: hit.y,
    z: hit.z,
    yawRad: hit.yawRad,
    widthM: hit.widthM,
    radiusM: hit.isBridge ? 18 : 15,
    createdAtS: state.timeS,
  };
  const nextBlocks = [...state.roadblocks, nextBlock];
  const nextLife = stepWorldLife(
    state.worldLife,
    state.scenario,
    state.config,
    state.timeS,
    0.05,
    state.landslide.floodWaterRiseM,
    state.landslide.active,
    state.hydrologicalMode,
    state.scenario.obstacles.map((o) => ({ x: o.x, z: o.z, radiusM: o.radius })),
    nextBlocks,
    state.manualEvacuation
  );

  return {
    closed: true,
    state: {
      ...state,
      roadblocks: nextBlocks,
      worldLife: nextLife,
      events: [
        makeEvent(
          state.timeS,
          'SYSTEM',
          'warning',
          hit.isBridge ? 'Ko‘prik yopildi — Aylanma yo‘l faol' : 'Yo‘l yopildi — To‘siq o‘rnatildi',
          `${hit.roadId} da favqulodda to‘siq o‘rnatildi; yaqin transport aylanma yo‘nalishga o‘tkazildi.`
        ),
        ...state.events,
      ].slice(0, 60),
    },
  };
}

export function clearRoadblocks(state: SimulationState): SimulationState {
  if (state.roadblocks.length === 0) return state;
  const nextLife = stepWorldLife(
    state.worldLife,
    state.scenario,
    state.config,
    state.timeS,
    0.05,
    state.landslide.floodWaterRiseM,
    state.landslide.active,
    state.hydrologicalMode,
    state.scenario.obstacles.map((o) => ({ x: o.x, z: o.z, radiusM: o.radius })),
    [],
    state.manualEvacuation
  );
  return {
    ...state,
    roadblocks: [],
    worldLife: nextLife,
    events: [
      makeEvent(
        state.timeS,
        'SYSTEM',
        'info',
        'Barcha yo‘l to‘siqlari olib tashlandi',
        'Shahar va ko‘prik yo‘llari to‘liq ochildi.'
      ),
      ...state.events,
    ].slice(0, 60),
  };
}

export function toggleManualEvacuation(state: SimulationState): SimulationState {
  const nextEvac = !state.manualEvacuation;
  const nextLife = stepWorldLife(
    state.worldLife,
    state.scenario,
    state.config,
    state.timeS,
    0.05,
    state.landslide.floodWaterRiseM,
    state.landslide.active,
    state.hydrologicalMode,
    state.scenario.obstacles.map((o) => ({ x: o.x, z: o.z, radiusM: o.radius })),
    state.roadblocks,
    nextEvac
  );
  return {
    ...state,
    manualEvacuation: nextEvac,
    worldLife: nextLife,
    events: [
      makeEvent(
        state.timeS,
        'SYSTEM',
        nextEvac ? 'warning' : 'info',
        nextEvac ? 'Favqulodda evakuatsiya e’lon qilindi' : 'Evakuatsiya rejimi to‘xtatildi',
        nextEvac
          ? 'Shahar aholisi va kurort mehmonlari xavfsiz boshpanalarga yo‘naltirilmoqda.'
          : 'Shahar va kurort harakati odatiy holatga qaytdi.'
      ),
      ...state.events,
    ].slice(0, 60),
  };
}

