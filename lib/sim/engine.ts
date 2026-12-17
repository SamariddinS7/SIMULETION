import { HYDROLOGICAL_SCENARIO_PRESETS } from '../dam/physics';
import { createHumanAgent, stepHumanAgent } from './human';
import {
  getGlacialDamInfo,
  macroRiverHalfWidth,
  macroTerrainHeightAt,
  riverCenterZ,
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
import {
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
    const landslideAdded = state.scenario.obstacles.filter((o) =>
      o.id.startsWith('obs-landslide-')
    );
    const rebuilt = buildConfigurableObstacles(
      baseScenario,
      patch.obstacleCount,
      state.config.seed
    );
    nextScenario = {
      ...state.scenario,
      obstacles: [...rebuilt, ...landslideAdded],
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

  if (phase === 'rescue_complete' && state.phase !== 'rescue_complete') {
    events.unshift(
      makeEvent(
        nextTimeS,
        'USV',
        'success',
        'Simulated Rescue Interaction Complete',
        `USV reached target region in ${nextTimeS.toFixed(1)}s with ${usvStep.usv.collisionCount} collisions.`
      )
    );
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
    running: phase === 'rescue_complete' ? false : state.running,
    phase,
    drone: nextDrone,
    usv: usvStep.usv,
    reservoirUsv: nextReservoirUsv,
    human: humanStep.human,
    perception: percStep.perception,
    latestReport,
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
